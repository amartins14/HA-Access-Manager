"""Per-role action limits on top of Control: a thermostat range, a maximum light brightness and a
maximum speaker volume. No HA imports, so it is unit-testable.

Limits are stored with the role as {"temp_min", "temp_max", "light_max", "volume_max"} (temperatures
in HA's unit, the others in percent); a missing or None value means no limit. They are applied in
two places (see limit_guard): requests are clamped before HA runs them, and a state that still ends
up past a limit after a member's action (a brightness step, a script, Assist) is set back.
"""
import math

KEYS = ("temp_min", "temp_max", "light_max", "volume_max")
TEMP_RANGE = (-50, 100)  # Sanity bounds; °C or °F.


def _number(value, label, low, high, whole=True):
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"Invalid {label}.")
    if not low <= value <= high:
        raise ValueError(f"{label.capitalize()} must be between {low} and {high}.")
    return int(round(value)) if whole else round(float(value), 1)


def clean_limits(limits):
    """Validated limits with only the set values, or {} for none."""
    if limits in (None, {}):
        return {}
    if not isinstance(limits, dict) or set(limits) - set(KEYS):
        raise ValueError("Invalid limits.")
    cleaned = {
        "temp_min": _number(limits.get("temp_min"), "lowest temperature", *TEMP_RANGE, whole=False),
        "temp_max": _number(limits.get("temp_max"), "highest temperature", *TEMP_RANGE, whole=False),
        "light_max": _number(limits.get("light_max"), "light brightness limit", 1, 100),
        "volume_max": _number(limits.get("volume_max"), "volume limit", 1, 100),
    }
    if cleaned["temp_min"] is not None and cleaned["temp_max"] is not None and cleaned["temp_min"] > cleaned["temp_max"]:
        raise ValueError("The lowest temperature must be below the highest.")
    return {key: value for key, value in cleaned.items() if value is not None}


def brightness_cap(limits):
    """Maximum brightness on HA's 0–255 scale, or None."""
    pct = limits.get("light_max")
    return None if pct is None else max(1, round(pct * 255 / 100))


def _clamp(value, low, high):
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return value
    if low is not None and value < low:
        return low
    if high is not None and value > high:
        return high
    return value


def clamp_call(domain, service, data, limits):
    """The service data a member may send, with absolute values pulled inside the role's limits.
    Returns (data, changed). Relative changes (brightness_step, volume_up) are left to the
    state check, since their result depends on each device's current state."""
    if not limits or not isinstance(data, dict):
        return data, False
    data = dict(data)
    before = dict(data)
    if domain == "light" and service in ("turn_on", "toggle") and limits.get("light_max") is not None:
        if "brightness_pct" in data:
            data["brightness_pct"] = _clamp(data["brightness_pct"], None, limits["light_max"])
        if "brightness" in data:
            data["brightness"] = _clamp(data["brightness"], None, brightness_cap(limits))
    elif domain == "climate" and service == "set_temperature":
        for key in ("temperature", "target_temp_low", "target_temp_high"):
            if key in data:
                data[key] = _clamp(data[key], limits.get("temp_min"), limits.get("temp_max"))
    elif domain == "media_player" and service == "volume_set" and limits.get("volume_max") is not None:
        if "volume_level" in data:
            data["volume_level"] = _clamp(data["volume_level"], None, limits["volume_max"] / 100)
    return data, data != before


def correction(entity_id, state, attributes, limits):
    """(domain, service, data) that brings an entity back inside the limits, or None."""
    if not limits:
        return None
    domain = entity_id.split(".", 1)[0]
    attributes = attributes or {}
    if domain == "light" and state == "on":
        cap = brightness_cap(limits)
        brightness = attributes.get("brightness")
        # One step of slack: devices round brightness.
        if cap is not None and isinstance(brightness, (int, float)) and brightness > cap + 1:
            return "light", "turn_on", {"entity_id": entity_id, "brightness": cap}
    elif domain == "climate":
        low, high = limits.get("temp_min"), limits.get("temp_max")
        data = {}
        for key in ("temperature", "target_temp_low", "target_temp_high"):
            value = attributes.get(key)
            if isinstance(value, (int, float)) and _clamp(value, low, high) != value:
                data[key] = _clamp(value, low, high)
        if data:
            if "target_temp_low" in data or "target_temp_high" in data:
                # A range must be sent whole.
                for key in ("target_temp_low", "target_temp_high"):
                    if key not in data and isinstance(attributes.get(key), (int, float)):
                        data[key] = attributes[key]
            return "climate", "set_temperature", {"entity_id": entity_id, **data}
    elif domain == "media_player" and limits.get("volume_max") is not None:
        volume = attributes.get("volume_level")
        cap = limits["volume_max"] / 100
        if isinstance(volume, (int, float)) and volume > cap + 0.005:
            return "media_player", "volume_set", {"entity_id": entity_id, "volume_level": cap}
    return None
