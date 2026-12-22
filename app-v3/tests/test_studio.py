"""Warianty: the first colour is a photo, the others are made from it by the server alone."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1] / "backend"

LATER = {"action": "studio.variant", "from_first": "source_image"}


def colour_set(client, photo, *, later=("cream", "graphite"), first_name="greige", **changes):
    body = {
        "kind": "studio-colours",
        "title": "Test",
        "first": {
            "action": "studio.generate",
            "name": first_name,
            "fields": {"color": "greige", "mat": "boucle", "background": "ivory", "product_name": first_name},
            "files": [{"field": "base_image", "upload": photo["id"]}],
            "params": {"color": "greige"},
        },
        "others": [
            {**LATER, "name": c, "params": {"color": c}, "fields": {"color": c, "mat": "boucle", "mat_notes": c}}
            for c in later
        ],
        **changes,
    }
    return client.post("/api/colour-sets", json=body)


def current(batch):
    return [next((s for s in i["steps"] if not s["superseded"]), None) for i in batch["items"]]


def test_the_other_colours_are_made_from_the_finished_first_one(client, upload, run_jobs):
    batch = colour_set(client, upload()).json()
    assert [len(i["steps"]) for i in batch["items"]] == [1, 0, 0]  # nothing to recolour yet
    assert run_jobs() == 3
    batch = client.get(f"/api/batches/{batch['id']}").json()
    first, *others = current(batch)
    assert [s["status"] for s in (first, *others)] == ["done"] * 3
    master = first["result"]["image_url"].rsplit("/", 1)[1].rsplit(".", 1)[0] + ".png"
    for step in others:
        assert step["action"] == "studio.variant" and step["fields"]["model"]
        assert step["files"] == [{"field": "source_image", "output": master}]
    # Doing the first colour again leaves the finished ones alone.
    item = batch["items"][0]
    again = {"action": first["action"], "fields": first["fields"], "files": first["files"]}
    assert client.post(f"/api/batches/{batch['id']}/items/{item['id']}/steps", json=again).status_code == 201
    assert run_jobs() == 1


def test_one_failed_colour_is_repeated_alone(client, upload, run_jobs):
    batch = colour_set(client, upload(), later=("cream", "[[fail-once:SAFETY_NO_IMAGE]] a")).json()
    run_jobs()
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert [s["status"] for s in current(batch)] == ["done", "done", "failed"]
    client.post(f"/api/batches/{batch['id']}/retry", json={"item_ids": [batch["items"][2]["id"]]})
    assert run_jobs() == 1
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert [s["status"] for s in current(batch)] == ["done"] * 3


def test_when_the_first_colour_fails_the_others_wait_for_its_retry(client, upload, run_jobs):
    batch = colour_set(client, upload(), first_name="[[fail-once:SAFETY_NO_IMAGE]] b").json()
    assert run_jobs() == 1
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert [s and s["status"] for s in current(batch)] == ["failed", None, None]
    client.post(f"/api/batches/{batch['id']}/retry", json={})
    assert run_jobs() == 3


def test_a_cancelled_set_orders_nothing_more(client, upload, run_jobs):
    batch = colour_set(client, upload()).json()
    client.post(f"/api/batches/{batch['id']}/cancel")
    assert run_jobs() == 0


@pytest.mark.parametrize(
    ("changes", "status"),
    [
        ({"kind": "studio"}, 400),
        ({"others": []}, 422),
        ({"others": [{**LATER, "action": "nothing"}]}, 409),
        ({"others": [{**LATER, "fields": {"api_key": "x"}}]}, 409),
    ],
)
def test_a_wrong_order_is_refused_at_once(client, upload, changes, status):
    assert colour_set(client, upload(), **changes).status_code == status


def test_the_same_click_twice_makes_one_set(client, upload):
    photo = upload()
    first = colour_set(client, photo, client_token="set-1").json()
    assert colour_set(client, photo, client_token="set-1").json()["id"] == first["id"]
    client.post(f"/api/batches/{first['id']}/cancel")


def test_finished_pictures_are_listed_one_by_one(client, upload, run_jobs):
    batch = colour_set(client, upload()).json()
    run_jobs()
    mine = client.get("/api/pictures", params={"kind": "studio-colours", "mine": True, "limit": 3}).json()
    assert {p["batch_id"] for p in mine} == {batch["id"]}
    assert sorted(p["params"]["color"] for p in mine) == ["cream", "graphite", "greige"]
    assert all("order" not in p["params"] and p["source"].endswith(".png") for p in mine)
    assert client.get("/api/pictures", params={"kind": "nothing"}).json() == []


def test_a_real_worker_orders_the_next_colours_and_repeats_a_busy_model(client, upload, environment, tmp_path):
    """`run_jobs` has no queue library around it; this one has: orders from inside a job must work there too."""
    batch = colour_set(client, upload(), later=("cream", "[[fail-once:RATE_LIMITED]]")).json()
    env = {**os.environ, **environment, "RETRY_WAIT_S": "1"}
    with (tmp_path / "worker.log").open("w") as log:
        worker = subprocess.Popen([sys.executable, "-m", "nano.worker"], cwd=BACKEND, env=env, stdout=log, stderr=log)
        try:
            end = time.monotonic() + 40
            while batch["step_counts"] != {"done": 3} and time.monotonic() < end:
                time.sleep(0.2)
                batch = client.get(f"/api/batches/{batch['id']}").json()
        finally:
            worker.terminate()
            worker.wait(20)
    assert batch["step_counts"] == {"done": 3}, (tmp_path / "worker.log").read_text()[-2000:]
    assert [s["attempts"] for s in current(batch)] == [1, 1, 2]
