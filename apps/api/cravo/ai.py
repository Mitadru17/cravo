"""Optional reason ranking over approved evidence; the app owns decisions and writes."""

import json
import logging
import os
import re
from time import monotonic

import httpx
from fastapi import HTTPException

from .config import OFFLINE
from .discovery import reserve

GEMMA = ("gemma-4-26b-a4b-it", "gemma-4-31b-it")
FLASH = {"gemini-2.5-flash", "gemini-2.5-flash-lite"}
cooldown = {}
logger = logging.getLogger(__name__)


def approved_choices(prompt, allowed):
    if not allowed or any(not tags for tags in allowed.values()):
        return {}, "template"
    schema = {
        "type": "object",
        "properties": {meal: {"type": "string", "enum": list(tags)} for meal, tags in allowed.items()},
        "required": list(allowed),
        "additionalProperties": False,
    }
    configured = list(providers())
    if not configured and not OFFLINE and cooldown.get(("none", "*"), 0) <= monotonic():
        logger.warning("AI reason picker has no configured free-approved provider")
        cooldown[("none", "*")] = monotonic() + 120
    for provider, model, key in configured:
        if max(cooldown.get((provider, model), 0), cooldown.get((provider, "*"), 0)) > monotonic():
            continue
        try:
            reserve("reason-" + provider, 20)
            raw = request_choices(provider, model, key, prompt, schema)
            output = raw.strip()
            fenced = re.fullmatch(r"\x60\x60\x60(?:json)?\s*(.*?)\s*\x60\x60\x60", output, re.DOTALL)
            data = json.loads(fenced[1] if fenced else output, object_pairs_hook=unique_object)
            if (
                isinstance(data, dict)
                and set(data) == set(allowed)
                and all(value in allowed[meal] for meal, value in data.items())
            ):
                return data, provider
            logger.warning("AI reason picker returned unapproved labels (%s)", provider)
        except httpx.HTTPStatusError as error:
            status = error.response.status_code
            # Do not log the response or exception: provider bodies can contain secrets.
            logger.warning("AI reason picker unavailable (%s, HTTP %s)", provider, status)
            if status == 402:
                # Payment required is an account/project problem, not a model
                # timeout. Do not retry a second model against the same provider.
                cooldown[provider, "*"] = monotonic() + 600
            elif status in {401, 403, 404, 429} or status >= 500:
                cooldown[provider, model] = monotonic() + 120
        except (
            httpx.HTTPError,
            HTTPException,
            ValueError,
            KeyError,
            IndexError,
            TypeError,
            AttributeError,
        ) as error:
            # Never include exception messages, provider response bodies or
            # credential-bearing request URLs in logs.
            logger.warning("AI reason picker unavailable (%s, %s)", provider, type(error).__name__)
            continue
    return {}, "template"


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate reason key")
        result[key] = value
    return result


def providers():
    if OFFLINE:
        return
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL", GEMMA[0])
    if key and (model in GEMMA or model in FLASH and os.getenv("GEMINI_FREE_TIER_CONFIRMED") == "1"):
        yield "gemini", model, key
        if model in GEMMA:
            yield "gemini", next(alternate for alternate in GEMMA if alternate != model), key
    # The free router cannot silently fall back to a paid model. Never accept a
    # user-controlled URL or send a paid model slug.
    openrouter = os.getenv("OPENROUTER_API_KEY")
    free_model = os.getenv("CRAVO_OPENROUTER_MODEL", "openrouter/free")
    if openrouter and (
        free_model == "openrouter/free" or re.fullmatch(r"[A-Za-z0-9._/-]+:free", free_model)
    ):
        yield "openrouter", free_model, openrouter
    local = os.getenv("CRAVO_OLLAMA_MODEL", "")
    if re.fullmatch(r"[A-Za-z0-9._:/-]{1,100}", local):
        yield "ollama", local, None


def request_choices(provider, model, key, prompt, schema):
    if OFFLINE:
        raise HTTPException(503, "External AI disabled in offline mode.")
    if provider == "ollama":
        response = httpx.post(
            "http://127.0.0.1:11434/api/generate",
            json={
                "model": model,
                "prompt": prompt,
                "format": schema,
                "stream": False,
                "options": {"temperature": 0, "num_predict": 192},
            },
            timeout=4,
            trust_env=False,
        )
        response.raise_for_status()
        return response.json()["response"]
    if provider == "openrouter":
        response = httpx.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": model,
                "messages": [{"role": "user", "content": prompt}],
                "response_format": {"type": "json_object"},
                "max_tokens": 384,
                "temperature": 0,
                "stream": False,
            },
            timeout=4,
        )
        response.raise_for_status()
        return response.json()["choices"][0]["message"]["content"]
    config = {"maxOutputTokens": 384, "temperature": 0}
    if model in GEMMA:
        config["thinkingConfig"] = {"thinkingLevel": "MINIMAL"}
    else:
        config.update(
            responseMimeType="application/json",
            responseJsonSchema=schema,
            thinkingConfig={"thinkingBudget": 0},
        )
    response = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": key},
        json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": config},
        timeout=4,
    )
    response.raise_for_status()
    parts = response.json()["candidates"][0]["content"]["parts"]
    return "".join(part.get("text", "") for part in parts if not part.get("thought"))
