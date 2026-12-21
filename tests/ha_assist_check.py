"""Run with an installed Home Assistant: a member's Assist, end to end, through HA's own agent.

HA's real conversation agent, intents, LLM API, exposed entities, permission engine and
render_template handler, with real light and sensor entities. A member whose role has the living
room light (control), the hallway sensor (view only) and the porch light (view only):

- Assist answers about and acts on their own devices only: it neither finds nor controls the
  bedroom light outside their role, and says so in the same words as for a device that
  doesn't exist.
- View-only devices can be read but not controlled: Assist tells them the sensor's value and
  refuses to switch the porch light, which keeps its state.
- Templates: only those using what the card sent (their name, the card's config) render; any
  that reads Home Assistant is refused, even with the same variables sent.

No network, no live configuration. Needs the conversation agent's requirements (hassil,
home-assistant-intents), as in HA's container image.
"""
import asyncio
from contextlib import nullcontext
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from homeassistant import config_entries
from homeassistant.auth import auth_manager_from_config
from homeassistant.components import websocket_api
from homeassistant.components.light import ColorMode, LightEntity
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.const import UnitOfTemperature, __version__ as HA_VERSION
from homeassistant.core import Context, CoreState, HomeAssistant
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component

from custom_components.access_manager import assist_filter, compat, guards
from custom_components.access_manager.auth_bridge import AuthBridge
from custom_components.access_manager.grants import RoleCompiler
from custom_components.access_manager.roles import FULL_ACCESS
from custom_components.access_manager.settings import RoleSettings
from custom_components.access_manager.ws_patch import CommandPatcher


class Light(LightEntity):
    _attr_color_mode = ColorMode.ONOFF
    _attr_supported_color_modes = {ColorMode.ONOFF}
    _attr_should_poll = False

    def __init__(self, unique_id, name, on=False):
        self._attr_unique_id, self._attr_name, self._attr_is_on = unique_id, name, on

    async def async_turn_on(self, **kwargs):
        self._attr_is_on = True
        self.async_write_ha_state()

    async def async_turn_off(self, **kwargs):
        self._attr_is_on = False
        self.async_write_ha_state()


class Thermometer(SensorEntity):
    _attr_device_class = SensorDeviceClass.TEMPERATURE
    _attr_native_unit_of_measurement = UnitOfTemperature.CELSIUS
    _attr_should_poll = False

    def __init__(self, unique_id, name, value):
        self._attr_unique_id, self._attr_name, self._attr_native_value = unique_id, name, value


class Connection:
    """A websocket connection as HA's handlers use it; records what they send."""
    def __init__(self, user):
        self.user, self.sent, self.subscriptions = user, [], {}

    def context(self, msg):
        return Context(user_id=self.user.id)

    def send_result(self, msg_id, result=None):
        self.sent.append({"id": msg_id, "success": True, "result": result})

    def send_message(self, message):
        self.sent.append(message)

    def send_event(self, msg_id, event=None):
        self.sent.append({"id": msg_id, "event": event})

    def send_error(self, msg_id, code, text, *args, **kwargs):
        self.sent.append({"id": msg_id, "success": False, "error": code, "message": text})

    def async_handle_exception(self, msg, err):
        self.send_error(msg["id"], "exception", str(err))


async def ws(hass, command, user, **fields):
    handler, schema = hass.data["websocket_api"][command]
    connection = Connection(user)
    msg = {"id": 5, "type": command, **fields}
    handler(hass, connection, schema(msg) if callable(schema) else msg)
    for _ in range(200):  # Async commands answer from a background task.
        await hass.async_block_till_done(wait_background_tasks=True)
        if connection.sent:
            break
        await asyncio.sleep(0.05)
    return connection


async def ask(hass, user, text):
    """Assist over the websocket, as the app sends it: HA's agent answers."""
    (reply,) = (await ws(hass, "conversation/process", user, text=text, language="en")).sent
    assert reply["success"], reply
    return reply["result"]["response"]


def speech(response):
    return response["speech"]["plain"]["speech"]


def check_gazetteer_reports_itself(hass):
    """Hiding any one thing the gazetteer patch needs makes it report itself."""
    from homeassistant.components import conversation
    from homeassistant.components.conversation import default_agent, gazetteer
    agent, fallback = default_agent.DefaultAgent, gazetteer.GazetteerFallback
    getters = [name for name in ("async_get_matcher", "_async_get_matcher") if hasattr(fallback, name)]

    def reports(hidden):
        probe = CommandPatcher(hass)
        with hidden:
            assert assist_filter._install_gazetteer(hass, probe, agent) == []
        assert probe.missing == [assist_filter.GAZETTEER], probe.missing
        result = compat.check(HA_VERSION, probe.missing)
        assert not result["ok"] and assist_filter.GAZETTEER in compat.describe(result), result

    reports(mock.patch.object(agent, "_async_gazetteer_fallback", None))
    reports(mock.patch.multiple(fallback, **dict.fromkeys(getters)))
    reports(mock.patch.object(gazetteer, "async_build_home", None))
    reports(mock.patch.object(gazetteer, "_build_matcher", None))
    # Not importable: the package's attribute has to go too, or the import finds it there.
    with mock.patch.dict(sys.modules, {gazetteer.__name__: None}):
        del conversation.gazetteer
        try:
            reports(nullcontext())
        finally:
            conversation.gazetteer = gazetteer


async def main():
    with TemporaryDirectory() as directory:
        hass = HomeAssistant(directory)
        hass.config.language = "en"
        from homeassistant import loader
        loader.async_setup(hass)
        hass.config_entries = config_entries.ConfigEntries(hass, {})
        await hass.config_entries.async_initialize()
        from homeassistant.helpers import floor_registry as fr, label_registry as lr
        await fr.async_load(hass)
        await lr.async_load(hass)
        await ar.async_load(hass)
        dr.async_setup(hass) if hasattr(dr, "async_setup") else None
        await dr.async_load(hass)
        await er.async_load(hass)
        hass.auth = await auth_manager_from_config(hass, [{"type": "homeassistant"}], [])
        # No web server: the Assist HTTP views register on a stand-in.
        from aiohttp import web
        hass.http = SimpleNamespace(app=web.Application(), register_view=lambda view: None)
        hass.config.components.add("http")
        hass.set_state(CoreState.running)
        try:
            for domain in ("homeassistant", "websocket_api", "intent", "conversation", "light", "sensor"):
                assert await async_setup_component(hass, domain, {}), domain
            await hass.async_block_till_done()

            from homeassistant.components.light import DATA_COMPONENT as LIGHTS
            from homeassistant.components.sensor import DATA_COMPONENT as SENSORS
            await hass.data[LIGHTS].async_add_entities([
                Light("living", "Living room light"), Light("bedroom", "Bedroom light"),
                Light("porch", "Porch light")])
            await hass.data[SENSORS].async_add_entities([
                Thermometer("hallway", "Hallway temperature", 21.5),
                Thermometer("garage", "Garage temperature", 4.0)])
            await hass.async_block_till_done()
            entities, areas = er.async_get(hass), ar.async_get(hass)
            ids = {key: entities.async_get_entity_id(domain, domain, key) for domain, key in (
                ("light", "living"), ("light", "bedroom"), ("light", "porch"),
                ("sensor", "hallway"), ("sensor", "garage"))}
            living, bedroom, porch, hallway, garage = (ids[k] for k in ("living", "bedroom", "porch", "hallway", "garage"))
            for name, entity_ids in (("Living room", [living]), ("Bedroom", [bedroom]),
                                     ("Hallway", [hallway]), ("Garage", [garage]), ("Porch", [porch])):
                area = areas.async_create(name)
                for entity_id in entity_ids:
                    entities.async_update_entity(entity_id, area_id=area.id)
            from homeassistant.components.homeassistant.exposed_entities import async_expose_entity
            for entity_id in ids.values():
                async_expose_entity(hass, "conversation", entity_id, True)

            await hass.auth.async_create_user("Owner", group_ids=["system-admin"])  # first user is the owner
            admin = await hass.auth.async_create_user("Admin", group_ids=["system-admin"])
            member = await hass.auth.async_create_user("Guest", group_ids=[FULL_ACCESS])
            bridge = AuthBridge(hass)
            settings = RoleSettings(hass)
            await settings.load()
            hass.data["access_manager_settings"] = settings
            compiler = RoleCompiler(hass, bridge, settings)
            grants = {"areas": {"living_room": "control"}, "devices": {},
                      "entities": {hallway: "read", porch: "read"}}
            role_id = await bridge.save_role(None, "Guest access", policy=compiler.policy(grants))
            await settings.set_grants(role_id, grants)
            # Saved as the role editor does; a role never saved there starts with Assist off.
            await settings.set(role_id, [], True, assist=True)
            await bridge.assign(member.id, role_id)
            check = member.permissions.check_entity
            assert check(living, "control") and check(hallway, "read") and check(porch, "read")
            assert not check(hallway, "control") and not check(porch, "control")
            assert not check(bedroom, "read") and not check(garage, "read")

            patcher = CommandPatcher(hass)
            wrapped = guards.install(patcher, settings)
            # Assist gets its own patcher: guards also report what this harness doesn't load
            # (pages, Activity, history), so only Assist's list can be expected to be empty.
            assist = CommandPatcher(hass)
            restore_assist = assist_filter.install(assist)
            assert {"conversation/process", "render_template"} <= set(wrapped), wrapped
            assert not assist.missing, assist.missing
            check_gazetteer_reports_itself(hass)

            async def state_after(user, text):
                response = await ask(hass, user, text)
                return response, {key: hass.states.get(entity_id).state for key, entity_id in ids.items()}

            # Not their device: Assist neither finds nor controls it, and answers as for a device
            # that doesn't exist (not "Bedroom light is not exposed", which says it exists).
            # Each request about a hidden device or room gets, word for word, the reply for the
            # same request about one that doesn't exist (the attic, the cellar, the shed).
            for hidden, missing in (("turn on the bedroom light", "turn on the attic light"),
                                    ("Turn on the Bedroom Light", "Turn on the Attic Light"),
                                    ("is the bedroom light on", "is the attic light on"),
                                    ("what is the garage temperature", "what is the cellar temperature"),
                                    ("what is the temperature in the garage", "what is the temperature in the cellar"),
                                    ("turn on the lights in the bedroom", "turn on the lights in the attic"),
                                    ("turn off the bedroom", "turn off the attic")):
                response, states = await state_after(member, hidden)
                expected = (await ask(hass, member, missing))["speech"]["plain"]["speech"]
                for word_hidden, word_missing in (("bedroom", "attic"), ("Bedroom", "Attic"), ("garage", "cellar")):
                    expected = expected.replace(word_missing, word_hidden)
                assert response["response_type"] == "error", (hidden, response)
                assert speech(response) == expected, (hidden, speech(response), expected)
                assert states["bedroom"] == "off" and "4" not in speech(response), hidden
            # ...also right after an admin asked the same (HA caches recognition by text alone).
            await ask(hass, admin, "is the bedroom light on")
            assert speech(await ask(hass, member, "is the bedroom light on")) == \
                speech(await ask(hass, member, "is the attic light on")).replace("attic", "bedroom")

            # Their own device: read and controlled.
            response, states = await state_after(member, "turn on the living room light")
            assert response["response_type"] == "action_done" and states["living"] == "on", response
            response = await ask(hass, member, "is the living room light on")
            assert speech(response).startswith("Yes"), speech(response)

            # View only: read, never controlled.
            response = await ask(hass, member, "what is the hallway temperature")
            assert speech(response) == "Hallway temperature is 21.5 °C", speech(response)
            assert speech(await ask(hass, member, "is the porch light on")).startswith("No"), "view-only light unreadable"
            for text in ("turn on the porch light", "turn on the lights on the porch", "toggle the porch light"):
                response, states = await state_after(member, text)
                assert response["response_type"] == "error" and states["porch"] == "off", (text, response)

            # "All the lights": only theirs, and Assist reports only what it switched.
            await hass.services.async_call("light", "turn_on", {"entity_id": [living, porch, bedroom]}, blocking=True)
            response, states = await state_after(member, "turn off all the lights")
            assert response["response_type"] == "action_done", response
            assert (states["living"], states["porch"], states["bedroom"]) == ("off", "on", "on"), states
            assert [t["id"] for t in response["data"]["success"]] == [living], response["data"]
            assert not response["data"]["failed"], response["data"]
            names = speech(await ask(hass, member, "which lights are on"))
            assert "Porch" in names and "Bedroom" not in names, names

            # Admins keep the whole house.
            response, states = await state_after(admin, "turn off the bedroom light")
            assert response["response_type"] == "action_done" and states["bedroom"] == "off", response
            assert speech(await ask(hass, admin, "what is the garage temperature")) == "Garage temperature is 4.0 °C"

            # AI agents: HA's Assist API, as an LLM conversation agent uses it for the member.
            from homeassistant.helpers import llm
            context = Context(user_id=member.id)
            llm_context = llm.LLMContext(platform="test", context=context, language="en",
                                         assistant="conversation", device_id=None)

            async def tool(tool_name, args=None):
                api = await assist_filter.as_user_async(member, lambda: llm.async_get_api(hass, "assist", llm_context))
                try:
                    return await assist_filter.as_user_async(
                        member, lambda: api.async_call_tool(llm.ToolInput(tool_name, args or {})))
                except Exception as err:  # The agent hands errors back to the model.
                    return err

            api = await assist_filter.as_user_async(member, lambda: llm.async_get_api(hass, "assist", llm_context))
            prompt = api.api_prompt
            tools = await tool("homeassistant__GetLiveContext")
            assert not isinstance(tools, Exception) and not tools.error and "Live Context" in str(tools.data), tools
            seen = prompt + str(tools)
            for hidden in ("Bedroom", "Garage", bedroom, garage):
                assert hidden not in seen, f"{hidden} in what the AI agent is told"
            for own in ("Living room light", "Hallway temperature", "Porch light"):
                assert own in seen, f"{own} missing from what the AI agent is told"
            for name, args in (("intent__HassTurnOn", {"name": "Bedroom light"}), ("intent__HassTurnOn", {"area": "Bedroom"}),
                               ("intent__HassTurnOff", {"name": "Porch light"})):
                result = await tool(name, args)
                assert "not found" not in str(result), result
                assert isinstance(result, Exception) or not result.error or not result.data.get("data", {}).get("success"), (name, args, result)
            assert hass.states.get(bedroom).state == "off" and hass.states.get(porch).state == "on"
            result = await tool("intent__HassTurnOn", {"name": "Living room light"})
            assert not isinstance(result, Exception) and hass.states.get(living).state == "on", result

            # Templates: only what the card sent (their name, the card's config) renders, through
            # HA's own render_template; anything reading Home Assistant is refused.
            async def render(user, template, variables=None):
                fields = {"template": template, **({} if variables is None else {"variables": variables})}
                sent = (await ws(hass, "render_template", user, **fields)).sent
                for message in sent:
                    if "event" in message or message.get("type") == "event":
                        event = message.get("event")
                        return True, (event or {}).get("result") if isinstance(event, dict) else event
                return sent[0]["success"], None

            card = {"user": "Guest", "config": {"title": "Hello"}}
            for template, output in (("Welcome {{ user }}", "Welcome Guest"), ("{{ user | upper }}!", "GUEST!"),
                                     ("{% if user %}Hi {{ user }}{% endif %}", "Hi Guest"),
                                     ("{{ config.title }}, {{ user }}", "Hello, Guest")):
                assert await render(member, template, card) == (True, output), (template, await render(member, template, card))
            # A variable named like an HA global shows the value sent, never HA's.
            assert await render(member, "{{ states }}", {"states": "mine"}) == (True, "mine")
            for template in ("{{ states('sensor.garage_temperature') }}", "{{ states.sensor.garage_temperature.state }}",
                             "{{ states.light | list | count }}", "{{ is_state('light.bedroom_light', 'on') }}",
                             "{{ state_attr('sensor.garage_temperature', 'unit_of_measurement') }}",
                             "{{ now() }}", "{{ user ~ states('sensor.garage_temperature') }}",
                             "{{ user | default(states('sensor.garage_temperature')) }}", "{{ area_name('bedroom') }}",
                             "{{ label_entities('x') }}", "{{ expand('light.bedroom_light') }}",
                             "{{ user.__class__ }}", "{{ user.upper() }}", "{{ other }}",
                             "{% set user = states('light.bedroom_light') %}{{ user }}",
                             "{% for s in states %}{{ s.name }}{% endfor %}", "{{ hass }}", "{{ user"):
                success, output = await render(member, template, card)
                assert not success and output is None, (template, output)
            assert (await render(member, "Welcome {{ user }}"))[0] is False, "no variables sent"
            assert await render(admin, "{{ states('sensor.garage_temperature') }}") == (True, 4.0)

            # Unloading restores HA: everyone's Assist sees every exposed entity again.
            restore_assist()
            patcher.restore()
            assert "not aware" not in speech(await ask(hass, member, "is the bedroom light on"))
            print("HA Assist: a member's Assist reads and controls only their devices, view-only devices "
                  "read only, hidden devices unnamed, AI agents' tools and prompt, card templates passed")
        finally:
            await hass.async_stop(force=True)


if __name__ == "__main__":
    asyncio.run(main())
