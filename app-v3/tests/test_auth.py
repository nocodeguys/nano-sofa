"""Nothing answers without a login; passwords and sessions behave."""

from __future__ import annotations

from fastapi.routing import APIRoute

from conftest import ADMIN

OPEN = {"/healthz", "/api/auth/login", "/api/auth/logout", "/{path:path}"}


def test_every_route_needs_a_login(app, anonymous):
    checked = 0
    for route in app.routes:
        if not isinstance(route, APIRoute) or route.path in OPEN:
            continue
        for method in route.methods - {"HEAD"}:
            path = route.path.replace("{path:path}", "config")
            while "{" in path:
                path = path[: path.index("{")] + "1" + path[path.index("}") + 1 :]
            answer = anonymous.request(method, path)
            assert answer.status_code == 401, f"{method} {route.path} answered {answer.status_code}"
            assert answer.json()["error_code"] == "LOGIN_REQUIRED"
            checked += 1
    assert checked > 20


def test_login_cookie_and_logout(anonymous):
    answer = anonymous.post("/api/auth/login", json=ADMIN)
    cookie = answer.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Secure" not in cookie
    assert answer.json()["role"] == "admin" and "password" not in answer.text
    assert anonymous.get("/api/auth/me").status_code == 200
    token = anonymous.cookies["nano_session"]
    assert anonymous.post("/api/auth/logout").status_code == 204
    anonymous.cookies.set("nano_session", token)  # a copied cookie is worthless after logout
    assert anonymous.get("/api/auth/me").status_code == 401


def test_cookie_is_secure_behind_https(anonymous):
    answer = anonymous.post("/api/auth/login", json=ADMIN, headers={"x-forwarded-proto": "https"})
    assert "Secure" in answer.headers["set-cookie"]


def test_wrong_passwords_are_limited_per_address(anonymous):
    def attempt(address: str, password: str) -> int:
        body = {"email": ADMIN["email"], "password": password}
        return anonymous.post(
            "/api/auth/login", json=body, headers={"x-forwarded-for": f"9.9.9.9, {address}"}
        ).status_code

    assert [attempt("1.1.1.1", "zle") for _ in range(10)] == [401] * 10
    assert attempt("1.1.1.1", ADMIN["password"]) == 429
    assert attempt("2.2.2.2", ADMIN["password"]) == 200


def test_unknown_email_looks_like_a_wrong_password(anonymous):
    answers = [
        anonymous.post(
            "/api/auth/login", json={"email": email, "password": "x"}, headers={"x-forwarded-for": "3.3.3.3"}
        )
        for email in ("nobody@example.com", ADMIN["email"])
    ]
    assert answers[0].json() == answers[1].json() and {a.status_code for a in answers} == {401}
