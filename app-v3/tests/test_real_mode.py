"""The app without fake AI: the real SDK and keys, with stand-ins for the services."""

import json
import os
import subprocess
import sys
from pathlib import Path

PROGRAM = Path(__file__).with_name("real_services.py")


def test_every_paid_call_reaches_its_service_with_the_right_key(tmp_path):
    env = {**os.environ, "FAKE_AI": "0", "DATA_DIR": str(tmp_path)}
    done = subprocess.run([sys.executable, PROGRAM], env=env, capture_output=True, text=True, timeout=120, check=False)
    assert done.returncode == 0, done.stderr[-3000:]
    out = json.loads(done.stdout.splitlines()[-1])
    answers = out["answers"]

    bad_key, models = answers.pop("bad key"), answers.pop("models")
    assert bad_key["error_code"] == "AUTH_INVALID_KEY" and "administrator" in bad_key["error"]
    assert {m["id"] for m in models["models"]} >= {"veo-3.1-fast-generate-preview"}
    for name, answer in answers.items():
        assert "error" not in answer, (name, answer)
        made = [answer.get(key) for key in ("image_url", "video_url", "mask_url") if answer.get(key)]
        assert made and all((tmp_path / "outputs" / Path(url).name).stat().st_size for url in made), name
    assert set(out["seen"]) >= {
        "generateContent",
        "interactions",
        "veo",
        "film download",
        "omni",
        "openrouter",
        "openai",
    }
    assert out["wrong_keys"] == []
    for key in ("test-google-key", "test-openrouter-key", "test-openai-key"):
        assert key not in done.stderr, "a key was written to the log"
