// Renders the admin panel's role editor with a tiny DOM stand-in (no browser needed).
// Guards against the 0.5.x crash where the device-search text and the Search switch shared
// one draft field, so opening any role threw before drawing and its controls did nothing.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const source = readFileSync(fileURLToPath(new URL('../custom_components/access_manager/frontend/panel.js', import.meta.url)), 'utf8');

class FakeNode {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(type, fn) { (this.on ||= {})[type] = fn; }
  append(...children) {
    // The real DOM turns an array into "[object HTMLDivElement],…" text: never pass one.
    assert.ok(children.every(child => !Array.isArray(child)), 'append got a nested list');
    this.children.push(...children);
  }
  replaceChildren(...children) { this.children = children; }
  querySelector() { return {disabled: false, focus() {}, setSelectionRange() {}, value: ''}; }
}
globalThis.document = {createElement: tag => new FakeNode(tag)};
globalThis.HTMLElement = class { addEventListener() {} attachShadow() { this.shadowRoot = new FakeNode('shadow'); return this.shadowRoot; } };
let Panel;
globalThis.customElements = {get: () => undefined, define: (_name, cls) => { Panel = cls; }};
new Function(source)();

const panel = new Panel();
panel._hass = {callWS: async () => ({})};
panel.data = {
  full_access: 'system-users',
  areas: [{id: 'living_room', name: 'Living room', count: 2}],
  entities: [{entity_id: 'sun.sun', name: 'Sun', area_id: null}],
  pages: [{url_path: 'home', title: 'Overview'}, {url_path: 'history', title: 'History'}],
  roles: [{id: 'guest-access', name: 'Guest access', areas: {living_room: 'control'}, entities: {}, editable: true,
           pages: ['home', 'notfound'], history_data: false, activity_data: true, notifications: false,
           assist: false, search: false, edit_dashboard: false}],
  users: [{id: 'u1', name: 'Guest', role: 'guest-access', admin: false, active: true},
          {id: 'u2', name: 'Owner', role: 'system-admin', admin: true, owner: true, active: true}],
};
panel.narrow = true;
assert.equal(panel.menuButton?.tagName, 'HA-MENU-BUTTON', 'phones get the sidebar button');
panel.tab = 'roles';
panel.render();
panel.edit(panel.data.roles[0]);
panel.editing.deviceQuery = 'sun';
panel.render();
assert.equal(panel.editing.search, false, 'Search switch keeps its own value');
panel.edit(null);
assert.equal(panel.editing.search, false, 'new roles start with every feature off');
assert.equal(panel.editing.pages.size, 0, 'and no pages');
assert.deepEqual(Object.keys(panel.editing.areas), [], 'and no rooms');
assert.equal(panel.editing.deviceQuery, '');
assert.equal(panel.dirty(), false, 'a fresh draft has no changes');
panel.editing.name = 'Kids';
assert.equal(panel.canSave(), true);

// History page needs device history: turning the page on turns the data on too.
panel.edit(panel.data.roles[0]);
const draft = panel.editing;
assert.equal(panel.canSave(), false, 'nothing to save until something changes');
assert.equal(panel.pageOn(draft, 'history'), false);
panel.setPage(draft, 'history', true);
assert.equal(draft.history_data, true);
assert.equal(panel.pageOn(draft, 'history'), true);
assert.equal(panel.dirty(), true);
draft.history_data = false;
assert.equal(panel.pageOn(draft, 'history'), false, 'data off shows its page as off');
panel.render();

// Section/group "All" checkboxes: checked, empty, or mixed when only some are on; never a switch.
assert.equal(panel.master('x', [true, true], () => {}).attrs['aria-checked'], 'true');
assert.equal(panel.master('x', [true, true], () => {}).attrs.class, 'tri');
assert.equal(panel.master('x', [true, false], () => {}).attrs['aria-checked'], 'mixed');
assert.equal(panel.master('x', [false, false], () => {}).attrs['aria-checked'], 'false');

panel.editing = null;
panel.tab = 'users';
panel.render();
panel.data.hidden_users = ['u1'];
panel.hiddenOpen = true;
panel.render();

// Role default duration: 72 h shows as 3 days and saves back as hours.
panel.data.roles[0].default_duration = 72;
panel.edit(panel.data.roles[0]);
assert.deepEqual([panel.editing.durationUnit, panel.editing.durationCount], ['days', '3']);
assert.equal(panel.durationHours(panel.editing), 72);
assert.equal(panel.dirty(), false);
panel.render();
panel.editing.durationUnit = 'none';
assert.equal(panel.durationHours(panel.editing), null);
assert.equal(panel.dirty(), true, 'duration changes count as changes');
panel.editing.durationUnit = 'hours'; panel.editing.durationCount = '0';
assert.equal(panel.canSave(), false, 'zero hours is refused');
panel.editing = null;

// Users: new user, existing guest (password fetched and shown), admin (never fetched).
const calls = [];
panel._hass = {callWS: async msg => { calls.push(msg.type); return {password: 'guest-pass-1'}; }};
panel.data.hidden_users = [];
panel.data.users = [
  {id: 'o', name: 'Owner', username: 'owner', admin: true, owner: true, self: true, role: 'system-admin',
   enabled: true, active: true, status: 'active', local_only: false, temporary_password: false},
  {id: 'g', name: 'Guest', username: 'guest', admin: false, owner: false, self: false, role: 'guest-access',
   enabled: true, active: false, status: 'scheduled', starts_at: '2026-12-01T10:00:00Z', ends_at: '2026-12-04T10:00:00Z',
   local_only: true, temporary_password: true, must_change_password: true},
];
panel.render();
panel.editUser(null);
assert.equal(panel.editingUser.password.length, 12, 'new users get a generated password');
assert.equal(panel.canSaveUser(), false, 'needs a name and username first');
panel.editingUser.name = 'Ana'; panel.editingUser.username = 'ana';
assert.equal(panel.canSaveUser(), true);
panel.editingUser.role = 'guest-access';
panel.applyDuration(panel.editingUser, 72);
assert.ok(panel.editingUser.ends, 'role default fills the end date');
panel.render();
panel.editUser(panel.data.users[1]);
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(calls, [], 'passwords are never fetched: Access does not keep them');
assert.equal(panel.canSaveUser(), false, 'nothing to save until something changes');
panel.editingUser.enabled = false;
assert.equal(panel.canSaveUser(), true);
panel.editUser(panel.data.users[0]);
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(calls.length, 0);
panel.render();
// Version warning: shown when HA isn't a tested version, absent when it is.
const texts = node => typeof node === 'string' ? [node] : (node?.children || []).flatMap(texts);
panel.editingUser = null;
panel.data.compat = {ok: false, ha_version: '2026.12.0', tested: ['2026.10', '2026.11'], message: 'Newer than tested.'};
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Newer than tested.'), 'version warning shown');
panel.data.compat = {ok: true, ha_version: '2026.11.3', tested: ['2026.10', '2026.11'], message: ''};
panel.render();
assert.ok(!texts(panel.shadowRoot).some(t => t.includes('may not work')), 'no warning on a tested version');

// Nothing uses the browser's own popups: no <select>, date inputs or confirm().
const tags = node => typeof node === 'string' ? [] : [node, ...(node?.children || []).flatMap(tags)];
const nativeControls = () => tags(panel.shadowRoot).filter(n => n.tagName === 'SELECT' ||
  (n.tagName === 'INPUT' && ['date', 'datetime-local', 'time'].includes(n.attrs.type)));
globalThis.confirm = () => { throw new Error('native confirm() used'); };

// Themed dialog: resolves with the button pressed.
let answer = panel.ask({title: 'Sure?', confirm: 'Yes'});
assert.equal(panel.overlay.kind, 'dialog');
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Sure?'), 'dialog drawn');
panel.dismiss(true);
assert.equal(await answer, true);
answer = panel.ask({title: 'Sure?'});
panel.dismiss(false);
assert.equal(await answer, false);

// Themed dropdown: opens the panel's menu and reports the pick.
let picked;
const button = panel.dropdown('a', [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}], value => { picked = value; }, {label: 'Pick'});
assert.equal(button.tagName, 'BUTTON');
panel.overlay = {kind: 'menu', options: [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}], value: 'a', onPick: v => { picked = v; }, label: 'Pick'};
const menu = panel.renderOverlay();
assert.equal(menu[1].attrs.role, 'listbox');
assert.equal(menu[1].children.length, 2);

// Date picker: picking a day and time gives a local value; Clear empties it.
let date;
panel.overlay = {kind: 'date', label: 'Until', onPick: v => { date = v; }, picked: new Date(2026, 11, 4), view: new Date(2026, 11, 1), hour: 10, minute: 30};
panel.render();
const done = tags(panel.shadowRoot).find(n => n.tagName === 'BUTTON' && n.children.includes('Done'));
assert.ok(done, 'date picker has Done');
panel.overlay.onPick(toLocal(new Date(2026, 11, 4, 10, 30)));
assert.equal(date, '2026-12-04T10:30');
panel.overlay = null;
function toLocal(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }

// Role editor at scale: floors group rooms, sections fold to summaries, filter narrows rooms.
panel.data.floors = [{id: 'f0', name: 'Ground floor'}, {id: 'f1', name: 'First floor'}];
panel.data.areas = [{id: 'living_room', name: 'Living room', count: 2, floor_id: 'f0'}, {id: 'bedroom', name: 'Bedroom', count: 3, floor_id: 'f1'},
  ...Array.from({length: 6}, (_, i) => ({id: `r${i}`, name: `Room ${i}`, count: 1, floor_id: null}))];
panel.edit(panel.data.roles[0]);
assert.equal(panel.editing.tab, 'rooms', 'an existing role opens on Rooms');
panel.render();
// Editor tabs: counts per tab, and a dot only on tabs with unsaved changes.
const tabTexts = () => tags(panel.shadowRoot).filter(n => n.attrs?.role === 'tab').map(n => n.attrs['aria-label']);
assert.deepEqual(tabTexts(), ['Rooms, 1/8', 'Pages, 1/2', 'Features, 1/6', 'Preview', 'Settings']);
panel.editing.areas.bedroom = 'read';
panel.render();
assert.equal(tabTexts()[0], 'Rooms, 2/8, changed', 'changed tab gets a dot');
assert.equal(tabTexts()[2], 'Features, 1/6', 'untouched tabs stay clean');
delete panel.editing.areas.bedroom;
panel.render();
const shown = texts(panel.shadowRoot);
assert.ok(shown.includes('Ground floor') && shown.includes('First floor') && shown.includes('No floor'), 'floors head their rooms');
assert.ok(tags(panel.shadowRoot).some(n => n.attrs?.['aria-label']?.startsWith('Access to all rooms on No floor')), 'a floor with several rooms has its own level');
assert.equal(tags(panel.shadowRoot).filter(n => n.attrs?.class?.startsWith('seg')).length, 0, 'no rows of three buttons any more');
panel.editing.deviceQuery = 'bedroom';  // One search for rooms, devices and entities.
panel.render();
assert.ok(!texts(panel.shadowRoot).includes('Living room') && texts(panel.shadowRoot).includes('Bedroom'), 'filter narrows rooms');
for (const tab of ['pages', 'features', 'settings']) { panel.editing.tab = tab; panel.render(); assert.equal(nativeControls().length, 0, tab); }
panel.edit(null);
assert.equal(panel.editing.tab, 'settings', 'a new role starts with its name');
panel.render();
assert.ok(tabTexts().includes('Settings, name needed'), 'the Settings tab flags a missing name');
assert.equal(nativeControls().length, 0, 'role editor uses no native pickers');

// Duplicate: a new unsaved copy with a free "(n)" name.
panel.edit(panel.data.roles[0]);
panel.editing.areas.bedroom = 'read';
panel.duplicate(panel.editing);
assert.equal(panel.editing.id, null);
assert.equal(panel.editing.name, 'Guest access (1)');
assert.equal(panel.editing.areas.bedroom, 'read', 'unsaved changes are copied');
assert.equal(panel.canSave(), true);
panel.data.roles.push({...panel.data.roles[0], id: 'copy', name: 'Guest access (1)'});
panel.duplicate(panel.editing);
assert.equal(panel.editing.name, 'Guest access (2)');
panel.data.roles.pop();
panel.editing = null;

// Confirmations: role change, admin, disabling; a plain name change needs none.
panel.editUser(panel.data.users[1]);
assert.deepEqual(panel.riskyChanges(panel.editingUser), []);
panel.editingUser.name = 'Guest 2';
assert.deepEqual(panel.riskyChanges(panel.editingUser), []);
panel.editingUser.role = 'system-users';
panel.editingUser.enabled = false;
panel.editingUser.admin = true;
const risky = panel.riskyChanges(panel.editingUser).join(' | ');
assert.ok(risky.includes('administrator') && risky.includes('Can’t sign in'), risky);
assert.equal(nativeControls().length, 0, 'user editor uses no native pickers');
panel.render();
assert.equal(nativeControls().length, 0, 'user editor uses no native pickers');

// Saving a role people use asks first; cancelling sends nothing.
const sent = [];
panel._hass = {callWS: async msg => { sent.push(msg.type); return {}; }};
panel.edit(panel.data.roles[0]);
panel.editing.areas.bedroom = 'read';
const saving = panel.save(panel.editing);
assert.equal(panel.overlay?.kind, 'dialog', 'role with members asks before saving');
panel.dismiss(false);
await saving;
assert.deepEqual(sent, [], 'cancel sends nothing');

// Pictures: a new user gets a person; an existing one is updated only when the picture changed.
await panel.syncPerson({id: null, name: 'Ana', picture: null, original: null}, 'u9');
await panel.syncPerson({id: 'g', person_id: 'p1', picture: '/api/image/serve/x/512x512', original: {picture: null}}, 'g');
await panel.syncPerson({id: 'g', person_id: 'p1', picture: null, original: {picture: null}}, 'g');
assert.deepEqual(sent, ['person/create', 'person/update']);
const withPicture = panel.avatar({name: 'Ana', picture: '/p.jpg'});
assert.equal(withPicture.children[0].tagName, 'IMG');
assert.equal(panel.avatar({name: 'Ana'}).children[0], 'A');

console.log('Panel: editors, lists, page/data link, change tracking, default duration, user editor, version warning, ' +
  'themed dialogs/menus/date picker, floors, folding, duplicate, confirmations and pictures work; admin passwords stay hidden');

// HA Default (HA's built-in Users group): named so everywhere, listed in Roles, never opens.
assert.equal(panel.roleName('system-users'), 'HA Default');
panel.editing = null; panel.editingUser = null; panel.overlay = null;
panel.tab = 'roles';
panel.render();
const rows = tags(panel.shadowRoot).filter(n => n.attrs?.class?.startsWith('row'));
const builtIn = rows.find(n => n.attrs.class.includes('builtin'));
assert.ok(builtIn && texts(builtIn).includes('HA Default'), 'HA Default listed in Roles');
assert.ok(!builtIn.attrs.role && !builtIn.attrs.tabindex, 'HA Default row is not a button');
assert.ok(!texts(panel.shadowRoot).some(t => t === 'Full access'), 'old name gone');
console.log('Panel: HA Default listed read-only');

// Devices and entities inside rooms: follow the room unless given their own level.
panel.data.areas = [{id: 'living_room', name: 'Living room', count: 3, floor_id: null}];
panel.data.floors = [];
panel.data.devices = [{id: 'lamp', name: 'Living room lamp', area_id: 'living_room', count: 1},
                      {id: 'door', name: 'Front door', area_id: 'living_room', count: 2},
                      {id: 'hub', name: 'Hub', area_id: null, count: 1}];
panel.data.entities = [{entity_id: 'light.living_room', name: 'Living room lamp', device_id: 'lamp', area_id: 'living_room'},
                       {entity_id: 'binary_sensor.door', name: 'Door', device_id: 'door', area_id: 'living_room'},
                       {entity_id: 'sensor.door_battery', name: 'Door battery', device_id: 'door', area_id: 'living_room'},
                       {entity_id: 'sensor.hub', name: 'Hub', device_id: 'hub', area_id: null}];
panel.data.roles = [{id: 'guest', name: 'Guest', areas: {living_room: 'control'}, devices: {door: 'none'}, entities: {}, editable: true,
  pages: null, history_data: true, activity_data: true, notifications: true, assist: true, search: true, edit_dashboard: true}];
panel.data.users = [];
panel.edit(panel.data.roles[0]);
const d = panel.editing;
assert.deepEqual(d.devices, {door: 'none'});
d.openRooms.add('living_room'); d.openDevices.add('door');
panel.render();
let shownText = texts(panel.shadowRoot);
assert.ok(shownText.includes('Front door') && shownText.includes('Door battery'), 'room opens to devices and entities');
const levels = tags(panel.shadowRoot).filter(n => n.attrs?.class?.startsWith('lvl '));
const byLabel = label => tags(panel.shadowRoot).find(n => n.attrs?.['aria-label'] === label);
// Entities and one-entity devices are the bottom: always solid, never "same as".
assert.equal(byLabel('Access to Living room lamp: Control').attrs.class, 'lvl lvl-control');
assert.equal(byLabel('Access to Door: Hidden').attrs.class, 'lvl lvl-none', 'an entity is solid even when it gets its level from its device');
assert.equal(byLabel('Access to Front door: Hidden').attrs.class, 'lvl lvl-none', 'a device whose entities all match is solid');
assert.ok(!texts(panel.shadowRoot).some(t => t === 'room' || t === 'device'), 'no "room"/"device" tags');
assert.equal(panel.dirty(), false);
// A room adds up what's inside: Living room is Control for the lamp, Hidden for the door, so "Control · some".
const living_roomLevel = byLabel('Access to Living room: Control for some of it');
assert.ok(living_roomLevel, 'a room with different levels inside shows the highest, for some of it');
assert.equal(living_roomLevel.attrs.class, 'lvl lvl-control follows');
assert.ok(texts(living_roomLevel).includes('some'));
assert.ok(levels.find(n => n.attrs['aria-label'] === 'New devices in Living room: Control'), 'the open room shows what new devices get');
// Picks a level from a level button's menu, as the menu does, and lets any confirmation settle.
const pickLevel = async (button, level, confirm) => {
  button.on.click({stopPropagation() {}, currentTarget: button});
  const menu = panel.overlay;
  assert.ok(!menu.options.some(option => option.value === 'inherit'), 'menus only offer Hidden, See and Control');
  panel.overlay = null; menu.onPick(level);
  await new Promise(resolve => setTimeout(resolve));
  const asked = panel.overlay?.kind === 'dialog' ? panel.overlay : null;
  if (asked) panel.dismiss(confirm);
  await new Promise(resolve => setTimeout(resolve));
  return asked;
};
// New devices: changing it keeps every device already there as it is.
await pickLevel(byLabel('New devices in Living room: Control'), 'read');
assert.equal(d.areas.living_room, 'read');
assert.deepEqual(d.devices, {lamp: 'control', door: 'none'}, 'the lamp is pinned at Control, the door keeps Hidden');
await pickLevel(byLabel('New devices in Living room: See'), 'control');
assert.deepEqual(d.devices, {door: 'none'}, 'back to Control: the lamp follows the room again');
// Setting the room sets everything in it, after listing what changes, and leaves New devices alone.
let asked = await pickLevel(byLabel('Access to Living room: Control for some of it'), 'read', false);
assert.equal(asked.title, 'Set everything in Living room to See?');
assert.deepEqual(asked.items, ['Living room lamp: Control', 'Front door › Door: Hidden', 'Front door › Door battery: Hidden']);
assert.deepEqual(d.devices, {door: 'none'}, 'cancel changes nothing');
asked = await pickLevel(byLabel('Access to Living room: Control for some of it'), 'read', true);
assert.equal(d.areas.living_room, 'control', 'new devices still get Control');
assert.deepEqual(d.devices, {lamp: 'read', door: 'read'});
assert.equal(byLabel('Access to Living room: See').attrs.class, 'lvl lvl-read', 'all See: solid');
asked = await pickLevel(byLabel('Access to Living room: See'), 'control');
assert.equal(asked, null, 'everything already the same: no question');
assert.deepEqual(d.devices, {}, 'matching New devices again: no own settings left');
// A device does the same for its entities.
d.entities['sensor.door_battery'] = 'none';
panel.render();
asked = await pickLevel(byLabel('Access to Front door: Control for some of it'), 'none', true);
assert.deepEqual(asked.items, ['Front door › Door: Control']);
assert.deepEqual(d.entities, {});
assert.deepEqual(d.devices, {door: 'none'});
assert.equal(panel.dirty(), false, 'back where it started');
// New devices for every room, next to All rooms; rooms that differ read Mixed.
panel.data.areas.push({id: 'bedroom', name: 'Bedroom', count: 0, floor_id: null});
panel.render();
await pickLevel(byLabel('New devices in every room: Mixed'), 'read');
assert.deepEqual([d.areas.living_room, d.areas.bedroom], ['read', 'read']);
assert.deepEqual(d.devices, {lamp: 'control', door: 'none'}, 'devices already in Living room keep what they had');
panel.data.areas.pop(); delete d.areas.bedroom; d.areas.living_room = 'control'; d.devices = {door: 'none'};
// The Rooms tab counts a Hidden room when something in it is visible.
d.areas.living_room = 'none'; d.devices = {lamp: 'control'};
assert.equal(panel.roleTabs()[0][2], '1/1');
d.devices = {};
assert.equal(panel.roleTabs()[0][2], '0/1');
d.areas.living_room = 'control'; d.devices = {door: 'none'};
// Level buttons: coloured by level, dashed with "some" when mixed below, "Mixed" for differing settings.
assert.equal(panel.levelButton('read', {some: true, label: 'X'}).attrs.class, 'lvl lvl-read follows');
assert.equal(panel.levelButton('control', {label: 'X'}).attrs.class, 'lvl lvl-control');
assert.ok(texts(panel.levelButton('none', {mixed: true, label: 'X'})).includes('Mixed'));
delete d.devices.door;
assert.equal(panel.dirty(), true, 'removing an exception is a change');
d.devices.door = 'none';
assert.equal(panel.dirty(), false);
d.entities['sensor.door_battery'] = 'read';
assert.equal(panel.dirty(), true, 'entity exceptions count, including Hidden');
// Search finds devices and entities anywhere, with their place.
d.deviceQuery = 'door';
panel.render();
shownText = texts(panel.shadowRoot);
assert.ok(shownText.some(t => t.includes('Living room')), 'search results show where the device is');
d.deviceQuery = '';
// Not in any room: listed, hidden unless given a level.
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Not in any room'));
// Save sends devices too.
const payloads = [];
panel._hass = {callWS: async msg => { payloads.push(msg); return msg.type === 'access_manager/state' ? panel.data : {}; }};
panel.data.users = [];
await panel.save(d);
assert.deepEqual(payloads[0].devices, {door: 'none'});
assert.deepEqual(payloads[0].entities, {'sensor.door_battery': 'read'});
assert.deepEqual(panel.summary(panel.data.roles[0]).map(f => f.text).slice(0, 1), ['Living room']);
console.log('Panel: devices and entities follow their room unless given their own level; search and save include them');

// User editor tabs: Account (login) and Access (dates, role, permissions).
panel.editing = null; panel.overlay = null;
panel.data.users = [{id: 'g', name: 'Guest', username: 'guest', admin: false, owner: false, self: false, role: 'guest',
  enabled: true, active: true, status: 'active', local_only: false, temporary_password: false}];
panel.editUser(panel.data.users[0]);
assert.equal(panel.editingUser.tab, 'account');
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Login') && !texts(panel.shadowRoot).includes('When they can sign in'));
panel.editingUser.tab = 'access';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('When they can sign in') && texts(panel.shadowRoot).includes('Role and permissions'));
assert.equal(nativeControls().length, 0, 'access tab uses no native pickers');
panel.editingUser.enabled = false;
panel.render();
const userTabLabels = tags(panel.shadowRoot).filter(n => n.attrs?.role === 'tab').map(n => n.attrs['aria-label']);
assert.deepEqual(userTabLabels, ['Account', 'Access, changed']);
console.log('Panel: role editor tabs with counts and change dots; user editor Account/Access tabs');

// HA icons: rooms, floors and pages show HA's own icon (<ha-icon>), with a fallback when none is set.
panel.editingUser = null;
panel.data.floors = [{id: 'f0', name: 'Ground floor', icon: 'mdi:home-floor-0'}];
panel.data.areas = [{id: 'living_room', name: 'Living room', count: 1, floor_id: 'f0', icon: 'mdi:sofa'},
                    {id: 'wc', name: 'WC', count: 0, floor_id: 'f0', icon: null}];
panel.data.pages = [{url_path: 'home', title: 'Overview', icon: 'mdi:home'}, {url_path: 'tv', title: 'TV', icon: null}];
panel.edit(panel.data.roles[0]);
panel.render();
const icons = () => tags(panel.shadowRoot).filter(n => n.tagName === 'HA-ICON').map(n => n.attrs.icon);
assert.ok(icons().includes('mdi:sofa') && icons().includes('mdi:home-floor-0'), 'room and floor icons');
assert.ok(icons().includes('mdi:texture-box'), 'a room without an icon gets a neutral one');
panel.editing.tab = 'pages';
panel.render();
assert.ok(icons().includes('mdi:home') && icons().includes('mdi:view-dashboard'), 'page icons, with a fallback');
console.log('Panel: rooms, floors and pages show their HA icons');

// Role "Local network only": a Settings switch on the role, locked "Set by the … role" for its members.
panel.data.roles[0].local_only = false;
panel.edit(panel.data.roles[0]);
panel.editing.tab = 'settings';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Local network only'), 'role setting shown on Settings');
panel.editing.local_only = true;
panel.render();
assert.ok(tags(panel.shadowRoot).filter(n => n.attrs?.role === 'tab').some(n => n.attrs['aria-label'] === 'Settings, changed'));
const sentRole = [];
panel._hass = {callWS: async msg => { sentRole.push(msg); return msg.type === 'access_manager/state' ? panel.data : {}; }};
panel.data.users = [];
await panel.save(panel.editing);
assert.equal(sentRole[0].local_only, true, 'save sends local_only');
panel.data.roles[0].local_only = true;
assert.ok(panel.summary(panel.data.roles[0]).some(f => f.text === 'Local network only'), 'roles list mentions it');
panel.data.users = [{id: 'g', name: 'Guest', username: 'guest', admin: false, owner: false, self: false, role: panel.data.roles[0].id,
  enabled: true, active: true, status: 'active', local_only: false, local_by_role: true, temporary_password: false}];
panel.editUser(panel.data.users[0]);
panel.editingUser.tab = 'access';
panel.render();
assert.ok(texts(panel.shadowRoot).some(t => t.startsWith('Set by the ')), 'member sees it set by the role');
panel.editingUser.role = 'system-users';
assert.ok(!panel.riskyChanges(panel.editingUser).some(c => c.includes('home network')), 'leaving the role is not a local-only change');
panel.editingUser.role = panel.data.roles[0].id;
panel.editingUser.original = {...panel.editingUser.original, role: 'system-users', local_only: false};
assert.ok(panel.riskyChanges(panel.editingUser).some(c => c.includes('set by the role')), 'joining a local-only role is confirmed');
console.log('Panel: role Local network only setting, locked for members, confirmed when joining');

// Deleting a user offers to delete their person: ticked when it has no trackers, unticked when it has.
const delCalls = [];
panel._hass = {callWS: async msg => { delCalls.push(msg.type); return msg.type === 'access_manager/state' ? panel.data : {}; }};
let deleting = panel.removeUser({id: 'g', name: 'Guest', person_id: 'p1', person_trackers: 0});
assert.equal(panel.overlay.check.checked, true, 'no trackers: ticked');
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Also delete Guest’s person'));
panel.dismiss(true);
await deleting; await new Promise(r => setTimeout(r, 20));
assert.ok(delCalls.indexOf('access_manager/delete_user') >= 0 && delCalls.indexOf('person/delete') > delCalls.indexOf('access_manager/delete_user'), 'user, then person');
delCalls.length = 0;
deleting = panel.removeUser({id: 'g', name: 'Guest', person_id: 'p1', person_trackers: 2});
assert.equal(panel.overlay.check.checked, false, 'trackers: unticked');
panel.dismiss(true);
await deleting; await new Promise(r => setTimeout(r, 20));
assert.ok(delCalls.includes('access_manager/delete_user') && !delCalls.includes('person/delete'), 'person kept');
delCalls.length = 0;
deleting = panel.removeUser({id: 'g', name: 'Guest', person_id: null});
assert.equal(panel.overlay.check, null, 'no person: no checkbox');
panel.dismiss(false);
await deleting;
assert.ok(!delCalls.some(c => c.endsWith('delete_user') || c === 'person/delete'), 'cancel deletes nothing');
console.log('Panel: delete offers to remove the person, ticked only without trackers');

// Default role: picker on the Roles tab, badge on that role, New user starts with it.
panel.editing = null; panel.editingUser = null; panel.overlay = null;
panel.data.default_role = panel.data.roles[0].id;
panel.tab = 'roles';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('New users get'), 'default role picker shown');
assert.ok(texts(panel.shadowRoot).includes('Default'), 'default role marked');
panel.editUser(null);
assert.equal(panel.editingUser.role, panel.data.roles[0].id, 'New user starts with the default role');
panel.editingUser = null;
const defCalls = [];
panel._hass = {callWS: async msg => { defCalls.push(msg); return msg.type === 'access_manager/state' ? panel.data : {}; }};
await panel.setDefaultRole('system-users');
assert.deepEqual(defCalls[0], {type: 'access_manager/set_default_role', role_id: 'system-users'});
console.log('Panel: default role picker, badge and New user default');

// Temporary passwords: shown once after saving with Copy, never fetched; flagged in the list.
panel.editing = null; panel.editingUser = null; panel.overlay = null;
panel.data.users = [{id: 't', name: 'Tia', username: 'tia', admin: false, owner: false, self: false, role: 'system-users',
  enabled: true, active: true, status: 'active', local_only: false, temporary_password: true, must_change_password: true}];
panel.tab = 'users';
panel.render();
assert.ok(texts(panel.shadowRoot).some(t => t.includes('still uses a temporary password')), 'alert banner');
assert.ok(texts(panel.shadowRoot).includes('Temporary password'), 'row chip');
panel.editUser(panel.data.users[0]);
panel.render();
assert.ok(texts(panel.shadowRoot).some(t => t.startsWith('Temporary:')), 'editor says it is temporary');
panel.editingUser.changePassword = true; panel.editingUser.password = 'Temp-12345ab'; panel.editingUser.require = true;
const tempCalls = [];
globalThis.window = {location: {origin: 'https://ha.test'}, scrollTo() {}};
panel._hass = {callWS: async msg => { tempCalls.push(msg);
  return msg.type === 'access_manager/state' ? panel.data
    : msg.type === 'access_manager/sign_in_code' ? {path: '/api/access_manager/sign_in/abc', expires_in: 30} : {user_id: 't'}; }};
const saving2 = panel.saveUser(panel.editingUser);
await new Promise(r => setTimeout(r, 0));
if (panel.overlay?.kind === 'dialog' && !panel.overlay.secret) panel.dismiss(true);  // "Save changes?" confirmation
await new Promise(r => setTimeout(r, 20));
assert.equal(tempCalls.find(m => m.type === 'access_manager/save_user').require_change, true, 'require_change sent');
// Non-admins: a 30-second sign-in QR code first, the password one tap away.
assert.equal(panel.overlay?.kind, 'signin', 'sign-in code shown after saving');
assert.deepEqual(tempCalls.find(m => m.type === 'access_manager/sign_in_code'), {type: 'access_manager/sign_in_code', user_id: 't'});
assert.equal(panel.overlay.url, 'https://ha.test/api/access_manager/sign_in/abc');
assert.equal(panel.overlay.password, 'Temp-12345ab', 'password kept as a fallback');
panel.render();
const qrImg = tags(panel.shadowRoot).find(n => n.tagName === 'IMG' && n.attrs.class?.startsWith('qr'));
assert.ok(qrImg?.attrs.src.startsWith('data:image/svg+xml'), 'QR drawn');
assert.ok(texts(panel.shadowRoot).some(t => /^Expires in (29|30) s$/.test(t)), 'countdown');
assert.ok(!texts(panel.shadowRoot).includes('Temp-12345ab'), 'password hidden until asked');
panel.overlay.showPassword = true; panel.render();
assert.ok(texts(panel.shadowRoot).includes('Temp-12345ab'), 'password on request');
panel.overlay.expires = Date.now() - 1; panel.render();
assert.ok(texts(panel.shadowRoot).includes('Expired'), 'expires');
panel.dismiss(true);
await saving2;
// Administrators still get the password dialog (no codes for admins).
panel.editUser({...panel.data.users[0], admin: true});
panel.editingUser.changePassword = true; panel.editingUser.password = 'Temp-12345ab';
const saving3 = panel.saveUser(panel.editingUser);
await new Promise(r => setTimeout(r, 0));
if (panel.overlay?.kind === 'dialog' && !panel.overlay.secret) panel.dismiss(true);
await new Promise(r => setTimeout(r, 20));
assert.equal(panel.overlay?.secret, 'Temp-12345ab', 'admins: password shown once, with Copy');
assert.equal(panel.overlay.cancel, false, 'only Done');
panel.dismiss(true);
await saving3;
console.log('Panel: sign-in QR after a new password (password as fallback), admins get the password, alerts in the list');

// The Users list only names the role; it's changed in the user's editor, where saving asks first.
panel.editing = null; panel.editingUser = null; panel.overlay = null; panel.tab = 'users';
panel.render();
const personRows = () => tags(panel.shadowRoot).filter(n => n.attrs?.class?.includes('person'));
assert.ok(personRows().length, 'people listed');
assert.ok(!personRows().some(row => tags(row).some(n => n.attrs?.['aria-haspopup'] === 'listbox')), 'no role menu on the row');
assert.ok(tags(personRows()[0]).some(n => n.attrs?.class === 'badge' && texts(n).includes(panel.roleName(panel.data.users[0].role))), 'role named on the row');
assert.equal(personRows()[0].attrs['aria-label'], 'Edit Tia', 'the row opens the user'); panel.editUser(panel.data.users[0]);
assert.equal(panel.editingUser?.id, 't', 'row opens the editor');
panel.editingUser.tab = 'access';
panel.render();
assert.ok(tags(panel.shadowRoot).some(n => n.attrs?.['aria-label'] === 'Role'), 'role picker in the editor');
console.log('Panel: role shown on user rows, changed only in the user editor');

// Action limits: off by default, validated, saved with the role and marked on the Features tab.
panel.editing = null; panel.editingUser = null; panel.overlay = null;
panel.data.users = panel.data.users.filter(u => u.id !== 't');
panel.data.temperature_unit = '°C';
panel.edit(panel.data.roles[0]);
assert.deepEqual(panel.limitsOf(panel.editing), {}, 'no limits until switched on');
panel.editing.limits.temp = true;
assert.deepEqual(panel.limitsOf(panel.editing), {temp_min: 16, temp_max: 26}, 'thermostat range starts at 16–26 °C');
panel.editing.limits.light = true; panel.editing.limits.light_max = '150';
assert.equal(panel.canSave(), false, 'brightness past 100% blocks saving');
panel.editing.limits.light_max = '60';
assert.equal(panel.canSave(), true);
panel.editing.tab = 'features';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Limits') && texts(panel.shadowRoot).includes('Thermostats'), 'limits card on Features');
assert.ok(tabTexts().some(t => t.startsWith('Features') && t.endsWith('changed')), 'limit changes mark the Features tab');
const limitCalls = [];
panel._hass = {callWS: async msg => { limitCalls.push(msg); return msg.type === 'access_manager/state' ? panel.data : {}; }};
const savingRole = panel.save(panel.editing);
await new Promise(r => setTimeout(r, 0));
if (panel.overlay?.kind === 'dialog') panel.dismiss(true);
await savingRole; await new Promise(r => setTimeout(r, 10));
assert.deepEqual(limitCalls.find(m => m.type === 'access_manager/save_role').limits, {temp_min: 16, temp_max: 26, light_max: 60});

// Preview: what members get, resolved by the server with unsaved changes.
panel.data.devices = [{id: 'd1', name: 'Ceiling', area_id: 'living_room', count: 2}];
panel.data.entities = [{entity_id: 'light.ceiling', name: 'Ceiling light', device_id: 'd1', area_id: 'living_room'},
  {entity_id: 'sensor.ceiling', name: 'Ceiling power', device_id: 'd1', area_id: 'living_room'},
  {entity_id: 'sun.sun', name: 'Sun', area_id: null}];
const previewCalls = [];
panel._hass = {callWS: async msg => { previewCalls.push(msg); return {levels: {'light.ceiling': 'control', 'sun.sun': 'read'}}; }};
panel.edit(panel.data.roles[0]);
panel.editing.tab = 'preview';
panel.render();
assert.equal(previewCalls[0]?.type, 'access_manager/preview_role', 'preview asks the server');
await new Promise(r => setTimeout(r, 0));
const previewText = texts(panel.shadowRoot);
assert.ok(previewText.includes('Ceiling') && previewText.includes('1 of 2') && previewText.includes('Control'), 'devices with their level');
assert.ok(previewText.includes('No room') && previewText.includes('See'), 'entities without a room');
panel.render();
assert.equal(previewCalls.length, 1, 'unchanged rooms are not fetched again');
panel.editing.areas.living_room = 'read';
panel.render();
assert.equal(previewCalls.length, 2, 'changing rooms refreshes the preview');

// Access ending within a day: listed on the Users tab with quick extensions.
panel.editing = null; panel.tab = 'users';
const soon = new Date(Date.now() + 3600 * 1000).toISOString();
panel.data.users = [{id: 'g', name: 'Gil', username: 'gil', admin: false, role: 'guest-access', enabled: true, active: true,
  status: 'active', ends_at: soon}];
const extendCalls = [];
panel._hass = {callWS: async msg => { extendCalls.push(msg); return msg.type === 'access_manager/state' ? panel.data : {}; }};
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Access ending soon'), 'ending-soon notice');
panel.extend(panel.data.users[0], 168);
await new Promise(r => setTimeout(r, 0));
assert.deepEqual(extendCalls[0], {type: 'access_manager/extend_user', user_id: 'g', hours: 168});

// History tab: newest first, with who and when, and dated changes.
panel.data.history = [{at: '2026-11-27T20:00:00+00:00', by: 'Alex', text: 'Changed Gil',
  changes: ['Role: Guest → Kids', {text: 'Until', time: '2026-11-30T10:00:00+00:00'}]}];
panel.tab = 'history';
panel.render();
const historyText = texts(panel.shadowRoot);
assert.ok(historyText.includes('Changed Gil') && historyText.includes('Role: Guest → Kids'), 'history entries');
assert.ok(historyText.some(t => t.startsWith('Until ') && t.length > 6), 'dated change shown with its date');
console.log('Panel: action limits, role preview, ending-soon extensions and history');

// Explanations sit behind "?": the text is in the button's title (hover), and a tap opens it.
const nodes = node => typeof node === 'string' || !node ? [] : [node, ...(node.children || []).flatMap(nodes)];
FakeNode.prototype.remove = function () { panel.shadowRoot.children = panel.shadowRoot.children.filter(c => c !== this); };
panel.tab = 'users';
panel.data.users.push({id: 'a', name: 'Ana', username: 'ana', admin: true, owner: true, active: true});
panel.render();
const helpButton = nodes(panel.shadowRoot).find(n => n.attrs?.['aria-label'] === 'About Administrators');
assert.ok(helpButton, 'Administrators has a "?"');
const TIP = 'Full access to everything, including settings.';
assert.equal(helpButton.attrs.title, undefined, 'no plain browser tooltip');
assert.equal(helpButton.attrs['aria-description'], TIP, 'screen readers get the text');
assert.ok(!texts(panel.shadowRoot).includes(TIP), 'not shown as text until asked');
const ev = type => ({pointerType: type, preventDefault() {}, stopPropagation() {}, currentTarget: helpButton});
helpButton.on.pointerenter(ev('mouse'));
assert.ok(texts(panel.shadowRoot).includes(TIP), 'hover shows it');
helpButton.on.pointerdown(ev('mouse')); helpButton.on.click(ev('mouse'));
assert.ok(texts(panel.shadowRoot).includes(TIP), 'a click changes nothing while hovering');
helpButton.on.pointerleave(ev('mouse'));
assert.equal(panel._tip, null, 'leaving closes it, so nothing sticks after a click');
assert.ok(!texts(panel.shadowRoot).includes(TIP), 'and it is gone from the page');
helpButton.on.pointerdown(ev('touch')); helpButton.on.click(ev('touch'));
assert.ok(texts(panel.shadowRoot).includes(TIP), 'a tap shows it on touch screens');
panel.hideTip(); // what the next tap anywhere or a scroll does
assert.equal(panel._tip, null);
panel.edit(panel.data.roles[0]);
panel.editing.tab = 'features';
panel.render();
assert.ok(nodes(panel.shadowRoot).some(n => n.attrs?.class === 'cols'), 'Features and Limits side by side on wide screens');
assert.ok(!texts(panel.shadowRoot).includes('Search button and related-items lookup'), 'feature explanations moved behind "?"');
console.log('Panel: "?" help and two-column layouts');
