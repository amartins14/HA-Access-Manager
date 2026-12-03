"""Home Assistant version check. No HA imports, so it is unit-testable.

Access Manager relies on HA internals that can change between releases (auth group storage,
websocket command handlers, frontend structure). It is checked on the release lines in TESTED,
with tests/ha_runtime_check.py and live. On any other version it still runs, but warns: in the
log, as a repair issue under Settings → System → Repairs, and at the top of the Access panel.
Below MINIMUM it is known not to work.
"""
import re

MINIMUM = "2026.10.0"
TESTED = ("2026.10", "2026.11", "2026.12")  # Release lines (year.month) checked by the runtime check or live.


def _parse(version):
    match = re.match(r"(\d+)\.(\d+)(?:\.(\d+))?", str(version))
    if not match:
        return None
    return tuple(int(part or 0) for part in match.groups())


def check(version, missing=()):
    """Compatibility of an HA version. `missing` lists HA commands or routes the manager
    expected to filter but did not find (so their filtering is off)."""
    parsed, minimum = _parse(version), _parse(MINIMUM)
    tested = [_parse(line) for line in TESTED]
    if parsed is None:
        status = "unknown"
    elif parsed < minimum:
        status = "older"
    elif parsed[:2] in [line[:2] for line in tested]:
        status = "tested"
    elif parsed[:2] > max(tested)[:2]:
        status = "newer"
    else:
        status = "untested"
    return {"ha_version": str(version), "minimum": MINIMUM, "tested": list(TESTED), "status": status,
            "missing": sorted(set(missing)), "ok": status == "tested" and not missing}


def describe(result):
    """One sentence for the log, repair issue and panel."""
    tested = " and ".join(result["tested"])
    base = {
        "older": f"Home Assistant {result['ha_version']} is older than {result['minimum']}, which Access Manager needs.",
        "newer": f"Home Assistant {result['ha_version']} is newer than the versions Access Manager was tested on ({tested}).",
        "untested": f"Access Manager was not tested on Home Assistant {result['ha_version']} (tested: {tested}).",
        "unknown": f"Access Manager could not read the Home Assistant version ({result['ha_version']}).",
        "tested": "",
    }[result["status"]]
    if result["missing"]:
        base = (base + " " if base else "") + (
            "These parts of Home Assistant were not found, so their filtering is off: "
            + ", ".join(result["missing"]) + ".")
    if base:
        base += " Access rules may not fully work; check for an Access Manager update."
    return base
