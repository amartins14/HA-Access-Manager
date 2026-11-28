"""Hide rooms, devices and entities a restricted user cannot read from HA's registry lists.

HA filters entity *states* by permission but sends every user the full area, device and
entity registries, so a guest would still see the names of hidden rooms and devices. This
module wraps those read-only list commands. Admins and users with full read access go
straight to HA's original handler; restricted users get the same JSON, filtered.
The originals are restored when the integration unloads (see ws_patch.py).
"""
from itertools import chain
import json
import logging

from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er

_LOGGER = logging.getLogger(__name__)
AREAS, DEVICES = "config/area_registry/list", "config/device_registry/list"
ENTITIES, DISPLAY = "config/entity_registry/list", "config/entity_registry/list_for_display"


def is_restricted(user):
    return user is not None and not user.is_admin and not user.permissions.access_all_entities("read")


def visible(hass, user):
    """Return (entity_ids, device_ids, area_ids) the user may know exist."""
    entities, devices = er.async_get(hass), dr.async_get(hass)
    check = user.permissions.check_entity
    entity_ids, device_ids, area_ids = set(), set(), set()
    for entry in entities.entities.values():
        if not check(entry.entity_id, "read"):
            continue
        entity_ids.add(entry.entity_id)
        if entry.area_id:
            area_ids.add(entry.area_id)
        if entry.device_id and (device := devices.async_get(entry.device_id)):
            device_ids.add(device.id)
            if device.area_id:
                area_ids.add(device.area_id)
    return entity_ids, device_ids, area_ids


def _send_list(connection, msg_id, items, wrap=None):
    # Same wire format HA builds: the registries cache each entry's JSON bytes.
    inner = b",".join(items)
    if wrap:
        inner = wrap[0] + inner + wrap[1]
    else:
        inner = b"[" + inner + b"]"
    connection.send_message(b'{"id":%d,"type":"result","success":true,"result":%s}' % (msg_id, inner))


def _filtered(hass, command, connection, msg):
    entity_ids, device_ids, area_ids = visible(hass, connection.user)
    if command == AREAS:
        connection.send_result(msg["id"], [a.json_fragment for a in ar.async_get(hass).async_list_areas()
                                           if a.id in area_ids])
    elif command == DEVICES:
        registry = dr.async_get(hass)
        _send_list(connection, msg["id"], [d.json_repr for d in chain(registry.devices, getattr(registry, "child_devices", ()))
                                           if d.id in device_ids and d.json_repr is not None])
    elif command == ENTITIES:
        _send_list(connection, msg["id"], [e.partial_json_repr for e in er.async_get(hass).entities.values()
                                           if e.entity_id in entity_ids and e.partial_json_repr is not None])
    else:
        categories = json.dumps(er.ENTITY_CATEGORY_INDEX_TO_VALUE, separators=(",", ":")).encode()
        _send_list(connection, msg["id"], [e.display_json_repr for e in er.async_get(hass).entities.values()
                                           if e.entity_id in entity_ids and e.disabled_by is None
                                           and e.display_json_repr is not None],
                   wrap=(b'{"entity_categories":' + categories + b',"entities":[', b"]}"))


def install(patcher):
    """Wrap the four registry list commands on a CommandPatcher."""
    hass = patcher.hass

    def make(command):
        def wrapper_factory(handler):
            @callback
            def filtered(hass_, connection, msg):
                if not is_restricted(connection.user):
                    return handler(hass_, connection, msg)
                try:
                    _filtered(hass, command, connection, msg)
                except Exception:  # Never fall back to the unfiltered list for a restricted user.
                    _LOGGER.exception("Access Manager: filtering %s failed", command)
                    connection.send_error(msg["id"], websocket_api.ERR_UNKNOWN_ERROR, "List unavailable")
                return None
            return filtered
        return wrapper_factory

    return [command for command in (AREAS, DEVICES, ENTITIES, DISPLAY) if patcher.wrap(command, make(command))]
