"""Allowed-access windows for users. No HA imports, so it is unit-testable.

A user's window is an optional start and end (aware datetimes). Inside it, the user is active
when the admin enabled them; outside it, Home Assistant's own `is_active` is turned off, which
also revokes the user's sessions and refresh tokens.
"""
from datetime import datetime, timezone

MAX_DURATION_HOURS = 24 * 366  # A role's default duration: at most about a year.

BEFORE, WITHIN, AFTER = "before", "within", "after"


def parse_time(value, label):
    """ISO 8601 with a timezone -> aware UTC datetime; None/'' -> None."""
    if value in (None, ""):
        return None
    if not isinstance(value, str):
        raise ValueError(f"Invalid {label}.")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as err:
        raise ValueError(f"Invalid {label}.") from err
    if parsed.tzinfo is None:
        raise ValueError(f"{label.capitalize()} must include a timezone.")
    return parsed.astimezone(timezone.utc)


def clean_window(starts_at, ends_at):
    """Validate a window; returns (start, end) as aware datetimes or None."""
    start, end = parse_time(starts_at, "access start"), parse_time(ends_at, "access end")
    if start and end and start >= end:
        raise ValueError("Access must end after it starts.")
    return start, end


def phase(start, end, now):
    if start and now < start:
        return BEFORE
    if end and now >= end:
        return AFTER
    return WITHIN


def should_be_active(enabled, start, end, now):
    return bool(enabled) and phase(start, end, now) == WITHIN


def status(enabled, start, end, now):
    """What the panel shows: disabled, scheduled (not started), expired, or active."""
    if not enabled:
        return "disabled"
    return {BEFORE: "scheduled", AFTER: "expired", WITHIN: "active"}[phase(start, end, now)]


def next_change(windows, now):
    """Earliest future start or end across all windows, or None."""
    times = [moment for start, end in windows for moment in (start, end) if moment and moment > now]
    return min(times, default=None)


def clean_duration(hours):
    """A role's default access duration in hours; None = no limit."""
    if hours is None:
        return None
    if isinstance(hours, bool) or not isinstance(hours, int) or not 1 <= hours <= MAX_DURATION_HOURS:
        raise ValueError("Default duration must be 1 hour to 366 days.")
    return hours


def iso(moment):
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if moment else None
