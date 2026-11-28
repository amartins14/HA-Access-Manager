"""Applies each role's action limits (see limits.py) to its members' actions.

- `call_service` (how the HA app and dashboards act): absolute values are pulled inside the
  limits before HA runs the action, so a thermostat never gets a value past the range.
- REST `/api/services/...`: an action past a limit is refused (the app doesn't use this route).
- Anything else a member starts that still ends past a limit (a brightness step, a script, Assist)
  is set back right after: HA tags each state change with the user whose action caused it.
Admins and users without a manager role are never touched.
"""
import logging

from aiohttp import web
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import Context, callback

from .limits import clamp_call, correction

_LOGGER = logging.getLogger(__name__)
DOMAINS = {"light", "climate", "media_player"}
SERVICES_ROUTE = "/api/services/"
OVER_LIMIT = "Past a limit set for your role"


def _limits(settings, user):
    role = settings.for_user(user)
    return (role or {}).get("limits") or {}


def install(patcher, settings):
    """Wrap call_service and the REST services route; returns a function that stops the state check."""
    hass = patcher.hass

    def call_service_wrapper(handler):
        @callback
        def guarded(hass_, connection, msg):
            limits = _limits(settings, connection.user)
            if limits and msg.get("domain") in DOMAINS:
                data, changed = clamp_call(msg["domain"], msg.get("service"), msg.get("service_data") or {}, limits)
                if changed:
                    _LOGGER.debug("Access Manager kept %s.%s by %s inside the role's limits",
                                  msg["domain"], msg.get("service"), connection.user.name)
                    msg = {**msg, "service_data": data}
            return handler(hass_, connection, msg)
        return guarded

    def route_wrapper(handler):
        async def guarded(request):
            limits = _limits(settings, request.get("hass_user"))
            match = getattr(request, "match_info", {}) or {}
            if limits and match.get("domain") in DOMAINS:
                try:
                    data = await request.json() if getattr(request, "body_exists", True) else {}
                except ValueError:
                    data = {}
                if clamp_call(match["domain"], match.get("service"), data, limits)[1]:
                    return web.json_response({"message": OVER_LIMIT}, status=403)
            return await handler(request)
        return guarded

    patcher.wrap("call_service", call_service_wrapper)
    patcher.wrap_route(SERVICES_ROUTE, route_wrapper)

    async def set_back(entity_id, user_id, state, attributes):
        user = await hass.auth.async_get_user(user_id)
        fix = correction(entity_id, state, attributes, _limits(settings, user))
        if fix is None:
            return
        domain, service, data = fix
        _LOGGER.info("Access Manager set %s back inside %s's role limits", entity_id, user.name)
        # A context without a user, so this change isn't checked again.
        await hass.services.async_call(domain, service, data, blocking=False, context=Context())

    @callback
    def state_changed(event):
        new = event.data.get("new_state")
        if new is None or new.domain not in DOMAINS or not new.context.user_id:
            return
        hass.async_create_task(set_back(new.entity_id, new.context.user_id, new.state, dict(new.attributes)))

    return hass.bus.async_listen(EVENT_STATE_CHANGED, state_changed)
