"""Removing Access Manager without leaving anyone in a role nobody can edit any more.

Home Assistant has no screen for custom groups, so a role left behind keeps limiting its members
with no way to change it. Two ways out:

- **Remove from the Access panel** (Roles → Remove Access Manager): every member leaves their
  role for the group the admin picks (turned off, Read only, or HA Default), gets their own
  "Local network only" back, the roles and Access's own files are deleted, and then the
  integration entry is removed. Nothing is unlocked unless the admin picks HA Default.
- **Removed from Settings → Devices & services** (or anything else): roles stay in force, the
  fail-closed direction, and a Repairs item names who is still limited and how to undo it.
"""
import logging

from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY, GROUP_ID_USER
from homeassistant.helpers import issue_registry as ir

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
LEFT_ISSUE = "roles_left"
# What members get: their login turned off, HA's Read only group, or HA Default (every device).
CHOICES = {"off": GROUP_ID_READ_ONLY, "read_only": GROUP_ID_READ_ONLY, "full": GROUP_ID_USER}


async def members(hass, bridge):
    """Users (admins included) who are in at least one Access role."""
    role_ids = {role["id"] for role in bridge.roles()}
    return [user for user in await hass.auth.async_get_users()
            if not user.system_generated and any(group.id in role_ids for group in user.groups)]


async def release(hass, bridge, users, choice):
    """Move every member out of their role, then delete the roles. Returns the members' names.
    `users` is the UserManager: stopped first, so it doesn't put anyone back in a role."""
    if choice not in CHOICES:
        raise ValueError("Choose what members get.")
    users.stop()
    role_ids = {role["id"] for role in bridge.roles()}
    moved = []
    for user in await members(hass, bridge):
        keep = [group.id for group in user.groups if group.id not in role_ids]
        admin = user.is_owner or GROUP_ID_ADMIN in keep
        groups = keep or [CHOICES[choice]]
        changes = {"group_ids": groups}
        own_local = users.own_local(user.id)
        if own_local is not None and not user.is_owner:
            changes["local_only"] = own_local
        if choice == "off" and not admin:
            changes["is_active"] = False  # HA also signs them out everywhere.
        await hass.auth.async_update_user(user, **changes)
        moved.append(user.name or "Unnamed user")
        _LOGGER.warning("Access Manager removal: %s moved to %s%s", user.name, ", ".join(groups),
                        " and turned off" if changes.get("is_active") is False else "")
    for role_id in role_ids:
        await bridge.delete_role(role_id)
    return moved


async def forget(hass, stores):
    """Delete Access's own files and notices (after release)."""
    for store in stores:
        await store.async_remove()
    for issue_id in [issue_id for (domain, issue_id) in ir.async_get(hass).issues if domain == DOMAIN]:
        ir.async_delete_issue(hass, DOMAIN, issue_id)


async def report_left(hass, bridge):
    """After the entry was removed some other way: name who is still limited by a role."""
    left = [user for user in await members(hass, bridge) if not user.is_admin]  # Admins aren't limited.
    if not left:
        ir.async_delete_issue(hass, DOMAIN, LEFT_ISSUE)
        return
    names = ", ".join(sorted(user.name or "Unnamed user" for user in left))
    _LOGGER.warning("Access Manager was removed; these users keep their role's limits: %s", names)
    ir.async_create_issue(
        hass, DOMAIN, LEFT_ISSUE, is_fixable=False, is_persistent=True, severity=ir.IssueSeverity.WARNING,
        translation_key=LEFT_ISSUE, translation_placeholders={"count": str(len(left)), "names": names})
