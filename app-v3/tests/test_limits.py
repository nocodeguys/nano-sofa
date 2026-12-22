"""One visitor, with or without a login, must not be able to stop the server."""

from __future__ import annotations

import asyncio
import json

import httpx

from conftest import ADMIN, bed_photo

MB = 1024 * 1024


def send(app, path, *, body=b"", chunks=None, headers=None, method="POST"):
    """One request straight to the app; ``chunks``: a body that does not tell its length."""
    taken = []

    async def stream():
        for chunk in chunks:
            taken.append(len(chunk))
            yield chunk

    async def run():
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, content=stream() if chunks else body, headers=headers)

    return asyncio.run(run()), sum(taken)


def test_a_stranger_cannot_fill_the_memory(app):
    for path in ("/api/auth/login", "/api/jobs", "/api/uploads", "/nothing"):
        answer, _ = send(app, path, body=b"x" * 100_000)
        assert answer.status_code == 413, path
    as_json = {"content-type": "application/json"}
    answer, taken = send(app, "/api/auth/login", chunks=[b"x" * 32_768] * 1000, headers=as_json)
    assert answer.status_code == 413 and answer.json()["error"] and taken < MB


def test_a_wrong_length_is_refused(app):
    for length in ("-5", "abc", "9" * 40):
        answer, _ = send(app, "/api/auth/login", body=b"{}", headers={"content-length": length})
        assert answer.status_code == 413


def test_people_with_a_login_have_wider_limits(app, client, environment):
    cookie = {"cookie": f"nano_session={client.cookies['nano_session']}"}
    order = json.dumps({"kind": "studio", "title": "x" * 9 * MB}).encode()
    answer, _ = send(app, "/api/jobs", body=order, headers={**cookie, "content-type": "application/json"})
    assert answer.status_code == 413
    padded = bed_photo() + b"\0" * 20 * MB  # a big photo still passes
    assert client.post("/api/uploads", files={"file": ("duze.jpg", padded, "image/jpeg")}).status_code == 201
    too_big = client.post("/api/uploads", files={"file": ("za-duze.jpg", padded + b"\0" * 25 * MB, "image/jpeg")})
    assert too_big.status_code == 413 and "40 MB" in too_big.json()["error"]


def test_a_strange_address_is_only_not_found(app, client):
    for path in ("/%00", "/api/outputs/%00.png", "/assets/%00"):
        assert client.get(path).status_code == 404, path


def test_two_hundred_requests_at_once_do_not_freeze_the_server(app, client):
    """There are 40 threads and 20 connections; each request needs a thread twice."""

    async def run():
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        options = {"transport": transport, "base_url": "http://test", "cookies": dict(client.cookies)}
        async with httpx.AsyncClient(**options) as many:
            pages = [many.get("/api/auth/me") for _ in range(200)]
            wrong = {"json": {**ADMIN, "password": "wrong"}, "headers": {"x-forwarded-for": "10.9.9.9"}}
            logins = [many.post("/api/auth/login", **wrong) for _ in range(5)]
            health = [many.get("/healthz") for _ in range(5)]
            return await asyncio.wait_for(asyncio.gather(*pages, *logins, *health), 25)

    answers = [a.status_code for a in asyncio.run(run())]
    assert answers == [200] * 200 + [401] * 5 + [200] * 5
