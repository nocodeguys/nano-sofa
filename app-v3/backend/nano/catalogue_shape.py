"""What a catalogue looks like: the types of the admin page are made from these.

Only the shape is checked here, because a draft may be half finished. Whether it
may be used for a render is decided by ``nano.catalogue_check``. Every entry may
carry more fields than listed (``note``, ``preview`` …); they are kept.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict

# Pages with a default model of their own.
PAGES = {
    "studio": "Zdjęcia",
    "editorial": "Editorial",
    "lab": "Generator OpenRouter",
    "retusz": "Retusz",
    "meli": "Meli",
}


class CatalogueError(ValueError):
    """The catalogue cannot be changed this way. The text is for the user (Polish);
    ``nano.api.app`` turns it into the answer."""

    def __init__(self, message: str, code: str = "NOT_POSSIBLE", status: int = 409) -> None:
        super().__init__(message)
        self.code, self.status = code, status


class _Entry(BaseModel):
    model_config = ConfigDict(extra="allow")


class Material(_Entry):
    id: str
    name_pl: str
    prop_pl: str
    finish_pl: str
    tex: str
    noun_en: str
    texture_en: str
    avoid_en: list[str] | None = None


class Colour(_Entry):
    id: str
    name_pl: str
    hex: str
    prompt_en: str
    fabric: bool | None = None
    covers: str | None = None


class ColourCode(_Entry):
    code: str
    hex: str
    name_pl: str | None = None
    prompt_en: str | None = None
    group: str | None = None
    hex_verified: bool | None = None


class Collection(_Entry):
    id: str
    name_pl: str
    material: str
    description_pl: str | None = None
    codes: list[ColourCode]


class Backdrop(_Entry):
    id: str
    name_pl: str
    hex: str
    prompt_en: str
    note_pl: str | None = None
    plate: str | None = None
    preview: str | None = None
    transparent: bool | None = None
    aliases: list[str] | None = None
    locks: dict[str, str] | None = None
    camera_defaults: dict[str, str] | None = None
    normalize: dict[str, Any] | None = None


class Scene(_Entry):
    id: str
    name_pl: str
    prompt_en: str
    prop_pl: str | None = None
    preview: str | None = None
    # A picture for people choosing the scene; the model gets the text only.
    photo: str | None = None


class MeliColour(_Entry):
    id: str
    name_pl: str
    hex: str | None = None
    opacity: int | None = None
    finish: str | None = None
    prompt_en: str | None = None
    group: str | None = None


class Catalog(_Entry):
    materials: list[Material]
    collections: list[Collection]
    colors: list[Colour]
    backdrops: list[Backdrop]
    scenes: list[Scene]


class MeliPalette(_Entry):
    colors: list[MeliColour]


class CataloguePayload(BaseModel):
    """``CatalogueVersion.payload``"""

    catalog: Catalog
    meli: MeliPalette
    default_models: dict[str, str]

    def raw(self) -> dict[str, Any]:
        """Exactly what was sent: nothing added for fields that were left out."""
        return self.model_dump(exclude_unset=True)
