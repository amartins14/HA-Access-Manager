# Changelog

## 0.21.10

- Fix documentation drift in README and CHANGELOG. Move the 'User pictures' row back into the Files and data table (README.md around lines 448-458). Add node tests/test_popup.mjs to Development. Add settings.py, people.py and notices.py to the source table. Check section order, Contents links, version badge and UI labels against the workspace guideline 'Documentation for Home Assistant (HACS) projects'. Check CHANGELOG.md against that guideline and, if it requires dates, date the 0.21.3 and older entries from their releases. Docs only.

## 0.21.9

Released 2026-12-21.

- **Clearer message when Access Manager is disabled.** Hiding or unhiding a user while Access
  Manager is turned off now replies "Access Manager is disabled." instead of failing with an
  unexplained error.

## 0.21.8

Released 2026-12-21.

- **Security fix: saving a role no longer opens what the request didn't mention.** If a request to
  update a role left out its pages, the role got every page; left-out profile page parts were all
  turned on, and left-out "Local network only" was turned off. All three now stay as they are. A new
  role, or one never saved in the editor, gets no pages, the usual new-role profile parts and "Local
  network only" off. The Access panel always sends all three, so nothing changes there.

## 0.21.7

Released 2026-12-21.

- **The Marketplace and HACS now install the release zip.** They used to copy the source files of
  the release tag. They now download `access-manager.zip`, the file the release build makes, which
  also carries a `SHA256SUMS` you can check by hand. Neither of them checks it for you.
- **The zip has a new name and layout.** `access-manager.zip` (no version in the name) holds the
  contents of the `access_manager` folder, without the README. `tools/install.sh` installs it, and
  still installs the older `access-manager-<version>.zip` if you need to go back.
- **Installing from the default branch is no longer offered**, since a branch has no release zip.
- **Older versions:** 0.21.6 and earlier still install from their source. Updating from them and
  going back to them works, but HACS may fail on a first download of one: download the latest
  release first, then pick the older version.

## 0.21.6

Released 2026-12-21.

- **`tools/install.sh` installs on Home Assistant 2026.12.** It still refused it, although Access
  Manager is tested there. The script now takes the accepted versions from the tested list inside
  the package you install, so the two stay the same. On any other version it still refuses, names
  the versions it accepts, and leaves your installation as it was.

## 0.21.5

Released 2026-12-21.

- **Users in no group show as “No group – no access”.** A user who belongs to no group (and isn't an
  administrator) was listed as *HA Default*, as if they had full access. Home Assistant gives them
  no entities, so the Users tab now says so, lists them in a notice with an **Assign a role**
  button, and their editor starts with no role picked instead of HA Default.
- **They get what a brand-new role gets.** Page, feature, profile, action and integration limits
  didn't apply to users in no group. They now have no pages, no allowed actions and only the
  features a new role starts with, until you give them a role. Diagnostics count them separately.
- **A role named “None” or “Mixed” is a normal role.** New ones get a different internal id, so
  Access can't mistake their members for users in no group or in several. Existing ones keep
  their id, and their *Local network only* setting is applied like any other role's.

## 0.21.4

Released 2026-12-21.

- **Assist now reports a missing fallback matcher.** If a Home Assistant update changes the part
  of Assist that guesses at sentences it cannot parse, Access Manager used to skip its filter
  without saying so, and that guess could use every exposed name for members. It now logs a
  warning and lists *Assist fallback matching* in the Repairs notice about untested versions.

## 0.21.3

Released 2026-12-21.

- **Show only no longer counts `load` and `config` as reads.** A command named just `load` or
  `config` after `<integration>/` can change something, so members with that integration on
  Show only are now refused it. `get_config` and the other listed reads still work, and capital
  letters in a name no longer matter.
- **Upgrading:** if part of an integration's display relied on `load` or `config`, it may stop
  showing for members with Show only.

## 0.21.2

Released 2026-12-21.

- **Security fix: Show only could let members change things.** It treated any command of an
  integration as a read if its name merely started with a read word, so a member could run one
  such as `get_reset` or `list_send`. The whole name after `<integration>/` must now be a listed
  read: `subscribe`, `get`, `list`, `info`, `status`, `fetch`, `load`, `read`, `view`, `search`,
  `config`, `get_config`, `get_info`, `get_layout`, `get_settings` or `get_status`. Upgrade if a
  role has an integration on Show only.
- **Upgrading:** a read with any other name (`get_items`, say) is now refused for Show only, so
  part of an integration's display may stop showing for members.

## 0.21.1

Released 2026-12-21.

- **Safer defaults for saving roles and users.** If a request to save a role leaves out a
  setting, it now falls back to *off* rather than on: notifications, Assist and editing
  dashboards are off, and the other three (history, Activity, search) follow what a brand-new
  role starts with. Saving a user now needs a role to be named; it no longer quietly gives
  full access. The Access panel always sends everything, so nothing changes there.

## 0.21.0

Released 2026-12-17.

- **Allowed actions per role.** Since 0.20.0, members can't run actions that don't act on a
  device, such as a notification or a shell command. A role can now allow some by name under
  **Features → Allowed actions**. Access reads the dashboards the role gets and lists the
  actions their buttons run (tap, hold and double-tap actions, including inside stacks), so a
  guest's buttons are one switch away from working again. Nothing is allowed just because a
  dashboard uses it, so editing a dashboard never changes what members can do. Any other action
  can be found by name. Allowing one lets members run it from anywhere, not only from that
  button, since Home Assistant can't tell the two apart. The role preview, History and
  diagnostics show the allowed actions.

## 0.20.0

Released 2026-12-17.

- **Actions are an allow list for members.** Home Assistant only checks permissions in entity
  actions (a light, a lock, a to-do list) and in admin-only ones. Any member could call every
  other action directly: a `shell_command`, a `rest_command`, a `notify` service. For members,
  those are now refused, including ones an integration adds later. Allowed besides entity
  actions:
  - a script's own action and `scene.apply` or `scene.create`, with Control of the script or the
    entities they set;
  - `homeassistant.turn_on`, `turn_off`, `toggle` and `update_entity`, which check permissions
    themselves;
  - dismissing notifications, when the role shows them;
  - actions of another integration the role turns fully **On** (Show only doesn't run actions).
- **Upgrading:** a dashboard button that runs such an action for a member stops working. Put the
  action in a script and give the role Control of the script, or turn the integration On.

## 0.19.1

Released 2026-12-17.

Security fixes, from a review of the whole codebase. Upgrade if you have members.

- **Commands that skipped Home Assistant's permission checks.** A member could call some of
  Home Assistant's own commands directly and get past their role: a live stream of any camera
  (`camera/stream`, `camera/webrtc/*`), any to-do or shopping list (read and reorder), any
  sensor's long-term statistics, every Repairs item with its details (Access's own name devices,
  rooms and users) and dismiss them, the configuration of dashboards their role doesn't get, and
  registry lookups and floor and label names for what they can't see. For members, any command
  that names an entity they can't read or a device they can't see is now refused, including
  commands a later Home Assistant adds. Statistics follow the same rule (the ones that belong to
  no entity need the Energy page), Repairs are refused, dashboards follow the role's pages, and
  floor and label lists only show what members can see.
- **Actions that set entities without targeting them.** `scene.apply` and `scene.create` let a
  member set any entity (unlock a door, say), because Home Assistant only checks an action's
  target. They now need Control of every entity they set. A script's own action
  (`script.<name>`) needs Control of the script, like `script.turn_on`.

## 0.19.0

Released 2026-12-17.

- **Remove Access Manager cleanly.** Home Assistant has no screen for roles, so removing the
  integration left everyone in a role limited, with no way to change it. **Roles → Remove Access
  Manager** now asks what people with a role get (their login turned off, *Read only*, or
  *HA Default*), moves them out, gives them their own *Local network only* back, deletes the
  roles and Access's settings and history, and removes the integration. Removing it from
  Settings → Devices & services still keeps every role in force (it never unlocks anyone), and
  now raises a Repairs item naming who is still limited.
- **The Administrator switch no longer drops a role.** Turning *Administrator* on and off in Home
  Assistant's own Settings → People → Users page moved the person to HA's Users group, which can
  see and control everything. Access now remembers each member's role, puts it back, and notes
  it in History. It also catches this at start-up if it happened while Access was off. Moving
  someone to *HA Default* in Access stays as it is.
- **Download diagnostics.** Settings → Devices & services → Access Manager → Download
  diagnostics: versions, parts of HA that weren't found, and counts per role, with no names or
  ids of people, roles, rooms, devices or entities.
- **Versioned settings files.** Access's own files now upgrade through explicit steps when a
  release changes them. A file saved by a newer, incompatible Access Manager stops setup with a
  message instead of being overwritten.
- **Tested on** Home Assistant 2026.10.4, 2026.11.3 and 2026.12.2.

## 0.18.0

Released 2026-12-10.

- **Several logins, one person.** Home Assistant links a person to only one user, so someone with
  a second login (a wall tablet signed in as its own user) showed up twice in presence cards.
  In a user's Account tab, **Belongs to** now makes a login another account of an existing
  person, or one of the household's shared logins under a **shared person** you name (kiosks,
  say). Saving removes the login's own person from Settings → People, after asking, so presence
  cards list everyone once; a shared person is never an HA person, so it isn't listed at all.
  The Users list shows *Another login of …* under the name, and each shared person's logins in
  a section of their own, where its name can be changed for all of them. Nothing about what
  they can see or do changes: that still comes from their role.

## 0.17.1

Released 2026-12-10.

- **Show only, for other integrations.** In 0.17.0 an integration was either off or fully on for
  a role, so members lost the Easy Sidebar Pro layout an admin set for everyone unless they also
  got its editor. Each integration is now **Off**, **Show only** or **On**. Show only lets members
  read: its commands named like a read (`subscribe`, `get`, `list`...) and GET requests to its
  endpoints. Anything that would save or change something is refused, and buttons other
  integrations add to the sidebar's header (Easy Sidebar Pro's pencil) stay hidden unless one
  integration is fully on for the role.

## 0.17.0

Released 2026-12-10.

- **Other integrations are an allow list.** Integrations you install yourself (from HACS, say)
  can add commands, REST endpoints and buttons for every user: Easy Sidebar Pro's edit pencil
  showed for members and let them save sidebar layouts. For members, every command and
  signed-in endpoint of a custom integration is now refused unless their role turns it on, under
  **Features → Other integrations**. One installed later starts off. Without its commands such
  a plugin gets nothing from the server, so Easy Sidebar Pro no longer shows its pencil to them.
  Home Assistant's own commands and admins are unaffected.
- **Roles Access never saved start locked down.** A role made outside Access (a hand-made group)
  used to keep every page and feature until saved in the editor. It now gets what a new role
  starts with: no pages, no other integrations, device history and activity, Search, and the
  profile page with Sign out, language and browser settings.
- **Upgrading:** members lose the commands of every custom integration until you turn the ones
  they need back on for their role (browser_mod and Alarmo cards, for example, need theirs).


## 0.16.0

Released 2026-12-06.

- **Know when a device gets access on its own.** When a device joins a room (added to Home
  Assistant or moved there) and a role's **New devices** level for that room is See or Control,
  Access raises an item in **Settings → System → Repairs**: the device, the room, and which roles
  can now see or control it. A new entity on a device already there is named too. Repairs are
  only shown to administrators, so members never read about devices outside their role. Submit
  the item to dismiss it; it also goes away if the device is removed. Devices with a level you
  set yourself, and rooms whose New devices level is Hidden, raise nothing.

## 0.15.5

Released 2026-12-05.

- **Assist no longer names devices outside a member's role.** Asked about one ("turn on the
  bedroom light", "what is the garage temperature"), it answered "Bedroom light is not exposed",
  which tells them the device exists. Their request is now understood with only the names of
  their own devices, rooms and floors, so the reply is word for word the one for a device or
  room that doesn't exist.
- **View-only devices in Assist actions.** "Turn off all the lights" also tried the lights a
  member can only see: Home Assistant refused those, but Assist still said it turned off all of
  them and logged an error. Assist now acts only on the devices they can control.
- Tests run a member's Assist through Home Assistant's own agent and AI agents' Assist tools, and
  card templates through its own template rendering, on every tested Home Assistant release.

## 0.15.4

Released 2026-12-05, as part of 0.15.5.

- **Every filtered surface is an allow list.** The profile page became one in 0.15.1; the rest
  still hid only what Access knew about, so anything new showed. Now, for members:
  - the dashboard header (and its ⋮ menu) shows only Search, Assist and the editing tools the
    role keeps; a button a later HA or another panel adds stays hidden;
  - the device popup header shows only History (with the device data), the phone app's
    **Add to** and a camera's snapshot download; any other button or menu item stays hidden;
  - once a role has a page list, a page with no sidebar entry that an integration adds is no
    longer sent to its members. HA's own routes (an unknown address, my.home-assistant.io
    links) and roles without a page list are unchanged.
  - Items that appear after a header draws are hidden from the moment they appear.

## 0.15.3

Released 2026-12-04.

- **No empty headings on the Overview.** HA's own Overview puts a "Summaries" heading over
  cards only admins see (Repairs, Updates), so members got the heading with nothing under it.
  A dashboard section left with only its heading is now hidden for members, and shows again as
  soon as anything under it does.

## 0.15.2

Released 2026-12-04.

- **Greetings render for members.** Templates stay refused for users with a role, since they
  can read every device, except those that only use what the card sends: their name (`user`)
  and the card's config, with plain text filters and no function calls. "Welcome {{ user }}" on
  a dashboard now shows their name instead of the raw template.

## 0.15.1

Released 2026-12-04.

- **The profile page is a real allow list.** Cards and rows that another integration or card
  adds to a member's profile page later (a sidebar organiser's section, for one) showed up,
  because Access only hid what was there when the page drew. Now anything Access doesn't keep
  is hidden by a style from the moment it appears.

## 0.15.0

Released 2026-12-04.

- **Assist knows only the member's own devices.** Home Assistant exposes entities to Assist for
  everyone, so a member could ask Assist about devices outside their role. Now, while Assist
  handles their request, it sees only the exposed entities they can read: it neither answers
  about the others nor acts on them. Covers HA's built-in agent and AI agents, typed and by
  voice. Admins, voice satellites and automations keep the full list.

## 0.14.4

Released 2026-12-03.

- **Tested on Home Assistant 2026.12.** Its Python, websocket and frontend changes leave Access
  untouched: every command and route it filters is still there, and the profile page's rows,
  cards and sub-pages are the same. The "newer than tested" warning no longer shows on 2026.12.

## 0.14.3

Released 2026-11-30.

- **Tabs in Home Assistant's header**, as on HA's dashboards: Users, Roles and History, and the
  editor's tabs, sit in the top bar on phones and wide screens. The bottom bar from 0.14.2 is gone.
  An editor shows the name of the role or user above its content.
- **Header height in the phone app.** The space for the notch was added twice, making the header
  taller than HA's own; it is now added once.
- ha-panel-kit 0.5.6.

## 0.14.2

Released 2026-11-30.

- **One top bar on phones.** The tabs (Users, Roles, History, and the editor's tabs) were a
  second bar under Home Assistant's header. On phones they are now HA's bottom tab bar, with an
  icon and the name, as on HA's own tabbed pages; a dot still marks a tab with changes. Wide
  screens are unchanged.
- ha-panel-kit 0.5.5.

## 0.14.1

Released 2026-11-30.

- **New roles start safe.** No rooms, devices or pages, as before, and now only the features
  that can't change Home Assistant: history and activity of their devices, Search, and the
  profile page with Sign out, Language, Time zone and formats, and Browser and app settings.
  Assist, editing, notifications, name and picture, theme, default dashboard, customize sidebar,
  password, two-step verification, signed-in devices and tokens start off.

## 0.14.0

Released 2026-11-30.

- **Profile page per role.** The Pages tab now lists the *Profile page* (the button with their
  name at the bottom of the sidebar) with the other pages, and the Features tab has a *Profile
  page* card for single parts of it: Edit name and picture, Sign out, Theme,
  Default dashboard, Customize sidebar, Language, Time zone and formats, Browser and app
  settings, Change password, Two-step verification, Signed-in devices and Long-lived access
  tokens. Parts that change something are also refused by Home Assistant.
- The profile page is an allow list: anything a later Home Assistant adds to it stays hidden
  until Access knows it.
- **Pages are always an allow list.** Saving a role with every page on used to mean "every page",
  so a page an integration added later showed up for that role. Now the role keeps the pages that
  were on, and new pages start off. Roles saved that way before get the pages there are when
  0.14.0 first starts.
- New roles keep only the profile page and Sign out; existing roles keep the whole profile page.

## 0.13.0

Released 2026-11-29.

- The panel is built from Home Assistant's own elements: its header and tabs, cards, buttons,
  switches, checkboxes, text and number fields, dropdowns, dialogs, tooltips and icons. Your
  theme and other customisations now apply to Access exactly as they do to the rest of Home
  Assistant. They come through the shared ha-panel-kit, so a Home Assistant change needs only a
  kit update.
- No browser controls left: the number boxes, the "Also delete their person" checkbox, the
  switches, the search boxes and the plain browser tooltips are all Home Assistant's own now.
- Dates use Home Assistant's own date and time picker, with a clear button next to each.
- Pictures use Home Assistant's picture upload, the same as in Settings → People, with round
  cropping.
- Typing in a search box no longer redraws the whole page, so it keeps its place.

## 0.12.1

Released 2026-11-29.

- The **?** icons line up with their labels and the **?** sits centred in its circle: it is now
  Home Assistant's own help icon, the same in all four apps.

## 0.12.0

Released 2026-11-29.

- Wider screens use two columns: People next to Administrators and Access ending soon, rooms in
  a grid, pages in two columns, Features next to Limits, the preview's summary next to its
  devices, and the role and user settings side by side. Phones keep one column.
- Less text on screen: explanations moved behind a small **?** next to the setting or section.
  With a mouse it shows while you hover and clicking leaves nothing open; on touch screens a tap
  shows it until the next tap or a scroll. What reports state (why something is locked, who uses
  a role, errors) stays visible.
- The level menus no longer repeat what Hidden, See and Control mean; the Rooms **?** explains them.

## 0.11.6

Released 2026-11-28.

- A room's, device's or floor's button is solid only when everything below it has that level;
  otherwise it's dashed, marked *some*. Entities are always solid.
- **Same as room** and **Same as device** are gone from the menus, along with the *room* and
  *device* tags and the exception counts: picking a level sets everything below it.
- Changing a room, device or floor whose insides differ lists what will change and asks first.
  It no longer changes the room's **New devices** setting.
- New **New devices** button next to **All rooms**, setting it for every room at once.
- The Roles list no longer counts device exceptions.
- Floor headings fit on phones; new Roles and role editor screenshots.

## 0.11.5

Released 2026-11-28.

- Rooms and devices show what's inside them: when their devices or entities differ, the button
  shows the highest level inside, dashed and marked *some* (a hidden room with a usable TV reads
  *Control · some*).
- Changing a room's, device's or floor's level sets everything in it. When that replaces
  exceptions, it lists them and asks first.
- New **New devices** setting in each room: what devices added to the room later get. Changing it
  leaves the devices already there as they are.
- The Rooms tab count and the Roles list include a Hidden room when something in it is visible.
- Room rows fit on phones when a device's button is wide.
- New role editor screenshot.

## 0.11.4

Released 2026-11-28.

- The Users list fits on phones: each person stays on one row, and *Access ending soon* keeps
  +1 day and +1 week beside the name.
- New screenshots of the current panel, including limits, preview, the sign-in QR and History.

## 0.11.3

Released 2026-11-28.

- Restricted users can no longer list Home Assistant's event types through `GET /api/events`.
- First public release: MIT license, security policy, releases built by CI, HACS and hassfest
  validation, tests against Home Assistant 2026.10 and 2026.11.
- `tools/install.sh` keeps its backups in `/config/access_manager_install/backups` (set
  `ACCESS_MANAGER_HOME` to change it).

## 0.11.2

- Restricted users are refused `render_template`, `subscribe_condition`, `extract_from_target` and the
  `get_*_for_target` lookups. Home Assistant lets any user call these, and they read every entity's
  state or list a room's devices, so a guest could read hidden devices and who is home.

## 0.11.1

- Sign-in codes work behind reverse proxies and tunnels (the client id is checked against the
  browser's `Origin`).

## 0.11.0

- **Action limits** per role: a thermostat range, a maximum light brightness and a maximum volume.
- **Preview** tab in the role editor: what members get, worked out by the server as saving would.
- New roles start with nothing selected.
- **Access ending soon** on the Users tab, with +1 day and +1 week.
- **History** tab: who changed which user or role, and what Access did on its own.
- **Sign-in QR**: a one-time, 30-second code that signs a guest's phone browser in.

## 0.10.2

- Roles are changed only in the user editor; the Users list just names them.

## 0.10.1

- First sign-in asks only for the new password, with minimum rules (8+ characters, not only
  spaces, not the username, not the temporary password).

## 0.10.0

- Temporary passwords are shown once and never stored readable; users can be asked to choose their
  own at first sign-in; alerts and a Repairs entry list who still has a temporary password.

## 0.9.x

- 0.9.0: per-device and per-entity Hidden/See/Control inside rooms; roles written to HA as
  explicit entity lists that follow device changes.
- 0.9.1–0.9.4: integration icon, calmer editors in tabs, HA icons for rooms, floors and pages.
- 0.9.5: roles can require *Local network only*.
- 0.9.6: deleting a user can also delete their person.
- 0.9.7: default role for new users.

## 0.8.x

- Themed menus, date picker and dialogs; confirmations for risky changes; user pictures; a role
  editor that scales to many rooms; Duplicate role. HA's own level shown read-only as HA Default.

## 0.7.0

- User management (create, edit, enable, delete), access windows, a default access duration per
  role, and a Home Assistant version check.

## 0.2.0 – 0.6.1

- Hidden rooms, devices and entities; per-role pages, Activity and notifications; device popup
  history and activity; dashboard menu features; the Access panel.
