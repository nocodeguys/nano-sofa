"""Retusz, Meli and Meli Batch: from the order to the file a person downloads."""

from __future__ import annotations

import io

from PIL import Image

from conftest import bed_photo

RETUSZ = {"product": "bed", "model": "gemini-nano-banana-3"}
GOOGLE = {"model": "gemini-nano-banana-2.1", "custom_name": "ciepły orzech"}


def job(action, photo, *, key="render", files=(), **fields):
    field = "base" if action.startswith("meli") else "image"
    return {
        "action": action,
        "key": key,
        "upload_id": photo["id"],
        "fields": fields,
        "files": [{"field": field, "upload": photo["id"]}, *files],
    }


def start_photo(client, kind, first):
    answer = client.post("/api/jobs", json={"kind": kind, "items": [first]})
    assert answer.status_code == 201, answer.text
    return f"/api/batches/{answer.json()['id']}"


def last_step(client, url):
    return client.get(url).json()["items"][-1]["steps"][-1]


def picture(client, url):
    answer = client.get(url)
    assert answer.status_code == 200
    return Image.open(io.BytesIO(answer.content))


# -- Retusz ---------------------------------------------------------------------
def test_one_mask_serves_many_colours(client, upload, run_jobs):
    photo = upload()
    url = start_photo(client, "retusz", job("retusz.mask", photo, key="mask", target="product", **RETUSZ))
    run_jobs()
    mask = last_step(client, url)["result"]
    assert picture(client, mask["mask_url"]).size == (800, 600) and 0.05 < mask["coverage"] < 0.6

    for colour in ("#336699", "#993333"):
        colour_job = job("retusz.recolor", photo, custom_hex=colour, mask_ref=mask["mask_ref"], strict="1", **RETUSZ)
        assert client.post(f"{url}/items", json=colour_job).status_code == 201
    run_jobs()
    batch = client.get(url).json()
    assert batch["step_counts"] == {"done": 3}  # the mask was made once; every result is still there
    results = [i["steps"][-1]["result"] for i in batch["items"][1:]]
    assert [r["hex"] for r in results] == ["#336699", "#993333"]
    before = Image.open(io.BytesIO(bed_photo()))
    after = picture(client, results[0]["image_url"])
    corner, bed = (20, 20), (220, 260)
    assert max(abs(a - b) for a, b in zip(before.getpixel(corner), after.getpixel(corner), strict=True)) < 6
    assert max(abs(a - b) for a, b in zip(before.getpixel(bed), after.getpixel(bed), strict=True)) > 20


def test_own_mask_and_own_fabric_photos(client, upload, run_jobs):
    photo = upload()
    white = io.BytesIO()
    Image.new("L", (800, 600), 255).save(white, "PNG")
    mask, fabric = upload("maska.png", white.getvalue()), upload("tkanina.jpg", bed_photo((300, 300)))
    files = [{"field": "mask", "upload": mask["id"]}, {"field": "fabric_image", "upload": fabric["id"]}]
    url = start_photo(
        client, "retusz", job("retusz.recolor", photo, files=files, keep_color="1", material_id="boucle", **RETUSZ)
    )
    run_jobs()
    result = last_step(client, url)["result"]
    assert result["keep_color"] and result["material"] == "boucle"
    assert (result["fabric_source"], result["fabric_photos"]) == ("upload", 1)


def test_cutout_is_transparent_and_upscale_is_bigger(client, upload, run_jobs):
    photo = upload()
    url = start_photo(client, "retusz", job("retusz.cutout", photo, shadow="1", **RETUSZ))
    client.post(f"{url}/items", json=job("retusz.upscale", photo, size="4K", **RETUSZ))
    client.post(f"{url}/items", json=job("retusz.upscale", photo, size="8K", **RETUSZ))
    run_jobs()
    cut, big, too_big = (i["steps"][-1] for i in client.get(url).json()["items"])
    cut_file = picture(client, cut["result"]["image_url"])
    assert cut_file.format == "PNG" and cut_file.convert("RGBA").getpixel((5, 5))[3] == 0
    assert big["result"]["width"] == 1600 and big["cost"] > cut["cost"]
    assert too_big["status"] == "failed" and "8K" in too_big["error"]


# -- Meli -----------------------------------------------------------------------
def test_own_wood_colour_with_a_sample(client, upload, run_jobs):
    photo, sample = upload(), upload("probka.jpg", bed_photo((200, 200)))
    entry = job(
        "meli.recolor", photo, files=[{"field": "references", "upload": sample["id"]}], custom_hex="#A67B5B", **GOOGLE
    )
    url = start_photo(client, "meli", entry)
    client.post(f"{url}/items", json=job("meli.recolor", photo, opacity="80", **GOOGLE))
    openrouter = {**GOOGLE, "model": "google/gemini-nano-banana-2.1"}
    client.post(f"{url}/items", json=job("meli.recolor", photo, **openrouter))
    run_jobs()
    by_sample, painted, other = (i["steps"][-1]["result"] for i in client.get(url).json()["items"])
    assert by_sample["color"] == "ciepły orzech" and by_sample["opacity"] == 30  # the page says so too
    assert by_sample["references_sent"] == 3  # the bed, the sample, the flat colour
    assert painted["opacity"] == 80 and painted["engine"] == "gemini"
    assert other["engine"] == "openrouter" and other["cost"] == 0.05


# -- Meli Batch -----------------------------------------------------------------
def new_batch(client, *photos):
    batch = client.post("/api/meli-batch", json={"upload_ids": [photos[0]["id"]]}).json()
    url = f"/api/meli-batch/{batch['id']}"
    for photo in photos[1:]:
        batch = client.post(f"{url}/photos", json={"upload_ids": [photo["id"]]}).json()
    return url, batch


def test_photos_wait_until_the_batch_is_started(client, upload, run_jobs):
    sizes = [(640, 480), (500, 700), (900, 600), (800, 600)]
    url, batch = new_batch(client, *(upload(f"{i}.jpg", bed_photo(s)) for i, s in enumerate(sizes)))
    assert [i["name"] for i in batch["items"]] == ["0.jpg", "1.jpg", "2.jpg", "3.jpg"]
    assert batch["step_counts"] == {} and run_jobs() == 0

    ids = [i["id"] for i in batch["items"]]
    order = {"fields": GOOGLE, "title": "Meli 160 · orzech", "settings": {"form": {"name": "orzech"}}}
    batch = client.post(f"{url}/start", json={**order, "item_ids": ids[:3]}).json()
    assert batch["step_counts"] == {"queued": 3} and batch["title"] == "Meli 160 · orzech"
    assert client.get("/api/system").json()["jobs_waiting"] >= 3  # the page needs it to say which keys there are
    assert run_jobs() == 3
    batch = client.post(f"{url}/start", json={**order, "item_ids": ids[3:]}).json()
    assert run_jobs() == 1
    batch = client.get(f"/api/batches/{batch['id']}").json()
    assert batch["step_counts"] == {"done": 4} and batch["settings"]["form"] == {"name": "orzech"}
    # every result has the size of its own photo
    assert [picture(client, i["steps"][-1]["result"]["image_url"]).size for i in batch["items"]] == sizes


def test_doing_a_photo_again_keeps_the_former_result_and_drops_the_verdict(client, upload, run_jobs):
    url, batch = new_batch(client, upload("a.jpg"), upload("b.jpg"))
    client.post(f"{url}/start", json={"fields": GOOGLE})
    again = client.post(f"{url}/start", json={"fields": GOOGLE})
    assert again.status_code == 409 and "w kolejce" in again.json()["error"]
    run_jobs()
    item = batch["items"][0]["id"]
    client.patch(f"/api/batches/{batch['id']}/items/{item}", json={"verdict": "accepted"})
    batch = client.post(f"{url}/start", json={"fields": {**GOOGLE, "opacity": "100"}, "item_ids": [item]}).json()
    first, second = batch["items"]
    assert [s["status"] for s in first["steps"]] == ["done", "queued"] and first["verdict"] == ""
    assert len(second["steps"]) == 1
    client.post(f"/api/batches/{batch['id']}/cancel")
    closed = client.post(f"{url}/start", json={"fields": GOOGLE})
    assert closed.status_code == 409 and "anulowana" in closed.json()["error"]


def test_bad_batches_are_refused(client, upload, monkeypatch):
    from nano.settings import get_settings

    photo = upload()
    assert client.post("/api/meli-batch", json={"upload_ids": ["nope"]}).status_code == 409
    url, batch = new_batch(client, photo)
    assert client.post(f"{url}/start", json={"fields": {**GOOGLE, "api_key": "x"}}).status_code == 409
    monkeypatch.setattr(get_settings(), "max_batch_photos", 2)
    full = client.post(f"{url}/photos", json={"upload_ids": [photo["id"], photo["id"]]})
    assert full.status_code == 400 and "Limit" in full.json()["error"]
    assert len(client.get(f"/api/batches/{batch['id']}").json()["items"]) == 1
    other = client.post("/api/jobs", json={"kind": "meli", "items": [job("meli.recolor", photo, **GOOGLE)]}).json()
    assert client.post(f"/api/meli-batch/{other['id']}/start", json={"fields": GOOGLE}).status_code == 404
    client.post(f"/api/batches/{other['id']}/cancel")
