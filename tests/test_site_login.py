"""The shared site password (studio/site_login.py)."""
from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from starlette.routing import Mount

PASSWORD = "długie-hasło-do-studia"
BROWSER = {"accept": "text/html,application/xhtml+xml,*/*;q=0.8"}


@pytest.fixture
def login_module(server):
    import studio.site_login as module
    module._failures.clear()
    yield module
    module._failures.clear()


@pytest.fixture
def client(server, login_module, monkeypatch):
    monkeypatch.setenv("SITE_PASSWORD", PASSWORD)
    return TestClient(server.app, follow_redirects=False)


def log_in(client, password=PASSWORD, **data):
    return client.post("/login", data={"password": password, **data})


def cookie_issued(login_module, seconds_ago: float) -> str:
    issued = str(int(time.time() - seconds_ago))
    return f"{issued}.{login_module._sign(issued, PASSWORD)}"


@pytest.mark.parametrize("value", [None, "", "   "])
def test_off_without_a_password(server, login_module, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("SITE_PASSWORD", raising=False)
    else:
        monkeypatch.setenv("SITE_PASSWORD", value)
    client = TestClient(server.app, follow_redirects=False)
    assert client.get("/", headers=BROWSER).status_code == 200
    assert client.get("/api/config").status_code == 200
    assert client.get("/login").headers["location"] == "/"
    assert log_in(client, "").headers["location"] == "/"


def test_every_route_is_closed(server, client):
    """Closed by default: a route added later must not be open by accident."""
    checked = 0
    for route in server.app.routes:
        if isinstance(route, Mount) or route.path in ("/healthz", "/login"):
            continue
        for method in route.methods:
            r = client.request(method, route.path)
            assert r.status_code == 401, f"{method} {route.path} answered {r.status_code}"
            assert method == "HEAD" or r.json()["error_code"] == "LOGIN_REQUIRED"
            checked += 1
    assert checked > 40


@pytest.mark.parametrize("path", [
    "/index.html", "/assets/", "/docs", "/openapi.json", "/catalog.js", "/api/outputs/x.png",
    "//healthz", "/healthz/", "/healthz/../api/history", "/login/../api/history", "/LOGIN", "/nope",
])
def test_files_docs_and_odd_paths_are_closed(client, path):
    assert client.get(path).status_code == 401


def test_health_check_stays_open(client):
    r = client.get("/healthz")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_page_visit_goes_to_the_form_and_back(client):
    r = client.get("/meli-scene?a=1&b=2", headers=BROWSER)
    assert r.status_code == 303
    assert r.headers["location"] == "/login?next=/meli-scene%3Fa%3D1%26b%3D2"
    form = client.get(r.headers["location"])
    assert form.status_code == 200 and form.headers["cache-control"] == "no-store"
    assert 'value="/meli-scene?a=1&amp;b=2"' in form.text
    assert "<svg" in form.text and "{{" not in form.text

    r = log_in(client, next="/meli-scene?a=1&b=2")
    assert (r.status_code, r.headers["location"]) == (303, "/meli-scene?a=1&b=2")
    assert client.get("/meli-scene", headers=BROWSER).status_code == 200
    assert client.get("/api/history").status_code == 200
    assert client.get("/docs").status_code == 200
    assert client.get("/login?next=/video").headers["location"] == "/video"


def test_wrong_password(client):
    r = log_in(client, "nie-to", next="/video")
    assert r.status_code == 401
    assert "Nieprawidłowe hasło." in r.text and 'value="/video"' in r.text
    assert "set-cookie" not in r.headers
    assert log_in(client, "").status_code == 401
    assert client.get("/api/config").status_code == 401


@pytest.mark.parametrize("proto,secure", [("https", True), ("http", False), (None, False)])
def test_cookie_flags(client, proto, secure):
    r = client.post("/login", data={"password": f" {PASSWORD} "},
                    headers={"x-forwarded-proto": proto} if proto else {})
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=Lax" in cookie and "Path=/" in cookie
    assert ("; Secure" in cookie) is secure


def test_forged_and_old_cookies_are_refused(client, login_module):
    good = cookie_issued(login_module, 60)
    issued, signature = good.split(".")
    expired = cookie_issued(login_module, login_module._SESSION_S + 60)
    bad = [f"{int(issued) + 1}.{signature}", f"{issued}.", f"{issued}.{signature[:-1]}", issued, ".", "x.y", expired]
    for value, status in [(good, 200), *[(b, 401) for b in bad]]:
        r = client.get("/api/config", headers={"cookie": f"{login_module._COOKIE}={value}"})
        assert r.status_code == status, value


def test_new_password_logs_everyone_out(client, monkeypatch):
    log_in(client)
    assert client.get("/api/config").status_code == 200
    monkeypatch.setenv("SITE_PASSWORD", "zupełnie-inne-hasło")
    assert client.get("/api/config").status_code == 401


def test_session_is_renewed_while_in_use(client, login_module):
    def visit(seconds_ago):
        cookie = f"{login_module._COOKIE}={cookie_issued(login_module, seconds_ago)}"
        return client.get("/api/config", headers={"cookie": cookie})

    assert "set-cookie" not in visit(60).headers
    renewed = visit(login_module._RENEW_AFTER_S + 60)
    assert renewed.status_code == 200
    value = renewed.headers["set-cookie"].split(";")[0].split("=", 1)[1]
    assert time.time() - int(value.split(".")[0]) < 5


def test_guessing_is_slowed_down(client, login_module):
    guesser = {"x-forwarded-for": "10.0.0.9, 203.0.113.7"}
    for _ in range(login_module._FAIL_MAX_CLIENT):
        assert client.post("/login", data={"password": "zgaduję"}, headers=guesser).status_code == 401
    # Even the right password waits, or the answer would tell a guess is right.
    assert client.post("/login", data={"password": PASSWORD}, headers=guesser).status_code == 429
    # A made-up first address does not help, and other people still get in.
    spoofed = {"x-forwarded-for": "198.51.100.1, 203.0.113.7"}
    assert client.post("/login", data={"password": PASSWORD}, headers=spoofed).status_code == 429
    assert client.post("/login", data={"password": PASSWORD}, headers={"x-forwarded-for": "203.0.113.8"}).status_code == 303

    login_module._failures[0] = (time.monotonic() - login_module._FAIL_WINDOW_S - 1, "203.0.113.7")
    assert client.post("/login", data={"password": PASSWORD}, headers=guesser).status_code == 303


def test_total_guess_limit(client, login_module):
    for i in range(login_module._FAIL_MAX_TOTAL):
        client.post("/login", data={"password": "zgaduję"}, headers={"x-forwarded-for": f"10.1.0.{i}"})
    assert client.post("/login", data={"password": PASSWORD}, headers={"x-forwarded-for": "10.2.0.1"}).status_code == 429


@pytest.mark.parametrize("target", [
    "//evil.example", "/\\evil.example", "https://evil.example", "/\t/evil.example", "/a\r\nx: y", "javascript:alert(1)", "",
])
def test_login_never_leaves_the_site(client, target):
    assert log_in(client, next=target).headers["location"] == "/"


def test_oversized_form_is_refused(client):
    assert client.post("/login", content=b"password=" + b"a" * 10_000).status_code == 413


def test_admin_token_is_still_needed(client, monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "token-katalogu")
    log_in(client)
    assert client.get("/api/admin/catalog").status_code == 401
    assert client.get("/api/admin/catalog", headers={"x-admin-token": "token-katalogu"}).status_code == 200
