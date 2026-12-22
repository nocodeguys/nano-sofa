"""Own name, and what administrators do with the people who may log in."""

from __future__ import annotations

import os
import subprocess
import sys
import uuid

import pytest

from conftest import ADMIN, ROOT


def add(client, role: str = "user", name: str = "Ola"):
    body = {"email": f"{uuid.uuid4().hex[:8]}@example.com", "name": name, "role": role}
    answer = client.post("/api/users", json=body)
    assert answer.status_code == 201, answer.text
    return answer.json()


@pytest.fixture
def login(app):
    from fastapi.testclient import TestClient

    def go(email: str, password: str, address: str = "7.7.7.7"):
        client = TestClient(app, headers={"x-forwarded-for": address})
        answer = client.post("/api/auth/login", json={"email": email, "password": password})
        return client if answer.status_code == 200 else None

    return go


def test_a_new_person_can_log_in_and_change_the_name(client, login):
    made = add(client)
    assert len(made["password"]) >= 10 and made["password"] not in client.get("/api/users").text
    person = login(made["user"]["email"].upper(), made["password"])
    assert person and person.get("/api/auth/me").json()["role"] == "user"
    assert person.patch("/api/account", json={"name": "  Ola Nowak "}).json()["name"] == "Ola Nowak"
    listed = {u["id"]: u for u in client.get("/api/users").json()}
    assert listed[made["user"]["id"]]["name"] == "Ola Nowak" and listed[made["user"]["id"]]["last_login_at"]


def test_only_administrators_manage_people(client, login):
    made = add(client)
    person = login(made["user"]["email"], made["password"])
    own = f"/api/users/{made['user']['id']}"
    answers = [
        person.get("/api/users"),
        person.post("/api/users", json={"email": "x@example.com"}),
        person.patch(own, json={"role": "admin"}),
        person.post(f"{own}/password"),
    ]
    assert [a.status_code for a in answers] == [403] * 4


def test_wrong_or_taken_addresses_are_refused(client):
    assert client.post("/api/users", json={"email": "bez-malpy"}).status_code == 400
    taken = client.post("/api/users", json={"email": ADMIN["email"].title()})
    assert taken.status_code == 409 and "ma już konto" in taken.json()["error"]


def test_a_new_password_ends_the_old_logins(client, login):
    made = add(client)
    person = login(made["user"]["email"], made["password"])
    reset = client.post(f"/api/users/{made['user']['id']}/password").json()
    assert person.get("/api/auth/me").status_code == 401
    assert login(made["user"]["email"], made["password"]) is None
    assert login(made["user"]["email"], reset["password"])


def test_switching_off_and_on(client, login):
    made = add(client)
    url = f"/api/users/{made['user']['id']}"
    person = login(made["user"]["email"], made["password"])
    assert client.patch(url, json={"active": False}).json()["active"] is False
    assert person.get("/api/auth/me").status_code == 401
    assert login(made["user"]["email"], made["password"]) is None
    client.patch(url, json={"active": True}).raise_for_status()
    assert login(made["user"]["email"], made["password"])


def test_there_is_always_an_administrator(client, login):
    me = client.get("/api/auth/me").json()
    assert client.patch(f"/api/users/{me['id']}", json={"active": False}).status_code == 400
    alone = client.patch(f"/api/users/{me['id']}", json={"role": "user"})
    assert alone.status_code == 409 and alone.json()["error_code"] == "LAST_ADMIN"
    assert client.get("/api/auth/me").json()["role"] == "admin"  # nothing was changed

    second = add(client, role="admin")
    other = login(second["user"]["email"], second["password"])
    assert client.patch(f"/api/users/{me['id']}", json={"role": "user"}).status_code == 200
    assert client.get("/api/users").status_code == 403  # at once, without a new login
    own = f"/api/users/{second['user']['id']}"
    assert other.patch(own, json={"role": "user"}).status_code == 409
    other.patch(f"/api/users/{me['id']}", json={"role": "admin"}).raise_for_status()
    client.patch(own, json={"active": False}).raise_for_status()
    # Somebody switched off does not count as an administrator.
    assert client.patch(f"/api/users/{me['id']}", json={"role": "user"}).status_code == 409


def test_an_unknown_person(client):
    assert client.patch("/api/users/999999", json={"name": "x"}).status_code == 404


def test_a_new_password_from_the_server_terminal(client, login):
    made = add(client, role="admin")
    email = made["user"]["email"]
    client.patch(f"/api/users/{made['user']['id']}", json={"active": False}).raise_for_status()

    def reset(address: str) -> subprocess.CompletedProcess[str]:
        env = {**os.environ, "PYTHONPATH": str(ROOT / "backend")}
        command = [sys.executable, "-m", "nano.reset_password", address]
        return subprocess.run(command, env=env, capture_output=True, text=True, timeout=60, check=False)

    wrong = reset("nobody@example.com")
    assert wrong.returncode == 1 and ADMIN["email"] in wrong.stderr
    fine = reset(email.upper())
    assert login(email, fine.stdout.splitlines()[0].rsplit(" ", 1)[1]), fine.stdout + fine.stderr
