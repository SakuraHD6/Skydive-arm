"""Task definitions for the native MuJoCo Franka Panda backend."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


ASSETS = Path(__file__).resolve().parents[1] / "assets"


@dataclass(frozen=True)
class PandaTask:
    id: str
    title: str
    instruction: str
    scene: Path
    object_body: str
    goal_xy: tuple[float, float]
    goal_tolerance_m: float


TASKS = {
    "block": PandaTask(
        id="block",
        title="积木归位",
        instruction="把红色积木放进红色方框内",
        scene=ASSETS / "tasks" / "block.xml",
        object_body="target_block",
        goal_xy=(0.50, -0.20),
        goal_tolerance_m=0.055,
    ),
}


def get_task(task_id: str) -> PandaTask:
    try:
        return TASKS[task_id]
    except KeyError as exc:
        raise ValueError(f"未知 Panda 任务: {task_id}; 可选: {', '.join(TASKS)}") from exc
