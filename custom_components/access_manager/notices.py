"""Tells admins when a device gets access on its own: it joined a room whose "New devices" level
for some role is See or Control.

Each device (or an entity with no device) gets one item in Settings → System → Repairs, naming
the room and which roles can now see or control it. Repairs are only shown to administrators,
unlike HA's persistent notifications, which every user, members included, can read.
Submitting the item dismisses it.
"""
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers import issue_registry as ir

from .const import DOMAIN
from .roles import CONTROL

ISSUE_PREFIX = "new_access_"
TRANSLATION_KEY = "new_device_access"
LEVEL_NAMES = {CONTROL: "control", "read": "see"}


def _entity_name(hass, entities, entity_id):
    entry = entities.async_get(entity_id)
    if entry and (entry.name or entry.original_name):
        return entry.name or entry.original_name
    state = hass.states.get(entity_id)
    return state.name if state else entity_id


def describe(hass, index, granted, role_names):
    """Group {role_id: {entity_id: level}} by device and room:
    [{"key", "device", "room", "access": {role name: level}, "entities": [names] or None}]."""
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    where = {entity_id: (device_id, area_id) for entity_id, device_id, area_id in index}
    groups = {}
    for role_id, levels in granted.items():
        for entity_id, level in levels.items():
            device_id, area_id = where.get(entity_id, (None, None))
            group = groups.setdefault((device_id or entity_id, area_id), {"entity_ids": set(), "access": {}})
            group["entity_ids"].add(entity_id)
            group["access"][role_names.get(role_id, role_id)] = level
    result = []
    for (key, area_id), group in sorted(groups.items(), key=lambda item: (str(item[0][0]), str(item[0][1]))):
        device = devices.async_get(key) if key not in where else None
        area = areas.async_get_area(area_id) if area_id else None
        if device:
            name = device.name_by_user or device.name or key
            # Only some of the device's entities are new (an integration added a sensor to it).
            on_device = [entity_id for entity_id, (device_id, _area) in where.items() if device_id == key]
            new = sorted(group["entity_ids"])
            listed = [_entity_name(hass, entities, entity_id) for entity_id in new] if len(new) < len(on_device) else None
        else:
            name, listed = _entity_name(hass, entities, key), None
        result.append({"key": key, "device": name, "room": area.name if area else area_id,
                       "access": dict(sorted(group["access"].items(), key=lambda item: item[0].lower())),
                       "entities": listed})
    return result


def _access_text(item):
    lines = [f"- {role}: {LEVEL_NAMES.get(level, level)}" for role, level in item["access"].items()]
    if item["entities"]:
        lines.append("")
        lines.append("New on this device: " + ", ".join(item["entities"]) + ".")
    return "\n".join(lines)


@callback
def report(hass, items):
    """Create (or refresh) one Repairs item per device."""
    for item in items:
        ir.async_create_issue(
            hass, DOMAIN, ISSUE_PREFIX + item["key"], is_fixable=True, is_persistent=True,
            severity=ir.IssueSeverity.WARNING, translation_key=TRANSLATION_KEY,
            data={"key": item["key"]},
            translation_placeholders={"device": item["device"], "room": item["room"], "access": _access_text(item)})


@callback
def forget_missing(hass, index):
    """Drop items for devices and entities HA no longer has."""
    present = {key for row in index for key in row[:2] if key}
    registry = ir.async_get(hass)
    for domain, issue_id in list(registry.issues):
        if domain == DOMAIN and issue_id.startswith(ISSUE_PREFIX) and issue_id[len(ISSUE_PREFIX):] not in present:
            ir.async_delete_issue(hass, DOMAIN, issue_id)
