"""Turns each role's room/device/entity settings into HA's explicit entity list, and keeps it current.

The settings (what the admin chose) are stored with the role in access_manager.roles. HA's
auth group only ever gets the resolved list of entities (see roles.resolve), so a device HA adds
later stays hidden until Access rebuilds the list. Rebuilds run at start-up (catching devices
added while Access was off) and shortly after any device, entity or room change.
"""
import logging

from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.event import async_call_later

from . import notices
from .roles import entity_policy, resolve, room_granted

_LOGGER = logging.getLogger(__name__)
REBUILD_DELAY = 2  # Seconds: registry changes come in bursts (an integration adding devices).


def entity_index(hass):
    """(entity_id, device_id, area_id) for every entity HA knows. The area is the entity's own,
    else its device's: the room HA shows it in."""
    devices = dr.async_get(hass)
    entities = er.async_get(hass)
    rows, seen = [], set()
    for entry in entities.entities.values():
        if entry.disabled_by:
            continue
        device = devices.async_get(entry.device_id) if entry.device_id else None
        rows.append((entry.entity_id, entry.device_id, entry.area_id or (device.area_id if device else None)))
        seen.add(entry.entity_id)
    # Entities with a state but no registry entry (some YAML entities) have no device or room.
    rows.extend((state.entity_id, None, None) for state in hass.states.async_all() if state.entity_id not in seen)
    return rows


class RoleCompiler:
    def __init__(self, hass, bridge, settings):
        self.hass, self.bridge, self.settings = hass, bridge, settings
        self._pending = None

    def policy(self, grants, index=None):
        return entity_policy(resolve(entity_index(self.hass) if index is None else index,
                                     grants["areas"], grants["devices"], grants["entities"]))

    async def migrate(self):
        """Roles from before 0.9 granted whole rooms in HA. Keep their choices as settings, once;
        the rebuild then writes the matching explicit list."""
        moved = []
        for role in self.bridge.roles():
            if role["editable"] and self.settings.grants(role["id"]) is None:
                await self.settings.set_grants(role["id"], {"areas": role["areas"], "devices": {}, "entities": role["entities"]})
                moved.append(role["name"])
        if moved:
            _LOGGER.info("Access Manager converted roles to per-device lists: %s", ", ".join(moved))

    async def rebuild(self):
        index = entity_index(self.hass)
        policies, granted, names = {}, {}, {}
        for role in self.bridge.roles():
            grants = self.settings.grants(role["id"])
            if grants is not None and role["editable"]:
                policies[role["id"]] = self.policy(grants, index)
                # What HA has now is the baseline. A role still granting whole rooms in HA
                # (before its one-time conversion) has none, so it raises nothing.
                if not role["areas"]:
                    new = room_granted(index, grants["areas"], grants["devices"], grants["entities"], role["entities"])
                    if new:
                        granted[role["id"]], names[role["id"]] = new, role["name"]
        await self.bridge.set_policies(policies)
        notices.forget_missing(self.hass, index)
        if granted:
            items = notices.describe(self.hass, index, granted, names)
            notices.report(self.hass, items)
            _LOGGER.info("Access Manager gave new devices access from their room: %s",
                         "; ".join(f"{item['device']} ({item['room']})" for item in items))

    @callback
    def schedule(self, _event=None):
        if self._pending:
            self._pending()
        self._pending = async_call_later(self.hass, REBUILD_DELAY, self._run)

    @callback
    def _run(self, _now):
        self._pending = None
        self.hass.async_create_task(self.rebuild())

    @callback
    def stop(self):
        if self._pending:
            self._pending()
            self._pending = None
