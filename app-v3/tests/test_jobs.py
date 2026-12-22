"""Orders, retries, pausing, and what the pages see meanwhile."""

from __future__ import annotations

from urllib.parse import unquote


def order(client, uploads, *, kind="studio", action="studio.generate", field="base_image", **fields):
    body = {
        "kind": kind,
        "title": "Test",
        "items": [
            {
                "action": action,
                "name": u["name"],
                "upload_id": u["id"],
                "fields": fields,
                "files": [{"field": field, "upload": u["id"]}],
            }
            for u in uploads
        ],
    }
    answer = client.post("/api/jobs", json=body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def step_of(batch, item=0):
    return batch["items"][item]["steps"][-1]


def test_single_render_from_order_to_file(client, upload, run_jobs):
    batch = order(client, [upload()], color="greige", mat="boucle", background="ivory")
    assert step_of(batch)["status"] == "queued"
    assert step_of(batch)["fields"]["model"] == "gemini-nano-banana-2.1"  # the page's default, written down
    unchanged = client.get(f"/api/batches/{batch['id']}", params={"since": batch["version"]}).json()
    assert unchanged == {"unchanged": True, "version": batch["version"]}

    assert run_jobs() == 1
    batch = client.get(f"/api/batches/{batch['id']}", params={"since": batch["version"]}).json()
    step = step_of(batch)
    assert step["status"] == "done" and step["cost"] > 0.03 and batch["cost"] == step["cost"]
    picture = client.get(step["result"]["image_url"])
    assert picture.status_code == 200 and picture.headers["content-type"] == "image/jpeg"
    thumb = client.get(step["result"]["image_url"] + "/thumb", params={"w": 240})
    assert thumb.headers["content-type"] == "image/webp" and len(thumb.content) < len(picture.content)
    named = client.get(step["result"]["image_url"], params={"download": "Sofa żółta.jpg"})
    assert "attachment" in named.headers["content-disposition"]


def test_the_same_click_twice_makes_one_batch(client, upload):
    photo = upload()
    body = {
        "kind": "studio",
        "client_token": "click-1",
        "items": [{"action": "studio.generate", "files": [{"field": "base_image", "upload": photo["id"]}]}],
    }
    first, second = client.post("/api/jobs", json=body).json(), client.post("/api/jobs", json=body).json()
    assert first["id"] == second["id"] and len(second["items"]) == 1
    client.post(f"/api/batches/{first['id']}/cancel")


def test_a_temporary_error_is_tried_again(client, upload, run_jobs):
    batch = order(client, [upload("[[fail-once:MODEL_OVERLOADED]].jpg")])
    assert run_jobs() == 2
    step = step_of(client.get(f"/api/batches/{batch['id']}").json())
    assert (step["status"], step["attempts"], step["error"]) == ("done", 2, "")


def test_it_gives_up_after_three_tries_and_can_be_retried(client, upload, run_jobs):
    batch = order(client, [upload("[[fail:MODEL_OVERLOADED]].jpg"), upload("dobre.jpg")])
    assert run_jobs() == 4
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert step_of(batch)["status"] == "failed" and step_of(batch)["attempts"] == 3
    assert "przeciążony" in step_of(batch)["error"]
    assert step_of(batch, 1)["status"] == "done"  # one bad photo does not hold up the others
    batch = client.post(f"/api/batches/{batch['id']}/retry", json={}).json()
    assert step_of(batch)["status"] == "queued" and step_of(batch)["attempts"] == 0
    client.post(f"/api/batches/{batch['id']}/cancel")


def test_no_credit_pauses_the_whole_batch_until_resumed(client, upload, run_jobs):
    photos = [upload("a [[fail-once:CREDITS_DEPLETED]].jpg"), upload("b.jpg"), upload("c.jpg")]
    batch = order(client, photos, kind="meli-scene", action="scene.mask", field="image")
    assert run_jobs() == 1  # the other two were not sent, so nothing was wasted
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert (
        batch["status"] == "paused" and batch["pause_code"] == "CREDITS_DEPLETED" and "środki" in batch["pause_reason"]
    )
    assert batch["step_counts"] == {"paused": 3}
    batch = client.post(f"/api/batches/{batch['id']}/resume").json()
    assert batch["status"] == "active" and batch["pause_reason"] == ""
    assert run_jobs() == 3
    assert client.get(f"/api/batches/{batch['id']}").json()["step_counts"] == {"done": 3}


def test_pause_cancel_and_redo(client, upload, run_jobs):
    batch = order(client, [upload(), upload()], kind="meli-scene", action="scene.mask", field="image")
    url = f"/api/batches/{batch['id']}"
    client.post(f"{url}/pause")
    assert run_jobs() == 0
    client.post(f"{url}/resume")
    assert run_jobs() == 2
    item = batch["items"][0]
    redo = {"action": "scene.mask", "files": [{"field": "image", "upload": item["upload"]["id"]}]}
    batch = client.post(f"{url}/items/{item['id']}/steps", json=redo).json()
    assert [s["superseded"] for s in batch["items"][0]["steps"]] == [True, False]
    again = client.post(f"{url}/items/{item['id']}/steps", json=redo)
    assert again.status_code == 409 and "w kolejce" in again.json()["error"]
    batch = client.post(f"{url}/cancel").json()
    assert run_jobs() == 0 and batch["step_counts"] == {"cancelled": 1, "done": 1}
    assert round(batch["cost"], 4) == round(2 * 0.0336, 4)  # money spent stays visible


def test_verdict_zip_and_delete(client, upload, run_jobs, environment):
    from pathlib import Path

    batch = order(client, [upload("Łóżko 1.jpg"), upload("Łóżko 1.jpg")])
    run_jobs()
    url = f"/api/batches/{batch['id']}"
    batch = client.patch(
        f"{url}/items/{batch['items'][0]['id']}", json={"verdict": "accepted", "params": {"a": 1}}
    ).json()
    assert batch["accepted_count"] == 1 and batch["items"][0]["params"] == {"a": 1}
    names = [step_of(batch, i)["result"]["image_url"].rsplit("/", 1)[1] for i in (0, 1)]
    files = [{"output": n, "name": "Łóżko 1.jpg"} for n in names]
    answer = client.post("/api/outputs-zip", json={"files": files, "name": "Łóżka dębowe"})
    assert unquote(answer.headers["content-disposition"]).endswith("filename*=UTF-8''Łóżka dębowe.zip")
    import io
    import zipfile

    assert zipfile.ZipFile(io.BytesIO(answer.content)).namelist() == ["Łóżko 1.jpg", "Łóżko 1-2.jpg"]
    outputs = Path(environment["DATA_DIR"]) / "outputs"
    assert (outputs / names[0]).is_file()
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
    assert not (outputs / names[0]).exists() and not (outputs / names[0]).with_suffix(".png").exists()


def test_bad_orders_are_refused(client, upload):
    photo = upload()

    def send(**item):
        return client.post("/api/jobs", json={"kind": "studio", "items": [{"action": "studio.generate", **item}]})

    assert send(action="rm -rf").status_code == 409
    assert send(fields={"api_key": "x"}).status_code == 409
    assert send(files=[{"field": "base_image", "upload": "nope"}]).status_code == 409
    assert send(files=[{"field": "base_image", "upload": photo["id"], "output": "x.png"}]).status_code == 400
    assert client.get("/api/outputs/..%2f..%2fengine%2fcosts.db").status_code == 404
    assert client.post("/api/uploads", files={"file": ("x.jpg", b"not a picture", "image/jpeg")}).status_code == 400


def test_config_answers_come_from_the_engine(client):
    config = client.get("/api/app-config").json()
    assert len(config["catalog"]["color_index"]) > 20 and config["default_models"]["studio"]
    swatch = client.get(config["files"]["material-references/boucle.jpg"])
    assert swatch.status_code == 200 and swatch.headers["content-type"] == "image/jpeg"
    for path in ("config", "param-docs", "retusz/config", "meli/config", "video-models"):
        assert client.get(f"/api/engine/{path}").status_code == 200, path
    docs = client.get("/api/engine/param-docs").text
    assert "boucl" in docs
    assert client.get("/api/engine/history").status_code == 404


def test_the_status_line_counts_waiting_work(client, upload):
    before = client.get("/api/system").json()
    assert before["fake_ai"] is True
    order = {"action": "studio.generate", "files": [{"field": "base_image", "upload": upload()["id"]}]}
    batch = client.post("/api/jobs", json={"kind": "studio", "items": [order]}).json()
    assert client.get("/api/system").json()["jobs_waiting"] == before["jobs_waiting"] + 1
    client.post(f"/api/batches/{batch['id']}/cancel")
    assert client.get("/api/system").json()["jobs_waiting"] == before["jobs_waiting"]


def test_every_video_model_makes_a_film(client, run_jobs):
    models = [m["id"] for m in client.get("/api/engine/video-models").json()["models"]]
    assert len(models) > 1
    items = [
        {"action": "video.generate", "name": m, "fields": {"model": m, "prompt": "powolny najazd"}} for m in models
    ]
    batch = client.post("/api/jobs", json={"kind": "video", "title": "Filmy", "items": items}).json()
    run_jobs()
    for item in client.get(f"/api/batches/{batch['id']}").json()["items"]:
        step = item["steps"][0]
        assert step["status"] == "done", (item["name"], step["error"])
        film = client.get(step["result"]["video_url"])
        assert film.headers["content-type"] == "video/mp4" and film.content
