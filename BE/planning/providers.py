from typing import Protocol

from accounts.errors import Problem


class PlanningProvider(Protocol):
    """Returns a list of activity lists for generate, or one activity list for preview."""

    def generate(self, criteria: dict, candidates: list[dict]) -> list[list[dict]]: ...
    def preview(self, criteria: dict, candidates: list[dict], day: dict, prompt: str) -> list[dict]: ...


def get_provider() -> PlanningProvider:
    raise Problem(
        503,
        "AI_ERROR",
        "TripLoom chưa cấu hình nhà cung cấp AI. Tiêu chí và lịch trình hiện tại vẫn được giữ.",
    )
