"""The settings of a Meli Tła batch (``Batch.settings``), the same for everybody who opens it."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from nano.kinds.scene_place import ScenePlace

FillItem = Literal["mattress", "bedding", "plush"]
FILL_ITEMS: dict[FillItem, str] = {"mattress": "materac", "bedding": "pościel", "plush": "pluszaki"}
LAYOUT_ITEMS = frozenset({"bedding", "plush"})  # these also take a photo of how they lie in a bed


class ScenePhoto(BaseModel):
    """An uploaded photo as the page got it from ``POST /api/uploads``."""

    id: str
    name: str = ""
    width: int = Field(1, ge=1)
    height: int = Field(1, ge=1)
    bytes: int = 0
    url: str = ""
    thumb_url: str = ""


class SceneSettings(BaseModel):
    size: Literal["1K", "2K"] = "2K"
    model: str = ""  # empty = the default of the page
    background: ScenePhoto | None = None
    # One place for the whole batch; None = worked out (``place_from``) until the first background.
    place: ScenePlace | None = None
    place_from: Literal["auto", "pattern"] = "auto"
    pattern: ScenePhoto | None = None
    fill_mode: Literal["set", "each"] = "set"
    fill_items: list[FillItem] = ["mattress"]
    fill_set: ScenePhoto | None = None
    fill_products: dict[FillItem, ScenePhoto | None] = {}
    fill_layouts: dict[FillItem, ScenePhoto | None] = {}
    fill_note: str = Field("", max_length=400)

    @classmethod
    def of(cls, saved: dict[str, Any]) -> SceneSettings:
        """Whatever is stored; a broken value counts as not set instead of closing the batch."""
        try:
            settings = cls.model_validate(saved)
        except ValidationError as exc:
            broken = {e["loc"][0] for e in exc.errors()}
            settings = cls.model_validate({k: v for k, v in saved.items() if k not in broken})
        settings.fill_items = [i for i in FILL_ITEMS if i in settings.fill_items]
        return settings
