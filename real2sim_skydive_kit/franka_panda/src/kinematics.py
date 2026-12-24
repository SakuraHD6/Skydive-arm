"""Constrained six-dimensional Cartesian IK for the Panda arm."""

from __future__ import annotations

import mujoco
import numpy as np


class PandaKinematics:
    def __init__(self, model: mujoco.MjModel, data: mujoco.MjData, ee_body: str = "hand"):
        self.model = model
        self.data = data
        self.ee_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, ee_body)
        self.joint_ids = np.array([
            mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, f"joint{i}")
            for i in range(1, 8)
        ])
        self.qpos_ids = model.jnt_qposadr[self.joint_ids]
        self.dof_ids = model.jnt_dofadr[self.joint_ids]
        self.limits = model.jnt_range[self.joint_ids]
        self.safe_limits = self.limits + np.array([np.deg2rad(2.0), -np.deg2rad(2.0)])
        self.home_rotation = np.array([[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0]])

    def position(self) -> np.ndarray:
        return self.data.xpos[self.ee_id].copy()

    def rotation(self) -> np.ndarray:
        return self.data.xmat[self.ee_id].reshape(3, 3).copy()

    def joints(self) -> np.ndarray:
        return self.data.qpos[self.qpos_ids].copy()

    def solve_pose(self, target_pos: np.ndarray, target_rot: np.ndarray | None = None) -> np.ndarray:
        target_pos = np.asarray(target_pos, dtype=np.float64)
        target_rot = self.home_rotation if target_rot is None else np.asarray(target_rot, dtype=np.float64)
        if target_pos.shape != (3,) or not np.all(np.isfinite(target_pos)):
            raise ValueError("末端目标位置必须是 3 个有限数值")
        if target_rot.shape != (3, 3) or not np.all(np.isfinite(target_rot)):
            raise ValueError("末端目标姿态必须是 3×3 有限矩阵")
        current = self.joints()
        result = current.copy()
        jacp = np.zeros((3, self.model.nv))
        jacr = np.zeros((3, self.model.nv))
        error = np.zeros(6)
        for _ in range(240):
            self.data.qpos[self.qpos_ids] = result
            mujoco.mj_kinematics(self.model, self.data)
            mujoco.mj_comPos(self.model, self.data)
            error[:3] = target_pos - self.data.xpos[self.ee_id]
            rot_error = target_rot @ self.data.xmat[self.ee_id].reshape(3, 3).T
            quat = np.zeros(4)
            mujoco.mju_mat2Quat(quat, rot_error.reshape(-1))
            if quat[0] < 0:
                quat = -quat
            error[3:] = quat[1:] * 2.0
            if np.linalg.norm(error[:3]) < 0.0005 and np.linalg.norm(error[3:]) < 0.005:
                break
            mujoco.mj_jacBody(self.model, self.data, jacp, jacr, self.ee_id)
            jac = np.vstack((jacp[:, self.dof_ids], jacr[:, self.dof_ids]))
            damping = np.diag([0.025] * 3 + [0.06] * 3)
            dq = jac.T @ np.linalg.solve(jac @ jac.T + damping**2, error)
            max_step = np.max(np.abs(dq))
            if max_step > 0.08:
                dq *= 0.08 / max_step
            result = np.clip(result + dq, self.safe_limits[:, 0], self.safe_limits[:, 1])
        self.data.qpos[self.qpos_ids] = current
        mujoco.mj_kinematics(self.model, self.data)
        mujoco.mj_comPos(self.model, self.data)
        if not np.all(np.isfinite(result)):
            raise ValueError("逆运动学未得到有效解")
        if np.linalg.norm(error[:3]) > 0.003 or np.linalg.norm(error[3:]) > 0.04:
            raise ValueError(
                f"末端目标超出关节受限工作空间，位置误差 {np.linalg.norm(error[:3]) * 1000:.1f} mm，"
                f"姿态误差 {np.rad2deg(np.linalg.norm(error[3:])):.1f}°"
            )
        return result

    def solve_translation(self, delta: np.ndarray, frame: str = "world") -> np.ndarray:
        delta = np.asarray(delta, dtype=np.float64)
        if delta.shape != (3,) or not np.all(np.isfinite(delta)):
            raise ValueError("末端平移必须是 3 个有限数值")
        if frame not in ("world", "tool"):
            raise ValueError("坐标系只能是 world 或 tool")
        if np.linalg.norm(delta) > 0.101:
            raise ValueError("单次末端平移不能超过 100 mm")
        target = self.position() + (self.rotation() @ delta if frame == "tool" else delta)
        return self.solve_pose(target, self.rotation())
