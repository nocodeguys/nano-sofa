"""Photos people send: the usual formats, turned phone photos, files that are no photos."""

from __future__ import annotations

import io

import pytest
from PIL import Image

from conftest import bed_photo


def picture(kind: str, exif: Image.Exif | None = None) -> bytes:
    data = io.BytesIO()
    Image.new("RGB", (60, 40), "#a08060").save(data, kind, **({"exif": exif} if exif else {}))
    return data.getvalue()


@pytest.mark.parametrize("kind", ["PNG", "JPEG", "WEBP"])
def test_every_usual_format_is_taken(client, kind):
    answer = client.post("/api/uploads", files={"file": (f"łóżko.{kind.lower()}", picture(kind))})
    assert answer.status_code in (200, 201), answer.text
    assert (answer.json()["width"], answer.json()["height"]) == (60, 40)


@pytest.mark.parametrize("kind", ["PNG", "JPEG"])
def test_a_turned_phone_photo_has_its_real_size(client, kind):
    exif = Image.Exif()
    exif[0x0112] = 6  # turned by 90°
    answer = client.post("/api/uploads", files={"file": ("telefon.jpg", picture(kind, exif))})
    assert (answer.json()["width"], answer.json()["height"]) == (40, 60)


def test_other_files_and_cut_off_photos_are_refused(client):
    photo = bed_photo()
    cut = [photo[: len(photo) // 2], photo[:-30], picture("WEBP")[:-10], picture("PNG")[:80]]
    for data in (b"not a photo", *cut):
        answer = client.post("/api/uploads", files={"file": ("x.png", data)})
        assert answer.status_code == 400
        assert answer.json()["error"]
