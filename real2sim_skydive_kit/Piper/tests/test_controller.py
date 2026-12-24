"""Tests for the Piper package inside Skydive-Humanoid.

Run from the project root:
    python -m unittest real2sim_skydive_kit.Piper.tests.test_controller
"""
import unittest

from real2sim_skydive_kit.Piper import describe, known_action
from real2sim_skydive_kit.Piper.piper_sim_controller import PiperSimController


class PiperPackageTest(unittest.TestCase):
    def test_registry_only_piper(self):
        robots = describe()
        self.assertEqual([r["id"] for r in robots], ["piper"])

    def test_known_action(self):
        for action in ("reset", "hold", "go_home", "step_fine", "scene_fruit",
                       "arm_forward", "tool_tilt_up", "gripper_close"):
            self.assertTrue(known_action(action), action)
        for action in ("estop", "anchor_start", "step_huge", "scene_drawer", "walk_forward", ""):
            self.assertFalse(known_action(action), action)


class PiperControllerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.controller = PiperSimController()

    @classmethod
    def tearDownClass(cls):
        cls.controller.close()

    def setUp(self):
        self.controller.reset()

    def test_model_and_state(self):
        state = self.controller.get_status_dict()
        self.assertEqual(state["robot"], "piper")
        self.assertEqual(state["backend"], "sim")
        self.assertEqual(len(state["joint_degrees"]), 6)
        self.assertEqual(len(state["joint_limits_deg"]), 6)
        # 0 .. 70 mm total aperture
        self.assertGreater(state["gripper_width_mm"], 60)
        self.assertLessEqual(state["gripper_width_mm"], 70.0)
        # Fields the web console reads
        self.assertIn("tilt_deg", state["proprio"])
        self.assertIn("last_receipt", state["proprio"])
        self.assertFalse(state["task"]["success"])

    def test_cartesian_and_tool_actions(self):
        before = self.controller.env.tcp_pos().copy()
        state = self.controller.execute_action("arm_forward")
        after = self.controller.env.tcp_pos()
        self.assertGreater(after[0], before[0])
        self.assertEqual(state["action_count"], 1)
        state = self.controller.execute_action("tool_tilt_down")
        self.assertEqual(state["action_count"], 2)
        self.assertEqual(len(state["ee_position"]), 3)

    def test_gripper(self):
        state = self.controller.execute_action("gripper_open")
        self.assertGreater(state["gripper_width_mm"], 60)
        state = self.controller.execute_action("gripper_close")
        self.assertLess(state["gripper_width_mm"], 5)
        self.assertTrue(state["warning"])  # nothing between the pads at the hover pose

    def test_reset_and_scene(self):
        self.controller.execute_action("arm_left")
        state = self.controller.execute_action("reset")
        self.assertEqual(state["action_count"], 0)
        state = self.controller.execute_action("scene_fruit")
        self.assertEqual(state["action_count"], 0)
        with self.assertRaises(ValueError):
            self.controller.execute_action("scene_drawer")
        with self.assertRaises(ValueError):
            self.controller.execute_action("walk_forward")

    def test_camera_output(self):
        for view in ("wrist", "head", "main"):
            data = self.controller.render_jpeg(view, 320, 200)
            self.assertGreater(len(data), 5000)
            self.assertEqual(data[:2], b"\xff\xd8")
        data = self.controller.render_depth_jpeg(320, 200)
        self.assertEqual(data[:2], b"\xff\xd8")


if __name__ == "__main__":
    unittest.main()
