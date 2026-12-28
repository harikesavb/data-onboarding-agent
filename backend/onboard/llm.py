"""Model API: turns AI_MODEL / AI_FALLBACKS from .env into one PydanticAI model.

Each entry is provider:model, for example
    google:gemini-3.5-flash-lite
    openai:<model name>
    anthropic:claude-opus-5-6
A bare name without a provider is read as a Google model (older .env files).

Entries are tried in order when the one before is overloaded, rate limited or down.
Entries whose provider has no API key in .env are skipped, so a mix of providers can be
listed and only the ones with keys are used.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / ".env")
os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")

DEFAULT_PRIMARY = "google:gemini-3.5-flash-lite"
DEFAULT_FALLBACKS = "google:gemini-3.5-flash"
TIMEOUT_S = 120  # never hang forever on an overloaded model

# provider -> env vars that hold its key (first one set wins)
KEYS = {
    "google": ("GOOGLE_API_KEY", "GEMINI_API_KEY"),
    "openai": ("OPENAI_API_KEY",),
    "anthropic": ("ANTHROPIC_API_KEY",),
}


class MissingKeyError(RuntimeError):
    pass


def parse(spec: str) -> tuple[str, str]:
    spec = spec.strip()
    provider, sep, name = spec.partition(":")
    if not sep:
        return "google", spec
    provider = {"google-gla": "google", "gemini": "google", "claude": "anthropic"}.get(provider, provider)
    if provider not in KEYS:
        raise ValueError(f"unknown model provider {provider!r} in {spec!r}; use google, openai or anthropic")
    return provider, name.strip()


def _env(*names: str) -> str:
    for n in names:
        if os.getenv(n, "").strip():
            return os.environ[n].strip()
    return ""


def configured() -> list[str]:
    """Every model listed in .env, primary first, as provider:model."""
    primary = _env("AI_MODEL", "GEMINI_MODEL") or DEFAULT_PRIMARY
    rest = _env("AI_FALLBACKS", "GEMINI_FALLBACKS") or DEFAULT_FALLBACKS
    out: list[str] = []
    for s in [primary, *rest.split(",")]:
        if s.strip():
            p, n = parse(s)
            if f"{p}:{n}" not in out:
                out.append(f"{p}:{n}")
    return out


def key_for(provider: str) -> str:
    return _env(*KEYS[provider])


def usable() -> list[str]:
    """Configured models whose provider has a key."""
    return [s for s in configured() if key_for(parse(s)[0])]


def available() -> bool:
    return bool(usable())


def _one(spec: str):
    provider, name = parse(spec)
    key = key_for(provider)
    if provider == "google":
        from google import genai
        from google.genai import types
        from pydantic_ai.models.google import GoogleModel
        from pydantic_ai.providers.google import GoogleProvider
        client = genai.Client(api_key=key, http_options=types.HttpOptions(
            timeout=TIMEOUT_S * 1000, retry_options=types.HttpRetryOptions(attempts=2)))
        return GoogleModel(name, provider=GoogleProvider(client=client))
    if provider == "openai":
        from openai import AsyncOpenAI
        from pydantic_ai.models.openai import OpenAIResponsesModel
        from pydantic_ai.providers.openai import OpenAIProvider
        client = AsyncOpenAI(api_key=key, timeout=TIMEOUT_S, max_retries=2)
        return OpenAIResponsesModel(name, provider=OpenAIProvider(openai_client=client))
    from anthropic import AsyncAnthropic
    from pydantic_ai.models.anthropic import AnthropicModel, AnthropicModelSettings
    from pydantic_ai.providers.anthropic import AnthropicProvider
    client = AsyncAnthropic(api_key=key, timeout=TIMEOUT_S, max_retries=2)
    # If a safety classifier declines a request, the API retries it on a suitable model
    # instead of returning a refusal (server-side fallback, beta).
    settings = AnthropicModelSettings(anthropic_betas=["server-side-fallback-2026-07-01"],
                                      extra_body={"fallbacks": "default"})
    return AnthropicModel(name, provider=AnthropicProvider(anthropic_client=client), settings=settings)


def build(primary: str | None = None):
    """The model to give an Agent: the primary plus every usable fallback, tried in order."""
    from pydantic_ai.models.fallback import FallbackModel
    specs = usable()
    if primary:
        p, n = parse(primary)
        if not key_for(p):
            raise MissingKeyError(f"No API key for {p} in .env (see .env.example).")
        specs = [f"{p}:{n}"] + [s for s in specs if s != f"{p}:{n}"]
    if not specs:
        raise MissingKeyError("No model API key is set. Put one in the .env file (see .env.example).")
    return FallbackModel(*(_one(s) for s in specs))
