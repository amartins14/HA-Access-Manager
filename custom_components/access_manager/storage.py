"""Home Assistant's Store with Access Manager's versions and upgrade steps (see migrations.py)."""
from homeassistant.helpers.storage import Store

from .migrations import VERSIONS, MigrationError, migrate


class AccessStore(Store):
    def __init__(self, hass, key, **kwargs):
        major, minor = VERSIONS[key]
        super().__init__(hass, major, key, minor_version=minor, **kwargs)

    async def _async_migrate_func(self, old_major_version, old_minor_version, old_data):
        return migrate(self.key, (old_major_version, old_minor_version), old_data)


__all__ = ["AccessStore", "MigrationError"]
