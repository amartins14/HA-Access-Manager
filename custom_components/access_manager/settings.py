"""Per-role settings HA's policy format cannot hold: pages, device history/activity, notifications,
and the dashboard menu (Search, Assist, Edit).

Stored in /config/.storage/access_manager.roles. A role with no entry keeps HA's defaults
(every non-admin page, history and activity in device popups, notifications shown), so
installing or upgrading changes nothing.

Sidebar pages and device data are separate: a role can keep a device's history in its
popup without the History page. Without the data, though, the page cannot work, so turning
data off also removes its page.
"""
from homeassistant.helpers.storage import Store

from .access_window import clean_duration
from .limits import clean_limits
from .roles import SYSTEM_PREFIX

ALWAYS_ALLOWED = {"profile"}  # A user must always reach their own profile (sign out, language).
DATA_PAGES = {"history_data": "history", "activity_data": "logbook"}
FLAGS = ("history_data", "activity_data", "notifications", "assist", "search", "edit_dashboard")


def _stored_limits(value):
    try:
        return clean_limits(value)
    except ValueError:
        return {}


class RoleSettings:
    def __init__(self, hass):
        self._store = Store(hass, 1, "access_manager.roles")
        self._roles = {}
        self._hidden_users = set()
        self._default_role = None  # Role new users get; None = HA's own default (HA Default).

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
        pages = value.get("pages")
        duration = value.get("default_duration")
        return {"pages": sorted(pages) if isinstance(pages, list) else None,
                "default_duration": duration if isinstance(duration, int) and not isinstance(duration, bool) else None,
                "local_only": value.get("local_only") is True,
                "limits": _stored_limits(value.get("limits")),
                **{flag: value.get(flag, True) is not False for flag in FLAGS}}

    async def set(self, role_id, pages, notifications=True, history_data=True, activity_data=True,
                  default_duration=None, local_only=False, limits=None, **flags):
        """Save a role's settings; flags not given (assist, search, edit_dashboard) default to on.
        `default_duration` (hours, None = no limit) pre-fills a new member's access end.
        `local_only` keeps every member on HA's "Local network only" (see UserManager)."""
        values = {"notifications": notifications, "history_data": history_data, "activity_data": activity_data,
                  **flags}
        grants = (self._roles.get(role_id) or {}).get("grants")
        self._roles[role_id] = {"pages": None if pages is None else sorted(set(pages) - ALWAYS_ALLOWED),
                                "default_duration": clean_duration(default_duration),
                                "local_only": bool(local_only),
                                "limits": clean_limits(limits),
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
        """Settings for a user whose only group is a manager role; None for everyone else."""
        if user is None or user.is_admin or len(user.groups) != 1:
            return None
        group = user.groups[0]
        if group.system_generated or group.id.startswith(SYSTEM_PREFIX):
            return None
        return self.get(group.id)

    def allows(self, user, flag):
        settings = self.for_user(user)
        return settings is None or settings[flag]

    def allows_page(self, user, url_path):
        settings = self.for_user(user)
        if settings is None or url_path in ALWAYS_ALLOWED:
            return True
        if any(page == url_path and not settings[flag] for flag, page in DATA_PAGES.items()):
            return False
        return settings["pages"] is None or url_path in settings["pages"]

    def popup_access(self, user):
        """What device popups and the dashboard menu may show this user; None = HA's default."""
        settings = self.for_user(user)
        if settings is None:
            return None
        return {"history_data": settings["history_data"], "activity_data": settings["activity_data"],
                "history_page": self.allows_page(user, "history"),
                "activity_page": self.allows_page(user, "logbook"),
                "assist": settings["assist"], "search": settings["search"],
                "edit_dashboard": settings["edit_dashboard"]}
