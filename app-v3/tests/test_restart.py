"""The promise to the user: a killed worker loses nothing and repeats almost nothing."""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

import sqlalchemy as sa

ROOT = Path(__file__).resolve().parents[1]


def _worker(environment, log):
    env = {**os.environ, **environment, "FAKE_AI_DELAY_S": "0.8", "RETRY_WAIT_S": "1"}
    return subprocess.Popen(
        [sys.executable, "-m", "nano.worker"], cwd=ROOT / "backend", env=env, stdout=log, stderr=subprocess.STDOUT
    )


def _wait(client, url, ready, seconds=40):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        batch = client.get(url).json()
        if ready(batch):
            return batch
        time.sleep(0.1)
    raise AssertionError(f"timed out: {batch['step_counts']}")


def test_killed_worker(client, upload, environment, tmp_path):
    photos = [upload(f"{n}.jpg") for n in range(12)]
    items = [
        {
            "action": "scene.mask",
            "name": p["name"],
            "upload_id": p["id"],
            "files": [{"field": "image", "upload": p["id"]}],
        }
        for p in photos
    ]
    batch = client.post("/api/jobs", json={"kind": "meli-scene", "items": items}).json()
    url = f"/api/batches/{batch['id']}"
    with (tmp_path / "worker.log").open("w") as log:
        first = _worker(environment, log)
        try:
            # killed the hard way while three photos are being made
            _wait(
                client, url, lambda b: b["step_counts"].get("done", 0) >= 4 and b["step_counts"].get("running", 0) == 3
            )
            first.send_signal(signal.SIGKILL)
            first.wait()
            before = client.get(url).json()["step_counts"]
            second = _worker(environment, log)
            try:
                batch = _wait(client, url, lambda b: b["step_counts"] == {"done": 12})
                # an ordinary stop (every new release) lets a running photo finish
                extra = client.post(f"{url}/items/{batch['items'][0]['id']}/steps", json=items[0])
                assert extra.status_code == 201
                _wait(client, url, lambda b: b["step_counts"].get("running") == 1)
                second.send_signal(signal.SIGTERM)
                assert second.wait(20) == 0
                assert client.get(url).json()["step_counts"] == {"done": 12}
            finally:
                second.kill()
        finally:
            first.kill()

    from nano.db import session_scope
    from nano.models import Step

    with session_scope() as session:
        starts = [s.starts for s in session.query(Step).filter_by(batch_id=batch["id"], superseded=False)]
    assert before.get("done", 0) >= 4
    assert 12 <= sum(starts) <= 12 + 3, "only the photos that were running may be made twice"


def test_worker_repeats_a_failed_try_and_queues_lost_work_again(client, upload, environment, tmp_path):
    """Both need the real worker: its library lets only some places queue more work."""
    from nano.db import session_scope
    from nano.models import QUEUED, Step, now

    def order(name):
        photo = upload(name)
        files = [{"field": "image", "upload": photo["id"]}]
        item = {"action": "scene.mask", "name": name, "upload_id": photo["id"], "files": files}
        return client.post("/api/jobs", json={"kind": "meli-scene", "items": [item]}).json()

    with (tmp_path / "worker.log").open("w") as log:
        batch = order("[[fail-once:MODEL_OVERLOADED]].jpg")
        lost = order("lost.jpg")
        with session_scope() as session:
            step = session.get(Step, lost["items"][0]["steps"][0]["id"])
            assert step.status == QUEUED
            session.execute(
                sa.text("delete from dbos.workflow_status where workflow_uuid like :id"), {"id": f"{step.id}-%"}
            )
            step.queued_at = now() - timedelta(hours=1)
        worker = _worker(environment, log)
        try:
            done = _wait(client, f"/api/batches/{batch['id']}", lambda b: b["step_counts"] == {"done": 1})
            assert done["items"][0]["steps"][0]["attempts"] == 2
            _wait(client, f"/api/batches/{lost['id']}", lambda b: b["step_counts"] == {"done": 1}, seconds=80)
        finally:
            worker.send_signal(signal.SIGTERM)
            worker.wait()
