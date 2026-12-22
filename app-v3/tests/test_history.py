"""What people see on Historia and Porównywarka: who made what, when, for how much."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from nano.db import session_scope
from nano.models import Batch, Item, Step, User


def editorial(client, name, *, kind="editorial", **fields):
    body = {
        "kind": kind,
        "title": name,
        "items": [{"action": "free.generate", "name": name, "fields": {"prompt": name, "aspect": "4:3", **fields}}],
    }
    answer = client.post("/api/jobs", json=body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def history(client, **params):
    answer = client.get("/api/history", params=params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def names(page):
    return [r["name"] for r in page["renders"]]


@pytest.fixture
def old_renders():
    """Writes finished renders straight into the database: (name, finished_at, cost, more)."""

    def write(kind, rows, **batch):
        with session_scope() as session:
            order = Batch(kind=kind, title=f"Partia {kind}", **batch)
            session.add(order)
            session.flush()
            for number, (name, finished_at, cost, more) in enumerate(rows):
                item = Item(batch_id=order.id, name=name, position=number)
                session.add(item)
                session.flush()
                values = {"action": "studio.generate", "status": "done", "model": "gemini-3-pro-image"} | more
                session.add(Step(batch_id=order.id, item_id=item.id, finished_at=finished_at, cost=cost, **values))
            return order.id

    return write


def test_a_render_appears_with_everything_a_person_wants_to_know(client, run_jobs):
    batch = editorial(client, "Łóżko w ogrodzie", tod="golden_hour")
    run_jobs()
    page = history(client, q="ogrodzie łóżko")
    assert page["total"] == 1 and page["next_cursor"] is None
    render = page["renders"][0]
    assert (render["batch_id"], render["kind"], render["label"]) == (batch["id"], "editorial", "Kadr od zera")
    assert render["user_name"] and render["cost"] > 0 and render["model_label"] == "NB 2.1"
    assert client.get(render["pictures"][0]["url"]).status_code == 200 and not render["pictures"][0]["missing"]

    details = client.get(f"/api/history/{render['id']}").json()
    assert details["fields"]["tod"] == "golden_hour"
    assert details["result"]["resolution"] == "1K" and details["catalogue"]["status"] == "published"
    assert client.get("/api/history/nie-ma").status_code == 404


def test_filters(client, run_jobs, upload):
    good = editorial(client, "filtr dobry 100%")
    editorial(client, "filtr zły [[fail:SAFETY_NO_IMAGE]]")
    editorial(client, "filtr wideo", kind="filtr-inny")
    run_jobs()
    item = good["items"][0]["id"]
    client.patch(f"/api/batches/{good['id']}/items/{item}", json={"verdict": "accepted"})
    assert names(history(client, q="filtr")) == [
        "filtr wideo",
        "filtr zły [[fail:SAFETY_NO_IMAGE]]",
        "filtr dobry 100%",
    ]
    assert names(history(client, q="filtr", state="accepted")) == ["filtr dobry 100%"]
    failed = history(client, q="filtr", state="failed")["renders"]
    assert len(failed) == 1 and failed[0]["error"] and failed[0]["pictures"] == []
    assert names(history(client, q="filtr", kind="filtr-inny")) == ["filtr wideo"]
    assert names(history(client, q="100%")) == ["filtr dobry 100%"]  # % is a sign, not "anything"
    me = client.get("/api/auth/me").json()["id"]
    assert history(client, q="filtr", user=me)["total"] == 3
    assert history(client, q="filtr", user=me + 1000)["total"] == 0
    offered = client.get("/api/history/filters").json()
    assert "filtr-inny" in offered["kinds"] and me in [p["id"] for p in offered["people"]]
    assert {"id": "gemini-nano-banana-2.1", "label": "NB 2.1"} in offered["models"]


def test_only_the_newest_render_of_an_accepted_photo_counts_as_accepted(client, run_jobs):
    batch = editorial(client, "poprawiany")
    run_jobs()
    item = batch["items"][0]["id"]
    again = {"action": "free.generate", "fields": {"prompt": "poprawiany drugi raz"}}
    client.post(f"/api/batches/{batch['id']}/items/{item}/steps", json=again)
    run_jobs()
    client.patch(f"/api/batches/{batch['id']}/items/{item}", json={"verdict": "accepted"})
    assert [r["superseded"] for r in history(client, q="poprawiany")["renders"]] == [False, True]
    accepted = history(client, q="poprawiany", state="accepted")
    assert accepted["total"] == 1 and not accepted["renders"][0]["superseded"]


def test_masks_are_left_out_until_asked_for(client, run_jobs, upload):
    photo = upload("maskowane.jpg")
    item = {
        "action": "scene.mask",
        "name": "maskowane",
        "upload_id": photo["id"],
        "files": [{"field": "image", "upload": photo["id"]}],
    }
    client.post("/api/jobs", json={"kind": "meli-scene", "items": [item]})
    run_jobs()
    assert history(client, q="maskowane")["total"] == 0
    render = history(client, q="maskowane", masks=True)["renders"][0]
    assert render["pictures"][0]["type"] == "mask"
    details = client.get(f"/api/history/{render['id']}").json()
    assert details["source"]["name"] == "maskowane.jpg" and details["files"][0]["missing"] is False


def test_pages_hold_every_render_once_newest_first(client, old_renders):
    noon = datetime(2024, 3, 5, 12, tzinfo=UTC)
    failed = {"status": "failed", "error": "nie wyszło"}
    rows = [(f"strona {i}", noon - timedelta(minutes=i // 3), 0.1, failed if i % 4 == 0 else {}) for i in range(25)]
    old_renders("strony", rows)
    seen, cursor, pages = [], "", 0
    while True:
        page = history(client, kind="strony", limit=7, cursor=cursor)
        assert page["total"] == (25 if not cursor else None)
        seen += [(r["finished_at"], r["name"]) for r in page["renders"]]
        pages += 1
        cursor = page["next_cursor"]
        if not cursor:
            break
    assert pages == 4 and len({name for _, name in seen}) == 25
    assert [at for at, _ in seen] == sorted((at for at, _ in seen), reverse=True)
    assert client.get("/api/history", params={"cursor": "bzdura"}).status_code == 400


def test_a_deleted_file_is_said_to_be_deleted(client, run_jobs, environment):
    from pathlib import Path

    editorial(client, "do sprzątania")
    run_jobs()
    render = history(client, q="sprzątania")["renders"][0]
    (Path(environment["DATA_DIR"]) / "outputs" / render["pictures"][0]["url"].rsplit("/", 1)[1]).unlink()
    assert history(client, q="sprzątania")["renders"][0]["pictures"][0]["missing"] is True


def test_imported_photos_and_colour_sets(client, old_renders):
    set_result = {
        "anchor": {"color": "sand", "image_url": "/api/outputs/a.jpg"},
        "variants": [{"color": "sage", "image_url": "/api/outputs/b.jpg"}, {"color": "x", "error": "nie"}],
    }
    when = datetime(2023, 1, 2, 9, tzinfo=UTC)
    old_renders("import", [("stare", when, 0.04, {"result": set_result})], settings={"imported": True})
    render = history(client, kind="import")["renders"][0]
    assert render["imported"] and render["user_name"] == ""
    assert [(p["color"], p["missing"]) for p in render["pictures"]] == [("sand", True), ("sage", True)]


def test_the_trace_shows_the_prompt_but_no_folders_of_the_server(client, run_jobs, upload):
    editorial(client, "ślad promptu", mat="boucle", color="sand")
    run_jobs()
    picture = history(client, q="ślad")["renders"][0]["pictures"][0]
    assert picture["has_trace"]
    answer = client.get(f"/api/traces/{picture['generation_id']}")
    trace = answer.json()
    assert "ślad promptu" in trace["prompt"] and len(trace["prompt_sha256"]) == 64
    assert trace["references"] and all("/" not in r["filename"] for r in trace["references"])
    assert "output_path" not in answer.text
    assert client.get("/api/traces/00000000-0000-4000-8000-000000000000").status_code == 404
    for bad in ("..%2f..%2fengine%2fcosts", "costs.db", "%2e%2e", picture["generation_id"] + ".json"):
        assert client.get(f"/api/traces/{bad}").status_code in (404, 422), bad


def test_costs_add_up_and_a_day_is_a_polish_day(client, old_renders):
    late = datetime(2024, 7, 1, 22, 30, tzinfo=UTC)  # half past midnight on 2 July in Poland
    rows = [
        ("a", late, 0.10, {}),
        ("b", late - timedelta(hours=2), 0.20, {"model": "veo-3.1-generate-preview"}),
        ("c", late, 0.0, {"status": "failed"}),
        ("d", datetime(2024, 8, 3, 12, tzinfo=UTC), 0.30, {"superseded": True}),
    ]
    old_renders("koszty", rows)
    days = client.get("/api/costs", params={"kind": "koszty"}).json()
    assert [(p["key"], p["cost"], p["renders"], p["failed"]) for p in days["periods"]] == [
        ("2024-07-01", 0.2, 1, 0),
        ("2024-07-02", 0.1, 1, 1),
        ("2024-08-03", 0.3, 1, 0),
    ]
    assert (days["total"]["cost"], days["total"]["renders"], days["total"]["failed"]) == (0.6, 3, 1)
    assert [(m["label"], m["cost"]) for m in days["models"]] == [("Pro", 0.4), ("Veo 3.1", 0.2)]
    assert [p["label"] for p in days["people"]] == ["bez konta"]
    july = client.get(
        "/api/costs", params={"kind": "koszty", "by": "month", "first_day": "2024-07-01", "last_day": "2024-07-31"}
    ).json()
    assert [(p["key"], p["cost"]) for p in july["periods"]] == [("2024-07", 0.3)]
    assert history(client, kind="koszty", first_day="2024-07-02", last_day="2024-07-02")["total"] == 2


def test_deleting_photos_does_not_change_what_was_spent(client, run_jobs):
    before = client.get("/api/costs").json()["total"]
    batch = editorial(client, "do usunięcia")
    run_jobs()
    spent = client.get("/api/costs").json()["total"]
    assert spent["cost"] > before["cost"]
    assert client.delete(f"/api/batches/{batch['id']}").status_code == 204
    assert client.get("/api/costs").json()["total"] == spent


def test_everybody_with_an_account_sees_history_and_costs(app, anonymous, client):
    from fastapi.testclient import TestClient

    from nano.security import hash_password

    assert anonymous.get("/api/history").status_code == 401
    assert anonymous.get("/api/costs").status_code == 401
    with session_scope() as session:
        session.add(User(email="ola-historia@example.com", name="Ola", password_hash=hash_password("haslo-oli-123")))
    ola = TestClient(app)
    login = ola.post("/api/auth/login", json={"email": "ola-historia@example.com", "password": "haslo-oli-123"})
    assert login.status_code == 200
    assert ola.get("/api/history").status_code == 200 and ola.get("/api/costs").status_code == 200
