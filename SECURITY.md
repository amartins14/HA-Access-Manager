# Security policy

Access Manager decides what people can see and do in Home Assistant, so security reports are
welcome and handled first.

## Reporting a vulnerability

Please report privately through GitHub: **Security → Report a vulnerability** on this repository.
Don't open a public issue for something that lets a user see or do more than their role allows.
Include the Home Assistant version, the Access Manager version, and the steps or request that shows
the problem. You'll get an answer within a week.

## Supported versions

Only the latest release gets fixes. Access Manager is tested on the Home Assistant release lines
listed in `custom_components/access_manager/compat.py` (`TESTED`); on other versions it warns in
Settings → System → Repairs.

## What Access Manager does and doesn't protect

- Visibility and control come from Home Assistant's own permission engine: each role is an HA group
  with an explicit list of entities. Turning Access Manager off never unlocks anyone.
- On top of that it filters what HA doesn't: registry lists, search, Activity, history, pages,
  notifications, templates and target lookups for restricted users, and any command that names an
  entity, device or statistic they can't read (camera streams, to-do lists, statistics, Repairs,
  dashboards), and actions that set entities without targeting them (`scene.apply`, `scene.create`).
- Actions are an allow list for members: entity actions (checked by Home Assistant), scripts
  and scenes they control, and a short list of actions that check permissions themselves. Any
  other action, such as a `shell_command`, is refused for them.
- It relies on parts of Home Assistant that aren't a public API (the auth group store, the
  websocket command table, some HTTP routes). It refuses to start if the auth store changes, and
  reports anything it couldn't find, but a new Home Assistant release can change behaviour before an
  update is out. See *Limits* in the README.
- *Local network only* depends on Home Assistant seeing each visitor's real address. Behind a reverse
  proxy or tunnel, configure `use_x_forwarded_for` and `trusted_proxies`, or every remote visitor
  looks local.
