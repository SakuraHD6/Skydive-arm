"""Native MuJoCo Franka Emika Panda simulation controller."""

from __future__ import annotations

import base64
import io
from pathlib import Path
from typing import Any

import mujoco
import numpy as np
from PIL import Image

from .kinematics import PandaKinematics
from .tasks import get_task


STEP_PROFILES = {
    "fine": {"translation_m": 0.01, "joint_deg": 2.0, "gripper_mm": 5.0},
    "medium": {"translation_m": 0.02, "joint_deg": 5.0, "gripper_mm": 10.0},
    "large": {"translation_m": 0.05, "joint_deg": 10.0, "gripper_mm": 20.0},
}
HOME = np.array([0.0, -0.35, 0.0, -2.0, 0.0, 1.75, 0.785398])


class PandaController:
    """Single-owner controller; all calls must arrive on the MuJoCo worker thread."""

    def __init__(self, task_id: str = "block") -> None:
        self.task = get_task(task_id)
        self.model = mujoco.MjModel.from_xml_path(str(self.task.scene))
        self.data = mujoco.MjData(self.model)
        self.kinematics = PandaKinematics(self.model, self.data)
        self.arm_qpos = self.kinematics.qpos_ids
        self.finger_qpos = np.array([
            self.model.jnt_qposadr[mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_JOINT, name)]
            for name in ("finger_joint1", "finger_joint2")
        ])
        self.object_id = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, self.task.object_body)
        self.object_qpos = self.model.jnt_qposadr[mujoco.mj_name2id(
            self.model, mujoco.mjtObj.mjOBJ_JOINT, "target_block_free"
        )]
        self.step_profile = "medium"
        self.action_count = 0
        self.last_action = "Panda 仿真已就绪"
        self.warning = ""
        self._success_frames = 0
        self._renderers: dict[tuple[int, int], mujoco.Renderer] = {}
        self._initial_object_position: np.ndarray | None = None
        self.recorder = None
        self.on_control_step = None
        self.reset()

    def _set_targets(self, joints: np.ndarray, gripper_mm: float) -> None:
        self.data.ctrl[:7] = np.clip(joints, self.kinematics.safe_limits[:, 0], self.kinematics.safe_limits[:, 1])
        self.data.ctrl[7] = float(np.clip(gripper_mm / 80.0 * 255.0, 0, 255))

    def reset(self) -> dict[str, Any]:
        mujoco.mj_resetData(self.model, self.data)
        self.data.qpos[self.arm_qpos] = HOME
        self.data.qpos[self.finger_qpos] = 0.04
        self._set_targets(HOME, 80.0)
        mujoco.mj_forward(self.model, self.data)
        for _ in range(400):
            mujoco.mj_step(self.model, self.data)
        self.action_count = 0
        self.last_action = f"已加载：{self.task.title}"
        self.warning = ""
        self._success_frames = 0
        self._initial_object_position = self.data.xpos[self.object_id].copy()
        return self.get_status_dict()

    def close(self) -> None:
        for renderer in self._renderers.values():
            renderer.close()
        self._renderers.clear()

    def _move(self, joints: np.ndarray, gripper_mm: float, label: str) -> None:
        start = self.kinematics.joints()
        joints = np.asarray(joints, dtype=np.float64)
        if joints.shape != (7,) or not np.all(np.isfinite(joints)):
            raise ValueError("关节目标必须是 7 个有限数值")
        low, high = self.kinematics.safe_limits.T
        if np.any(joints < low - 1e-6) or np.any(joints > high + 1e-6):
            index = int(np.argmax(np.maximum(low - joints, joints - high)))
            raise ValueError(f"J{index + 1} 目标超出关节安全限位，动作已拒绝")
        # Interpolate at <= 1.2 rad/s rather than jumping to an IK target.
        duration = max(0.35, float(np.max(np.abs(joints - start))) / 1.2)
        steps = max(175, int(np.ceil(duration / self.model.opt.timestep)))
        for index in range(steps):
            ratio = min(1.0, (index + 1) / steps)
            self._set_targets(start + (joints - start) * ratio, gripper_mm)
            mujoco.mj_step(self.model, self.data)
            if self.on_control_step is not None:
                self.on_control_step()
        self.action_count += 1
        self.last_action = label

    def _gripper_mm(self) -> float:
        return float(np.mean(self.data.qpos[self.finger_qpos]) * 2000.0)

    def execute_action(self, action_id: str) -> dict[str, Any]:
        self.warning = ""
        if action_id == "reset":
            return self.reset()
        if action_id.startswith("step_"):
            profile = action_id.removeprefix("step_")
            if profile not in STEP_PROFILES:
                raise ValueError(f"未知步幅: {profile}")
            self.step_profile = profile
            self.last_action = f"已切换{profile}步幅"
            return self.get_status_dict()
        if action_id == "hold":
            self._set_targets(self.kinematics.joints(), self._gripper_mm())
            self.last_action = "保持当前关节与夹爪"
            return self.get_status_dict()

        step = STEP_PROFILES[self.step_profile]
        joints = self.kinematics.joints()
        gripper = self._gripper_mm()
        translations = {
            "forward": np.array([1.0, 0, 0]), "backward": np.array([-1.0, 0, 0]),
            "left": np.array([0, 1.0, 0]), "right": np.array([0, -1.0, 0]),
            "up": np.array([0, 0, 1.0]), "down": np.array([0, 0, -1.0]),
        }
        if action_id in translations:
            joints = self.kinematics.solve_translation(translations[action_id] * step["translation_m"])
            label = f"末端 {action_id} {step['translation_m'] * 1000:.0f} mm"
        elif action_id.startswith("joint_"):
            parts = action_id.split("_")
            if len(parts) != 3 or parts[1] not in tuple(str(i) for i in range(1, 8)) or parts[2] not in ("plus", "minus"):
                raise ValueError(f"未知关节动作: {action_id}")
            index = int(parts[1]) - 1
            joints[index] += np.deg2rad(step["joint_deg"]) * (1 if parts[2] == "plus" else -1)
            low, high = self.kinematics.safe_limits[index]
            if not low <= joints[index] <= high:
                raise ValueError(f"J{index + 1} 已到关节安全限位，动作已拒绝")
            label = f"关节 J{index + 1} {parts[2]}"
        elif action_id in ("open", "close", "gripper_plus", "gripper_minus"):
            if action_id == "open":
                gripper = 80.0
            elif action_id == "close":
                gripper = 0.0
            else:
                gripper += step["gripper_mm"] * (1 if action_id == "gripper_plus" else -1)
            gripper = float(np.clip(gripper, 0, 80))
            label = f"夹爪目标 {gripper:.0f} mm"
        else:
            raise ValueError(f"未知 Panda 动作: {action_id}")
        self._move(joints, gripper, label)
        return self.get_status_dict()

    def _task_status(self) -> dict[str, Any]:
        position = self.data.xpos[self.object_id]
        initial = self._initial_object_position
        planar_error = float(np.linalg.norm(position[:2] - np.array(self.task.goal_xy)))
        in_goal = planar_error <= self.task.goal_tolerance_m
        on_table = self._initial_object_position[2] - 0.012 <= position[2] <= self._initial_object_position[2] + 0.075
        released = self.data.ctrl[7] > 200
        self._success_frames = self._success_frames + 1 if in_goal and on_table and released else 0
        return {
            "id": self.task.id,
            "title": self.task.title,
            "instruction": self.task.instruction,
            "success": self._success_frames >= 3,
            "object_position_m": np.round(position, 4).tolist(),
            "object_lifted": bool(position[2] > initial[2] + 0.05),
            "goal_error_mm": round(planar_error * 1000, 1),
        }

    def get_status_dict(self) -> dict[str, Any]:
        rotation = self.kinematics.rotation()
        quat = np.zeros(4)
        mujoco.mju_mat2Quat(quat, rotation.reshape(-1))
        return {
            "robot": "panda",
            "robot_name": "Franka Emika Panda",
            "backend": "sim",
            "scene_name": self.task.id,
            "task_id": self.task.id,
            "task": self._task_status(),
            "step_profile": self.step_profile,
            "step_cm": STEP_PROFILES[self.step_profile]["translation_m"] * 100,
            "joint_step_deg": STEP_PROFILES[self.step_profile]["joint_deg"],
            "joint_positions": np.round(self.kinematics.joints(), 5).tolist(),
            "joint_degrees": np.round(np.rad2deg(self.kinematics.joints()), 2).tolist(),
            "joint_limits_deg": np.round(np.rad2deg(self.kinematics.limits), 2).tolist(),
            "ee_position": np.round(self.kinematics.position(), 4).tolist(),
            "ee_quaternion": np.round(quat, 5).tolist(),
            "gripper_width_mm": round(self._gripper_mm(), 1),
            "action_count": self.action_count,
            "last_action": self.last_action,
            "warning": self.warning,
        }

    def _renderer(self, width: int, height: int) -> mujoco.Renderer:
        key = (width, height)
        if key not in self._renderers:
            self._renderers[key] = mujoco.Renderer(self.model, height=height, width=width)
        return self._renderers[key]

    def render_jpeg(self, view: str = "main", width: int = 640, height: int = 400, quality: int = 82) -> bytes:
        renderer = self._renderer(width, height)
        if view in ("head", "main", "overview"):
            renderer.update_scene(self.data, camera="main")
        elif view in ("depth", "wrist"):
            camera = mujoco.MjvCamera()
            camera.type = mujoco.mjtCamera.mjCAMERA_TRACKING
            camera.trackbodyid = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, "hand")
            camera.distance = 0.38
            camera.azimuth = 90
            camera.elevation = -55
            renderer.update_scene(self.data, camera=camera)
        else:
            raise ValueError(f"未知 Panda 相机: {view}")
        image = Image.fromarray(renderer.render())
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=quality)
        return output.getvalue()

    def render_depth_jpeg(self, width: int = 640, height: int = 400, quality: int = 84) -> bytes:
        # The first Panda milestone uses an RGB wrist camera in the second view.
        return self.render_jpeg("wrist", width, height, quality)
