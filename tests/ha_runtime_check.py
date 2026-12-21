"""Run with an installed Home Assistant: real auth store, registries and permission engine.

Proves the bridge against HA itself: area grants follow device areas, hidden areas are
unreadable, edits apply to an existing user without restart, and roles survive a save/reload.
No network, no live configuration.
"""
import asyncio
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from homeassistant import config_entries
from homeassistant.auth import auth_manager_from_config
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er

from custom_components.access_manager.auth_bridge import AuthBridge
from custom_components.access_manager import assist_filter, guards, registry_filter
from custom_components.access_manager.roles import FULL_ACCESS
from custom_components.access_manager.settings import PROFILE_PARTS, RoleSettings
from custom_components.access_manager.ws_patch import CommandPatcher
from aiohttp import web
from types import SimpleNamespace
from homeassistant.components import websocket_api
from homeassistant.components.config import area_registry as ws_areas, device_registry as ws_devices
from homeassistant.components.config import entity_registry as ws_entities
from homeassistant.helpers.json import json_bytes
import json


class Connection:
    """Captures what HA's list handlers would send over the websocket."""
    def __init__(self, user):
        self.user, self.sent, self.subscriptions = user, [], {}
    def send_result(self, msg_id, result=None):
        self.sent.append(json.loads(json_bytes({"id": msg_id, "type": "result", "success": True, "result": result})))
    def send_message(self, message):
        self.sent.append(json.loads(message if isinstance(message, (bytes, str)) else json_bytes(message)))
    def send_error(self, msg_id, code, text):
        self.sent.append({"id": msg_id, "success": False, "error": code})


def send(hass, command, user, **fields):
    handler, _schema = hass.data["websocket_api"][command]
    connection = Connection(user)
    handler(hass, connection, {"id": 9, "type": command, **fields})
    return connection.sent


def fake(hass, command, reply):
    """Stand-in for an HA command: records each request it receives, then replies."""
    seen = []
    def handler(hass_, connection, msg):
        seen.append(dict(msg))
        connection.send_message({"id": msg["id"], "type": "result", "success": True, "result": reply})
    hass.data.setdefault("websocket_api", {})[command] = (handler, None)
    return seen


def call(hass, command, user):
    handler, schema = hass.data["websocket_api"][command]
    connection = Connection(user)
    msg = {"id": 7, "type": command}
    # Validate like HA does before a handler runs: it fills defaults (2026.12's
    # list_for_display reads its include/exclude filters from them).
    handler(hass, connection, schema(msg) if callable(schema) else msg)
    (reply,) = connection.sent
    assert reply["success"] and reply["id"] == 7, reply
    return reply["result"]


def registry_view(hass, user):
    entities = call(hass, "config/entity_registry/list_for_display", user)
    assert "entity_categories" in entities
    return ({a["area_id"] for a in call(hass, "config/area_registry/list", user)},
            {d["id"] for d in call(hass, "config/device_registry/list", user)},
            {e["entity_id"] for e in call(hass, "config/entity_registry/list", user)},
            {e["ei"] for e in entities["entities"]})


def expect_error(text):
    class Check:
        def __enter__(self): return self
        def __exit__(self, kind, error, _tb):
            assert kind is ValueError and text in str(error), f"expected ValueError({text!r}), got {error!r}"
            return True
    return Check()


async def add_entry(hass):
    entry = config_entries.ConfigEntry(
        data={}, discovery_keys={}, domain="demo", minor_version=1, options={}, source="user",
        subentries_data=None, title="Demo", unique_id=None, version=1)
    hass.config_entries._entries[entry.entry_id] = entry
    return entry


async def check_device_overrides(hass, bridge, entry, living_room_light, bedroom_light):
    """Rooms set the default, devices/entities override; HA only gets an explicit entity list."""
    from custom_components.access_manager.grants import RoleCompiler
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    living_room = areas.async_get_area_by_name("Living room")
    door = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "door")})
    devices.async_update_device(door.id, area_id=living_room.id)
    entities.async_get_or_create("binary_sensor", "demo", "door", device_id=door.id, config_entry=entry)
    entities.async_get_or_create("sensor", "demo", "door_battery", device_id=door.id, config_entry=entry)
    door_sensor = entities.async_get_entity_id("binary_sensor", "demo", "door")
    battery = entities.async_get_entity_id("sensor", "demo", "door_battery")

    settings = RoleSettings(hass)
    await settings.load()
    compiler = RoleCompiler(hass, bridge, settings)
    grants = {"areas": {living_room.id: "control"}, "devices": {door.id: "none"}, "entities": {battery: "read"}}
    role_id = await bridge.save_role(None, "Door test", policy=compiler.policy(grants))
    await settings.set_grants(role_id, grants)
    visitor = await hass.auth.async_create_user("Visitor", group_ids=[role_id])
    check = visitor.permissions.check_entity
    assert check(living_room_light, "control"), "the room's level applies"
    assert not check(door_sensor, "read"), "a hidden device inside a controlled room stays hidden"
    assert check(battery, "read") and not check(battery, "control"), "an entity setting beats its device"
    assert not check(bedroom_light, "read")
    assert set(bridge._groups[role_id].policy["entities"]) == {"entity_ids"}, "no room grants are written to HA"

    # A device added to Living room later stays hidden until Access rebuilds, then follows the room.
    lamp = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "lamp2")})
    devices.async_update_device(lamp.id, area_id=living_room.id)
    entities.async_get_or_create("light", "demo", "lamp2", device_id=lamp.id, config_entry=entry)
    lamp_light = entities.async_get_entity_id("light", "demo", "lamp2")
    assert not visitor.permissions.check_entity(lamp_light, "read"), "new devices are hidden until rebuilt"
    assert await bridge.set_policies({role_id: compiler.policy(grants)}) == [role_id]
    assert visitor.permissions.check_entity(lamp_light, "control"), "after the rebuild it follows Living room"
    # Moving the lamp out of Living room takes its access away on the next rebuild.
    devices.async_update_device(lamp.id, area_id=None)
    await compiler.rebuild()
    assert not visitor.permissions.check_entity(lamp_light, "read")
    assert await bridge.set_policies({role_id: compiler.policy(grants)}) == [], "no change, no save"

    # A role from before 0.9 (whole rooms in HA) is converted once, with the same access.
    legacy = await bridge.save_role(None, "Legacy", {living_room.id: "control"}, {"sensor.demo_loose": "read"})
    assert "area_ids" in bridge._groups[legacy].policy["entities"]
    old_user = await hass.auth.async_create_user("Old role", group_ids=[legacy])
    everything = [e.entity_id for e in entities.entities.values()]
    access = lambda: {e: (old_user.permissions.check_entity(e, "read"), old_user.permissions.check_entity(e, "control"))
                      for e in everything}
    before = access()  # Decided by HA's own room rule (area_ids).
    await compiler.migrate()
    assert settings.grants(legacy) == {"areas": {living_room.id: "control"}, "devices": {}, "entities": {"sensor.demo_loose": "read"}}
    await compiler.rebuild()
    assert set(bridge._groups[legacy].policy["entities"]) == {"entity_ids"}
    old_user.invalidate_cache()
    assert access() == before, "conversion keeps exactly the same access"
    assert any(read for read, _ in before.values()), "the comparison covered granted entities"
    await hass.auth.async_remove_user(old_user)
    assert settings.grants(role_id)["devices"] == {door.id: "none"}, "converted roles are not touched again"

    await hass.auth.async_remove_user(visitor)
    for rid in (role_id, legacy):
        await bridge.delete_role(rid)
        await settings.remove(rid)


async def check_new_device_notice(hass, bridge, entry):
    """A device joining a room whose New devices level is See/Control raises an admin-only Repairs
    item naming it, the room and each role's access; admin-chosen levels and old devices don't."""
    from homeassistant.helpers import issue_registry as ir
    from custom_components.access_manager.const import DOMAIN
    from custom_components.access_manager.grants import RoleCompiler
    from custom_components.access_manager.notices import ISSUE_PREFIX, TRANSLATION_KEY
    await ir.async_load(hass)
    issues = ir.async_get(hass)
    mine = lambda: {issue_id: issue for (domain, issue_id), issue in issues.issues.items()
                    if domain == DOMAIN and issue_id.startswith(ISSUE_PREFIX)}
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    den = areas.async_create("Den")
    old = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "den_tv")})
    devices.async_update_device(old.id, area_id=den.id)
    entities.async_get_or_create("media_player", "demo", "den_tv", device_id=old.id, config_entry=entry)

    settings = RoleSettings(hass)
    await settings.load()
    compiler = RoleCompiler(hass, bridge, settings)
    roles_ = {}
    for name, level in (("Guests", "control"), ("Kids", "read"), ("Nobody", "none")):
        grants = {"areas": {den.id: level} if level != "none" else {}, "devices": {}, "entities": {}}
        roles_[name] = await bridge.save_role(None, name, policy=compiler.policy(grants))
        await settings.set_grants(roles_[name], grants)
    await compiler.rebuild()
    assert mine() == {}, "devices already there when the role was saved raise nothing"

    plug = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "den_plug")}, name="Smart plug")
    devices.async_update_device(plug.id, area_id=den.id)
    entities.async_get_or_create("switch", "demo", "den_plug", device_id=plug.id, config_entry=entry)
    entities.async_get_or_create("sensor", "demo", "den_plug_power", device_id=plug.id, config_entry=entry)
    await compiler.rebuild()
    found = mine()
    assert set(found) == {ISSUE_PREFIX + plug.id}, found
    issue = found[ISSUE_PREFIX + plug.id]
    assert issue.is_fixable and issue.translation_key == TRANSLATION_KEY and issue.data == {"key": plug.id}
    placeholders = issue.translation_placeholders
    assert placeholders["device"] == "Smart plug" and placeholders["room"] == "Den", placeholders
    assert placeholders["access"] == "- Guests: control\n- Kids: see", placeholders
    plug_switch = entities.async_get_entity_id("switch", "demo", "den_plug")
    assert bridge._groups[roles_["Guests"]].policy["entities"]["entity_ids"][plug_switch] is True

    # Already reported: the next rebuild doesn't raise it again once dismissed.
    ir.async_delete_issue(hass, DOMAIN, ISSUE_PREFIX + plug.id)
    await compiler.rebuild()
    assert mine() == {}, "a rebuild with nothing new raises nothing"

    # A new entity on an existing device names the entity.
    entities.async_get_or_create("sensor", "demo", "den_plug_energy", device_id=plug.id, config_entry=entry,
                                 original_name="Energy")
    await compiler.rebuild()
    assert mine()[ISSUE_PREFIX + plug.id].translation_placeholders["access"].endswith("New on this device: Energy."), mine()
    ir.async_delete_issue(hass, DOMAIN, ISSUE_PREFIX + plug.id)

    # A device the admin set a level for, and one in a room no role covers, raise nothing.
    lamp = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "den_lamp")})
    grants = settings.grants(roles_["Guests"])
    await settings.set_grants(roles_["Guests"], {**grants, "devices": {lamp.id: "none"}})
    await settings.set_grants(roles_["Kids"], {**settings.grants(roles_["Kids"]), "devices": {lamp.id: "none"}})
    devices.async_update_device(lamp.id, area_id=den.id)
    entities.async_get_or_create("light", "demo", "den_lamp", device_id=lamp.id, config_entry=entry)
    await compiler.rebuild()
    assert mine() == {}, "devices with their own level raise nothing"

    # Moving a device into the room counts as joining it; the item goes when the device does.
    attic = areas.async_create("Attic")
    fan = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", "fan")}, name="Fan")
    devices.async_update_device(fan.id, area_id=attic.id)
    entities.async_get_or_create("fan", "demo", "fan", device_id=fan.id, config_entry=entry)
    await compiler.rebuild()
    assert mine() == {}
    devices.async_update_device(fan.id, area_id=den.id)
    await compiler.rebuild()
    assert mine()[ISSUE_PREFIX + fan.id].translation_placeholders["access"] == "- Guests: control\n- Kids: see"
    devices.async_remove_device(fan.id)
    await compiler.rebuild()
    assert mine() == {}, "a removed device's item is dropped"

    for role_id in roles_.values():
        await bridge.delete_role(role_id)
        await settings.remove(role_id)


async def check_role_local(hass, bridge, admin):
    """A role requiring "Local network only" keeps members local; leaving gives their own value back."""
    from custom_components.access_manager.users import UserManager
    settings = RoleSettings(hass)
    await settings.load()
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    role = await bridge.save_role(None, "Local guests", {}, {})
    await settings.set(role, None, local_only=True)
    other = await bridge.save_role(None, "Anywhere", {}, {})
    await settings.set(other, None)

    # Created straight into the role: local-only, own value (off) remembered.
    uid = await manager.save(admin, None, name="Lia", username="lia", password="pw-lia-1", role_id=role, local_only=False)
    lia = await hass.auth.async_get_user(uid)
    assert lia.local_only, "the role makes its members local-only"
    assert {u["id"]: u for u in await manager.users(admin.id)}[uid]["local_by_role"]
    # Turned off in HA's own user settings: put back.
    await hass.auth.async_update_user(lia, local_only=False)
    await hass.async_block_till_done()
    assert lia.local_only, "turning it off in HA is undone while the role requires it"
    # The editor can't turn it off either while the role decides.
    await manager.save(admin, uid, name="Lia", username="lia", role_id=role, local_only=False)
    assert lia.local_only
    # Moving to a role without it gives back their own value (off).
    await manager.save(admin, uid, name="Lia", username="lia", role_id=other, local_only=False)
    await hass.async_block_till_done()
    assert not lia.local_only, "leaving the role restores their own setting"
    # A user who was already local-only stays so after leaving.
    await manager.save(admin, uid, name="Lia", username="lia", role_id=other, local_only=True)
    await bridge.assign(uid, role)
    await manager.enforce_local(lia)
    await hass.async_block_till_done()
    assert lia.local_only
    await bridge.assign(uid, other)
    await manager.enforce_local(lia)
    await hass.async_block_till_done()
    assert lia.local_only, "their own value (on) comes back"
    # Turning the role setting off releases everyone in it.
    await manager.save(admin, uid, name="Lia", username="lia", role_id=other, local_only=False)
    await bridge.assign(uid, role)
    await manager.enforce_local(lia)
    await hass.async_block_till_done()
    assert lia.local_only
    await settings.set(role, None, local_only=False)
    await manager.enforce_local_all()
    await hass.async_block_till_done()  # Let HA's user-updated events run their own enforce too.
    assert not lia.local_only, "turning the role setting off gives members their own value back"
    assert uid not in manager._local_before

    await manager.delete(admin, uid)
    await hass.async_block_till_done()
    manager.stop()
    for rid in (role, other):
        await bridge.delete_role(rid)
        await settings.remove(rid)


async def check_limits(hass, bridge, admin, living_room_light):
    """Role limits: members' requests are clamped, REST past a limit is refused, a state still past
    a limit after a member's action is set back; admins are untouched. Also extend and preview."""
    from homeassistant.core import Context
    from custom_components.access_manager import limit_guard
    from custom_components.access_manager import ws_preview_role
    from custom_components.access_manager.history import HistoryLog
    from custom_components.access_manager.users import UserManager
    settings = RoleSettings(hass)
    await settings.load()
    role = await bridge.save_role(None, "Limited", {"living_room": "control"}, {})
    await settings.set(role, None, limits={"temp_min": 16, "temp_max": 26, "light_max": 60, "volume_max": 40})
    assert settings.get(role)["limits"] == {"temp_min": 16.0, "temp_max": 26.0, "light_max": 60, "volume_max": 40}
    with expect_error("between 1 and 100"):
        await settings.set(role, None, limits={"light_max": 0})
    member = await hass.auth.async_create_user("Mia", group_ids=[role])

    seen = fake(hass, "call_service", None)
    app = web.Application()
    async def services(request):
        return web.Response(text="ran")
    app.router.add_post("/api/services/{domain}/{service}", services)
    hass.http = SimpleNamespace(app=app)
    patcher = CommandPatcher(hass)
    stop = limit_guard.install(patcher, settings)
    assert not patcher.missing, patcher.missing

    send(hass, "call_service", member, domain="climate", service="set_temperature",
         service_data={"entity_id": "climate.x", "temperature": 30})
    send(hass, "call_service", member, domain="light", service="turn_on", service_data={"brightness_pct": 100})
    send(hass, "call_service", admin, domain="light", service="turn_on", service_data={"brightness_pct": 100})
    assert [m["service_data"] for m in seen] == [
        {"entity_id": "climate.x", "temperature": 26.0}, {"brightness_pct": 60}, {"brightness_pct": 100}], seen

    class Request(dict):
        def __init__(self, user, domain, service, body):
            super().__init__(hass_user=user)
            self.match_info, self._body, self.body_exists = {"domain": domain, "service": service}, body, True
        async def json(self):
            return self._body
    route = next(r for res in app.router.resources() if res.canonical.startswith("/api/services/") for r in res)
    assert (await route._handler(Request(member, "media_player", "volume_set", {"volume_level": 0.9}))).status == 403
    assert (await route._handler(Request(member, "media_player", "volume_set", {"volume_level": 0.3}))).text == "ran"
    assert (await route._handler(Request(admin, "media_player", "volume_set", {"volume_level": 0.9}))).text == "ran"

    # A brightness step or script the member started that still ends too bright is set back.
    fixes = []
    async def turn_on(call):
        fixes.append((dict(call.data), call.context.user_id))
    hass.services.async_register("light", "turn_on", turn_on)
    hass.states.async_set(living_room_light, "on", {"brightness": 255}, context=Context(user_id=member.id))
    await hass.async_block_till_done()
    assert fixes == [({"entity_id": living_room_light, "brightness": 153}, None)], fixes
    hass.states.async_set(living_room_light, "on", {"brightness": 255}, context=Context(user_id=admin.id))
    hass.states.async_set(living_room_light, "on", {"brightness": 254}, context=Context())
    await hass.async_block_till_done()
    assert len(fixes) == 1, "admins and automations are not limited"
    stop()
    patcher.restore()
    hass.services.async_remove("light", "turn_on")

    # Preview: what saving would compile, for the draft as it is.
    hass.data["access_manager"] = bridge
    websocket_api.async_register_command(hass, ws_preview_role)
    (reply,) = send(hass, "access_manager/preview_role", admin, areas={"living_room": "read"}, devices={},
                    entities={living_room_light: "control"})
    levels = reply["result"]["levels"]
    assert reply["success"] and levels[living_room_light] == "control" and set(levels.values()) == {"read", "control"}, reply
    from homeassistant.exceptions import Unauthorized
    try:
        send(hass, "access_manager/preview_role", member, areas={}, devices={}, entities={})
        raise AssertionError("preview is for admins")
    except Unauthorized:
        pass
    hass.data.pop("access_manager")

    # Extend: from the current end, or from now when it already ended; history records the end.
    manager = UserManager(hass, bridge, settings)
    manager.history = HistoryLog(hass)
    await manager.history.load()
    await manager.load()
    from homeassistant.util import dt as dt_util
    from datetime import timedelta
    end = dt_util.utcnow() + timedelta(hours=2)
    uid = await manager.save(admin, None, name="Ezra", username="ezra", password="pw-ezra-12", role_id=role,
                             ends_at=end.isoformat())
    new_end = await manager.extend(admin, uid, 24)
    assert abs(dt_util.parse_datetime(new_end) - (end + timedelta(hours=24))) < timedelta(seconds=2), new_end
    with expect_error("Invalid duration"):
        await manager.extend(admin, uid, 0)
    with expect_error("no end date"):
        await manager.extend(admin, member.id, 24)
    await manager.save(admin, uid, name="Ezra", username="ezra", role_id=role,
                       starts_at=(dt_util.utcnow() - timedelta(hours=3)).isoformat(),
                       ends_at=(dt_util.utcnow() + timedelta(seconds=1)).isoformat())
    await asyncio.sleep(1.5)
    await manager.reconcile()
    ezra = await hass.auth.async_get_user(uid)
    assert not ezra.is_active
    assert manager.history.entries()[0]["text"] == "Ezra's access ended", manager.history.entries()
    await manager.extend(admin, uid, 24)
    assert ezra.is_active, "extending an ended window lets them in again"
    await manager.delete(admin, uid)
    await hass.async_block_till_done()

    # The panel's commands record who changed what.
    import custom_components.access_manager as integration
    from custom_components.access_manager.grants import RoleCompiler
    hass.data.update({"access_manager": bridge, "access_manager_settings": settings, "access_manager_users": manager,
                      "access_manager_compiler": RoleCompiler(hass, bridge, settings),
                      "access_manager_history": manager.history})
    for handler in (integration.ws_save_role, integration.ws_save_user, integration.ws_extend_user,
                    integration.ws_delete_user, integration.ws_delete_role):
        websocket_api.async_register_command(hass, handler)

    async def run(command, **fields):
        handler, schema = hass.data["websocket_api"][command]
        connection = Connection(admin)
        connection.async_handle_exception = lambda msg, err: (_ for _ in ()).throw(err)
        handler(hass, connection, schema({"id": 9, "type": command, **fields}))  # With HA's defaults filled in.
        await hass.async_block_till_done(wait_background_tasks=True)
        (reply,) = connection.sent
        assert reply["success"], reply
        return reply["result"]
    rid = (await run("access_manager/save_role", name="Kids", areas={"living_room": "read"}, entities={},
                                    assist=True))["role_id"]
    await run("access_manager/save_role", role_id=rid, name="Kids", areas={"living_room": "read"}, entities={},
              assist=False, limits={"light_max": 50})
    ivo_end = (dt_util.utcnow() + timedelta(hours=5)).isoformat()
    uid = (await run("access_manager/save_user", name="Ivo", username="ivo", password="pw-ivo-123", role_id=rid,
                     ends_at=ivo_end))["user_id"]
    await run("access_manager/save_user", user_id=uid, name="Ivo", username="ivo", role_id=role, ends_at=ivo_end)
    await run("access_manager/extend_user", user_id=uid, hours=24)
    await run("access_manager/delete_user", user_id=uid)
    await run("access_manager/delete_role", role_id=rid)
    entries = [(e["by"], e["text"], [c if isinstance(c, str) else c["text"] for c in e["changes"]])
               for e in reversed(manager.history.entries()[:7])]
    assert entries == [
        ("Admin", "Created role Kids", []),
        ("Admin", "Changed role Kids", ["Assist off", "Limits: lights up to 50%"]),
        ("Admin", "Created user Ivo", ["Role: Kids"]),
        ("Admin", "Changed Ivo", ["Role: Kids → Limited"]),
        ("Admin", "Extended Ivo", ["Until"]),
        ("Admin", "Deleted user Ivo", []),
        ("Admin", "Deleted role Kids", []),
    ], entries
    await check_schema_defaults(hass, bridge, admin)
    for key in ("access_manager", "access_manager_settings", "access_manager_users", "access_manager_compiler",
                "access_manager_history"):
        hass.data.pop(key)
    manager.stop()
    await hass.auth.async_remove_user(member)
    await bridge.delete_role(role)
    await settings.remove(role)


async def check_sign_in(hass, bridge, admin):
    """Sign-in codes: open within 30 s, confirm within 2 min, once; a real HA token for the user."""
    from homeassistant.components.http import KEY_HASS
    from custom_components.access_manager import sign_in
    from custom_components.access_manager.history import HistoryLog

    now = [1000.0]
    codes = sign_in.SignInCodes(clock=lambda: now[0])
    role = await bridge.save_role(None, "QR guests", {}, {})
    guest = await hass.auth.async_create_user("Quinn", group_ids=[role])
    history = HistoryLog(hass)
    hass.data.update({"access_manager_codes": codes, "access_manager_history": history})
    view = sign_in.SignInView()

    class Request:
        def __init__(self, body=None, remote="203.0.113.9", host="ha.example.com", origin=None):
            self.app = {KEY_HASS: hass}
            self._body, self.remote, self.host, self.scheme = body, remote, host, "https"
            self.headers = {"Origin": origin} if origin else {}
        async def json(self):
            if self._body is None:
                raise ValueError("no body")
            return self._body
    client = {"client_id": "https://ha.example.com/"}

    # Not opened in time, or never opened: no sign-in.
    code = codes.create(guest.id)
    now[0] += 31
    assert (await view.get(Request(), code)).status == 410, "a code must be opened within 30 s"
    code = codes.create(guest.id)
    assert (await view.post(Request(client), code)).status == 410, "only after the page was opened"
    # Opened, then confirmed: a working token for that user, once.
    code = codes.create(guest.id)
    page = await view.get(Request(), code)
    assert page.status == 200 and "Sign in as Quinn" in page.text and page.headers["Cache-Control"] == "no-store"
    assert (await view.get(Request(), code)).status == 200, "opening again (a link preview) doesn't use it"
    now[0] += 100  # Confirm window: 2 minutes from when the code was made.
    reply = await view.post(Request(client), code)
    assert reply.status == 200, reply.text
    tokens = json.loads(reply.text)
    refresh = hass.auth.async_validate_access_token(tokens["access_token"])
    assert refresh is not None and refresh.user.id == guest.id and refresh.client_id == "https://ha.example.com/"
    assert hass.auth.async_get_refresh_token_by_token(tokens["refresh_token"]).user.id == guest.id
    assert (await view.post(Request(client), code)).status == 410, "a code works once"
    assert history.entries()[0]["text"] == "Quinn signed in with a QR code"
    # Too late to confirm.
    code = codes.create(guest.id)
    await view.get(Request(), code)
    now[0] += 121
    assert (await view.post(Request(client), code)).status == 410
    # A new code replaces the previous one.
    first = codes.create(guest.id)
    second = codes.create(guest.id)
    assert (await view.get(Request(), first)).status == 410 and (await view.get(Request(), second)).status == 200
    # The client id must be this site's own address.
    assert (await view.post(Request({"client_id": "https://evil.example/"}), second)).status == 400
    # Behind a proxy or tunnel HA sees its internal host; the browser's Origin is the page's address.
    code = codes.create(guest.id)
    await view.get(Request(host="homeassistant:8123"), code)
    assert (await view.post(Request(client, host="homeassistant:8123", origin="https://ha.example.com"), code)).status == 200
    code = codes.create(guest.id)
    await view.get(Request(), code)
    assert (await view.post(Request(client, origin="https://other.example"), code)).status == 400, "Origin must match"
    # Local-network-only users: only from home.
    await hass.auth.async_update_user(guest, local_only=True)
    code = codes.create(guest.id)
    await view.get(Request(), code)
    assert (await view.post(Request(client), code)).status == 403
    code = codes.create(guest.id)
    await view.get(Request(remote="10.0.0.10"), code)
    assert (await view.post(Request(client, remote="10.0.0.10"), code)).status == 200
    # Admins never; turned-off users not.
    with expect_error("Administrators"):
        await sign_in.eligible(hass, admin.id)
    await hass.auth.async_update_user(guest, is_active=False)
    with expect_error("can’t sign in right now"):
        await sign_in.eligible(hass, guest.id)
    # Access disabled: every code is expired.
    hass.data.pop("access_manager_codes")
    assert (await view.get(Request(), second)).status == 410
    hass.data.pop("access_manager_history")
    await hass.auth.async_remove_user(guest)
    await bridge.delete_role(role)


async def check_schema_defaults(hass, bridge, admin):
    """A save_role/save_user message that leaves fields out falls back to fail-closed values, run through
    the schema HA really registered; the panel always sends every field, so it is unaffected."""
    import voluptuous as vol
    from custom_components.access_manager.settings import FLAGS, NEW_ROLE_FLAGS
    _handler, role_schema = hass.data["websocket_api"]["access_manager/save_role"]
    _handler, user_schema = hass.data["websocket_api"]["access_manager/save_user"]
    checked = role_schema({"id": 1, "type": "access_manager/save_role", "name": "Bare", "areas": {}, "entities": {}})
    assert tuple(sorted(NEW_ROLE_FLAGS)) == ("activity_data", "history_data", "search"), NEW_ROLE_FLAGS
    for flag in FLAGS:
        assert checked[flag] is (flag in NEW_ROLE_FLAGS), f"{flag} defaults to {checked[flag]}"
    for flag in ("notifications", "assist", "edit_dashboard"):
        assert checked[flag] is False, flag
    for flag in ("history_data", "activity_data", "search"):
        assert checked[flag] is True, flag
    # Sent explicitly, a flag keeps its value.
    explicit = role_schema({"id": 1, "type": "access_manager/save_role", "name": "Bare", "areas": {}, "entities": {},
                            **{flag: flag not in NEW_ROLE_FLAGS for flag in FLAGS}})
    assert all(explicit[flag] is (flag not in NEW_ROLE_FLAGS) for flag in FLAGS)

    # Stored through the real handler, an omitted-flags message makes a role with those flags off.
    settings = hass.data["access_manager_settings"]
    connection = Connection(admin)
    connection.async_handle_exception = lambda msg, err: (_ for _ in ()).throw(err)
    handler, _schema = hass.data["websocket_api"]["access_manager/save_role"]
    handler(hass, connection, checked)
    await hass.async_block_till_done(wait_background_tasks=True)
    (reply,) = connection.sent
    assert reply["success"], reply
    role_id = reply["result"]["role_id"]
    stored = settings.get(role_id)
    assert not stored["notifications"] and not stored["assist"] and not stored["edit_dashboard"], stored
    assert stored["history_data"] and stored["activity_data"] and stored["search"], stored
    await bridge.delete_role(role_id)
    await settings.remove(role_id)

    await check_role_keeps_omitted(hass, bridge, admin)

    before = {u.id for u in await hass.auth.async_get_users()}
    try:
        user_schema({"id": 2, "type": "access_manager/save_user", "name": "No role", "username": "norole"})
    except vol.Invalid as err:
        assert "role_id" in str(err), err
    else:
        raise AssertionError("save_user without role_id must be refused")
    assert {u.id for u in await hass.auth.async_get_users()} == before, "no user is created"
    assert user_schema({"id": 2, "type": "access_manager/save_user", "name": "Ok", "role_id": FULL_ACCESS})["role_id"] == FULL_ACCESS


async def check_role_keeps_omitted(hass, bridge, admin):
    """pages, profile and local_only left out (or pages/profile null) keep the role's stored values,
    or what a new role starts with; values that are sent are saved as sent."""
    from custom_components.access_manager.settings import NEW_ROLE_PROFILE
    settings = hass.data["access_manager_settings"]
    handler, schema = hass.data["websocket_api"]["access_manager/save_role"]

    async def save(**fields):
        connection = Connection(admin)
        connection.async_handle_exception = lambda msg, err: (_ for _ in ()).throw(err)
        handler(hass, connection, schema({"id": 1, "type": "access_manager/save_role", "name": "Omit",
                                          "areas": {}, "entities": {}, **fields}))
        await hass.async_block_till_done(wait_background_tasks=True)
        (reply,) = connection.sent
        assert reply["success"], reply
        return reply["result"]["role_id"]

    def parts(role_id):
        stored = settings.get(role_id)
        return stored["pages"], stored["profile"], stored["local_only"]

    new_role = ([], [part for part in PROFILE_PARTS if part in NEW_ROLE_PROFILE], False)
    nulls = {"pages": None, "profile": None}

    # A catalog with pages in it, so "every page" would show.
    panels = hass.data.get("frontend_panels")
    hass.data["frontend_panels"] = {key: SimpleNamespace(
        require_admin=False, sidebar_title=key.title(), sidebar_icon=None) for key in ("history", "map")}
    try:
        assert {page["url_path"] for page in guards.page_catalog(hass)} == {"history", "map"}
        for omitted in ({}, nulls):
            role_id = await save(**omitted)
            assert parts(role_id) == new_role, parts(role_id)
            await bridge.delete_role(role_id)
            await settings.remove(role_id)

        role_id = await save(pages=["map"], profile=["page", "theme"], local_only=True)
        kept = (["map"], ["page", "theme"], True)
        assert parts(role_id) == kept, parts(role_id)
        for omitted in ({}, nulls):
            await save(role_id=role_id, **omitted)
            assert parts(role_id) == kept, parts(role_id)
        # Sent values are saved, empty and False included.
        await save(role_id=role_id, pages=[], profile=[], local_only=False)
        assert parts(role_id) == ([], [], False), parts(role_id)
        await save(role_id=role_id)
        assert parts(role_id) == ([], [], False), parts(role_id)
        await bridge.delete_role(role_id)
        await settings.remove(role_id)

        # Never saved in the editor: made by hand (no settings) or converted (grants only).
        for converted in (False, True):
            role_id = await bridge.save_role(None, "Omit", {}, {})
            if converted:
                await settings.set_grants(role_id, {"areas": {}, "devices": {}, "entities": {}})
            assert parts(role_id) == new_role, parts(role_id)
            await save(role_id=role_id)
            assert parts(role_id) == new_role, parts(role_id)
            await bridge.delete_role(role_id)
            await settings.remove(role_id)
    finally:
        if panels is None:
            hass.data.pop("frontend_panels")
        else:
            hass.data["frontend_panels"] = panels


async def check_default_role(hass, bridge, admin):
    """New non-admin users (as Settings → People makes them) get the default role; Access's own
    new users keep the role picked for them; admins and an unset default are left alone."""
    from custom_components.access_manager.users import UserManager
    settings = RoleSettings(hass)
    await settings.load()
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    role = await bridge.save_role(None, "Newcomers", {}, {})
    await settings.set_default_role(role)

    people_page = await hass.auth.async_create_user("From People", group_ids=["system-users"])
    await hass.async_block_till_done()
    assert [g.id for g in people_page.groups] == [role], "a user made in Settings → People gets the default role"
    new_admin = await hass.auth.async_create_user("New admin", group_ids=["system-admin"])
    await hass.async_block_till_done()
    assert [g.id for g in new_admin.groups] == ["system-admin"], "administrators are left alone"
    uid = await manager.save(admin, None, name="Picked", username="picked", password="pw-picked-1", role_id=FULL_ACCESS)
    await hass.async_block_till_done()
    picked = await hass.auth.async_get_user(uid)
    assert [g.id for g in picked.groups] == [FULL_ACCESS], "a role picked in Access isn't replaced"

    await settings.set_default_role(None)
    plain = await hass.auth.async_create_user("Plain", group_ids=["system-users"])
    await hass.async_block_till_done()
    assert [g.id for g in plain.groups] == ["system-users"], "without a default role nothing changes"
    # A deleted default role falls back to HA Default.
    await settings.set_default_role(role)
    for user in (people_page, new_admin, picked, plain):
        await hass.auth.async_remove_user(user)
    await bridge.delete_role(role)
    await settings.remove(role)
    assert settings.default_role is None
    manager.stop()


async def check_password_migration(hass, bridge):
    """Readable passwords from before 0.10: users still on them are flagged, then the file goes."""
    from homeassistant.auth.providers import homeassistant as auth_ha
    from homeassistant.helpers.storage import Store
    from custom_components.access_manager.users import UserManager
    provider = auth_ha.async_get_provider(hass)
    still, changed = [], []
    for name, password, now in (("Mig", "pw-mig-1", "pw-mig-1"), ("Moved", "pw-old-1", "pw-new-2")):
        user = await hass.auth.async_create_user(name, group_ids=["system-users"])
        await provider.async_add_auth(name.lower(), now)
        await hass.auth.async_link_user(user, await provider.async_get_or_create_credentials({"username": name.lower()}))
        (still if password == now else changed).append((user, password))
    await Store(hass, 1, "access_manager.passwords").async_save(
        {"passwords": {user.id: password for user, password in still + changed}})
    manager = UserManager(hass, bridge)
    await manager.load()
    assert still[0][0].id in manager._temporary and not manager._temporary[still[0][0].id]["require"], "still on it: flagged"
    assert changed[0][0].id not in manager._temporary, "already changed: not flagged"
    assert await Store(hass, 1, "access_manager.passwords").async_load() is None, "readable file removed"
    manager.stop()
    for user, _ in still + changed:
        await hass.auth.async_remove_user(user)


async def check_compat(hass):
    """Untested HA version -> repair issue in HA's own registry; a tested one clears it."""
    from homeassistant.helpers import issue_registry as ir
    from custom_components.access_manager import _report_compatibility, compat, ISSUE, DOMAIN
    await ir.async_load(hass)
    registry = ir.async_get(hass)
    _report_compatibility(hass, compat.check("2099.1.0"))
    issue = registry.async_get_issue(DOMAIN, ISSUE)
    assert issue and issue.severity == ir.IssueSeverity.WARNING and "newer" in issue.translation_placeholders["details"]
    assert hass.data[f"{DOMAIN}_compat"]["status"] == "newer"
    _report_compatibility(hass, compat.check("2026.9.0"))
    assert registry.async_get_issue(DOMAIN, ISSUE).severity == ir.IssueSeverity.ERROR
    _report_compatibility(hass, compat.check("2026.11.3"))
    assert registry.async_get_issue(DOMAIN, ISSUE) is None and hass.data[f"{DOMAIN}_compat"]["ok"]


def _credential_of(user):
    return next(c for c in user.credentials if c.auth_provider_type == "homeassistant")


async def check_users(hass, bridge, admin):
    """User CRUD, access windows, temporary passwords and role default duration on HA's real auth."""
    from homeassistant.helpers import issue_registry as ir
    from homeassistant.helpers.storage import Store
    await ir.async_load(hass)
    await Store(hass, 1, "access_manager.passwords").async_save({"passwords": {"x": "old-readable"}})
    from datetime import timedelta
    from unittest.mock import patch
    from homeassistant.auth.providers import homeassistant as auth_ha
    from homeassistant.exceptions import HomeAssistantError
    from homeassistant.util import dt as dt_util
    from custom_components.access_manager import users as users_module
    from custom_components.access_manager.users import UserManager

    def at(hours):
        return SimpleNamespace(utcnow=lambda: now + timedelta(hours=hours))

    async def login_works(username, password):
        try:
            await provider.async_validate_login(username, password)
            return True
        except HomeAssistantError:
            return False

    settings = RoleSettings(hass)
    await settings.load()
    await settings.set("visitors", None, default_duration=72)
    assert settings.get("visitors")["default_duration"] == 72
    with expect_error("Default duration"):
        await settings.set("visitors", None, default_duration=0)

    provider = auth_ha.async_get_provider(hass)
    owner = await hass.auth.async_get_owner()
    manager = UserManager(hass, bridge)
    await manager.load()
    now = dt_util.utcnow()
    role = await bridge.save_role(None, "Visitors", {"living_room": "read"}, {})

    # Created scheduled: real login, single role group, not active before the start.
    ana_id = await manager.save(admin, None, name=" Ana  Silva ", username="Ana", password="pw-ana-123",
                                role_id=role, starts_at=(now + timedelta(hours=1)).isoformat(),
                                ends_at=(now + timedelta(hours=3)).isoformat())
    ana = await hass.auth.async_get_user(ana_id)
    assert ana.name == "Ana Silva" and [g.id for g in ana.groups] == [role] and not ana.is_active
    assert await login_works("ana", "pw-ana-123"), "username is stored normalized"
    listed = {u["id"]: u for u in await manager.users(admin.id)}
    assert listed[ana_id]["status"] == "scheduled" and listed[ana_id]["username"] == "ana"
    assert listed[admin.id]["self"]
    # Passwords are never kept readable; a password set here is "temporary" until changed.
    assert listed[ana_id]["temporary_password"] and not listed[ana_id]["must_change_password"]
    assert not await manager.must_change(ana), "no forced change unless asked for"
    store_text = json.dumps(manager._temporary)
    assert "pw-ana-123" not in store_text, "only HA's hash is remembered, never the password"
    registry = ir.async_get(hass)
    issue = registry.async_get_issue("access_manager", "temporary_passwords")
    assert issue and "Ana Silva" in issue.translation_placeholders["names"], "temporary passwords are listed in Repairs"

    # The picture comes from the person linked to the user; floors come from HA's floor registry.
    assert listed[ana_id]["picture"] is None and listed[ana_id]["person_id"] is None
    assert listed[ana_id]["person_trackers"] == 0
    hass.states.async_set("person.ana", "home", {"user_id": ana_id, "id": "ana", "entity_picture": "/api/image/serve/x/512x512",
                                                 "device_trackers": ["device_tracker.ana_phone"]})
    listed = {u["id"]: u for u in await manager.users(admin.id)}
    assert listed[ana_id]["picture"] == "/api/image/serve/x/512x512" and listed[ana_id]["person_id"] == "ana"
    assert listed[ana_id]["person_trackers"] == 1, "trackers on the person are counted"
    hass.states.async_remove("person.ana")
    from homeassistant.helpers import area_registry as area_reg, floor_registry as floor_reg
    from custom_components.access_manager import _catalog
    await floor_reg.async_load(hass)
    ground = floor_reg.async_get(hass).async_create("Ground floor", icon="mdi:home-floor-0")
    living_room_area = area_reg.async_get(hass).async_get_area_by_name("Living room")
    area_reg.async_get(hass).async_update(living_room_area.id, floor_id=ground.floor_id, icon="mdi:sofa")
    catalog = _catalog(hass)
    assert catalog["floors"] == [{"id": ground.floor_id, "name": "Ground floor", "icon": "mdi:home-floor-0"}]
    living_room_row = {a["name"]: a for a in catalog["areas"]}["Living room"]
    assert living_room_row["floor_id"] == ground.floor_id and living_room_row["icon"] == "mdi:sofa", "rooms carry their HA icon"

    with expect_error("already used"):
        await manager.save(admin, None, name="Other", username="ana", password="xxxxxxxx", role_id=role)

    # Window start enables; end disables and revokes her tokens; re-enabling outside is undone.
    with patch.object(users_module, "dt_util", at(2)):
        await manager.reconcile()
    assert ana.is_active
    token = await hass.auth.async_create_refresh_token(ana, "https://example.com/")
    with patch.object(users_module, "dt_util", at(4)):
        await manager.reconcile()
        assert not ana.is_active and hass.auth.async_get_refresh_token(token.id) is None
        await hass.auth.async_update_user(ana, is_active=True)  # As from HA's own user settings.
        await hass.async_block_till_done()
        assert not ana.is_active, "activation outside the window is undone"
        assert {u["id"]: u for u in await manager.users(admin.id)}[ana_id]["status"] == "expired"

    # Windows survive a reload.
    again = UserManager(hass, bridge)
    await again.load()
    assert {u["id"]: u for u in await again.users(admin.id)}[ana_id]["ends_at"] == listed[ana_id]["ends_at"]
    again.stop()

    # No window: plain enable/disable. Disabling inside HA is followed, not overridden.
    await manager.save(admin, ana_id, name="Ana", username="ana", role_id=role)
    assert ana.is_active
    await manager.save(admin, ana_id, name="Ana", username="ana", role_id=role, enabled=False)
    assert not ana.is_active

    # A reset with "ask for a new password": forced change until they choose their own.
    await manager.save(admin, ana_id, name="Ana", username="ana", password="admin-pw-1", admin=True)
    assert ana.is_admin and await login_works("ana", "admin-pw-1")
    await manager.save(admin, ana_id, name="Ana", username="ana2", password="pw-33333", role_id=role, require_change=True)
    assert not ana.is_admin and await login_works("ana2", "pw-33333") and not await login_works("ana", "pw-33333")
    assert await manager.must_change(ana), "the user must choose a new password"
    # First sign-in: they choose their own without typing the temporary one again, within the rules.
    with expect_error("at least 8"):
        await manager.save(admin, ana_id, name="Ana", username="ana2", password="short", role_id=role)
    for bad, text in (("short", "at least 8"), ("        ", "only spaces"), ("pw-33333", "different from the temporary")):
        with expect_error(text):
            await manager.set_own_password(ana, bad)
    await provider.async_change_username(_credential_of(ana), "longname1")
    await manager._mark_temporary(ana.id, "longname1", True)
    with expect_error("username"):
        await manager.set_own_password(ana, "LongName1")
    await manager.set_own_password(ana, "changed-in-profile")
    assert await login_works("longname1", "changed-in-profile") and not await login_works("longname1", "pw-33333")
    assert not await manager.must_change(ana), "after their own change, nothing is asked"
    with expect_error("profile page"):
        await manager.set_own_password(ana, "another-one-9")  # Only while still on the temporary one.
    await provider.async_change_username(_credential_of(ana), "ana2")
    assert ana_id not in manager._temporary
    assert await manager.refresh_temporary() == [] and registry.async_get_issue("access_manager", "temporary_passwords") is None
    # The old readable-password file is gone.
    assert await Store(hass, 1, "access_manager.passwords").async_load() is None

    # Guards: the owner and the caller cannot be locked out or deleted from here.
    with expect_error("cannot disable"):
        await manager.save(admin, owner.id, name="Owner", enabled=False, admin=True)
    with expect_error("cannot disable"):
        await manager.save(admin, admin.id, name="Admin", admin=True, ends_at=(now + timedelta(hours=1)).isoformat())
    with expect_error("own administrator"):
        await manager.save(admin, admin.id, name="Admin", admin=False)
    with expect_error("cannot delete"):
        await manager.delete(admin, admin.id)
    with expect_error("must end after"):
        await manager.save(admin, ana_id, name="Ana", role_id=role, starts_at=now.isoformat(), ends_at=now.isoformat())

    # Delete removes the user and their login.
    await manager.delete(admin, ana_id)
    await hass.async_block_till_done()
    assert await hass.auth.async_get_user(ana_id) is None and not await login_works("ana2", "changed-in-profile")
    assert ana_id not in manager._temporary and ana_id not in manager._windows
    manager.stop()
    await bridge.delete_role(role)


async def check_people(hass, bridge, admin):
    """Several users as one person, on HA's real person integration: a second login of someone
    and shared logins (kiosks) lose their own HA person, so presence cards list everyone once."""
    from homeassistant import loader
    from homeassistant.setup import async_setup_component
    from custom_components.access_manager import people
    from custom_components.access_manager.users import UserManager
    if "integrations" not in hass.data:
        loader.async_setup(hass)
    assert await async_setup_component(hass, "person", {})
    await hass.async_block_till_done()
    collection = people.person_collection(hass)
    assert collection is not None, "HA's person storage moved"
    manager = UserManager(hass, bridge)
    await manager.load()
    role = await bridge.save_role(None, "Kiosks", {"living_room": "read"}, {})

    main_id = await manager.save(admin, None, name="Main", username="main", password="pw-main-123", role_id=role)
    tablet_id = await manager.save(admin, None, name="Tablet", username="tablet", password="pw-tablet-1", role_id=role)
    hall_id = await manager.save(admin, None, name="Hall", username="hall", password="pw-hall-12", role_id=role)
    for name, user_id in (("Main", main_id), ("Tablet", tablet_id), ("Hall", hall_id)):
        await collection.async_create_item({"name": name, "user_id": user_id})  # As the panel's New user does.
    await hass.async_block_till_done()
    main_person = next(p for p in people.persons(hass) if p["user_id"] == main_id)
    assert {p["name"] for p in people.persons(hass)} >= {"Main", "Tablet", "Hall"}

    # A second login of Main: Tablet's own person goes; the row names Main.
    await manager.save(admin, tablet_id, name="Tablet", role_id=role, belongs_to=f"person:{main_person['id']}")
    await hass.async_block_till_done()
    names = {p["name"] for p in people.persons(hass)}
    assert "Tablet" not in names and "Main" in names, names
    rows = {u["id"]: u for u in await manager.users(admin.id)}
    assert rows[tablet_id]["belongs_to"] == f"person:{main_person['id']}" and rows[tablet_id]["belongs_name"] == "Main"
    assert rows[tablet_id]["person_id"] is None and rows[main_id]["belongs_to"] is None
    # Main can't be moved away while another login belongs to them.
    with expect_error("move them first"):
        await manager.save(admin, main_id, name="Main", role_id=role, belongs_to="shared:new", shared_name="Home")
    # Leaving belongs_to out keeps it.
    await manager.save(admin, tablet_id, name="Tablet 2", role_id=role)
    assert manager._belongs[tablet_id] == f"person:{main_person['id']}"

    # A shared person: created by name, reused by the same name, never an HA person.
    with expect_error("1 to 60"):
        await manager.save(admin, hall_id, name="Hall", role_id=role, belongs_to="shared:new", shared_name="  ")
    assert "Hall" in {p["name"] for p in people.persons(hass)}, "nothing changes when the name is refused"
    await manager.save(admin, hall_id, name="Hall", role_id=role, belongs_to="shared:new", shared_name=" Home ")
    door_id = await manager.save(admin, None, name="Door", username="door", password="pw-door-12", role_id=role,
                                 belongs_to="shared:new", shared_name="home")
    await hass.async_block_till_done()
    catalog = manager.people_catalog()
    assert [item["name"] for item in catalog["shared"]] == ["Home"], catalog["shared"]
    shared_id = catalog["shared"][0]["id"]
    rows = {u["id"]: u for u in await manager.users(admin.id)}
    assert rows[hall_id]["belongs_to"] == rows[door_id]["belongs_to"] == shared_id
    assert rows[hall_id]["belongs_name"] == "Home"
    names = {p["name"] for p in people.persons(hass)}
    assert "Hall" not in names and "Home" not in names, names
    with expect_error("no longer exists"):
        await manager.save(admin, door_id, name="Door", role_id=role, belongs_to="shared:gone")
    with expect_error("no longer exists"):
        await manager.save(admin, door_id, name="Door", role_id=role, belongs_to="person:gone")

    # Renamed for every login; kept across a reload.
    await manager.rename_shared(shared_id, "Household")
    again = UserManager(hass, bridge)
    await again.load()
    rows = {u["id"]: u for u in await again.users(admin.id)}
    assert rows[door_id]["belongs_name"] == rows[hall_id]["belongs_name"] == "Household"
    assert rows[tablet_id]["belongs_name"] == "Main"
    again.stop()

    # Back to their own person; the last login leaving a shared person removes it.
    await manager.save(admin, hall_id, name="Hall", role_id=role, belongs_to=None)
    await manager.delete(admin, door_id)
    await hass.async_block_till_done()
    assert manager.people_catalog()["shared"] == [] and door_id not in manager._belongs
    assert hall_id not in manager._belongs
    # A link to a person deleted since counts as their own.
    await collection.async_delete_item(main_person["id"])
    await hass.async_block_till_done()
    rows = {u["id"]: u for u in await manager.users(admin.id)}
    assert rows[tablet_id]["belongs_to"] is None
    for user_id in (main_id, tablet_id, hall_id):
        await manager.delete(admin, user_id)
    manager.stop()
    await bridge.delete_role(role)


async def check_integration_gate(hass, bridge, admin, settings):
    """Other (custom) integrations, such as Easy Sidebar Pro: their commands and REST endpoints are
    refused for members until their role turns them on. Runs through HA's real websocket
    connection, so the hook on its dispatch is what's tested."""
    import logging
    from homeassistant.components.websocket_api.connection import ActiveConnection
    from homeassistant.helpers.http import HomeAssistantView, request_handler_factory
    from custom_components.access_manager.integration_gate import IntegrationGate, command_owner

    def custom(module, name):
        def handler(hass_, connection, msg):
            connection.send_result(msg["id"], {"by": name})
        handler.__module__ = module
        return handler

    handlers = hass.data.setdefault("websocket_api", {})
    original_get_states = handlers.get("get_states")
    added = {
        "easy_sidebar_pro/subscribe": custom("custom_components.easy_sidebar_pro.websocket", "esp"),
        "easy_sidebar_pro/save": custom("custom_components.easy_sidebar_pro.websocket", "esp"),
        "browser_mod_connect": custom("custom_components.browser_mod", "browser_mod"),
        "mystery/thing": custom("some_library.module", "mystery"),
        # A custom integration wrapping one of HA's own commands (as Access does): still HA's.
        "get_states": custom("custom_components.other_wrapper", "get_states"),
        "frontend/get_user_data": custom("custom_components.other_wrapper", "user_data"),
    }
    for command, handler in added.items():
        handlers[command] = (handler, False)
    assert command_owner("easy_sidebar_pro/save", added["easy_sidebar_pro/save"]) == "easy_sidebar_pro"
    assert command_owner("get_states", added["get_states"]) is None
    assert command_owner("config_entries/get", custom("custom_components.x", "x")) is None
    assert command_owner("access_manager/my_access", custom("custom_components.access_manager", "own")) is None
    assert command_owner("mystery/thing", added["mystery/thing"]) == "mystery"
    from homeassistant.components.websocket_api import commands as ha_commands
    assert command_owner("ping", ha_commands.handle_ping) is None

    class EasyApi(HomeAssistantView):
        url = "/api/easy_sidebar_pro/layout"
        name = "api:easy_sidebar_pro"
        requires_auth = True
        async def get(self, request):
            return web.Response(text="layout")
    EasyApi.__module__ = "custom_components.easy_sidebar_pro.http"
    app = hass.http.app
    view = EasyApi()
    app.router.add_get(view.url, request_handler_factory(hass, view, view.get))

    async def rest(user, method="GET"):
        route = next(r for res in app.router.resources() if res.canonical == EasyApi.url for r in res
                     if r.method == "GET")
        class Request(dict):
            match_info = {}
        request = Request({"hass_user": user, "ha_authenticated": True})
        request.method = method  # The gate reads the method; the stand-in view answers any.
        return await route._handler(request)

    guest = await hass.auth.async_create_user("Gate guest", group_ids=[FULL_ACCESS])
    role_id = await bridge.save_role(None, "Gate role", {}, {})
    await bridge.assign(guest.id, role_id)
    plain = await hass.auth.async_create_user("Plain user", group_ids=[FULL_ACCESS])  # No role: untouched.

    patcher = CommandPatcher(hass)
    gate = IntegrationGate(hass, settings)
    restore = gate.install(patcher)
    assert not patcher.missing, patcher.missing
    names = {item["domain"]: item for item in gate.catalog()}
    assert {"easy_sidebar_pro", "browser_mod", "mystery"} <= set(names), names
    assert names["easy_sidebar_pro"]["commands"] == 2 and names["easy_sidebar_pro"]["routes"] == 1, names
    assert "other_wrapper" not in names and "access_manager" not in names, names

    code = ActiveConnection.__init__.__code__  # Its signature differs between HA releases.
    parameters = set(code.co_varnames[:code.co_argcount + code.co_kwonlyargcount])
    def connect(user):
        sent = []
        kwargs = {"logger": logging.getLogger("test"), "hass": hass, "send_message": sent.append,
                  "user": user, "refresh_token": None, "remote": None}
        connection = ActiveConnection(**{key: value for key, value in kwargs.items() if key in parameters})
        counter = iter(range(1, 1000))
        def ask(command):
            sent.clear()
            connection.async_handle({"id": next(counter), "type": command})
            (reply,) = sent
            reply = json.loads(reply) if isinstance(reply, (bytes, str)) else reply
            return reply
        return ask

    member, boss, nobody = connect(guest), connect(admin), connect(plain)
    for command in ("easy_sidebar_pro/subscribe", "easy_sidebar_pro/save", "browser_mod_connect", "mystery/thing"):
        refused = member(command)
        assert not refused["success"] and refused["error"]["code"] == "unauthorized", (command, refused)
        assert boss(command)["success"], command
        assert nobody(command)["success"], command
    assert member("get_states")["success"] and member("frontend/get_user_data")["success"], "HA's own commands"
    assert member("access_manager/my_access")["success"]
    assert not member("nope/unknown")["success"]
    assert (await rest(guest)).status == 403
    assert (await rest(admin)).status == 200 and (await rest(plain)).status == 200
    # Turned on for the role: their commands and endpoints work, the others stay off.
    await settings.set(role_id, [], True, integrations=["easy_sidebar_pro"])
    assert member("easy_sidebar_pro/save")["success"] and (await rest(guest)).status == 200
    assert not member("browser_mod_connect")["success"]
    # One installed later starts off, and an integration re-registering a command is still caught.
    handlers["late_integration/do"] = (custom("custom_components.late_integration", "late"), False)
    assert not member("late_integration/do")["success"]
    handlers["easy_sidebar_pro/save"] = (custom("custom_components.easy_sidebar_pro.websocket", "esp2"), False)
    await settings.set(role_id, [], True)
    assert not member("easy_sidebar_pro/save")["success"]
    # Show only: members read (the layout set for everyone) but can't save or change anything.
    await settings.set(role_id, [], True, integrations_read=["easy_sidebar_pro"])
    assert settings.get(role_id)["integrations_read"] == ["easy_sidebar_pro"]
    assert member("easy_sidebar_pro/subscribe")["success"], "reading the layout is allowed"
    assert not member("easy_sidebar_pro/save")["success"], "saving is refused"
    handlers["easy_sidebar_pro/default/set"] = (custom("custom_components.easy_sidebar_pro.websocket", "d"), False)
    handlers["easy_sidebar_pro/collapsed"] = (custom("custom_components.easy_sidebar_pro.websocket", "c"), False)
    for name in ("get_layout", "get_reset", "list_send"):
        handlers[f"easy_sidebar_pro/{name}"] = (custom("custom_components.easy_sidebar_pro.websocket", name), False)
    assert member("easy_sidebar_pro/get_layout")["success"], "a listed read"
    for command in ("easy_sidebar_pro/default/set", "easy_sidebar_pro/collapsed",
                    "easy_sidebar_pro/get_reset", "easy_sidebar_pro/list_send"):
        assert not member(command)["success"], command
    assert not member("browser_mod_connect")["success"]
    assert (await rest(guest)).status == 200, "GET allowed with show only"
    assert (await rest(guest, "POST")).status == 403, "POST refused with show only"
    access = settings.popup_access(guest)
    assert access["sidebar_tools"] is False, access
    await settings.set(role_id, [], True, integrations=["easy_sidebar_pro"], integrations_read=["easy_sidebar_pro"])
    assert settings.get(role_id)["integrations_read"] == [], "On wins over show only"
    assert settings.popup_access(guest)["sidebar_tools"] is True
    await settings.set(role_id, [], True)
    for name in ("default/set", "collapsed", "get_layout", "get_reset", "list_send"):
        handlers.pop(f"easy_sidebar_pro/{name}", None)
    restore()
    assert member("easy_sidebar_pro/save")["success"], "dispatch hook not removed"
    assert (await rest(guest)).status == 200, "REST route not restored"
    for command in added:
        handlers.pop(command, None)
    handlers.pop("late_integration/do", None)
    if original_get_states:
        handlers["get_states"] = original_get_states
    await bridge.assign(guest.id, FULL_ACCESS)
    await bridge.delete_role(role_id)


async def check_admin_toggle(hass, bridge, admin):
    """HA's own Users page: turning Administrator on and off moves a user to the Users group,
    which would drop their role. Access puts the role back; a move to HA Default made in Access
    stays; a role dropped while Access was off comes back at start-up."""
    from custom_components.access_manager.users import UserManager
    settings = RoleSettings(hass)
    await settings.load()
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    role = await bridge.save_role(None, "Toggled", {}, {})
    uid = await manager.save(admin, None, name="Toggle", username="toggle", password="pw-toggle-1", role_id=role)
    user = await hass.auth.async_get_user(uid)
    groups = lambda: [g.id for g in user.groups]
    assert groups() == [role]
    await hass.auth.async_update_user(user, group_ids=["system-admin"])  # Administrator on, in HA
    await hass.async_block_till_done()
    assert groups() == ["system-admin"], "an admin made in HA stays an admin"
    await hass.auth.async_update_user(user, group_ids=[FULL_ACCESS])  # ...and off again
    await hass.async_block_till_done()
    assert groups() == [role], f"role not put back: {groups()}"
    await hass.auth.async_update_user(user, group_ids=[FULL_ACCESS])  # Straight to Users, in HA
    await hass.async_block_till_done()
    assert groups() == [role]
    # HA Default picked in Access is a real move.
    await manager.assign(uid, FULL_ACCESS)
    await hass.async_block_till_done()
    assert groups() == [FULL_ACCESS], "a move made in Access stays"
    await manager.assign(uid, role)
    await hass.async_block_till_done()
    # Dropped while Access was off: back at start-up, from the saved memory.
    manager.stop()
    await hass.auth.async_update_user(user, group_ids=[FULL_ACCESS])
    await hass.async_block_till_done()
    assert groups() == [FULL_ACCESS]
    again = UserManager(hass, bridge, settings)
    await again.load()
    await hass.async_block_till_done()
    assert groups() == [role], "role not put back at start-up"
    # A deleted role is forgotten: HA Default then.
    await again.assign(uid, FULL_ACCESS)
    await bridge.delete_role(role)
    await hass.auth.async_update_user(user, group_ids=[FULL_ACCESS])
    await hass.async_block_till_done()
    assert groups() == [FULL_ACCESS]
    assert again.diagnostics()["remembered_roles"] == 0 or uid not in again._roles
    await hass.auth.async_remove_user(user)
    await hass.async_block_till_done()
    assert uid not in again._roles
    again.stop()


async def check_no_group(hass, bridge, settings, entity_id):
    """A user in no group is listed as "none", reads nothing, and is limited like an unsaved role."""
    from custom_components.access_manager import diagnostics
    from custom_components.access_manager.const import DOMAIN
    from custom_components.access_manager.core_gate import CoreGate
    from custom_components.access_manager.users import UserManager
    nobody = await hass.auth.async_create_user("Nobody", group_ids=[])
    full = await hass.auth.async_create_user("Full", group_ids=[FULL_ACCESS])
    boss = await hass.auth.async_create_user("Boss", group_ids=["system-admin"])
    empty = await bridge.save_role(None, "Never saved", {}, {})
    member = await hass.auth.async_create_user("Member", group_ids=[empty])
    listed = {user["id"]: user for user in await bridge.users()}
    assert listed[nobody.id]["role"] == "none" and not listed[nobody.id]["admin"], listed[nobody.id]
    assert listed[full.id]["role"] == FULL_ACCESS and listed[boss.id]["admin"]
    assert not nobody.permissions.check_entity(entity_id, "read") and registry_filter.is_restricted(nobody)
    assert settings.for_user(nobody) == settings.for_user(member) is not None
    assert settings.popup_access(nobody) == settings.popup_access(member) is not None
    assert settings.for_user(full) is None and settings.for_user(boss) is None
    system = await hass.auth.async_create_system_user("Groupless system user")
    assert not system.groups and settings.for_user(system) is None and system.id not in listed
    await hass.auth.async_remove_user(system)
    named_none = await bridge.save_role(None, "None", {}, {})
    assert named_none == "none-2", named_none
    await bridge.delete_role(named_none)
    # A role made before 0.21.5 can have the id "none": its members do have a role.
    bridge._groups["none"] = type(bridge.role(empty))(id="none", name="None", policy={"entities": {}}, system_generated=False)
    legacy = await hass.auth.async_create_user("Legacy", group_ids=["none"])
    gate = CoreGate(hass, settings)
    async def nothing(call):
        """Any action HA doesn't check."""
    hass.services.async_register("shell_command", "no_group", nothing)
    assert gate.refuses_action(nobody, "shell_command", "no_group", {}), "actions are an allow list for them too"
    assert not gate.refuses_action(full, "shell_command", "no_group", {})
    hass.services.async_remove("shell_command", "no_group")
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    hass.data.update({DOMAIN: bridge, f"{DOMAIN}_settings": settings, f"{DOMAIN}_users": manager})
    try:
        report = await diagnostics.async_get_config_entry_diagnostics(hass, None)
    finally:
        for key in (DOMAIN, f"{DOMAIN}_settings", f"{DOMAIN}_users"):
            hass.data.pop(key, None)
    assert report["users"]["no_group"] == 1, report["users"]
    assert report["users"]["with_role"] == sum(role["members"] for role in report["roles"]), report
    assert report["roles"][[role["id"] for role in bridge.roles()].index("none")]["members"] == 1, report["roles"]
    await hass.auth.async_remove_user(legacy)
    await bridge.delete_role("none")
    await manager.assign(nobody.id, empty)
    listed = {user["id"]: user for user in await bridge.users()}
    assert listed[nobody.id]["role"] == empty, "a role can be assigned"
    for user in (nobody, full, boss, member):
        await hass.auth.async_remove_user(user)
    await bridge.delete_role(empty)
    await settings.remove(empty)
    manager.stop()


async def check_diagnostics(hass, bridge, admin, settings):
    """Download diagnostics: counts and versions only, no names, ids or entity ids."""
    from custom_components.access_manager import diagnostics
    from custom_components.access_manager.users import UserManager
    from custom_components.access_manager.const import DOMAIN
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    role = await bridge.save_role(None, "Secret Garden Role", {"living_room": "control"}, {})
    await settings.set_grants(role, {"areas": {"living_room": "control"}, "devices": {}, "entities": {}})
    uid = await manager.save(admin, None, name="Zelda Private", username="zeldap", password="pw-zelda-1", role_id=role)
    hass.data.update({DOMAIN: bridge, f"{DOMAIN}_settings": settings, f"{DOMAIN}_users": manager})
    try:
        report = await diagnostics.async_get_config_entry_diagnostics(hass, None)
    finally:
        for key in (DOMAIN, f"{DOMAIN}_settings", f"{DOMAIN}_users"):
            hass.data.pop(key, None)
    text = json.dumps(report)
    for secret in ("Secret Garden", "secret-garden", "Zelda", "zeldap", uid, admin.id, admin.name, "living_room", "light."):
        assert secret not in text, (secret, text)
    mine = next(r for r in report["roles"] if r["members"] == 1 and r["converted"])
    assert mine["areas"]["control"] == 1 and report["users"]["with_role"] >= 1, report
    await hass.auth.async_remove_user(await hass.auth.async_get_user(uid))
    await bridge.delete_role(role)
    await settings.remove(role)
    manager.stop()


async def check_uninstall(hass, bridge, admin):
    """Removed without the panel: roles stay, and Repairs names who is limited. Removed from the
    panel: members leave their roles for the group picked, get their own Local network only back,
    and the roles and Access's files go."""
    from homeassistant.helpers import issue_registry as ir
    from custom_components.access_manager import uninstall
    from custom_components.access_manager.users import UserManager
    from custom_components.access_manager.const import DOMAIN
    await ir.async_load(hass)
    settings = RoleSettings(hass)
    await settings.load()
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    role = await bridge.save_role(None, "Leaving", {}, {})
    await settings.set(role, [], local_only=True)
    one = await hass.auth.async_get_user(await manager.save(admin, None, name="Uno", username="uno", password="pw-uno-12", role_id=role))
    two = await hass.auth.async_get_user(await manager.save(admin, None, name="Dos", username="dos", password="pw-dos-12", role_id=role))
    await hass.async_block_till_done()
    assert one.local_only and manager.own_local(one.id) is False
    stray = await hass.auth.async_create_user("Stray admin", group_ids=["system-admin", role])

    await uninstall.report_left(hass, bridge)
    issue = ir.async_get(hass).async_get_issue(DOMAIN, uninstall.LEFT_ISSUE)
    assert issue and "Uno" in issue.translation_placeholders["names"] and issue.is_persistent, issue
    assert "Stray admin" not in issue.translation_placeholders["names"], "admins aren't limited"
    assert one.permissions.check_entity("light.nothing", "read") is False, "roles stay in force"

    moved = await uninstall.release(hass, bridge, manager, "off")
    await hass.async_block_till_done()
    assert {"Dos", "Stray admin", "Uno"} <= set(moved), moved  # With earlier checks' members.
    for user in (one, two):
        assert [g.id for g in user.groups] == ["system-read-only"] and not user.is_active and not user.local_only, user
    assert [g.id for g in stray.groups] == ["system-admin"] and stray.is_active, "admins keep admin and stay on"
    assert not any(r["id"] == role for r in bridge.roles()), "roles deleted"
    await uninstall.report_left(hass, bridge)
    assert ir.async_get(hass).async_get_issue(DOMAIN, uninstall.LEFT_ISSUE) is None
    await uninstall.forget(hass, [settings.store, manager.store])
    assert await settings.store.async_load() is None and await manager.store.async_load() is None
    for user in (one, two, stray):
        await hass.auth.async_remove_user(user)
    manager.stop()

    # HA Default and Read only choices.
    role = await bridge.save_role(None, "Leaving again", {}, {})
    manager = UserManager(hass, bridge, settings)
    await manager.load()
    three = await hass.auth.async_get_user(await manager.save(admin, None, name="Tres", username="tres", password="pw-tres-12", role_id=role))
    await uninstall.release(hass, bridge, manager, "full")
    await hass.async_block_till_done()
    assert [g.id for g in three.groups] == [FULL_ACCESS] and three.is_active, "HA Default: nobody puts the role back"
    await hass.auth.async_remove_user(three)
    try:
        await uninstall.release(hass, bridge, manager, "nope")
    except ValueError:
        pass
    else:
        raise AssertionError("unknown choice accepted")


async def check_storage_versions(hass):
    """Access's files: a newer minor version is read as it is; a newer major one stops setup
    without touching it."""
    from homeassistant.helpers.storage import Store, UnsupportedStorageVersionError
    from custom_components.access_manager.history import HistoryLog
    raw = Store(hass, 1, "access_manager.history", minor_version=7)
    await raw.async_save({"entries": [{"at": "2026-01-01T00:00:00+00:00", "by": "x", "text": "kept", "changes": []}]})
    log = HistoryLog(hass)
    await log.load()
    assert [e["text"] for e in log.entries()] == ["kept"], "newer minor version not read"
    newer = Store(hass, 2, "access_manager.history")
    await newer.async_save({"entries": []})
    try:
        await HistoryLog(hass).load()
    except UnsupportedStorageVersionError:
        pass
    else:
        raise AssertionError("a newer major version was read")
    await newer.async_remove()


async def check_core_gate(hass, bridge, admin, settings, living_room, bedroom):
    """HA's own commands that name an entity, device or statistic without checking permissions
    (camera streams, to-do lists, statistics, Repairs, dashboards, registry lookups): refused for
    members unless their role reads it; lists of floors, labels and statistics filtered.
    Through HA's real websocket connection, so the dispatch hook is what's tested."""
    import logging
    from homeassistant.components.websocket_api.connection import ActiveConnection
    from homeassistant.components.config import floor_registry as ws_floors, label_registry as ws_labels
    from homeassistant.helpers import floor_registry as fr, label_registry as lr
    from custom_components.access_manager.core_gate import CoreGate
    from custom_components.access_manager.integration_gate import IntegrationGate

    def core(name, reply=None, raw=False):
        def handler(hass_, connection, msg):
            if raw:  # As recorder does: a prebuilt message.
                connection.send_message(json_bytes({"id": msg["id"], "type": "result", "success": True, "result": reply}))
            else:
                connection.send_result(msg["id"], reply if reply is not None else {"by": name})
        handler.__module__ = f"homeassistant.components.{name.split('/')[0]}"
        return handler

    handlers = hass.data.setdefault("websocket_api", {})
    anything = lambda msg: msg  # Stand-ins take whatever HA's real command would.
    stand_ins = {command: (core(command), anything) for command in (
        "camera/stream", "camera/webrtc/offer", "todo/item/list", "todo/item/move", "recorder/statistics_during_period",
        "repairs/list_issues", "repairs/ignore_issue", "lovelace/config", "config/entity_registry/get",
        "config/device_registry/list_linked_devices", "shopping_list/items", "weather/subscribe_forecast",
        "call_service")}
    stand_ins["recorder/list_statistic_ids"] = (core("recorder/list_statistic_ids", [
        {"statistic_id": living_room}, {"statistic_id": bedroom}, {"statistic_id": "opower:import"}], raw=True), anything)
    saved = {command: handlers.get(command) for command in stand_ins}
    handlers.update(stand_ins)
    for registry in (fr, lr):
        if registry.DATA_REGISTRY not in hass.data:
            await registry.async_load(hass)
    for handler in (ws_floors.websocket_list_floors, ws_labels.websocket_list_labels):
        websocket_api.async_register_command(hass, handler)

    floors, labels = fr.async_get(hass), lr.async_get(hass)
    ground, attic = floors.async_create("Ground"), floors.async_create("Attic")
    areas = ar.async_get(hass)
    areas.async_update("living_room", floor_id=ground.floor_id)
    areas.async_update("bedroom", floor_id=attic.floor_id)
    shown, secret = labels.async_create("Shown"), labels.async_create("Secret")
    entities = er.async_get(hass)
    entities.async_update_entity(living_room, labels={shown.label_id})
    entities.async_update_entity(bedroom, labels={secret.label_id})
    devices = {entity_id: entities.async_get(entity_id).device_id for entity_id in (living_room, bedroom)}

    member_user = await hass.auth.async_create_user("Core guest", group_ids=[FULL_ACCESS])
    role_id = await bridge.save_role(None, "Core role", {"living_room": "read"}, {})
    await bridge.assign(member_user.id, role_id)
    await settings.set(role_id, ["home"], True)

    patcher = CommandPatcher(hass)
    gate = IntegrationGate(hass, settings)
    gate.core = CoreGate(hass, settings)
    assert set(gate.core.install(patcher)) == {"config/floor_registry/list", "config/label_registry/list",
                                                "recorder/list_statistic_ids"}, gate.core.filtered
    restore = gate.install(patcher)

    code = ActiveConnection.__init__.__code__
    parameters = set(code.co_varnames[:code.co_argcount + code.co_kwonlyargcount])
    def connect(user):
        sent = []
        kwargs = {"logger": logging.getLogger("test"), "hass": hass, "send_message": sent.append,
                  "user": user, "refresh_token": None, "remote": None}
        connection = ActiveConnection(**{key: value for key, value in kwargs.items() if key in parameters})
        counter = iter(range(1, 1000))
        def ask(command, **fields):
            sent.clear()
            connection.async_handle({"id": next(counter), "type": command, **fields})
            (reply,) = sent
            return json.loads(reply) if isinstance(reply, (bytes, str)) else reply
        return ask

    member, boss = connect(member_user), connect(admin)
    ok = lambda reply: reply["success"]
    refused = lambda reply: not reply["success"] and reply["error"]["code"] == "unauthorized"
    for command in ("camera/stream", "camera/webrtc/offer", "todo/item/list", "weather/subscribe_forecast",
                    "config/entity_registry/get"):
        assert refused(member(command, entity_id=bedroom)), command
        assert ok(member(command, entity_id=living_room)), (command, member(command, entity_id=living_room),
                                                            member_user.permissions.check_entity(living_room, "read"), [g.id for g in member_user.groups])
        assert ok(boss(command, entity_id=bedroom)), command
    assert refused(member("config/entity_registry/get", entity_ids=[living_room, bedroom]))
    assert refused(member("todo/item/move", entity_id=living_room, uid="x")), "See isn't enough to change a list"
    assert refused(member("config/device_registry/list_linked_devices", device_id=devices[bedroom]))
    assert ok(member("config/device_registry/list_linked_devices", device_id=devices[living_room]))
    # Statistics: an entity's need read; the others need the Energy page.
    assert refused(member("recorder/statistics_during_period", statistic_ids=[bedroom], start_time="x", period="hour"))
    assert ok(member("recorder/statistics_during_period", statistic_ids=[living_room], start_time="x", period="hour"))
    assert refused(member("recorder/statistics_during_period", statistic_ids=["opower:import"], start_time="x", period="hour"))
    assert [item["statistic_id"] for item in member("recorder/list_statistic_ids")["result"]] == [living_room]
    assert len(boss("recorder/list_statistic_ids")["result"]) == 3
    await settings.set(role_id, ["home", "energy"], True)
    assert ok(member("recorder/statistics_during_period", statistic_ids=["opower:import"], start_time="x", period="hour"))
    assert [item["statistic_id"] for item in member("recorder/list_statistic_ids")["result"]] == [living_room, "opower:import"]
    # Repairs: refused (they name devices, rooms and users); admins keep them.
    assert refused(member("repairs/list_issues")) and refused(member("repairs/ignore_issue", domain="x", issue_id="y", ignore=True))
    assert ok(boss("repairs/list_issues"))
    # Dashboards: only the role's pages.
    assert refused(member("lovelace/config")) and refused(member("lovelace/config", url_path="admin-dashboard"))
    await settings.set(role_id, ["home", "lovelace"], True)
    assert ok(member("lovelace/config")) and refused(member("lovelace/config", url_path="admin-dashboard"))
    # Shopping list: follows its to-do entity (none here).
    assert refused(member("shopping_list/items")) and ok(boss("shopping_list/items"))
    # Floors and labels: only those of what they can see.
    assert [f["floor_id"] for f in member("config/floor_registry/list")["result"]] == [ground.floor_id]
    assert {ground.floor_id, attic.floor_id} <= {f["floor_id"] for f in boss("config/floor_registry/list")["result"]}
    assert [label["label_id"] for label in member("config/label_registry/list")["result"]] == [shown.label_id]
    # Actions HA doesn't check: scene.apply/create set any entity, a script's own action runs it.
    scene = lambda service, **data: member("call_service", domain="scene", service=service, service_data=data)
    assert refused(scene("apply", entities={bedroom: "on"})), "scene.apply on a hidden entity"
    assert refused(scene("apply", entities={living_room: "on"})), "See isn't enough to set it"
    assert refused(scene("create", scene_id="x", snapshot_entities=[bedroom]))
    assert ok(scene("create", scene_id="x", snapshot_entities=[living_room]))
    assert refused(member("call_service", domain="script", service="open_garage", service_data={}))
    assert ok(member("call_service", domain="script", service="turn_on", service_data={})), "HA checks its target"
    assert ok(member("call_service", domain="light", service="turn_on", service_data={}))
    assert ok(boss("call_service", domain="scene", service="apply", service_data={"entities": {bedroom: "on"}}))
    await bridge.save_role(role_id, "Core role", {"living_room": "control"}, {})
    assert ok(scene("apply", entities={living_room: "on"})) and refused(scene("apply", entities=[living_room, bedroom]))
    await bridge.save_role(role_id, "Core role", {"living_room": "read"}, {})
    # Actions are an allow list for members: entity actions and admin actions go to HA's own
    # checks; any other action is refused unless it's on the short safe list or a custom
    # integration the role turns on.
    import functools
    from homeassistant.helpers import service as service_helper
    from custom_components.access_manager import core_gate
    async def nothing(call):
        return None
    hass.services.async_register("shell_command", "open_gate", nothing)
    hass.services.async_register("fake_lights", "turn_on", functools.partial(service_helper.entity_service_call, hass, {}, "x"))
    service_helper.async_register_admin_service(hass, "fake_admin", "wipe", nothing)
    for domain, service in (("homeassistant", "turn_on"), ("persistent_notification", "dismiss"), ("my_custom", "do"),
                            ("shopping_list", "add_item")):
        if not hass.services.has_service(domain, service):
            hass.services.async_register(domain, service, nothing)
    assert core_gate.action_kind(hass, "fake_lights", "turn_on") == core_gate.ENTITY
    assert core_gate.action_kind(hass, "fake_admin", "wipe") == core_gate.ADMIN
    assert core_gate.action_kind(hass, "shell_command", "open_gate") == core_gate.OTHER
    assert core_gate.action_kind(hass, "nope", "nothing") is None
    act = lambda domain, service, **data: member("call_service", domain=domain, service=service, service_data=data)
    assert refused(act("shell_command", "open_gate")), "a targetless action"
    assert ok(boss("call_service", domain="shell_command", service="open_gate", service_data={}))
    assert ok(act("fake_lights", "turn_on")) and ok(act("fake_admin", "wipe")), "HA checks these itself"
    assert ok(act("homeassistant", "turn_on")) and ok(act("nope", "nothing"))
    await settings.set(role_id, ["home", "lovelace"], False)
    assert refused(act("persistent_notification", "dismiss")), "notifications off"
    await settings.set(role_id, ["home", "lovelace"], True)
    assert ok(act("persistent_notification", "dismiss"))
    assert refused(act("shopping_list", "add_item", name="milk"))
    real_custom = core_gate.custom_integration
    core_gate.custom_integration = lambda hass_, domain: domain == "my_custom"
    try:
        assert refused(act("my_custom", "do")), "off for the role"
        await settings.set(role_id, ["home", "lovelace"], True, integrations_read=["my_custom"])
        assert refused(act("my_custom", "do")), "Show only doesn't run actions"
        await settings.set(role_id, ["home", "lovelace"], True, integrations=["my_custom"])
        assert ok(act("my_custom", "do"))
    finally:
        core_gate.custom_integration = real_custom
    # Allowed actions: by name, for the role; suggestions come from the role's dashboards.
    from custom_components.access_manager import actions as allowed_actions
    await settings.set(role_id, ["home", "lovelace"], True, actions=["shell_command.open_gate", "bad name", "NOTIFY.X"])
    assert settings.get(role_id)["actions"] == ["notify.x", "shell_command.open_gate"], settings.get(role_id)["actions"]
    assert ok(act("shell_command", "open_gate")), "allowed by name"
    assert refused(act("my_custom", "do")), "only the ones named"
    config = {"views": [{"cards": [
        {"type": "button", "tap_action": {"action": "perform-action", "perform_action": "shell_command.open_gate"}},
        {"type": "button", "hold_action": {"action": "call-service", "service": "my_custom.do"}},
        {"type": "button", "tap_action": {"action": "perform-action", "perform_action": "fake_lights.turn_on"}},
        {"type": "vertical-stack", "cards": [{"type": "button", "double_tap_action": {
            "action": "perform-action", "perform_action": "homeassistant.turn_on"}}]},
        {"type": "markdown", "tap_action": {"action": "perform-action", "perform_action": "{{ bad }}"}}]}]}
    assert allowed_actions.found_in(config) == {"shell_command.open_gate", "my_custom.do", "fake_lights.turn_on",
                                                "homeassistant.turn_on"}
    from homeassistant.components.lovelace.const import LOVELACE_DATA
    class Dashboard:
        def __init__(self, config):
            self.config = config
        async def async_load(self, force):
            if self.config is None:
                raise ValueError("empty")
            return self.config
    saved_lovelace = hass.data.get(LOVELACE_DATA)
    hass.data[LOVELACE_DATA] = SimpleNamespace(dashboards={None: Dashboard(config), "empty": Dashboard(None)})
    try:
        items = {item["action"]: item for item in await allowed_actions.catalog(hass, [settings.get(role_id)])}
    finally:
        if saved_lovelace is None:
            hass.data.pop(LOVELACE_DATA, None)
        else:
            hass.data[LOVELACE_DATA] = saved_lovelace
    assert items["shell_command.open_gate"]["dashboards"] == ["lovelace"]
    assert "my_custom.do" in items and "fake_lights.turn_on" not in items and "homeassistant.turn_on" not in items, items
    assert items["notify.x"]["missing"] and items["notify.x"]["dashboards"] == [], "a listed one that is gone"
    assert "shell_command.open_gate" in allowed_actions.all_actions(hass) and "fake_lights.turn_on" not in allowed_actions.all_actions(hass)
    await settings.set(role_id, ["home", "lovelace"], True)
    for domain, service in (("shell_command", "open_gate"), ("fake_lights", "turn_on"), ("fake_admin", "wipe"), ("my_custom", "do")):
        hass.services.async_remove(domain, service)
    # Commands Access already handles keep their own handling.
    assert not gate.core.refuses(member_user, {"type": "subscribe_entities", "entity_ids": [bedroom]}), "HA filters these"
    assert not gate.core.refuses(member_user, {"type": "logbook/get_events", "entity_ids": [bedroom]}), "guards.py narrows these"
    # A filtered list HA registers only later can't be filtered: refused rather than leaked.
    late = CoreGate(hass, settings)
    assert late.refuses(member_user, {"type": "config/category_registry/list", "scope": "x"})
    assert not late.refuses(admin, {"type": "config/category_registry/list", "scope": "x"})

    restore()
    patcher.restore()
    assert ok(member("camera/stream", entity_id=bedroom)), "dispatch hook not removed"
    for command, original in saved.items():
        if original is None:
            handlers.pop(command, None)
        else:
            handlers[command] = original
    await hass.auth.async_remove_user(member_user)
    await bridge.delete_role(role_id)
    await settings.remove(role_id)
    entities.async_update_entity(living_room, labels=set())
    entities.async_update_entity(bedroom, labels=set())


async def check_hide_user(hass, bridge, admin):
    """Hiding a user round-trips while Access is on, and says so plainly while it is disabled."""
    from custom_components.access_manager import ws_hide_user
    websocket_api.async_register_command(hass, ws_hide_user)
    handler, schema = hass.data["websocket_api"]["access_manager/hide_user"]
    member = await hass.auth.async_create_user("Hidden flag", group_ids=[FULL_ACCESS])

    async def hide(user, hidden):
        connection = Connection(user)
        connection.async_handle_exception = lambda msg, err: (_ for _ in ()).throw(err)
        errors = []
        send_error = connection.send_error
        connection.send_error = lambda msg_id, code, text: (errors.append(text), send_error(msg_id, code, text))
        handler(hass, connection, schema({"id": 9, "type": "access_manager/hide_user",
                                          "user_id": member.id, "hidden": hidden}))
        await hass.async_block_till_done(wait_background_tasks=True)
        (reply,) = connection.sent
        return reply, errors

    settings = RoleSettings(hass)
    await settings.load()
    hass.data.update({"access_manager": bridge, "access_manager_settings": settings})
    for hidden in (True, False):
        reply, _errors = await hide(admin, hidden)
        assert reply["success"] and reply["result"] == {}, reply
        assert (member.id in settings.hidden_users) is hidden, settings.hidden_users
    try:
        await hide(member, True)
    except Unauthorized:
        pass
    else:
        raise AssertionError("a non-admin hid a user")
    assert member.id not in settings.hidden_users
    # Disabled: unloading the entry drops these.
    for key in ("access_manager", "access_manager_settings"):
        hass.data.pop(key)
    reply, errors = await hide(admin, True)
    assert reply == {"id": 9, "success": False, "error": "access_manager_error"}, reply
    assert errors == ["Access Manager is disabled."], errors
    await hass.auth.async_remove_user(member)


async def main():
    with TemporaryDirectory() as directory:
        hass = HomeAssistant(directory)
        hass.config_entries = config_entries.ConfigEntries(hass, {})
        await hass.config_entries.async_initialize()
        await ar.async_load(hass)
        dr.async_setup(hass) if hasattr(dr, "async_setup") else None
        await dr.async_load(hass)
        await er.async_load(hass)
        hass.auth = await auth_manager_from_config(hass, [{"type": "homeassistant"}], [])
        try:
            entry = await add_entry(hass)
            areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
            for area_name in ("Living room", "Bedroom"):
                area = areas.async_create(area_name)
                device = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("demo", area.id)})
                devices.async_update_device(device.id, area_id=area.id)
                entities.async_get_or_create("light", "demo", area.id, device_id=device.id, config_entry=entry)
            entities.async_get_or_create("sensor", "demo", "loose", config_entry=entry)
            living_room = entities.async_get_entity_id("light", "demo", "living_room")
            bedroom = entities.async_get_entity_id("light", "demo", "bedroom")
            loose = entities.async_get_entity_id("sensor", "demo", "loose")

            await hass.auth.async_create_user("Owner", group_ids=["system-admin"])  # first user is the owner
            guest = await hass.auth.async_create_user("Guest", group_ids=[FULL_ACCESS])
            assert not guest.is_owner
            admin = await hass.auth.async_create_user("Admin", group_ids=["system-admin"])
            bridge = AuthBridge(hass)
            assert guest.permissions.check_entity(bedroom, "read"), "Users group should start with full access"

            role_id = await bridge.save_role(None, "Guest access", {"living_room": "control"}, {loose: "read"})
            assert role_id == "guest-access"
            await bridge.assign(guest.id, role_id)
            perms = guest.permissions
            assert perms.check_entity(living_room, "control")
            assert not perms.check_entity(bedroom, "read"), "Hidden area leaked"
            assert perms.check_entity(loose, "read") and not perms.check_entity(loose, "control")

            # Registry lists: guest learns nothing about the hidden room; admin sees everything.
            for handler in (ws_areas.websocket_list_areas, ws_devices.websocket_list_devices,
                            ws_entities.websocket_list_entities, ws_entities.websocket_list_entities_for_display):
                websocket_api.async_register_command(hass, handler)
            everything = registry_view(hass, admin)
            patcher = CommandPatcher(hass)
            assert len(registry_filter.install(patcher)) == 4
            living_room_device = entities.async_get(living_room).device_id
            assert registry_view(hass, guest) == ({"living_room"}, {living_room_device}, {living_room, loose}, {living_room, loose}), registry_view(hass, guest)
            assert registry_view(hass, admin) == everything and "bedroom" in everything[0] and bedroom in everything[2]
            patcher.restore()
            assert registry_view(hass, guest) == everything, "originals not restored"

            # Pages, Activity and notifications per role.
            for entity_id in (living_room, bedroom, loose):
                hass.states.async_set(entity_id, "on")
            panels = {key: {"url_path": key} for key in
                      ("home", "lovelace", "logbook", "history", "media-browser", "profile", "notfound", "config",
                       "_my_redirect", "untitled-panel")}
            fake(hass, "get_panels", panels)
            hass.data["frontend_panels"] = {key: SimpleNamespace(
                require_admin=key == "config", sidebar_icon=None,
                sidebar_title=None if key in ("lovelace", "notfound", "profile", "_my_redirect", "untitled-panel")
                else key) for key in panels}
            assert [p["url_path"] for p in guards.page_catalog(hass)] == [
                "home", "logbook", "lovelace", "history", "media-browser"], guards.page_catalog(hass)
            logbook_seen = fake(hass, "logbook/get_events", ["event"])
            fake(hass, "history/history_during_period", {})
            fake(hass, "media_source/browse_media", {})
            # Assist: HA's real exposed-entities store, with all three entities exposed. The stand-in
            # commands record what Assist would see, during the request and in a task it starts.
            from homeassistant.components.homeassistant.const import DATA_EXPOSED_ENTITIES
            from homeassistant.components.homeassistant.exposed_entities import (
                ExposedEntities, async_expose_entity, async_should_expose)
            exposed = ExposedEntities(hass)
            await exposed.async_initialize()
            hass.data[DATA_EXPOSED_ENTITIES] = exposed
            for entity_id in (living_room, bedroom, loose):
                async_expose_entity(hass, "conversation", entity_id, True)
            assist_seen = []
            def assist_sees():
                assist_seen.append({e for e in (living_room, bedroom, loose)
                                    if async_should_expose(hass, "conversation", e)})
            def assist_probe(hass_, connection, msg):
                assist_sees()
                async def later():  # Like HA's pipeline: work in a task the request started.
                    assist_sees()
                hass.async_create_task(later())
                connection.send_result(msg["id"], {"response": "ok"})
            for command in ("conversation/process", "assist_pipeline/run"):
                hass.data["websocket_api"][command] = (assist_probe, None)
            fake(hass, "render_template", None)
            fake(hass, "subscribe_condition", None)
            for command in ("person/update_own_profile", "config/auth_provider/homeassistant/change_password",
                            "auth/setup_mfa", "auth/long_lived_access_token", "auth/delete_refresh_token",
                            "auth/delete_all_refresh_tokens", "frontend/set_user_data"):
                fake(hass, command, None)
            from homeassistant.components import search as ha_search
            websocket_api.async_register_command(hass, ha_search.websocket_search_related)
            def related(user, item_type, item_id):
                # Fields as HA's schema delivers them (coerced enum, default filled in).
                return send(hass, "search/related", user, item_type=ha_search.ItemType(item_type),
                            item_id=item_id, include_disabled_entities=False)[0]
            from homeassistant.components import persistent_notification as pn
            websocket_api.async_register_command(hass, pn.websocket_subscribe_notifications)
            websocket_api.async_register_command(hass, pn.websocket_get_notifications)
            app = web.Application()
            async def ok(request):
                return web.Response(text="ok")
            app.router.add_get("/api/logbook", ok)
            app.router.add_get("/api/events", ok)
            app.router.add_get("/api/history/period", ok)
            async def conversation_ok(request):
                assist_sees()
                return web.Response(text="ok")
            app.router.add_post("/api/conversation/process", conversation_ok)
            hass.http = SimpleNamespace(app=app)
            settings = RoleSettings(hass)
            await settings.load()
            from custom_components.access_manager import ws_my_access
            hass.data["access_manager_settings"] = settings
            websocket_api.async_register_command(hass, ws_my_access)
            patcher = CommandPatcher(hass)
            registry_filter.install(patcher)
            wrapped = guards.install(patcher, settings)
            restore_assist = assist_filter.install(patcher)
            assert not {assist_filter.EXPOSED, assist_filter.NAMES, assist_filter.MATCHING, assist_filter.ACTIONS, assist_filter.RECOGNITION} & set(patcher.missing), patcher.missing
            assert {"get_panels", "logbook/get_events", "history/history_during_period", "media_source/browse_media",
                    "persistent_notification/subscribe", "persistent_notification/get", "conversation/process",
                    "assist_pipeline/run", "search/related", "render_template", "subscribe_condition"} <= set(wrapped), wrapped
            assert "extract_from_target" not in patcher.missing, "optional commands HA lacks aren't reported"
            # Templates and conditions read every entity's state: refused for restricted users only.
            for command in ("render_template", "subscribe_condition"):
                assert not send(hass, command, guest)[0]["success"], f"{command} must be refused for a guest"
                assert send(hass, command, admin)[0]["success"], f"{command} must work for admins"
            # ...except a template that only shows what the card sent (a greeting with their name).
            card = {"user": "Guest", "config": {"title": "Hi"}}
            for template in ("Welcome {{ user }}", "{{ user | upper }}!", "{% if user %}Hi {{ user }}{% endif %}",
                             "{{ config.title ~ ' ' ~ user | default('there') }}"):
                assert send(hass, "render_template", guest, template=template, variables=card)[0]["success"], template
            for template in ("{{ states('light.x') }}", "{{ states.light | list }}", "{{ now() }}", "{{ user.__class__ }}",
                             "{{ user.upper() }}", "{% for s in states %}{{ s }}{% endfor %}", "{% set x = 1 %}{{ x }}",
                             "{{ user | map(attribute='x') }}", "{{ is_state('light.x', 'on') }}", "{{ other }}", "{{ user "):
                assert not send(hass, "render_template", guest, template=template, variables=card)[0]["success"], template
            assert not send(hass, "render_template", guest, template="{{ user }}")[0]["success"], "no variables sent"
            assert not send(hass, "subscribe_condition", guest, template="{{ user }}", variables=card)[0]["success"]
            # search/related has no permission check in HA: hidden rooms and devices stay hidden.
            full = related(admin, "area", "bedroom")["result"]
            assert bedroom in full.get("entity", []) and full.get("device"), full
            assert related(guest, "area", "bedroom")["result"] == {}, "hidden room leaked through search"
            assert related(guest, "entity", bedroom)["result"] == {}
            living_room_related = related(guest, "area", "living_room")["result"]
            assert living_room_related == {"device": [entities.async_get(living_room).device_id], "entity": [living_room]}, living_room_related

            async def rest(path, user):
                route = next(r for res in app.router.resources() if res.canonical == path for r in res)
                return await route._handler({"hass_user": user})

            # No settings saved yet: an allow list too. The role gets what a new role starts with:
            # no pages, only the features that can't change HA, and no other integrations.
            assert set(send(hass, "get_panels", guest)[0]["result"]) == {"profile", "notfound", "_my_redirect", "config"}
            assert send(hass, "media_source/browse_media", guest)[0]["error"] == "unauthorized"
            assert send(hass, "persistent_notification/get", guest)[0]["result"] == []
            assert not send(hass, "conversation/process", guest, text="hi")[0]["success"]
            assert send(hass, "access_manager/my_access", guest)[0]["result"] == {
                "history_data": True, "activity_data": True, "history_page": False, "activity_page": False,
                "assist": False, "search": True, "edit_dashboard": False, "sidebar_tools": False,
                "profile": ["page", "sign_out", "language", "region", "browser"]}
            assert settings.get(role_id)["integrations"] == []
            assert send(hass, "access_manager/my_access", admin)[0]["result"] is None
            await settings.set(role_id, ["lovelace", "history"], False, activity_data=False)
            # An allow list: HA's own routes (notfound, the my-link redirect) and admin-only panels are
            # never removed by a role; a panel with no sidebar title that an integration adds is.
            assert set(send(hass, "get_panels", guest)[0]["result"]) == {"lovelace", "history", "profile",
                                                                       "notfound", "_my_redirect", "config"}
            assert set(send(hass, "get_panels", admin)[0]["result"]) == set(panels)
            for command in ("logbook/get_events", "media_source/browse_media"):
                assert send(hass, command, guest, start_time="x")[0]["error"] == "unauthorized", command
                assert send(hass, command, admin, start_time="x")[0]["success"], command
            assert send(hass, "history/history_during_period", guest)[0]["success"]
            # Device data without its sidebar page: popups keep history, the page is gone.
            await settings.set(role_id, ["lovelace"], False)
            assert "history" not in send(hass, "get_panels", guest)[0]["result"]
            assert send(hass, "history/history_during_period", guest)[0]["success"]
            assert send(hass, "access_manager/my_access", guest)[0]["result"] == {
                "history_data": True, "activity_data": True, "history_page": False, "activity_page": False,
                "assist": True, "search": True, "edit_dashboard": True, "sidebar_tools": False, "profile": list(PROFILE_PARTS)}
            # A page listed as allowed still disappears when its device data is off.
            await settings.set(role_id, ["lovelace", "history"], False, history_data=False)
            assert "history" not in send(hass, "get_panels", guest)[0]["result"]
            assert send(hass, "access_manager/my_access", guest)[0]["result"]["history_page"] is False
            # Activity allowed: HA's (unfiltered) logbook only ever receives what the guest can read.
            await settings.set(role_id, ["lovelace", "logbook"], False, history_data=False)
            assert send(hass, "logbook/get_events", guest, start_time="x")[0]["success"]
            assert logbook_seen[-1]["entity_ids"] == sorted([loose, living_room]), logbook_seen[-1]
            count = len(logbook_seen)
            assert send(hass, "logbook/get_events", guest, start_time="x", entity_ids=[bedroom])[0]["result"] == []
            assert len(logbook_seen) == count, "hidden entity reached the logbook"
            send(hass, "logbook/get_events", admin, start_time="x")
            assert "entity_ids" not in logbook_seen[-1], "admin request was altered"
            assert send(hass, "history/history_during_period", guest)[0]["error"] == "unauthorized"
            # Notifications hidden for the role, untouched for admins.
            pn.async_create(hass, "Bedroom door opened", "Alert", "n1")
            reply = send(hass, "persistent_notification/subscribe", guest)
            assert reply[0]["success"] and reply[1]["event"] == {"type": "current", "notifications": {}}, reply
            assert send(hass, "persistent_notification/get", guest)[0]["result"] == []
            reply = send(hass, "persistent_notification/subscribe", admin)
            assert "n1" in json.dumps(reply), reply
            # Dashboard menu: Assist and Search on by default, refusable per role; admins unaffected.
            assert send(hass, "conversation/process", guest, text="hi")[0]["success"]
            assert (await rest("/api/conversation/process", guest)).status == 200
            # Assist sees only the guest's own devices, in the request, its tasks and over REST.
            await hass.async_block_till_done()
            assert assist_seen[-3:] == [{living_room, loose}] * 3, assist_seen
            assert send(hass, "assist_pipeline/run", guest)[0]["success"]
            await hass.async_block_till_done()
            assert assist_seen[-2:] == [{living_room, loose}] * 2, assist_seen
            assert send(hass, "assist_pipeline/run", admin)[0]["success"]
            await hass.async_block_till_done()
            assert assist_seen[-2:] == [{living_room, bedroom, loose}] * 2, assist_seen
            assist_sees()
            assert assist_seen[-1] == {living_room, bedroom, loose}, "filter leaked outside a request"
            # HA's built-in agent caches the names it understands for everyone: built unfiltered.
            from homeassistant.components.conversation.default_agent import DefaultAgent
            agent = SimpleNamespace(hass=hass)
            everyone = list(DefaultAgent._get_entity_name_tuples(agent, True))
            assert [names[2]["domain"] for names in everyone].count("light") == 2, everyone  # Both rooms' lights.
            assert list(assist_filter.as_user(guest, lambda: DefaultAgent._get_entity_name_tuples(agent, True))) == everyone
            await settings.set(role_id, ["lovelace", "logbook"], False, history_data=False,
                               assist=False, search=False, edit_dashboard=False)
            for command, fields in (("conversation/process", {"text": "hi"}), ("assist_pipeline/run", {}),
                                    ("search/related", {"item_type": ha_search.ItemType("area"), "item_id": "living_room",
                                                       "include_disabled_entities": False})):
                assert send(hass, command, guest, **fields)[0]["error"] == "unauthorized", command
                assert send(hass, command, admin, **fields)[0]["success"], command
            assert (await rest("/api/conversation/process", guest)).status == 403
            assert (await rest("/api/conversation/process", admin)).status == 200
            menu = send(hass, "access_manager/my_access", guest)[0]["result"]
            assert (menu["assist"], menu["search"], menu["edit_dashboard"]) == (False, False, False), menu
            restore_assist()
            assert assist_filter.as_user(guest, lambda: async_should_expose(hass, "conversation", bedroom)),                 "Assist filter not removed"
            assert "async_should_expose" not in vars(exposed)
            await settings.set(role_id, ["lovelace", "logbook"], False, history_data=False)
            # REST: the unfiltered logbook is refused to restricted users; history follows device history.
            assert (await rest("/api/logbook", guest)).status == 403
            assert (await rest("/api/events", guest)).status == 403, "event types hidden from restricted users"
            assert (await rest("/api/events", admin)).status == 200
            assert (await rest("/api/logbook", admin)).status == 200
            assert (await rest("/api/history/period", guest)).status == 403
            await settings.set(role_id, None, True)
            assert (await rest("/api/history/period", guest)).status == 200
            assert send(hass, "persistent_notification/get", guest)[0]["result"] != []
            # Role settings survive a reload of their store.
            await settings.set(role_id, ["lovelace"], False)
            reloaded_settings = RoleSettings(hass)
            await reloaded_settings.load()
            assert reloaded_settings.get(role_id) == {"pages": ["lovelace"], "profile": list(PROFILE_PARTS), "notifications": False,
                                              "default_duration": None, "local_only": False, "limits": {}, "integrations": [], "integrations_read": [], "actions": [],
                                                      "history_data": True, "activity_data": True,
                                                      "assist": True, "search": True, "edit_dashboard": True}
            await settings.set(role_id, None, True)
            # The panel's Hidden users list survives a reload and doesn't change anyone's access.
            await settings.set_user_hidden(guest.id, True)
            assert reloaded_settings.hidden_users == []
            hidden_reload = RoleSettings(hass)
            await hidden_reload.load()
            assert hidden_reload.hidden_users == [guest.id]
            assert hidden_reload.get(role_id)["pages"] is None
            assert settings.for_user(guest) is not None
            await settings.set_user_hidden(guest.id, False)
            assert settings.hidden_users == []

            # Pages are an allow list: an "every page" role from before gets today's pages, once,
            # and a page added after that stays off.
            assert await settings.pin_pages(["home", "lovelace"]) == [role_id]
            assert settings.get(role_id)["pages"] == ["home", "lovelace"]
            assert await settings.pin_pages(["home", "lovelace", "new-page"]) == []
            assert not settings.allows_page(guest, "new-page") and settings.allows_page(guest, "home")

            # Profile page: parts that are off are refused by HA; the page goes like any page.
            assert {"person/update_own_profile", "auth/long_lived_access_token", "auth/setup_mfa",
                    "frontend/set_user_data"} <= set(wrapped), wrapped
            await settings.set(role_id, ["lovelace"], True, profile=["page", "sign_out", "theme", "language"])
            assert send(hass, "access_manager/my_access", guest)[0]["result"]["profile"] == ["page", "sign_out", "theme", "language"]
            assert "profile" in send(hass, "get_panels", guest)[0]["result"]
            for command, fields in (("person/update_own_profile", {"name": "X"}),
                                    ("config/auth_provider/homeassistant/change_password", {}),
                                    ("auth/setup_mfa", {}), ("auth/long_lived_access_token", {}),
                                    ("auth/delete_all_refresh_tokens", {}),
                                    ("auth/delete_refresh_token", {"refresh_token_id": "nope"}),
                                    ("frontend/set_user_data", {"key": "sidebar", "value": {}})):
                assert send(hass, command, guest, **fields)[0]["error"] == "unauthorized", command
                assert send(hass, command, admin, **fields)[0]["success"], command
            assert send(hass, "frontend/set_user_data", guest, key="language", value={})[0]["success"]
            assert send(hass, "frontend/set_user_data", guest, key="core", value={})[0]["success"]
            # Deleting one of their long-lived tokens follows the tokens part, not signed-in devices.
            await settings.set(role_id, ["lovelace"], True, profile=["page", "tokens"])
            client = await hass.auth.async_create_refresh_token(guest, client_name="script",
                                                                token_type="long_lived_access_token")
            assert send(hass, "auth/delete_refresh_token", guest, refresh_token_id=client.id)[0]["success"]
            assert send(hass, "auth/long_lived_access_token", guest)[0]["success"]
            # Page off: gone from the sidebar, and every part with it.
            await settings.set(role_id, ["lovelace"], True, profile=["tokens", "language"])
            assert "profile" not in send(hass, "get_panels", guest)[0]["result"]
            assert send(hass, "access_manager/my_access", guest)[0]["result"]["profile"] == []
            assert send(hass, "auth/long_lived_access_token", guest)[0]["error"] == "unauthorized"
            assert send(hass, "frontend/set_user_data", guest, key="language", value={})[0]["error"] == "unauthorized"
            assert "profile" in send(hass, "get_panels", admin)[0]["result"]
            await settings.set(role_id, None, True)

            # Edit while the user is "signed in": same User object, no restart.
            await bridge.save_role(role_id, "Guest access", {"living_room": "control", "bedroom": "read"}, {})
            perms = guest.permissions
            assert perms.check_entity(bedroom, "read") and not perms.check_entity(bedroom, "control")
            assert not perms.check_entity(loose, "read")

            # Moving a device out of a granted area revokes it after the registry event.
            bedroom_device = devices.async_get(entities.async_get(bedroom).device_id)
            devices.async_update_device(bedroom_device.id, area_id=None)
            await bridge.invalidate()
            assert not guest.permissions.check_entity(bedroom, "read"), "Area grant survived device move"

            with expect_error("Administrators"):
                await bridge.assign(admin.id, role_id)
            with expect_error("Move this role's users"):
                await bridge.delete_role(role_id)
            with expect_error("Role not found"):
                await bridge.save_role("system-users", "Users", {}, {})

            listed = {user["name"]: user for user in await bridge.users()}
            assert listed["Guest"]["role"] == role_id and listed["Admin"]["admin"]

            # Persisted in HA's own format and reloaded by HA's own loader.
            saved = hass.auth._store._data_to_save()
            group = next(g for g in saved["groups"] if g["id"] == role_id)
            assert group["policy"] == {"entities": {"area_ids": {"living_room": True, "bedroom": {"read": True}}}}, group
            await hass.auth._store._store.async_save(saved)
            reloaded = await auth_manager_from_config(hass, [{"type": "homeassistant"}], [])
            again = await reloaded.async_get_user(guest.id)
            assert [g.id for g in again.groups] == [role_id] and again.groups[0].policy == group["policy"]

            await bridge.assign(guest.id, FULL_ACCESS)
            await bridge.delete_role(role_id)
            assert role_id not in {r["id"] for r in bridge.roles()}
            assert guest.permissions.check_entity(bedroom, "read")
            await check_users(hass, bridge, admin)
            await check_people(hass, bridge, admin)
            await check_device_overrides(hass, bridge, entry, living_room, bedroom)
            await check_new_device_notice(hass, bridge, entry)
            await check_compat(hass)
            await check_role_local(hass, bridge, admin)
            await check_default_role(hass, bridge, admin)
            await check_hide_user(hass, bridge, admin)
            await check_password_migration(hass, bridge)
            await check_limits(hass, bridge, admin, living_room)
            await check_sign_in(hass, bridge, admin)
            await check_integration_gate(hass, bridge, admin, settings)
            await check_core_gate(hass, bridge, admin, settings, living_room, bedroom)
            await check_admin_toggle(hass, bridge, admin)
            await check_diagnostics(hass, bridge, admin, settings)
            await check_no_group(hass, bridge, settings, bedroom)
            await check_storage_versions(hass)
            patcher.restore()
            assert send(hass, "persistent_notification/get", guest)[0]["result"] != []
            assert (await rest("/api/logbook", guest)).status == 200, "REST route not restored"
            assert (await rest("/api/events", guest)).status == 200, "events route restored"
            await check_uninstall(hass, bridge, admin)  # Last: it removes every role.
            print("HA runtime: auth store, registries, registry-list filtering, pages, Activity, notifications, "
                  "REST, live edits, admin guard, reload, users (CRUD, access windows, temporary passwords), several users as one person, version warning, device and entity exceptions, new-device notices, role local-only, default role, password migration, action limits, preview, extend, sign-in codes, other integrations, HA's unchecked commands, actions allow list, allowed actions, Administrator switch, diagnostics, users in no group, storage versions, uninstall passed")
        finally:
            await hass.async_stop(force=True)


if __name__ == "__main__":
    asyncio.run(main())
