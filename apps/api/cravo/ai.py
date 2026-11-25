"""Optional reason ranking over approved evidence; the app owns decisions and writes."""

import json
import os
import re
from time import monotonic

import httpx
from fastapi import HTTPException

from .discovery import reserve

GEMMA = ("gemma-4-26b-a4b-it", "gemma-4-31b-it")
FLASH = {"gemini-2.5-flash", "gemini-2.5-flash-lite"}
cooldown = {}


def approved_choices(prompt, allowed):
    schema = {
        "type": "object",
        "properties": {meal: {"type": "string", "enum": list(tags)} for meal, tags in allowed.items()},
        "required": list(allowed),
        "additionalProperties": False,
    }
    for provider, model, key in providers():
        if cooldown.get((provider, model), 0) > monotonic():
            continue
        try:
            reserve("reason-" + provider, 20)
            raw = request_choices(provider, model, key, prompt, schema)
            output = raw.strip()
            fenced = re.fullmatch(r"\x60\x60\x60(?:json)?\s*(.*?)\s*\x60\x60\x60", output, re.DOTALL)
            data = json.loads(fenced[1] if fenced else output)
            if (
                isinstance(data, dict)
                and set(data) == set(allowed)
                and all(value in allowed[meal] for meal, value in data.items())
            ):
                return data, provider
        except httpx.HTTPStatusError as error:
            if error.response.status_code == 429 or error.response.status_code >= 500:
                cooldown[provider, model] = monotonic() + 120
        except (
            httpx.HTTPError,
            HTTPException,
            ValueError,
            KeyError,
            IndexError,
            TypeError,
            AttributeError,
        ):
            continue
    return {}, "template"


def providers():
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL", GEMMA[0])
    if key and (model in GEMMA or model in FLASH and os.getenv("GEMINI_FREE_TIER_CONFIRMED") == "1"):
        yield "gemini", model, key
        if model in GEMMA:
            yield "gemini", next(alternate for alternate in GEMMA if alternate != model), key
    local = os.getenv("CRAVO_OLLAMA_MODEL", "")
    if re.fullmatch(r"[A-Za-z0-9._:/-]{1,100}", local):
        yield "ollama", local, None


def request_choices(provider, model, key, prompt, schema):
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
    config = {"maxOutputTokens": 192, "temperature": 0}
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
        timeout=3,
    )
    response.raise_for_status()
    parts = response.json()["candidates"][0]["content"]["parts"]
    return "".join(part.get("text", "") for part in parts if not part.get("thought"))
