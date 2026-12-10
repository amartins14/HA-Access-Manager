"""Per-role pages, Activity filtering and notification hiding.

- Pages: `get_panels` is an allow list: a page a role doesn't get, or a panel with no sidebar
  entry that Access doesn't know, is removed (so the app has no route to it, even by URL), and
  the backend commands that page reads are refused for that role.
- Activity: HA's logbook does not check entity permissions. Restricted users only get
  events for entities they can read.
- Notifications: HA's persistent notifications are global; a role can hide them entirely.
- Profile page: the page itself is removed like any other page; of its parts, those that change
  something (name and picture, password, two-step verification, signed-in devices, tokens,
  sidebar layout, language) are refused when off. The rest are hidden by popup.js.
- Templates and target lookups: HA lets any user render a template or test a condition, and
  both read every entity's state, not just the user's; target lookups list a room's devices
  and entities. Restricted users are refused these (a dashboard's template cards then show an
  error for them instead of hidden states), except templates that only use the variables the
  card sent, such as "Welcome {{ user }}" (safe_template.py).
Admins and users without a manager role always go to HA's original handlers.
"""
import logging

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.core import callback

from . import assist_filter
from .const import PANEL_URL
from .registry_filter import is_restricted, visible
from .safe_template import only_variables
from .settings import PROFILE

_LOGGER = logging.getLogger(__name__)

# Backend data behind each page. History and Activity data also feed device popups, so they
# follow the role's device-data switches; Media and Energy follow their page switch.
PAGE_COMMANDS = {
    "logbook": ("logbook/",),
    "history": ("history/",),
    "media-browser": ("media_source/",),
    "energy": ("energy/",),
}
DATA_FLAG = {"history": "history_data", "logbook": "activity_data"}
PAGE_ROUTES = {"history": "/api/history"}
# Dashboard-menu features a role can switch off, with the backend they use. When Assist is on,
# it only sees the member's own devices (assist_filter.py).
FLAG_COMMANDS = {
    "assist": ("conversation/process", "conversation/prepare", "assist_pipeline/run"),
    "search": ("search/related",),
}
FLAG_ROUTES = {"assist": "/api/conversation/process"}
ENTITY_RESULTS = {"entity", "automation", "script", "scene", "group", "person"}
LOGBOOK_ROUTE = "/api/logbook"  # REST logbook is unfiltered and unused by the app: refused for restricted users.
EVENTS_ROUTE = "/api/events"  # Lists every event type (so installed integrations) to any user: same.
TITLES = {"home": "Overview", "lovelace": "Default dashboard", "logbook": "Activity", "history": "History",
          "media-browser": "Media", "map": "Map", "energy": "Energy", "todo": "To-do lists", "calendar": "Calendar"}
# HA's own routes without a sidebar entry that the app needs to work (an unknown address, and
# the my.home-assistant.io redirect). The only panels outside the page list a role always keeps.
APP_ROUTES = frozenset({"notfound", "_my_redirect"})
NOT_ALLOWED = "Not available for your role"
# Commands that read any entity regardless of permissions: refused for restricted users.
# The first must exist; the others are newer and wrapped only when HA has them.
UNFILTERED = ("render_template",)
# Profile page parts and the commands behind them (wrapped only when HA has them).
PROFILE_COMMANDS = {
    "edit_profile": ("person/update_own_profile",),
    "password": ("config/auth_provider/homeassistant/change_password",),
    "mfa": ("auth/setup_mfa", "auth/depose_mfa"),
    "sessions": ("auth/delete_refresh_token", "auth/delete_all_refresh_tokens", "auth/refresh_token_set_expiry"),
    "tokens": ("auth/long_lived_access_token",),
}
LONG_LIVED = "long_lived_access_token"
# Frontend user data a part saves: refused when every part that saves it is off.
USER_DATA_PARTS = {"sidebar": ("sidebar",), "language": ("language", "region")}
UNFILTERED_OPTIONAL = ("subscribe_condition", "extract_from_target", "get_triggers_for_target",
                       "get_conditions_for_target", "get_services_for_target")


def page_catalog(hass):
    """Sidebar pages a non-admin can normally open: the only panels a role can turn off.

    Panels without a title (HA's internal routes such as `notfound`, `app`, `_my_redirect`)
    are never listed and never removed, since the app needs them to work.
    """
    panels = hass.data.get("frontend_panels") or {}
    overrides = hass.data.get("frontend_panels_config") or {}
    pages = []
    for url_path, panel in panels.items():
        override = overrides.get(url_path) or {}
        if override.get("require_admin", getattr(panel, "require_admin", True)):
            continue
        if url_path in (PROFILE, PANEL_URL):
            continue
        if not (override.get("title") or panel.sidebar_title or url_path in TITLES):
            continue
        title = override.get("title") or TITLES.get(url_path) or panel.sidebar_title or url_path
        pages.append({"url_path": url_path, "title": title,
                      "icon": override.get("icon") or panel.sidebar_icon})
    return sorted(pages, key=lambda page: (page["url_path"] != "home", page["title"].lower()))


class _FilteredPanels:
    """Connection proxy that drops panels from HA's own get_panels reply."""
    def __init__(self, connection, allowed):
        self._connection, self._allowed = connection, allowed

    def send_message(self, message):
        if isinstance(message, dict) and isinstance(message.get("result"), dict):
            message = {**message, "result": {key: value for key, value in message["result"].items()
                                             if self._allowed(key)}}
        self._connection.send_message(message)

    def __getattr__(self, name):
        return getattr(self._connection, name)


class _Captured:
    """Connection proxy that hands a handler's send_result to a filter first."""
    def __init__(self, connection, transform):
        self._connection, self._transform = connection, transform

    def send_result(self, msg_id, result=None):
        self._connection.send_result(msg_id, self._transform(result))

    def __getattr__(self, name):
        return getattr(self._connection, name)


def _related_filter(hass, user, msg):
    """search/related has no permission check: keep only what the user may know exists.

    Returns None when the searched item itself is hidden (nothing is returned then).
    """
    entity_ids, device_ids, area_ids = visible(hass, user)
    check = user.permissions.check_entity
    item_type, item_id = str(msg.get("item_type")), msg.get("item_id")
    item_type = item_type.rsplit(".", 1)[-1].lower()  # ItemType enum or plain string
    if (item_type in ENTITY_RESULTS and not check(item_id, "read")) or \
            (item_type == "device" and item_id not in device_ids) or \
            (item_type == "area" and item_id not in area_ids):
        return None

    def transform(result):
        kept = {}
        for kind, ids in (result or {}).items():
            kind = str(kind).rsplit(".", 1)[-1].lower()
            if kind in ENTITY_RESULTS:
                ids = [i for i in ids if check(i, "read")]
            elif kind == "device":
                ids = [i for i in ids if i in device_ids]
            elif kind == "area":
                ids = [i for i in ids if i in area_ids]
            else:  # integrations, config entries, blueprints, floors, labels: not for restricted users
                continue
            if ids:
                kept[kind] = ids
        return kept
    return transform


def _logbook_request(hass, user, msg):
    """Return msg limited to readable entities/devices, or None when nothing is readable."""
    check = user.permissions.check_entity
    entity_ids, device_ids = msg.get("entity_ids"), msg.get("device_ids")
    if entity_ids is None and device_ids is None:
        entity_ids = sorted(e for e in hass.states.async_entity_ids() if check(e, "read"))
    else:
        if entity_ids is not None:
            entity_ids = [e for e in entity_ids if check(e, "read")]
        if device_ids is not None:
            allowed_devices = visible(hass, user)[1]
            device_ids = [d for d in device_ids if d in allowed_devices]
    if not entity_ids and not device_ids:
        return None
    request = {key: value for key, value in msg.items() if key not in ("entity_ids", "device_ids")}
    if entity_ids:
        request["entity_ids"] = entity_ids
    if device_ids:
        request["device_ids"] = device_ids
    return request


def install(patcher, settings):
    hass = patcher.hass

    def panels_wrapper(handler):
        @callback
        def get_panels(hass_, connection, msg):
            role = settings.for_user(connection.user)
            if role is None:
                return handler(hass_, connection, msg)
            user = connection.user
            # Once a role has a page list, it is an allow list: a page the role keeps, HA's own
            # routes, and admin-only panels (HA itself leaves those out for non-admins). A panel
            # with no sidebar title that an integration adds is none of these, so it is off too.
            # A role saved before pages were an allow list (None) keeps every page until pinned at start-up.
            pages = {page["url_path"] for page in page_catalog(hass)} | {PROFILE}
            panels = hass.data.get("frontend_panels") or {}
            overrides = hass.data.get("frontend_panels_config") or {}

            def admin_only(key):
                panel = panels.get(key)
                return (overrides.get(key) or {}).get("require_admin", getattr(panel, "require_admin", False))

            def allowed(key):
                if key in pages:
                    return settings.allows_page(user, key)
                return role["pages"] is None or key in APP_ROUTES or admin_only(key)
            return handler(hass_, _FilteredPanels(connection, allowed), msg)
        return get_panels

    def gate(page, command):
        def wrapper(handler):
            @callback
            def guarded(hass_, connection, msg):
                user = connection.user
                allowed = (settings.allows(user, DATA_FLAG[page]) if page in DATA_FLAG
                           else settings.allows_page(user, page))
                if not allowed:
                    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                    return None
                if page == "logbook" and command in ("logbook/get_events", "logbook/event_stream") \
                        and is_restricted(user):
                    request = _logbook_request(hass, user, msg)
                    if request is None:
                        if command == "logbook/get_events":
                            connection.send_result(msg["id"], [])
                        else:
                            connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                        return None
                    return handler(hass_, connection, request)
                return handler(hass_, connection, msg)
            return guarded
        return wrapper

    def notifications_wrapper(command, handler):
        @callback
        def notifications(hass_, connection, msg):
            role = settings.for_user(connection.user)
            if role is None or role["notifications"]:
                return handler(hass_, connection, msg)
            if command == "persistent_notification/get":
                connection.send_result(msg["id"], [])
            else:
                connection.subscriptions[msg["id"]] = lambda: None
                connection.send_result(msg["id"])
                connection.send_message(websocket_api.event_message(
                    msg["id"], {"type": "current", "notifications": {}}))
            return None
        return notifications

    def route_gate(allowed):
        def wrapper(handler):
            async def guarded(request):
                if not allowed(request.get("hass_user")):
                    return web.json_response({"message": NOT_ALLOWED}, status=403)
                return await handler(request)
            return guarded
        return wrapper

    wrapped = ["get_panels"] if patcher.wrap("get_panels", panels_wrapper) else []
    for page, prefixes in PAGE_COMMANDS.items():
        for prefix in prefixes:
            for command in [c for c in list(patcher.commands()) if c.startswith(prefix)]:
                if patcher.wrap(command, gate(page, command)):
                    wrapped.append(command)
    for command in ("persistent_notification/subscribe", "persistent_notification/get"):
        if patcher.wrap(command, lambda handler, command=command: notifications_wrapper(command, handler)):
            wrapped.append(command)
    for route in (LOGBOOK_ROUTE, EVENTS_ROUTE):
        patcher.wrap_route(route, route_gate(lambda user: not is_restricted(user)))
    for page, route in PAGE_ROUTES.items():
        patcher.wrap_route(route, route_gate(lambda user, page=page: settings.allows(user, DATA_FLAG[page])))

    def flag_gate(flag, command):
        def wrapper(handler):
            @callback
            def guarded(hass_, connection, msg):
                user = connection.user
                if not settings.allows(user, flag):
                    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                    return None
                if command == "search/related" and is_restricted(user):
                    transform = _related_filter(hass, user, msg)
                    if transform is None:
                        connection.send_result(msg["id"], {})
                        return None
                    return handler(hass_, _Captured(connection, transform), msg)
                if flag == "assist":
                    return assist_filter.as_user(user, lambda: handler(hass_, connection, msg))
                return handler(hass_, connection, msg)
            return guarded
        return wrapper

    def assist_route(handler):
        async def guarded(request):
            user = request.get("hass_user")
            if not settings.allows(user, "assist"):
                return web.json_response({"message": NOT_ALLOWED}, status=403)
            return await assist_filter.as_user_async(user, lambda: handler(request))
        return guarded

    for flag, commands in FLAG_COMMANDS.items():
        for command in commands:
            if patcher.wrap(command, flag_gate(flag, command)):
                wrapped.append(command)
    for flag, route in FLAG_ROUTES.items():
        patcher.wrap_route(route, assist_route if flag == "assist" else
                           route_gate(lambda user, flag=flag: settings.allows(user, flag)))

    def unfiltered_gate(handler):
        @callback
        def guarded(hass_, connection, msg):
            if is_restricted(connection.user) and not (
                    msg.get("type") == "render_template" and only_variables(msg.get("template"), msg.get("variables"))):
                connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                return None
            return handler(hass_, connection, msg)
        return guarded

    def profile_gate(part, command):
        def wrapper(handler):
            @callback
            def guarded(hass_, connection, msg):
                user = connection.user
                needed = part
                if command == "auth/delete_refresh_token":
                    # Deleting one of their long-lived tokens belongs to the tokens part.
                    token = hass.auth.async_get_refresh_token(msg.get("refresh_token_id") or "")
                    if token is not None and token.token_type == LONG_LIVED:
                        needed = "tokens"
                if not settings.allows_profile(user, needed):
                    connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                    return None
                return handler(hass_, connection, msg)
            return guarded
        return wrapper

    def user_data_gate(handler):
        @callback
        def guarded(hass_, connection, msg):
            parts = USER_DATA_PARTS.get(msg.get("key"))
            if parts and not any(settings.allows_profile(connection.user, part) for part in parts):
                connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED)
                return None
            return handler(hass_, connection, msg)
        return guarded

    present = patcher.commands()
    for part, commands in PROFILE_COMMANDS.items():
        for command in commands:
            if command in present and patcher.wrap(command, profile_gate(part, command)):
                wrapped.append(command)
    if "frontend/set_user_data" in present and patcher.wrap("frontend/set_user_data", user_data_gate):
        wrapped.append("frontend/set_user_data")
    for command in UNFILTERED + tuple(c for c in UNFILTERED_OPTIONAL if c in present):
        if patcher.wrap(command, unfiltered_gate):
            wrapped.append(command)
    return wrapped
