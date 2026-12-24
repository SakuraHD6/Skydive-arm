"""Piper single-arm discrete-action controller (MuJoCo simulation).

Maps one-click button actions onto smooth Cartesian motions of the gripper TCP.
Every motion is planned as a Cartesian delta on the current TCP pose, converted to
joint targets with damped-least-squares IK seeded from the *current* joints (which
keeps the solver in the right basin; seeding from the home pose fails for far
targets), then executed with a cosine blend at 50 Hz.

Action vocabulary (what the web buttons send):

    Cartesian step (body frame: +X forward away from base, +Y left, +Z up)
        arm_forward / arm_backward / arm_left / arm_right / arm_up / arm_down
    Wrist rotation about the tool axis (link6 local Z = approach axis)
        wrist_roll_cw / wrist_roll_ccw
    Tool approach tilt (pitch the gripper toward more/less vertical)
        tool_tilt_down / tool_tilt_up
    Gripper
        gripper_open / gripper_close
    Presets
        go_home / hover            (return to a high safe vantage above the table)
    Utility
        hold / reset
"""
from __future__ import annotations

import math
import threading
import time
from typing import Any, Callable

import numpy as np

from .piper_env import GRASP_TILT_DEG, JOINT_LIMITS_HI, JOINT_LIMITS_LO, TRANSIT_TILT_DEG, HOME_Q, PiperEnv, colorize_depth, to_jpeg

STEP_PROFILES: dict[str, dict[str, float]] = {
    "fine": {"xy_m": 0.02, "z_m": 0.02, "rot_deg": 10.0},
    "medium": {"xy_m": 0.04, "z_m": 0.03, "rot_deg": 20.0},
    "large": {"xy_m": 0.07, "z_m": 0.05, "rot_deg": 35.0},
}

# Safe Cartesian box for the TCP, in the base frame. The arm base sits at the
# back edge of the table; fruit live inside this box.
TCP_LIMITS = {
    "x": (0.08, 0.46),
    "y": (-0.30, 0.30),
    "z": (0.02, 0.42),
}
TOOL_TILT_LIMITS_DEG = (40.0, 90.0)  # below horizontal

HOVER_TCP = np.array([0.31, 0.0, 0.20])
FRUITS = ("apple", "orange", "banana")
FRUIT_LABELS = {"apple": "苹果", "orange": "橙子", "banana": "香蕉"}


def _tilt_axis(deg: float, yaw: float = 0.0) -> np.ndarray:
    """Tool approach axis for a tilt ``deg`` below horizontal, yawed about Z."""
    t = math.radians(deg)
    y = math.radians(yaw)
    return np.array([math.cos(t) * math.cos(y), math.cos(t) * math.sin(y), -math.sin(t)])


def _wrap_deg(a: float) -> float:
    return (a + 180.0) % 360.0 - 180.0


class PiperSimController:
    """Thread-safe controller owning a :class:`PiperEnv`."""

    def __init__(self, scene: str = "fruit") -> None:
        self._lock = threading.RLock()
        self.scene = scene
        self.env = PiperEnv(scene)
        self.on_control_step: Callable[[Any], None] | None = None
        self.recorder: Any = None

        self.step_profile = "medium"
        self.action_count = 0
        self.history: list[dict[str, Any]] = []
        self.last_action_label = "已就绪 (初始姿态)"
        self.last_action_warning = ""
        self.last_receipt: dict[str, str] = {"level": "info", "text": "等待控制指令..."}

        # Virtual Cartesian target the buttons move around. The arm tracks it.
        self.tilt_deg = GRASP_TILT_DEG
        self.yaw_deg = 0.0
        self.roll_deg = 0.0
        self._set_target_from_current()
        self.reset()

    # ------------------------------------------------------------------ target helpers
    def _tool_axis(self) -> np.ndarray:
        return _tilt_axis(self.tilt_deg, self.yaw_deg)

    def _set_target_from_current(self) -> None:
        self.tcp_target = self.env.tcp_pos().copy()

    def _clamp_target(self, p: np.ndarray) -> tuple[np.ndarray, list[str]]:
        out = p.copy()
        edges: list[str] = []
        for i, k in enumerate("xyz"):
            lo, hi = TCP_LIMITS[k]
            if out[i] < lo:
                edges.append(f"{k}_min"); out[i] = lo
            elif out[i] > hi:
                edges.append(f"{k}_max"); out[i] = hi
        return out, edges

    def _solve(self, target: np.ndarray) -> tuple[np.ndarray | None, float, float]:
        """IK from the current joints. Returns (q, pos_err_m, rot_err_deg); q is None if unreachable."""
        q, pe, re_deg = self.env.ik_solve(target, self._tool_axis(), q0=self.env.arm_q, roll_deg=self.roll_deg)
        return (None, pe, re_deg) if (pe > 0.006 or re_deg > 6.0) else (q, pe, re_deg)

    def _execute_target(self, seconds: float = 0.7) -> str:
        """Drive the arm so the TCP reaches ``self.tcp_target`` with the current tool axis.

        The motion is split into a high transit waypoint and the final descent so the IK is
        always seeded from a nearby pose (a direct solve from far away can land in a different
        solution branch) and so the gripper never sweeps through objects on the table.
        """
        target, edges = self._clamp_target(self.tcp_target)
        self.tcp_target = target
        cur = self.env.tcp_pos()
        # Transit height: enough to clear the fruit/basket, but kept low enough that the
        # tilted tool pose stays reachable (high targets near the workspace edge are not).
        transit_z = float(np.clip(max(target[2] + 0.10, min(cur[2], 0.22)), 0.10, 0.26))

        # Leg 1: transit above the target at a safe height.
        via = np.array([target[0], target[1], transit_z])
        q, pe, re_deg = self._solve(via)
        if q is None:
            # Fall back to a lower transit height, then to moving at the current height.
            for z_alt in (transit_z - 0.06, max(0.08, min(cur[2], target[2]))):
                via = np.array([target[0], target[1], z_alt])
                q, pe, re_deg = self._solve(via)
                if q is not None:
                    break
        if q is None:
            return "目标超出机械臂可达范围，已保持原位"
        if np.linalg.norm(via - cur) > 0.005:
            self.env.step_to(q, None, max(0.35, seconds * np.linalg.norm(via - cur) / 0.25), on_step=self.on_control_step)

        # Leg 2: descend/ascend to the target.
        q, pe, re_deg = self._solve(target)
        if q is None:
            return "目标超出机械臂可达范围，已停在安全高度"
        if np.linalg.norm(target - self.env.tcp_pos()) > 0.003:
            self.env.step_to(q, None, max(0.3, seconds * np.linalg.norm(target - via) / 0.2), on_step=self.on_control_step)

        warn = "已到达安全工作空间边界" if edges else ""
        if edges:
            warn += "（" + "、".join({"x_min": "近端", "x_max": "远端", "y_min": "右侧", "y_max": "左侧", "z_min": "桌面", "z_max": "上限"}[e] for e in edges) + "）"
        return warn

    # ------------------------------------------------------------------ lifecycle
    def reset(self) -> dict[str, Any]:
        with self._lock:
            self.env.reset()
            # Start at the hover vantage with the leaned transit pose (the vertical grasp pose
            # cannot reach this height), so every button works from the very first click.
            self.tilt_deg = TRANSIT_TILT_DEG
            self.yaw_deg = 0.0
            self.roll_deg = 0.0
            self.grip_cmd = "open"
            self.tcp_target = HOVER_TCP.copy()
            q, pe, re_deg = self._solve(HOVER_TCP)
            if q is not None:
                self.env.step_to(q, 0.035, 1.2)
            else:
                self._set_target_from_current()
            self.action_count = 0
            self.history = []
            self.last_action_label = "场景已重置 (悬停观察位)"
            self.last_action_warning = ""
            self.last_receipt = {"level": "info", "text": "场景已重置 · 机械臂回到悬停观察位，夹爪张开，水果已归位"}
            return self.get_status_dict()

    def close(self) -> None:
        with self._lock:
            self.env.close()

    # ------------------------------------------------------------------ actions
    def execute_action(self, action_id: str) -> dict[str, Any]:
        with self._lock:
            t0 = time.perf_counter()
            prof = STEP_PROFILES[self.step_profile]
            warn = ""
            label = action_id
            before = self.env.tcp_pos().copy()

            if action_id in ("step_fine", "step_medium", "step_large"):
                self.step_profile = action_id.replace("step_", "")
                names = {"fine": "精细 (2cm)", "medium": "标准 (4cm)", "large": "大步 (7cm)"}
                self.last_action_label = f"步幅切换为: {names[self.step_profile]}"
                self.last_action_warning = ""
                self.last_receipt = {"level": "info", "text": f"步幅档位已切换为 {names[self.step_profile]}"}
                return self.get_status_dict()

            if action_id == "reset":
                return self.reset()

            # Scene chips on the console send ``scene_<id>``. Only the fruit scene exists for now;
            # selecting it just resets, any other id is rejected before reaching the simulator.
            if action_id.startswith("scene_"):
                if action_id != f"scene_{self.scene}":
                    raise ValueError(f"机器人 piper 不支持场景 `{action_id[6:]}`（当前仅有 {self.scene}）")
                return self.reset()

            if action_id == "hold":
                self.env.hold(0.3)
                label = "保持当前姿态"

            elif action_id == "go_home":
                self.tilt_deg, self.yaw_deg, self.roll_deg = TRANSIT_TILT_DEG, 0.0, 0.0
                self.tcp_target = HOVER_TCP.copy()
                warn = self._execute_target(1.2)
                label = "回到悬停观察位"

            elif action_id == "hover":
                # Lift straight up to a carry height. With a grasped object the tool is
                # vertical (grasp pose); rise a little in that pose first, then lean to the
                # transit tilt (which reaches higher) only once the fruit is clear of the
                # table. Rotating in place with the fruit on the table would flick it out.
                lift_z = min(max(before[2] + 0.08, 0.20), 0.24)
                if self.tilt_deg != TRANSIT_TILT_DEG:
                    self.tcp_target = np.array([before[0], before[1], min(lift_z, before[2] + 0.06)])
                    self._execute_target(0.7)
                    self.tilt_deg = TRANSIT_TILT_DEG
                self.tcp_target = np.array([before[0], before[1], lift_z])
                warn = self._execute_target(0.9)
                label = "抬升到搬运高度"

            # ---- Cartesian steps (base frame)
            elif action_id == "arm_forward":
                self.tcp_target = before + np.array([prof["xy_m"], 0, 0]); warn = self._execute_target(); label = f"末端前进 (+{int(prof['xy_m']*100)}cm)"
            elif action_id == "arm_backward":
                self.tcp_target = before + np.array([-prof["xy_m"], 0, 0]); warn = self._execute_target(); label = f"末端后退 (-{int(prof['xy_m']*100)}cm)"
            elif action_id == "arm_left":
                self.tcp_target = before + np.array([0, prof["xy_m"], 0]); warn = self._execute_target(); label = f"末端左移 (+{int(prof['xy_m']*100)}cm)"
            elif action_id == "arm_right":
                self.tcp_target = before + np.array([0, -prof["xy_m"], 0]); warn = self._execute_target(); label = f"末端右移 (-{int(prof['xy_m']*100)}cm)"
            elif action_id == "arm_up":
                self.tcp_target = before + np.array([0, 0, prof["z_m"]]); warn = self._execute_target(); label = f"末端抬高 (+{int(prof['z_m']*100)}cm)"
            elif action_id == "arm_down":
                self.tcp_target = before + np.array([0, 0, -prof["z_m"]])
                # Near the table, switch to the vertical grasp pose: the pads then close
                # horizontally on the fruit's equator instead of squeezing it out sideways.
                if self.tcp_target[2] < 0.12 and self.tilt_deg != GRASP_TILT_DEG:
                    self.tilt_deg = GRASP_TILT_DEG
                warn = self._execute_target()
                if warn.startswith("目标超出") and self.tilt_deg != GRASP_TILT_DEG:
                    self.tilt_deg = GRASP_TILT_DEG
                    warn = self._execute_target()
                label = f"末端下降 (-{int(prof['z_m']*100)}cm)"

            # ---- Wrist / tool orientation
            elif action_id == "wrist_roll_cw":
                self.roll_deg = _wrap_deg(self.roll_deg - prof["rot_deg"]); warn = self._execute_target(0.5); label = f"腕部顺时针旋转 {int(prof['rot_deg'])}°"
            elif action_id == "wrist_roll_ccw":
                self.roll_deg = _wrap_deg(self.roll_deg + prof["rot_deg"]); warn = self._execute_target(0.5); label = f"腕部逆时针旋转 {int(prof['rot_deg'])}°"
            elif action_id == "tool_tilt_down":
                new = float(np.clip(self.tilt_deg + prof["rot_deg"], *TOOL_TILT_LIMITS_DEG))
                warn = "夹爪已到最陡俯角" if new == self.tilt_deg else ""
                self.tilt_deg = new; warn = warn or self._execute_target(0.5); label = f"夹爪俯角加大 ({int(self.tilt_deg)}°)"
            elif action_id == "tool_tilt_up":
                new = float(np.clip(self.tilt_deg - prof["rot_deg"], *TOOL_TILT_LIMITS_DEG))
                warn = "夹爪已到最平俯角" if new == self.tilt_deg else ""
                self.tilt_deg = new; warn = warn or self._execute_target(0.5); label = f"夹爪俯角减小 ({int(self.tilt_deg)}°)"

            # ---- Gripper
            elif action_id == "gripper_open":
                self.grip_cmd = "open"
                self.env.step_to(self.env.arm_q, 0.035, 0.45, on_step=self.on_control_step)
                label = "夹爪张开"
            elif action_id == "gripper_close":
                self.grip_cmd = "closed"
                held = self.env.close_gripper()
                if self.on_control_step is not None:
                    self.on_control_step(self)
                if held is None:
                    warn = "夹爪已闭合但未夹住水果（疑似抓空），请张开夹爪、将末端对准水果正上方后重新下降"
                label = "夹爪闭合" + (f" · 已夹住{FRUIT_LABELS[held]}" if held else "")
            else:
                raise ValueError(f"Unknown action_id: {action_id}")

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            self.action_count += 1
            self.last_action_label = label
            self.last_action_warning = warn
            self.last_receipt = self._build_receipt(action_id, label, warn, before)
            self.history.append({"idx": self.action_count, "action_id": action_id, "label": label, "ms": elapsed_ms, "warn": warn})
            if len(self.history) > 30:
                self.history = self.history[-30:]
            return self.get_status_dict()

    # ------------------------------------------------------------------ receipts / status
    def _build_receipt(self, action_id: str, label: str, warn: str, before: np.ndarray) -> dict[str, str]:
        after = self.env.tcp_pos()
        d = (after - before) * 100.0
        pos = f"现({after[0]*100:.0f},{after[1]*100:+.0f},{after[2]*100:.0f})cm"
        if action_id == "gripper_close":
            if warn:
                return {"level": "warn", "text": warn}
            held = self.env.grasped_fruit()
            return {"level": "ok", "text": f"{label} · 实测夹持 {FRUIT_LABELS[held] if held else ''}".strip()}
        if action_id == "gripper_open":
            return {"level": "ok", "text": f"{label} · 开度 {self.env.grip_open*1000:.0f}mm"}
        if action_id.startswith("arm_") or action_id in ("hover", "go_home"):
            if warn:
                return {"level": "warn", "text": f"{label} · {warn} · {pos}"}
            return {"level": "ok", "text": f"{label} → 实测Δ({d[0]:+.1f},{d[1]:+.1f},{d[2]:+.1f})cm · {pos}"}
        if warn:
            return {"level": "warn", "text": f"{label} · {warn}"}
        return {"level": "ok", "text": label}

    def _task(self) -> dict[str, Any]:
        in_basket = [f for f in FRUITS if self.env.fruit_in_basket(f)]
        held = self.env.grasped_fruit()
        on_table = [f for f in FRUITS if not self.env.fruit_in_basket(f) and f != held]
        success = len(in_basket) == len(FRUITS)
        if success:
            stage = "任务完成！所有水果都已放入篮子"
        elif held:
            stage = f"已夹住{FRUIT_LABELS[held]}，请抬高并移动到篮子上方后张开夹爪"
        elif in_basket:
            stage = f"已完成 {len(in_basket)}/{len(FRUITS)}，继续抓取剩余水果 ({'、'.join(FRUIT_LABELS[f] for f in on_table)})"
        else:
            stage = "任务：从桌面抓取水果放入篮子（请先将末端移到水果正上方，再下降并闭合夹爪）"
        return {
            "scene": self.scene,
            "success": success,
            "held_fruit": held,
            "held_fruit_label": FRUIT_LABELS.get(held, "") if held else "",
            "in_basket": in_basket,
            "in_basket_count": len(in_basket),
            "total_fruits": len(FRUITS),
            "robot_stable": True,
            "stage_text": stage,
        }

    def get_status_dict(self) -> dict[str, Any]:
        with self._lock:
            s = self.env.get_state()
            task = self._task()
            tcp = np.array(s["tcp_xyz"])
            # Fruit positions relative to the TCP in the base frame (what the agent reasons over)
            rel = {}
            for f in FRUITS:
                p = np.array(s[f"{f}_xyz"])
                rel[f] = {"label": FRUIT_LABELS[f], "xyz_cm": [round(float(v) * 100, 1) for v in p],
                          "from_tcp_cm": [round(float(v) * 100, 1) for v in (p - tcp)],
                          "in_basket": f in task["in_basket"]}
            b = np.array(s.get("basket_xyz", [0, 0, 0]))
            prof = STEP_PROFILES[self.step_profile]
            return {
                "backend": "sim",
                "robot": "piper",
                "scene_name": self.scene,
                "action_count": self.action_count,
                "sim_time_s": round(float(s["time_s"]), 2),
                "step_profile": self.step_profile,
                "step_cm": int(prof["xy_m"] * 100),
                "z_cm": int(prof["z_m"] * 100),
                "rot_deg": int(prof["rot_deg"]),
                "last_action": self.last_action_label,
                "warning": self.last_action_warning,
                "gripper": self.grip_cmd,
                "gripper_open_mm": round(self.env.grip_open * 1000.0, 1),
                # Keys shared with the other controllers in this project (Panda / G1), so common
                # tooling can read an arm state without knowing which arm is active.
                "robot_name": "AgileX Piper",
                "task_id": self.scene,
                "joint_positions": [round(float(v), 5) for v in s["arm_q"]],
                "joint_degrees": [round(float(math.degrees(v)), 2) for v in s["arm_q"]],
                "joint_limits_deg": np.round(np.degrees(np.stack([JOINT_LIMITS_LO, JOINT_LIMITS_HI])).T, 2).tolist(),
                "ee_position": [round(float(v), 4) for v in tcp],
                "gripper_width_mm": round(self.env.grip_open * 2000.0, 1),  # total aperture (2 fingers)
                "proprio": {
                    "arm_q_deg": [round(float(math.degrees(v)), 1) for v in s["arm_q"]],
                    "tcp_cm": [round(float(v) * 100, 1) for v in tcp],
                    "tcp_target_cm": [round(float(v) * 100, 1) for v in self.tcp_target],
                    "tool_axis": [round(float(v), 3) for v in s["tool_axis"]],
                    "tilt_deg": round(self.tilt_deg, 1),
                    "roll_deg": round(self.roll_deg, 1),
                    "gripper_open_pct": round(self.env.grip_open / 0.035 * 100.0, 1),
                    "gripper_contacts": self.env.gripper_contacts(),
                    "workspace_bounds_cm": {k: [round(v * 100, 1) for v in lim] for k, lim in TCP_LIMITS.items()},
                    "last_receipt": self.last_receipt,
                },
                "task": {**task, "id": self.scene, "title": "水果入篮", "instruction": "抓取桌面上的水果，放入篮子"},
                "telemetry": {
                    "tcp_xyz": [round(float(v), 3) for v in tcp],
                    "fruits": rel,
                    "basket_xyz_cm": [round(float(v) * 100, 1) for v in b],
                    "basket_from_tcp_cm": [round(float(v) * 100, 1) for v in (b - tcp)],
                },
                "history": self.history[-8:],
            }

    # ------------------------------------------------------------------ rendering
    def render_jpeg(self, view: str = "wrist", width: int = 640, height: int = 480, quality: int = 84) -> bytes:
        # "head"/"main"/"overview" are the names server.py and the shared snapshot builder use for
        # the first-person camera; on Piper that camera is the wrist camera.
        with self._lock:
            if view in ("wrist", "head", "main", "overview"):
                return to_jpeg(self.env.render_wrist_rgb(), quality, width)
            raise ValueError(f"Unknown camera view: {view}")

    def render_depth_jpeg(self, width: int = 640, height: int = 480, quality: int = 84) -> bytes:
        with self._lock:
            return to_jpeg(colorize_depth(self.env.render_wrist_depth()), quality, width)

    def render_third_jpeg(self, width: int = 640, quality: int = 84) -> bytes:
        with self._lock:
            return to_jpeg(self.env.render_third_rgb(), quality, width)

    def render_pose_views_b64(self, force: bool = False) -> dict[str, str]:
        """Third-person view replaces the humanoid front/side pair for the arm."""
        import base64
        with self._lock:
            jpg = to_jpeg(self.env.render_third_rgb(), 84, 420)
        return {"pose_front": "data:image/jpeg;base64," + base64.b64encode(jpg).decode("ascii")}
