"""The nightly clean-up, the copy to a storage, the start of the image, the system page."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

import pytest
import sqlalchemy as sa

import fake_s3
from conftest import ROOT, bed_photo
from test_jobs import order, step_of

DAY = 86400


@pytest.fixture
def data(environment) -> Path:
    return Path(environment["DATA_DIR"])


def make_old(batch_id: str, days: int) -> None:
    """Pretend that nobody touched the batch for so long."""
    from nano.db import session_scope
    from nano.models import Batch, now

    then = now() - timedelta(days=days)
    with session_scope() as session:
        session.execute(sa.update(Batch).where(Batch.id == batch_id).values(updated_at=then, created_at=then))


def age_file(path: Path, days: int) -> None:
    os.utime(path, (time.time() - days * DAY,) * 2)


def names_of(data: Path, batch) -> set[str]:
    """The files of the photos of a batch: what people see and the PNG beside it."""
    urls = [s["result"]["image_url"] for i in batch["items"] for s in i["steps"] if s["result"]]
    stems = {Path(url).stem for url in urls}
    return {p.name for p in (data / "outputs").iterdir() if p.is_file() and p.name.split(".")[0] in stems}


def read(client, batch):
    return client.get(f"/api/batches/{batch['id']}").json()


def judge(client, batch, item, verdict: str) -> None:
    url = f"/api/batches/{batch['id']}/items/{item['id']}"
    client.patch(url, json={"verdict": verdict}).raise_for_status()


# -- clean-up -------------------------------------------------------------------------
def test_old_rejected_photos_go_and_all_others_stay(client, upload, run_jobs, data):
    from nano import cleanup

    batch = order(client, [upload("a.jpg"), upload("b.jpg"), upload("c.jpg")])
    run_jobs()
    batch = read(client, batch)
    accepted, rejected, _unjudged = batch["items"]
    judge(client, batch, accepted, "accepted")
    judge(client, batch, rejected, "rejected")
    before = names_of(data, batch)

    assert not cleanup.run().files["rejected photos"]  # still new
    make_old(batch["id"], 31)
    plan = cleanup.run(dry_run=True)
    assert plan.files["rejected photos"] >= 1 and names_of(data, batch) == before

    cleanup.run()
    url = rejected["steps"][-1]["result"]["image_url"]
    # All files of the rejected photo, and of the others only the working copy.
    expected = {n for n in before if n.endswith(".raw.png") or n.startswith(Path(url).stem)}
    assert before - names_of(data, batch) == expected
    assert len(before) == 9 and len(expected) == 5
    assert client.get(url).status_code == 404
    after = read(client, batch)  # the history and the money stay
    assert len(after["items"]) == 3 and after["cost"] == batch["cost"]


def test_a_photo_made_again_replaces_the_old_file(client, upload, run_jobs):
    from nano import cleanup

    photo = upload()
    batch = order(client, [photo])
    run_jobs()
    first = step_of(read(client, batch))["result"]["image_url"]
    again = {"action": "studio.generate", "files": [{"field": "base_image", "upload": photo["id"]}]}
    client.post(f"/api/batches/{batch['id']}/items/{batch['items'][0]['id']}/steps", json=again).raise_for_status()
    make_old(batch["id"], 31)
    cleanup.run()
    assert client.get(first).status_code == 200  # the new one is not made yet: nothing is touched

    run_jobs()
    second = step_of(read(client, batch))["result"]["image_url"]
    make_old(batch["id"], 31)
    cleanup.run()
    assert client.get(first).status_code == 404 and client.get(second).status_code == 200


def test_masks_and_middle_steps_go_but_not_the_finished_photo(data):
    """mask → background → filling, as the page Meli Tła makes them."""
    from nano import cleanup
    from nano.db import session_scope
    from nano.models import DONE, Batch, Item, Step, StoredFile

    folder = data / "outputs"
    folder.mkdir(exist_ok=True)
    names = ["1_aa_mask.png", "2_bb.jpg", "2_bb.png", "3_cc.jpg", "3_cc.png"]
    with session_scope() as session:
        batch = Batch(kind="meli-scene")
        session.add(batch)
        session.flush()
        item = Item(batch_id=batch.id)
        session.add(item)
        session.flush()
        steps = [
            ("mask", [], {"mask_url": "/api/outputs/1_aa_mask.png", "mask_ref": "1_aa_mask.png"}, names[:1]),
            ("background", [names[0]], {"image_url": "/api/outputs/2_bb.jpg", "image_ref": "2_bb.png"}, names[1:3]),
            ("fill", [names[2]], {"image_url": "/api/outputs/3_cc.jpg", "image_ref": "3_cc.png"}, names[3:]),
        ]
        for key, inputs, result, files in steps:
            step = Step(batch_id=batch.id, item_id=item.id, key=key, action=f"scene.{key}", status=DONE)
            step.files, step.result = [{"field": "image", "output": n} for n in inputs], result
            session.add(step)
            session.flush()
            for name in files:
                (folder / name).write_bytes(b"x")
                session.add(StoredFile(name=name, step_id=step.id, role="mask" if key == "mask" else "result", bytes=1))
        batch_id = batch.id
    make_old(batch_id, 31)
    cleanup.run()
    assert [n for n in names if (folder / n).exists()] == ["3_cc.jpg", "3_cc.png"]


def test_catalogue_tests_go_after_a_week(client, upload, run_jobs):
    from nano import cleanup

    batch = order(client, [upload()], kind="catalogue-test")
    run_jobs()
    url = step_of(read(client, batch))["result"]["image_url"]
    make_old(batch["id"], 6)
    cleanup.run()
    assert client.get(url).status_code == 200
    make_old(batch["id"], 8)
    cleanup.run()
    assert client.get(url).status_code == 404


def test_a_file_a_paused_photo_still_needs_is_kept(client, upload, run_jobs):
    from nano import cleanup

    source = order(client, [upload()])
    run_jobs()
    item = read(client, source)["items"][0]
    url = item["steps"][-1]["result"]["image_url"]
    judge(client, source, item, "rejected")
    files = [{"field": "base_image", "output": Path(url).name}]
    body = {"kind": "meli-batch", "items": [{"action": "studio.generate", "files": files}]}
    waiting = client.post("/api/jobs", json=body).json()
    client.post(f"/api/batches/{waiting['id']}/pause").raise_for_status()
    make_old(source["id"], 40)
    cleanup.run()
    assert client.get(url).status_code == 200
    client.post(f"/api/batches/{waiting['id']}/cancel").raise_for_status()
    make_old(source["id"], 40)
    cleanup.run()
    assert client.get(url).status_code == 404


def test_lost_files_go_only_when_old(client, data):
    from nano import cleanup

    folder = data / "outputs"
    old, new = folder / "1700000000_x_aaaaaaaa.png", folder / "1700000001_x_bbbbbbbb.png"
    temp, copy = folder / ".x.tmp", folder / "v2-uploads" / "copy.png"
    copy.parent.mkdir(parents=True, exist_ok=True)
    for path in (old, new, temp, copy):
        path.write_bytes(b"x")
    age_file(old, 31)
    age_file(temp, 2)
    age_file(copy, 1)
    cleanup.run()
    assert [p.exists() for p in (old, new, temp, copy)] == [False, True, False, False]
    new.unlink()


def test_uploads_nobody_uses_go(client, upload):
    from nano import cleanup
    from nano.db import session_scope
    from nano.models import AppState, Upload, now
    from nano.storage import upload_path

    lonely = upload("lonely.jpg", bed_photo(wood=(10, 20, 30)))
    preset = upload("preset.jpg", bed_photo(wood=(30, 20, 10)))
    used = upload("used.jpg", bed_photo(wood=(90, 20, 10)))
    batch = order(client, [used])
    client.post(f"/api/batches/{batch['id']}/cancel")
    ids = [u["id"] for u in (lonely, preset, used)]
    with session_scope() as session:
        session.merge(AppState(key="preset-test", value={"scene": {"image": preset["id"]}}))
        session.execute(sa.update(Upload).where(Upload.id.in_(ids)).values(created_at=now() - timedelta(days=40)))
        paths = {u.id: upload_path(u.path) for u in session.scalars(sa.select(Upload).where(Upload.id.in_(ids)))}
    cleanup.run()
    with session_scope() as session:
        left = set(session.scalars(sa.select(Upload.id).where(Upload.id.in_(ids))))
    assert left == {preset["id"], used["id"]}
    assert not paths[lonely["id"]].exists() and paths[preset["id"]].is_file()


def test_the_night_leaves_a_note_for_the_page(client, monkeypatch):
    from nano import cleanup

    cleanup.nightly()
    note = client.get("/api/system").json()["nightly"]
    assert note["ok"] and note["at"]

    def broken(dry_run: bool = False) -> None:
        raise OSError("disk is gone")

    monkeypatch.setattr(cleanup, "run", broken)
    cleanup.nightly()
    note = client.get("/api/system").json()["nightly"]
    assert not note["ok"] and "disk is gone" in note["error"]


# -- copy to a storage ------------------------------------------------------------------
@pytest.fixture
def bucket(monkeypatch):
    from nano.settings import get_settings

    with fake_s3.running() as server:
        monkeypatch.setenv("BACKUP_S3_ENDPOINT", f"{server.address}/{fake_s3.BUCKET}/")
        monkeypatch.setenv("BACKUP_S3_BUCKET", fake_s3.BUCKET)
        monkeypatch.setenv("BACKUP_S3_ACCESS_KEY", fake_s3.KEY)
        monkeypatch.setenv("BACKUP_S3_SECRET_KEY", "secret")
        get_settings.cache_clear()
        yield server
        monkeypatch.undo()
        get_settings.cache_clear()


def test_copy_and_bring_back(client, upload, run_jobs, data, bucket):
    from nano import backup

    batch = order(client, [upload("Łóżko Aria.jpg"), upload("Drugie.jpg")])
    run_jobs()
    first, _second = read(client, batch)["items"]
    judge(client, batch, first, "accepted")
    result = Path(first["steps"][-1]["result"]["image_url"]).name

    note = backup.run()
    assert note["ok"] and note["copied"] >= 2, note
    names = [n.removeprefix("nano-sofa/") for n in bucket.files]
    assert any(n.startswith("originals/") for n in names)
    kept = [n for n in names if n.startswith("results/") and batch["id"] in n]
    assert len(kept) == 1 and kept[0].endswith(f"/studio/test--{batch['id']}/lozko-aria--{result}")
    assert any(n.startswith("catalogue/pictures/material-references/boucle--") for n in names)
    assert any(n.startswith("catalogue/versions/") for n in names)

    count = len(bucket.files)
    assert backup.run()["copied"] == 0 and len(bucket.files) == count  # only new files
    status = client.get("/api/system").json()["backup"]
    assert status["enabled"] and status["ok"] and status["last_ok"]

    picture = data / "outputs" / result
    original = next(p for p in (data / "uploads").rglob("*") if p.is_file())
    content = picture.read_bytes(), original.read_bytes()
    picture.unlink()
    original.unlink()
    restored, _missing = backup.restore(backup.Store.from_settings())
    assert restored == 2 and (picture.read_bytes(), original.read_bytes()) == content


def test_storage_problems_are_told_in_plain_words(client, upload, bucket, monkeypatch):
    from nano import backup
    from nano.settings import get_settings

    upload("nowe.jpg", bed_photo(wood=(1, 2, 3)))
    good = client.get("/api/system").json()["backup"]["last_ok"]
    bucket.refuse_puts = True
    assert not backup.run()["ok"]
    status = client.get("/api/system").json()["backup"]
    assert not status["ok"] and "read and write rights" in status["error"] and status["last_ok"] == good

    def check() -> subprocess.CompletedProcess[str]:
        env = {**os.environ, "PYTHONPATH": str(ROOT / "backend")}
        command = [sys.executable, "-m", "nano.backup", "--check"]
        return subprocess.run(command, env=env, capture_output=True, text=True, timeout=60, check=False)

    bad = check()
    assert bad.returncode == 1 and "PROBLEM" in bad.stdout
    bucket.refuse_puts = False
    fine = check()
    assert fine.returncode == 0 and "OK" in fine.stdout, fine.stdout + fine.stderr
    assert not [n for n in bucket.files if "check-" in n]

    monkeypatch.setenv("BACKUP_S3_ACCESS_KEY", "typo")
    get_settings.cache_clear()
    assert "BACKUP_S3_ACCESS_KEY" in backup.run()["error"]


# -- start of the image --------------------------------------------------------------------
def start(**changes: str) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONPATH": str(ROOT / "backend"), **changes}
    command = [sys.executable, "-m", "nano.start"]
    return subprocess.run(command, env=env, capture_output=True, text=True, timeout=60, check=False)


def test_wrong_settings_stop_the_start_with_a_clear_message(environment):
    assert "Write web or worker" in start(APP_ROLE="wrker").stderr
    assert "DATABASE_URL must start with" in start(DATABASE_URL="mysql://x").stderr
    assert "BATCH_CONCURRENCY" in start(BATCH_CONCURRENCY="many").stderr
    # In the image: a data folder that is not a mounted one would lose all photos.
    answer = start(APP_USER="nobody")
    assert answer.returncode == 1 and "Directory Mount" in answer.stderr


def test_web_and_worker_prepare_an_empty_database_at_the_same_time(environment, tmp_path):
    """The first start in Coolify. Both used to wait for each other for ever."""
    import psycopg

    base, _, name = environment["DATABASE_URL"].rpartition("/")
    fresh = f"{name}_two"
    env = {**os.environ, "PYTHONPATH": str(ROOT / "backend"), "DATA_DIR": str(tmp_path)}
    env["DATABASE_URL"] = f"{base}/{fresh}"
    with psycopg.connect(environment["DATABASE_URL"], autocommit=True) as connection:
        connection.execute(f'create database "{fresh}"')  # type: ignore[arg-type]
        try:
            command = [sys.executable, "-m", "nano.migrate"]
            both = [subprocess.Popen(command, env=env, stderr=subprocess.PIPE, text=True) for _ in range(2)]
            texts = [process.communicate(timeout=60)[1] for process in both]
            assert [process.returncode for process in both] == [0, 0], texts
            assert sum("first administrator created" in text for text in texts) == 1
        finally:
            for process in both:
                process.kill()
            connection.execute(f'drop database "{fresh}" with (force)')  # type: ignore[arg-type]


def test_health_of_the_worker_follows_its_heartbeat(client):
    from nano import health, storage, worker
    from nano.db import session_scope
    from nano.models import AppState, now

    worker.heartbeat()
    assert health.worker_alive()
    status = client.get("/api/system").json()
    assert status["worker_alive"] and status["folder_shared"] and status["worker_seen_at"]
    with session_scope() as session:
        value = {"build": "x", "folder": "another"}
        session.merge(AppState(key="worker", value=value, updated_at=now() - timedelta(minutes=3)))
    assert not health.worker_alive()
    status = client.get("/api/system").json()
    assert not status["worker_alive"] and not status["folder_shared"]
    assert storage.folder_id() == storage.folder_id() != ""


def test_an_empty_variable_counts_as_not_set(monkeypatch):
    from nano.settings import Settings

    for name in ("FAKE_AI", "KEEP_TEST_DAYS", "BUILD_SHA"):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("SOURCE_COMMIT", "abc123")
    settings = Settings()
    assert settings.fake_ai is False and settings.keep_test_days == 7 and settings.build_sha == "abc123"
