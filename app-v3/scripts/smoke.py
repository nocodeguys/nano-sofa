"""Makes one pretend photo in a running app: login → upload → order → picture.

    python scripts/smoke.py http://127.0.0.1:8000        (ADMIN_EMAIL, ADMIN_PASSWORD from the environment)

Works only with FAKE_AI=1, so it can never cost money. Needs nothing but Python.
"""

from __future__ import annotations

import json
import os
import struct
import sys
import time
import urllib.request
import zlib
from http.cookiejar import CookieJar
from typing import Any


def drawn_photo(width: int = 640, height: int = 480) -> bytes:
    """A brown block on a pale wall, as a PNG."""
    rows = b""
    for y in range(height):
        inside = height // 3 < y < height * 3 // 4
        side, middle = bytes((238, 234, 226)) * (width // 4), bytes((150, 110, 70) if inside else (238, 234, 226))
        rows += b"\0" + side + middle * (width - 2 * (width // 4)) + side

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


class App:
    def __init__(self, address: str) -> None:
        self.address = address.rstrip("/")
        self._web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))

    def raw(self, path: str, data: bytes | None = None, kind: str = "application/json") -> bytes:
        request = urllib.request.Request(self.address + path, data=data, headers={"Content-Type": kind})
        with self._web.open(request, timeout=60) as answer:
            return bytes(answer.read())

    def json(self, path: str, body: Any = None) -> Any:
        return json.loads(self.raw(path, None if body is None else json.dumps(body).encode()))

    def upload(self, photo: bytes) -> Any:
        head = b'--x\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n'
        return json.loads(self.raw("/api/uploads", head + photo + b"\r\n--x--\r\n", "multipart/form-data; boundary=x"))


def main() -> None:
    app = App(sys.argv[1])
    print("health:", app.json("/healthz"))
    app.json("/api/auth/login", {"email": os.environ["ADMIN_EMAIL"], "password": os.environ["ADMIN_PASSWORD"]})
    system = app.json("/api/system")
    if not system["fake_ai"]:
        sys.exit("FAKE_AI is not set: this test would order a real photo. Stopped.")
    if not system["worker_alive"] or not system["folder_shared"]:
        sys.exit(f"the worker is not ready: {system}")
    photo = app.upload(drawn_photo())
    files = [{"field": "base_image", "upload": photo["id"]}]
    order = {"kind": "studio", "items": [{"action": "studio.generate", "upload_id": photo["id"], "files": files}]}
    batch = app.json("/api/jobs", order)
    for _ in range(120):
        step = app.json(f"/api/batches/{batch['id']}")["items"][0]["steps"][0]
        if step["status"] in ("done", "failed", "cancelled"):
            break
        time.sleep(1)
    if step["status"] != "done":
        sys.exit(f"the photo was not made: {step['status']} {step['error']}")
    picture = app.raw(step["result"]["image_url"])
    if picture[:2] != b"\xff\xd8":
        sys.exit("the answer is not a JPG")
    if b'id="root"' not in app.raw("/"):
        sys.exit("the pages are missing")
    print(f"photo: {len(picture) // 1024} KB, {step['model']}. All good.")


if __name__ == "__main__":
    main()
