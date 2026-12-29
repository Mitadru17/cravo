"""Read-only Swiggy Food menu lookup with a per-Cravo-session OAuth connection."""

import base64
import hashlib
import json
import os
import re
import secrets
from decimal import Decimal
from threading import Lock
from time import monotonic
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from . import discovery, location
from .auth import COOKIE, Account, digest
from .config import HOSTED, OFFLINE, ORIGINS, PRODUCTION
from .models import now

BASE = "https://mcp.swiggy.com"
router = APIRouter(prefix="/food/swiggy", tags=["Swiggy Food"])
lock = Lock()
pending = {}
sessions = {}


def credentials(payload):
    try:
        response = httpx.post(f"{BASE}/auth/token", json=payload, timeout=6)
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Swiggy could not complete sign-in. Try connecting again.") from None


def session_key(request):
    return digest(request.cookies.get(COOKIE, ""))


def active_session(request):
    key = session_key(request)
    with lock:
        session = sessions.get(key)
        if session and session["expires"] > monotonic():
            return session
        sessions.pop(key, None)
    return None


def client_id(callback):
    def register():
        try:
            response = httpx.post(
                f"{BASE}/auth/register",
                json={
                    "client_name": "Cravo",
                    "redirect_uris": [callback],
                    "grant_types": ["authorization_code"],
                    "response_types": ["code"],
                    "token_endpoint_auth_method": "none",
                },
                timeout=6,
            )
            response.raise_for_status()
            return response.json()["client_id"]
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise HTTPException(503, "Swiggy sign-in is unavailable for this app address.") from None

    return discovery.cached(("swiggy-client", callback), register, 86_400 * 30)


def connection_status(request):
    """A user consent screen isn't proof the deployed product is approved."""
    if OFFLINE:
        return "offline"
    if PRODUCTION:
        origin = os.getenv("CRAVO_SWIGGY_ORIGIN", "")
        if (
            os.getenv("CRAVO_SWIGGY_APPROVED") != "1"
            or origin not in ORIGINS
            or not origin.startswith("https://")
        ):
            return "approval_required"
        # OAuth codes and tokens are process-local today. Serverless requests
        # can land in different instances, and cannot promise a safe connection.
        if HOSTED:
            return "deployment_not_ready"
    return "connected" if active_session(request) else "connect"


@router.post("/connect")
def connect(request: Request, user: Account, q: str = ""):
    origin = request.headers.get("origin", "")
    state = connection_status(request)
    if state == "offline":
        raise HTTPException(503, "Swiggy sign-in is disabled offline. View dated menu references instead.")
    if state == "approval_required":
        raise HTTPException(
            403, "Swiggy must approve this application and OAuth callback before account connection."
        )
    if state == "deployment_not_ready":
        raise HTTPException(
            503, "Swiggy connection requires secure shared session storage on this deployment."
        )
    if origin not in ORIGINS or (PRODUCTION and origin != os.getenv("CRAVO_SWIGGY_ORIGIN")):
        raise HTTPException(403, "Swiggy sign-in is unavailable for this app address.")
    callback = origin + "/api/food/swiggy/callback"
    identity = client_id(callback)
    verifier, state = secrets.token_urlsafe(48), secrets.token_urlsafe(32)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    with lock:
        instant = monotonic()
        for expired in [key for key, value in pending.items() if value["expires"] <= instant]:
            pending.pop(expired)
        if len(pending) >= 128:
            raise HTTPException(429, "Swiggy sign-in is busy. Try again shortly.")
        pending[state] = dict(
            owner=session_key(request),
            verifier=verifier,
            callback=callback,
            query=q[:80],
            expires=instant + 600,
        )
    return {
        "url": BASE
        + "/auth/authorize?"
        + urlencode(
            {
                "response_type": "code",
                "client_id": identity,
                "redirect_uri": callback,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "scope": "mcp:tools",
                "state": state,
            }
        )
    }


@router.get("/callback")
def callback(request: Request, user: Account, state: str = "", code: str = ""):
    if OFFLINE:
        raise HTTPException(503, "Swiggy sign-in is disabled offline.")
    owner = session_key(request)
    with lock:
        grant = pending.get(state)
        if not grant or grant["owner"] != owner or grant["expires"] <= monotonic():
            raise HTTPException(400, "This Swiggy sign-in link expired. Start again from Compare.")
        pending.pop(state)
    status = "cancelled"
    if code:
        try:
            token = credentials(
                {
                    "grant_type": "authorization_code",
                    "code": code,
                    "code_verifier": grant["verifier"],
                    "redirect_uri": grant["callback"],
                }
            )
            access, seconds = token["access_token"], token["expires_in"]
            if not isinstance(access, str) or not access or type(seconds) is not int or seconds <= 0:
                raise ValueError("Invalid token response")
        except (HTTPException, ValueError, KeyError, TypeError):
            status = "failed"
        else:
            with lock:
                if len(sessions) >= 512:
                    sessions.pop(next(iter(sessions)))
                sessions[owner] = dict(token=access, expires=monotonic() + min(seconds, 86_400 * 5))
            status = "connected"
    return RedirectResponse(
        "/compare?" + urlencode({"mode": "prepared", "q": grant["query"], "swiggy": status}),
        status_code=303,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.delete("/connection", status_code=204)
def disconnect(request: Request, user: Account):
    with lock:
        sessions.pop(session_key(request), None)
    return Response(status_code=204)


@router.get("/connection")
def connection(request: Request, user: Account):
    status = connection_status(request)
    return {
        "connected": status == "connected",
        "status": status,
        "can_connect": status in {"connect", "connected"},
    }


def search_menu(session, term, lat, lon):
    discovery.reserve("swiggy-food", 60)
    with httpx.Client(
        timeout=6,
        headers={
            "Authorization": "Bearer " + session["token"],
            "Accept": "application/json, text/event-stream",
        },
    ) as client:

        def rpc(method, parameters=None, identity=1):
            body = {"jsonrpc": "2.0", "method": method}
            if parameters is not None:
                body["params"] = parameters
            if identity is not None:
                body["id"] = identity
            response = client.post(BASE + "/food", json=body)
            if response.status_code in (401, 403, 419):
                raise HTTPException(401, "Reconnect Swiggy to see menu prices.")
            response.raise_for_status()
            if identity is None:
                return {}
            message = response.json()
            if (message.get("error") or {}).get("code") in (-32001, -32003):
                raise HTTPException(401, "Reconnect Swiggy to see menu prices.")
            return message["result"]

        negotiated = rpc(
            "initialize",
            {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "Cravo", "version": "1.0"},
            },
        )
        if version := negotiated.get("protocolVersion"):
            client.headers["MCP-Protocol-Version"] = version
        rpc("notifications/initialized", identity=None)
        reply = rpc(
            "tools/call",
            {"name": "search_menu", "arguments": {"query": term, "latitude": lat, "longitude": lon}},
            2,
        )
    payload = reply.get("structuredContent") or {}
    # Documented tools may fall back to an exact JSON envelope in content.
    # Never parse the human-readable summary or guess a missing price.
    if not payload and not reply.get("isError"):
        for block in reply.get("content", []):
            if isinstance(block, dict) and block.get("type") == "text":
                try:
                    candidate = json.loads(block.get("text", ""))
                except (ValueError, TypeError):
                    continue
                if isinstance(candidate, dict) and candidate.get("success") is True:
                    payload = candidate
                    break
    if reply.get("isError") or payload.get("success") is not True:
        raise HTTPException(503, "Swiggy menu prices are temporarily unavailable.")
    return payload["data"]["items"]


def menu_items(request, selected, term, cap):
    if OFFLINE:
        return [], "offline"
    state = connection_status(request)
    if state != "connected":
        return [], state
    session = active_session(request)
    if not session:
        return [], "connect"
    if not term:
        return [], "connected"
    if not (selected["pincode"] or selected["point"]):
        return [], "needs_location"
    lat, lon, scope = location.map_centre(selected)
    if scope == "city centre":
        return [], "needs_location"
    try:
        rows = search_menu(session, term, lat, lon)
        if not isinstance(rows, list):
            raise ValueError("Invalid rows")
    except HTTPException as error:
        if error.status_code == 401:
            with lock:
                sessions.pop(session_key(request), None)
            return [], "connect"
        return [], "unavailable"
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        return [], "unavailable"
    checked = now().isoformat()
    offers = []
    for row in rows[:24]:
        if not isinstance(row, dict):
            continue
        name, item, restaurant, price = (
            row.get(key) for key in ("name", "menu_item_id", "restaurant_name", "price")
        )
        if not all(isinstance(value, str) and value.strip() for value in (name, item, restaurant)):
            continue
        if type(price) not in (int, float) or not 0 < price <= 10_000:
            continue
        # The menu tool returns the displayed item amount in INR.
        amount = int(Decimal(str(price)) * 100)
        if cap is not None and amount > cap:
            continue
        image = row.get("imageUrl")
        if not isinstance(image, str) or not re.fullmatch(
            r"https://(?:media-assets|res)\.swiggy\.com/[^\s]{1,450}", image
        ):
            image = None
        offers.append(
            dict(
                id="swiggy:" + str(row.get("restaurant_id") or "") + ":" + item,
                title=name[:160],
                vendor="Swiggy",
                price=amount,
                fees=None,
                observed_total=None,
                checkout=None,
                observed_at=checked,
                fresh=True,
                available={0: False, 1: True}.get(row.get("inStock"))
                if type(row.get("inStock")) in (int, bool)
                else None,
                minutes=None,
                image=image,
                source="Swiggy Food menu",
                pincode=selected["pincode"],
                url="https://www.swiggy.com/search?" + urlencode({"query": name + " " + restaurant}),
                evidence={
                    "kind": "live_menu",
                    "restaurant": restaurant[:120],
                    "approximate": scope != "detected area",
                },
            )
        )
    return offers, "connected"
