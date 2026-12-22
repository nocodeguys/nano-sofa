"""What the engine can do: one entry per paid call.

``path`` is the old API route the worker calls inside its own process. The form
fields are the same ones the old pages send; keys are added by the adapter.
"""

from __future__ import annotations

from dataclasses import dataclass

KEY_FIELDS = frozenset({"api_key", "openai_key", "openrouter_key"})


@dataclass(frozen=True)
class Action:
    path: str
    label: str  # Polish, for the history and cost pages
    surface: str = ""  # whose default model fills an empty `model` field


ACTIONS: dict[str, Action] = {
    "studio.generate": Action("/api/generate", "Zdjęcie produktu", "studio"),
    "studio.next-colour": Action("/api/generate", "Kolejny kolor", "studio"),  # and nano.engine.next_colour
    "studio.variant": Action("/api/regenerate-variant", "Wariant koloru", "studio"),
    "free.generate": Action("/api/generate-free", "Kadr od zera", "editorial"),
    "video.generate": Action("/api/generate-video", "Wideo"),
    "meli.recolor": Action("/api/meli/recolor", "Meli: kolor drewna", "meli"),
    "scene.mask": Action("/api/meli-scene/mask", "Meli Tła: maska", "retusz"),
    "scene.background": Action("/api/meli-scene/background", "Meli Tła: tło", "retusz"),
    "scene.fill": Action("/api/meli-scene/fill", "Meli Tła: wypełnienie", "retusz"),
    "retusz.mask": Action("/api/retusz/mask", "Retusz: maska", "retusz"),
    "retusz.recolor": Action("/api/retusz/recolor", "Retusz: kolor", "retusz"),
    "retusz.cutout": Action("/api/retusz/cutout", "Retusz: bez tła", "retusz"),
    "retusz.upscale": Action("/api/retusz/upscale", "Retusz: powiększenie", "retusz"),
}

# Read-only engine routes the web app passes through (after its own login check).
READ_PATHS = frozenset(
    {
        "config",
        "eta",
        "param-docs",
        "video-models",
        "meli/config",
        "retusz/config",
    }
)

# Errors that would hit every other photo too: the whole batch stops and waits.
FATAL_CODES = frozenset(
    {
        "AUTH_INVALID_KEY",
        "INVALID_OPENROUTER_KEY",
        "INVALID_OPENAI_KEY",
        "MISSING_API_KEY",
        "MISSING_OPENROUTER_KEY",
        "MISSING_OPENAI_KEY",
        "BILLING_REQUIRED",
        "CREDITS_DEPLETED",
        "OPENROUTER_NO_CREDITS",
        "OPENROUTER_KEY_LIMIT",
        "OPENAI_NO_CREDITS",
        "UNKNOWN_MODEL",
        "SERVER_MISCONFIG",
        "DISK_FULL",
        "MISSING_BACKGROUND",
        "BAD_BACKGROUND",
        "BAD_PLACE",
        "BAD_ITEM_IMAGE",
        "MISSING_ITEMS",
    }
)

# The old texts tell people to paste a key into the page; here the company key
# lives on the server.
_ADMIN = "Klucz zmienia administrator w ustawieniach serwera"
MESSAGES = {
    "AUTH_INVALID_KEY": f"Klucz Google jest nieprawidłowy albo nie ma dostępu do tego modelu. {_ADMIN} (GEMINI_API_KEY).",
    "INVALID_OPENROUTER_KEY": f"Klucz OpenRouter jest nieprawidłowy. {_ADMIN} (OPENROUTER_API_KEY).",
    "INVALID_OPENAI_KEY": f"Klucz OpenAI jest nieprawidłowy. {_ADMIN} (OPENAI_API_KEY).",
    "MISSING_API_KEY": f"Na serwerze nie ma klucza Google. {_ADMIN} (GEMINI_API_KEY).",
    "MISSING_OPENROUTER_KEY": f"Ten model działa przez OpenRouter, a na serwerze nie ma jego klucza. {_ADMIN} (OPENROUTER_API_KEY).",
    "MISSING_OPENAI_KEY": f"Ten model działa przez OpenAI, a na serwerze nie ma jego klucza. {_ADMIN} (OPENAI_API_KEY).",
    "RATE_LIMITED": "Przekroczono limit zapytań do Google. Odczekaj chwilę i ponów to zdjęcie.",
    "CREDITS_DEPLETED": "Na firmowym koncie Google skończyły się środki. Doładuj je w Google AI Studio (Billing) i wznów.",
}
