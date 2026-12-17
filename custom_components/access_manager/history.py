"""Change history: who changed which user or role in Access, and when.

Kept in /config/.storage/access_manager.history (the latest 300 entries) and shown on the
panel's History tab, which only admins can open. Each entry is
{"at": iso, "by": name, "text": "Changed Maria", "changes": [str | {"text", "time"}]}; a change
with a time is shown as text followed by the date in the viewer's own time zone.
The describe_* functions have no HA imports, so they are unit-testable.
"""
from datetime import datetime, timezone

KEEP = 300
FEATURES = {"history_data": "device history", "activity_data": "device activity", "notifications": "notifications",
            "assist": "Assist", "search": "Search", "edit_dashboard": "dashboard editing"}


def _hours(hours):
    if not hours:
        return "no limit"
    if hours % 24 == 0:
        days = hours // 24
        return f"{days} day{'s' if days != 1 else ''}"
    return f"{hours} hour{'s' if hours != 1 else ''}"


def _limit_text(limits):
    parts = []
    if limits.get("temp_min") is not None or limits.get("temp_max") is not None:
        parts.append(f"thermostats {limits.get('temp_min', '–')}–{limits.get('temp_max', '–')}°")
    if limits.get("light_max") is not None:
        parts.append(f"lights up to {limits['light_max']}%")
    if limits.get("volume_max") is not None:
        parts.append(f"volume up to {limits['volume_max']}%")
    return ", ".join(parts) or "none"


def describe_user_change(before, after, role_name, password_reset=False):
    """What changed between two user rows (as UserManager.users lists them)."""
    changes = []
    if before["name"] != after["name"]:
        changes.append(f"Name: {before['name']} → {after['name']}")
    if (before.get("username") or "") != (after.get("username") or ""):
        changes.append(f"Username: {before.get('username') or 'none'} → {after.get('username') or 'none'}")
    if password_reset:
        changes.append("Password reset")
    if before["admin"] != after["admin"]:
        changes.append("Made an administrator" if after["admin"] else f"No longer an administrator; role {role_name(after['role'])}")
    elif not after["admin"] and before["role"] != after["role"]:
        changes.append(f"Role: {role_name(before['role'])} → {role_name(after['role'])}")
    if before["enabled"] != after["enabled"]:
        changes.append("Can sign in" if after["enabled"] else "Can’t sign in")
    if before.get("starts_at") != after.get("starts_at"):
        changes.append({"text": "From", "time": after["starts_at"]} if after.get("starts_at") else "No start date")
    if before.get("ends_at") != after.get("ends_at"):
        changes.append({"text": "Until", "time": after["ends_at"]} if after.get("ends_at") else "No end date")
    if before.get("local_only") != after.get("local_only"):
        changes.append("Local network only" if after.get("local_only") else "Can sign in from anywhere")
    if before.get("belongs_to") != after.get("belongs_to"):
        changes.append(f"Person: {describe_belongs(before)} → {describe_belongs(after)}")
    return changes


def describe_belongs(row):
    if not row.get("belongs_to"):
        return "their own"
    return f"{row.get('belongs_name')}{' (shared)' if row['belongs_to'].startswith('shared:') else ''}"


def describe_role_change(before, after):
    """What changed between two roles, each {"name", "grants", "settings"} (settings as RoleSettings.get)."""
    changes = []
    if before["name"] != after["name"]:
        changes.append(f"Renamed from {before['name']}")
    if before["grants"] != after["grants"]:
        changes.append("Rooms, devices or entities")
    old, new = before["settings"], after["settings"]
    if old.get("pages") != new.get("pages"):
        changes.append("Pages")
    if old.get("profile") is not None and new.get("profile") is not None and old["profile"] != new["profile"]:
        changes.append("Profile page" if "page" in new["profile"] else "Profile page off")
    for flag, label in FEATURES.items():
        if old.get(flag, True) != new.get(flag, True):
            changes.append(f"{label[0].upper()}{label[1:]} {'on' if new.get(flag, True) else 'off'}")
    if old.get("default_duration") != new.get("default_duration"):
        changes.append(f"Default access: {_hours(new.get('default_duration'))}")
    if old.get("local_only") != new.get("local_only"):
        changes.append("Local network only" if new.get("local_only") else "Not local network only")
    if (old.get("integrations") or []) != (new.get("integrations") or []):
        changes.append(f"Other integrations: {', '.join(new.get('integrations') or []) or 'none'}")
    if (old.get("actions") or []) != (new.get("actions") or []):
        changes.append(f"Allowed actions: {', '.join(new.get('actions') or []) or 'none'}")
    if (old.get("integrations_read") or []) != (new.get("integrations_read") or []):
        changes.append(f"Other integrations, show only: {', '.join(new.get('integrations_read') or []) or 'none'}")
    if (old.get("limits") or {}) != (new.get("limits") or {}):
        changes.append(f"Limits: {_limit_text(new.get('limits') or {})}")
    return changes


class HistoryLog:
    def __init__(self, hass):
        from .storage import AccessStore  # Here, so the rest is testable without HA.
        self.hass = hass
        self._store = AccessStore(hass, "access_manager.history")
        self._entries = []

    @property
    def store(self):
        return self._store

    async def load(self):
        data = await self._store.async_load() or {}
        self._entries = [e for e in data.get("entries") or [] if isinstance(e, dict)][-KEEP:]

    def entries(self):
        """Newest first."""
        return list(reversed(self._entries))

    def add(self, by, text, changes=None):
        self._entries.append({"at": datetime.now(timezone.utc).isoformat(), "by": by, "text": text, "changes": list(changes or [])})
        del self._entries[:-KEEP]
        self._store.async_delay_save(lambda: {"entries": self._entries}, 1)
