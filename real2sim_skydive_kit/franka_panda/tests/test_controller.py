"""Smoke tests for the native MuJoCo Panda controller."""
import unittest

from real2sim_skydive_kit.franka_panda.src.controller import PandaController


class PandaControllerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.controller = PandaController()

    @classmethod
    def tearDownClass(cls):
        cls.controller.close()

    def setUp(self):
        self.controller.reset()

    def test_model_and_state(self):
        state = self.controller.get_status_dict()
        self.assertEqual(self.controller.model.nu, 8)
        self.assertEqual(len(state["joint_positions"]), 7)
        self.assertEqual(state["robot"], "panda")
        self.assertFalse(state["task"]["success"])

    def test_translation_and_joint_actions(self):
        before = self.controller.kinematics.position()
        state = self.controller.execute_action("forward")
        after = self.controller.kinematics.position()
        self.assertGreater(after[0], before[0])
        self.assertEqual(state["action_count"], 1)
        state = self.controller.execute_action("joint_1_plus")
        self.assertEqual(state["action_count"], 2)

    def test_gripper_and_reset(self):
        state = self.controller.execute_action("close")
        self.assertLess(state["gripper_width_mm"], 10)
        state = self.controller.execute_action("open")
        self.assertGreater(state["gripper_width_mm"], 65)
        state = self.controller.execute_action("reset")
        self.assertEqual(state["action_count"], 0)

    def test_joint_limits_reject_unsafe_targets(self):
        import numpy as np
        c = self.controller
        before = c.kinematics.joints()
        target = before.copy()
        target[0] = c.kinematics.safe_limits[0, 1] + 0.1
        with self.assertRaisesRegex(ValueError, "安全限位"):
            c._move(target, 80, "invalid")
        np.testing.assert_array_equal(c.kinematics.joints(), before)
        c.data.qpos[c.arm_qpos[0]] = c.kinematics.safe_limits[0, 1] - 0.005
        with self.assertRaisesRegex(ValueError, "安全限位"):
            c.execute_action("joint_1_plus")

    def test_ik_rejects_unreachable_target(self):
        with self.assertRaisesRegex(ValueError, "受限工作空间"):
            self.controller.kinematics.solve_pose(
                __import__("numpy").array([1.5, 0.0, 0.8])
            )

    def test_constrained_pick_and_place(self):
        import mujoco
        import numpy as np
        c = self.controller
        q = c.kinematics.solve_pose(np.array([0.43, 0.08, 0.465]))
        c._set_targets(q, 80)
        for _ in range(1200):
            mujoco.mj_step(c.model, c.data)
        c.execute_action("close")
        c._move(c.kinematics.solve_pose(np.array([0.43, 0.08, 0.58])), 0, "lift")
        self.assertGreater(c.data.xpos[c.object_id][2], 0.42)
        c._move(c.kinematics.solve_pose(np.array([0.50, -0.20, 0.58])), 0, "carry")
        c._move(c.kinematics.solve_pose(np.array([0.50, -0.20, 0.465])), 0, "place")
        c.execute_action("open")
        c._move(c.kinematics.solve_pose(np.array([0.50, -0.20, 0.58])), 80, "retreat")
        state = c.get_status_dict()
        self.assertLess(state["task"]["goal_error_mm"], 55)
        self.assertTrue(c.get_status_dict()["task"]["success"])

    def test_camera_output(self):
        for view in ("main", "wrist"):
            data = self.controller.render_jpeg(view, 320, 200)
            self.assertGreater(len(data), 5000)
            self.assertEqual(data[:2], b"\xff\xd8")

if __name__ == "__main__":
    unittest.main()
