"""A Meli Tła batch for the tests, and what a person does with it."""

from __future__ import annotations

import io
from uuid import uuid4

from PIL import Image, ImageDraw

URL = "/api/meli-scene"


def room_photo() -> bytes:
    image = Image.new("RGB", (900, 600), (214, 220, 212))
    ImageDraw.Draw(image).rectangle((0, 430, 900, 600), fill=(176, 142, 104))
    return jpg(image)


def jpg(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=92)
    return buffer.getvalue()


class Scene:
    """One batch; the methods are what the page can do."""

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
