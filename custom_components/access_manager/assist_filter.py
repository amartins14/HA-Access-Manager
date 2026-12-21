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

HA's built-in agent caches the names it recognizes for everyone; that cache is always built
without the member, so it stays the same for all users. A member's request is recognized with
their own lists instead: the names of the exposed entities they can read, and the rooms and
floors those are in. A device or room outside their role is then a name Assist doesn't know,
and the reply is word for word the one for a name that doesn't exist (not "Bedroom light is
not exposed", which tells them it exists). Matching, for HA's agent and AI agents alike, also
only considers what they can read.

View-only devices are read but not controlled: an action ("turn off all the lights") acts only
on the devices the member can control, and fails when none of them is.
"""
import contextvars
import logging

from homeassistant.core import callback

from .registry_filter import is_restricted, visible

_LOGGER = logging.getLogger(__name__)
_USER = contextvars.ContextVar("access_manager_assist_user", default=None)
_STRICT_NAME = contextvars.ContextVar("access_manager_assist_strict_name", default=False)
EXPOSED = "Assist exposed entities"  # Shown with the version check when HA lacks it.
NAMES = "Assist name list"
MATCHING = "Assist target matching"
RECOGNITION = "Assist recognition"
ACTIONS = "Assist actions"
GAZETTEER = "Assist fallback matching"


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
        undo.extend(_install_recognition(hass, patcher, DefaultAgent, names))
    else:
        # The names would then follow whoever first used Assist: never more than they may
        # know, but others may not be understood until HA rebuilds the list.
        _LOGGER.warning("Access Manager: Assist's name list not found; it may follow one member")
        patcher.missing.append(NAMES)

    undo.extend(_install_matching(hass, patcher))

    def restore():
        for step in undo:
            step()
    return restore


def _install_matching(hass, patcher):
    """Match a member's request only against what they can read; act only on what they control."""
    try:
        from homeassistant.helpers import intent
    except ImportError:
        intent = None
    match = getattr(intent, "async_match_targets", None)
    find_areas, find_floors = getattr(intent, "find_areas", None), getattr(intent, "find_floors", None)
    handler = getattr(intent, "DynamicServiceIntentHandler", None)
    handle_states = getattr(handler, "async_handle_states", None)
    undo = []
    if all(callable(f) for f in (match, find_areas, find_floors)) and hasattr(intent, "MatchTargetsResult"):
        @callback
        def match_targets(hass_, constraints, preferences=None, states=None, *args, **kwargs):
            user = _USER.get()
            if user is None:
                return match(hass_, constraints, preferences, states, *args, **kwargs)
            if states is None:
                states = hass_.states.async_all(constraints.domains or None)
            check = user.permissions.check_entity
            states = [state for state in states if check(state.entity_id, "read")]
            if not states:  # HA would take an empty list as "every state".
                reason = intent.MatchFailedReason.NAME if constraints.name else intent.MatchFailedReason.DOMAIN
                result = intent.MatchTargetsResult(False, reason)
            else:
                result = match(hass_, constraints, preferences, states, *args, **kwargs)
            if _STRICT_NAME.get() and constraints.name and result.no_match_reason is intent.MatchFailedReason.NAME:
                # A question about a name they don't know: "I am not aware of any device called ...".
                raise intent.MatchFailedError(result=result, constraints=constraints)
            return result

        def member_areas():
            user = _USER.get()
            return None if user is None else visible(hass, user)[2]

        def areas_named(name, areas):
            allowed = member_areas()
            found = find_areas(name, areas)
            return found if allowed is None else [area for area in found if area.id in allowed]

        def floors_named(name, floors):
            allowed = member_areas()
            found = find_floors(name, floors)
            if allowed is None:
                return found
            from homeassistant.helpers import area_registry as ar
            registry = ar.async_get(hass)
            used = {area.floor_id for area_id in allowed if (area := registry.async_get_area(area_id))}
            return [floor for floor in found if floor.floor_id in used]

        intent.async_match_targets, intent.find_areas, intent.find_floors = match_targets, areas_named, floors_named
        undo.append(lambda: (setattr(intent, "async_match_targets", match),
                             setattr(intent, "find_areas", find_areas), setattr(intent, "find_floors", find_floors)))
        try:
            from homeassistant.components.intent import GetStateIntentHandler
        except ImportError:
            GetStateIntentHandler = None
        get_state = getattr(GetStateIntentHandler, "async_handle", None)
        if callable(get_state):
            # HA answers a question about a name no entity has with an empty answer ("No,"); it
            # never gets one, since it only recognizes names that exist. A member does, for
            # names outside their role: they get the reply for a device that doesn't exist.
            async def answer_known_names(self, intent_obj):
                token = _STRICT_NAME.set(_USER.get() is not None)
                try:
                    return await get_state(self, intent_obj)
                finally:
                    _STRICT_NAME.reset(token)

            GetStateIntentHandler.async_handle = answer_known_names
            undo.append(lambda: setattr(GetStateIntentHandler, "async_handle", get_state))
        else:
            patcher.missing.append(MATCHING)
    else:
        # Assist then still neither reads nor acts on other devices, but may say that they exist.
        _LOGGER.warning("Access Manager: Assist's target matching not found; Assist may name "
                        "devices outside a member's role")
        patcher.missing.append(MATCHING)

    if callable(handle_states):
        async def controllable_only(self, intent_obj, match_result, *args, **kwargs):
            user = _USER.get()
            if user is not None and match_result.states:
                check = user.permissions.check_entity
                states = [state for state in match_result.states if check(state.entity_id, "control")]
                if not states:
                    raise intent.IntentHandleError("Not allowed to control: " + ", ".join(
                        state.entity_id for state in match_result.states))
                if len(states) != len(match_result.states):
                    from dataclasses import replace
                    match_result = replace(match_result, states=states)
            return await handle_states(self, intent_obj, match_result, *args, **kwargs)

        handler.async_handle_states = controllable_only
        undo.append(lambda: setattr(handler, "async_handle_states", handle_states))
    else:
        # HA's own permission check still refuses the action; only the reply is less clear.
        _LOGGER.warning("Access Manager: Assist's actions not found; view-only devices are "
                        "refused by Home Assistant itself")
        patcher.missing.append(ACTIONS)
    return undo


def _install_recognition(hass, patcher, agent_class, names):
    """Recognize a member's request with names they may know, on a copy of HA's agent.

    The copy shares everything but the name lists and the recognition cache (keyed by the text
    alone, so shared it would carry one user's result to another), so the agent's own lists and
    cache are never touched by a member.
    """
    import copy

    methods = [name for name in ("async_recognize_intents", "async_recognize_intent")
               if callable(getattr(agent_class, name, None))]
    try:
        from hassil.intents import TextSlotList
        from homeassistant.components.conversation.default_agent import IntentCache
    except ImportError:
        methods = []
    if not methods or not all(hasattr(agent_class, a) for a in ("_make_slot_lists", "_get_unexposed_entity_names")):
        _LOGGER.warning("Access Manager: Assist's recognition not found; Assist may tell a member "
                        "that a device outside their role exists")
        patcher.missing.append(RECOGNITION)
        return []

    async def member_agent(agent, user):
        shared = await agent._make_slot_lists()  # Built without the member (see unfiltered).
        areas = visible(hass, user)[2]

        from homeassistant.helpers import area_registry as ar, floor_registry as fr
        area_entries = [a for a in ar.async_get(hass).async_list_areas() if a.id in areas]
        floor_ids = {a.floor_id for a in area_entries if a.floor_id}
        known = {name for a in area_entries for name in (a.name, *a.aliases)}
        known |= {name for f in fr.async_get(hass).async_list_floors() if f.floor_id in floor_ids
                  for name in (f.name, *f.aliases)}

        def in_areas(value, every):
            ids = (value.metadata or {}).get("area_ids")
            if not ids:  # Before 2026.12 a value is only the room's or floor's name.
                return value.value_out in known
            return ids <= areas if every else bool(ids & areas)

        lists = dict(shared)
        lists["name"] = TextSlotList.from_tuples(list(names(agent, True)), allow_template=False)
        for key, every in (("area", True), ("floor", False)):
            if isinstance(shared.get(key), TextSlotList):
                lists[key] = TextSlotList(name=shared[key].name,
                                          values=[v for v in shared[key].values if in_areas(v, every)])
        member = copy.copy(agent)
        member._slot_lists = lists
        # HA's second try, with unexposed names, only finds names to say "is not exposed": a
        # member gets the reply for a name that doesn't exist for those too.
        member._unexposed_names_list = TextSlotList(name="name", values=[])
        member._intent_cache = IntentCache(capacity=1)
        return member

    undo = []
    for method in methods:
        original = getattr(agent_class, method)

        async def recognize(self, *args, _original=original, **kwargs):
            user = _USER.get()
            if user is None:
                return await _original(self, *args, **kwargs)
            return await _original(await member_agent(self, user), *args, **kwargs)

        setattr(agent_class, method, recognize)
        undo.append(lambda method=method, original=original: setattr(agent_class, method, original))
    undo.extend(_install_gazetteer(hass, patcher, agent_class))
    return undo


def _install_gazetteer(hass, patcher, agent_class):
    """The agent's fallback for sentences it can't parse reads a snapshot of the
    home (rooms, floors, exposed entities). A member's request reads a snapshot of theirs, and
    the shared one is always built without a member."""
    import copy

    fallback = getattr(agent_class, "_async_gazetteer_fallback", None)
    try:
        from homeassistant.components.conversation import gazetteer
    except ImportError:
        _LOGGER.warning("Access Manager: Assist's fallback matching not found; the fallback "
                        "matcher with every exposed name may run for members")
        patcher.missing.append(GAZETTEER)
        return []
    # async_get_matcher since 2026.11, _async_get_matcher before.
    getter = next((name for name in ("async_get_matcher", "_async_get_matcher")
                   if callable(getattr(gazetteer.GazetteerFallback, name, None))), None)
    shared_matcher = getattr(gazetteer.GazetteerFallback, getter, None) if getter else None
    if not (callable(fallback) and callable(shared_matcher) and callable(getattr(gazetteer, "async_build_home", None))
            and callable(getattr(gazetteer, "_build_matcher", None))):
        _LOGGER.warning("Access Manager: Assist's fallback matching not found; the fallback "
                        "matcher with every exposed name may run for members")
        patcher.missing.append(GAZETTEER)
        return []
    homes = {}  # user id -> (home, matcher): rebuilt when what they may know changes.

    async def unfiltered(self):
        token = _USER.set(None)
        try:
            return await shared_matcher(self)
        finally:
            _USER.reset(token)

    def member_gazetteer(shared, user):
        async def get_matcher():
            base = await unfiltered(shared)
            home = gazetteer.async_build_home(hass)  # Exposed entities they can read.
            areas = visible(hass, user)[2]
            home["areas"] = {key: spec for key, spec in home["areas"].items() if key in areas}
            used = {spec.get("floor") for spec in home["areas"].values()}
            home["floors"] = {key: spec for key, spec in home["floors"].items() if key in used}
            cached = homes.get(user.id)
            if cached is not None and cached[0] == home:
                return cached[1]
            matcher = await hass.async_add_executor_job(gazetteer._build_matcher, base, home)
            homes[user.id] = (home, matcher)
            return matcher

        member = copy.copy(shared)
        setattr(member, getter, get_matcher)
        return member

    async def member_fallback(self, *args, **kwargs):
        user = _USER.get()
        if user is None or getattr(self, "_gazetteer", None) is None:
            return await fallback(self, *args, **kwargs)
        agent = copy.copy(self)
        agent._gazetteer = member_gazetteer(self._gazetteer, user)
        return await fallback(agent, *args, **kwargs)

    setattr(gazetteer.GazetteerFallback, getter, unfiltered)
    agent_class._async_gazetteer_fallback = member_fallback

    def restore():
        setattr(gazetteer.GazetteerFallback, getter, shared_matcher)
        agent_class._async_gazetteer_fallback = fallback
        homes.clear()
    return [restore]
