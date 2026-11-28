"""One-time sign-in codes, shown as a QR code in the panel.

An admin opens a code for a (non-admin) user. Scanning it opens a page on this Home Assistant
with a "Sign in" button; tapping it signs that phone's browser in as the user, the same way HA's
own login page would (a refresh token in the browser's storage).

- A code must be opened within 30 seconds and confirmed within 2 minutes of being made.
- It works once, a new code for the same user replaces it, and codes live only in memory (a
  restart drops them).
- Opening the page doesn't use the code; only the button does. Chat apps that load links to show a
  preview can't use it up or sign in.
- Admins and the owner can't get one; "Local network only" users only from the home network.
- Only codes' hashes are kept. The HA app can't be signed in this way: it has its own login.
"""
import hashlib
from html import escape
from ipaddress import ip_address
import json
import logging
import secrets
import time
from urllib.parse import urlparse

from aiohttp import web
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.util.network import is_local

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
OPEN_SECONDS = 30
CONFIRM_SECONDS = 120
PATH = "/api/access_manager/sign_in"
NOT_VALID = "This sign-in code has expired or was already used. Ask for a new one."


def _hash(code):
    return hashlib.sha256(code.encode()).hexdigest()


class SignInCodes:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._codes = {}  # hash -> {"user_id", "made", "opened"}

    def create(self, user_id):
        """A new code for the user; their previous one stops working."""
        self._prune()
        self._codes = {key: entry for key, entry in self._codes.items() if entry["user_id"] != user_id}
        code = secrets.token_urlsafe(32)
        self._codes[_hash(code)] = {"user_id": user_id, "made": self._clock(), "opened": False}
        return code

    def open(self, code):
        """The page was loaded: the user id while the code can still be confirmed, else None."""
        entry = self._codes.get(_hash(code or ""))
        if entry is None:
            return None
        age = self._clock() - entry["made"]
        if not entry["opened"] and age > OPEN_SECONDS:
            return None
        if age > CONFIRM_SECONDS:
            return None
        entry["opened"] = True
        return entry["user_id"]

    def take(self, code):
        """Use the code (once): the user id, or None when it isn't valid any more."""
        entry = self._codes.pop(_hash(code or ""), None)
        if entry is None or not entry["opened"] or self._clock() - entry["made"] > CONFIRM_SECONDS:
            return None
        return entry["user_id"]

    def _prune(self):
        now = self._clock()
        self._codes = {key: entry for key, entry in self._codes.items() if now - entry["made"] <= CONFIRM_SECONDS}


async def eligible(hass, user_id):
    """The user a code may sign in, or raise ValueError."""
    user = await hass.auth.async_get_user(user_id)
    if user is None or user.system_generated:
        raise ValueError("User not found.")
    if user.is_admin or user.is_owner:
        raise ValueError("Administrators can’t sign in with a code.")
    if not user.is_active:
        raise ValueError(f"{user.name} can’t sign in right now.")
    return user


PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex"><title>Sign in</title>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Roboto,system-ui,sans-serif;
background:#111;color:#e1e1e1;padding:16px;box-sizing:border-box}}main{{max-width:360px;width:100%;text-align:center}}
h1{{font-size:22px;font-weight:400}}p{{color:#9b9b9b;line-height:1.5}}
button{{width:100%;font:inherit;font-weight:500;border:0;border-radius:8px;padding:14px;background:#03a9f4;color:#fff;cursor:pointer}}
button:disabled{{opacity:.6}}.err{{color:#ef5350;min-height:24px}}</style></head>
<body><main>{body}</main></body></html>"""

CONFIRM = """<h1>Sign in as {name}</h1><p>This signs this browser in to Home Assistant as {name}.</p>
<button id="go">Sign in</button><p class="err" id="err" role="alert"></p>
<script>
document.getElementById('go').addEventListener('click', async event => {{
  const button = event.currentTarget, error = document.getElementById('err');
  button.disabled = true; error.textContent = '';
  try {{
    const origin = location.protocol + '//' + location.host;
    const reply = await fetch(location.pathname, {{method: 'POST', headers: {{'Content-Type': 'application/json'}},
      body: JSON.stringify({{client_id: origin + '/'}}), credentials: 'omit', cache: 'no-store'}});
    const data = await reply.json();
    if (!reply.ok) throw new Error(data.message || 'Couldn’t sign in.');
    localStorage.setItem('hassTokens', JSON.stringify({{hassUrl: origin, clientId: origin + '/',
      access_token: data.access_token, refresh_token: data.refresh_token, token_type: 'Bearer',
      expires_in: data.expires_in, expires: Date.now() + data.expires_in * 1000}}));
    location.replace('/');
  }} catch (err) {{ error.textContent = err.message; button.disabled = false; }}
}});
</script>"""


def _page(body, status=200):
    return web.Response(text=PAGE.format(body=body), status=status, content_type="text/html",
                        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY"})


def _manager(hass):
    return hass.data.get(f"{DOMAIN}_codes")


class SignInView(HomeAssistantView):
    """The page a sign-in QR code opens. No login: the code itself is the permission."""
    url = PATH + "/{code}"
    name = "api:access_manager:sign_in"
    requires_auth = False

    async def get(self, request, code):
        hass = request.app[KEY_HASS]
        codes = _manager(hass)
        user_id = codes.open(code) if codes else None
        user = await hass.auth.async_get_user(user_id) if user_id else None
        if user is None:
            return _page(f"<h1>Code expired</h1><p>{escape(NOT_VALID)}</p>", 410)
        return _page(CONFIRM.format(name=escape(user.name or "")))

    async def post(self, request, code):
        hass = request.app[KEY_HASS]
        codes = _manager(hass)
        user_id = codes.take(code) if codes else None
        if user_id is None:
            return self.json_message(NOT_VALID, 410)
        try:
            body = await request.json()
        except ValueError:
            body = {}
        client_id = body.get("client_id") if isinstance(body, dict) else None
        parsed = urlparse(client_id or "")
        # The page's own address, as the browser sees it. Proxies and tunnels often reach HA under
        # its internal name, so the browser's Origin header comes first; then HA's own host.
        origin = (request.headers.get("Origin") or f"{request.scheme}://{request.host}").lower()
        if parsed.scheme not in ("http", "https") or parsed.path != "/" or f"{parsed.scheme}://{parsed.netloc}".lower() != origin:
            return self.json_message("Open the code’s link in a browser.", 400)
        try:
            user = await eligible(hass, user_id)
        except ValueError as err:
            return self.json_message(str(err), 403)
        remote = ip_address(request.remote) if request.remote else None
        if user.local_only and (remote is None or not is_local(remote)):
            return self.json_message(f"{user.name} can only sign in from the home network.", 403)
        credential = next(iter(user.credentials), None)
        refresh = await hass.auth.async_create_refresh_token(user, client_id, credential=credential)
        access = hass.auth.async_create_access_token(refresh, request.remote)
        history = hass.data.get(f"{DOMAIN}_history")
        if history is not None:
            history.add(user.name, f"{user.name} signed in with a QR code")
        _LOGGER.info("Access Manager: %s signed in with a sign-in code", user.name)
        return web.Response(text=json.dumps({
            "access_token": access, "refresh_token": refresh.token, "token_type": "Bearer",
            "expires_in": int(refresh.access_token_expiration.total_seconds())}),
            content_type="application/json", headers={"Cache-Control": "no-store"})
