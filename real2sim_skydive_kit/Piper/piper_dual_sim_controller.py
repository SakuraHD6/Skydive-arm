"""Piper dual-arm discrete-action controller (MuJoCo simulation, two independent arms).

Both arms stand side by side on one table and are driven separately. Every button action is
prefixed with the arm it applies to, ``left_`` or ``right_``; the rest of the name is the
single-arm action:

    left_arm_forward / right_arm_forward / ... _backward _left _right _up _down
    left_wrist_roll_cw / right_wrist_roll_ccw
    left_tool_tilt_down / right_tool_tilt_up
    left_gripper_open / right_gripper_close
    left_hover / right_hover / left_go_home / right_go_home

An action only writes the joint and gripper targets of its own arm. The other arm keeps its
targets, so it holds its pose and anything it is holding. Unprefixed actions (``arm_forward``,
``gripper_close`` ...) and ``reset`` are rejected here: the single-arm controller owns them.

Each arm keeps its own virtual Cartesian target, tool tilt, roll and gripper command, so the
two arms never share motion state. The motion of one arm is planned exactly like the single
arm (Cartesian delta -> damped-least-squares IK seeded from the arm's current joints ->
cosine blend at 50 Hz), in that arm's own base frame.
"""
from __future__ import annotations

import threading
import time
from typing import Any, Callable

import numpy as np

from .piper_dual_env import (
    BASE_OFFSET,
    FRUIT_LABELS,
    FRUITS,
    HOVER_TCP,
    SIDE_LABEL,
    SIDE_PREFIX,
    SIDES,
    TCP_LIMITS,
    PiperDualEnv,
    colorize_depth,
    to_jpeg,
)
from .piper_env import GRASP_TILT_DEG, JOINT_LIMITS_HI, JOINT_LIMITS_LO, TRANSIT_TILT_DEG
from .piper_sim_controller import STEP_PROFILES, TOOL_TILT_LIMITS_DEG, _tilt_axis, _wrap_deg

ROBOT_ID = "piper_dual"

# After an arm reaches its target the soft wrist joints keep settling for about two seconds.
# Waiting for them makes an action return with the arm actually still, so the state shown for
# the arm is final and a following action starts from a known pose.
SETTLE_SECONDS = 1.6
SETTLE_TOL_RAD = 0.004


class _ArmState:
    """Motion state of one arm (virtual target the buttons move around)."""

    def __init__(self) -> None:
        self.tilt_deg = TRANSIT_TILT_DEG
        self.yaw_deg = 0.0
        self.roll_deg = 0.0
        self.grip_cmd = "open"
        self.tcp_target = HOVER_TCP.copy()


def _side_of(action_id: str) -> str | None:
    for side in SIDES:
        if action_id.startswith(side + "_"):
            return side
    return None


class PiperDualSimController:
    """Thread-safe controller owning a :class:`PiperDualEnv`."""

    def __init__(self, scene: str = "fruit_dual") -> None:
        self._lock = threading.RLock()
        self.scene = scene
        self.env = PiperDualEnv(scene)
        self.on_control_step: Callable[[Any], None] | None = None
        self.recorder: Any = None

        self.step_profile = "medium"
        self.action_count = 0
        self.history: list[dict[str, Any]] = []
        self.last_action_label = "已就绪 (双臂初始姿态)"
        self.last_action_warning = ""
        self.last_receipt: dict[str, str] = {"level": "info", "text": "等待控制指令..."}
        self.arms = {side: _ArmState() for side in SIDES}
        # Arm driven by the most recent action (decides which arm's values fill the shared keys).
        self._last_side: str = "left"
        self.reset()

    # ------------------------------------------------------------------ per-arm helpers
    def _view(self, side: str) -> Any:
        return self.env.arms[side]

    def _tool_axis(self, side: str) -> np.ndarray:
        st = self.arms[side]
        return _tilt_axis(st.tilt_deg, st.yaw_deg)

    def _clamp_target(self, side: str, p: np.ndarray) -> tuple[np.ndarray, list[str]]:
        out = p.copy()
        edges: list[str] = []
        for i, k in enumerate("xyz"):
            lo, hi = TCP_LIMITS[k]
            if out[i] < lo:
                edges.append(f"{k}_min"); out[i] = lo
            elif out[i] > hi:
                edges.append(f"{k}_max"); out[i] = hi
        return out, edges

    def _solve(self, side: str, target: np.ndarray) -> tuple[np.ndarray | None, float, float]:
        """IK from the arm's current joints. Returns (q, pos_err_m, rot_err_deg); q is None if unreachable."""
        view = self._view(side)
        q, pe, re_deg = view.ik_solve(target, self._tool_axis(side), q0=view.arm_q, roll_deg=self.arms[side].roll_deg)
        return (None, pe, re_deg) if (pe > 0.006 or re_deg > 6.0) else (q, pe, re_deg)

    def _settle(self, side: str) -> None:
        """Hold this arm's targets until its joints stop moving (or the time budget ends)."""
        view = self._view(side)
        q_target = self.env.data.ctrl[view.arm_act].copy()
        deadline = time.perf_counter() + SETTLE_SECONDS
        prev = view.arm_q
        while time.perf_counter() < deadline:
            self.env.step_control_step(self._on_step, view, repeat=5)  # 0.1 s
            cur = view.arm_q
            still = np.max(np.abs(cur - prev)) < SETTLE_TOL_RAD * 0.1
            on_target = np.max(np.abs(cur - q_target)) < SETTLE_TOL_RAD
            prev = cur
            if still and on_target:
                return
        return

    def _on_step(self, arm: Any) -> None:
        if self.on_control_step is not None:
            self.on_control_step(arm)

    def _execute_target(self, side: str, seconds: float = 0.7) -> str:
        """Drive one arm so its TCP reaches that arm's target with its current tool axis.

        Same two-leg plan as the single arm: rise to a transit height above the target first
        (so the gripper never sweeps through objects and the IK is always seeded nearby), then
        descend to the target.
        """
        st = self.arms[side]
        view = self._view(side)
        target, edges = self._clamp_target(side, st.tcp_target)
        st.tcp_target = target
        cur = view.tcp_pos()
        transit_z = float(np.clip(max(target[2] + 0.10, min(cur[2], 0.22)), 0.10, 0.26))

        via = np.array([target[0], target[1], transit_z])
        q, pe, re_deg = self._solve(side, via)
        if q is None:
            for z_alt in (transit_z - 0.06, max(0.08, min(cur[2], target[2]))):
                via = np.array([target[0], target[1], z_alt])
                q, pe, re_deg = self._solve(side, via)
                if q is not None:
                    break
        if q is None:
            return "目标超出机械臂可达范围，已保持原位"
        if np.linalg.norm(via - cur) > 0.005:
            view.step_to(q, None, max(0.35, seconds * np.linalg.norm(via - cur) / 0.25), on_step=self._on_step)
            self._settle(side)

        q, pe, re_deg = self._solve(side, target)
        if q is None:
            return "目标超出机械臂可达范围，已停在安全高度"
        if np.linalg.norm(target - view.tcp_pos()) > 0.003:
            view.step_to(q, None, max(0.3, seconds * np.linalg.norm(target - via) / 0.2), on_step=self._on_step)
            self._settle(side)

        warn = "已到达安全工作空间边界" if edges else ""
        if edges:
            names = {"x_min": "近端", "x_max": "远端", "y_min": "右侧", "y_max": "左侧", "z_min": "桌面", "z_max": "上限"}
            warn += "（" + "、".join(names[e] for e in edges) + "）"
        return warn

    # ------------------------------------------------------------------ lifecycle
    def reset(self) -> dict[str, Any]:
        with self._lock:
            self.env.reset()
            self._last_side = "left"
            for side in SIDES:
                st = self.arms[side] = _ArmState()
                view = self._view(side)
                q, pe, re_deg = self._solve(side, HOVER_TCP)
                if q is not None:
                    view.step_to(q, 0.035, 1.2, on_step=self._on_step)
                    self._settle(side)
            self.action_count = 0
            self.history = []
            self.last_action_label = "场景已重置 (双臂悬停观察位)"
            self.last_action_warning = ""
            self.last_receipt = {"level": "info", "text": "场景已重置 · 左右两臂回到悬停观察位，夹爪张开，水果已归位"}
            return self.get_status_dict()

    def close(self) -> None:
        with self._lock:
            self.env.close()

    # ------------------------------------------------------------------ actions
    def execute_action(self, action_id: str) -> dict[str, Any]:
        with self._lock:
            t0 = time.perf_counter()
            prof = STEP_PROFILES[self.step_profile]

            if action_id in ("reset",):
                return self.reset()
            if action_id in ("step_fine", "step_medium", "step_large"):
                self.step_profile = action_id.removeprefix("step_")
                names = {"fine": "精细 (2cm)", "medium": "标准 (4cm)", "large": "大步 (7cm)"}
                self.last_action_label = f"步幅切换为: {names[self.step_profile]}"
                self.last_action_warning = ""
                self.last_receipt = {"level": "info", "text": f"步幅档位已切换为 {names[self.step_profile]}（两臂共用）"}
                return self.get_status_dict()
            if action_id.startswith("scene_"):
                if action_id != f"scene_{self.scene}":
                    raise ValueError(f"机器人 piper_dual 不支持场景 `{action_id[6:]}`（当前仅有 {self.scene}）")
                return self.reset()

            side = _side_of(action_id)
            if side is None:
                raise ValueError(
                    f"双臂控制器的动作需要指明左臂或右臂，例如 `left_{action_id}` 或 `right_{action_id}`"
                )
            name = action_id[len(side) + 1:]
            st = self.arms[side]
            view = self._view(side)
            self._last_side = side
            label = f"{SIDE_LABEL[side]}·"
            warn = ""
            before = view.tcp_pos().copy()

            if name == "hold":
                view.hold(0.3)
                label += "保持当前姿态"

            elif name == "go_home":
                st.tilt_deg, st.yaw_deg, st.roll_deg = TRANSIT_TILT_DEG, 0.0, 0.0
                st.tcp_target = HOVER_TCP.copy()
                warn = self._execute_target(side, 1.2)
                label += "回到悬停观察位"

            elif name == "hover":
                lift_z = min(max(before[2] + 0.08, 0.20), 0.24)
                if st.tilt_deg != TRANSIT_TILT_DEG:
                    st.tcp_target = np.array([before[0], before[1], min(lift_z, before[2] + 0.06)])
                    self._execute_target(side, 0.7)
                    st.tilt_deg = TRANSIT_TILT_DEG
                st.tcp_target = np.array([before[0], before[1], lift_z])
                warn = self._execute_target(side, 0.9)
                label += "抬升到搬运高度"

            # ---- Cartesian steps (this arm's base frame)
            elif name == "arm_forward":
                st.tcp_target = before + np.array([prof["xy_m"], 0, 0]); warn = self._execute_target(side); label += f"末端前进 (+{int(prof['xy_m'] * 100)}cm)"
            elif name == "arm_backward":
                st.tcp_target = before + np.array([-prof["xy_m"], 0, 0]); warn = self._execute_target(side); label += f"末端后退 (-{int(prof['xy_m'] * 100)}cm)"
            elif name == "arm_left":
                st.tcp_target = before + np.array([0, prof["xy_m"], 0]); warn = self._execute_target(side); label += f"末端左移 (+{int(prof['xy_m'] * 100)}cm)"
            elif name == "arm_right":
                st.tcp_target = before + np.array([0, -prof["xy_m"], 0]); warn = self._execute_target(side); label += f"末端右移 (-{int(prof['xy_m'] * 100)}cm)"
            elif name == "arm_up":
                st.tcp_target = before + np.array([0, 0, prof["z_m"]]); warn = self._execute_target(side); label += f"末端抬高 (+{int(prof['z_m'] * 100)}cm)"
            elif name == "arm_down":
                st.tcp_target = before + np.array([0, 0, -prof["z_m"]])
                # Near the table switch to the vertical grasp pose (pads close on the equator).
                if st.tcp_target[2] < 0.12 and st.tilt_deg != GRASP_TILT_DEG:
                    st.tilt_deg = GRASP_TILT_DEG
                warn = self._execute_target(side)
                if warn.startswith("目标超出") and st.tilt_deg != GRASP_TILT_DEG:
                    st.tilt_deg = GRASP_TILT_DEG
                    warn = self._execute_target(side)
                label += f"末端下降 (-{int(prof['z_m'] * 100)}cm)"

            # ---- Wrist / tool orientation
            elif name == "wrist_roll_cw":
                st.roll_deg = _wrap_deg(st.roll_deg - prof["rot_deg"]); warn = self._execute_target(side, 0.5); label += f"腕部顺时针旋转 {int(prof['rot_deg'])}°"
            elif name == "wrist_roll_ccw":
                st.roll_deg = _wrap_deg(st.roll_deg + prof["rot_deg"]); warn = self._execute_target(side, 0.5); label += f"腕部逆时针旋转 {int(prof['rot_deg'])}°"
            elif name == "tool_tilt_down":
                new = float(np.clip(st.tilt_deg + prof["rot_deg"], *TOOL_TILT_LIMITS_DEG))
                warn = "夹爪已到最陡俯角" if new == st.tilt_deg else ""
                st.tilt_deg = new; warn = warn or self._execute_target(side, 0.5); label += f"夹爪俯角加大 ({int(st.tilt_deg)}°)"
            elif name == "tool_tilt_up":
                new = float(np.clip(st.tilt_deg - prof["rot_deg"], *TOOL_TILT_LIMITS_DEG))
                warn = "夹爪已到最平俯角" if new == st.tilt_deg else ""
                st.tilt_deg = new; warn = warn or self._execute_target(side, 0.5); label += f"夹爪俯角减小 ({int(st.tilt_deg)}°)"

            # ---- Gripper
            elif name == "gripper_open":
                st.grip_cmd = "open"
                view.step_to(view.arm_q, 0.035, 0.45, on_step=self._on_step)
                label += "夹爪张开"
            elif name == "gripper_close":
                st.grip_cmd = "closed"
                held = view.close_gripper()
                if held is None:
                    warn = "夹爪已闭合但未夹住水果（疑似抓空），请张开夹爪、将末端对准水果正上方后重新下降"
                label += "夹爪闭合" + (f" · 已夹住{FRUIT_LABELS[held]}" if held else "")
            else:
                raise ValueError(f"Unknown action for the {side} arm: {name!r}")

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            self.action_count += 1
            self.last_action_label = label
            self.last_action_warning = warn
            self.last_receipt = self._build_receipt(side, name, label, warn, before)
            self.history.append({"idx": self.action_count, "action_id": action_id, "label": label, "ms": elapsed_ms, "warn": warn})
            if len(self.history) > 30:
                self.history = self.history[-30:]
            return self.get_status_dict()

    # ------------------------------------------------------------------ receipts / status
    def _build_receipt(self, side: str, name: str, label: str, warn: str, before: np.ndarray) -> dict[str, str]:
        view = self._view(side)
        after = view.tcp_pos()
        d = (after - before) * 100.0
        pos = f"现({after[0] * 100:.0f},{after[1] * 100:+.0f},{after[2] * 100:.0f})cm"
        if name == "gripper_close":
            if warn:
                return {"level": "warn", "text": warn}
            held = view.grasped_fruit()
            return {"level": "ok", "text": f"{label} · 实测夹持 {FRUIT_LABELS[held] if held else ''}".strip()}
        if name == "gripper_open":
            return {"level": "ok", "text": f"{label} · 开度 {view.grip_open * 1000:.0f}mm"}
        if name.startswith("arm_") or name in ("hover", "go_home"):
            if warn:
                return {"level": "warn", "text": f"{label} · {warn} · {pos}"}
            return {"level": "ok", "text": f"{label} → 实测Δ({d[0]:+.1f},{d[1]:+.1f},{d[2]:+.1f})cm · {pos}"}
        if warn:
            return {"level": "warn", "text": f"{label} · {warn}"}
        return {"level": "ok", "text": label}

    def _task(self, side: str) -> dict[str, Any]:
        view = self._view(side)
        in_basket = [f for f in FRUITS if view.fruit_in_basket(f)]
        held = view.grasped_fruit()
        on_table = [f for f in FRUITS if f not in in_basket and f != held]
        success = len(in_basket) == len(FRUITS)
        if success:
            stage = f"{SIDE_LABEL[side]}任务完成！所有水果都已放入篮子"
        elif held:
            stage = f"{SIDE_LABEL[side]}已夹住{FRUIT_LABELS[held]}，请抬高并移动到篮子上方后张开夹爪"
        elif in_basket:
            stage = f"{SIDE_LABEL[side]}已完成 {len(in_basket)}/{len(FRUITS)}，继续抓取剩余水果 ({'、'.join(FRUIT_LABELS[f] for f in on_table)})"
        else:
            stage = f"{SIDE_LABEL[side]}：从桌面抓取水果放入篮子"
        return {
            "success": success,
            "held_fruit": held,
            "held_fruit_label": FRUIT_LABELS.get(held, "") if held else "",
            "in_basket": in_basket,
            "in_basket_count": len(in_basket),
            "total_fruits": len(FRUITS),
            "stage_text": stage,
        }

    def _arm_status(self, side: str) -> dict[str, Any]:
        view = self._view(side)
        st = self.arms[side]
        tcp = view.tcp_pos()
        task = self._task(side)
        base = BASE_OFFSET[side]
        fruits = {}
        for f in FRUITS:
            p_world = self.env.data.xpos[self.env.model.body(SIDE_PREFIX[side] + f).id]
            p = p_world - base
            fruits[f] = {
                "label": FRUIT_LABELS[f],
                "xyz_cm": [round(float(v) * 100, 1) for v in p],
                "world_xyz_cm": [round(float(v) * 100, 1) for v in p_world],
                "from_tcp_cm": [round(float(v) * 100, 1) for v in (p - tcp)],
                "in_basket": f in task["in_basket"],
            }
        b_world = self.env.data.xpos[self.env.basket_ids[side]]
        b = b_world - base
        q = view.arm_q
        return {
            "label": SIDE_LABEL[side],
            "joint_positions": [round(float(v), 5) for v in q],
            "joint_degrees": [round(float(np.degrees(v)), 2) for v in q],
            "ee_position": [round(float(v), 4) for v in tcp],
            "ee_world_position": [round(float(v), 4) for v in (tcp + base)],
            "gripper": st.grip_cmd,
            "gripper_width_mm": round(view.grip_open * 2000.0, 1),  # total aperture of both fingers
            "gripper_open_mm": round(view.grip_open * 1000.0, 1),  # one finger
            "proprio": {
                "arm_q_deg": [round(float(np.degrees(v)), 1) for v in q],
                "tcp_cm": [round(float(v) * 100, 1) for v in tcp],
                "tcp_target_cm": [round(float(v) * 100, 1) for v in st.tcp_target],
                "tool_axis": [round(float(v), 3) for v in view.tool_axis()],
                "tilt_deg": round(st.tilt_deg, 1),
                "roll_deg": round(st.roll_deg, 1),
                "gripper_open_pct": round(view.grip_open / 0.035 * 100.0, 1),
                "gripper_open_mm": round(view.grip_open * 1000.0, 1),
                "gripper_contacts": view.gripper_contacts(),
                "workspace_bounds_cm": {k: [round(v * 100, 1) for v in lim] for k, lim in TCP_LIMITS.items()},
                "last_receipt": dict(self.last_receipt) if self._last_side == side else None,
            },
            "task": task,
            "telemetry": {
                "fruits": fruits,
                "basket_xyz_cm": [round(float(v) * 100, 1) for v in b],
                "basket_from_tcp_cm": [round(float(v) * 100, 1) for v in (b - tcp)],
            },
        }

    def get_status_dict(self) -> dict[str, Any]:
        with self._lock:
            prof = STEP_PROFILES[self.step_profile]
            left, right = self._arm_status("left"), self._arm_status("right")
            success = left["task"]["success"] and right["task"]["success"]
            if success:
                stage = "任务完成！左右两臂的水果都已放入各自的篮子"
            else:
                done = [s for s in SIDES if self._task(s)["success"]]
                stage = "任务：左右两臂各自抓取自己面前的水果，放入自己的篮子" + (
                    f"（{SIDE_LABEL[done[0]]}已完成）" if done else "")
            return {
                "backend": "sim",
                "robot": ROBOT_ID,
                "robot_name": "AgileX Piper 双臂",
                "scene_name": self.scene,
                "task_id": self.scene,
                "action_count": self.action_count,
                "sim_time_s": round(float(self.env.data.time), 2),
                "step_profile": self.step_profile,
                "step_cm": int(prof["xy_m"] * 100),
                "z_cm": int(prof["z_m"] * 100),
                "rot_deg": int(prof["rot_deg"]),
                "last_action": self.last_action_label,
                "warning": self.last_action_warning,
                "gripper": "closed" if (left["gripper"] == "closed" or right["gripper"] == "closed") else "open",
                "gripper_width_mm": max(left["gripper_width_mm"], right["gripper_width_mm"]),
                # Shared keys (same meaning as in the other controllers): values of the arm that
                # was driven last, so common tooling keeps working.
                "joint_positions": (left if self._last_side == "left" else right)["joint_positions"],
                "joint_degrees": (left if self._last_side == "left" else right)["joint_degrees"],
                "joint_limits_deg": np.round(np.degrees(np.stack([JOINT_LIMITS_LO, JOINT_LIMITS_HI])).T, 2).tolist(),
                "ee_position": (left if self._last_side == "left" else right)["ee_position"],
                "proprio": (left if self._last_side == "left" else right)["proprio"],
                "task": {
                    "id": self.scene, "title": "双臂水果入篮", "instruction": "左右两臂各自抓取自己面前的水果，放入自己的篮子",
                    "success": success, "stage_text": stage,
                    "in_basket_count": left["task"]["in_basket_count"] + right["task"]["in_basket_count"],
                    "total_fruits": left["task"]["total_fruits"] + right["task"]["total_fruits"],
                    "held_fruit_label": "、".join(
                        SIDE_LABEL[s] + a["task"]["held_fruit_label"] for s, a in (("left", left), ("right", right)) if a["task"]["held_fruit_label"]),
                },
                "arms": {"left": left, "right": right},
                "history": self.history[-8:],
            }

    # ------------------------------------------------------------------ rendering
    def render_jpeg(self, view: str = "wrist_left", width: int = 640, height: int = 480, quality: int = 84) -> bytes:
        with self._lock:
            if view in ("wrist_left", "left", "head"):
                return to_jpeg(self.env.render_wrist_rgb("left"), quality, width)
            if view in ("wrist_right", "right"):
                return to_jpeg(self.env.render_wrist_rgb("right"), quality, width)
            raise ValueError(f"Unknown camera view: {view}")

    def render_depth_jpeg(self, width: int = 640, height: int = 480, quality: int = 84) -> bytes:
        with self._lock:
            return to_jpeg(colorize_depth(self.env.render_wrist_depth("left")), quality, width)

    def render_third_jpeg(self, width: int = 640, quality: int = 84) -> bytes:
        with self._lock:
            return to_jpeg(self.env.render_third_rgb(), quality, width)

    def render_pose_views_b64(self, force: bool = False) -> dict[str, str]:
        """Camera images of both arms plus the overview, for the console."""
        import base64
        with self._lock:
            images = {
                "pose_front": self.env.render_third_rgb(),
                "wrist_left": self.env.render_wrist_rgb("left"),
                "wrist_right": self.env.render_wrist_rgb("right"),
                "wrist_depth_left": self.env.render_wrist_depth("left"),
                "wrist_depth_right": self.env.render_wrist_depth("right"),
            }
        out = {}
        for key, image in images.items():
            img = colorize_depth(image) if key.startswith("wrist_depth") else image
            out[key] = "data:image/jpeg;base64," + base64.b64encode(to_jpeg(img, 84, 420 if key == "pose_front" else 640)).decode("ascii")
        return out
