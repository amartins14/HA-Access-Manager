"""Several Home Assistant users as one person.

Home Assistant links a person (Settings → People) to at most one user, so someone with a second
login, such as a wall tablet signed in as its own user, shows up as a second person in every
presence card. Access lets a user belong to another person instead:

- ``person:<id>``: the user is another login of that HA person. Their own HA person, if they had
  one, is removed, so presence cards list the person once; the panel shows the person's picture.
- ``shared:<key>``: the user is one of the household's shared accounts (kiosks, wall tablets),
  grouped under a shared person whose name the admin picks. A shared person is only a label in
  Access: it has no HA person, so it never appears in presence cards.

Nothing here changes what a user can see or do: their role still decides that.
"""
import secrets

PERSON = "person:"
SHARED = "shared:"
NEW_SHARED = "shared:new"


def clean_name(name):
    name = " ".join(str(name or "").split())
    if not 1 <= len(name) <= 60:
        raise ValueError("Name must be 1 to 60 characters.")
    return name


def person_collection(hass):
    """HA's storage collection of people (those made in Settings → People), or None.
    HA keeps it in a tuple up to 2026.11 and in a PersonData object from 2026.12."""
    data = hass.data.get("person")
    if data is None:
        return None
    if isinstance(data, tuple):
        return data[1] if len(data) > 1 else None
    return getattr(data, "storage_collection", None)


def persons(hass):
    """Every HA person, from their states: {id, name, user_id, picture, trackers}."""
    result = []
    for state in hass.states.async_all("person"):
        person_id = state.attributes.get("id")
        if not person_id:
            continue
        result.append({"id": person_id, "entity_id": state.entity_id, "name": state.name,
                       "user_id": state.attributes.get("user_id"),
                       "picture": state.attributes.get("entity_picture"),
                       "trackers": len(state.attributes.get("device_trackers") or [])})
    return sorted(result, key=lambda person: person["name"].lower())


def new_key(taken):
    while True:
        key = secrets.token_hex(4)
        if key not in taken:
            return key
