"""Upgrading Access Manager's own stored data. No HA imports, so it is unit-testable.

Each file in /config/.storage that Access writes has a version (major.minor), as Home Assistant's
Store keeps it. When a release changes what a file holds, it raises that file's version in
VERSIONS and adds a step to STEPS that turns data of the old version into the next one. Loading
runs every step from the stored version up to the current one, in order, before Access reads it.

- A newer minor version (written by a later Access Manager, then rolled back) is read as it is:
  minor changes only add things, which older code ignores.
- A newer major version can't be read: Home Assistant refuses to load it, and setup stops with a
  message instead of guessing. Roles stay enforced by HA meanwhile.
- An older version with no step to the next one is a bug: setup stops rather than lose data.
"""

# Current version of each file: (major, minor).
VERSIONS = {
    "access_manager.roles": (1, 1),
    "access_manager.users": (1, 1),
    "access_manager.history": (1, 1),
}

# STEPS[key][(major, minor)] = (function(data) -> data, (next_major, next_minor)).
# None yet: 1.1 is the first versioned shape. Add a step with every version bump.
STEPS = {key: {} for key in VERSIONS}


class MigrationError(Exception):
    """Stored data that this version can't bring up to date."""


def migrate(key, old_version, data, *, versions=VERSIONS, steps=STEPS):
    """Bring `data`, stored at `old_version` (major, minor), up to the current version of `key`."""
    current = versions[key]
    version = tuple(old_version)
    if version[0] > current[0]:
        raise MigrationError(f"{key} was saved by a newer Access Manager (version {version[0]}.{version[1]}).")
    table = steps.get(key, {})
    while version < current:
        step = table.get(version)
        if step is None:
            if version[0] == current[0]:  # A minor version with nothing to change.
                version = (version[0], version[1] + 1)
                continue
            raise MigrationError(f"{key}: no upgrade from version {version[0]}.{version[1]}.")
        function, following = step
        if tuple(following) <= version:
            raise MigrationError(f"{key}: the upgrade from {version[0]}.{version[1]} goes backwards.")
        data = function(data)
        version = tuple(following)
    return data
