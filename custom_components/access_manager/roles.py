"""Role model: plain data <-> Home Assistant entity policy. No HA imports, so it is unit-testable.

A role sets a level (Hidden, See, Control) for rooms, and optionally for single devices and
entities, which override their room. HA's policy is an allow-list that cannot express "this
room except that sensor", so Access resolves the settings to an explicit list of entities
(`resolve`) and writes only that list to HA (`entity_policy`). Older roles that granted whole
rooms (`area_ids`) are read with `parse_policy` and converted once.
"""
import re

NONE, READ, CONTROL = "none", "read", "control"
LEVELS = (NONE, READ, CONTROL)
SYSTEM_PREFIX = "system-"
FULL_ACCESS = "system-users"  # HA's built-in non-admin group: every entity.
MANAGED_KEYS = {"area_ids", "entity_ids"}
# What AuthBridge.users() reports for a user in no group or in several; new_role_id never uses them.
PSEUDO_ROLES = {"none", "mixed"}


def _grant(level):
    # HA policy values: True = read+control; {"read": True} = read only.
    return True if level == CONTROL else {"read": True}


def _level(value):
    if value is True:
        return CONTROL
    if isinstance(value, dict):
        if value.get("control"):
            return CONTROL
        if value.get("read"):
            return READ
    return NONE


def build_policy(areas, entities):
    """Return an HA policy for {area_id: level} and {entity_id: level} grants."""
    policy = {}
    for key, grants in (("area_ids", areas), ("entity_ids", entities)):
        allowed = {item: _grant(level) for item, level in sorted(grants.items()) if level in (READ, CONTROL)}
        if allowed:
            policy[key] = allowed
    return {"entities": policy}


def parse_policy(policy):
    """Return (areas, entities, editable). `editable` is False when the policy uses rules
    this manager does not edit (domains, all, ...), so the UI must not overwrite it."""
    entities_policy = (policy or {}).get("entities")
    other_categories = set(policy or {}) - {"entities"}
    if entities_policy is True or not isinstance(entities_policy, (dict, type(None))):
        return {}, {}, False
    entities_policy = entities_policy or {}
    editable = not other_categories and set(entities_policy) <= MANAGED_KEYS
    parsed = []
    for key in ("area_ids", "entity_ids"):
        grants = entities_policy.get(key) or {}
        if not isinstance(grants, dict):
            return {}, {}, False
        parsed.append({item: _level(value) for item, value in grants.items() if _level(value) != NONE})
    return parsed[0], parsed[1], editable


def clean_name(name):
    name = " ".join(str(name or "").split())
    if not 1 <= len(name) <= 40:
        raise ValueError("Role name must be 1 to 40 characters.")
    return name


def new_role_id(name, existing_ids):
    """Stable, readable group id such as `guest-access`, never colliding with HA's own
    or with a pseudo-role."""
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "role"
    if base.startswith(SYSTEM_PREFIX):
        base = "role-" + base
    candidate, number = base, 2
    while candidate in existing_ids or candidate in PSEUDO_ROLES:
        candidate, number = f"{base}-{number}", number + 1
    return candidate


def validate_grants(grants, known, label):
    if not isinstance(grants, dict):
        raise ValueError(f"Invalid {label} grants.")
    unknown = sorted(item for item in grants if item not in known)
    if unknown:
        raise ValueError(f"Unknown {label}: {', '.join(unknown[:5])}")
    if any(level not in LEVELS for level in grants.values()):
        raise ValueError(f"Invalid {label} access level.")
    return {item: level for item, level in grants.items() if level != NONE}


def validate_overrides(grants, known, label):
    """Device and entity settings. Unlike rooms, Hidden is kept: it overrides the room."""
    if not isinstance(grants, dict):
        raise ValueError(f"Invalid {label} settings.")
    unknown = sorted(item for item in grants if item not in known)
    if unknown:
        raise ValueError(f"Unknown {label}: {', '.join(unknown[:5])}")
    if any(level not in LEVELS for level in grants.values()):
        raise ValueError(f"Invalid {label} access level.")
    return dict(grants)


def resolve(index, areas, devices, entities):
    """Every entity a role can see, as {entity_id: level}.

    `index` lists (entity_id, device_id, area_id) for each entity HA knows, where area_id is the
    entity's room as HA shows it (its own area, else its device's). The most specific setting
    wins: entity, then device, then room. An entity setting for an entity HA doesn't list right
    now (an integration still loading) is kept, so access doesn't flicker at start-up.
    """
    result, seen = {}, set()
    for entity_id, device_id, area_id in index:
        seen.add(entity_id)
        level = entities.get(entity_id) or (device_id and devices.get(device_id)) or areas.get(area_id) or NONE
        if level != NONE:
            result[entity_id] = level
    for entity_id, level in entities.items():
        if entity_id not in seen and level != NONE:
            result[entity_id] = level
    return dict(sorted(result.items()))


def entity_policy(levels):
    """HA policy listing each entity explicitly. Nothing is granted by room, so a device HA adds
    later stays hidden until Access adds it."""
    return {"entities": {"entity_ids": {entity_id: _grant(level) for entity_id, level in levels.items()}}
            if levels else {}}


RANK = {NONE: 0, READ: 1, CONTROL: 2}


def room_granted(index, areas, devices, entities, before):
    """Entities a role now reaches only through their room's level for new devices, at a higher
    level than `before` ({entity_id: level}, what HA had for the role), as {entity_id: level}.

    These are the devices and entities that joined a room (added to HA, or moved there) whose
    "New devices" level is See or Control. Entities with a setting of their own, or on a device
    with one, are left out: an admin chose those.
    """
    result = {}
    for entity_id, device_id, area_id in index:
        if entity_id in entities or (device_id and device_id in devices):
            continue
        level = areas.get(area_id) or NONE
        if RANK.get(level, 0) > RANK.get(before.get(entity_id, NONE), 0):
            result[entity_id] = level
    return result
