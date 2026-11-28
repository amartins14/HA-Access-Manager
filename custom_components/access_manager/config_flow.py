"""One entry, no settings: roles are edited in the Access panel."""
from homeassistant import config_entries

from .const import DOMAIN


class AccessManagerFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        if user_input is not None:
            return self.async_create_entry(title="Access Manager", data={})
        return self.async_show_form(step_id="user")
