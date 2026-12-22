"""Runs every kind of paid call with FAKE_AI=0, against stand-ins for Google,
OpenRouter and OpenAI on this computer. Nothing is replaced inside the app: keys,
addresses, the Google SDK and the reading of answers are the real code.
Used by ``test_real_mode.py`` in its own process; prints JSON.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import sys
import threading
from collections import Counter
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from PIL import Image

from conftest import bed_photo

GOOGLE, ROUTER, OPENAI = "test-google-key", "test-openrouter-key", "test-openai-key"
FILM = b"\x00\x00\x00\x18ftypmp42 a film"
seen: Counter[str] = Counter()
wrong_keys: list[str] = []


def png(size: tuple[int, int] = (1024, 1024)) -> str:
    buffer = io.BytesIO()
    Image.open(io.BytesIO(bed_photo(size))).save(buffer, "PNG")
    return base64.b64encode(buffer.getvalue()).decode()


class Service(BaseHTTPRequestHandler):
    def log_message(self, *_args: Any) -> None: ...

    def answer(self, data: Any, status: int = 200) -> None:
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "video/mp4" if isinstance(data, bytes) else "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def check_key(self, name: str, value: str) -> None:
        if self.headers.get(name) != value:
            wrong_keys.append(f"{self.path} {self.headers.get(name)}")

    def do_GET(self) -> None:
        self.check_key("x-goog-api-key", GOOGLE)
        if ":download" in self.path:
            seen["film download"] += 1
            return self.answer(FILM)
        if "/operations/" in self.path:
            sample = {"video": {"uri": f"http://{self.headers['Host']}/v1beta/files/film:download?alt=media"}}
            done = {"generateVideoResponse": {"generatedSamples": [sample]}}
            return self.answer({"name": self.path.split("/v1beta/")[1], "done": True, "response": done})
        seen["model list"] += 1
        return self.answer({"models": [{"name": "models/veo-3.1-fast-generate-preview"}]})

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path.startswith("/openrouter"):
            seen["openrouter"] += 1
            self.check_key("Authorization", f"Bearer {ROUTER}")
            return self.answer({"data": [{"b64_json": png()}], "usage": {"cost": 0.05}})
        if self.path.startswith("/openai"):
            seen["openai"] += 1
            self.check_key("Authorization", f"Bearer {OPENAI}")
            head = f"Content-Type: {self.headers['Content-Type']}\r\n\r\n".encode()
            assert BytesParser().parsebytes(head + body).is_multipart()
            return self.answer({"data": [{"b64_json": png()}], "usage": {"input_tokens": 1000, "output_tokens": 1000}})
        self.check_key("x-goog-api-key", GOOGLE)
        order = json.loads(body)
        if "[[bad key]]" in body.decode():
            wrong = {"code": 400, "message": "API key not valid.", "status": "INVALID_ARGUMENT"}
            return self.answer({"error": {**wrong, "details": [{"reason": "API_KEY_INVALID"}]}}, 400)
        if self.path.endswith(":generateContent"):
            seen["generateContent"] += 1
            part = {"inlineData": {"mimeType": "image/png", "data": png()}}
            return self.answer(
                {"candidates": [{"content": {"role": "model", "parts": [part]}, "finishReason": "STOP"}]}
            )
        if self.path.endswith(":predictLongRunning"):
            seen["veo"] += 1
            model = re.findall(r"models/([^:]+):", self.path)[0]
            return self.answer({"name": f"models/{model}/operations/1"})
        assert self.path.endswith("/interactions"), self.path
        if "omni" in order["model"]:
            seen["omni"] += 1
            content = [{"type": "video", "mime_type": "video/mp4", "data": base64.b64encode(FILM).decode()}]
        else:
            from nano.engine.fake import _fake_interaction

            seen["interactions"] += 1
            content = []
            for image in _fake_interaction("", order).images:
                buffer = io.BytesIO()
                image.save(buffer, "PNG")
                data = base64.b64encode(buffer.getvalue()).decode()
                content.append({"type": "image", "mime_type": "image/png", "data": data})
        steps = [{"type": "model_output", "content": content}]
        return self.answer({"id": "i1", "status": "completed", "model": order["model"], "steps": steps})


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Service)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_address[1]}"
    os.environ.update(
        GOOGLE_GEMINI_BASE_URL=address, GEMINI_API_KEY=GOOGLE, OPENROUTER_API_KEY=ROUTER, OPENAI_API_KEY=OPENAI
    )
    from nano.engine import snapshot
    from nano.engine.adapter import SendFile, get_engine
    from nano.settings import get_settings

    assert not get_settings().fake_ai
    engine = get_engine()
    from app.core import video_generator
    from studio import nb3_client, openai_images, openrouter

    nb3_client.API_URL = f"{address}/v1beta/interactions"
    openrouter._API_URL = f"{address}/openrouter"
    openai_images._API_BASE = f"{address}/openai"
    video_generator._POLL_INTERVAL_S = 0.01

    folder = get_settings().data_dir
    folder.mkdir(parents=True, exist_ok=True)
    photo = folder / "photo.jpg"
    photo.write_bytes(bed_photo())
    snap = snapshot.load(*snapshot.bundled())
    studio = {"color": "greige", "mat": "boucle", "background": "ivory", "res": "1K"}
    wood = {"custom_name": "Dąb", "custom_hex": "#b08850", "res": "1K"}
    film = {"prompt": "slow push in"}
    out: dict[str, Any] = {}

    def run(name: str, action: str, fields: dict[str, Any], *photos: str) -> dict[str, Any]:
        files = [SendFile(field, photo, "photo.jpg", "image/jpeg") for field in photos]
        out[name] = engine.run(action, fields, files, snap).data
        return out[name]

    run("studio", "studio.generate", studio, "base_image")
    run("studio, OpenRouter", "studio.generate", {**studio, "model": "openai/gpt-image-2.5-flare"}, "base_image")
    run("studio, OpenAI", "studio.generate", {**studio, "model": "gpt-image-2.5-flare"}, "base_image")
    next_colour = {**studio, "color": "graphite", "scene_from_render": "1"}
    run("next colour", "studio.next-colour", next_colour, "base_image", "scene_image")
    run("editorial", "free.generate", {"prompt": "A calm room", "model": "gemini-nano-banana-2.1"})
    run("film", "video.generate", {**film, "model": "veo-3.1-fast-generate-preview"}, "image")
    run("film, Omni", "video.generate", {**film, "model": "gemini-omni-flash-preview"}, "image")
    run("meli", "meli.recolor", wood, "base")
    run("meli, Google", "meli.recolor", {**wood, "model": "gemini-nano-banana-2.1"}, "base")
    mask = run("retusz mask", "retusz.mask", {}, "image")
    recolour = {"color_id": "greige", "material_id": "boucle", "mask_ref": mask.get("mask_ref", "")}
    run("retusz colour", "retusz.recolor", recolour, "image")
    run("retusz cutout", "retusz.cutout", {}, "image")
    run("retusz upscale", "retusz.upscale", {"size": "2K"}, "image")
    mask = run("scene mask", "scene.mask", {}, "image")
    run("scene background", "scene.background", {"mask_ref": mask.get("mask_ref", "")}, "image", "background")
    run("scene fill", "scene.fill", {"items": "mattress,bedding", "mask_ref": mask.get("mask_ref", "")}, "image")
    run("bad key", "free.generate", {"prompt": "[[bad key]]", "model": "gemini-nano-banana-2.1"})
    out["models"] = engine.read("video-models", {}, snap).data
    print(json.dumps({"answers": out, "seen": seen, "wrong_keys": wrong_keys}))


if __name__ == "__main__":
    main()
