"""Assist answers only about the devices a member's role gives them.

HA exposes entities to Assist for everyone (Settings → Voice assistants → Expose), not per
user. Its built-in agent, the AI agents' Assist tools and their prompt all ask one place
whether an entity is exposed: the ExposedEntities object's `async_should_expose`. While Assist
handles a restricted member's request, that answer is also "no" for every entity the member
can't read, so Assist neither talks about those entities nor acts on them.

The member is known from the request itself: the Assist commands and route (wrapped in
guards.py) run HA's handler inside `as_user`, and the tasks HA starts for the request (the
pipeline, the agent) inherit it. Anything else (admins, voice satellites, automations) sees the
global list as before.

HA's built-in agent caches the names it recognizes for everyone; that list is always built
without the member, so it stays the same for all users.
"""
import contextvars
import logging

from homeassistant.core import callback

from .registry_filter import is_restricted

_LOGGER = logging.getLogger(__name__)
_USER = contextvars.ContextVar("access_manager_assist_user", default=None)
EXPOSED = "Assist exposed entities"  # Shown with the version check when HA lacks it.
NAMES = "Assist name list"


def as_user(user, call):
    """Run call() with Assist limited to what the user can read (restricted users only)."""
    if not is_restricted(user):
        return call()
    token = _USER.set(user)
    try:
        return call()
    finally:
        _USER.reset(token)


async def as_user_async(user, call):
    """The same for a coroutine: call() is awaited while the user is set."""
    if not is_restricted(user):
        return await call()
    token = _USER.set(user)
    try:
        return await call()
    finally:
        _USER.reset(token)


def _exposed_entities(hass):
    try:
        from homeassistant.components.homeassistant.const import DATA_EXPOSED_ENTITIES
    except ImportError:
        return None
    return hass.data.get(DATA_EXPOSED_ENTITIES)


def install(patcher):
    """Filter Assist's exposed entities per member; returns a function that undoes it."""
    hass = patcher.hass
    exposed = _exposed_entities(hass)
    original = getattr(exposed, "async_should_expose", None)
    if exposed is None or not callable(original):
        _LOGGER.warning("Access Manager: Assist's exposed entities not found; Assist answers "
                        "about every exposed entity")
        patcher.missing.append(EXPOSED)
        return lambda: None

    @callback
    def should_expose(assistant, entity_id):
        result = original(assistant, entity_id)
        user = _USER.get()
        if result and user is not None and not user.permissions.check_entity(entity_id, "read"):
            return False
        return result

    exposed.async_should_expose = should_expose  # The instance attribute shadows the method.
    undo = [lambda: exposed.__dict__.pop("async_should_expose", None)]

    try:
        from homeassistant.components.conversation.default_agent import DefaultAgent
    except ImportError:
        DefaultAgent = None
    names = getattr(DefaultAgent, "_get_entity_name_tuples", None)
    if callable(names):
        def unfiltered(self, *args, **kwargs):
            token = _USER.set(None)
            try:
                # Before 2026.12 HA returns a generator: build it here, while no member is set.
                return list(names(self, *args, **kwargs))
            finally:
                _USER.reset(token)

        DefaultAgent._get_entity_name_tuples = unfiltered
        undo.append(lambda: setattr(DefaultAgent, "_get_entity_name_tuples", names))
    else:
        # The names would then follow whoever first used Assist: never more than they may
        # know, but others may not be understood until HA rebuilds the list.
        _LOGGER.warning("Access Manager: Assist's name list not found; it may follow one member")
        patcher.missing.append(NAMES)

    def restore():
        for step in undo:
            step()
    return restore
