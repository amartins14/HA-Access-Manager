"""Access Manager: per-user room/device access using Home Assistant's own permission engine.

HA enforces the roles (state filtering and service-call checks). This integration only
edits them and shows an admin panel. Disabling or removing it leaves existing roles in force,
so guests never gain access because the manager is off.
Disabling does undo the extra filtering (names, pages, history, Activity, popups, dashboard menu,
notifications).
"""
import logging
from pathlib import Path

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import __version__ as HA_VERSION
from homeassistant.core import callback
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers.storage import UnsupportedStorageVersionError
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers import config_validation as cv, floor_registry as fr
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.start import async_at_started

from . import compat
from .auth_bridge import AuthBridge, Incompatible
from .const import DOMAIN, PANEL_URL, VERSION
from . import assist_filter, guards, limit_guard, registry_filter, uninstall
from .migrations import MigrationError
from .integration_gate import IntegrationGate
from .core_gate import CoreGate
from .history import HistoryLog, describe_belongs, describe_role_change, describe_user_change
from .limits import clean_limits
from .sign_in import PATH as SIGN_IN_PATH, OPEN_SECONDS, SignInCodes, SignInView, eligible
from .settings import FLAGS, NEW_ROLE_FLAGS, PROFILE_PARTS, RoleSettings
from .ws_patch import CommandPatcher
from .grants import RoleCompiler, entity_index
from .roles import FULL_ACCESS, resolve, validate_grants, validate_overrides
from .users import KEEP, UserManager
from .access_window import clean_duration
from .actions import all_actions, catalog as actions_catalog

ASSETS = "/access-manager-assets"
POPUP_JS = f"{ASSETS}/popup.js?v={VERSION}"
ISSUE = "untested_ha_version"
_LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)  # Set up from the UI only.


def _report_compatibility(hass, result):
    """Warn in the log and in Settings → System → Repairs when HA isn't a tested version or
    expected parts of HA were not found; clear the warning when everything matches."""
    hass.data[f"{DOMAIN}_compat"] = {**result, "message": compat.describe(result)}
    if result["ok"]:
        ir.async_delete_issue(hass, DOMAIN, ISSUE)
        return
    _LOGGER.warning("Access Manager: %s", compat.describe(result))
    ir.async_create_issue(
        hass, DOMAIN, ISSUE, is_fixable=False, is_persistent=False,
        severity=ir.IssueSeverity.ERROR if result["status"] == "older" else ir.IssueSeverity.WARNING,
        translation_key=ISSUE, translation_placeholders={"details": compat.describe(result)})


async def async_setup(hass, config):
    await hass.http.async_register_static_paths([
        StaticPathConfig(ASSETS, str(Path(__file__).parent / "frontend"), False)
    ])
    for handler in (ws_state, ws_save_role, ws_delete_role, ws_assign, ws_hide_user, ws_my_access,
                    ws_save_user, ws_delete_user, ws_rename_shared, ws_my_password, ws_set_my_password, ws_set_default_role,
                    ws_extend_user, ws_preview_role, ws_sign_in_code, ws_uninstall):
        websocket_api.async_register_command(hass, handler)
    hass.http.register_view(SignInView())  # Answers "expired" while Access is disabled.
    return True


async def async_setup_entry(hass, entry):
    try:
        bridge = AuthBridge(hass)
    except Incompatible as err:
        _report_compatibility(hass, {**compat.check(HA_VERSION), "ok": False})
        raise ConfigEntryError(f"{err} Existing roles stay enforced; update Access Manager.") from err
    ir.async_delete_issue(hass, DOMAIN, uninstall.LEFT_ISSUE)  # Added back: roles can be edited again.
    settings = RoleSettings(hass)
    history = HistoryLog(hass)
    try:
        # Access's own files first, before anything changes: one it can't read stops setup.
        await settings.load()
        await history.load()
    except (MigrationError, UnsupportedStorageVersionError) as err:
        raise ConfigEntryError(f"Access Manager can't read its saved data ({err}). Existing roles stay "
                               "enforced; install the Access Manager version that saved it, or newer.") from err
    # Rooms, devices and entities become an explicit entity list in HA: convert older roles once,
    # then rebuild, which also picks up devices added while Access was off.
    compiler = RoleCompiler(hass, bridge, settings)
    await compiler.migrate()
    await compiler.rebuild()
    entry.async_on_unload(compiler.stop)
    users = UserManager(hass, bridge, settings)
    users.history = history
    try:
        await users.load()  # Applies access windows that started or ended while HA was off.
    except (MigrationError, UnsupportedStorageVersionError) as err:
        users.stop()
        raise ConfigEntryError(f"Access Manager can't read its saved users ({err}). Existing roles stay "
                               "enforced; install the Access Manager version that saved it, or newer.") from err
    entry.async_on_unload(users.stop)
    hass.data[DOMAIN] = bridge
    hass.data[f"{DOMAIN}_settings"] = settings
    hass.data[f"{DOMAIN}_users"] = users
    hass.data[f"{DOMAIN}_compiler"] = compiler
    hass.data[f"{DOMAIN}_history"] = history
    hass.data[f"{DOMAIN}_codes"] = SignInCodes()
    # HA only filters states and service calls. Also hide names of unreadable rooms/devices,
    # filter Activity, and apply each role's pages and notification setting.
    patcher = CommandPatcher(hass)
    entry.async_on_unload(patcher.restore)
    registry_filter.install(patcher)
    guards.install(patcher, settings)
    entry.async_on_unload(limit_guard.install(patcher, settings))
    entry.async_on_unload(assist_filter.install(patcher))
    # Other (custom) integrations' commands and REST endpoints: an allow list per role.
    gate = IntegrationGate(hass, settings)
    # HA's own commands that name an entity, device or statistic, in the same dispatch hook.
    gate.core = CoreGate(hass, settings)
    gate.core.install(patcher)
    entry.async_on_unload(gate.install(patcher))
    hass.data[f"{DOMAIN}_gate"] = gate
    _report_compatibility(hass, compat.check(HA_VERSION, patcher.missing))

    # Pages are an allow list: roles saved as "every page" before that get today's pages, once
    # HA has started (when integrations have added theirs), so pages added later start off.
    async def pin_pages(_hass=None):
        await settings.pin_pages([page["url_path"] for page in guards.page_catalog(hass)])
    entry.async_on_unload(async_at_started(hass, pin_pages))

    # A device added, moved or removed changes which entities a room setting covers: rebuild.
    for event in (dr.EVENT_DEVICE_REGISTRY_UPDATED, er.EVENT_ENTITY_REGISTRY_UPDATED, ar.EVENT_AREA_REGISTRY_UPDATED):
        entry.async_on_unload(hass.bus.async_listen(event, compiler.schedule))

    await panel_custom.async_register_panel(
        hass=hass, webcomponent_name="access-manager-panel", frontend_url_path=PANEL_URL,
        sidebar_title="Access", sidebar_icon="mdi:shield-account",
        module_url=f"{ASSETS}/panel.js?v={VERSION}", require_admin=True, config={"version": VERSION})
    # Hides history/activity parts of device popups per role (presentation; data is gated above).
    frontend.add_extra_js_url(hass, POPUP_JS)
    return True


async def async_unload_entry(hass, entry):
    frontend.remove_extra_js_url(hass, POPUP_JS)
    frontend.async_remove_panel(hass, PANEL_URL)
    hass.data.pop(DOMAIN, None)
    hass.data.pop(f"{DOMAIN}_settings", None)
    hass.data.pop(f"{DOMAIN}_users", None)
    hass.data.pop(f"{DOMAIN}_compiler", None)
    hass.data.pop(f"{DOMAIN}_compat", None)
    hass.data.pop(f"{DOMAIN}_history", None)
    hass.data.pop(f"{DOMAIN}_codes", None)
    hass.data.pop(f"{DOMAIN}_gate", None)
    ir.async_delete_issue(hass, DOMAIN, ISSUE)
    return True


async def async_remove_entry(hass, entry):
    """Removed without the panel's Remove: roles stay in force (never unlocks anyone), and
    Repairs names who is still limited by one."""
    try:
        bridge = AuthBridge(hass)
    except Incompatible:
        return
    await uninstall.report_left(hass, bridge)


def _bridge(hass):
    bridge = hass.data.get(DOMAIN)
    if bridge is None:
        raise ValueError("Access Manager is disabled.")
    return bridge


def _catalog(hass):
    areas = ar.async_get(hass)
    devices = dr.async_get(hass)
    entities = er.async_get(hass)
    effective = getattr(dr, "async_get_effective_area_id", None)

    def device_area(device_id):
        device = devices.async_get(device_id) if device_id else None
        if device is None:
            return None
        return effective(hass, device) if effective else device.area_id

    rows = {}
    for entry in entities.entities.values():
        if entry.disabled_by:
            continue
        state = hass.states.get(entry.entity_id)
        rows[entry.entity_id] = {
            "entity_id": entry.entity_id,
            "name": (state and state.name) or entry.name or entry.original_name or entry.entity_id,
            "device_id": entry.device_id,
            "area_id": entry.area_id or device_area(entry.device_id),
        }
    for state in hass.states.async_all():
        rows.setdefault(state.entity_id, {"entity_id": state.entity_id, "name": state.name, "device_id": None, "area_id": None})
    counts, device_entities = {}, {}
    for row in rows.values():
        counts[row["area_id"]] = counts.get(row["area_id"], 0) + 1
        if row["device_id"]:
            device_entities.setdefault(row["device_id"], []).append(row)
    listed = []
    for device_id, members in device_entities.items():
        device = devices.async_get(device_id)
        if device is None:
            continue
        listed.append({"id": device_id, "name": device.name_by_user or device.name or members[0]["name"],
                       "area_id": device_area(device_id), "count": len(members)})
    return {
        "areas": sorted(({"id": area.id, "name": area.name, "count": counts.get(area.id, 0),
                          "floor_id": area.floor_id, "icon": area.icon}
                         for area in areas.async_list_areas()), key=lambda a: a["name"].lower()),
        # Floors in HA's own order (by level), to group rooms in the role editor.
        "floors": [{"id": floor.floor_id, "name": floor.name, "icon": floor.icon}
                   for floor in fr.async_get(hass).async_list_floors()],
        "devices": sorted(listed, key=lambda d: d["name"].lower()),
        "entities": sorted(rows.values(), key=lambda e: e["entity_id"]),
    }


def _integrations(hass, roles):
    """Other integrations a role can turn on: those installed now, and any a role still lists."""
    gate = hass.data.get(f"{DOMAIN}_gate")
    found = gate.catalog() if gate else []
    known = {item["domain"] for item in found}
    listed = sorted({domain for role in roles for key in ("integrations", "integrations_read")
                     for domain in role.get(key) or ()} - known)
    return found + [{"domain": domain, "name": domain, "commands": 0, "routes": 0, "missing": True} for domain in listed]


def _error(connection, msg, err):
    connection.send_error(msg["id"], "access_manager_error", str(err))


def _log(hass, connection, text, changes=None):
    history = hass.data.get(f"{DOMAIN}_history")
    if history is not None:
        history.add(connection.user.name, text, changes)


def _role_name(hass, role_id):
    if role_id == FULL_ACCESS:
        return "HA Default"
    try:
        return _bridge(hass).role(role_id).name or role_id
    except ValueError:
        return {"mixed": "several groups", "none": "No group"}.get(role_id, role_id)


def _role_snapshot(hass, role_id):
    """A role as the history compares it, or None when it doesn't exist."""
    role = next((r for r in _bridge(hass).roles() if r["id"] == role_id), None) if role_id else None
    if role is None:
        return None
    settings = hass.data[f"{DOMAIN}_settings"]
    return {"name": role["name"], "grants": settings.grants(role_id), "settings": settings.get(role_id)}


async def _user_row(hass, connection, user_id):
    if not user_id:
        return None
    rows = await hass.data[f"{DOMAIN}_users"].users(connection.user.id)
    return next((row for row in rows if row["id"] == user_id), None)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/state"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_state(hass, connection, msg):
    try:
        bridge = _bridge(hass)
        settings = hass.data[f"{DOMAIN}_settings"]
        await hass.data[f"{DOMAIN}_users"].refresh_temporary()  # Drop users who changed theirs since.
        roles = [{**role, "devices": {}, **(settings.grants(role["id"]) or {}), **settings.get(role["id"])}
                 for role in bridge.roles()]
        connection.send_result(msg["id"], {
            "version": VERSION, "full_access": FULL_ACCESS, **_catalog(hass),
            "pages": guards.page_catalog(hass), "roles": roles,
            "integrations": _integrations(hass, roles),
            "actions": await actions_catalog(hass, roles), "all_actions": all_actions(hass),
            "users": await hass.data[f"{DOMAIN}_users"].users(connection.user.id),
            **hass.data[f"{DOMAIN}_users"].people_catalog(),
            "hidden_users": settings.hidden_users, "compat": hass.data.get(f"{DOMAIN}_compat"),
            "default_role": settings.default_role or FULL_ACCESS,
            "history": hass.data[f"{DOMAIN}_history"].entries(),
            "temperature_unit": hass.config.units.temperature_unit,
        })
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/save_role", vol.Optional("role_id"): vol.Any(None, str),
    vol.Required("name"): str, vol.Required("areas"): dict, vol.Required("entities"): dict,
    vol.Optional("devices", default={}): dict,
    vol.Optional("pages"): vol.Any(None, [str]),
    vol.Optional("profile"): vol.Any(None, [vol.In(PROFILE_PARTS)]),
    # Fail-closed: a flag left out is on only if a brand-new role starts with it (settings.NEW_ROLE_FLAGS).
    **{vol.Optional(flag, default=flag in NEW_ROLE_FLAGS): bool for flag in FLAGS},
    vol.Optional("default_duration"): vol.Any(None, int),
    vol.Optional("local_only"): bool,
    vol.Optional("limits"): vol.Any(None, dict),
    vol.Optional("integrations"): vol.Any(None, [str]),
    vol.Optional("integrations_read"): vol.Any(None, [str]),
    vol.Optional("actions"): vol.Any(None, [str]),
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_save_role(hass, connection, msg):
    try:
        bridge = _bridge(hass)
        duration = clean_duration(msg.get("default_duration"))
        limits = clean_limits(msg.get("limits"))
        before = _role_snapshot(hass, msg.get("role_id"))
        catalog = _catalog(hass)
        settings = hass.data[f"{DOMAIN}_settings"]
        previous = {"areas": {}, "devices": {}, "entities": {}}
        if msg.get("role_id"):
            current = next((r for r in bridge.roles() if r["id"] == msg["role_id"]), None)
            if current:
                previous = settings.grants(current["id"]) or {**previous, "areas": current["areas"], "entities": current["entities"]}
        # Settings that already exist may point at since-removed rooms/devices/entities; keep them valid.
        grants = {
            "areas": validate_grants(msg["areas"], {a["id"] for a in catalog["areas"]} | set(previous["areas"]), "areas"),
            "devices": validate_overrides(msg["devices"], {d["id"] for d in catalog["devices"]} | set(previous["devices"]), "devices"),
            "entities": validate_overrides(msg["entities"], {e["entity_id"] for e in catalog["entities"]} | set(previous["entities"]), "entities"),
        }
        policy = hass.data[f"{DOMAIN}_compiler"].policy(grants)
        role_id = await bridge.save_role(msg.get("role_id"), msg["name"], policy=policy)
        await settings.set_grants(role_id, grants)
        # What the message leaves out stays as it is: the role's stored settings, or for a new or
        # never-saved role what it starts with (no pages, NEW_ROLE_PROFILE, not local only).
        stored = settings.get(role_id)
        # Always an explicit list, so pages an integration adds later start off for the role.
        pages = stored["pages"] if msg.get("pages") is None else msg["pages"]
        profile = stored["profile"] if msg.get("profile") is None else msg["profile"]
        # Other integrations: kept as they are when an older panel (still open) doesn't send them.
        integrations = msg["integrations"] if "integrations" in msg else stored["integrations"]
        integrations_read = msg["integrations_read"] if "integrations_read" in msg else stored["integrations_read"]
        actions = msg["actions"] if "actions" in msg else stored["actions"]
        await settings.set(
            role_id, pages, msg["notifications"], msg["history_data"], msg["activity_data"],
            assist=msg["assist"], search=msg["search"], edit_dashboard=msg["edit_dashboard"],
            default_duration=duration, local_only=msg.get("local_only", stored["local_only"]),
            limits=limits, profile=profile,
            integrations=integrations, integrations_read=integrations_read, actions=actions)
        # Members follow the role's "Local network only" right away (and get their own back if it's turned off).
        await hass.data[f"{DOMAIN}_users"].enforce_local_all()
        after = _role_snapshot(hass, role_id)
        if before is None:
            _log(hass, connection, f"Created role {after['name']}")
        elif changes := describe_role_change(before, after):
            _log(hass, connection, f"Changed role {after['name']}", changes)
        connection.send_result(msg["id"], {"role_id": role_id})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/delete_role", vol.Required("role_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_delete_role(hass, connection, msg):
    try:
        name = _role_name(hass, msg["role_id"])
        await _bridge(hass).delete_role(msg["role_id"])
        await hass.data[f"{DOMAIN}_settings"].remove(msg["role_id"])
        _log(hass, connection, f"Deleted role {name}")
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/assign", vol.Required("user_id"): str, vol.Required("role_id"): str,
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_assign(hass, connection, msg):
    try:
        _bridge(hass)
        await hass.data[f"{DOMAIN}_users"].assign(msg["user_id"], msg["role_id"])
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/set_default_role", vol.Required("role_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_default_role(hass, connection, msg):
    """The role new users get, in Access and in Settings → People; HA Default turns it off."""
    try:
        if msg["role_id"] != FULL_ACCESS:
            _bridge(hass).role(msg["role_id"])  # Raises when the role doesn't exist.
        await hass.data[f"{DOMAIN}_settings"].set_default_role(None if msg["role_id"] == FULL_ACCESS else msg["role_id"])
        _log(hass, connection, f"New users now get {_role_name(hass, msg['role_id'])}")
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/hide_user", vol.Required("user_id"): str, vol.Required("hidden"): bool,
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_hide_user(hass, connection, msg):
    """Move a user to or from the panel's Hidden list. Display only: their access doesn't change."""
    try:
        _bridge(hass)
        await hass.data[f"{DOMAIN}_settings"].set_user_hidden(msg["user_id"], msg["hidden"])
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/my_access"})
@callback
def ws_my_access(hass, connection, msg):
    """The caller's own popup settings (any signed-in user); None when no role applies."""
    settings = hass.data.get(f"{DOMAIN}_settings")
    connection.send_result(msg["id"], settings.popup_access(connection.user) if settings else None)


def _users(hass):
    _bridge(hass)
    return hass.data[f"{DOMAIN}_users"]


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/save_user", vol.Optional("user_id"): vol.Any(None, str),
    vol.Required("name"): str, vol.Optional("username"): vol.Any(None, str),
    vol.Optional("password"): vol.Any(None, str), vol.Optional("admin", default=False): bool,
    vol.Optional("local_only", default=False): bool, vol.Optional("enabled", default=True): bool,
    vol.Required("role_id"): str,  # No silent default: leaving it out must not grant everything.
    vol.Optional("starts_at"): vol.Any(None, str), vol.Optional("ends_at"): vol.Any(None, str),
    vol.Optional("require_change", default=False): bool,
    vol.Optional("belongs_to"): vol.Any(None, str), vol.Optional("shared_name"): vol.Any(None, str),
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_save_user(hass, connection, msg):
    """Create (no user_id) or update a user: name, login, admin, local only, role, access window."""
    try:
        before = await _user_row(hass, connection, msg.get("user_id"))
        user_id = await _users(hass).save(
            connection.user, msg.get("user_id"), name=msg["name"], username=msg.get("username") or None,
            password=msg.get("password") or None, admin=msg["admin"], local_only=msg["local_only"],
            enabled=msg["enabled"], role_id=msg["role_id"], starts_at=msg.get("starts_at"),
            ends_at=msg.get("ends_at"), require_change=msg["require_change"],
            belongs_to=msg["belongs_to"] if "belongs_to" in msg else KEEP, shared_name=msg.get("shared_name"))
        after = await _user_row(hass, connection, user_id)
        if before is None:
            _log(hass, connection, f"Created user {after['name']}",
                 ["Administrator" if after["admin"] else f"Role: {_role_name(hass, after['role'])}"]
                 + ([f"Person: {describe_belongs(after)}"] if after.get("belongs_to") else []))
        elif changes := describe_user_change(before, after, lambda role: _role_name(hass, role),
                                             password_reset=bool(msg.get("password"))):
            _log(hass, connection, f"Changed {after['name']}", changes)
        connection.send_result(msg["id"], {"user_id": user_id})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/rename_shared", vol.Required("shared_id"): str, vol.Required("name"): str,
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rename_shared(hass, connection, msg):
    """Rename a shared person (the household's kiosks, say). Display only: no access changes."""
    try:
        old, new = await _users(hass).rename_shared(msg["shared_id"], msg["name"])
        if old != new:
            _log(hass, connection, f"Renamed shared person {old} to {new}")
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/delete_user", vol.Required("user_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_delete_user(hass, connection, msg):
    try:
        before = await _user_row(hass, connection, msg["user_id"])
        await _users(hass).delete(connection.user, msg["user_id"])
        _log(hass, connection, f"Deleted user {before['name'] if before else msg['user_id']}")
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/set_my_password", vol.Required("new_password"): str})
@websocket_api.async_response
async def ws_set_my_password(hass, connection, msg):
    """For a signed-in user who must replace their temporary password: set their own."""
    try:
        await _users(hass).set_own_password(connection.user, msg["new_password"])
        connection.send_result(msg["id"], {})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/my_password"})
@websocket_api.async_response
async def ws_my_password(hass, connection, msg):
    """For any signed-in user: whether they must choose a new password (theirs is temporary)."""
    users = hass.data.get(f"{DOMAIN}_users")
    connection.send_result(msg["id"], {"must_change": bool(users) and await users.must_change(connection.user)})


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/extend_user", vol.Required("user_id"): str, vol.Required("hours"): int,
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_extend_user(hass, connection, msg):
    """Move a user's access end later, from the Users tab's "Ending soon" notice."""
    try:
        ends_at = await _users(hass).extend(connection.user, msg["user_id"], msg["hours"])
        row = await _user_row(hass, connection, msg["user_id"])
        _log(hass, connection, f"Extended {row['name'] if row else msg['user_id']}", [{"text": "Until", "time": ends_at}])
        connection.send_result(msg["id"], {"ends_at": ends_at})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/preview_role", vol.Required("areas"): dict,
    vol.Optional("devices", default={}): dict, vol.Required("entities"): dict,
})
@websocket_api.require_admin
@callback
def ws_preview_role(hass, connection, msg):
    """What a role being edited would give: {entity_id: level}, exactly as saving would compile it."""
    try:
        _bridge(hass)
        areas = validate_grants(msg["areas"], set(msg["areas"]), "areas")
        devices = validate_overrides(msg["devices"], set(msg["devices"]), "devices")
        entities = validate_overrides(msg["entities"], set(msg["entities"]), "entities")
        connection.send_result(msg["id"], {"levels": resolve(entity_index(hass), areas, devices, entities)})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({vol.Required("type"): "access_manager/sign_in_code", vol.Required("user_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sign_in_code(hass, connection, msg):
    """A one-time code (shown as a QR code) that signs a phone's browser in as a non-admin user."""
    try:
        _bridge(hass)
        user = await eligible(hass, msg["user_id"])
        if user.id == connection.user.id:
            raise ValueError("Not for your own account.")
        code = hass.data[f"{DOMAIN}_codes"].create(user.id)
        _log(hass, connection, f"Showed a sign-in code for {user.name}")
        connection.send_result(msg["id"], {"path": f"{SIGN_IN_PATH}/{code}", "expires_in": OPEN_SECONDS})
    except ValueError as err:
        _error(connection, msg, err)


@websocket_api.websocket_command({
    vol.Required("type"): "access_manager/uninstall", vol.Required("members"): vol.In(tuple(uninstall.CHOICES)),
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_uninstall(hass, connection, msg):
    """Remove Access Manager: members leave their roles for the group chosen, roles and Access's
    files are deleted, then the integration entry is removed (see uninstall.py)."""
    try:
        bridge = _bridge(hass)
        entry = next(iter(hass.config_entries.async_entries(DOMAIN)), None)
        if entry is None:
            raise ValueError("Access Manager is not set up.")
        users = hass.data[f"{DOMAIN}_users"]
        moved = await uninstall.release(hass, bridge, users, msg["members"])
        await uninstall.forget(hass, [hass.data[f"{DOMAIN}_settings"].store, users.store,
                                      hass.data[f"{DOMAIN}_history"].store])
        _LOGGER.warning("Access Manager removed by %s", connection.user.name)
        connection.send_result(msg["id"], {"moved": moved})
        hass.async_create_task(hass.config_entries.async_remove(entry.entry_id))
    except ValueError as err:
        _error(connection, msg, err)
