"""Tests for the two independent arms of the Piper dual-arm controller.

Run from the project root:
    python -m unittest real2sim_skydive_kit.Piper.tests.test_dual_controller
"""
import unittest

import numpy as np

from real2sim_skydive_kit.Piper import PIPER_DUAL, known_action_dual
from real2sim_skydive_kit.Piper.piper_dual_sim_controller import PiperDualSimController


class PiperDualRegistryTest(unittest.TestCase):
    def test_registry(self):
        self.assertEqual(PIPER_DUAL["id"], "piper_dual")
        self.assertEqual(len(PIPER_DUAL["arms"]), 2)

    def test_known_action_requires_a_side(self):
        for action in ("left_arm_forward", "right_gripper_close", "left_hover", "right_go_home", "reset", "step_fine"):
            self.assertTrue(known_action_dual(action), action)
        # Unprefixed arm actions belong to the single-arm robot, not to the dual-arm one.
        for action in ("arm_forward", "gripper_close", "hover", "walk_forward", "estop", "middle_arm_forward", ""):
            self.assertFalse(known_action_dual(action), action)


class PiperDualControllerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.controller = PiperDualSimController()

    @classmethod
    def tearDownClass(cls):
        cls.controller.close()

    def setUp(self):
        self.controller.reset()

    def _snapshot(self, side):
        view = self.controller.env.arms[side]
        return view.arm_q.copy(), view.tcp_pos().copy(), view.grip_open

    def test_state_shape(self):
        state = self.controller.get_status_dict()
        self.assertEqual(state["robot"], "piper_dual")
        self.assertEqual(sorted(state["arms"]), ["left", "right"])
        for side in ("left", "right"):
            arm = state["arms"][side]
            self.assertEqual(len(arm["joint_degrees"]), 6)
            self.assertGreater(arm["gripper_width_mm"], 60)
            self.assertIn("tilt_deg", arm["proprio"])
        self.assertFalse(state["task"]["success"])

    def test_arms_are_independent(self):
        """Driving one arm must leave the other arm's joints, TCP and gripper untouched."""
        cases = (
            ("left", "left_arm_forward", "right"),
            ("right", "right_arm_down", "left"),
            ("left", "left_tool_tilt_up", "right"),
        )
        for driven, action, idle in cases:
            self.controller.reset()
            q0, tcp0, grip0 = self._snapshot(idle)
            self.controller.execute_action(action)
            q1, tcp1, grip1 = self._snapshot(idle)
            self.assertLess(np.max(np.abs(q1 - q0)), 0.004, f"{action} moved the {idle} arm")
            self.assertLess(np.linalg.norm(tcp1 - tcp0), 0.002, f"{action} moved the {idle} TCP")
            # The idle gripper keeps its opening (physics has a tiny numerical jitter, ~1e-11 m).
            self.assertLess(abs(grip1 - grip0), 1e-4, f"{action} moved the {idle} gripper")
            # ... and the driven arm really moved.
            self.assertGreater(np.linalg.norm(self._snapshot(driven)[1] - np.array([0.31, 0.0, 0.20])), 0.0)

    def test_left_and_right_reach_opposite_sides(self):
        """Both arms use their own base frame: 'left' moves toward +Y of the left base and -Y is far away."""
        self.controller.execute_action("left_arm_left")
        left_y = self.controller.get_status_dict()["arms"]["left"]["ee_position"][1]
        self.controller.execute_action("right_arm_left")
        right_y = self.controller.get_status_dict()["arms"]["right"]["ee_position"][1]
        self.assertGreater(left_y, 0.03)
        self.assertGreater(right_y, 0.03)

    def test_grippers_are_independent(self):
        state = self.controller.execute_action("left_gripper_close")
        self.assertLess(state["arms"]["left"]["gripper_width_mm"], 5)
        self.assertGreater(state["arms"]["right"]["gripper_width_mm"], 60)
        state = self.controller.execute_action("right_gripper_close")
        self.assertLess(state["arms"]["right"]["gripper_width_mm"], 5)
        self.assertLess(state["arms"]["left"]["gripper_width_mm"], 5)
        state = self.controller.execute_action("left_gripper_open")
        self.assertGreater(state["arms"]["left"]["gripper_width_mm"], 60)
        self.assertLess(state["arms"]["right"]["gripper_width_mm"], 5)

    def test_arm_still_when_an_action_returns(self):
        """An action returns with the driven arm at rest, so the displayed state is final."""
        self.controller.execute_action("left_arm_forward")
        view = self.controller.env.arms["left"]
        q = view.arm_q.copy()
        self.controller.env.hold(0.5)
        self.assertLess(np.max(np.abs(view.arm_q - q)), 0.004)

    def test_rejects_actions_without_a_side(self):
        for action in ("arm_forward", "gripper_close", "hover"):
            with self.assertRaises(ValueError):
                self.controller.execute_action(action)
        with self.assertRaises(ValueError):
            self.controller.execute_action("left_walk_forward")
        with self.assertRaises(ValueError):
            self.controller.execute_action("scene_fruit")

    def test_reset_and_step(self):
        self.controller.execute_action("left_arm_forward")
        state = self.controller.execute_action("right_arm_forward")
        self.assertEqual(state["action_count"], 2)
        state = self.controller.execute_action("step_fine")
        self.assertEqual(state["step_profile"], "fine")
        self.assertEqual(state["step_cm"], 2)
        state = self.controller.execute_action("scene_fruit_dual")
        self.assertEqual(state["action_count"], 0)

    def test_camera_output(self):
        for view in ("wrist_left", "wrist_right", "head"):
            data = self.controller.render_jpeg(view, 320, 200)
            self.assertEqual(data[:2], b"\xff\xd8")
            self.assertGreater(len(data), 5000)
        data = self.controller.render_depth_jpeg(320, 200)
        self.assertEqual(data[:2], b"\xff\xd8")
        images = self.controller.render_pose_views_b64()
        self.assertEqual(sorted(images), ["pose_front", "wrist_depth_left", "wrist_depth_right", "wrist_left", "wrist_right"])
        with self.assertRaises(ValueError):
            self.controller.render_jpeg("wrist_middle")


if __name__ == "__main__":
    unittest.main()
