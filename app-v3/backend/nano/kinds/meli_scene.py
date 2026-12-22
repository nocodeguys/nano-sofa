"""Meli Tła: what each photo of a batch needs next, and the engine call for it.

    mask ──> background ──> fill

A later step is made from the earlier ones (their ``mask_ref`` and ``image_ref``),
so ordering a step again puts the photo's later steps out of date at once. The page
only says "this step, these photos"; fields and files are put together here.
``nano.kinds.scene_actions`` does the ordering.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import ValidationError
from sqlalchemy.orm import Session

from nano import storage
from nano.batches import BatchError, StepSpec
from nano.kinds.scene_place import SceneBed, ScenePlace, common_place, measure, same_place, text
from nano.kinds.scene_settings import FILL_ITEMS, LAYOUT_ITEMS, SceneSettings
from nano.models import ACCEPTED, CANCELLED, DONE, FAILED, STEP_OPEN, Batch, Item, Step, Upload

Stage = Literal["mask", "background", "fill"]
STAGES: tuple[Stage, ...] = ("mask", "background", "fill")
_ACTIONS = {"mask": "scene.mask", "background": "scene.background", "fill": "scene.fill"}
# The mask of the "place it like here" photo. It hangs on the batch's first photo:
# a paid step like any other, but nothing to review.
PATTERN = "pattern"

# Why a photo cannot get a step now.
LeftOut = Literal["waiting", "no_mask", "no_background", "expired", "own_mask"]


def current(item: Item, key: str) -> Step | None:
    """The step that counts: the newest one that was not replaced."""
    return next((s for s in reversed(item.steps) if s.key == key and not s.superseded), None)


def result(item: Item, key: str) -> dict[str, Any] | None:
    step = current(item, key)
    return (step.result or {}) if step is not None and step.status == DONE else None


def own_place(item: Item) -> ScenePlace | None:
    """The place a person gave to this one photo (``Item.params["place"]``)."""
    try:
        return ScenePlace.model_validate(item.params.get("place"))
    except ValidationError:
        return None


def is_open(item: Item, keys: tuple[str, ...]) -> bool:
    return any(s.status in STEP_OPEN and s.key in keys and not s.superseded for s in item.steps)


def later(stage: Stage) -> tuple[Stage, ...]:
    return STAGES[STAGES.index(stage) + 1 :]


def pattern_step(batch: Batch, upload_id: str) -> Step | None:
    """The newest reading of this pattern photo."""
    steps = [s for i in batch.items for s in i.steps if s.key == PATTERN]
    mine = [s for s in steps if any(f.get("upload") == upload_id for f in s.files)]
    return max(mine, key=lambda s: s.queued_at, default=None)


@dataclass
class StagePlan:
    todo: list[Item] = field(default_factory=list)  # what "do the rest" takes
    outdated: list[Item] = field(default_factory=list)  # done, but with other settings than the present ones
    ready: list[Item] = field(default_factory=list)  # what "all again" takes
    left_out: Counter[LeftOut] = field(default_factory=Counter)  # reason → how many photos


class Plan:
    """The batch as it is now. Needs items → steps and items → upload loaded."""

    def __init__(self, session: Session, batch: Batch) -> None:
        self.session = session
        self.batch = batch
        self.settings = SceneSettings.of(batch.settings)
        self.has_background = any(current(i, "background") for i in batch.items)
        self.own_places = {i.id: place for i in batch.items if (place := own_place(i))}
        self.beds: dict[str, SceneBed] = {}
        if self.settings.background:
            for item in batch.items:
                bed = self._bed(item)
                if bed is not None:
                    self.beds[item.id] = bed
        self._read_pattern()
        # A bed with a place of its own does not limit the others.
        shared = [bed for item_id, bed in self.beds.items() if item_id not in self.own_places]
        self.place = common_place(self.settings, shared, self.pattern_place)

    def _bed(self, item: Item) -> SceneBed | None:
        mask = result(item, "mask")
        if mask is None or item.upload is None:
            return None
        return measure(self._mask_file(mask), item.upload.width, item.upload.height)

    def _mask_file(self, mask: dict[str, Any]) -> tuple[str, str] | None:
        """(path, a name that always means this picture) of a mask, if it still exists."""
        if mask.get("mask_upload"):
            upload = self.session.get(Upload, mask["mask_upload"])
            path = storage.upload_path(upload.path) if upload else None
            return (str(path), upload.sha256) if upload and path and path.is_file() else None
        name = str(mask.get("mask_ref") or "")
        made = storage.output_path(name)
        return (str(made), name) if made else None

    # -- "place it like on this photo" ------------------------------------------
    def _read_pattern(self) -> None:
        self.pattern_place: ScenePlace | None = None
        self.pattern_status: Literal["", "working", "done", "failed"] = ""
        self.pattern_error = ""
        photo = self.settings.pattern
        step = pattern_step(self.batch, photo.id) if photo else None
        if photo is None or step is None or step.status == CANCELLED:
            return
        if step.status in STEP_OPEN:
            self.pattern_status = "working"
            return
        self.pattern_status = "failed"
        if step.status == FAILED:
            self.pattern_error = step.error
            return
        answer = step.result or {}
        bed = measure(self._mask_file(answer), photo.width, photo.height)
        if bed is None or float(answer.get("coverage") or 0) < 0.01:
            self.pattern_error = "Nie widać łóżka na zdjęciu wzoru. Wybierz inne albo ustaw suwaki."
            return
        self.pattern_status, self.pattern_place = "done", ScenePlace.of_bed(bed)

    # -- one photo ----------------------------------------------------------------
    def obstacle(self, item: Item, stage: Stage, *, asked: bool = False) -> LeftOut | None:
        """Why this photo cannot get this step now (None = it can). ``asked``: a person
        pointed at this very photo."""
        if item.upload_id is None or is_open(item, (stage, *later(stage))):
            return "waiting"
        mask = result(item, "mask")
        if stage == "mask":
            return "own_mask" if mask and mask.get("mask_upload") and not asked else None
        if mask is None:
            return "no_mask"
        if stage == "background":
            return None if self._mask_file(mask) else "expired"
        room = result(item, "background")
        if room is not None:
            files = (str(room.get("image_ref") or ""), str(room.get("mask_ref") or ""))
            return None if all(storage.output_path(name) for name in files) else "expired"
        # Without any background the beds are filled on the packshots. Once the batch
        # has backgrounds, a photo that still lacks one would be paid for twice.
        if is_open(item, ("background",)) or (self.has_background and not asked):
            return "no_background"
        return None if self._mask_file(mask) else "expired"

    def spec(self, item: Item, stage: Stage) -> StepSpec:
        fields: dict[str, Any] = {"size": self.settings.size}
        if self.settings.model:
            fields["model"] = self.settings.model
        files: list[dict[str, str]] = []
        room = result(item, "background") if stage == "fill" else None
        if room is not None:
            # A placed bed has moved, so the background render brings its own mask.
            fields.update(image_ref=room.get("image_ref"), mask_ref=room.get("mask_ref"))
        else:
            files.append({"field": "image", "upload": str(item.upload_id)})
            mask = (result(item, "mask") or {}) if stage != "mask" else {}
            if mask.get("mask_upload"):
                files.append({"field": "mask", "upload": mask["mask_upload"]})
            elif mask:
                fields["mask_ref"] = mask.get("mask_ref")
        if stage == "background" and self.settings.background:
            files.append({"field": "background", "upload": self.settings.background.id})
            place = self.own_places.get(item.id) or self.place
            if place:
                fields["place"] = text(place)
        if stage == "fill":
            fields.update(items=",".join(self.settings.fill_items), note=self.settings.fill_note)
            files += self._fill_files()
        return StepSpec(action=_ACTIONS[stage], fields=fields, files=files, key=stage)

    def _fill_files(self) -> list[dict[str, str]]:
        s = self.settings
        if s.fill_mode == "set":
            return [{"field": "set_image", "upload": s.fill_set.id}] if s.fill_set else []
        files = []
        for name in s.fill_items:
            if photo := s.fill_products.get(name):
                files.append({"field": f"{name}_image", "upload": photo.id})
            if name in LAYOUT_ITEMS and (photo := s.fill_layouts.get(name)):
                files.append({"field": f"{name}_layout", "upload": photo.id})
        return files

    def outdated(self, item: Item, stage: Stage) -> bool:
        """Finished, but with other settings than the batch has now: it would not match the rest."""
        step = current(item, stage)
        if step is None or step.status != DONE or stage == "mask" or self.missing_setting(stage):
            return False
        want = self.spec(item, stage)
        if step.fields.get("size") != want.fields["size"] or step.files != want.files:
            return True
        if stage == "background":
            return not same_place(step.fields.get("place", ""), want.fields.get("place", ""))
        return any(step.fields.get(name) != want.fields[name] for name in ("items", "note"))

    # -- the whole batch ------------------------------------------------------------
    def stage(self, stage: Stage) -> StagePlan:
        plan = StagePlan()
        for item in self.batch.items:
            why = self.obstacle(item, stage)
            if why:
                plan.left_out[why] += 1
                continue
            plan.ready.append(item)
            if result(item, stage) is None:
                plan.todo.append(item)
            elif self.outdated(item, stage):
                plan.outdated.append(item)
                if item.verdict != ACCEPTED:  # a person said this one is good: leave it alone
                    plan.todo.append(item)
        return plan

    def missing_setting(self, stage: Stage) -> str:
        if stage == "background" and self.settings.background is None:
            return "Wgraj zdjęcie tła (krok 2)."
        if stage == "fill" and not self.settings.fill_items:
            return f"Wybierz, co dodać do łóżek (krok 3): {', '.join(FILL_ITEMS.values())}."
        return ""

    def check(self, stage: Stage) -> None:
        if missing := self.missing_setting(stage):
            raise BatchError(missing)
        if stage == "background" and self.settings.place_from == "pattern" and self.pattern_status == "working":
            raise BatchError("Czytam jeszcze wzór ustawienia łóżka — poczekaj chwilę.")
