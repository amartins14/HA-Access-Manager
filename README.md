<p align="center">
  <img src="docs/images/logo.svg" alt="" width="120" height="120">
</p>

<h1 align="center">Access Manager</h1>

<p align="center">
  <b>Per-user rooms, devices and pages for Home Assistant.</b><br>
  Give guests, kids or a cleaner exactly what they need, from an <b>Access</b> panel in the sidebar,<br>
  while everyone keeps using the normal Home Assistant app.
</p>

<p align="center">
  <a href="#install"><img src="https://img.shields.io/badge/Marketplace-Custom%20repository-41BDF5?style=for-the-badge&logo=homeassistant&logoColor=white" alt="Install from the Home Assistant Marketplace as a custom repository"></a>
  <img src="https://img.shields.io/badge/Home%20Assistant-2026.10%2B-41BDF5?style=for-the-badge&logo=homeassistant&logoColor=white" alt="Home Assistant 2026.10 or newer">
  <img src="https://img.shields.io/badge/version-0.21.9-18BCF2?style=for-the-badge" alt="Version 0.21.9">
  <a href="https://github.com/amartins14/HA-Access-Manager/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="CI"></a>
  <a href="https://ko-fi.com/amdeploy"><img src="https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white" alt="Support on Ko-fi"></a>
</p>

<p align="center">
  <a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=amartins14&repository=HA-Access-Manager&category=integration"><img src="https://my.home-assistant.io/badges/hacs_repository.svg" alt="Open this repository in the Home Assistant Marketplace"></a>
  <a href="https://my.home-assistant.io/redirect/config_flow_start/?domain=access_manager"><img src="https://my.home-assistant.io/badges/config_flow_start.svg" alt="Add the Access Manager integration"></a>
</p>

<p align="center">
  <img src="docs/images/users.jpg" alt="Users tab: access ending soon with +1 day and +1 week, then each person with their login, access dates and role" width="49%">
  <img src="docs/images/role-devices.jpg" alt="Role editor: the living room reads Control for some of it, because its door sensor and TV remote are hidden" width="49%">
</p>

<sub>Screenshots use made-up sample data and HA's dark theme; the panel follows whatever theme you use.</sub>

---

## Contents

- [Why](#why) · [Features](#features) · [Install](#install) · [Using it](#using-it)
- [How access is decided](#how-access-is-decided) · [Home Assistant versions](#home-assistant-versions)
- [Limits](#limits) · [Lifecycle](#lifecycle) · [Files and data](#files-and-data) · [Development](#development) · [Support](#support)

## Why

Home Assistant already has a working permission engine: it filters the states sent to each
user and refuses actions on entities they may not control. But it has no UI, and it only ships
three groups: Administrators, Users (every entity) and Read Only. Hiding dashboard views only
hides cards; it isn't access control.

Access Manager is the missing UI. It edits HA's **own** permissions, so restrictions are
enforced by HA itself, on every device and in the official apps, and it adds the filtering HA
lacks (room and device names, pages, Activity, popups, Assist, search, notifications).

## Features

| | |
|---|---|
| 🏠 **Rooms, devices, entities** | Hidden, See or Control per room, with exceptions per device or entity: a door sensor hidden in a room guests control. Rooms grouped by floor. |
| 🧭 **Sidebar pages** | Pick which pages and dashboards a role gets. Others vanish from the sidebar and can't be opened by address. Only pages you turn on are shown, so one an integration adds later starts off. |
| 👤 **Profile page** | Hide the whole profile page and its sidebar button, or parts of it: theme, language, default dashboard, sidebar, sign out, password, tokens and more. |
| 🎛️ **Features** | Device history and activity in popups, Search, Assist, editing tools and notifications, per role. |
| ▶️ **Allowed actions** | Actions that don't act on a device (a notification, a shell command) are off for members; allow them per role, with the ones the role's dashboards use listed for you. |
| 🧩 **Other integrations** | Commands and endpoints of integrations you installed (HACS) are off for members until a role turns them on. |
| 🌡️ **Action limits** | Per role: a thermostat range, a maximum light brightness and a maximum volume. |
| 👁️ **Role preview** | See exactly which devices a role gives, with See or Control, before saving. |
| 📱 **Sign-in QR** | A one-time, 30-second QR code that signs a guest's phone browser in, no password typing. |
| 📜 **History** | Who changed which user or role, and when; also what Access did on its own. |
| 👤 **Users** | Create, edit and delete HA users: login, password, picture, administrator, local network only. |
| ⏱️ **Access windows** | *From* and *Until* dates per user; outside them the user is turned off and signed out everywhere. Roles can set a default length. |
| 🛡️ **Fails closed** | Turning Access off never unlocks anyone, and new devices stay hidden until a role covers them. |
| 🎨 **Native feel** | Built from Home Assistant's own buttons, switches, fields, date picker and dialogs, so your theme applies exactly; works on phones and in the HA apps. |
| 🔎 **Version aware** | Warns in the panel and in Repairs when HA is newer than tested or something it filters has moved. |

<p align="center">
  <img src="docs/images/roles.jpg" alt="Roles tab: the role new users get, then HA Default, Cleaner, Guest and Kids with what each allows" width="49%">
  <img src="docs/images/user-editor.jpg" alt="User editor, Access tab: role, administrator, local network only and the dates the user can sign in" width="49%">
</p>

<p align="center">
  <img src="docs/images/role-limits.jpg" alt="Role limits: thermostats between 19 and 23 degrees, lights up to 80%, volume up to 40%" width="49%">
  <img src="docs/images/role-preview.jpg" alt="Role preview: the pages, profile page, features, other integrations, allowed actions, limits and devices members get" width="49%">
</p>

<p align="center">
  <img src="docs/images/sign-in-qr.jpg" alt="Sign-in QR: a one-time code that expires in 30 seconds" width="49%">
  <img src="docs/images/history.jpg" alt="History tab: who changed which user or role, and users choosing their own password" width="49%">
</p>

## Install

**Marketplace** (recommended)

Home Assistant 2026.11 and newer have a built-in **Marketplace** for community integrations.

1. Use the **Open this repository** button above, or in the Marketplace open ⋮ →
   **Custom repositories** and add `https://github.com/amartins14/HA-Access-Manager` as type
   *Integration*.
2. Open **Access Manager**, select **Download**, and restart Home Assistant.
3. Use the **Add integration** button above, or go to Settings → Devices & services →
   Add integration → **Access Manager**.

New releases then appear under Settings → Updates. On Home Assistant 2026.10, which has no
Marketplace, the same steps work in [HACS](https://hacs.xyz); the button above opens HACS there.

**Manual**

Extract `access-manager.zip` from a
[release](https://github.com/amartins14/HA-Access-Manager/releases) into
`/config/custom_components/access_manager/` (the zip holds that folder's contents, so create the
folder first), restart, then add the integration as in step 3. `sha256sum -c SHA256SUMS`, run in
that folder, checks the extracted files; the Marketplace and HACS install the same zip but don't
run this check. Over SSH, `tools/install.sh <zip> <sha256>` installs the zip with a checksum
check, a version gate (only the Home Assistant release lines the package was tested on) and
automatic rollback (backups in `/config/access_manager_install`, or `ACCESS_MANAGER_HOME`), where
`<sha256>` is the zip's own hash, which GitHub shows beside the release asset.
`python tools/package.py` builds the zip from source.

Installing changes no user, and HA's own groups keep working as before. Existing custom groups,
such as a hand-made `guest-access`, show up as roles; until you open and save one, its members
get what a new role starts with (no pages, only view-only features, no other integrations). **Access** then appears in the sidebar for administrators.

## Using it

<img src="docs/images/phone.jpg" alt="The Users tab on a phone" width="240" align="right">

### Users

Each person shows their login, access dates and role. Open a person to edit them, including
their role. **New user** creates one, with a generated password. **Access ending soon** at the
top lists anyone whose access ends within a day, with **+1 day** and **+1 week** buttons.

The editor has two tabs, **Account** and **Access**.

- **Login** (Account): display name, username, password and picture.
- **Passwords:** **New user** and **Reset password** generate a temporary password, shown **once**
  after saving with a **Copy** button so you can send it. Access never stores it readable; it
  only remembers the hash HA stores, to tell when the user has chosen their own. With **Ask for
  a new password at first sign-in** (on by default), the user's HA app shows a *Choose your own
  password* screen with no way around it. They just signed in with the temporary password, so it
  asks only for the new one, twice; Access checks on the server that they still have the
  temporary one before setting it. Rules, in the screen and on the server: at least 8 characters,
  not only spaces, not the username, not the temporary password.
- **Sign-in QR:** after saving a new password for a non-admin, Access shows a QR code first (the
  password is one tap away), and **Sign-in QR** on the user's Account tab makes a new one any
  time. Scanning it opens a page on your HA with a **Sign in** button that signs that phone's
  browser in as them. A code must be scanned within **30 seconds** and confirmed within 2
  minutes, works **once**, is replaced by **New code**, and lives only in memory. Opening the
  page doesn't use it, so chat apps that preview links can't. Not for administrators; users on
  *Local network only* only from home. It signs in the browser, not the HA app, which has its own
  login. With *Ask for a new password at first sign-in*, they then choose their own password.
- **Alerts:** anyone still signing in with a temporary password gets a *Temporary password* chip,
  a notice at the top of the Users tab, and a repair under Settings → System → Repairs, until
  they change it. The screen is in the HA app, so someone calling HA's API directly with a
  token could skip it; the alert stays until the password really changes.
- **Role and permissions** (Access): role, administrator, local network only. The Users list only
  shows each role; change it here, where saving asks first.
- **When they can sign in** (Access): *Can sign in*, and optional *From* and *Until* with quick picks
  (role default, 1 day, 1 week, 30 days). Outside the dates the user is turned off in HA and
  signed out everywhere, at the exact time, also after a restart.
- **Safety:** you can't disable, time-limit, demote or delete the owner or yourself. Risky
  changes (role, administrator, sign-in off, new password or username, local only) ask first.
- **Person** (Account): Home Assistant links a person to only one user, so a second login of
  someone (a wall tablet signed in as its own user, say) shows up as another person in presence
  cards. Under **Belongs to**, pick:
  - **Their own person** (the default): listed on its own, as before.
  - **Another person**: the login is one more account of theirs. It shows their picture and
    *Another login of …* in the Users list.
  - **A shared person**, or **New shared person…**: for logins the whole household shares, such
    as kiosks. Name it what you like (*Home*, say); the Users list shows its logins in a section
    of their own, and changing the name there renames it for all of them. A shared person exists
    only in Access, never in Settings → People, so presence cards don't list it.

  Either way the login's own person is removed from Settings → People when you save (the save
  asks first, and says if it had phones or trackers), so presence cards list everyone once.
  Moving it back to *Their own person* creates one again. Only how they're listed changes: what
  they can see and do still comes from their role.
- **Delete** (Account) removes the user and their login. The dialog also offers to delete their
  *person* (Settings → People): ticked when it has no phones or trackers, unticked when it has,
  since deleting it also removes their presence history.
- The eye button moves accounts you don't manage, such as add-on users, to a collapsed
  **Hidden users** list. Only the list changes, never their access.

### Roles

<br clear="right">

**New users get** at the top of the Roles tab picks the default role. Users you add with **New user**
start with it, and so do non-admin users added in HA's own Settings → People (HA would otherwise
give them HA Default); the role is marked **Default**. Administrators are never changed.

**HA Default** is Home Assistant's built-in level (everything except settings); it's listed
read-only. A user in no Home Assistant group shows as **No group – no access**: they see nothing
and are limited like a brand-new role until you assign them one from the notice in the Users tab.
Open any other role, or **New role**, which starts with no rooms, devices or pages,
and only the features that can't change Home Assistant: history and activity of their devices,
Search, and the profile page with Sign out and their own language and browser settings. The editor has five tabs, **Rooms**, **Pages**, **Features**, **Preview**
and **Settings**, each showing a short count (such as *Pages 3/12*) and a dot when it has unsaved
changes. **Save** in the top bar saves all of them.

- **Rooms and devices** (Rooms): each room is a card with its HA icon and one level button: grey **Hidden**, blue **See**
  or green **Control**. Tap a room to open its devices, and a device to open its entities, each
  with its own button. A button sums up everything below it: it's solid only when all of it has
  that level; otherwise it shows the highest level below, dashed and marked *some* (a hidden room
  with a usable TV reads *Control · some*). Entities are the bottom, so theirs are always solid.
  Picking a level for a room, device or floor sets everything below it; when what's below
  differs, it lists what will change and asks first. **New devices**, inside each room, is what
  devices added to that room later get, and **New devices** next to **All rooms** sets it for
  every room; changing it leaves the devices already there as they are. When a device joins a
  room (added to Home Assistant or moved there) and gets See or Control from its **New devices**
  level, Access tells you in **Settings → System → Repairs**: the device, the room and which roles
  can now see or control it. Only administrators see Repairs. Floors are headings
  with an **All** button, and **All rooms** sits next to one search box for rooms, devices and
  entities. Things in no room are listed under *Elsewhere* and are hidden until given a level.
- **Default access duration** (Settings): how long new members may sign in; picking the role for a user
  fills in their *Until*.
- **Local network only** (Settings): every member can only sign in from home. HA keeps this per
  user, so Access sets it for each member, keeps it on (also if it's turned off in HA's own user
  settings), shows it as set by the role in the user editor, and gives each person their own
  value back when they leave the role or the setting is turned off.
- **Sidebar pages** (Pages): which pages and dashboards the role gets, each with its sidebar icon.
  It is an allow list: a page an integration adds later starts off until you turn it on.
- **Profile page**: the page itself (opened from their name at the bottom of the sidebar) is on
  the Pages tab with the other pages; each part of it is on the Features tab: Edit name and picture, Sign out, Theme, Default dashboard,
  Customize sidebar, Language, Time zone and formats, Browser and app settings, Change password,
  Two-step verification, Signed-in devices and Long-lived access tokens. New roles keep the page,
  Sign out, Language, Time zone and formats, and Browser and app settings. Without the page they can't sign themselves out.
- **Features**: device popup history and activity, the dashboard header's Search, Assist and
  editing tools, notifications, other integrations, and the parts of the profile page. A section's **All** box is a square checkbox (checked,
  empty or mixed), so it can't be confused with a single option's switch.
- **Other integrations** (Features): integrations you installed yourself, for example from
  HACS, that add their own commands or endpoints, such as Easy Sidebar Pro, browser_mod or
  Alarmo. Each is **Off**, **Show only** (members see what it shows, such as an Easy Sidebar Pro
  layout you set for everyone, but can't save or change anything) or **On**; one installed later
  starts off. See
  [Other integrations](#other-integrations) below for what that does and doesn't hide.
- **Limits** (Features): for devices the role can control, keep thermostats in a range, lights up
  to a brightness, and speakers and TVs up to a volume. A member's request past a limit is
  brought inside it before HA runs it (a REST API call past a limit is refused instead), and
  anything that still ends past a limit after their action (a brightness step, a script they
  run, Assist) is set back right after. Administrators and automations are never limited.
- **Preview**: what members get with the role as it is in the editor, unsaved changes included:
  pages, profile page, features, other integrations, allowed actions, limits, and every device by
  room with *See* or *Control*. The server works it
  out exactly as saving would.
- **Duplicate** and **Delete** (Settings): Duplicate starts a new role from the open one, including unsaved changes. Delete works
  once no one has the role.

### History

The **History** tab lists changes made in Access, newest first: who made each one and when, and
what changed (role, dates, password reset, a role's rooms, pages, features or limits). It also
lists what Access did on its own, such as an access window ending, and users choosing their own
password. Only administrators can open it; the latest 300 entries are kept.

## How access is decided

- HA allows only what a role grants; anything not granted doesn't exist for that user.
- A room's level applies to everything in it; a device's own level beats its room, and an
  entity's own level beats its device. An entity's room is the one HA shows it in (its own
  area, else its device's).
- Each user has exactly one role. HA merges a user's groups, so keeping the built-in Users group
  next to a role would grant everything. Administrators always have full access.
- Changes apply live; HA re-checks permissions on every state update and action. Devices that
  were just granted appear after the user's app reloads.

<details>
<summary><b>Explicit entity lists</b>: why rooms aren't granted as rooms</summary>

HA's permission rules can only *allow*, so they can't say "this room except that sensor".
Access therefore writes each role to HA as an explicit list of entities, never as whole rooms.
It rebuilds the lists at start-up and about two seconds after a device, entity or room changes,
so a new device in a room gets that room's level. While Access is off, devices added meanwhile
stay hidden until it's back, which is the safe direction for guests.

Roles made before 0.9 granted whole rooms. They're converted once at start-up to the same
access and kept as settings Access can edit; the runtime check compares every entity before and
after. Only an entity placed in a different room than its device can change: it now follows
the room HA shows it in.
</details>

<details>
<summary><b>Names, pages, popups and Activity</b>: what else is filtered</summary>

- **Names:** HA normally sends every user the full room, device and entity lists. For users with
  a role, Access filters them, so a hidden room doesn't appear on their Overview, and neither does
  a room with nothing they can see. Admins and *HA Default* users get HA's unfiltered lists.
- **Sidebar pages:** a page a role doesn't get is removed from the list HA sends that user, so the
  app has no route to it, even by address. Media (`media_source/*`) and Energy (`energy/*`) data
  is refused with the page. Pages like Map or dashboards only read states, so the room rules
  already limit them. Once a role has a page list, a page with no sidebar entry that an
  integration adds is removed too; only HA's own routes (an unknown address, my.home-assistant.io
  links) stay. Roles saved before 0.14.0 with every page on get the pages there were when
  0.14.0 first started.
- **Profile page:** the page itself is removed like any other page, and its sidebar button is
  hidden. Its parts are shown only when Access knows them and the role keeps them, so whatever a
  later Home Assistant adds to the page stays hidden until Access is updated. The parts that change
  something are also refused by HA: name and picture (`person/update_own_profile`), password,
  two-step verification (`auth/setup_mfa`, `auth/depose_mfa`), signed-in devices
  (`auth/delete_refresh_token` and friends), long-lived tokens (`auth/long_lived_access_token`),
  and the saved sidebar layout and language (`frontend/set_user_data`). Theme, default dashboard
  and browser settings are only hidden; they affect nobody else.
- **Device popups:** *History of their devices* and *Activity of their devices* control the data
  itself. Data on, page off: the popup keeps its graph and list without the **Show more** link.
  Data off: `history/*` and `/api/history`, or `logbook/*`, are refused, and the popup's
  section and header History button are removed, along with the sidebar page. The popup header
  is an allow list: members keep History (with the data), the phone app's **Add to** and a
  camera's snapshot download; any other button or ⋮ item, including ones a later HA adds, stays
  hidden. The popup changes come from a small script (`popup.js`) that does nothing for admins
  and users without a role.
- **Activity:** HA's logbook doesn't check permissions. For users with a role, Access limits every
  Activity request to entities they can read; the REST logbook is refused for them.
- **Everything else that names an entity:** Home Assistant doesn't check permissions in some of
  its own commands. For members, any command that names an entity they can't read (a camera
  stream, a to-do list, a weather forecast, a registry lookup), or a device they can't see, is
  refused, including commands a later HA adds; reordering a to-do list needs Control. A
  sensor's statistics need read, and statistics that belong to no entity need the Energy page.
  Repairs items (which name devices, rooms and users) are refused, a dashboard's configuration
  is only sent for the role's pages, and floor and label lists only hold what members can see.
- **Admin-only pages** (add-ons like File editor or Terminal, admin-only dashboards, Access itself)
  aren't listed: HA never shows them to non-admins, and add-ons refuse non-admins themselves.
</details>

<details>
<summary><b>Dashboard menu, Assist, Search and notifications</b></summary>

The header of every dashboard and area page has Search, Assist and editing tools (Edit, Refresh,
Unused entities), in the ⋮ menu on phones. Each can be switched off per role; the ⋮ button
disappears when nothing is left in it. For members the header is an allow list: a button or menu
item Access doesn't know (one a later HA or another panel adds) stays hidden.

- **Assist** off refuses `conversation/process`, `conversation/prepare`, `assist_pipeline/run`
  and `/api/conversation/process`. With Assist on, it only knows the member's own devices:
  HA exposes entities to Assist for everyone (Settings → Voice assistants → Expose), and while
  Assist handles a member's request Access narrows that list to the entities they can read. This
  covers HA's built-in agent and AI agents (their prompt and their Assist tools), typed and by
  voice from the app. Voice satellites that aren't signed in as a member, and automations, still
  use the full list.
- **Search** off refuses `search/related`. With Search on, users with a role only get related
  items they can see; HA's own `search/related` has no permission check.
- **Editing tools** off only hides them: saving shared dashboards is already admin-only.
- **Notifications** are shared by all users in HA and not addressed to anyone, so a role shows
  all of them or none. Companion app push notifications are separate and go only to the phones
  an automation targets.
</details>

### Other integrations

A custom integration can register websocket commands and REST endpoints that any signed-in
user may call, and a frontend script that every user's browser loads. For members, Access
refuses every command and signed-in endpoint that belongs to a custom integration their role
doesn't turn on. Home Assistant's own commands, Access's own, admins and users without a role
are never refused here.

- **On** also lets members run the integration's own actions that target no entity.
- **Show only** allows the integration's commands whose action (the part after
  `<integration>/`) is exactly `subscribe`, `get`, `list`, `info`, `status`, `fetch`, `read`,
  `view`, `search`, `get_config`, `get_info`, `get_layout`, `get_settings` or `get_status`
  (in any letter case), and GET requests to its endpoints; any other command is refused, including
  other names that start with one of these. If members need a read with another name, the
  integration has to be **On**, which also lets them change things. Native buttons that a
  script adds to the sidebar's header are hidden unless an integration is fully **On**.
- **What it hides:** a plugin that draws its buttons from its own server data shows nothing
  without it. Easy Sidebar Pro draws its edit pencil only once its `subscribe` command answers,
  so members don't get the pencil, and they can't save layouts either.
- **What it can't hide:** the browser still loads every frontend script, so a script that draws
  a button without asking its server can show it. Whatever that button then does through Home
  Assistant's own commands is checked like anything else the member does (entities, pages,
  profile parts such as the saved sidebar layout).
- **Upgrading from 0.16 or earlier:** members lose these commands until their role turns the
  integration on.

## Home Assistant versions

Access Manager uses parts of Home Assistant that can change between releases. It's tested on the
release lines listed in `compat.py` (now **2026.10**, **2026.11** and **2026.12**) and needs at least
2026.10.0. On any other version it still runs, but warns in three places: the log, a repair
under Settings → System → Repairs, and a banner at the top of the Access panel. The warning also
lists any HA command or route it expected to filter but didn't find, since that filtering is then
off. If HA's auth storage itself changed, setup stops instead, and existing roles stay in force.

## Limits

- Settings stay all or nothing: non-admins have no settings access, admins have all of it.
- HA's own Settings → People → Users page shows a role's group column blank. Toggling
  *Administrator* off there moves the user to HA's Users group; Access notices and puts their
  role back (also at start-up, if it happened while Access was off), and History says so.
  Change roles in Access.
- Actions are an allow list for members. Home Assistant checks permissions in entity actions
  (`light.turn_on` refuses lights they can't control) and refuses admin-only actions itself.
  Any other action is refused for members: `shell_command`, `rest_command`, `notify`, and any
  such action an integration adds later. The exceptions are a script's own action and
  `scene.apply` or `scene.create`, which need Control of the script or of every entity they
  set; `homeassistant.turn_on`, `turn_off`, `toggle` and `update_entity`, which check
  permissions themselves; dismissing notifications, when the role shows them; and actions of
  another integration the role turns fully **On**. To let members run something else, allow it
  under **Features → Allowed actions**: actions the role's dashboards run are listed there for
  you to turn on, and you can find any other by name. Allowing one lets members run it from
  anywhere, not only from that button, since HA can't tell the two apart. Or put it in a script
  and give the role Control of that script.
- HA lets any user render templates and test conditions, which read every entity's state. Access
  refuses these for users with a role, so a dashboard card that uses a template (such as a
  markdown card with `{{ }}`) shows an error for them instead of revealing hidden devices.
  A template that only uses what the card itself sends (their name as `user`, the card's
  `config`), with plain text filters and no function calls, still renders: "Welcome {{ user }}"
  works.
- HA has no public API for custom groups, so `auth_bridge.py` uses HA's private auth store. Setup
  refuses to run if that layout changes, and existing roles keep working.
- The extra filtering replaces some of HA's websocket commands and HTTP routes, which aren't a
  public API either. Anything Access can't find is reported in Settings → System → Repairs and left
  unfiltered, and HA releases newer than the tested ones get a warning: a new HA release can change
  behaviour before Access is updated.
- *Local network only* (HA's own setting, and Access's role setting) depends on HA seeing each
  visitor's real address. Behind a reverse proxy or tunnel, make the proxy send `X-Forwarded-For`
  and tell HA to trust only that proxy; otherwise every remote visitor looks local and can sign in:

  ```yaml
  http:
    use_x_forwarded_for: true
    trusted_proxies:
      - 172.30.33.2   # your proxy's address: trust only the proxy, not a whole network
  ```
- HA doesn't record refused attempts, so there's no log of what a guest *tried* to do; Activity
  and History show what users actually did.

## Lifecycle

- **Status:** a failed setup shows under Settings → Devices & services → Access Manager. Each
  change is logged as `Access Manager …`.
- **Disable:** disable the integration entry. The panel disappears and existing roles **stay
  enforced**, so disabling never unlocks a guest. The extra filtering (names, pages, Activity,
  popups, notifications) goes back to HA's defaults until it's enabled again.
- **Upgrade or roll back:** update from Settings → Updates (Marketplace, or HACS on 2026.10), pick
  another version in the Marketplace, or rerun `install.sh` with the new or previous package
  (`access-manager.zip`, or `access-manager-<version>.zip` up to 0.21.6); it keeps the replaced
  files. In HACS, a first download of 0.21.6 or older may fail: download the latest release
  first, then pick the older version.
- **Uninstall:** use **Roles → Remove Access Manager**. Pick what people with a role get
  (their login turned off, *Read only*, or *HA Default*); Access moves them out of their roles,
  gives them their own *Local network only* back, deletes the roles and its own files, and removes
  the integration. Then remove it in the Marketplace (or delete `custom_components/access_manager`).
  Removing it from Settings → Devices & services instead leaves every role in force, since HA has
  no screen to change them, and Settings → System → Repairs names who is still limited; add
  Access Manager again to fix that.
- **Diagnostics:** Settings → Devices & services → Access Manager → ⋮ → **Download diagnostics**
  gives versions, any part of HA that wasn't found, and counts per role (rooms, devices and
  entities per level, features, members). It names no person, role, room, device or entity, so
  it's safe to attach to an issue.

## Files and data

| What | Where |
|---|---|
| Role permissions (the explicit entity lists) | HA's own `/config/.storage/auth` |
| Room/device/entity levels, pages, features, limits, default duration | `/config/.storage/access_manager.roles` |
| Access windows; members' own *Local network only* while a role sets it; temporary-password hashes (never the password); who each login belongs to and the shared people | `/config/.storage/access_manager.users` |
| Change history (latest 300) | `/config/.storage/access_manager.history` |
| User pictures | On the user's *person*, in HA's image store |

Access's own files carry a version. A release that changes what one holds upgrades it on first
start (`migrations.py`). A file saved by a newer Access Manager with an incompatible layout stops
setup with a message rather than being overwritten; roles stay in force meanwhile.

Source, in `custom_components/access_manager/`:

| File | Role |
|---|---|
| `roles.py` | Policy rules and the room/device/entity resolver (pure Python) |
| `grants.py` | Rebuilds each role's explicit list when devices change |
| `settings.py` | What HA's policy can't hold: each role's levels, pages, features and limits, and new-role defaults |
| `notices.py` | Repairs notices when a new device gets access from its room |
| `auth_bridge.py` | The only module touching HA's auth internals |
| `users.py`, `access_window.py` | Users through HA's public auth API; access-window rules |
| `people.py` | Who a login belongs to: HA persons and shared people |
| `registry_filter.py`, `guards.py`, `ws_patch.py` | Name filtering; pages, Activity, features; command wrapping |
| `integration_gate.py` | Other (custom) integrations: their commands and REST endpoints per role |
| `core_gate.py` | HA's own commands that name an entity, device or statistic without checking permissions; actions as an allow list |
| `actions.py` | Allowed actions per role, and the actions each dashboard's buttons run |
| `assist_filter.py` | Assist sees only the member's own devices |
| `safe_template.py` | Templates a member may still render (only the card's own variables) |
| `compat.py` | Home Assistant version check |
| `limits.py`, `limit_guard.py` | Action limits (pure rules) and where they're applied |
| `history.py` | Change history |
| `storage.py`, `migrations.py` | Versions of Access's own files and their upgrade steps |
| `uninstall.py` | Removing Access cleanly, and naming who a removal left limited |
| `diagnostics.py` | Download diagnostics, without names |
| `sign_in.py` | One-time sign-in codes and their page |
| `frontend/panel.js`, `frontend/popup.js` | The Access panel; popup and menu adjustments |
| `frontend/ha-panel-kit-*/` | The shared kit that gives the panel Home Assistant's own elements (vendored, MIT) |
| `brand/` | The integration icon shown in Home Assistant |

## Development

```sh
python -m unittest discover -s tests -p 'test_*.py'   # policy, resolver, windows, versions
python -m compileall -q custom_components             # Python syntax
find custom_components/access_manager/frontend -name '*.js' -print0 |
  while IFS= read -r -d '' file; do node --input-type=module --check < "$file" || exit 1; done
node tests/test_panel.mjs                             # renders the panel without a browser
node tests/test_popup.mjs                             # members only see what their role keeps
python tools/package.py                               # build/access-manager.zip, with SHA256SUMS inside
```

`tests/ha_runtime_check.py` runs inside the official Home Assistant image with no network (see
CI). It checks Access against HA's real auth store, registries and permission engine: hidden
rooms are unreadable, a hidden device inside a controlled room stays hidden, new and moved
devices follow their room after a rebuild, old roles convert with identical access, users and
access windows work, data survives save and reload, the Administrator switch in HA's own user
settings doesn't drop a role, diagnostics name nobody, and removing Access leaves nobody stuck.
`tests/ha_assist_check.py` runs the same way and checks a member's Assist and templates. CI runs
both on each tested Home Assistant release.

Changes in each release are listed in [CHANGELOG.md](CHANGELOG.md).

## Support

Access Manager is free and open source. If it's useful to you, you can buy me a coffee on
[Ko-fi](https://ko-fi.com/amdeploy). Bugs and ideas go in
[issues](https://github.com/amartins14/HA-Access-Manager/issues); security problems through
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Security issues: see [SECURITY.md](SECURITY.md).
