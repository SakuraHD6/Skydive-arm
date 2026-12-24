"""Two side-by-side AgileX Piper arms in one MuJoCo scene, each driven independently.

The upstream Menagerie ``piper.xml`` is kept unmodified and cannot simply be included twice
(joint and actuator names would clash), so the robot is attached twice at load time with
:meth:`mujoco.MjSpec.attach`: once with the ``R_`` prefix at the right base and once with
the ``L_`` prefix at the left base.

Both arms are the same model and differ only by a translation, so inverse kinematics does not
depend on where the base is. Each arm therefore reuses the single-arm solver and its cached
seed bank from :mod:`piper_env`: a target is expressed in that arm's base frame, solved on
the single-arm model, and the resulting joint angles are written to the matching joints of
the shared model.

Layout (world frame, +X forward away from the operator, +Y left, table top at z=0):

    right arm base at (0, -BASE_SPACING / 2, 0)      left arm base at (0, +BASE_SPACING / 2, 0)

Both arms face +X. Each arm reaches about y = +-0.30 m around its own base, so with
``BASE_SPACING = 0.90`` m the two working areas do not overlap.
"""
from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import mujoco
import numpy as np
from PIL import Image, ImageDraw

from .piper_env import (
    GRASP_TILT_DEG,
    GRIP_SQUEEZE_M,
    HOME_Q,
    JOINT_LIMITS_HI,
    JOINT_LIMITS_LO,
    TCP_OFFSET_M,
    TRANSIT_TILT_DEG,
    WRIST_CAM_FOVY,
    WRIST_CAM_POS,
    WRIST_CAM_TILT_DEG,
    PiperEnv,
    colorize_depth,
    to_jpeg,
)

PIPER_ROOT = Path(__file__).resolve().parent
SCENES: dict[str, str] = {
    "fruit_dual": "scene_fruit_dual.xml",
}

BASE_SPACING = 0.90
SIDES = ("left", "right")
SIDE_PREFIX = {"left": "L_", "right": "R_"}
SIDE_LABEL = {"left": "左臂", "right": "右臂"}
# Base offset of each arm in the world frame (see module docstring).
BASE_OFFSET = {
    "left": np.array([0.0, BASE_SPACING / 2.0, 0.0]),
    "right": np.array([0.0, -BASE_SPACING / 2.0, 0.0]),
}

# Safe Cartesian box for the TCP, in each arm's own base frame (same as the single arm).
TCP_LIMITS = {
    "x": (0.08, 0.46),
    "y": (-0.30, 0.30),
    "z": (0.02, 0.42),
}
HOVER_TCP = np.array([0.31, 0.0, 0.20])  # in the arm's base frame
FRUITS = ("apple", "orange", "banana")
FRUIT_LABELS = {"apple": "苹果", "orange": "橙子", "banana": "香蕉"}


def world_to_base(side: str, p_world: np.ndarray) -> np.ndarray:
    """World position -> the same point expressed in the arm's base frame."""
    return np.asarray(p_world, dtype=np.float64) - BASE_OFFSET[side]


def base_to_world(side: str, p_base: np.ndarray) -> np.ndarray:
    return np.asarray(p_base, dtype=np.float64) + BASE_OFFSET[side]


def _quat_mul(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    aw, ax, ay, az = a
    bw, bx, by, bz = b
    return np.array([
        aw * bw - ax * bx - ay * by - az * bz,
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
    ])


def _wrist_camera_quat() -> list[float]:
    """Same wrist-camera orientation as the single arm (see ``piper_env._load_model``)."""
    half = math.radians(WRIST_CAM_TILT_DEG) * 0.5
    q_flip = np.array([0.0, 1.0, 0.0, 0.0])
    q_tilt = np.array([math.cos(half), 0.0, math.sin(half), 0.0])
    q_yaw = np.array([math.cos(math.radians(25.0) * 0.5), 0.0, 0.0, math.sin(math.radians(25.0) * 0.5)])
    q = _quat_mul(q_yaw, _quat_mul(q_tilt, q_flip))
    return [float(v) for v in q]


def _tune_gripper(model: mujoco.MjModel, actuator_name: str, finger_bodies: tuple[str, str]) -> None:
    """Apply the single-arm gripper tuning (stiffness, force, fingertip friction) to one arm.

    The Menagerie gripper actuator (kp=40) is too weak to close against finger friction and
    the mimic constraint, so the single-arm environment raises it. Both arms need the same
    treatment, otherwise a grasp would behave differently on the left and on the right.
    """
    gid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, actuator_name)
    if gid < 0:
        raise ValueError(f"Actuator {actuator_name!r} not found in the dual-arm model")
    model.actuator_gainprm[gid, 0] = 300.0
    model.actuator_biasprm[gid, 1] = -300.0
    model.actuator_biasprm[gid, 2] = -6.0
    model.actuator_forcerange[gid] = [-40.0, 40.0]
    for name in finger_bodies:
        bid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, name)
        for g in range(model.ngeom):
            if model.geom_bodyid[g] == bid and model.geom_type[g] == mujoco.mjtGeom.mjGEOM_BOX:
                model.geom_friction[g] = [2.5, 0.05, 0.001]


class ArmView:
    """One arm's slice of the shared dual-arm model.

    It answers the same questions ``PiperEnv`` answers about a single arm (joint addresses,
    TCP pose, tool axis, gripper opening) and exposes the same motion primitives, so a
    controller can drive either arm through one interface without knowing about the other.
    """

    def __init__(self, env: "PiperDualEnv", side: str) -> None:
        self.env = env
        self.side = side
        model = env.model
        pre = SIDE_PREFIX[side]

        def jid(name: str) -> int:
            return mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, pre + name)

        self.arm_qadr = np.array([model.jnt_qposadr[jid(f"joint{i}")] for i in range(1, 7)])
        self.arm_vadr = np.array([model.jnt_dofadr[jid(f"joint{i}")] for i in range(1, 7)])
        self.grip_qadr = int(model.jnt_qposadr[jid("joint7")])
        self.grip_act = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, pre + "gripper")
        # Each arm's actuators are one contiguous block: joint1..joint6 then the gripper.
        self.arm_act = np.arange(self.grip_act - 6, self.grip_act)
        self.link6_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, pre + "link6")
        self.link7_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, pre + "link7")
        self.link8_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, pre + "link8")
        self.wrist_cam_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_CAMERA, pre + "wrist")
        self.base_offset = BASE_OFFSET[side].copy()
        self._finger_body_ids = (self.link7_id, self.link8_id)

    # ------------------------------------------------------------------ state
    @property
    def arm_q(self) -> np.ndarray:
        return self.env.data.qpos[self.arm_qadr].copy()

    @property
    def grip_open(self) -> float:
        """Per-finger opening in metres (0 = closed, 0.035 = fully open)."""
        return float(self.env.data.qpos[self.grip_qadr])

    @property
    def grip_target(self) -> float:
        return float(self.env.data.ctrl[self.grip_act])

    def tool_axis(self) -> np.ndarray:
        return self.env.data.xmat[self.link6_id].reshape(3, 3)[:, 2].copy()

    def wrist_pos(self) -> np.ndarray:
        """Flange position in the arm's base frame."""
        return world_to_base(self.side, self.env.data.xpos[self.link6_id])

    def tcp_pos(self) -> np.ndarray:
        """Tool centre point (middle of the finger pads) in the arm's base frame."""
        tcp_world = self.env.data.xpos[self.link6_id] + self.tool_axis() * TCP_OFFSET_M
        return world_to_base(self.side, tcp_world)

    def get_state(self) -> dict[str, Any]:
        return {
            "arm_q": self.arm_q.tolist(),
            "wrist_xyz": self.wrist_pos().tolist(),
            "tcp_xyz": self.tcp_pos().tolist(),
            "tool_axis": self.tool_axis().tolist(),
            "grip_open_m": self.grip_open,
        }

    # ------------------------------------------------------------------ inverse kinematics
    def ik_solve(self, target_base: np.ndarray, tool_axis: np.ndarray | None = None,
                 q0: np.ndarray | None = None, roll_deg: float = 0.0) -> tuple[np.ndarray, float, float]:
        """Damped-least-squares IK in this arm's base frame. Returns ``(q, pos_err_m, rot_err_deg)``.

        The solve runs on the single-arm model (bases are pure translations, so the joint
        angles do not depend on the base position) and never touches the live simulation.
        """
        return self.env.single.ik_solve(np.asarray(target_base, dtype=np.float64), tool_axis, q0=q0, roll_deg=roll_deg)

    def reachable(self, target_base: np.ndarray, tool_axis: np.ndarray | None = None) -> bool:
        _, pe, re_deg = self.ik_solve(target_base, tool_axis, q0=self.arm_q)
        return pe < 0.004 and re_deg < 4.0

    # ------------------------------------------------------------------ motion
    def step_to(self, arm_q: np.ndarray, grip_open: float | None = None, seconds: float = 0.6,
                on_step=None) -> None:
        """Cosine-interpolate this arm's joint targets to ``arm_q`` and step physics.

        Only this arm's actuators are written. The other arm's joint targets keep their
        current values, so it holds its pose (and anything it is holding) while this one moves.
        ``grip_open=None`` leaves this arm's gripper target unchanged.
        """
        env = self.env
        q0 = self.arm_q
        g1 = self.grip_target if grip_open is None else float(np.clip(grip_open, 0.0, 0.035))
        # Ramp an explicit open/close command from where the pads are, not from the squeeze
        # target (same reasoning as the single arm).
        g0 = self.grip_target
        if grip_open is not None and abs(g0 - g1) > 1e-9:
            g0 = self.grip_open
        ctrl = env.data.ctrl.copy()  # includes the other arm's targets, kept as they are
        steps = max(4, int(round(seconds * 50)))
        for i in range(1, steps + 1):
            a = 0.5 - 0.5 * math.cos(math.pi * i / steps)
            ctrl[self.arm_act] = (1.0 - a) * q0 + a * arm_q
            ctrl[self.grip_act] = (1.0 - a) * g0 + a * g1
            env.data.ctrl[:] = ctrl
            env.step_control_step(on_step, self)
        ctrl[self.arm_act] = arm_q
        ctrl[self.grip_act] = g1
        env.data.ctrl[:] = ctrl

    def hold(self, seconds: float = 0.3) -> None:
        self.env.hold(seconds)

    def close_gripper(self, seconds: float = 1.2) -> str | None:
        """Close this gripper until it stalls on an object. Returns the grasped fruit or None.

        Only this arm's gripper target is lowered; joint targets of both arms are untouched.
        """
        env = self.env
        g = self.grip_open
        stall_frames = 0
        for _ in range(int(round(seconds * 50))):
            g = max(0.0, g - 0.035 / 0.5 * 0.02)  # full stroke in ~0.5 s
            env.data.ctrl[self.grip_act] = g
            env.step_control_step(None, self)
            if self.grasped_fruit() is not None:
                stall_frames += 1
                if stall_frames >= 4:
                    break
        # Keep squeezing a little past contact so the pads hold with force.
        env.data.ctrl[self.grip_act] = max(0.0, self.grip_open - GRIP_SQUEEZE_M)
        env.step_control_step(None, self, repeat=10)
        return self.grasped_fruit()

    # ------------------------------------------------------------------ contacts / task
    def gripper_contacts(self) -> dict[str, list[str]]:
        """Which fruit bodies touch each finger pad of this arm."""
        out: dict[str, list[str]] = {"link7": [], "link8": []}
        m, d = self.env.model, self.env.data
        fruit_ids = self.env.fruit_id_by_side[self.side]
        for c in d.contact:
            if c.dist > 0.0:
                continue
            a, b = int(m.geom_bodyid[c.geom[0]]), int(m.geom_bodyid[c.geom[1]])
            for finger, other in ((a, b), (b, a)):
                fname = "link7" if finger == self.link7_id else ("link8" if finger == self.link8_id else "")
                if fname and other in fruit_ids and fruit_ids[other] not in out[fname]:
                    out[fname].append(fruit_ids[other])
        return out

    def grasped_fruit(self) -> str | None:
        c = self.gripper_contacts()
        both = set(c["link7"]) & set(c["link8"])
        return sorted(both)[0] if both else None

    def fruit_in_basket(self, name: str) -> bool:
        env = self.env
        p = env.data.xpos[env.model.body(SIDE_PREFIX[self.side] + name).id]
        b = env.data.xpos[env.basket_ids[self.side]]
        return bool(abs(p[0] - b[0]) < 0.07 and abs(p[1] - b[1]) < 0.05 and 0.0 < p[2] - b[2] < 0.09)


class PiperDualEnv:
    """MuJoCo scene with two independent Piper arms sharing one table."""

    def __init__(self, scene: str = "fruit_dual", render_width: int = 640, render_height: int = 480) -> None:
        if scene not in SCENES:
            raise ValueError(f"Unknown Piper dual-arm scene: {scene!r} (choose from {sorted(SCENES)})")
        self.scene = scene
        self.render_size = (render_width, render_height)
        self._renderer: mujoco.Renderer | None = None
        # The single-arm environment provides the IK solver and its cached seed bank.
        self.single = PiperEnv("fruit")
        self.single.close()
        self.model = self._load_model(PIPER_ROOT / SCENES[scene])
        self.data = mujoco.MjData(self.model)
        self.arms: dict[str, ArmView] = {side: ArmView(self, side) for side in SIDES}
        # Fruit and baskets are prefixed per arm: L_apple, R_basket, ...
        self.fruit_id_by_side = {
            side: {self.model.body(SIDE_PREFIX[side] + f).id: f for f in FRUITS if self._has_body(SIDE_PREFIX[side] + f)}
            for side in SIDES
        }
        self.basket_ids = {side: self.model.body(SIDE_PREFIX[side] + "basket").id for side in SIDES}
        self.reset()

    # ------------------------------------------------------------------ model
    def _has_body(self, name: str) -> bool:
        return mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, name) >= 0

    @staticmethod
    def _load_model(path: Path) -> mujoco.MjModel:
        spec = mujoco.MjSpec.from_file(str(path))
        robot = PIPER_ROOT / "piper.xml"
        # The scene declares one mounting frame per arm (right_base / left_base).
        for side, pre in (("right", SIDE_PREFIX["right"]), ("left", SIDE_PREFIX["left"])):
            arm = mujoco.MjSpec.from_file(str(robot))
            frame = spec.frame(side + "_base")
            if frame is None:
                raise ValueError(f"Scene {path.name} is missing the {side}_base frame")
            spec.attach(arm, prefix=pre, frame=frame)
        # A wrist camera per arm (MuJoCo cameras must be declared inside the body they are
        # attached to; upstream piper.xml stays unmodified).
        cam_quat = _wrist_camera_quat()
        for side, pre in (("left", SIDE_PREFIX["left"]), ("right", SIDE_PREFIX["right"])):
            cam = spec.body(pre + "link6").add_camera()
            cam.name = pre + "wrist"
            cam.pos = [float(v) for v in WRIST_CAM_POS]
            cam.quat = cam_quat
            cam.fovy = WRIST_CAM_FOVY
        model = spec.compile()
        # Same contact behaviour as the single arm (the attach kept the parent's defaults
        # where they differed, so set the values the single arm relies on explicitly).
        model.opt.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
        model.opt.impratio = 10.0
        for side, pre in (("left", SIDE_PREFIX["left"]), ("right", SIDE_PREFIX["right"])):
            _tune_gripper(model, pre + "gripper", (pre + "link7", pre + "link8"))
        return model

    # ------------------------------------------------------------------ lifecycle
    def reset(self) -> None:
        """Put both arms at their hover pose with open grippers and return all fruit to the table."""
        mujoco.mj_resetData(self.model, self.data)
        ctrl = np.zeros(self.model.nu)
        for side, arm in self.arms.items():
            self.data.qpos[arm.arm_qadr] = HOME_Q
            self.data.qpos[arm.grip_qadr] = 0.035
            self.data.qpos[arm.grip_qadr + 1] = -0.035
            ctrl[arm.arm_act] = HOME_Q
            ctrl[arm.grip_act] = 0.035
        self.data.ctrl[:] = ctrl
        mujoco.mj_forward(self.model, self.data)
        for _ in range(300):  # let the fruit settle on the table
            mujoco.mj_step(self.model, self.data)

    def step_control_step(self, on_step=None, arm: "ArmView | None" = None, repeat: int = 1) -> None:
        """Advance physics by ``repeat`` 50 Hz control steps (20 physics steps each)."""
        for _ in range(repeat):
            for _ in range(20):
                mujoco.mj_step(self.model, self.data)
            if on_step is not None:
                on_step(arm if arm is not None else self)

    def hold(self, seconds: float = 0.3) -> None:
        self.step_control_step(None, None, repeat=max(1, int(round(seconds * 50))))

    def close(self) -> None:
        if self._renderer is not None:
            try:
                self._renderer.close()
            except Exception:
                pass
            self._renderer = None
        self.single.close()

    # ------------------------------------------------------------------ rendering
    def _ensure_renderer(self) -> mujoco.Renderer:
        if self._renderer is None:
            self._renderer = mujoco.Renderer(self.model, height=self.render_size[1], width=self.render_size[0])
        return self._renderer

    def render_wrist_rgb(self, side: str) -> np.ndarray:
        r = self._ensure_renderer()
        r.disable_depth_rendering()
        r.update_scene(self.data, camera=self.arms[side].wrist_cam_id)
        r.scene.flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        r.scene.flags[mujoco.mjtRndFlag.mjRND_REFLECTION] = 0
        return r.render()

    def render_wrist_depth(self, side: str) -> np.ndarray:
        r = self._ensure_renderer()
        r.enable_depth_rendering()
        try:
            r.update_scene(self.data, camera=self.arms[side].wrist_cam_id)
            return r.render()
        finally:
            r.disable_depth_rendering()

    def render_third_rgb(self) -> np.ndarray:
        """Overview of the whole table with both arms."""
        r = self._ensure_renderer()
        r.disable_depth_rendering()
        cam = mujoco.MjvCamera()
        cam.type = mujoco.mjtCamera.mjCAMERA_FREE
        cam.lookat[:] = (0.22, 0.0, 0.10)
        cam.distance = 2.35
        cam.azimuth = 150.0
        cam.elevation = -38.0
        r.update_scene(self.data, camera=cam)
        r.scene.flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        r.scene.flags[mujoco.mjtRndFlag.mjRND_REFLECTION] = 0
        return r.render()
