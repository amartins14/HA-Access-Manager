"""The only module that touches Home Assistant auth internals.

HA core fully supports custom auth groups with entity policies (they are loaded, enforced
and saved by `homeassistant/auth/auth_store.py`) but offers no public API to create or edit
them. This bridge uses the store's private group map and save scheduler. It checks for them
up front and refuses to run, rather than guessing, when an HA release changes them.
"""
import logging

import attr
from homeassistant.auth import models
from homeassistant.auth.const import GROUP_ID_ADMIN

from .roles import FULL_ACCESS, SYSTEM_PREFIX, build_policy, clean_name, new_role_id, parse_policy

_LOGGER = logging.getLogger(__name__)

# Pseudo-role of a non-admin user in no auth group: HA gives them no entity access.
NONE = "none"


class Incompatible(Exception):
    """HA's auth internals differ from the tested shape."""


class AuthBridge:
    def __init__(self, hass):
        self.hass = hass
        store = getattr(hass.auth, "_store", None)
        groups = getattr(store, "_groups", None)
        if not isinstance(groups, dict) or not callable(getattr(store, "_async_schedule_save", None)):
            raise Incompatible("Home Assistant auth storage layout is not the supported one.")
        if not {"name", "policy", "id", "system_generated"} <= {field.name for field in attr.fields(models.Group)}:
            raise Incompatible("Home Assistant auth group model is not the supported one.")
        self._store = store

    @property
    def _groups(self):
        return self._store._groups

    # Roles ---------------------------------------------------------------------------------
    def roles(self):
        result = []
        for group in self._groups.values():
            if group.system_generated or group.id.startswith(SYSTEM_PREFIX):
                continue
            areas, entities, editable = parse_policy(group.policy)
            result.append({"id": group.id, "name": group.name or group.id, "areas": areas,
                           "entities": entities, "editable": editable})
        return sorted(result, key=lambda role: role["name"].lower())

    def role(self, role_id):
        group = self._groups.get(role_id)
        if group is None or group.system_generated or role_id.startswith(SYSTEM_PREFIX):
            raise ValueError("Role not found.")
        return group

    async def save_role(self, role_id, name, areas=None, entities=None, *, policy=None):
        """Create or update a role. The panel passes the resolved explicit `policy`; areas and
        entities build a room-based policy (kept for older callers and tests)."""
        name = clean_name(name)
        if policy is None:
            policy = build_policy(areas or {}, entities or {})
        if role_id:
            group = self.role(role_id)
            if not parse_policy(group.policy)[2]:
                raise ValueError("This role uses rules the manager cannot edit.")
            group.name, group.policy = name, policy
        else:
            role_id = new_role_id(name, set(self._groups))
            self._groups[role_id] = models.Group(id=role_id, name=name, policy=policy, system_generated=False)
        await self._apply(f"saved role {role_id}")
        return role_id

    async def set_policies(self, policies):
        """Write rebuilt policies ({role_id: policy}); saves and drops caches only if one changed."""
        changed = [role_id for role_id, policy in policies.items()
                   if role_id in self._groups and self._groups[role_id].policy != policy]
        for role_id in changed:
            self._groups[role_id].policy = policies[role_id]
        if changed:
            await self._apply(f"rebuilt {', '.join(changed)}")
        return changed

    async def delete_role(self, role_id):
        group = self.role(role_id)
        if any(group in user.groups for user in await self.hass.auth.async_get_users()):
            raise ValueError("Move this role's users to another role first.")
        del self._groups[role_id]
        await self._apply(f"deleted role {role_id}")

    # Users ---------------------------------------------------------------------------------
    async def users(self):
        result = []
        for user in await self.hass.auth.async_get_users():
            if user.system_generated:
                continue
            group_ids = [group.id for group in user.groups]
            login = next((cred.data.get("username") for cred in user.credentials
                          if cred.auth_provider_type == "homeassistant"), None)
            admin = user.is_owner or GROUP_ID_ADMIN in group_ids
            if len(group_ids) == 1:
                role = group_ids[0]
            elif not group_ids:
                # HA merges a user's group policies: no group means no entity access, unless
                # the user is the owner.
                role = FULL_ACCESS if admin else NONE
            else:
                role = "mixed"
            result.append({
                "id": user.id, "name": user.name or "Unnamed user", "active": user.is_active,
                "username": login, "local_only": user.local_only,
                "admin": admin, "owner": user.is_owner,
                "role": role,
                "group_ids": group_ids,
            })
        return sorted(result, key=lambda user: (not user["admin"], user["name"].lower()))

    async def assign(self, user_id, role_id):
        user = await self.hass.auth.async_get_user(user_id)
        if user is None or user.system_generated:
            raise ValueError("User not found.")
        if user.is_owner or any(group.id == GROUP_ID_ADMIN for group in user.groups):
            raise ValueError("Administrators always have full access; remove admin rights first.")
        if role_id != FULL_ACCESS:
            self.role(role_id)
        # A single group: HA merges group policies, so staying in "Users" would grant everything.
        await self.hass.auth.async_update_user(user, group_ids=[role_id])
        _LOGGER.info("Access Manager assigned %s to %s", user.name, role_id)

    # Cache ---------------------------------------------------------------------------------
    async def _apply(self, reason):
        await self.invalidate()
        self._store._async_schedule_save()
        _LOGGER.info("Access Manager %s", reason)

    async def invalidate(self):
        """Users cache compiled permissions; drop them so new rules apply to open sessions."""
        for user in await self.hass.auth.async_get_users():
            user.invalidate_cache()
