"""Piper single-arm MuJoCo environment with a wrist-mounted camera and IK.

The upstream Menagerie ``piper.xml`` is kept unmodified. This module loads a scene
that includes it, injects a wrist camera into ``link6`` via :class:`mujoco.MjSpec`,
and exposes the small API the web controller needs:

    env = PiperEnv(scene="fruit")
    env.reset()
    env.ik_solve(target_pos, tool_axis) -> joint angles
    env.step_to(joint_angles, gripper, seconds)
    env.render_wrist() / env.render_depth() / env.render_third()

Conventions
-----------
* World frame = Piper base frame. The base sits on the table, table top is z=0.
* ``link6`` is the flange the gripper fingers extend from. The **tool axis** is
  ``link6`` local +Z (the direction from wrist toward the fingertips).
* The gripper opens along ``link6`` local Y; ``joint7`` in [0, 0.035] m is the
  per-finger opening (total aperture = 2 * joint7).
* MuJoCo cameras look down their own -Z, so the wrist camera is rotated so that
  camera -Z aligns with the tool axis (it looks at what the fingers point at).
"""
from __future__ import annotations

import io
import math
from pathlib import Path
from typing import Any

import mujoco
import numpy as np
from PIL import Image, ImageDraw

PIPER_ROOT = Path(__file__).resolve().parent
SCENES: dict[str, str] = {
    "fruit": "scene_fruit.xml",
}

# Tool-axis approach tilt used for table grasps, in degrees below horizontal. At 90 deg the
# finger pads close horizontally on the fruit's equator (a tilted grasp squeezes the fruit out
# along the pad faces). Every fruit and the basket in the scene are reachable at this tilt.
GRASP_TILT_DEG = 90.0
# Transit tilt: a slightly leaned tool pose gives ~6 cm more reachable height above the table
# (14 cm -> 20 cm at the fruit, 10 cm -> 18 cm over the basket), which the carry phase needs.
TRANSIT_TILT_DEG = 75.0
SEED_BANK_TILT_RANGE = (70.0, 90.0)

# Distance from the link6 flange origin to the centre of the finger pads along the tool axis.
# (Pads are at 0.09-0.12 m in the Menagerie model; the grasp centre is their midpoint.)
TCP_OFFSET_M = 0.105

# How far past first contact the gripper target keeps closing, so the pads hold the fruit with
# force instead of just touching it.
GRIP_SQUEEZE_M = 0.012

# Home / ready pose: the Menagerie "home" keyframe (arm extended forward).
HOME_Q = np.array([0.0, 1.57, -1.3485, 0.0, 0.0, 0.0], dtype=np.float64)

JOINT_LIMITS_LO = np.array([-2.618, 0.0, -2.697, -1.832, -1.22, -3.14])
JOINT_LIMITS_HI = np.array([2.618, 3.14, 0.0, 1.832, 1.22, 3.14])
LIMIT_MARGIN = 0.03

# Wrist camera: mounted on the side of the link6 flange (the real Piper wrist camera bracket
# sits beside the gripper base, not behind the flange disc). It is offset along local -Y and
# looks diagonally across the fingertips so both pads and the target are in view.
WRIST_CAM_POS = np.array([0.0, -0.095, 0.055])
WRIST_CAM_TILT_DEG = 30.0
WRIST_CAM_FOVY = 80.0


def _quat_from_tool_axis(ax: np.ndarray, y_ref: np.ndarray | None = None) -> np.ndarray:
    """Rotation (3x3, columns = local x,y,z in world) whose local +Z equals ``ax``."""
    ax = np.asarray(ax, dtype=np.float64)
    ax = ax / max(1e-9, float(np.linalg.norm(ax)))
    ref = np.array([0.0, 1.0, 0.0]) if y_ref is None else np.asarray(y_ref, dtype=np.float64)
    xd = ref - ax * float(ref @ ax)
    if np.linalg.norm(xd) < 1e-6:
        ref = np.array([1.0, 0.0, 0.0])
        xd = ref - ax * float(ref @ ax)
    xd /= np.linalg.norm(xd)
    yd = np.cross(ax, xd)
    return np.column_stack([xd, yd, ax])


def _rot_err(Rc: np.ndarray, Rd: np.ndarray) -> np.ndarray:
    return 0.5 * (
        np.cross(Rc[:, 0], Rd[:, 0]) + np.cross(Rc[:, 1], Rd[:, 1]) + np.cross(Rc[:, 2], Rd[:, 2])
    )


def _wrap_rad(a: float) -> float:
    return (a + math.pi) % (2.0 * math.pi) - math.pi


class PiperEnv:
    def __init__(self, scene: str = "fruit", render_width: int = 640, render_height: int = 480) -> None:
        if scene not in SCENES:
            raise ValueError(f"Unknown Piper scene: {scene!r} (choose from {sorted(SCENES)})")
        self.scene = scene
        self.render_size = (render_width, render_height)
        self._renderer: mujoco.Renderer | None = None
        self.model = self._load_model(PIPER_ROOT / SCENES[scene])
        self.data = mujoco.MjData(self.model)

        self.n_arm = 6
        self.arm_qadr = np.array([self.model.jnt_qposadr[self.model.joint(f"joint{i}").id] for i in range(1, 7)])
        self.arm_vadr = np.array([self.model.jnt_dofadr[self.model.joint(f"joint{i}").id] for i in range(1, 7)])
        self.grip_qadr = int(self.model.jnt_qposadr[self.model.joint("joint7").id])
        self.link6_id = self.model.body("link6").id
        self.link7_id = self.model.body("link7").id
        self.link8_id = self.model.body("link8").id
        self.fruit_bodies = [b for b in ("apple", "orange", "banana") if self._has_body(b)]
        self.basket_id = self.model.body("basket").id if self._has_body("basket") else None
        self.wrist_cam_id = self.model.camera("wrist").id
        self._jacp = np.zeros((3, self.model.nv))
        self._jacr = np.zeros((3, self.model.nv))
        self._ik_data = mujoco.MjData(self.model)
        self._seed_bank = self._load_or_build_seed_bank()
        self.reset()

    def _load_or_build_seed_bank(self) -> list[tuple[float, float, float, np.ndarray]]:
        """Seed bank cached on disk so environment creation is fast (~0.5 s)."""
        cache = PIPER_ROOT / "ik_seed_bank.npz"
        if cache.is_file():
            try:
                z = np.load(cache, allow_pickle=False)
                bank = [(float(r), float(h), float(zz), q) for r, h, zz, q in zip(z["r"], z["h"], z["z"], z["q"])]
                if bank:
                    return bank
            except Exception:
                pass
        bank = self._build_seed_bank()
        try:
            np.savez(
                cache,
                r=np.array([e[0] for e in bank]),
                h=np.array([e[1] for e in bank]),
                z=np.array([e[2] for e in bank]),
                q=np.array([e[3] for e in bank]),
            )
        except Exception:
            pass
        return bank

    def _build_seed_bank(self) -> list[tuple[float, float, float, np.ndarray]]:
        """Coarse joint-space sweep of configurations whose tool axis tilts 50-70 deg down.

        Each entry is ``(radius, heading_rad, z, q)`` for the TCP of that configuration. The
        IK uses the nearest entries (by target polar position and height) as seeds, which
        reliably lands the solver in the right solution branch for tabletop targets.
        """
        d = self._ik_data
        l7, l8, l6 = self.link7_id, self.link8_id, self.link6_id
        bank: list[tuple[float, float, float, np.ndarray]] = []
        seen: set[tuple[int, int, int]] = set()
        for j1 in np.radians(np.arange(-150, 151, 15)):
            for j2 in np.radians(np.arange(20, 161, 10)):
                for j3 in np.radians(np.arange(-160, -9, 10)):
                    for j4 in np.radians([-60, -30, 0, 30, 60]):
                        for j5 in np.radians(np.arange(-70, 71, 10)):
                            q = np.array([j1, j2, j3, j4, j5, 0.0])
                            d.qpos[self.arm_qadr] = q
                            mujoco.mj_kinematics(self.model, d)
                            R = d.xmat[l6].reshape(3, 3)
                            tz = R[:, 2]
                            tilt = math.degrees(math.asin(float(np.clip(-tz[2], -1.0, 1.0))))
                            if SEED_BANK_TILT_RANGE[0] <= tilt <= SEED_BANK_TILT_RANGE[1]:
                                tcp = d.xpos[l6] + tz * TCP_OFFSET_M
                                key = (int(round(tcp[0] / 0.05)), int(round(tcp[1] / 0.05)), int(round(tcp[2] / 0.05)))
                                if key not in seen:
                                    seen.add(key)
                                    bank.append((float(np.hypot(tcp[0], tcp[1])), float(math.atan2(tcp[1], tcp[0])), float(tcp[2]), q))
        return bank

    # ------------------------------------------------------------------ model
    def _has_body(self, name: str) -> bool:
        return mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, name) >= 0

    @staticmethod
    def _load_model(path: Path) -> mujoco.MjModel:
        spec = mujoco.MjSpec.from_file(str(path))
        link6 = spec.body("link6")
        cam = link6.add_camera()
        cam.name = "wrist"
        cam.pos = [float(v) for v in WRIST_CAM_POS]
        # Camera looks down its own -Z. Rotate 180 deg about local X so -Z aligns with the tool
        # axis (+Z of link6), then tilt a little further so the view leans toward the fingertips.
        # Compose as quaternion: q_tilt * q_flip, in wxyz order as MuJoCo expects.
        half = math.radians(WRIST_CAM_TILT_DEG) * 0.5
        q_flip = np.array([0.0, 1.0, 0.0, 0.0])  # 180 deg about X: camera -Z -> link6 +Z (tool axis)
        q_tilt = np.array([math.cos(half), 0.0, math.sin(half), 0.0])  # lean toward +X side
        q_yaw = np.array([math.cos(math.radians(25.0) * 0.5), 0.0, 0.0, math.sin(math.radians(25.0) * 0.5)])
        def qmul(a, b):
            aw, ax, ay, az = a; bw, bx, by, bz = b
            return np.array([aw*bw-ax*bx-ay*by-az*bz, aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw])
        q = qmul(q_yaw, qmul(q_tilt, q_flip))
        cam.quat = [float(v) for v in q]
        cam.fovy = WRIST_CAM_FOVY
        model = spec.compile()
        # Make contact behaviour match the reference project (soft, non-sticky grasp)
        model.opt.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
        model.opt.impratio = 10.0
        # The Menagerie gripper position actuator (kp=40) is too weak to close against the
        # finger friction + mimic equality constraint; raise stiffness and force so the pads
        # actually grip (the real Piper gripper closes with ~5 N·m of force).
        gid = model.actuator("gripper").id
        model.actuator_gainprm[gid, 0] = 300.0
        model.actuator_biasprm[gid, 1] = -300.0
        model.actuator_biasprm[gid, 2] = -6.0
        model.actuator_forcerange[gid] = [-40.0, 40.0]
        # Fingertip rubber: high friction so a tilted grasp does not slip.
        for nm in ("link7", "link8"):
            bid = model.body(nm).id
            for g in range(model.ngeom):
                if model.geom_bodyid[g] == bid and model.geom_type[g] == mujoco.mjtGeom.mjGEOM_BOX:
                    model.geom_friction[g] = [2.5, 0.05, 0.001]
        return model

    # ------------------------------------------------------------------ state
    def reset(self) -> dict[str, Any]:
        mujoco.mj_resetData(self.model, self.data)
        self.data.qpos[self.arm_qadr] = HOME_Q
        self.data.qpos[self.grip_qadr] = 0.035  # fully open
        self.data.qpos[self.grip_qadr + 1] = -0.035
        self.data.ctrl[:] = self._ctrl(HOME_Q, 0.035)
        mujoco.mj_forward(self.model, self.data)
        # Let fruits settle on the table
        for _ in range(300):
            mujoco.mj_step(self.model, self.data)
        return self.get_state()

    def _ctrl(self, arm_q: np.ndarray, grip_open: float) -> np.ndarray:
        c = np.zeros(self.model.nu, dtype=np.float64)
        c[:6] = arm_q
        c[6] = float(np.clip(grip_open, 0.0, 0.035))
        return c

    @property
    def arm_q(self) -> np.ndarray:
        return self.data.qpos[self.arm_qadr].copy()

    @property
    def grip_open(self) -> float:
        """Per-finger opening in metres (0 = closed, 0.035 = fully open)."""
        return float(self.data.qpos[self.grip_qadr])

    def tcp_pos(self) -> np.ndarray:
        """Tool centre point: centre of the finger pads' grasp region.

        The pads sit ~0.09-0.12 m ahead of the link6 flange along the tool axis, straddling
        local y = +-0.038. The grasp centre is therefore 0.105 m along the tool axis.
        """
        return self.data.xpos[self.link6_id] + self.tool_axis() * TCP_OFFSET_M

    def tool_axis(self) -> np.ndarray:
        R = self.data.xmat[self.link6_id].reshape(3, 3)
        return R[:, 2].copy()

    def wrist_pos(self) -> np.ndarray:
        return self.data.xpos[self.link6_id].copy()

    def get_state(self) -> dict[str, Any]:
        s: dict[str, Any] = {
            "time_s": float(self.data.time),
            "arm_q": self.arm_q.tolist(),
            "wrist_xyz": self.wrist_pos().tolist(),
            "tcp_xyz": self.tcp_pos().tolist(),
            "tool_axis": self.tool_axis().tolist(),
            "grip_open_m": self.grip_open,
        }
        for b in self.fruit_bodies:
            s[f"{b}_xyz"] = self.data.xpos[self.model.body(b).id].tolist()
        if self.basket_id is not None:
            s["basket_xyz"] = self.data.xpos[self.basket_id].tolist()
        return s

    # ------------------------------------------------------------------ IK
    def ik_solve(
        self,
        target_pos: np.ndarray,
        tool_axis: np.ndarray | None = None,
        q0: np.ndarray | None = None,
        iters: int = 300,
        ori_w: float = 0.6,
        multi_start: bool = True,
        roll_deg: float = 0.0,
    ) -> tuple[np.ndarray, float, float]:
        """Damped-least-squares IK for the TCP to reach ``target_pos`` with the tool axis.

        Returns ``(q, pos_err_m, rot_err_deg)``. The solver runs on a private kinematics
        buffer and never touches the live simulation state. With ``multi_start`` it retries
        from a few canonical seeds if the solve from ``q0`` stalls (local minimum / joint
        limit), which is what makes a direct solve from the outstretched home pose work.

        Position is weighted well above orientation (``ori_w``) because the Piper wrist
        (joint5 is limited to +-70 deg) cannot hold an exact approach tilt everywhere in the
        workspace; a grasp only needs the tool axis to lean downward, not an exact angle.
        """
        target = np.asarray(target_pos, dtype=np.float64)
        ax = self.tool_axis() if tool_axis is None else np.asarray(tool_axis, dtype=np.float64)
        Rd = _quat_from_tool_axis(ax)
        # Rotation about the tool approach axis is part of the IK target, not just telemetry.
        roll = math.radians(roll_deg)
        Rd = Rd @ np.array([[math.cos(roll), -math.sin(roll), 0.0],
                            [math.sin(roll), math.cos(roll), 0.0], [0.0, 0.0, 1.0]])
        seed0 = self.arm_q if q0 is None else np.asarray(q0, dtype=np.float64)
        seeds = [seed0]
        if multi_start and self._seed_bank:
            # Rank the precomputed downward-tilt configurations by closeness to the target
            # in (x, y, z); take the top few as IK seeds.
            tgt_r = float(np.hypot(target[0], target[1]))
            tgt_h = math.atan2(target[1], target[0]) if tgt_r > 1e-6 else 0.0
            ranked = sorted(
                self._seed_bank,
                key=lambda e: (e[0] - tgt_r) ** 2 + (0.25 * _wrap_rad(e[1] - tgt_h)) ** 2 + (e[2] - target[2]) ** 2,
            )
            for e in ranked[:4]:
                seeds.append(e[3])
        best: tuple[np.ndarray, float, float] | None = None
        for seed in seeds:
            res = self._ik_from(target, Rd, np.clip(seed, JOINT_LIMITS_LO + LIMIT_MARGIN, JOINT_LIMITS_HI - LIMIT_MARGIN), iters, ori_w)
            if best is None or res[1] + 0.002 * res[2] < best[1] + 0.002 * best[2]:
                best = res
            if best[1] < 0.002 and best[2] < 3.0:
                break
        assert best is not None
        return best

    def _ik_from(self, target: np.ndarray, Rd: np.ndarray, q: np.ndarray, iters: int, ori_w: float) -> tuple[np.ndarray, float, float]:
        lo = JOINT_LIMITS_LO + LIMIT_MARGIN
        hi = JOINT_LIMITS_HI - LIMIT_MARGIN
        kd = self._ik_data
        kd.qpos[:] = self.data.qpos
        l7, l8 = self.link7_id, self.link8_id
        pos_err = rot_err = float("inf")
        for it in range(iters):
            kd.qpos[self.arm_qadr] = q
            mujoco.mj_kinematics(self.model, kd)
            mujoco.mj_comPos(self.model, kd)
            Rc = kd.xmat[self.link6_id].reshape(3, 3)
            tcp = kd.xpos[self.link6_id] + Rc[:, 2] * TCP_OFFSET_M
            ep = target - tcp
            eR = _rot_err(Rc, Rd)
            pos_err = float(np.linalg.norm(ep))
            rot_err = float(np.linalg.norm(eR))
            if pos_err < 1e-4 and rot_err < 2e-3:
                break
            mujoco.mj_jacBody(self.model, kd, self._jacp, self._jacr, self.link6_id)
            J = np.vstack([self._jacp[:, self.arm_vadr], ori_w * self._jacr[:, self.arm_vadr]])
            dq = J.T @ np.linalg.solve(J @ J.T + 2e-4 * np.eye(6), np.concatenate([ep, ori_w * eR]))
            # Adaptive step: allow bigger steps while far from the target.
            step = 0.25 if pos_err > 0.05 else 0.1
            q = np.clip(q + np.clip(dq, -step, step), lo, hi)
        return q, pos_err, math.degrees(rot_err)

    def reachable(self, target_pos: np.ndarray, tool_axis: np.ndarray | None = None) -> bool:
        _, pe, re_deg = self.ik_solve(target_pos, tool_axis, q0=self.arm_q)
        return pe < 0.004 and re_deg < 4.0

    # ------------------------------------------------------------------ stepping
    def step_to(self, arm_q: np.ndarray, grip_open: float | None = None, seconds: float = 0.6, on_step=None) -> None:
        """Cosine-interpolate joint targets to ``arm_q`` and step physics for ``seconds``.

        ``grip_open=None`` keeps the gripper target exactly as it is (so a grasped object is
        not released when the arm moves).
        """
        q0 = self.arm_q
        g1 = self.data.ctrl[6] if grip_open is None else float(np.clip(grip_open, 0.0, 0.035))
        # Start the gripper ramp from the *current target*, not the measured opening: while
        # holding an object the target is deliberately below the measured opening (squeeze),
        # and ramping from the measured value would re-squeeze and push the object out.
        g0 = self.data.ctrl[6]
        if grip_open is not None and abs(g0 - g1) > 1e-9:
            g0 = self.grip_open  # explicit open/close command: ramp from where the pads are
        steps = max(4, int(round(seconds * 50)))
        for i in range(1, steps + 1):
            a = 0.5 - 0.5 * math.cos(math.pi * i / steps)
            self.data.ctrl[:] = self._ctrl((1.0 - a) * q0 + a * arm_q, (1.0 - a) * g0 + a * g1)
            for _ in range(20):  # 50 Hz control, 1 kHz physics
                mujoco.mj_step(self.model, self.data)
            if on_step is not None:
                on_step(self)
        self.data.ctrl[:] = self._ctrl(arm_q, g1)

    def hold(self, seconds: float = 0.3) -> None:
        steps = max(1, int(round(seconds * 50)))
        for _ in range(steps):
            for _ in range(20):
                mujoco.mj_step(self.model, self.data)

    def close_gripper(self, seconds: float = 1.2) -> str | None:
        """Close the gripper until it stalls on an object, like a real gripper with current
        sensing would. Closing all the way to 0 would squeeze a grasped object out.

        Returns the name of the grasped fruit (both pads in contact) or ``None``.
        """
        g = self.grip_open
        stall_frames = 0
        steps = int(round(seconds * 50))
        for _ in range(steps):
            g = max(0.0, g - 0.035 / 0.5 * 0.02)  # full stroke in ~0.5 s
            self.data.ctrl[6] = g
            for _ in range(20):
                mujoco.mj_step(self.model, self.data)
            if self.grasped_fruit() is not None:
                stall_frames += 1
                if stall_frames >= 4:
                    break
        # Keep squeezing a little past contact so the pads hold with force (a target equal to
        # the current opening would apply zero grip force and the fruit would slip out).
        self.data.ctrl[6] = max(0.0, self.grip_open - GRIP_SQUEEZE_M)
        for _ in range(10):
            mujoco.mj_step(self.model, self.data)
        return self.grasped_fruit()

    # ------------------------------------------------------------------ contacts / task
    def gripper_contacts(self) -> dict[str, list[str]]:
        """Which fruit bodies touch each finger pad."""
        out: dict[str, list[str]] = {"link7": [], "link8": []}
        m, d = self.model, self.data
        fruit_ids = {self.model.body(b).id: b for b in self.fruit_bodies}
        for c in d.contact:
            if c.dist > 0.0:
                continue
            a, b = int(m.geom_bodyid[c.geom[0]]), int(m.geom_bodyid[c.geom[1]])
            for finger, other in ((a, b), (b, a)):
                fname = m.body(finger).name if finger < m.nbody else ""
                if fname in out and other in fruit_ids:
                    if fruit_ids[other] not in out[fname]:
                        out[fname].append(fruit_ids[other])
        return out

    def grasped_fruit(self) -> str | None:
        c = self.gripper_contacts()
        both = set(c["link7"]) & set(c["link8"])
        return sorted(both)[0] if both else None

    def fruit_in_basket(self, name: str) -> bool:
        if self.basket_id is None:
            return False
        b = self.data.xpos[self.basket_id]
        p = self.data.xpos[self.model.body(name).id]
        return bool(abs(p[0] - b[0]) < 0.07 and abs(p[1] - b[1]) < 0.05 and 0.0 < p[2] - b[2] < 0.09)

    # ------------------------------------------------------------------ rendering
    def _ensure_renderer(self) -> mujoco.Renderer:
        if self._renderer is None:
            self._renderer = mujoco.Renderer(self.model, height=self.render_size[1], width=self.render_size[0])
        return self._renderer

    def render_wrist_rgb(self) -> np.ndarray:
        r = self._ensure_renderer()
        r.disable_depth_rendering()
        r.update_scene(self.data, camera=self.wrist_cam_id)
        r.scene.flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        r.scene.flags[mujoco.mjtRndFlag.mjRND_REFLECTION] = 0
        return r.render()

    def render_wrist_depth(self) -> np.ndarray:
        r = self._ensure_renderer()
        r.enable_depth_rendering()
        try:
            r.update_scene(self.data, camera=self.wrist_cam_id)
            return r.render()
        finally:
            r.disable_depth_rendering()

    def render_third_rgb(self) -> np.ndarray:
        r = self._ensure_renderer()
        r.disable_depth_rendering()
        cam = mujoco.MjvCamera()
        cam.type = mujoco.mjtCamera.mjCAMERA_FREE
        cam.lookat[:] = (0.22, 0.0, 0.12)
        cam.distance = 1.25
        cam.azimuth = 150.0
        cam.elevation = -32.0
        r.update_scene(self.data, camera=cam)
        r.scene.flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        r.scene.flags[mujoco.mjtRndFlag.mjRND_REFLECTION] = 0
        return r.render()

    def close(self) -> None:
        if self._renderer is not None:
            try:
                self._renderer.close()
            except Exception:
                pass
            self._renderer = None


# ---------------------------------------------------------------------- JPEG helpers
_TURBO_X = np.array([0.0, 0.20, 0.42, 0.65, 0.85, 1.0], dtype=np.float32)
_TURBO_RGB = np.array(
    [[239, 68, 68], [250, 165, 38], [250, 232, 72], [52, 211, 153], [56, 130, 246], [30, 41, 82]], dtype=np.float32
)


def colorize_depth(depth_m: np.ndarray, d_min: float = 0.05, d_max: float = 0.6, title: str = "Wrist Depth (m)") -> Image.Image:
    valid = np.isfinite(depth_m) & (depth_m > 0.0)
    t = np.clip((depth_m - d_min) / max(1e-6, d_max - d_min), 0.0, 1.0)
    h, w = depth_m.shape
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    for ch in range(3):
        rgb[..., ch] = np.interp(t, _TURBO_X, _TURBO_RGB[:, ch]).astype(np.uint8)
    rgb[~valid] = np.array([15, 23, 42], dtype=np.uint8)
    im = Image.fromarray(rgb)
    draw = ImageDraw.Draw(im)
    x0, y0, bw, bh = 14, max(20, h - 30), 200, 10
    draw.rectangle([x0 - 6, y0 - 14, x0 + bw + 18, y0 + bh + 14], fill=(10, 15, 28))
    for i in range(bw):
        u = i / max(1, bw - 1)
        col = tuple(int(np.interp(u, _TURBO_X, _TURBO_RGB[:, c])) for c in range(3))
        draw.line([(x0 + i, y0), (x0 + i, y0 + bh)], fill=col)
    draw.text((x0, y0 - 12), title, fill=(226, 232, 240))
    for frac in (0.0, 0.5, 1.0):
        draw.text((x0 + int(frac * (bw - 18)), y0 + bh + 2), f"{d_min + frac * (d_max - d_min):.2f}", fill=(148, 163, 184))
    return im


def to_jpeg(img: np.ndarray | Image.Image, quality: int = 84, width: int | None = None) -> bytes:
    im = Image.fromarray(img) if isinstance(img, np.ndarray) else img
    if width is not None and im.width > width:
        im = im.resize((width, max(1, int(round(im.height * width / im.width)))), Image.Resampling.BILINEAR)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()
