"""Meli Tła: from a folder of beds to accepted pictures, the way the page drives it."""

from __future__ import annotations

import io
import zipfile
from uuid import uuid4

import pytest
from PIL import Image, ImageDraw

from conftest import bed_photo

URL = "/api/meli-scene"


def room_photo() -> bytes:
    image = Image.new("RGB", (900, 600), (214, 220, 212))
    ImageDraw.Draw(image).rectangle((0, 430, 900, 600), fill=(176, 142, 104))
    return _jpg(image)


def _jpg(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=92)
    return buffer.getvalue()


class Scene:
    """One batch and what a person does with it."""

    def __init__(self, client, upload, run_jobs, names, **settings):
        self.client, self.upload, self.jobs = client, upload, run_jobs
        token = uuid4().hex
        for number, name in enumerate(names):
            photo = {"upload_id": upload(name)["id"], "name": name}
            if number == 0:
                body = {"title": "Łóżka", "settings": settings, "client_token": token, "photo": photo}
                self.batch = self._ok(client.post(URL, json=body))
                self.url = f"{URL}/{self.batch['id']}"
            else:
                self._ok(client.post(f"{self.url}/photos", json=photo))
        self.get()

    @staticmethod
    def _ok(answer):
        assert answer.status_code < 300, answer.text
        return answer.json()

    def get(self):
        self.batch = self._ok(self.client.get(f"/api/batches/{self.batch['id']}"))
        return self.batch

    def plan(self):
        return self._ok(self.client.get(f"{self.url}/plan"))

    def set(self, **settings):
        self._ok(self.client.patch(f"/api/batches/{self.batch['id']}", json={"settings": settings}))

    def try_run(self, stage, **more):
        return self.client.post(f"{self.url}/run", json={"stage": stage, **more})

    def order(self, stage, **more):
        self._ok(self.try_run(stage, **more))
        return self.get()

    def make(self, stage, **more):
        self.order(stage, **more)
        self.jobs()
        return self.get()

    def item(self, number):
        return self.batch["items"][number]

    def step(self, number, key):
        """The step that counts now."""
        return next((s for s in reversed(self.item(number)["steps"]) if s["key"] == key and not s["superseded"]), None)

    def states(self, key):
        return [(self.step(n, key) or {"status": ""})["status"] for n in range(len(self.batch["items"]))]

    def patch_item(self, number, **body):
        self._ok(self.client.patch(f"/api/batches/{self.batch['id']}/items/{self.item(number)['id']}", json=body))
        self.get()

    def ids(self, *numbers):
        return [self.item(n)["id"] for n in numbers]


@pytest.fixture
def scene(client, upload, run_jobs):
    return lambda names=("1.jpg", "2.jpg", "3.jpg", "4.jpg"), **settings: Scene(
        client, upload, run_jobs, names, **settings
    )


@pytest.fixture
def room(upload):
    return upload("pokój.jpg", room_photo())


def fields_of(step):
    return {f["field"]: f.get("upload") for f in step["files"]}


def test_photos_stand_in_folder_order_and_arrive_once(client, upload, scene):
    s = scene(["łóżko 10.jpg", "łóżko 2.jpg", "łóżko 1.jpg"])
    assert [i["name"] for i in s.batch["items"]] == ["łóżko 1.jpg", "łóżko 2.jpg", "łóżko 10.jpg"]
    assert s.batch["kind"] == "meli-scene" and s.batch["step_counts"] == {}  # nothing is paid for yet
    # the answer to a request got lost and the page repeats it
    known = {"upload_id": s.item(0)["upload"]["id"]}
    assert len(client.post(f"{s.url}/photos", json=known).json()["items"]) == 3
    # another file with a name that is already there stays too
    assert len(client.post(f"{s.url}/photos", json={"upload_id": upload("łóżko 2.jpg")["id"]}).json()["items"]) == 4


def test_the_first_photo_twice_opens_one_batch(client, upload):
    first, second = upload("a.jpg"), upload("b.jpg")
    body = {"client_token": uuid4().hex, "photo": {"upload_id": first["id"]}}
    one = client.post(URL, json=body).json()
    other = client.post(URL, json={**body, "photo": {"upload_id": second["id"]}}).json()
    assert one["id"] == other["id"] and len(other["items"]) == 2


def test_at_most_as_many_photos_as_the_server_allows(client, upload, scene, monkeypatch):
    from nano.settings import get_settings

    s = scene(["1.jpg", "2.jpg"])
    monkeypatch.setattr(get_settings(), "max_batch_photos", 2)
    answer = client.post(f"{s.url}/photos", json={"upload_id": upload("3.jpg")["id"]})
    assert answer.status_code == 400 and "Limit to 2 zdjęć" in answer.json()["error"]
    assert get_settings().model_fields["max_batch_photos"].default == 200


def test_three_first_then_the_rest(scene, room):
    s = scene(["1.jpg", "2.jpg", "3.jpg", "4.jpg", "5.jpg"])
    s.make("mask", limit=3)
    assert s.states("mask") == ["done", "done", "done", "", ""]
    first = s.step(0, "mask")["id"]
    assert [len(s.plan()["mask"][k]) for k in ("todo", "ready")] == [2, 5]
    s.make("mask")
    assert s.states("mask") == ["done"] * 5 and s.step(0, "mask")["id"] == first  # not paid for again
    assert s.try_run("mask").status_code == 409  # nothing left

    s.set(background=room)
    s.make("background", limit=3)
    s.make("background")
    s.set(fill_items=["mattress", "plush"], fill_note="one teddy bear")
    s.make("fill")
    assert s.states("fill") == ["done"] * 5
    assert s.batch["cost"] == pytest.approx(15 * 0.0336, abs=1e-4)


def test_each_step_builds_on_the_one_before(scene, room, upload):
    s = scene(["1.jpg"], size="1K", background=room)
    s.make("mask")
    s.make("background")
    s.set(fill_items=["plush", "bedding"], fill_set=upload("zestaw.jpg"))
    s.make("fill")
    photo = s.item(0)["upload"]["id"]
    mask, background, fill = (s.step(0, k) for k in ("mask", "background", "fill"))
    assert mask["fields"]["size"] == "1K" and fields_of(mask) == {"image": photo}
    assert background["fields"]["mask_ref"] == mask["result"]["mask_ref"]
    assert fields_of(background) == {"image": photo, "background": room["id"]}
    # the bed has moved, so the fill takes the picture and the mask of the background step
    assert fill["fields"]["image_ref"] == background["result"]["image_ref"]
    assert fill["fields"]["mask_ref"] == background["result"]["mask_ref"] != mask["result"]["mask_ref"]
    assert fill["fields"]["items"] == "bedding,plush" and list(fields_of(fill)) == ["set_image"]


def test_separate_fill_photos(scene, upload):
    s = scene(["1.jpg"])
    s.make("mask")
    look, layout, unused = upload("pościel.jpg"), upload("jak leży.jpg"), upload("miś.jpg")
    s.set(
        fill_mode="each",
        fill_items=["mattress", "bedding"],
        fill_products={"bedding": look, "plush": unused},
        fill_layouts={"bedding": layout},
    )
    s.make("fill")  # without any background the packshot itself is filled
    files = fields_of(s.step(0, "fill"))
    assert files == {"image": s.item(0)["upload"]["id"], "bedding_image": look["id"], "bedding_layout": layout["id"]}
    assert s.states("fill") == ["done"]


def test_missing_things_are_named_before_anything_is_paid(scene, room):
    s = scene(["1.jpg", "2.jpg"])
    no_mask = s.try_run("background")
    assert no_mask.status_code == 409 and "Wgraj zdjęcie tła" in no_mask.json()["error"]
    s.set(background=room)
    assert "zaznacz maski" in s.try_run("background").json()["error"]
    s.set(fill_items=[])
    assert "Wybierz, co dodać" in s.try_run("fill").json()["error"]
    assert s.get()["step_counts"] == {}


def test_background_for_all_takes_only_finished_masks(scene, room):
    s = scene(background=room)
    s.make("mask", limit=2)
    s.order("mask")  # the other two are still in the queue
    plan = s.plan()["background"]
    assert plan["todo"] == s.ids(0, 1) and plan["left_out"] == {"no_mask": 2}
    s.order("background")
    assert s.states("background") == ["queued", "queued", "", ""]
    assert s.plan()["mask"]["left_out"] == {"waiting": 4}
    s.jobs()
    s.make("background", only_missing=True)
    assert s.states("background") == ["done"] * 4
    # one failed background is not filled on the bare packshot by "fill all"
    s.order("background", item_ids=s.ids(3))
    plan = s.plan()["fill"]
    assert plan["todo"] == s.ids(0, 1, 2) and plan["left_out"] == {"no_background": 1}
    s.jobs()


def test_redoing_a_step_drops_what_was_made_from_it(scene, room):
    s = scene(["1.jpg", "2.jpg"], background=room)
    for stage in ("mask", "background", "fill"):
        s.make(stage)
    s.patch_item(0, verdict="accepted")
    s.make("background", item_ids=s.ids(0))
    assert s.states("background") == ["done", "done"] and s.states("fill") == ["", "done"]
    assert s.item(0)["verdict"] == ""  # a new picture has to be looked at again
    s.make("fill")
    s.make("mask", item_ids=s.ids(0))
    assert s.states("background") == ["", "done"] and s.states("fill") == ["", "done"]
    assert s.plan()["background"]["todo"] == s.ids(0)
    # a photo that is in the queue is not ordered a second time
    s.order("mask", item_ids=s.ids(1))
    again = s.try_run("mask", item_ids=s.ids(1))
    assert again.status_code == 409 and "w kolejce" in again.json()["error"]
    s.jobs()


def test_other_settings_make_results_outdated_but_not_accepted_ones(scene, room):
    s = scene(["1.jpg", "2.jpg", "3.jpg"], background=room)
    s.make("mask")
    s.make("background")
    place = s.batch["settings"]["place"]  # the first run fixed it for photos added later
    assert place["feet"] == 0.95 and s.plan()["background"]["todo"] == []
    s.set(place={**place, "centre": place["centre"] + 0.001})  # nobody can see that
    assert s.plan()["background"]["outdated"] == []
    s.patch_item(0, verdict="accepted")
    s.set(place={**place, "centre": 0.45})
    plan = s.plan()["background"]
    assert plan["outdated"] == s.ids(0, 1, 2) and plan["todo"] == s.ids(1, 2)
    s.make("background")
    assert s.step(1, "background")["fields"]["place"].split(",")[1] == "0.4500"
    assert s.item(0)["verdict"] == "accepted"


def test_one_photo_can_stand_somewhere_else(scene, room):
    s = scene(["1.jpg", "2.jpg"], background=room)
    s.make("mask")
    common = s.plan()["place"]
    s.patch_item(1, params={"place": {"width": 0.3, "centre": 0.25, "feet": 0.8}})
    s.make("background")
    assert s.step(1, "background")["fields"]["place"] == "0.3000,0.2500,0.8000"
    assert float(s.step(0, "background")["fields"]["place"].split(",")[0]) == pytest.approx(common["width"], abs=1e-3)
    s.patch_item(1, params={"place": None})
    assert s.plan()["background"]["outdated"] == s.ids(1)


def test_every_bed_of_the_batch_fits(client, upload, scene, room):
    s = scene(["1.jpg"], background=room)
    tall = Image.new("RGB", (600, 900), (238, 234, 226))
    ImageDraw.Draw(tall).rectangle((180, 60, 420, 860), fill=(150, 110, 70))
    photo = upload("piętrowe.jpg", _jpg(tall))
    client.post(f"{s.url}/photos", json={"upload_id": photo["id"]})
    s.make("mask", item_ids=[s.get()["items"][0]["id"]])
    wide = s.plan()["place"]["width"]
    s.make("mask")
    narrow = s.plan()["place"]["width"]
    assert narrow == pytest.approx(0.93 * 0.3 / 1.5, abs=0.01)  # 240 × 800 px in a 3:2 room
    assert narrow < wide


def test_the_place_is_read_from_a_pattern_photo(scene, room, upload):
    s = scene(["1.jpg", "2.jpg"], background=room)
    s.make("mask")
    s.set(pattern=upload("wzór.jpg", bed_photo((1200, 600))), place={"width": 0.2, "centre": 0.2, "feet": 0.9})
    s._ok(s.client.post(f"{s.url}/pattern"))
    assert s.plan()["pattern_status"] == "working"
    assert "Czytam jeszcze wzór" in s.try_run("background").json()["error"]
    s.jobs()
    plan = s.plan()
    assert plan["pattern_status"] == "done" and plan["place"]["feet"] == pytest.approx(0.78, abs=0.01)
    assert plan["place"]["centre"] == pytest.approx(0.5, abs=0.01)
    assert s.get()["items"][0]["steps"][-1]["key"] == "pattern" and s.states("mask") == ["done", "done"]
    s.set(pattern=upload("pusty pokój.jpg", _jpg(Image.new("RGB", (600, 400), (230, 230, 230)))))
    s._ok(s.client.post(f"{s.url}/pattern"))
    s.jobs()
    plan = s.plan()
    assert plan["pattern_status"] == "failed" and "Nie widać łóżka" in plan["pattern_error"]
    assert plan["place"]["feet"] == 0.95  # back to the automatic place


def test_an_own_mask_counts_like_a_made_one(scene, room, upload):
    s = scene(["1.jpg", "2.jpg"], background=room)
    s.make("mask")
    s.make("background")
    mask = Image.new("L", (800, 600), 0)
    empty = upload("pusta.png", _jpg(mask))
    url = f"{s.url}/items/{s.ids(0)[0]}/mask"
    refused = s.client.post(url, json={"upload_id": empty["id"]})
    assert refused.status_code == 409 and "Maska jest pusta" in refused.json()["error"]
    ImageDraw.Draw(mask).rectangle((200, 240, 600, 470), fill=255)
    own = upload("moja maska.png", _jpg(mask))
    s._ok(s.client.post(url, json={"upload_id": own["id"]}))
    s.get()
    assert s.step(0, "mask")["result"]["mask_url"] == own["url"] and s.step(0, "mask")["cost"] == 0
    assert s.states("background") == ["", "done"]
    s.make("background")
    assert fields_of(s.step(0, "background"))["mask"] == own["id"] and s.states("background") == ["done", "done"]
    assert s.plan()["mask"]["ready"] == s.ids(1)  # "all masks again" leaves the person's own work alone


def test_a_paused_batch_waits_and_goes_on(scene):
    s = scene(["1.jpg", "2 [[fail-once:CREDITS_DEPLETED]].jpg", "3.jpg"])
    s.make("mask")
    assert s.batch["status"] == "paused" and "Doładuj" in s.batch["pause_reason"]
    assert s.states("mask") == ["done", "paused", "paused"]
    assert s.plan()["mask"]["left_out"] == {"waiting": 2}  # they are ordered already
    s.make("mask", item_ids=s.ids(0))
    assert s.states("mask") == ["paused"] * 3
    s._ok(s.client.post(f"/api/batches/{s.batch['id']}/resume"))
    s.jobs()
    s.get()
    assert s.batch["status"] == "active" and s.states("mask") == ["done"] * 3


def test_stopping_brings_the_previous_pictures_back(scene, room):
    s = scene(["1.jpg", "2.jpg"], background=room)
    for stage in ("mask", "background", "fill"):
        s.make(stage)
    before = [[s.step(n, k)["id"] for k in ("mask", "background", "fill")] for n in (0, 1)]
    s.order("mask", only_missing=False)
    assert s.states("fill") == ["", ""]
    s._ok(s.client.post(f"{s.url}/stop"))
    s.get()
    assert [[s.step(n, k)["id"] for k in ("mask", "background", "fill")] for n in (0, 1)] == before
    assert s.jobs() == 0 and s.batch["status"] == "active"
    s.make("fill", only_missing=False)  # the batch is still open for work
    assert s.states("fill") == ["done", "done"]


def test_a_failed_redo_can_go_back(scene, room):
    s = scene(["1.jpg"], background=room)
    for stage in ("mask", "background"):
        s.make(stage)
    good = s.step(0, "background")["id"]
    s.set(fill_note="[[fail:SAFETY_NO_IMAGE]]")
    s.make("fill")
    failed = s.step(0, "fill")
    assert failed["status"] == "failed" and "nie zwrócił obrazu" in failed["error"]
    back = f"{s.url}/items/{s.ids(0)[0]}/restore"
    assert s.client.post(back).status_code == 409  # there was no earlier fill
    s.set(fill_note="")
    s.make("fill")
    filled = s.step(0, "fill")["id"]
    s.set(fill_note="[[fail:SAFETY_NO_IMAGE]]")
    s.make("fill", item_ids=s.ids(0))
    s._ok(s.client.post(back))
    s.get()
    assert s.step(0, "fill")["id"] == filled and s.step(0, "background")["id"] == good


def test_one_bad_photo_does_not_stop_the_others(scene):
    s = scene(["1.jpg", "2 [[fail:SAFETY_NO_IMAGE]].jpg", "3.jpg"])
    s.make("mask")
    assert s.states("mask") == ["done", "failed", "done"] and s.batch["status"] == "active"
    assert s.plan()["mask"]["todo"] == s.ids(1)


def test_zip_of_the_accepted_and_of_all(scene, room):
    s = scene(["Łóżko 1.jpg", "Łóżko 2.jpg", "Łóżko 3.jpg"], background=room)
    s.make("mask")
    s.make("background")
    s.make("fill", item_ids=s.ids(0))
    assert "zaakceptowanych" in s.client.get(f"{s.url}/zip").json()["error"]
    s.patch_item(0, verdict="accepted")
    s.patch_item(1, verdict="accepted")
    s.patch_item(2, verdict="rejected")

    def names(**params):
        answer = s.client.get(f"{s.url}/zip", params=params)
        return zipfile.ZipFile(io.BytesIO(answer.content)).namelist()

    assert names() == ["Łóżko 1-wypelnienie.jpg", "Łóżko 2-tlo.jpg"]
    assert names(stage="background") == ["Łóżko 1-tlo.jpg", "Łóżko 2-tlo.jpg"]
    assert len(names(which="all")) == 3


def test_a_background_photo_lives_as_long_as_its_batch(client, scene, room):
    s = scene(["1.jpg", "2.jpg"], background=room)
    s.make("mask")
    s.make("background", item_ids=s.ids(0))
    client.delete(f"/api/batches/{s.batch['id']}/items/{s.ids(0)[0]}")  # the only photo that used it
    assert client.get(room["url"]).status_code == 200
    client.delete(f"/api/batches/{s.batch['id']}")
    assert client.get(room["url"]).status_code == 404


def test_other_batches_are_not_scenes(client, upload):
    photo = upload()
    item = {"action": "studio.generate", "files": [{"field": "base_image", "upload": photo["id"]}]}
    batch = client.post("/api/jobs", json={"kind": "studio", "items": [item]}).json()
    assert client.post(f"{URL}/{batch['id']}/run", json={"stage": "mask"}).status_code == 404
    client.post(f"/api/batches/{batch['id']}/cancel")
