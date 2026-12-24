"""AgileX Piper single-arm simulation (native MuJoCo) for Skydive-Humanoid.

Package layout mirrors ``real2sim_skydive_kit/franka_panda``: the robot model, its scenes,
the controller and the web console all live here, and ``server.py --robot piper`` wires it up.

The web console in ``web/`` is driven by :data:`PIPER` below (scenes, step profiles, button
panels), served through ``GET /api/robots``.
"""
from __future__ import annotations

from typing import Any

ROBOT_ID = "piper"

PIPER: dict[str, Any] = {
    "id": ROBOT_ID,
    "name": "Piper 机械臂",
    "short": "Piper",
    "kind": "arm",
    "description": "松灵 Piper 六轴机械臂 + 平行夹爪 + 腕部相机",
    "scenes": [
        {"id": "fruit", "name": "水果→篮子", "label": "抓取水果放入篮子"},
    ],
    "default_scene": "fruit",
    "step_profiles": [
        {"id": "fine", "name": "精细 2cm"},
        {"id": "medium", "name": "标准 4cm"},
        {"id": "large", "name": "大步 7cm"},
    ],
    "camera_titles": {
        "rgb": "腕部相机 RGB · Wrist",
        "depth": "腕部相机深度 · Wrist Depth",
    },
    # Action panels. Each panel becomes one control card in the web UI.
    "panels": [
        {
            "id": "cartesian",
            "title": "① 末端平移 (笛卡尔)",
            "tag": "夹爪尖端在基座坐标系中移动",
            "layout": "dpad_z",
            "buttons": [
                {"action": "arm_forward", "label": "前进 ↑", "cls": "arm", "slot": "up"},
                {"action": "arm_left", "label": "左移 ←", "cls": "arm", "slot": "left"},
                {"action": "arm_right", "label": "右移 →", "cls": "arm", "slot": "right"},
                {"action": "arm_backward", "label": "后退 ↓", "cls": "arm", "slot": "down"},
                {"action": "arm_up", "label": "抬高 ⬆", "cls": "arm-z", "slot": "zup"},
                {"action": "arm_down", "label": "下降 ⬇", "cls": "arm-z", "slot": "zdown"},
            ],
            "center": "末端<br/>TCP",
        },
        {
            "id": "wrist",
            "title": "② 腕部姿态",
            "tag": "俯角 / 旋转",
            "layout": "row2x2",
            "buttons": [
                {"action": "tool_tilt_down", "label": "俯角加大 ⬇", "cls": "wrist"},
                {"action": "tool_tilt_up", "label": "俯角减小 ⬆", "cls": "wrist"},
                {"action": "wrist_roll_cw", "label": "顺时针旋转 ↻", "cls": "wrist"},
                {"action": "wrist_roll_ccw", "label": "逆时针旋转 ↺", "cls": "wrist"},
            ],
        },
        {
            "id": "gripper",
            "title": "③ 夹爪",
            "tag": "闭合时自动停在接触位置",
            "layout": "row3",
            "buttons": [
                {"action": "gripper_open", "label": "张开", "cls": "grip-open"},
                {"action": "gripper_close", "label": "闭合", "cls": "grip-grasp"},
                {"action": "hover", "label": "抬升搬运 ⬆", "cls": "grip-half"},
            ],
        },
    ],
    "utility_actions": ["hold", "go_home", "reset"],
    "utility_labels": {"hold": "保持稳定", "go_home": "回到悬停位", "reset": "重置场景"},
    "hud": {
        "front": "第三人称视角 (Piper)",
        "side": None,
        "radar": True,
        "radar_title": "桌面俯视雷达 (X-Y)",
        "hands": "gripper",
    },
}

SCENE_IDS: tuple[str, ...] = tuple(s["id"] for s in PIPER["scenes"])


def _dual_panel(panel: dict[str, Any], side: str, title: str) -> dict[str, Any]:
    """Copy one single-arm panel for one arm of the dual-arm robot (action names get a side prefix)."""
    return {
        **panel,
        "id": f"{side}_{panel['id']}",
        "side": side,
        "title": title,
        "buttons": [{**b, "action": f"{side}_{b['action']}"} for b in panel["buttons"]],
    }


_DUAL_ARM_LABEL = {"left": "左臂", "right": "右臂"}
PIPER_DUAL: dict[str, Any] = {
    "id": "piper_dual",
    "name": "Piper 双臂机械臂",
    "short": "Piper 双臂",
    "kind": "arm_dual",
    "description": "两台并排放置的松灵 Piper 六轴机械臂，可分别独立控制",
    "scenes": [
        {"id": "fruit_dual", "name": "双臂水果→篮子", "label": "左右两臂各自抓取自己面前的水果放入篮子"},
    ],
    "default_scene": "fruit_dual",
    "step_profiles": PIPER["step_profiles"],
    "camera_titles": {
        "rgb": "左腕相机 RGB · Left Wrist",
        "depth": "右腕相机 RGB · Right Wrist",
    },
    # One full set of single-arm panels per arm; the console groups the panels by "side".
    "arms": ["left", "right"],
    "arm_labels": _DUAL_ARM_LABEL,
    "panels": [
        panel
        for side in ("left", "right")
        for panel in (
            _dual_panel(PIPER["panels"][0], side, f"{_DUAL_ARM_LABEL[side]} ① 末端平移"),
            _dual_panel(PIPER["panels"][1], side, f"{_DUAL_ARM_LABEL[side]} ② 腕部姿态"),
            _dual_panel(PIPER["panels"][2], side, f"{_DUAL_ARM_LABEL[side]} ③ 夹爪"),
        )
    ],
    "utility_actions": ["reset"],
    "utility_labels": {"reset": "重置场景"},
    "hud": {
        "front": "双臂全景",
        "side": None,
        "radar": True,
        "radar_title": "桌面俯视雷达 (左 / 右臂)",
        "hands": "gripper_dual",
    },
}

DUAL_SCENE_IDS: tuple[str, ...] = tuple(s["id"] for s in PIPER_DUAL["scenes"])
_DUAL_BUTTONS = frozenset(b["action"] for panel in PIPER_DUAL["panels"] for b in panel["buttons"])
# Single-arm utility actions that act on one arm; on the dual-arm robot they exist per arm.
_DUAL_PER_ARM_UTILITY = frozenset(f"{side}_{a}" for side in ("left", "right") for a in ("hold", "go_home"))


def get_scene(scene_id: str) -> dict[str, Any]:
    for scene in PIPER["scenes"]:
        if scene["id"] == scene_id:
            return scene
    raise ValueError(f"未知 Piper 场景: {scene_id!r}; 可选: {', '.join(SCENE_IDS)}")


def get_dual_scene(scene_id: str) -> dict[str, Any]:
    for scene in PIPER_DUAL["scenes"]:
        if scene["id"] == scene_id:
            return scene
    raise ValueError(f"未知 Piper 双臂场景: {scene_id!r}; 可选: {', '.join(DUAL_SCENE_IDS)}")


def known_action(action_id: str) -> bool:
    """True if ``action_id`` is a button, a step profile, a scene switch or a utility action."""
    if action_id == "reset" or action_id in PIPER["utility_actions"]:
        return True
    if action_id.startswith("step_"):
        return action_id[5:] in {p["id"] for p in PIPER["step_profiles"]}
    if action_id.startswith("scene_"):
        return action_id[6:] in SCENE_IDS
    return any(b["action"] == action_id for panel in PIPER["panels"] for b in panel["buttons"])


def known_action_dual(action_id: str) -> bool:
    """Same as :func:`known_action` for the dual-arm robot.

    Every arm action must name its arm (``left_...`` / ``right_...``). Unprefixed arm actions
    are single-arm actions and are deliberately not accepted here.
    """
    if action_id == "reset" or action_id in PIPER_DUAL["utility_actions"]:
        return True
    if action_id.startswith("step_"):
        return action_id[5:] in {p["id"] for p in PIPER_DUAL["step_profiles"]}
    if action_id.startswith("scene_"):
        return action_id[6:] in DUAL_SCENE_IDS
    return action_id in _DUAL_BUTTONS or action_id in _DUAL_PER_ARM_UTILITY


def describe(robot_id: str = "piper") -> list[dict[str, Any]]:
    """Robot description for the web console (no controller import, no MuJoCo)."""
    if robot_id == PIPER_DUAL["id"]:
        return [dict(PIPER_DUAL)]
    return [dict(PIPER)]
