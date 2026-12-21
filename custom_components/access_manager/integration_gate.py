"""Other integrations (custom ones, such as those installed from HACS): an allow list per role.

A custom integration can add websocket commands and REST endpoints that any signed-in user may
call, and a frontend script that draws buttons for every user (an "Edit sidebar" pencil, say).
HA only checks entity permissions, so for members those commands would be open by default.

For members, every websocket command and signed-in REST endpoint that belongs to a custom
integration is refused unless the role turns that integration on. One the role doesn't list,
including one installed later, is off. Home Assistant's own commands are never refused here
(guards.py and the rest filter those), and neither are Access's own. Admins and users without a
role always go through.

Frontend scripts are files the browser loads; they can't be withheld per user. Without their
commands, though, they get nothing from the server: Easy Sidebar Pro, for example, draws its
edit pencil only once its own `subscribe` command answers. Whatever such a script does through
Home Assistant's own commands is checked like anything else the member does.

Each integration is Off, Show only or On for a role. Show only lets members read: commands
whose whole action is a listed read (`<domain>/subscribe`, `<domain>/get_layout`,
`<domain>/list`...; see READ) and GET requests to its endpoints. Any other command is refused,
even one that starts like a read, since a name can't show what a custom command does. That
keeps, say, the sidebar layout an admin set for everyone in Easy Sidebar Pro, without its editor.

Which integration a command belongs to: Home Assistant's built-in commands are named after
the built-in integration that owns them (`frontend/...`, `config/...`) or are core commands
without a prefix (`get_states`). A command is a custom integration's when its handler comes
from `custom_components.<domain>`, unless its name is one of Home Assistant's own (another
custom integration may wrap an HA command, as Access does). A command with an unknown prefix
whose handler is from neither is refused too, under its prefix.
"""
import functools
import logging
from pathlib import Path

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.const import EVENT_COMPONENT_LOADED
from homeassistant.core import callback

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
NOT_ALLOWED = "Not available for your role"
# Show only: the action of a command (everything after its integration's name) must be exactly
# one of these, in any letter case: a read verb, or a read verb, "_" and a noun. Anything else is
# taken to change something and refused. Never match by prefix:
# `get_reset` or `list_send` would pass. Add a longer name only as a whole entry.
READ = frozenset({
    "subscribe", "get", "list", "info", "status", "fetch", "read", "view", "search",
    "get_config", "get_info", "get_layout", "get_settings", "get_status"})
READ_METHODS = frozenset({"GET", "HEAD"})


def reads_only(command):
    """Whether a command is classified as a read, e.g. easy_sidebar_pro/subscribe."""
    return "/" in command and command.split("/", 1)[1].lower() in READ


DISPATCH = "websocket_api ActiveConnection.async_handle"
# HA's own command prefixes that aren't a built-in integration's folder name.
CORE_PREFIXES = frozenset({"condition_platforms", "config_entries", "entity", "generic_camera", "integration",
                           "manifest", "trigger_platforms"})
# HA's own commands without a prefix (websocket_api, energy, network, analytics).
CORE_COMMANDS = frozenset({
    "call_service", "dismiss_system_state", "execute_script", "explain_target", "extract_from_target",
    "fire_event", "get_conditions_for_target", "get_config", "get_services", "get_services_for_target",
    "get_states", "get_triggers_for_target", "ping", "render_template", "subscribe_bootstrap_integrations",
    "subscribe_bootstrap_progress", "subscribe_condition", "subscribe_entities", "subscribe_events",
    "subscribe_system_state", "subscribe_trigger", "supported_features", "test_condition", "unsubscribe_events",
    "validate_config", "auth_required", "auth", "result"})


@functools.cache
def _components():
    from homeassistant import components
    return Path(components.__file__).parent


@functools.cache
def builtin_prefix(prefix):
    """Whether `prefix/...` is a name Home Assistant itself uses."""
    return prefix in CORE_PREFIXES or (bool(prefix) and "." not in prefix and (_components() / prefix).is_dir())


def handler_module(handler):
    """The module a handler was written in, looking through partials and decorators."""
    for _ in range(10):
        if isinstance(handler, functools.partial):
            handler = handler.func
            continue
        module = getattr(handler, "__module__", None)
        if module and module != "functools":
            return module
        handler = getattr(handler, "__wrapped__", None) or getattr(handler, "__func__", None)
        if handler is None:
            break
    return ""


def custom_domain(module):
    parts = (module or "").split(".")
    return parts[1] if len(parts) > 1 and parts[0] == "custom_components" else None


def command_owner(command, handler):
    """The custom integration a websocket command belongs to, or None for HA's own and Access's."""
    prefix = command.split("/", 1)[0] if "/" in command else None
    own_name = command in CORE_COMMANDS if prefix is None else builtin_prefix(prefix)
    module = handler_module(handler)
    if module.startswith("homeassistant.") or module == "homeassistant":
        return None
    domain = custom_domain(module)
    if domain == DOMAIN or prefix == DOMAIN or own_name:
        return None  # Access's own, or one of HA's commands that a custom integration wraps.
    return domain or prefix or command


def view_owner(handler):
    """The custom integration behind a REST route that needs a signed-in user, else None."""
    view = None
    for cell in getattr(handler, "__closure__", None) or ():
        try:
            value = cell.cell_contents
        except ValueError:
            continue
        if hasattr(value, "requires_auth") and hasattr(value, "url"):
            view = value
            break
    if view is None or not getattr(view, "requires_auth", False):
        return None
    domain = custom_domain(type(view).__module__)
    return None if domain in (None, DOMAIN) else domain


def integration_name(hass, domain):
    try:
        from homeassistant.loader import async_get_loaded_integration
        return async_get_loaded_integration(hass, domain).name or domain
    except Exception:  # noqa: BLE001  Not loaded (yet), or a prefix that isn't an integration.
        return domain


class IntegrationGate:
    def __init__(self, hass, settings):
        self.hass, self.settings = hass, settings
        self._owners = {}  # command -> (handler, owner): re-registering a command replaces its handler.
        self._routes = []  # (route, original handler)
        self._original = None
        self._unsub = None
        self.core = None  # CoreGate (core_gate.py): HA's own commands that name an entity, for members.

    def owner(self, command, handler):
        cached = self._owners.get(command)
        if cached is not None and cached[0] is handler:
            return cached[1]
        owner = command_owner(command, handler)
        self._owners[command] = (handler, owner)
        return owner

    def refuses(self, user, owner, reading=False):
        """Whether a member's role refuses this integration; `reading`: the request only reads."""
        if owner is None or user is None or user.is_admin:
            return False
        role = self.settings.for_user(user)
        if role is None or owner in role["integrations"]:
            return False
        return not (reading and owner in role["integrations_read"])

    def refuses_command(self, user, command, handlers):
        if user is None or user.is_admin or not isinstance(command, str):
            return False
        entry = handlers.get(command) if isinstance(handlers, dict) else None
        if not entry:
            return False  # HA answers "Unknown command" itself.
        return self.refuses(user, self.owner(command, entry[0]), reads_only(command))

    def catalog(self):
        """Custom integrations a role can turn on: [{"domain", "name", "commands", "routes"}]."""
        found = {}
        handlers = self.hass.data.get(websocket_api.DOMAIN) or {}
        for command, entry in list(handlers.items()):
            if isinstance(entry, tuple) and entry and (owner := self.owner(command, entry[0])):
                found.setdefault(owner, {"commands": 0, "routes": 0})["commands"] += 1
        app = getattr(getattr(self.hass, "http", None), "app", None)
        originals = {id(route): original for route, original in self._routes}
        for resource in (app.router.resources() if app is not None else ()):
            owners = {view_owner(originals.get(id(route)) or getattr(route, "_handler", None)) for route in resource}
            for owner in owners - {None}:  # One per address, whatever its methods.
                found.setdefault(owner, {"commands": 0, "routes": 0})["routes"] += 1
        return sorted(({"domain": domain, "name": integration_name(self.hass, domain), **counts}
                       for domain, counts in found.items()), key=lambda item: item["name"].lower())

    def install(self, patcher):
        """Hook HA's websocket dispatch and wrap custom REST routes. Returns a restore callable."""
        original = getattr(ActiveConnection, "async_handle", None)
        if not callable(original) or "handlers" not in getattr(ActiveConnection, "__slots__", ("handlers",)):
            _LOGGER.warning("Access Manager: %s not found; other integrations left unfiltered", DISPATCH)
            patcher.missing.append(DISPATCH)
        else:
            gate = self

            @functools.wraps(original)
            def async_handle(connection, msg):
                if type(msg) is dict and (gate.refuses_command(connection.user, msg.get("type"), connection.handlers)
                                          or (gate.core is not None and gate.core.refuses(connection.user, msg))):
                    msg_id = msg.get("id")
                    if type(msg_id) is int and msg_id > connection.last_id:
                        connection.send_message(websocket_api.error_message(
                            msg_id, websocket_api.ERR_UNAUTHORIZED, NOT_ALLOWED))
                        connection.last_id = msg_id
                        return None
                return original(connection, msg)
            async_handle.__access_manager__ = True
            self._original = original
            ActiveConnection.async_handle = async_handle
        self.wrap_routes()
        # Integrations loaded later add their own routes: wrap those too.
        self._unsub = self.hass.bus.async_listen(EVENT_COMPONENT_LOADED, self._loaded)
        return self.restore

    @callback
    def _loaded(self, _event=None):
        self.hass.loop.call_soon(self.wrap_routes)

    def wrap_routes(self):
        app = getattr(getattr(self.hass, "http", None), "app", None)
        if app is None:
            return 0
        done = {id(route) for route, _ in self._routes}
        count = 0
        for resource in app.router.resources():
            for route in resource:
                handler = getattr(route, "_handler", None)
                if id(route) in done or handler is None or not (owner := view_owner(handler)):
                    continue
                route._handler = self._route_gate(owner, handler)
                self._routes.append((route, handler))
                count += 1
        return count

    def _route_gate(self, owner, handler):
        async def guarded(request):
            if self.refuses(request.get("hass_user"), owner, getattr(request, "method", None) in READ_METHODS):
                return web.json_response({"message": NOT_ALLOWED}, status=403)
            return await handler(request)
        return guarded

    def restore(self):
        if self._unsub is not None:
            self._unsub()
            self._unsub = None
        if self._original is not None and getattr(ActiveConnection.async_handle, "__access_manager__", False):
            ActiveConnection.async_handle = self._original
        self._original = None
        for route, original in self._routes:
            route._handler = original
        self._routes.clear()
