"""Settings → Devices & services → Access Manager → Download diagnostics.

What a bug report needs, and nothing that names a person or a place: no user, role, room,
device or entity names or ids, no usernames, no dates of anyone's access. Roles are numbered,
and their rooms, devices and entities are only counted per level. Other integrations are named
by domain (they are installed code, not data). The version check lists any HA command or route
Access expected to filter but didn't find, since its filtering is then off.
"""
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.const import __version__ as HA_VERSION

from .const import DOMAIN, VERSION
from .roles import FULL_ACCESS, SYSTEM_PREFIX

LEVELS = ("none", "read", "control")


def _levels(items):
    counts = {level: 0 for level in LEVELS}
    for level in (items or {}).values():
        key = level if level in counts else "other"
        counts[key] = counts.get(key, 0) + 1
    return counts


def _role(index, role, settings, members):
    grants = settings.grants(role["id"])
    stored = settings.get(role["id"])
    return {
        "role": f"role {index}",
        "editable": role["editable"],
        "converted": grants is not None,
        "members": members,
        "areas": _levels(grants["areas"] if grants else role["areas"]),
        "devices": _levels(grants["devices"] if grants else {}),
        "entities": _levels(grants["entities"] if grants else role["entities"]),
        "pages": None if stored["pages"] is None else len(stored["pages"]),
        "profile": stored["profile"],
        "features": {flag: stored[flag] for flag in ("history_data", "activity_data", "notifications",
                                                     "assist", "search", "edit_dashboard")},
        "integrations": stored["integrations"],
        "integrations_read": stored["integrations_read"],
        "allowed_actions": len(stored["actions"]),
        "limits": sorted(stored["limits"]),
        "default_duration": stored["default_duration"] is not None,
        "local_only": stored["local_only"],
    }


async def async_get_config_entry_diagnostics(hass, entry):
    bridge = hass.data.get(DOMAIN)
    result = {"version": VERSION, "home_assistant": HA_VERSION, "loaded": bridge is not None,
              "compat": hass.data.get(f"{DOMAIN}_compat")}
    if bridge is None:
        return result
    settings = hass.data[f"{DOMAIN}_settings"]
    users = await bridge.users()
    roles = bridge.roles()
    ids = {role["id"]: index for index, role in enumerate(roles, 1)}
    # Told apart by their groups: a role made before 0.21.5 can have the id "none" or "mixed".
    groups = [len(user["group_ids"]) for user in users if not user["admin"]]
    count = {}
    for user in users:
        if not user["admin"] and len(user["group_ids"]) == 1:
            count[user["role"]] = count.get(user["role"], 0) + 1
    manager = hass.data[f"{DOMAIN}_users"]
    gate = hass.data.get(f"{DOMAIN}_gate")
    result.update({
        "roles": [_role(ids[role["id"]], role, settings, count.get(role["id"], 0)) for role in roles],
        "default_role": None if not settings.default_role else
            (f"role {ids[settings.default_role]}" if settings.default_role in ids else "missing"),
        "users": {
            "total": len(users),
            "admins": sum(1 for user in users if user["admin"]),
            "ha_default": count.get(FULL_ACCESS, 0),
            "other_ha_groups": sum(n for role_id, n in count.items()
                                   if role_id.startswith(SYSTEM_PREFIX) and role_id not in (FULL_ACCESS, GROUP_ID_ADMIN)),
            "several_groups": sum(1 for number in groups if number > 1),
            "no_group": groups.count(0),
            "with_role": sum(count.get(role_id, 0) for role_id in ids),
            "turned_off": sum(1 for user in users if not user["active"]),
            "local_only": sum(1 for user in users if user["local_only"]),
            **manager.diagnostics(),
        },
        "other_integrations": [{key: item[key] for key in ("domain", "commands", "routes") if key in item}
                               for item in (gate.catalog() if gate else [])],
    })
    return result
