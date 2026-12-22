"""Bad moments that cost money or photos: each of these went wrong once."""

from __future__ import annotations

import threading
import time
import types
from datetime import timedelta
from pathlib import Path

import pytest
import sqlalchemy as sa

from nano import batches
from nano.db import session_scope
from nano.jobs import queue, runner
from nano.models import CANCELLED, DONE, PAUSED, QUEUED, RUNNING, Batch, Step, StoredFile, now
from test_jobs import order, step_of


@pytest.fixture(autouse=True)
def _leave_nothing_open():
    yield
    with session_scope() as session:
        open_steps = sa.update(Step).where(Step.status.in_((QUEUED, RUNNING, PAUSED)))
        session.execute(open_steps.values(status=CANCELLED))


def masks(client, uploads):
    return order(client, uploads, kind="meli-scene", action="scene.mask", field="image")


def read(client, batch):
    return client.get(f"/api/batches/{batch['id']}").json()


def step_row(batch, item=0) -> Step:
    with session_scope() as session:
        return session.get(Step, step_of(batch, item)["id"])


def age(batch, item=0, **delta) -> None:
    """The step waits (or runs) since long ago, and the queue has lost its entry."""
    with session_scope() as session:
        step = session.get(Step, step_of(batch, item)["id"])
        step.queued_at = now() - timedelta(**delta)
        step.started_at = step.started_at and now() - timedelta(**delta)
        lost = sa.text("update dbos.workflow_status set status='PENDING' where workflow_uuid like :id")
        session.execute(lost, {"id": f"{step.id}-%"})


# --- the repair of lost steps ------------------------------------------------------------


def test_a_photo_that_ends_while_repair_looks_is_not_paid_twice(client, upload, monkeypatch, run_jobs):
    batch = order(client, [upload()])
    step = step_of(batch)["id"]
    age(batch, minutes=5)
    look = queue.waiting_ids

    def the_worker_ends_it_now(session, ids):
        runner.run_step(step, 1)
        return look(session, ids)

    monkeypatch.setattr(queue, "waiting_ids", the_worker_ends_it_now)
    runner.repair()
    row = step_row(batch)
    assert (row.status, row.run_no, row.starts) == (DONE, 1, 1)


def test_repair_leaves_a_running_photo_alone_and_takes_over_a_dead_one(client, upload, run_jobs):
    batch = order(client, [upload()])
    step = step_of(batch)["id"]
    assert runner._begin(step, 1)
    age(batch, minutes=20)
    with runner._step_lock(step):  # another worker is still busy with it
        runner.repair()
    assert (step_row(batch).status, step_row(batch).run_no) == (RUNNING, 1)
    runner.repair()  # that worker was killed: its lock is gone
    assert (step_row(batch).status, step_row(batch).run_no) == (QUEUED, 2)
    assert run_jobs() == 1
    assert step_of(read(client, batch))["status"] == "done"


@pytest.mark.parametrize(("click", "status"), [("pause", PAUSED), ("cancel", CANCELLED)])
@pytest.mark.parametrize("by", ["repair", "new worker"])
def test_paused_or_cancelled_and_then_the_worker_dies(client, upload, click, status, by):
    batch = masks(client, [upload()])
    step = step_of(batch)["id"]
    assert runner._begin(step, 1)
    client.post(f"/api/batches/{batch['id']}/{click}")
    if by == "repair":
        age(batch, minutes=5)
        runner.repair()
    else:
        runner.run_step(step, 1)
    batch = read(client, batch)
    assert batch["step_counts"] == {status: 1} and batch["cost"] == 0


# --- clicks at the wrong moment ------------------------------------------------------------


@pytest.mark.parametrize(("click", "status"), [(batches.pause, PAUSED), (batches.cancel, CANCELLED)])
def test_a_click_just_before_the_photo_starts_counts(client, upload, click, status):
    batch = masks(client, [upload()])
    worker = threading.Thread(target=runner.run_step, args=(step_of(batch)["id"], 1))
    with session_scope() as session:
        click(session, batches.lock(session, batch["id"]))
        worker.start()  # it sees the photo before this click is stored
        time.sleep(0.5)
    worker.join()
    batch = read(client, batch)
    assert batch["step_counts"] == {status: 1} and batch["cost"] == 0


def test_a_cancelled_batch_takes_no_retry(client, upload, run_jobs):
    batch = order(client, [upload("[[fail:SAFETY_NO_IMAGE]].jpg")])
    run_jobs()
    client.post(f"/api/batches/{batch['id']}/cancel")
    answer = client.post(f"/api/batches/{batch['id']}/retry", json={})
    assert answer.status_code == 409 and "anulowana" in answer.json()["error"]
    assert read(client, batch)["step_counts"] == {"failed": 1}


def test_the_cost_of_a_photo_deleted_while_it_is_made(client, upload):
    from nano.engine.adapter import get_engine

    batch = order(client, [upload()])
    before = client.get("/api/costs").json()["total"]
    render = get_engine().run

    def slow(*order_facts):
        answer = render(*order_facts)
        assert client.delete(f"/api/batches/{batch['id']}").status_code == 204
        return answer

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(get_engine(), "run", slow)
        runner.run_step(step_of(batch)["id"], 1)
    after = client.get("/api/costs").json()["total"]
    assert after["cost"] > before["cost"] + 0.03 and after["renders"] == before["renders"] + 1


def test_the_same_click_sent_four_times_at_once(client, upload):
    photo = upload()
    item = {"action": "studio.generate", "files": [{"field": "base_image", "upload": photo["id"]}]}
    body = {"kind": "studio", "client_token": "click-at-once", "items": [item]}
    answers = []
    clicks = [threading.Thread(target=lambda: answers.append(client.post("/api/jobs", json=body))) for _ in range(4)]
    for click in clicks:
        click.start()
    for click in clicks:
        click.join()
    assert [a.status_code for a in answers] == [201] * 4 and len({a.json()["id"] for a in answers}) == 1


# --- what must not be ordered again by itself ------------------------------------------------


def test_an_answer_that_got_lost_is_not_ordered_again(client, upload, monkeypatch, run_jobs):
    import httpx

    from nano.engine import fake
    from nano.engine.adapter import get_engine

    get_engine()  # makes the old engine importable
    import app.core.generator as generator

    calls = []

    def no_answer(self, **_):
        calls.append(1)
        raise httpx.ReadTimeout("no answer in 120 s")

    monkeypatch.setattr(fake._FakeModels, "generate_content", no_answer)
    monkeypatch.setattr(generator, "_sleep_backoff", lambda _attempt: None)
    batch = order(client, [upload()])
    assert run_jobs() == 1
    step = step_of(read(client, batch))
    assert (step["status"], step["error_code"]) == ("failed", "NETWORK_TIMEOUT")
    assert step["retryable"], "a person may still order it again"
    assert len(calls) == 4  # the engine's own tries, as on the old site; it was 12


def test_a_film_is_never_ordered_twice(client, monkeypatch, run_jobs):
    import httpx

    from nano.engine import fake
    from nano.engine.adapter import get_engine

    get_engine()
    import app.core.video_generator as films

    ordered = []

    def start(self, **_):
        ordered.append(1)
        return types.SimpleNamespace(done=False, error=None, response=None)

    class Operations:
        def get(self, _operation):
            raise httpx.ConnectError("one lost question")

    real = fake.FakeGoogleClient.__init__

    def client_with_a_bad_line(self, **options):
        real(self, **options)
        self.operations = Operations()

    monkeypatch.setattr(films, "_POLL_INTERVAL_S", 0)
    monkeypatch.setattr(fake._FakeModels, "generate_videos", start)
    monkeypatch.setattr(fake.FakeGoogleClient, "__init__", client_with_a_bad_line)
    film = {"action": "video.generate", "name": "f", "fields": {"model": "veo-3.1-generate-preview", "prompt": "x"}}
    batch = client.post("/api/jobs", json={"kind": "video", "items": [film]}).json()
    run_jobs()
    assert len(ordered) == 1 and step_of(read(client, batch))["status"] == "failed"


# --- a server with problems --------------------------------------------------------------------


def test_nothing_is_ordered_when_the_disk_is_full(client, upload, monkeypatch, run_jobs):
    from nano import storage

    batch, single = masks(client, [upload(), upload()]), order(client, [upload()])
    usage = storage.disk_usage()
    monkeypatch.setattr(storage, "disk_usage", lambda: {**usage, "free": 100 * 1024 * 1024})
    run_jobs()
    batch, single = read(client, batch), read(client, single)
    assert batch["status"] == "paused" and batch["pause_code"] == "DISK_FULL" and "miejsce" in batch["pause_reason"]
    assert batch["step_counts"] == {"paused": 2} and batch["cost"] == single["cost"] == 0
    assert step_of(single)["status"] == "failed" and "miejsce" in step_of(single)["error"]


def test_a_broken_catalogue_does_not_start_the_photo_for_ever(client, upload, monkeypatch, run_jobs):
    from nano import catalogue

    def gone(_version):
        raise FileNotFoundError("a file of the catalogue is gone")

    batch = order(client, [upload()])
    monkeypatch.setattr(catalogue, "load", gone)
    assert run_jobs() == 1
    step = step_of(read(client, batch))
    assert step["status"] == "failed" and "administratorowi" in step["error"]


def test_a_finished_photo_waits_for_a_database_that_restarts(client, upload, monkeypatch):
    from sqlalchemy.exc import OperationalError

    batch = order(client, [upload()])
    finish, tries = runner._finish, []

    def no_database_at_first(*facts):
        tries.append(1)
        if len(tries) < 3:
            raise OperationalError("select 1", {}, Exception("the database is starting"))
        finish(*facts)

    monkeypatch.setattr(runner, "_DATABASE_WAITS_S", (0, 0, 0))
    monkeypatch.setattr(runner, "_finish", no_database_at_first)
    runner.run_step(step_of(batch)["id"], 1)
    assert len(tries) == 3 and step_of(read(client, batch))["status"] == "done"


# --- deleting --------------------------------------------------------------------------------------


def colours(client, photo):
    files = [{"field": "base_image", "upload": photo["id"]}]
    first = {"action": "studio.generate", "name": "a", "upload_id": photo["id"], "files": files}
    later = {**first, "action": "studio.next-colour", "from_first": "scene_image"}
    body = {"kind": "studio-colours", "first": first, "others": [{**later, "name": n} for n in ("b", "c")]}
    answer = client.post("/api/colour-sets", json=body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def test_the_first_colour_stays_while_others_wait_for_it(client, upload, run_jobs):
    batch = colours(client, upload())
    url = f"/api/batches/{batch['id']}/items/{batch['items'][0]['id']}"
    refused = client.delete(url)
    assert refused.status_code == 409 and "czekają" in refused.json()["error"]
    assert run_jobs() == 3
    assert client.delete(url).status_code == 200


def test_a_photo_others_still_build_on_is_kept(client, upload, run_jobs, environment):
    """Also by orders that wait inside a colour set."""
    source = order(client, [upload()])
    run_jobs()
    name = Path(step_of(read(client, source))["result"]["image_url"]).name
    batch = colours(client, upload())
    with session_scope() as session:
        waiting = session.get(Batch, batch["id"]).items[1]
        files = [*waiting.params["order"]["files"], {"field": "x", "output": name}]
        waiting.params = {**waiting.params, "order": {**waiting.params["order"], "files": files}}
    file = Path(environment["DATA_DIR"]) / "outputs" / name
    client.delete(f"/api/batches/{source['id']}")
    assert file.is_file()
    client.delete(f"/api/batches/{batch['id']}")


def test_deleting_the_first_photo_keeps_the_pattern_of_the_beds(client, upload, run_jobs):
    photos, pattern, background = [upload("1.jpg"), upload("2.jpg")], upload("wzor.jpg"), upload("tlo.jpg")
    settings = {"background": background, "pattern": pattern, "place_from": "pattern"}
    body = {"client_token": "pattern-kept", "photo": {"upload_id": photos[0]["id"]}, "settings": settings}
    batch = client.post("/api/meli-scene", json=body).json()
    url = f"/api/meli-scene/{batch['id']}"
    client.post(f"{url}/photos", json={"upload_id": photos[1]["id"]})
    client.post(f"{url}/run", json={"stage": "mask"})
    client.post(f"{url}/pattern")
    run_jobs()
    before = client.get(f"{url}/plan").json()
    assert before["pattern_status"] == "done"
    client.delete(f"/api/batches/{batch['id']}/items/{batch['items'][0]['id']}")
    after = client.get(f"{url}/plan").json()
    assert (after["pattern_status"], after["place"]) == ("done", before["place"])


def test_a_photo_the_old_database_copy_does_not_call_copied(client, upload, run_jobs, environment, monkeypatch):
    """The database was copied before the photos that night; the photo must come back all the same."""
    import fake_s3
    from nano import backup
    from nano.settings import get_settings

    with fake_s3.running() as server:
        values = {"ENDPOINT": server.address, "BUCKET": fake_s3.BUCKET, "ACCESS_KEY": fake_s3.KEY, "SECRET_KEY": "s"}
        for name, value in values.items():
            monkeypatch.setenv(f"BACKUP_S3_{name}", value)
        get_settings.cache_clear()
        batch, never = order(client, [upload()]), order(client, [upload()])
        run_jobs()
        names = [Path(step_of(read(client, b))["result"]["image_url"]).name for b in (batch, never)]
        assert backup.run()["copied"] >= 2  # not "ok": other tests leave photos without a file
        outputs = Path(environment["DATA_DIR"]) / "outputs"
        for key in [k for k in server.files if names[1] in k]:
            del server.files[key]
        with session_scope() as session:
            session.execute(sa.update(StoredFile).where(StoredFile.name.in_(names)).values(backed_up_at=None))
        for name in names:
            (outputs / name).unlink()
        _count, missing = backup.restore(backup.Store.from_settings())
        assert (outputs / names[0]).is_file()
        assert not set(names) & set(missing)
    monkeypatch.undo()
    get_settings.cache_clear()
