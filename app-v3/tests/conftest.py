"""Tests run against a real Postgres and the real engine with fake AI services.

Set TEST_DATABASE_URL to any Postgres where a database may be created
(``app-v3/check`` starts one when it is missing).
"""

from __future__ import annotations

import io
import os
import sys
from collections.abc import Callable, Iterator
from pathlib import Path

import psycopg
import pytest
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

ADMIN = {"email": "admin@example.com", "password": "probne-haslo-1"}
_SERVER = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:5432/postgres")


def _with_database(url: str, name: str) -> str:
    base, _, _query = url.partition("?")
    return f"{base.rsplit('/', 1)[0]}/{name}"


@pytest.fixture(scope="session", autouse=True)
def environment(tmp_path_factory: pytest.TempPathFactory) -> Iterator[dict[str, str]]:
    name = f"nano_test_{os.getpid()}"
    with psycopg.connect(_SERVER, autocommit=True) as connection:
        connection.execute(f'drop database if exists "{name}" with (force)')
        connection.execute(f'create database "{name}"')
    values = {
        "DATABASE_URL": _with_database(_SERVER, name),
        "DATA_DIR": str(tmp_path_factory.mktemp("data")),
        "FAKE_AI": "1",
        "FAKE_AI_DELAY_S": "0",
        "ADMIN_EMAIL": ADMIN["email"],
        "ADMIN_PASSWORD": ADMIN["password"],
        "GEMINI_API_KEY": "",
    }
    os.environ.update(values)
    from nano.db import get_engine
    from nano.migrate import migrate

    migrate()
    yield values
    get_engine().dispose()
    with psycopg.connect(_SERVER, autocommit=True) as connection:
        connection.execute(f'drop database if exists "{name}" with (force)')


@pytest.fixture(scope="session")
def app(environment: dict[str, str]):  # type: ignore[no-untyped-def]
    from nano.api.app import create_app

    return create_app()


@pytest.fixture
def anonymous(app):  # type: ignore[no-untyped-def]
    from fastapi.testclient import TestClient

    return TestClient(app)


@pytest.fixture
def client(app):  # type: ignore[no-untyped-def]
    """Logged in as the administrator."""
    from fastapi.testclient import TestClient

    client = TestClient(app)
    assert client.post("/api/auth/login", json=ADMIN).status_code == 200
    return client


@pytest.fixture
def run_jobs() -> Callable[..., int]:
    """Do the queued steps here and now, without a worker process."""
    import sqlalchemy as sa

    from nano.db import session_scope
    from nano.jobs import runner
    from nano.models import QUEUED, Step

    def run(limit: int = 100) -> int:
        done = 0
        while done < limit:
            with session_scope() as session:
                step = session.scalar(
                    sa.select(Step).where(Step.status == QUEUED).order_by(Step.queued_at, Step.id).limit(1)
                )
                if step is None:
                    return done
                order = (step.id, step.run_no)
            runner.run_step(*order)
            done += 1
        return done

    return run


def bed_photo(size: tuple[int, int] = (800, 600), wood: tuple[int, int, int] = (150, 110, 70)) -> bytes:
    """A simple 'bed' on a pale wall, as a JPG."""
    w, h = size
    image = Image.new("RGB", size, (238, 234, 226))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0.25 * w, 0.4 * h, 0.75 * w, 0.78 * h), fill=wood)
    draw.rectangle((0.33 * w, 0.48 * h, 0.67 * w, 0.68 * h), fill=(238, 234, 226))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=92)
    return buffer.getvalue()


@pytest.fixture
def upload(client) -> Callable[..., dict]:  # type: ignore[no-untyped-def]
    def send(name: str = "lozko.jpg", data: bytes | None = None) -> dict:  # type: ignore[type-arg]
        answer = client.post("/api/uploads", files={"file": (name, data or bed_photo(), "image/jpeg")})
        assert answer.status_code == 201, answer.text
        return answer.json()  # type: ignore[no-any-return]

    return send
