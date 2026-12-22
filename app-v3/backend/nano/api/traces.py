"""What exactly the model was sent: the records the engine writes beside its pictures."""

from __future__ import annotations

import json
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel

from nano.api.deps import problem
from nano.settings import get_settings

router = APIRouter(prefix="/api", tags=["history"])


class TraceReference(BaseModel):
    slot: int
    role: str
    filename: str
    width: int
    height: int
    sha256: str


class TraceOut(BaseModel):
    """The engine's own record of one generation: exactly what the model was sent."""

    generation_id: str
    prompt: str
    prompt_sha256: str
    system_instruction_sha256: str
    setup_fingerprint: str
    model: str
    resolution: str
    aspect_ratio: str
    references: list[TraceReference]


def _trace_file(generation_id: UUID) -> Path:
    """A UUID holds only hex digits and dashes, so this cannot point anywhere else."""
    return get_settings().outputs_dir / "traces" / f"{generation_id}.json"


def has_trace(generation_id: str) -> bool:
    try:
        return _trace_file(UUID(generation_id)).is_file()
    except ValueError:
        return False


@router.get("/traces/{generation_id}")
def get_trace(generation_id: UUID) -> TraceOut:
    try:
        raw = json.loads(_trace_file(generation_id).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise problem(404, "Nie ma zapisu tej generacji.", "NOT_FOUND") from exc
    return TraceOut(
        generation_id=str(generation_id),
        prompt=raw.get("prompt") or "",
        prompt_sha256=raw.get("prompt_sha256") or "",
        system_instruction_sha256=raw.get("system_instruction_sha256") or "",
        setup_fingerprint=raw.get("setup_fingerprint") or "",
        model=raw.get("model_id") or "",
        resolution=raw.get("resolution") or "",
        aspect_ratio=raw.get("aspect_ratio") or "",
        references=[
            TraceReference(
                slot=ref.get("slot") or 0,
                role=ref.get("role") or "",
                filename=Path(str(ref.get("source") or "")).name,  # without the folders of the server
                width=ref.get("width") or 0,
                height=ref.get("height") or 0,
                sha256=ref.get("sha256_rgb") or "",
            )
            for ref in raw.get("references") or []
        ],
    )
