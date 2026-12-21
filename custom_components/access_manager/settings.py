"""Per-role settings HA's policy format cannot hold: pages, the parts of the profile page,
device history/activity, notifications, the dashboard menu (Search, Assist, Edit) and other
(custom) integrations.

Stored in /config/.storage/access_manager.roles. Everything here is an allow list: what a role
doesn't turn on is off. A role Access has never saved (a group made by hand, say) gets what a
new role starts with (NEW_ROLE): no pages, no other integrations, and only the features that
can't change Home Assistant. A page or integration added later starts off, and so does a
profile page part a later HA adds.

Sidebar pages and device data are separate: a role can keep a device's history in its
popup without the History page. Without the data, though, the page cannot work, so turning
data off also removes its page.
"""
from .storage import AccessStore

from .access_window import clean_duration
from .actions import clean_actions
from .limits import clean_limits
from .roles import SYSTEM_PREFIX

PROFILE = "profile"  # The profile page: its own switch and parts (PROFILE_PARTS), never in "pages".
# Parts of the profile page a role can keep; "page" is the page itself with its sidebar button.
PROFILE_PARTS = ("page", "edit_profile", "sign_out", "theme", "dashboard", "sidebar", "language", "region",
                 "browser", "password", "mfa", "sessions", "tokens")
DATA_PAGES = {"history_data": "history", "activity_data": "logbook"}
FLAGS = ("history_data", "activity_data", "notifications", "assist", "search", "edit_dashboard")
# What a role starts with until it is saved: only what lets members look, never what changes
# Home Assistant or reaches past their own browser. Same as the panel's New role.
NEW_ROLE_PROFILE = ("page", "sign_out", "language", "region", "browser")
NEW_ROLE_FLAGS = ("history_data", "activity_data", "search")


def clean_integrations(domains):
    """A role's other integrations: a sorted list of domains (None or nothing = none)."""
    return sorted({str(domain) for domain in domains or () if str(domain)})


def clean_profile(parts):
    """A role's profile parts as a sorted list of known parts; None (not set) = all of them."""
    if parts is None:
        return list(PROFILE_PARTS)
    return [part for part in PROFILE_PARTS if part in set(parts)]


def _stored_limits(value):
    try:
        return clean_limits(value)
    except ValueError:
        return {}


class RoleSettings:
    def __init__(self, hass):
        self._store = AccessStore(hass, "access_manager.roles")
        self._roles = {}
        self._hidden_users = set()
        self._default_role = None  # Role new users get; None = HA's own default (HA Default).

    @property
    def store(self):
        return self._store

    async def load(self):
        data = await self._store.async_load() or {}
        self._roles = {role_id: value for role_id, value in (data.get("roles") or {}).items()
                       if isinstance(value, dict)}
        self._hidden_users = {u for u in (data.get("hidden_users") or []) if isinstance(u, str)}
        self._default_role = data.get("default_role") if isinstance(data.get("default_role"), str) else None

    @property
    def default_role(self):
        return self._default_role

    async def set_default_role(self, role_id):
        self._default_role = role_id or None
        await self._save()

    @property
    def hidden_users(self):
        """Users the admin tucked away in the panel's Hidden list (display only; no access effect)."""
        return sorted(self._hidden_users)

    async def set_user_hidden(self, user_id, hidden):
        (self._hidden_users.add if hidden else self._hidden_users.discard)(user_id)
        await self._save()

    def get(self, role_id):
        value = self._roles.get(role_id) or {}
        saved = "pages" in value  # Saved in the role editor (set), not only converted (grants).
        pages = value.get("pages")
        duration = value.get("default_duration")
        profile = value.get("profile")
        if not isinstance(profile, list) and not saved:
            profile = list(NEW_ROLE_PROFILE)
        integrations = value.get("integrations")
        actions = value.get("actions")
        return {"actions": clean_actions(actions if isinstance(actions, list) else None),"pages": sorted(pages) if isinstance(pages, list) else (None if saved else []),
                "profile": clean_profile(profile if isinstance(profile, list) else None),
                "default_duration": duration if isinstance(duration, int) and not isinstance(duration, bool) else None,
                "local_only": value.get("local_only") is True,
                "limits": _stored_limits(value.get("limits")),
                "integrations": clean_integrations(integrations if isinstance(integrations, list) else None),
                "integrations_read": sorted(set(clean_integrations(value.get("integrations_read") if isinstance(
                    value.get("integrations_read"), list) else None)) - set(clean_integrations(
                        integrations if isinstance(integrations, list) else None))),
                **{flag: (value.get(flag, True) is not False) if saved else flag in NEW_ROLE_FLAGS for flag in FLAGS}}

    async def set(self, role_id, pages, notifications=True, history_data=True, activity_data=True,
                  default_duration=None, local_only=False, limits=None, profile=None, integrations=None,
            integrations_read=None, actions=None, **flags):
        """Save a role's settings; flags not given (assist, search, edit_dashboard) default to on.
        `default_duration` (hours, None = no limit) pre-fills a new member's access end.
        `local_only` keeps every member on HA's "Local network only" (see UserManager).
        `profile` lists the profile page parts they keep (None = all).
        `integrations` lists the other integrations whose commands members may use (None = none);
        `integrations_read` those they may only read from ("Show only", see integration_gate).
        `actions` lists the actions HA doesn't check that members may run (see actions.py)."""
        values = {"notifications": notifications, "history_data": history_data, "activity_data": activity_data,
                  **flags}
        grants = (self._roles.get(role_id) or {}).get("grants")
        self._roles[role_id] = {"pages": None if pages is None else sorted(set(pages) - {PROFILE}),
                                "profile": clean_profile(profile),
                                "default_duration": clean_duration(default_duration),
                                "local_only": bool(local_only),
                                "limits": clean_limits(limits),
                                "integrations": clean_integrations(integrations),
                                "actions": clean_actions(actions),
                                "integrations_read": sorted(set(clean_integrations(integrations_read))
                                                            - set(clean_integrations(integrations))),
                                **{flag: bool(values.get(flag, True)) for flag in FLAGS},
                                **({"grants": grants} if grants is not None else {})}
        await self._save()

    def grants(self, role_id):
        """The role's room/device/entity settings ({"areas", "devices", "entities"}: {id: level}),
        or None for a role Access hasn't converted (or can't edit)."""
        grants = (self._roles.get(role_id) or {}).get("grants")
        if not isinstance(grants, dict):
            return None
        return {key: dict(grants.get(key) or {}) for key in ("areas", "devices", "entities")}

    async def set_grants(self, role_id, grants):
        self._roles.setdefault(role_id, {})["grants"] = {
            key: {item: level for item, level in sorted((grants.get(key) or {}).items())}
            for key in ("areas", "devices", "entities")}
        await self._save()

    async def pin_pages(self, catalog):
        """Turn saved "every page" roles (from before pages were an allow list) into the list of
        pages there are now, so pages added later start off. Returns the roles changed."""
        changed = [role_id for role_id, value in self._roles.items()
                   if "pages" in value and value["pages"] is None]
        for role_id in changed:
            self._roles[role_id]["pages"] = sorted(set(catalog))
        if changed:
            await self._save()
        return changed

    async def remove(self, role_id):
        removed = self._roles.pop(role_id, None) is not None
        if self._default_role == role_id:  # A deleted default role falls back to HA Default.
            self._default_role, removed = None, True
        if removed:
            await self._save()

    async def _save(self):
        await self._store.async_save({"roles": self._roles, "hidden_users": sorted(self._hidden_users),
                                      "default_role": self._default_role})

    def for_user(self, user):
        """Settings for a user whose only group is a manager role; None for everyone else.
        A non-admin in no group has no entity access in HA, so they get what an unsaved role gets."""
        if user is None or user.is_admin:
            return None
        if not user.groups:
            # Never a stored role id: the new-role defaults. HA's own system users are left alone.
            return None if user.system_generated else self.get("")
        if len(user.groups) != 1:
            return None
        group = user.groups[0]
        if group.system_generated or group.id.startswith(SYSTEM_PREFIX):
            return None
        return self.get(group.id)

    def allows(self, user, flag):
        settings = self.for_user(user)
        return settings is None or settings[flag]

    def allows_profile(self, user, part):
        """Whether the user keeps this part of their profile page (and the page itself)."""
        settings = self.for_user(user)
        return settings is None or ("page" in settings["profile"] and part in settings["profile"])

    def allows_action(self, user, action):
        """Whether the user's role allows an action HA doesn't check (non-members: yes)."""
        settings = self.for_user(user)
        return settings is None or action in settings["actions"]

    def allows_integration(self, user, domain):
        """Whether the user may use a custom integration's commands (admins and non-members: yes)."""
        settings = self.for_user(user)
        return settings is None or domain in settings["integrations"]

    def allows_page(self, user, url_path):
        settings = self.for_user(user)
        if settings is None:
            return True
        if url_path == PROFILE:
            return self.allows_profile(user, "page")
        if any(page == url_path and not settings[flag] for flag, page in DATA_PAGES.items()):
            return False
        return settings["pages"] is None or url_path in settings["pages"]

    def allows_dashboard(self, user, url_path):
        """Whether the user may read a dashboard's configuration (lovelace/config): only one of
        the role's pages. None is the default dashboard; admin-only dashboards are never a page."""
        if self.for_user(user) is None:
            return True
        return isinstance(url_path, (str, type(None))) and self.allows_page(user, url_path or "lovelace")

    def popup_access(self, user):
        """What device popups and the dashboard menu may show this user; None = HA's default."""
        settings = self.for_user(user)
        if settings is None:
            return None
        return {"history_data": settings["history_data"], "activity_data": settings["activity_data"],
                "history_page": self.allows_page(user, "history"),
                "activity_page": self.allows_page(user, "logbook"),
                "assist": settings["assist"], "search": settings["search"],
                "edit_dashboard": settings["edit_dashboard"],
                # Buttons other integrations add to the sidebar's header (a sidebar editor's pencil):
                # shown only when one of them is fully on for the role.
                "sidebar_tools": bool(settings["integrations"]),
                "profile": [part for part in settings["profile"] if self.allows_profile(user, part)]}
