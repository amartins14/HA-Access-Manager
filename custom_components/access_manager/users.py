"""Home Assistant users from the Access panel: create, edit, enable/disable, delete, and
allowed-access windows.

Everything here uses HA's public auth API (the same calls as Settings → People): users,
the Home Assistant login provider for usernames and passwords, and `is_active`. Turning a user
off with `is_active` also revokes their sessions and refresh tokens, so an access window
that ends signs the user out everywhere.

Windows are stored in /config/.storage/access_manager.users. A user without a window is never
touched automatically. Changes made in HA's own user settings are respected: turning a user
off there turns off their access here too; turning them on outside their window is undone.

Passwords set here are temporary: the panel shows them once, and nothing readable is stored.
Access remembers only the hash HA itself stores for that password (its "fingerprint"); when HA's
stored hash changes, the user has chosen their own. Until then they're listed as using a
temporary password (in the panel and under Settings → System → Repairs), and, when the admin asked
for it, the HA app makes them choose a new one at sign-in (see popup.js and my_password).

A role can require "Local network only" (HA keeps that per user, not per group). Access then
keeps every member local-only: when they get the role, when the role is saved, at start-up, and
if it's turned off in HA's own user settings. Each member's own value from before is remembered
and put back when they leave the role.

A user can belong to another person (a second login of theirs) or to a shared person (kiosks):
see people.py. Stored here too, as "belongs" and "shared".

Each member's role is remembered ("roles"). Turning *Administrator* on and back off in HA's own
Settings → People → Users page puts the user in HA's Users group, which drops their role and
gives them every device. Access notices and puts the remembered role back. A user moved to
HA Default from Access itself is forgotten first, so that move stays.
"""
import logging
from datetime import timedelta

from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.auth.providers import homeassistant as auth_ha
from homeassistant.auth import EVENT_USER_ADDED, EVENT_USER_REMOVED, EVENT_USER_UPDATED
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.event import async_track_point_in_utc_time, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import access_window as window
from . import people
from .const import DOMAIN
from .roles import FULL_ACCESS, SYSTEM_PREFIX
from .storage import AccessStore

_LOGGER = logging.getLogger(__name__)
TEMPORARY_ISSUE = "temporary_passwords"
KEEP = object()  # save(): leave who the user belongs to as it is.


_clean_name = people.clean_name


MIN_PASSWORD = 8


def check_password(password, username=None):
    """Minimum rules for passwords set in Access or chosen at first sign-in."""
    password = password or ""
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Use at least {MIN_PASSWORD} characters.")
    if len(password) > 128:
        raise ValueError("Use at most 128 characters.")
    if not password.strip():
        raise ValueError("A password can't be only spaces.")
    if username and password.strip().lower() == username.strip().lower():
        raise ValueError("Don't use the username as the password.")


def _credential(user):
    return next((cred for cred in user.credentials if cred.auth_provider_type == "homeassistant"), None)


class UserManager:
    def __init__(self, hass, bridge, settings=None):
        self.hass = hass
        self.bridge = bridge
        self.settings = settings  # Role settings, for roles that require "Local network only".
        self._local_before = {}  # user_id -> their own local_only before a role required it
        self._store = AccessStore(hass, "access_manager.users")
        self._windows = {}  # user_id -> {"enabled": bool, "starts_at": iso, "ends_at": iso}
        self._old_password_store = Store(hass, 1, "access_manager.passwords", private=True)  # Deleted at start-up since 0.10.
        self._temporary = {}  # user_id -> {"fingerprint": HA's stored hash, "require": bool}
        self._belongs = {}  # user_id -> "person:<HA person id>" or "shared:<key>" (see people.py)
        self._shared = {}  # key -> {"name": str}: shared people, such as the household's kiosks
        self._roles = {}  # user_id -> the Access role they last had (kept while they're an admin)
        self._timer = None
        self._listeners = []
        self.history = None  # HistoryLog, set by the integration: records changes Access makes on its own.

    def _log(self, by, text, changes=None):
        if self.history is not None:
            self.history.add(by, text, changes)

    @property
    def store(self):
        return self._store

    async def load(self):
        data = await self._store.async_load() or {}
        self._windows = {user_id: value for user_id, value in (data.get("users") or {}).items()
                         if isinstance(value, dict)}
        self._local_before = {user_id: value for user_id, value in (data.get("local_before") or {}).items()
                              if isinstance(value, bool)}
        self._temporary = {user_id: value for user_id, value in (data.get("temporary") or {}).items()
                           if isinstance(value, dict) and isinstance(value.get("fingerprint"), str)}
        self._shared = {key: {"name": value["name"]} for key, value in (data.get("shared") or {}).items()
                        if isinstance(value, dict) and isinstance(value.get("name"), str)}
        self._belongs = {user_id: value for user_id, value in (data.get("belongs") or {}).items()
                         if isinstance(value, str) and (value.startswith(people.PERSON)
                                                        or value.removeprefix(people.SHARED) in self._shared)}
        self._roles = {user_id: value for user_id, value in (data.get("roles") or {}).items()
                       if isinstance(value, str) and not value.startswith(SYSTEM_PREFIX)}
        await self._migrate_kept_passwords()
        self._creating = False  # True while Access itself creates a user (its role is chosen already).
        self._listeners = [
            self.hass.bus.async_listen(EVENT_USER_ADDED, self._user_added),
            self.hass.bus.async_listen(EVENT_USER_UPDATED, self._user_updated),
            self.hass.bus.async_listen(EVENT_USER_REMOVED, self._user_removed),
        ]
        await self.reconcile()
        await self.remember_roles()
        await self.enforce_local_all()
        await self.refresh_temporary()
        self._listeners.append(async_track_time_interval(self.hass, self._hourly, timedelta(hours=1)))

    async def _save(self):
        await self._store.async_save({"users": self._windows, "local_before": self._local_before,
                                      "temporary": self._temporary, "belongs": self._belongs,
                                      "shared": self._shared, "roles": self._roles})

    @callback
    def stop(self):
        for unsubscribe in self._listeners:
            unsubscribe()
        self._listeners = []
        if self._timer:
            self._timer()
            self._timer = None

    # Listing -------------------------------------------------------------------------------
    def _window(self, user_id):
        entry = self._windows.get(user_id)
        if not entry:
            return None, None, None
        start, end = window.clean_window(entry.get("starts_at"), entry.get("ends_at"))
        return entry, start, end

    def _belonging(self, user_id, by_id):
        """(value, name) of who a user belongs to; (None, None) for their own person. A link to a
        person deleted since counts as their own."""
        value = self._belongs.get(user_id)
        if not value:
            return None, None
        if value.startswith(people.SHARED):
            shared = self._shared.get(value.removeprefix(people.SHARED))
            return (value, shared["name"]) if shared else (None, None)
        person = by_id.get(value.removeprefix(people.PERSON))
        return (value, person["name"]) if person and person["user_id"] != user_id else (None, None)

    def people_catalog(self):
        """For the panel: HA's people and Access's shared people, with who belongs to them."""
        return {"persons": [{key: person[key] for key in ("id", "name", "user_id", "picture")}
                            for person in people.persons(self.hass)],
                "shared": sorted(({"id": people.SHARED + key, "name": value["name"]}
                                  for key, value in self._shared.items()), key=lambda item: item["name"].lower())}

    async def users(self, caller_id):
        now = dt_util.utcnow()
        # The person linked to each user holds their picture (as in Settings → People).
        everyone = people.persons(self.hass)
        own = {person["user_id"]: person for person in everyone if person["user_id"]}
        by_id = {person["id"]: person for person in everyone}
        result = []
        for user in await self.bridge.users():
            person = own.get(user["id"])
            belongs_to, belongs_name = self._belonging(user["id"], by_id)
            # Another login of someone: their person's picture.
            picture = by_id[belongs_to.removeprefix(people.PERSON)]["picture"] if belongs_to and \
                belongs_to.startswith(people.PERSON) else person and person["picture"]
            entry, start, end = self._window(user["id"])
            enabled = entry["enabled"] if entry else user["active"]
            result.append({**user, "self": user["id"] == caller_id, "enabled": enabled,
                           **self.password_status(user["id"]),
                           "starts_at": window.iso(start), "ends_at": window.iso(end),
                           "status": window.status(enabled, start, end, now),
                           "local_by_role": not user["admin"] and self.role_requires_local(user["role"]),
                           "person_id": person and person["id"],
                           # Phones and trackers on the person: deleting it would remove their presence too.
                           "person_trackers": person["trackers"] if person else 0,
                           "belongs_to": belongs_to, "belongs_name": belongs_name,
                           "picture": picture})
        return result

    # Who a user belongs to ---------------------------------------------------------------------
    def _check_belongs(self, user_id, value, shared_name):
        """Validate before anything changes. Returns what to store: None (their own person),
        "person:<id>", "shared:<key>" or ("new", name) for a shared person to create."""
        if value is None:
            return None
        everyone = {person["id"]: person for person in people.persons(self.hass)}
        if value == people.NEW_SHARED:
            name = _clean_name(shared_name)
            same = next((key for key, shared in self._shared.items() if shared["name"].lower() == name.lower()), None)
            target = people.SHARED + same if same else ("new", name)
        elif value.startswith(people.SHARED):
            if value.removeprefix(people.SHARED) not in self._shared:
                raise ValueError("That shared person no longer exists.")
            target = value
        elif value.startswith(people.PERSON):
            person = everyone.get(value.removeprefix(people.PERSON))
            if person is None:
                raise ValueError("That person no longer exists.")
            if user_id and person["user_id"] == user_id:
                return None  # Their own person.
            if person["user_id"] and self._belongs.get(person["user_id"]):
                raise ValueError(f"{person['name']}'s own login belongs to someone else; pick that person instead.")
            target = value
        else:
            raise ValueError("Unknown person.")
        if user_id:
            mine = next((person for person in everyone.values() if person["user_id"] == user_id), None)
            if mine and any(other != user_id and link == people.PERSON + mine["id"]
                            for other, link in self._belongs.items()):
                raise ValueError(f"Other logins belong to {mine['name']}; move them first.")
            if mine and not self._storage_person(mine["id"]):
                raise ValueError(f"{mine['name']} is a person set up in YAML; remove it there first.")
        return target

    def _storage_person(self, person_id):
        collection = people.person_collection(self.hass)
        if collection is None:
            return None
        return next((item for item in collection.async_items() if item.get("id") == person_id), None)

    async def _apply_belongs(self, user_id, target):
        if isinstance(target, tuple):
            key = people.new_key(self._shared)
            self._shared[key] = {"name": target[1]}
            target = people.SHARED + key
        if target is None:
            self._belongs.pop(user_id, None)
        else:
            self._belongs[user_id] = target
            # Their own HA person goes, so presence cards list them once (or, shared, not at all).
            for person in people.persons(self.hass):
                if person["user_id"] == user_id and self._storage_person(person["id"]):
                    _LOGGER.info("Access Manager removed person %s: the user now belongs to another", person["name"])
                    await people.person_collection(self.hass).async_delete_item(person["id"])
        self._prune_shared()
        await self._save()

    def _prune_shared(self):
        """Shared people nobody belongs to any more go."""
        used = {link.removeprefix(people.SHARED) for link in self._belongs.values() if link.startswith(people.SHARED)}
        for key in [key for key in self._shared if key not in used]:
            self._shared.pop(key)

    async def rename_shared(self, shared_id, name):
        key = str(shared_id or "").removeprefix(people.SHARED)
        if key not in self._shared:
            raise ValueError("That shared person no longer exists.")
        name = _clean_name(name)
        if any(other != key and shared["name"].lower() == name.lower() for other, shared in self._shared.items()):
            raise ValueError(f"There is already a shared person called {name}.")
        old = self._shared[key]["name"]
        self._shared[key] = {"name": name}
        await self._save()
        return old, name

    # Changes -------------------------------------------------------------------------------
    async def _get(self, user_id):
        user = await self.hass.auth.async_get_user(user_id)
        if user is None or user.system_generated:
            raise ValueError("User not found.")
        return user

    def _provider(self):
        try:
            return auth_ha.async_get_provider(self.hass)
        except RuntimeError as err:
            raise ValueError("Home Assistant's username and password login is not enabled.") from err

    async def _username(self, provider, value):
        if provider.data is None:
            await provider.async_initialize()
        username = provider.data.normalize_username(str(value or ""))
        if not username or any(char.isspace() for char in username) or len(username) > 64:
            raise ValueError("Username must be 1 to 64 characters, without spaces.")
        return username

    def _groups(self, admin, role_id):
        if admin:
            return [GROUP_ID_ADMIN]
        if role_id != FULL_ACCESS:
            self.bridge.role(role_id)  # Raises when the role does not exist.
        # A single group: HA merges group policies, so staying in "Users" would grant everything.
        return [role_id]

    async def save(self, caller, user_id, *, name, username=None, password=None, admin=False,
                   local_only=False, enabled=True, role_id=FULL_ACCESS, starts_at=None, ends_at=None,
                   require_change=False, belongs_to=KEEP, shared_name=None):
        """Create (no user_id) or update a user. Validates everything before changing anything.
        `belongs_to`: None for their own person, "person:<id>", "shared:<key>" or "shared:new"
        (with `shared_name`); left out, it stays as it is."""
        name = _clean_name(name)
        belongs = KEEP if belongs_to is KEEP else self._check_belongs(user_id, belongs_to, shared_name)
        start, end = window.clean_window(starts_at, ends_at)
        provider = self._provider() if (username or password or not user_id) else None
        if username or not user_id:
            username = await self._username(provider, username)
        if password is not None and not password:
            raise ValueError("Enter a password.")
        if password:
            check_password(password, username)
        if not user_id and not password:
            raise ValueError("Enter a password for the new user.")

        if not user_id:
            groups = self._groups(admin, role_id)
            try:
                await provider.async_add_auth(username, password)
            except HomeAssistantError as err:
                raise ValueError(f'Username "{username}" is already used or not allowed.') from err
            try:
                self._creating = True
                try:
                    user = await self.hass.auth.async_create_user(name, group_ids=groups, local_only=local_only)
                finally:
                    self._creating = False
                await self.hass.auth.async_link_user(
                    user, await provider.async_get_or_create_credentials({"username": username}))
            except Exception:
                await provider.async_remove_auth(username)
                raise
            _LOGGER.info("Access Manager created user %s", name)
            if self._note_role(user.id, groups):
                await self._save()
            await self.enforce_local(user)
            await self._mark_temporary(user.id, username, require_change)
            await self._set_access(user, enabled, start, end)
            if belongs is not KEEP:
                await self._apply_belongs(user.id, belongs)
            return user.id

        user = await self._get(user_id)
        locked = user.is_owner or user.id == caller.id
        if locked:
            # The owner and the signed-in admin cannot lock themselves out from here.
            if not enabled or start or end:
                raise ValueError("You cannot disable or time-limit the owner or yourself.")
            if user.id == caller.id and not admin and caller.is_admin:
                raise ValueError("You cannot remove your own administrator rights.")
            groups = None
        else:
            groups = self._groups(admin, role_id)

        new_password = password
        credential = _credential(user)
        current = credential and provider and provider.data.normalize_username(credential.data.get("username", ""))
        if username and credential and current != username:
            try:
                await provider.async_change_username(credential, username)
            except HomeAssistantError as err:
                raise ValueError(f'Username "{username}" is already used or not allowed.') from err
        elif username and not credential:
            if not password:
                raise ValueError("Enter a password to give this user a login.")
            try:
                await provider.async_add_auth(username, password)
            except HomeAssistantError as err:
                raise ValueError(f'Username "{username}" is already used or not allowed.') from err
            credential = await provider.async_get_or_create_credentials({"username": username})
            await self.hass.auth.async_link_user(user, credential)
            password = None
        if password:
            if not credential:
                raise ValueError("This user has no Home Assistant login; enter a username too.")
            await provider.async_change_password(credential.data["username"], password)

        enforced = groups is not None and not admin and self.role_requires_local(groups[0])
        if groups is not None and self._note_role(user.id, groups):
            await self._save()
        await self.hass.auth.async_update_user(user, name=name, group_ids=groups,
                                               local_only=None if user.is_owner or enforced else local_only)
        await self.enforce_local(user)
        if new_password and credential:
            await self._mark_temporary(user.id, credential.data["username"], require_change and user.id != caller.id)
        if not locked:
            await self._set_access(user, enabled, start, end)
        if belongs is not KEEP:
            await self._apply_belongs(user.id, belongs)
        _LOGGER.info("Access Manager updated user %s", name)
        return user.id

    async def _set_access(self, user, enabled, start, end):
        if start or end:
            self._windows[user.id] = {"enabled": bool(enabled), "starts_at": window.iso(start),
                                      "ends_at": window.iso(end)}
        else:
            self._windows.pop(user.id, None)
        await self._save()
        active = window.should_be_active(enabled, start, end, dt_util.utcnow())
        if user.is_active != active:
            await self.hass.auth.async_update_user(user, is_active=active)
        self._schedule()

    async def extend(self, caller, user_id, hours):
        """Move a user's access end `hours` later (from now when it already ended). Returns the new end."""
        if isinstance(hours, bool) or not isinstance(hours, int) or not 1 <= hours <= window.MAX_DURATION_HOURS:
            raise ValueError("Invalid duration.")
        user = await self._get(user_id)
        if user.is_owner or user.id == caller.id:
            raise ValueError("You cannot time-limit the owner or yourself.")
        entry, start, end = self._window(user_id)
        if not end:
            raise ValueError(f"{user.name} has no end date.")
        end = max(end, dt_util.utcnow()) + timedelta(hours=hours)
        await self._set_access(user, entry["enabled"], start, end)
        _LOGGER.info("Access Manager extended %s's access until %s", user.name, window.iso(end))
        return window.iso(end)

    async def delete(self, caller, user_id):
        user = await self._get(user_id)
        if user.is_owner or user.id == caller.id:
            raise ValueError("You cannot delete the owner or yourself.")
        name = user.name
        await self.hass.auth.async_remove_user(user)  # Also removes its username and password.
        await self._forget_temporary(user_id)
        _LOGGER.info("Access Manager deleted user %s", name)

    # Remembered roles (HA's Administrator switch) -----------------------------------------------
    def _note_role(self, user_id, group_ids):
        """Remember the role Access is about to give a user; returns True when that changed.
        HA Default forgets it (a deliberate move), Administrator keeps it (for when that ends)."""
        group_ids = list(group_ids or ())
        if group_ids == [FULL_ACCESS]:
            return self._roles.pop(user_id, None) is not None
        if len(group_ids) == 1 and not group_ids[0].startswith(SYSTEM_PREFIX) and self._roles.get(user_id) != group_ids[0]:
            self._roles[user_id] = group_ids[0]
            return True
        return False

    def diagnostics(self):
        """Counts only, for diagnostics.py: no names, ids or dates."""
        return {"access_windows": len(self._windows), "temporary_passwords": len(self._temporary),
                "remembered_roles": len(self._roles), "belong_to_a_person": len(self._belongs),
                "shared_people": len(self._shared), "local_only_kept_by_role": len(self._local_before)}

    def own_local(self, user_id):
        """A member's own "Local network only" from before their role required it, or None."""
        return self._local_before.get(user_id)

    async def assign(self, user_id, role_id):
        """Give a user a role from the Access panel."""
        user = await self.hass.auth.async_get_user(user_id)
        if role_id != FULL_ACCESS:
            self.bridge.role(role_id)  # Raises when the role doesn't exist.
        if user is not None and not user.is_admin and self._note_role(user_id, [role_id]):
            await self._save()
        await self.bridge.assign(user_id, role_id)
        await self.enforce_local(await self.hass.auth.async_get_user(user_id))

    async def remember_roles(self):
        """At start-up: remember every member's role (users from before 0.19 included), and put
        back one that HA's Administrator switch dropped while Access was off."""
        for user in await self.hass.auth.async_get_users():
            await self._follow_role(user.id)

    async def _follow_role(self, user_id):
        """After HA changed a user: put back a role HA's Administrator switch dropped, else
        remember the role they have now; then keep "Local network only" as the role wants."""
        user = await self.hass.auth.async_get_user(user_id)
        if user is None or user.system_generated or user.is_owner:
            return
        group_ids = [group.id for group in user.groups]
        role_id = self._roles.get(user_id)
        if not user.is_admin and group_ids == [FULL_ACCESS] and role_id:
            try:
                role = self.bridge.role(role_id)
            except ValueError:  # The role is gone: HA Default it is.
                self._roles.pop(user_id, None)
                await self._save()
            else:
                _LOGGER.warning("Access Manager put %s back in role %s: Home Assistant's user settings "
                                "had moved them to the Users group", user.name, role_id)
                await self.hass.auth.async_update_user(user, group_ids=[role_id])
                self._log("Access", f"Put {user.name} back in {role.name or role_id}",
                          ["Their administrator setting was changed in Home Assistant's own user settings, "
                           "which removes the role. Use Access to change someone's role."])
        elif not user.is_admin and self._note_role(user_id, group_ids):
            await self._save()
        await self.enforce_local(user)

    # Local network only, by role --------------------------------------------------------------
    def role_requires_local(self, role_id):
        if self.settings is None or not role_id or role_id.startswith(SYSTEM_PREFIX):
            return False
        # "none" and "mixed" have no saved settings, so False, unless an older role has that id.
        return self.settings.get(role_id)["local_only"]

    async def enforce_local(self, user):
        """Keep a member of a local-only role local-only; give back their own value when they leave."""
        if user is None or user.system_generated or user.is_owner:
            return
        role_id = user.groups[0].id if len(user.groups) == 1 and not user.is_admin else None
        # Record or take the remembered value first and save it last: another enforce for the same
        # user (from HA's user-updated event) may run during an await and must see the new state.
        if self.role_requires_local(role_id):
            recorded = user.id not in self._local_before
            if recorded:
                self._local_before[user.id] = bool(user.local_only)
            if not user.local_only:
                _LOGGER.info("Access Manager set %s to local network only (role %s)", user.name, role_id)
                await self.hass.auth.async_update_user(user, local_only=True)
            if recorded:
                await self._save()
        elif user.id in self._local_before:
            before = self._local_before.pop(user.id)
            if bool(user.local_only) != before:
                _LOGGER.info("Access Manager restored %s's own local network setting", user.name)
                await self.hass.auth.async_update_user(user, local_only=before)
            await self._save()

    async def enforce_local_all(self):
        for user in await self.hass.auth.async_get_users():
            await self.enforce_local(user)

    # Passwords -----------------------------------------------------------------------------
    async def _migrate_kept_passwords(self):
        """Before 0.10 passwords were kept readable. Once: anyone still signing in with the one Access
        set is marked as using a temporary password (so they're alerted); then the file is deleted."""
        old = await self._old_password_store.async_load()
        if old is None:
            return
        for user_id, password in (old.get("passwords") or {}).items():
            user = await self.hass.auth.async_get_user(user_id)
            credential = _credential(user) if user else None
            if not credential or not isinstance(password, str) or user_id in self._temporary:
                continue
            try:
                await auth_ha.async_get_provider(self.hass).async_validate_login(credential.data["username"], password)
            except (HomeAssistantError, RuntimeError):
                continue  # Changed since: nothing to flag.
            fingerprint = self._fingerprint(credential.data["username"])
            if fingerprint:
                self._temporary[user_id] = {"fingerprint": fingerprint, "require": False}
        await self._save()
        await self._old_password_store.async_remove()
        _LOGGER.info("Access Manager removed its readable password store; %d user(s) still use a password set in Access",
                     len(self._temporary))

    def _fingerprint(self, username):
        """The hash HA's login provider stores for this username's password (never the password)."""
        try:
            provider = auth_ha.async_get_provider(self.hass)
        except RuntimeError:
            return None
        if provider.data is None:
            return None
        wanted = provider.data.normalize_username(username or "")
        return next((entry.get("password") for entry in provider.data.users
                     if provider.data.normalize_username(entry.get("username", "")) == wanted), None)

    async def _mark_temporary(self, user_id, username, require):
        fingerprint = self._fingerprint(username)
        if fingerprint:
            self._temporary[user_id] = {"fingerprint": fingerprint, "require": bool(require)}
            await self._save()
        await self.refresh_temporary()

    async def _forget_temporary(self, user_id):
        if self._temporary.pop(user_id, None) is not None:
            await self._save()
            await self.refresh_temporary()

    def _still_temporary(self, user_id, user=None):
        entry = self._temporary.get(user_id)
        if not entry:
            return False
        credential = _credential(user) if user else None
        username = credential.data.get("username") if credential else None
        return bool(username) and self._fingerprint(username) == entry["fingerprint"]

    def password_status(self, user_id):
        """For the panel: whether this user's password is still the one set in Access."""
        entry = self._temporary.get(user_id)
        return {"temporary_password": bool(entry) and entry.get("current", True),
                "must_change_password": bool(entry) and entry.get("current", True) and entry["require"]}

    async def set_own_password(self, user, new_password):
        """First sign-in: the user, still on the temporary password Access set and asked to change it,
        chooses their own. They just signed in with the temporary one, so it isn't asked again;
        this only works while HA still has exactly that password (its stored hash is unchanged)."""
        if not await self.must_change(user):
            raise ValueError("Change your password from your profile page.")
        credential = _credential(user)
        username = credential.data["username"]
        check_password(new_password, username)
        provider = self._provider()
        try:
            await provider.async_validate_login(username, new_password)
        except HomeAssistantError:
            pass  # Different from the temporary password, as it should be.
        else:
            raise ValueError("Choose a password different from the temporary one.")
        await provider.async_change_password(username, new_password)
        await self._forget_temporary(user.id)
        self._log(user.name, f"{user.name} chose their own password")
        _LOGGER.info("Access Manager: %s chose their own password", user.name)

    async def must_change(self, user):
        """For the user's own app: choose a new password before going on."""
        if user is None or user.id not in self._temporary:
            return False
        if not self._still_temporary(user.id, user):
            await self._forget_temporary(user.id)  # They've chosen their own.
            return False
        return self._temporary[user.id]["require"]

    async def refresh_temporary(self):
        """Drop users who changed their password; list the rest under Settings → System → Repairs."""
        changed, names = False, []
        for user_id in list(self._temporary):
            user = await self.hass.auth.async_get_user(user_id)
            if user is None or not self._still_temporary(user_id, user):
                self._temporary.pop(user_id)
                changed = True
            else:
                names.append(user.name)
        if changed:
            await self._save()
        if names:
            ir.async_create_issue(
                self.hass, DOMAIN, TEMPORARY_ISSUE, is_fixable=False, is_persistent=False,
                severity=ir.IssueSeverity.WARNING, translation_key=TEMPORARY_ISSUE,
                translation_placeholders={"names": ", ".join(sorted(names)), "count": str(len(names))})
        else:
            ir.async_delete_issue(self.hass, DOMAIN, TEMPORARY_ISSUE)
        return sorted(names)

    @callback
    def _hourly(self, _now):
        self.hass.async_create_task(self.refresh_temporary())

    # Windows -------------------------------------------------------------------------------
    async def reconcile(self, _now=None):
        """Apply every window now (start-up and at each start/end), then wait for the next one."""
        now = dt_util.utcnow()
        changed = False
        for user_id in list(self._windows):
            user = await self.hass.auth.async_get_user(user_id)
            try:
                entry, start, end = self._window(user_id)
            except ValueError:
                entry = None
            if user is None or user.is_owner or entry is None:
                self._windows.pop(user_id)
                changed = True
                continue
            active = window.should_be_active(entry["enabled"], start, end, now)
            if user.is_active != active:
                _LOGGER.info("Access Manager %s %s (access window)",
                             "enabled" if active else "disabled", user.name)
                self._log("Access", f"{user.name}'s access {'started' if active else 'ended'}")
                await self.hass.auth.async_update_user(user, is_active=active)
        if changed:
            await self._save()
        self._schedule()

    @callback
    def _schedule(self):
        if self._timer:
            self._timer()
            self._timer = None
        windows = []
        for user_id in self._windows:
            try:
                windows.append(self._window(user_id)[1:])
            except ValueError:
                continue
        moment = window.next_change(windows, dt_util.utcnow())
        if moment:
            self._timer = async_track_point_in_utc_time(self.hass, self._fire, moment)

    @callback
    def _fire(self, _now):
        self._timer = None
        self.hass.async_create_task(self.reconcile())

    @callback
    def _user_added(self, event):
        # Runs synchronously inside HA's user creation, so a user Access is creating is skipped.
        if not self._creating and event.data.get("user_id"):
            self.hass.async_create_task(self.apply_default_role(event.data["user_id"]))

    async def apply_default_role(self, user_id):
        """A new user HA put in its default group (Users) gets the default role instead."""
        role_id = self.settings.default_role if self.settings else None
        user = await self.hass.auth.async_get_user(user_id)
        if not role_id or user is None or user.system_generated or user.is_admin:
            return
        if [group.id for group in user.groups] != [FULL_ACCESS]:
            return
        try:
            self.bridge.role(role_id)
        except ValueError:
            return
        _LOGGER.info("Access Manager gave new user %s the default role %s", user.name, role_id)
        if self._note_role(user.id, [role_id]):
            await self._save()
        await self.hass.auth.async_update_user(user, group_ids=[role_id])
        await self.enforce_local(user)

    @callback
    def _user_updated(self, event):
        user_id = event.data.get("user_id")
        if user_id in self._windows:
            self.hass.async_create_task(self._adopt(user_id))
        if user_id:
            self.hass.async_create_task(self._follow_role(user_id))

    async def _adopt(self, user_id):
        """Follow `is_active` changes made in HA's own settings, within the window rules."""
        user = await self.hass.auth.async_get_user(user_id)
        try:
            entry, start, end = self._window(user_id)
        except ValueError:
            return
        if user is None or entry is None:
            return
        if window.phase(start, end, dt_util.utcnow()) == window.WITHIN:
            if entry["enabled"] != user.is_active:
                entry["enabled"] = user.is_active
                await self._save()
        elif user.is_active:
            _LOGGER.info("Access Manager disabled %s again: outside their access window", user.name)
            await self.hass.auth.async_update_user(user, is_active=False)

    @callback
    def _user_removed(self, event):
        user_id = event.data.get("user_id")
        self._local_before.pop(user_id, None)
        forgot = self._roles.pop(user_id, None) is not None
        belonged = self._belongs.pop(user_id, None) is not None
        if belonged:
            self._prune_shared()
        if self._windows.pop(user_id, None) is not None or belonged or forgot:
            self.hass.async_create_task(self._save())
        if user_id in self._temporary:
            self.hass.async_create_task(self._forget_temporary(user_id))
