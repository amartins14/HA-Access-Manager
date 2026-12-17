"""Home Assistant's own commands that name an entity, device or statistic, for members.

HA checks entity permissions in some of its commands (states, services, history, calendars,
timers) but not in others. Without this module a member could, by calling them directly:

- get a live stream of any camera (`camera/stream`, `camera/webrtc/*`);
- read and reorder any to-do list (`todo/item/*`, `shopping_list/*`);
- read any sensor's long-term statistics (`recorder/statistic(s)_during_period`);
- list every Repairs item with its details, Access's own included (they name devices, rooms and
  users), and dismiss them (`repairs/*`);
- read the configuration of a dashboard their role doesn't get (`lovelace/config`);
- look up hidden entities and devices by id (`config/entity_registry/get`, ...), and read the
  names of every floor, label and category.

So for members (users whose role doesn't read every entity), checked in the websocket dispatch
for every command, HA's own and other integrations' alike:

- A command that names an entity (`entity_id`, `entity_ids`) the member can't read is refused,
  including commands a later Home Assistant adds. Commands that change one (WRITES) need Control.
- A command that names a device (`device_id`, `device_ids`) the member can't see is refused.
- Statistics: an entity's statistics need read; statistics that belong to no entity (energy
  imports, `domain:name`) need the Energy page. Lists of statistics are filtered the same way.
- Repairs and statistics maintenance are refused (REFUSED).
- `lovelace/config` of a dashboard the role doesn't get is refused.
- Floor and label lists keep only what the member's own rooms, devices and entities use;
  category lists are empty.
- Actions (`call_service` and REST `/api/services/...`) are an allow list for members. HA checks
  permissions only in entity actions (`light.turn_on`, `todo.add_item`...: it refuses targets
  the user can't control) and in admin-only actions. Every other action is refused for members
  unless it is one of these:
  - `scene.apply` and `scene.create`, with Control of every entity they set (read of those
    they snapshot), and a script's own action (`script.<name>`), with Control of the script;
  - SAFE_ACTIONS, which check permissions themselves (`homeassistant.turn_on`...);
  - dismissing notifications, when the role shows notifications;
  - the shopping list's old actions, with Control of its to-do list;
  - an action of another (custom) integration the role turns fully On;
  - an action the role allows by name (Allowed actions, see actions.py).
  So `shell_command`, `rest_command`, `notify`, `tts.speak`-style broadcasts and the like are
  refused, and so is any non-entity action a later HA or integration adds.

Commands with their own per-entity handling (SKIP) keep it: HA filters states and checks
service calls itself, and guards.py narrows Activity and Search instead of refusing them.
"""
import functools
import json
import logging

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er

from .registry_filter import is_restricted, visible

_LOGGER = logging.getLogger(__name__)
NOT_ALLOWED = "Not available for your role"
SKIP_PREFIXES = ("logbook/", "history/", "access_manager/")
SKIP = frozenset({"subscribe_entities", "get_states", "search/related", "render_template",
                  "unsubscribe_events"})
ENTITY_KEYS = ("entity_id", "entity_ids")
DEVICE_KEYS = ("device_id", "device_ids")
STATISTIC_KEYS = ("statistic_id", "statistic_ids")
# Commands that change the entity they name: Control, not just See.
WRITES = frozenset({"todo/item/move"})
REFUSED = frozenset({"repairs/list_issues", "repairs/get_issue_data", "repairs/ignore_issue",
                     "recorder/validate_statistics", "recorder/update_statistics_issues"})
SHOPPING = "shopping_list/"
SHOPPING_READS = frozenset({"shopping_list/items"})
LOVELACE_CONFIG = "lovelace/config"
ENERGY_PAGE = "energy"
CALL_SERVICE = "call_service"
SERVICES_ROUTE = "/api/services/"
SCRIPT_SERVICES = frozenset({"turn_on", "turn_off", "toggle", "reload"})  # Entity actions, or admin-only.
# Actions that aren't entity actions but check the caller's permissions on what they touch.
SAFE_ACTIONS = frozenset({("homeassistant", "turn_on"), ("homeassistant", "turn_off"),
                          ("homeassistant", "toggle"), ("homeassistant", "update_entity")})
NOTIFICATION_ACTIONS = frozenset({("persistent_notification", "dismiss"), ("persistent_notification", "dismiss_all")})
ENTITY, ADMIN, OTHER = "entity", "admin", "other"


def action_kind(hass, domain, service):
    """ENTITY when HA checks the caller's permissions on its targets, ADMIN when HA refuses
    non-admins, OTHER for any other action, None when there's no such action."""
    from homeassistant.helpers import service as service_helper
    registry = getattr(hass.services, "_services", None)
    found = registry.get(str(domain).lower(), {}).get(str(service).lower()) if isinstance(registry, dict) else None
    if found is None:
        return None
    entity_calls = {getattr(service_helper, name, None) for name in ("entity_service_call", "batched_entity_service_call")}
    admin = getattr(service_helper, "_async_admin_handler", None)
    target = getattr(getattr(found, "job", None), "target", None)
    for _ in range(10):
        if not isinstance(target, functools.partial):
            break
        if target.func in entity_calls - {None}:
            return ENTITY
        if admin is not None and target.func is admin:
            return ADMIN
        target = target.func
    return OTHER


def custom_integration(hass, domain):
    try:
        from homeassistant.loader import async_get_loaded_integration
        return not async_get_loaded_integration(hass, domain).is_built_in
    except Exception:  # noqa: BLE001  Not loaded: not one a role can turn on.
        return False
# Lists filtered per member (wrapped at setup). One HA hadn't registered then is refused instead.
FLOORS, LABELS, CATEGORIES = "config/floor_registry/list", "config/label_registry/list", "config/category_registry/list"
STATISTIC_IDS, STATISTICS_METADATA = "recorder/list_statistic_ids", "recorder/get_statistics_metadata"
FILTERED_LISTS = (FLOORS, LABELS, CATEGORIES, STATISTIC_IDS, STATISTICS_METADATA)


def _ids(value):
    if isinstance(value, str):
        return [value]
    if isinstance(value, (list, tuple)):
        return [item for item in value if isinstance(item, str)]
    return []


def entity_statistic(statistic_id):
    """Statistics of an entity are named by its entity id; others are `domain:name`."""
    return ":" not in statistic_id


class CoreGate:
    def __init__(self, hass, settings):
        self.hass, self.settings = hass, settings
        self.filtered = set()  # FILTERED_LISTS wrapped at setup

    # Decisions -------------------------------------------------------------------------------
    def statistic_allowed(self, user, statistic_id):
        if entity_statistic(statistic_id):
            return user.permissions.check_entity(statistic_id, "read")
        return self.settings.allows_page(user, ENERGY_PAGE)

    def refuses(self, user, msg):
        """Whether a member's websocket message is refused. Never raises: an error refuses."""
        if user is None or user.is_admin:
            return False
        command = msg.get("type")
        if not isinstance(command, str) or command in SKIP or command.startswith(SKIP_PREFIXES):
            return False
        try:
            if not is_restricted(user):
                return False
            return self._refuses(user, command, msg)
        except Exception:  # noqa: BLE001  Fail closed for a restricted member.
            _LOGGER.exception("Access Manager: checking %s failed; refused", command)
            return True

    def refuses_action(self, user, domain, service, data):
        """Whether a member's action sets entities HA wouldn't check (see the module docstring)."""
        if user is None or user.is_admin or not is_restricted(user):
            return False
        data = data if isinstance(data, dict) else {}
        check = user.permissions.check_entity
        if domain == "scene" and service in ("apply", "create"):
            entities = data.get("entities")
            named = list(entities) if isinstance(entities, dict) else _ids(entities)
            snapshot = _ids(data.get("snapshot_entities"))
            if (isinstance(entities, dict) and not all(isinstance(key, str) for key in entities)) or \
                    (entities is not None and not isinstance(entities, (dict, list, str))):
                return True
            return any(not check(entity_id, "control") for entity_id in named) or \
                any(not check(entity_id, "read") for entity_id in snapshot)
        if domain == "script" and isinstance(service, str) and service not in SCRIPT_SERVICES:
            return not check(f"script.{service}", "control")
        if self.settings.for_user(user) is None:  # Not a member: the allow list is for roles.
            return False
        kind = action_kind(self.hass, domain, service)
        if kind != OTHER or (domain, service) in SAFE_ACTIONS:
            return False
        if self.settings.allows_action(user, f"{str(domain).lower()}.{str(service).lower()}"):
            return False  # Allowed by name for the role (actions.py).
        if (domain, service) in NOTIFICATION_ACTIONS:
            return not self.settings.allows(user, "notifications")
        if domain == "shopping_list":
            return not self._controls_shopping_list(user, "control")
        if custom_integration(self.hass, domain) and self.settings.allows_integration(user, domain):
            return False
        return True

    def _controls_shopping_list(self, user, level):
        lists = [entry.entity_id for entry in er.async_get(self.hass).entities.values()
                 if entry.platform == "shopping_list" and entry.domain == "todo"]
        return any(user.permissions.check_entity(entity_id, level) for entity_id in lists)

    def _refuses(self, user, command, msg):
        if command == CALL_SERVICE:
            data = msg.get("service_data")
            return self.refuses_action(user, msg.get("domain"), msg.get("service"), data)
        if command in REFUSED:
            return True
        if command in FILTERED_LISTS and command not in self.filtered:
            return True
        check = user.permissions.check_entity
        level = "control" if command in WRITES else "read"
        if any(not check(entity_id, level) for key in ENTITY_KEYS for entity_id in _ids(msg.get(key))):
            return True
        devices = [device_id for key in DEVICE_KEYS for device_id in _ids(msg.get(key))]
        if devices and not set(devices) <= visible(self.hass, user)[1]:
            return True
        if command.startswith("recorder/") and any(
                not self.statistic_allowed(user, statistic_id)
                for key in STATISTIC_KEYS for statistic_id in _ids(msg.get(key))):
            return True
        if command.startswith(SHOPPING):
            return not self._controls_shopping_list(user, "read" if command in SHOPPING_READS else "control")
        if command == LOVELACE_CONFIG:
            return not self.settings.allows_dashboard(user, msg.get("url_path"))
        return False

    # Filtered lists --------------------------------------------------------------------------
    def _floors(self, user, result):
        area_ids = visible(self.hass, user)[2]
        areas = ar.async_get(self.hass)
        floors = {area.floor_id for area_id in area_ids if (area := areas.async_get_area(area_id)) and area.floor_id}
        return [floor for floor in result or [] if isinstance(floor, dict) and floor.get("floor_id") in floors]

    def _labels(self, user, result):
        entity_ids, device_ids, area_ids = visible(self.hass, user)
        entities, devices, areas = er.async_get(self.hass), dr.async_get(self.hass), ar.async_get(self.hass)
        used = set()
        for entity_id in entity_ids:
            if entry := entities.async_get(entity_id):
                used |= set(entry.labels)
        for device_id in device_ids:
            if device := devices.async_get(device_id):
                used |= set(device.labels)
        for area_id in area_ids:
            if area := areas.async_get_area(area_id):
                used |= set(area.labels)
        return [label for label in result or [] if isinstance(label, dict) and label.get("label_id") in used]

    def _statistics(self, user, result):
        return [item for item in result or [] if isinstance(item, dict) and isinstance(item.get("statistic_id"), str)
                and self.statistic_allowed(user, item["statistic_id"])]

    def transform(self, command, user):
        if command == FLOORS:
            return lambda result: self._floors(user, result)
        if command == LABELS:
            return lambda result: self._labels(user, result)
        if command == CATEGORIES:
            return lambda result: []
        return lambda result: self._statistics(user, result)

    def install(self, patcher):
        """Wrap the lists HA has now. Returns those wrapped."""
        def make(command):
            def wrapper(handler):
                @callback
                def filtered(hass_, connection, msg):
                    if not is_restricted(connection.user):
                        return handler(hass_, connection, msg)
                    return handler(hass_, _Rewritten(connection, msg["id"], self.transform(command, connection.user)), msg)
                return filtered
            return wrapper
        gate = self

        def route_wrapper(handler):
            async def guarded(request):
                match = getattr(request, "match_info", {}) or {}
                user = request.get("hass_user")
                if user is not None and not user.is_admin and is_restricted(user):
                    data = {}
                    if match.get("domain") == "scene":
                        try:
                            data = await request.json() if getattr(request, "body_exists", True) else {}
                        except ValueError:
                            data = {}
                    if gate.refuses_action(user, match.get("domain"), match.get("service"), data):
                        return web.json_response({"message": NOT_ALLOWED}, status=403)
                return await handler(request)
            return guarded
        patcher.wrap_route(SERVICES_ROUTE, route_wrapper)
        present = patcher.commands()
        for command in FILTERED_LISTS:
            if command in present and patcher.wrap(command, make(command)):
                self.filtered.add(command)
        return sorted(self.filtered)


class _Rewritten:
    """Connection proxy: the handler's result for `msg_id` goes through `transform` first,
    whether it's sent with send_result or as a prebuilt message (recorder sends bytes)."""
    def __init__(self, connection, msg_id, transform):
        self._connection, self._id, self._transform = connection, msg_id, transform

    def send_result(self, msg_id, result=None):
        self._connection.send_result(msg_id, self._transform(result) if msg_id == self._id else result)

    def send_message(self, message):
        if isinstance(message, (bytes, str)):
            try:
                parsed = json.loads(message)
            except ValueError:
                parsed = None
            if isinstance(parsed, dict):
                message = parsed
        if isinstance(message, dict) and message.get("id") == self._id and message.get("type") == "result":
            if message.get("success"):
                self._connection.send_result(self._id, self._transform(message.get("result")))
            else:
                self._connection.send_message(message)
            return
        if isinstance(message, (bytes, str)):  # Not parseable and not ours to filter: refuse to pass it on.
            self._connection.send_error(self._id, websocket_api.ERR_UNKNOWN_ERROR, "List unavailable")
            return
        self._connection.send_message(message)

    def __getattr__(self, name):
        return getattr(self._connection, name)
