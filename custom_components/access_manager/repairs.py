"""Repairs items Access Manager raises are notices: submitting one dismisses it."""
from homeassistant.components.repairs import ConfirmRepairFlow


async def async_create_fix_flow(hass, issue_id, data):
    return ConfirmRepairFlow()
