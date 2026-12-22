"""The copy to a storage, and the whole night as the real worker does it."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
import sqlalchemy as sa

import fake_s3
from conftest import ROOT, bed_photo
from test_jobs import order
from test_ops import age_file, judge, make_old, read


@pytest.fixture
def data(environment) -> Path:
    return Path(environment["DATA_DIR"])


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
    first, second = read(client, batch)["items"]  # the first has no verdict, like every photo of the studio
    judge(client, batch, second, "rejected")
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


# The real worker with its real schedule; only the clock runs faster: every second.
FAST_WORKER = """
from nano.jobs import chores
chores.EVERY[:] = [(name, "* * * * * *", function) for name, _cron, function in chores.EVERY]
from nano import worker
worker.main()
"""


def test_the_night_in_the_real_worker(client, upload, run_jobs, data, bucket):
    """Its library allows less than a direct call does, so the other tests are not enough."""
    from nano import backup
    from nano.db import get_engine, session_scope
    from nano.jobs import queue
    from nano.models import AppState

    batch = order(client, [upload("a.jpg", bed_photo(wood=(5, 6, 7))), upload("b.jpg")])
    run_jobs()
    accepted, rejected = read(client, batch)["items"]
    judge(client, batch, accepted, "accepted")
    judge(client, batch, rejected, "rejected")
    make_old(batch["id"], 40)
    temp = data / "outputs" / "v2-uploads" / "old.png"
    temp.parent.mkdir(exist_ok=True)
    temp.write_bytes(b"x")
    age_file(temp, 1)
    queue.migrate()
    with get_engine().begin() as connection:  # what the library remembers of a job of long ago
        connection.execute(
            sa.text(
                "insert into dbos.workflow_status (workflow_uuid, status, name, created_at, updated_at)"
                " values ('long-ago', 'SUCCESS', 'x', 1, 1) on conflict do nothing"
            )
        )
    with session_scope() as session:
        session.execute(sa.delete(AppState).where(AppState.key.in_(("nightly", "backup"))))

    env = {**os.environ, "PYTHONPATH": str(ROOT / "backend")}
    process = subprocess.Popen(
        [sys.executable, "-c", FAST_WORKER], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    )
    try:
        end = time.monotonic() + 45
        status = {}
        while time.monotonic() < end:
            status = client.get("/api/system").json()
            if status["nightly"]["at"] and status["backup"]["at"] and not temp.exists():
                break
            time.sleep(0.3)
        process.terminate()
        log = process.communicate(timeout=60)[0]
    finally:
        process.kill()
    assert process.returncode == 0, log[-3000:]
    assert status["nightly"]["ok"] and status["backup"]["ok"], (status, log[-3000:])
    assert not temp.exists() and "Traceback" not in log, log[-3000:]
    assert client.get(rejected["steps"][-1]["result"]["image_url"]).status_code == 404
    kept = Path(accepted["steps"][-1]["result"]["image_url"]).name
    assert any(name.endswith(kept) for name in bucket.files)
    with get_engine().connect() as connection:
        query = sa.text("select count(*) from dbos.workflow_status where workflow_uuid = 'long-ago'")
        assert connection.scalar(query) == 0
    assert backup.run()["copied"] == 0
