"""Allowed actions: per role, the actions members may run that Home Assistant doesn't check.

Since 0.20.0 an action that targets no entity (`notify.mobile_app_door`, `shell_command.gate`)
is refused for members (core_gate.py). A role can allow some by name. Allowing one allows it for
members wherever they call it from, not only from a dashboard button: HA can't tell the two apart.

To help pick them, Access reads the dashboards each role gets and lists the actions their
buttons run (`tap_action`, `hold_action`, `double_tap_action` and any other `perform-action` or
`call-service` in a card's settings). These are suggestions the admin ticks; nothing is allowed
because a dashboard uses it, so editing a dashboard never changes what members can do.
"""
import logging
import re

from .core_gate import OTHER, SAFE_ACTIONS, SCRIPT_SERVICES, action_kind

_LOGGER = logging.getLogger(__name__)
ACTION = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")
PERFORM = {"perform-action", "call-service"}
DEFAULT_DASHBOARD = "lovelace"  # The page key of the default dashboard (url_path None).
HANDLED = {("scene", "apply"), ("scene", "create")}  # Allowed with Control of what they set (core_gate).


def clean_actions(actions):
    """A role's allowed actions: a sorted list of valid `domain.service` names."""
    return sorted({str(action).strip().lower() for action in actions or () if ACTION.match(str(action).strip().lower())})


def found_in(config):
    """Every action a dashboard's configuration runs from a button: a set of `domain.service`."""
    found, stack = set(), [config]
    while stack:
        node = stack.pop()
        if isinstance(node, dict):
            if node.get("action") in PERFORM:
                name = node.get("perform_action") or node.get("service")
                if isinstance(name, str) and ACTION.match(name.strip().lower()):
                    found.add(name.strip().lower())
            stack.extend(node.values())
        elif isinstance(node, list):
            stack.extend(node)
    return found


async def dashboard_actions(hass):
    """{page key: sorted actions its buttons run}, for every dashboard Home Assistant has."""
    try:
        from homeassistant.components.lovelace.const import LOVELACE_DATA
        data = hass.data.get(LOVELACE_DATA)
    except Exception:  # noqa: BLE001  Lovelace not loaded or changed: no suggestions.
        data = None
    result = {}
    for url_path, dashboard in (getattr(data, "dashboards", None) or {}).items():
        try:
            config = await dashboard.async_load(False)
        except Exception:  # noqa: BLE001  Empty default dashboard, YAML errors...: nothing to read.
            continue
        actions = found_in(config)
        if actions:
            result[url_path or DEFAULT_DASHBOARD] = sorted(actions)
    return result


def needs_allowing(hass, action):
    """Whether members need the role to allow this action (HA doesn't check it)."""
    domain, service = action.split(".", 1)
    if (domain, service) in SAFE_ACTIONS or (domain, service) in HANDLED:
        return False
    if domain == "script" and service not in SCRIPT_SERVICES:
        return False  # A script's own action follows Control of the script.
    return action_kind(hass, domain, service) == OTHER


async def catalog(hass, roles):
    """Actions a role can allow: [{"action", "dashboards", "missing"}]. Those used on a dashboard
    and those a role already allows; others are found by name in the panel's search."""
    used = await dashboard_actions(hass)
    on = {}
    for page, actions in used.items():
        for action in actions:
            on.setdefault(action, []).append(page)
    listed = {action for role in roles for action in role.get("actions") or ()}
    items = []
    for action in sorted(set(on) | listed):
        if action in on and action not in listed and not needs_allowing(hass, action):
            continue
        domain, service = action.split(".", 1)
        items.append({"action": action, "dashboards": sorted(on.get(action, [])),
                      "missing": not hass.services.has_service(domain, service)})
    return items


def all_actions(hass):
    """Every action members would need allowed, for the panel's search."""
    result = []
    for domain, services in (hass.services.async_services() or {}).items():
        for service in services:
            action = f"{domain}.{service}"
            if ACTION.match(action) and needs_allowing(hass, action):
                result.append(action)
    return sorted(result)
