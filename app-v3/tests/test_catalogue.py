"""The live catalogue: draft, checks, test render, publishing, undo."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import pytest
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
VALETTA = {
    "id": "valetta",
    "name_pl": "Valetta",
    "prop_pl": "tkana, melanżowa",
    "finish_pl": "matowy",
    "tex": "weave",
    "noun_en": "herringbone wool upholstery fabric",
    "texture_en": "A heavy herringbone wool weave with crisp V-shaped ribs about 5 mm wide.",
    "avoid_en": ["shiny surface"],
}


def picture(colour=(10, 120, 200), size=(400, 300), kind="PNG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, colour).save(buffer, kind)
    return buffer.getvalue()


class Admin:
    """What the Katalog page does, in short words."""

    def __init__(self, client):
        self.client = client
        self.load()

    def load(self):
        self.state = self.client.get("/api/catalogue").json()
        return self.state

    @property
    def catalog(self):
        return self.state["payload"]["catalog"]

    def material(self, entry_id):
        return next(m for m in self.catalog["materials"] if m["id"] == entry_id)

    def take(self, answer, status=200):
        assert answer.status_code == status, answer.text
        if status == 200:
            self.state = answer.json()
        return answer.json()

    def save(self, status=200):
        body = {"revision": self.state["revision"], "payload": self.state["payload"]}
        return self.take(self.client.put("/api/catalogue/draft", json=body), status)

    def picture(self, area, entry_id, role, data=None, status=200):
        form = {"revision": self.state["revision"], "area": area, "entry_id": entry_id, "role": role}
        files = {"file": ("probka.png", data or picture(), "image/png")}
        return self.take(self.client.post("/api/catalogue/draft/pictures", data=form, files=files), status)

    def remove_picture(self, area, entry_id, role):
        query = {"revision": self.state["revision"], "area": area, "entry_id": entry_id, "role": role}
        return self.take(self.client.delete("/api/catalogue/draft/pictures", params=query))

    def publish(self, note="", status=200):
        body = {"revision": self.state["revision"], "note": note}
        return self.take(self.client.post("/api/catalogue/publish", json=body), status)

    def restore(self, version_id, status=200, current_id=None):
        body = {"current_id": current_id or self.state["published_id"]}
        return self.take(self.client.post(f"/api/catalogue/versions/{version_id}/restore", json=body), status)

    def versions(self):
        return self.client.get("/api/catalogue/versions").json()

    def words(self):
        return [c["text"] for c in self.state["changes"]]

    def errors(self):
        return {p["path"]: p["message"] for p in self.state["problems"] if p["level"] == "error"}


@pytest.fixture
def admin(client):
    admin = Admin(client)
    start = admin.state["published_id"]
    yield admin
    admin.load()  # other tests expect the catalogue they know
    if admin.state["revision"]:
        client.delete("/api/catalogue/draft", params={"revision": admin.state["revision"]})
    if admin.load()["published_id"] != start:
        client.post(f"/api/catalogue/versions/{start}/restore", json={"current_id": admin.state["published_id"]})


@pytest.fixture
def sent(monkeypatch):
    """Everything the engine sends to the image model: [(prompt, [pictures])]."""
    from nano.engine import fake
    from nano.engine.adapter import get_engine

    get_engine()
    calls = []
    real = fake._FakeModels.generate_content

    def spy(self, *, model, contents, config):
        parts = contents[-1].parts
        prompt = "\n".join(p.text for p in parts if p.text)
        calls.append((prompt, [p.inline_data.data for p in parts if p.inline_data and p.inline_data.data]))
        return real(self, model=model, contents=contents, config=config)

    monkeypatch.setattr(fake._FakeModels, "generate_content", spy)
    return calls


def order(client, photo, *, use_draft=False, status=201, action="studio.generate", field="base_image", **fields):
    item = {
        "action": action,
        "upload_id": photo["id"],
        "fields": {"color": "greige", "background": "ivory", **fields},
        "files": [{"field": field, "upload": photo["id"]}],
    }
    answer = client.post("/api/jobs", json={"kind": "catalogue-test", "use_draft": use_draft, "items": [item]})
    assert answer.status_code == status, answer.text
    return answer.json()


def colour_of(data: bytes):
    return Image.open(io.BytesIO(data)).convert("RGB").resize((1, 1)).getpixel((0, 0))


def has_picture(pictures, colour):
    return any(all(abs(a - b) < 12 for a, b in zip(colour_of(p), colour, strict=True)) for p in pictures)


def test_a_new_fabric_reaches_the_prompt_without_a_restart(admin, client, upload, run_jobs, sent):
    photo, swatch = upload(), (10, 120, 200)
    admin.catalog["materials"].append(dict(VALETTA))
    admin.save()
    admin.picture("materials", "valetta", "macro", picture(swatch))
    assert admin.words() == ["nowa tkanina Valetta"] and not admin.errors()

    # The draft can be tried; nobody else sees it yet.
    order(client, photo, use_draft=True, mat="valetta")
    run_jobs()
    prompt, pictures = sent.pop()
    assert VALETTA["noun_en"] in prompt and VALETTA["texture_en"] in prompt and "shiny surface" in prompt
    assert has_picture(pictures, swatch)
    order(client, photo, mat="valetta")
    run_jobs()
    prompt, pictures = sent.pop()
    assert "herringbone" not in prompt and not has_picture(pictures, swatch)
    offered = client.get("/api/app-config").json()
    assert "valetta" not in {m["id"] for m in offered["catalog"]["materials"]}

    admin.publish("Nowa tkanina od dostawcy")
    offered = client.get("/api/app-config").json()
    assert "valetta" in {m["id"] for m in offered["catalog"]["materials"]}
    assert client.get(offered["files"]["material-references/valetta.jpg"]).headers["content-type"] == "image/jpeg"
    order(client, photo, mat="valetta")
    run_jobs()
    prompt, pictures = sent.pop()
    assert VALETTA["texture_en"] in prompt and has_picture(pictures, swatch)
    # A close-up of the whole product never gets a second look at the room, the fabric stays (invariant 9).
    order(client, photo, mat="valetta", shot="detail_fabric")
    run_jobs()
    prompt, pictures = sent.pop()
    assert VALETTA["noun_en"] in prompt and has_picture(pictures, swatch)


def test_an_ordered_batch_keeps_its_texts_and_undo_brings_the_old_ones_back(admin, client, upload, run_jobs, sent):
    photo, before = upload(), admin.state["published_id"]
    old_text = admin.material("boucle")["texture_en"]
    waiting = order(client, photo, mat="boucle")
    admin.material("boucle")["texture_en"] = "Bouclé of tiny frozen peas, rolled in thick yarn loops."
    admin.save()
    assert admin.words() == ["bouclé: zmieniony opis faktury"]
    assert admin.state["changes"][0]["before"] == old_text
    published = admin.publish()["published_id"]

    run_jobs()  # ordered before publishing
    assert old_text in sent[0][0] and "frozen peas" not in sent[0][0]
    assert client.get(f"/api/batches/{waiting['id']}").json()["catalogue_version_id"] == before
    order(client, photo, mat="boucle")
    run_jobs()
    assert "frozen peas" in sent[1][0] and old_text not in sent[1][0]

    admin.restore(before)
    order(client, photo, mat="boucle")
    run_jobs()
    assert old_text in sent[2][0] and "frozen peas" not in sent[2][0]

    # The undone text is not lost: it can be corrected and published again.
    admin.take(client.post(f"/api/catalogue/versions/{published}/edit"))
    assert "frozen peas" in admin.material("boucle")["texture_en"] and admin.state["revision"] == 1


def test_a_test_render_does_not_change_when_the_draft_does(admin, client, upload, run_jobs, sent):
    admin.material("linen")["texture_en"] = "Heavy linen, first try."
    admin.save()
    order(client, upload(), use_draft=True, mat="linen")
    admin.material("linen")["texture_en"] = "Heavy linen, second try."
    admin.save()
    run_jobs()
    assert "first try" in sent[0][0] and "second try" not in sent[0][0]


def test_two_people_do_not_overwrite_each_other(admin, client):
    ola, jan = admin, Admin(client)
    ola.material("knit")["name_pl"] = "dzianina Oli"
    ola.save()
    jan.material("linen")["name_pl"] = "len Jana"
    refused = jan.save(status=409)
    assert refused["error_code"] == "CATALOGUE_CONFLICT" and "nie jest zapisana" in refused["error"]
    jan.load()
    assert jan.material("knit")["name_pl"] == "dzianina Oli" and jan.state["draft"]["author"]
    jan.material("linen")["name_pl"] = "len Jana"
    jan.save()
    assert ola.publish(status=409)["error_code"] == "CATALOGUE_CONFLICT"  # Ola has not seen Jan's change
    assert ola.picture("materials", "knit", "macro", status=409)["error_code"] == "CATALOGUE_CONFLICT"
    jan.publish()
    assert ola.save(status=409)["error"].startswith("Szkic został w międzyczasie opublikowany")


def test_an_undo_does_not_remove_a_newer_version(admin, client):
    first = admin.state["published_id"]
    admin.material("knit")["name_pl"] = "dzianina 1"
    admin.save()
    mine = admin.publish()["published_id"]
    admin.material("knit")["name_pl"] = "dzianina 2"
    admin.save()
    admin.publish()
    assert admin.restore(first, status=409, current_id=mine)["error_code"] == "CATALOGUE_CONFLICT"


def test_history_says_who_changed_what(admin):
    start = admin.state["published_id"]
    catalog = admin.catalog
    cremona = next(c for c in catalog["collections"] if c["id"] == "cremona")
    cremona["codes"].append({"code": "V04", "hex": "#aabbcc", "name_pl": "VALT_04"})
    catalog["scenes"] = [s for s in catalog["scenes"] if s["id"] != "boho"]
    admin.state["payload"]["default_models"]["retusz"] = "gemini-nano-banana-3"
    admin.state["payload"]["meli"]["colors"].append({"id": "dab", "name_pl": "Dąb", "hex": "c8a27a", "opacity": 30})
    admin.save()
    admin.picture("materials", "linen", "left")
    expected = [
        "nowy kolor VALT_04 (kolekcja Cremona)",
        "usunięta scena Boho ciepłe",
        "nowy kolor Meli Dąb",
        "len tapicerski: nowe zdjęcie — lewy kąt",
    ]
    assert admin.words() == expected
    admin.publish("  Porządki  ")
    # Published in its tidy form: HEX in capitals, the description made from the HEX.
    code = next(c for c in admin.catalog["collections"] if c["id"] == "cremona")["codes"][-1]
    assert code["hex"] == "#AABBCC" and "#AABBCC" in code["prompt_en"]
    assert admin.state["payload"]["meli"]["colors"][0]["hex"] == "#C8A27A"
    newest = admin.versions()[0]
    assert newest["current"] and newest["note"] == "Porządki" and newest["author"] == "Administrator"
    assert [c["text"] for c in newest["changes"]] == expected
    admin.restore(start)
    newest = admin.versions()[0]
    assert newest["note"] == f"Przywrócono wersję {start}" and "nowa scena Boho ciepłe" in [
        c["text"] for c in newest["changes"]
    ]
    assert admin.restore(start, status=409)["error_code"] == "NO_CHANGES"


def test_the_starting_catalogue_is_clean_and_its_copy_equals_the_files_in_the_repository(admin, client):
    assert admin.state["problems"] == [] and admin.state["revision"] == 0

    def copy():
        answer = client.get("/api/catalogue/export")
        assert "attachment" in answer.headers["content-disposition"]
        return zipfile.ZipFile(io.BytesIO(answer.content))

    archive = copy()
    names = set(archive.namelist())
    assert {"catalog.json", "meli/palette.json", "scene-references/cyclorama_softblush.png"} <= names
    for name in names:
        assert archive.read(name) == (REPO / "app-v2" / name).read_bytes(), name

    admin.material("knit")["name_pl"] = "dzianina miękka"
    admin.save()
    admin.publish()
    old = (REPO / "app-v2" / "catalog.json").read_text(encoding="utf-8").splitlines()
    new = copy().read("catalog.json").decode().splitlines()
    assert [n for n, o in zip(new, old, strict=True) if n != o] == ['      "name_pl": "dzianina miękka",']


def test_a_broken_draft_is_kept_but_not_used(admin, client, upload):
    admin.material("boucle")["texture_en"] = ""
    admin.catalog["collections"].append(
        {"id": "", "name_pl": "", "material": "gone", "codes": [{"code": "", "hex": ""}, {"code": "", "hex": "x"}]}
    )
    admin.save()
    assert "nie może być puste" in admin.errors()["materials/1/texture_en"]
    assert client.get("/api/app-config?which=draft").status_code == 200  # the page still opens
    assert admin.publish(status=422)["error_code"] == "CATALOGUE_INVALID"
    order(client, upload(), use_draft=True, status=422)  # no money is spent on it
    assert admin.load()["revision"] == 1


def test_a_fabric_can_be_removed_once_no_collection_uses_it(admin, client):
    catalog = admin.catalog
    catalog["materials"] = [m for m in catalog["materials"] if m["id"] != "corduroy"]
    admin.save()
    assert "corduroy" in " ".join(admin.errors().values())
    catalog = admin.catalog
    catalog["collections"] = [c for c in catalog["collections"] if c["material"] != "corduroy"]
    admin.save()
    assert not admin.errors()
    assert "material-references/corduroy.jpg" not in admin.state["files"]
    admin.publish()
    assert client.get("/api/app-config").json()["files"].keys() == admin.state["files"].keys()


def test_default_model_of_a_page(admin, client, upload):
    models = client.get("/api/engine/meli/config").json()["models"]
    wanted = models[-1]["id"]
    admin.state["payload"]["default_models"].update(meli=wanted, studio="gemini-3-pro-image")
    admin.save()
    assert "Meli: zmieniony domyślny model" in admin.words()
    admin.publish()
    assert client.get("/api/app-config").json()["default_models"]["studio"] == "gemini-3-pro-image"
    assert client.get("/api/engine/config").json()["default_model"] == "gemini-3-pro-image"
    assert client.get("/api/engine/meli/config").json()["default_model"] == wanted
    batch = order(client, upload())
    assert batch["items"][0]["steps"][0]["fields"]["model"] == "gemini-3-pro-image"
    client.post(f"/api/batches/{batch['id']}/cancel")


def test_pictures_of_backdrops_scenes_and_wood_colours(admin, client, upload, run_jobs, sent):
    plate = (90, 40, 140)
    admin.picture("backdrops", "ivory", "plate", picture(plate, size=(3000, 1500)))
    assert admin.catalog["backdrops"][0]["plate"] == "ivory.jpg"
    assert "scene-references/cyclorama_architectural.png" not in admin.state["files"]
    stored = client.get(admin.state["files"]["scene-references/ivory.jpg"]).content
    assert Image.open(io.BytesIO(stored)).size == (2048, 1024)
    order(client, upload(), use_draft=True, mat="boucle", shot="hero")
    run_jobs()
    assert has_picture(sent[0][1], plate)
    admin.remove_picture("backdrops", "ivory", "plate")
    assert admin.catalog["backdrops"][0]["plate"] is None and not admin.errors()

    admin.picture("scenes", "loft", "photo")
    assert admin.catalog["scenes"][1]["photo"] == "loft.photo.jpg"

    admin.state["payload"]["meli"]["colors"] = [{"id": "dab", "name_pl": "Dąb"}]
    admin.save()
    assert "zdjęcie wzornika" in admin.errors()["meli/0/hex"]
    for _ in range(4):
        admin.picture("meli", "dab", "new")
    assert "najwyżej 4" in admin.picture("meli", "dab", "new", status=400)["error"]
    admin.remove_picture("meli", "dab", "2")
    names = [n for n in admin.state["files"] if n.startswith("meli-references/")]
    assert sorted(names) == ["meli-references/dab-3.jpg", "meli-references/dab-4.jpg", "meli-references/dab.jpg"]
    admin.publish()
    colour = client.get("/api/engine/meli/config").json()["palette"][0]
    assert colour["name_pl"] == "Dąb" and len(colour["references"]) == 3


def test_bad_pictures_are_refused(admin):
    assert "128×128" in admin.picture("materials", "knit", "macro", picture(size=(100, 400)), status=400)["error"]
    assert "zdjęcia" in admin.picture("materials", "knit", "macro", b"not a picture", status=400)["error"]
    assert "nie ma już" in admin.picture("materials", "nope", "macro", status=400)["error"]
    assert admin.load()["revision"] == 0


def test_discarding_the_draft(admin, client):
    before = json.dumps(admin.state["payload"], sort_keys=True)
    admin.material("knit")["name_pl"] = "inna"
    admin.save()
    admin.take(client.delete("/api/catalogue/draft", params={"revision": admin.state["revision"]}))
    assert admin.state["draft"] is None and json.dumps(admin.state["payload"], sort_keys=True) == before
    assert admin.publish(status=409)["error_code"] == "NO_DRAFT"


def test_only_administrators_change_the_catalogue(anonymous):
    from nano.db import session_scope
    from nano.models import User
    from nano.security import hash_password

    account = {"email": "pracownik@example.com", "password": "haslo-pracownika-1"}
    with session_scope() as session:
        password = hash_password(account["password"])
        session.add(User(email=account["email"], name="Ewa", password_hash=password, role="user"))
    routes = [("GET", ""), ("GET", "/versions"), ("GET", "/export"), ("DELETE", "/draft?revision=0")]
    for expected in (401, 403):
        answers = [anonymous.request(method, f"/api/catalogue{path}").status_code for method, path in routes]
        assert answers == [expected] * len(routes)
        assert anonymous.post("/api/auth/login", json=account).status_code == 200
    assert anonymous.get("/api/app-config").status_code == 200
    assert anonymous.get("/api/app-config?which=draft").status_code == 403
    test = {"kind": "catalogue-test", "use_draft": True, "items": [{"action": "studio.generate"}]}
    assert anonymous.post("/api/jobs", json=test).status_code == 403
