"""The import, tried on a folder that the real old engine wrote (with fake AI)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import sqlalchemy as sa

from conftest import ROOT, bed_photo


@pytest.fixture(scope="module")
def old(environment, tmp_path_factory) -> dict[str, object]:
    """{"folder": the old outputs, "costs": costs.db, "made": page → answer of the engine}"""
    base = tmp_path_factory.mktemp("old")
    env = {**os.environ, "DATA_DIR": str(base)}
    done = subprocess.run(
        [sys.executable, str(ROOT / "tests" / "old_app.py")], env=env, capture_output=True, text=True, timeout=100
    )
    assert done.returncode == 0, done.stderr[-2000:]
    folder = base / "outputs"
    (folder / "1700000000_broken_12345678.png").write_bytes(b"\x89PNG\r\n\x1a\nhalf a file")
    (folder / "1600000000_unknown.jpg").write_bytes(bed_photo())
    shutil.copy(base / "engine" / "costs.db", base / "costs.db")
    return {"folder": folder, "costs": base / "costs.db", "made": json.loads(done.stdout.splitlines()[-1])}


def listing(folder: Path) -> dict[str, tuple[int, int]]:
    return {str(p): (p.stat().st_size, p.stat().st_mtime_ns) for p in folder.rglob("*") if p.is_file()}


def imported(client) -> dict[str, dict]:
    """File name (without its ending) → batch, for everything the import brought."""
    found = {}
    for row in client.get("/api/history", params={"limit": 100}).json()["renders"]:
        if row["imported"]:
            batch = client.get(f"/api/batches/{row['batch_id']}").json()
            result = batch["items"][0]["steps"][0]["result"]
            url = result.get("image_url") or result.get("video_url")
            if url:  # other tests make an "imported" photo without a file
                found[Path(url).stem] = batch
    return found


def test_a_dry_run_only_talks(client, old, capsys):
    from nano.import_old.__main__ import run

    before = listing(old["folder"])
    assert run(old["folder"], dry_run=True, costs=old["costs"]) == 0
    text = capsys.readouterr().out
    assert "DRY RUN" in text and "10 photos and films" in text, text
    assert "1700000000_broken_12345678.png: cannot be read" in text
    assert imported(client) == {} and listing(old["folder"]) == before


def test_everything_arrives_once_with_its_facts(client, old, capsys):
    from nano.import_old.__main__ import run

    before = listing(old["folder"])
    assert run(old["folder"], costs=old["costs"]) == 0
    found = imported(client)
    made = old["made"]
    pages = {
        "studio": "studio",
        "lab": "lab",
        "editorial": "editorial",
        "editorial-other": "editorial",
        "video": "video",
        "meli": "meli",
        "meli-google": "meli",
        "retusz": "retusz",
        "meli-scene": "meli-scene",
    }
    for page, kind in pages.items():
        url = made[page].get("image_url") or made[page]["video_url"]
        batch = found[Path(url).stem]
        step = batch["items"][0]["steps"][0]
        assert batch["kind"] == kind, page
        assert step["model"] == made[page]["model"], page
        assert client.get(url).status_code == 200, page
        if page != "video":  # a film carries no facts inside
            assert step["cost"] == pytest.approx(made[page]["cost"], abs=1e-4), page
            assert abs(int(Path(url).name[:10]) - _stamp(batch["created_at"])) <= 2, page
    assert len(found) == len(pages) + 1  # and the photo nobody knows anything about
    recent = {row["id"] for row in client.get("/api/batches", params={"limit": 100}).json()}
    assert not recent & {batch["id"] for batch in found.values()}  # old photos stay out of the pages' own lists
    studio = found[Path(made["studio"]["image_url"]).stem]
    assert studio["title"] == "Sofa Luna" and studio["items"][0]["upload"]  # with its product photo
    assert studio["settings"]["material"] and studio["items"][0]["steps"][0]["fields"]["mat"] == "boucle"
    assert found["1600000000_unknown"]["created_at"].startswith("2020-09-13")

    assert listing(old["folder"]) == before  # the source is only read
    capsys.readouterr()
    assert run(old["folder"], costs=old["costs"]) == 0  # again: nothing twice
    text = capsys.readouterr().out
    assert "0 photos and films" in text and "left alone: 10" in text
    assert imported(client).keys() == found.keys()


def _stamp(text: str) -> float:
    from datetime import datetime

    return datetime.fromisoformat(text).timestamp()


@pytest.fixture
def nothing_published(client):
    """Only the catalogue the app starts with, whatever the tests before this one published."""
    from nano.db import session_scope
    from nano.models import PUBLISHED, TEST, CatalogueVersion

    with session_scope() as session:
        _first, *later = session.scalars(
            sa.select(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED).order_by(CatalogueVersion.id)
        ).all()
        hidden = [v.id for v in later]
        for version in later:
            version.status = TEST
    yield
    with session_scope() as session:
        session.execute(sa.update(CatalogueVersion).where(CatalogueVersion.id.in_(hidden)).values(status=PUBLISHED))


def test_the_old_catalogue_becomes_a_version(client, old, nothing_published, capsys):
    from nano import catalogue
    from nano.db import session_scope
    from nano.import_old.__main__ import run

    source = Path(str(old["folder"])) / "catalog" / "catalog.json"
    run(old["folder"])
    assert "nothing changed" in capsys.readouterr().out  # the same one the new app started with
    changed = json.loads(source.read_text())
    changed["colors"][0]["pl"] = "Beż ze starej strony"
    source.write_text(json.dumps(changed))
    with session_scope() as session:
        first = catalogue.published(session).id
    run(old["folder"], dry_run=True)
    assert "would be published" in capsys.readouterr().out
    run(old["folder"])
    text = capsys.readouterr().out
    with session_scope() as session:
        now = catalogue.published(session)
        assert now.id > first, text
        assert now.payload["catalog"]["colors"][0]["pl"] == "Beż ze starej strony"
        assert {"meli", "default_models"} <= now.payload.keys()  # what the old folder does not have
    run(old["folder"])
    assert "nothing changed" in capsys.readouterr().out


def test_a_wrong_folder_is_explained(environment, capsys):
    from nano.import_old.__main__ import run

    assert run(Path("/no/such/folder")) == 1 and "There is no folder" in capsys.readouterr().out
