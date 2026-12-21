// Renders the admin panel's role editor with a tiny DOM stand-in (no browser needed).
// Guards against the 0.5.x crash where the device-search text and the Search switch shared
// one draft field, so opening any role threw before drawing and its controls did nothing.
// The panel and the shared ha-panel-kit are loaded as the ES modules they are; outside HA the kit
// draws its own stand-ins for HA's elements, which is what these tests look at.
import assert from 'node:assert/strict';

class FakeNode {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {setProperty() {}}; this.dataset = {}; }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  removeAttribute(key) { delete this.attrs[key]; }
  addEventListener(type, fn) { (this.on ||= {})[type] = fn; }
  append(...children) {
    // The real DOM turns an array into "[object HTMLDivElement],…" text: never pass one.
    assert.ok(children.every(child => child instanceof FakeNode), 'append got something that is not a node');
    this.children.push(...children);
  }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  remove() { /* detached nodes aren't tracked */ }
  focus() {}
  get textContent() { return texts(this).join(''); }
  set textContent(text) { this.children = [new FakeText(text)]; }
  get isConnected() { return true; }
  querySelector(selector) {
    const id = selector.startsWith('#') ? selector.slice(1) : null;
    return tags(this).find(node => id && (node.id === id || node.attrs?.id === id)) || null;
  }
}
class FakeText extends FakeNode {
  constructor(text) { super('#text'); this.data = String(text); }
}
class FakeShadow extends FakeNode { constructor() { super('#shadow'); this.adoptedStyleSheets = []; } }
globalThis.Node = FakeNode;
globalThis.ShadowRoot = FakeShadow;
globalThis.Document = class {};
globalThis.CSSStyleSheet = class { replaceSync() {} };
globalThis.document = {createElement: tag => new FakeNode(tag), createElementNS: (_ns, tag) => new FakeNode(tag),
  createTextNode: text => new FakeText(text), body: new FakeNode('body')};
globalThis.HTMLElement = class { addEventListener() {} attachShadow() { this.shadowRoot = new FakeShadow(); return this.shadowRoot; } };
let Panel;
// HA's elements aren't here, so the kit draws its stand-ins; ha-icon is "here" so icon names show.
globalThis.customElements = {get: tag => (tag === 'ha-icon' ? class {} : undefined), define: (_name, cls) => { Panel = cls; }};
await import('../custom_components/access_manager/frontend/panel.js');

// Text and nodes anywhere below a node.
function texts(node) { return node instanceof FakeText ? [node.data] : (node?.children || []).flatMap(texts); }
function tags(node) { return node instanceof FakeText || !node ? [] : [node, ...(node.children || []).flatMap(tags)]; }

const panel = new Panel();
// The kit's dialog and menu, stood in for: they record what was asked, and a test answers.
let asked = null, menu = null;
panel.askImpl = (_root, opts) => new Promise(resolve => { asked = {...opts, resolve}; });
panel.menuImpl = (_anchor, options, value, onPick) => { menu = {options, value, onPick}; };
const answer = value => { const a = asked; asked = null; a.resolve(value); };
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
panel.render();
assert.ok(tags(panel.shadowRoot).some(n => n.attrs?.class === 'hpk-page'), 'the page is the kit’s (HA’s header inside HA)');
panel.tab = 'roles';
panel.render();
panel.edit(panel.data.roles[0]);
panel.editing.deviceQuery = 'sun';
panel.render();
assert.equal(panel.editing.search, false, 'Search switch keeps its own value');
panel.edit(null);
assert.deepEqual(['history_data', 'activity_data', 'search', 'assist', 'edit_dashboard', 'notifications'].map(flag => panel.editing[flag]),
  [true, true, true, false, false, false], 'new roles start with only the features that just look');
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

// Section/group "All" checkboxes (HA's checkbox): checked, empty, or mixed when only some are on; never a switch.
const box = node => tags(node).find(n => n.attrs?.role === 'checkbox');
assert.equal(box(panel.master('x', [true, true], () => {})).attrs['aria-checked'], 'true');
assert.ok(texts(panel.master('x', [true, true], () => {})).includes('All'), 'labelled All');
assert.equal(box(panel.master('x', [true, false], () => {})).attrs['aria-checked'], 'mixed');
assert.equal(box(panel.master('x', [false, false], () => {})).attrs['aria-checked'], 'false');
let all = null;
box(panel.master('x', [true, false], on => { all = on; })).on.click({stopPropagation() {}});
assert.equal(all, true, 'from mixed, All turns everything on');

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
panel.editingUser = null;
panel.data.compat = {ok: false, ha_version: '2026.12.0', tested: ['2026.10', '2026.11'], message: 'Newer than tested.'};
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Newer than tested.'), 'version warning shown');
panel.data.compat = {ok: true, ha_version: '2026.11.3', tested: ['2026.10', '2026.11'], message: ''};
panel.render();
assert.ok(!texts(panel.shadowRoot).some(t => t.includes('may not work')), 'no warning on a tested version');

// Nothing uses the browser's own controls or popups: no <select>, native date, number, checkbox
// or file inputs, no confirm(). Every control comes from the kit.
const NATIVE = ['date', 'datetime-local', 'time', 'number', 'checkbox', 'radio', 'range', 'color', 'file'];
const nativeControls = () => tags(panel.shadowRoot).filter(n => n.tagName === 'SELECT' ||
  (n.tagName === 'INPUT' && NATIVE.includes(n.attrs.type)));
globalThis.confirm = () => { throw new Error('native confirm() used'); };

// HA's dialog (through the kit): resolves with the button pressed.
let reply = panel.ask({title: 'Sure?', confirm: 'Yes'});
assert.equal(asked.title, 'Sure?');
assert.equal(asked.cancel, 'Cancel');
answer(true);
assert.equal(await reply, true);
reply = panel.ask({title: 'Sure?'});
answer(false);
assert.equal(await reply, false);

// HA's dropdown (through the kit; its stand-in here is the kit's own menu button).
const pick = panel.dropdown('a', [{value: 'a', label: 'A'}, {value: 'b', label: 'B'}], () => {}, {label: 'Pick'});
assert.equal(pick.attrs['aria-haspopup'], 'listbox');
assert.ok(texts(pick).includes('A'), 'shows the picked option');

// Date and time: HA's datetime selector; drafts stay local "YYYY-MM-DDTHH:MM" values, and the
// clear button empties them.
let date;
const picker = panel.datePicker('2026-12-04T10:30', v => { date = v; }, {label: 'Until', empty: 'Empty: no end'});
tags(picker).find(n => n.attrs?.['aria-label'] === 'Clear Until').on.click({});
assert.equal(date, '', 'clear empties it');
globalThis.customElements.get = tag => (tag === 'ha-icon' || tag === 'ha-selector' ? class {} : undefined);
panel._hass.states = {};
const haPicker = panel.datePicker('2026-12-04T10:30', v => { date = v; }, {label: 'Until'}).children[0];
assert.equal(haPicker.tagName, 'HA-SELECTOR');
assert.deepEqual(haPicker.selector, {datetime: {}});
assert.equal(haPicker.value, '2026-12-04 10:30:00', 'HA gets its own format');
haPicker.on['value-changed']({stopPropagation() {}, detail: {value: '2026-12-05 08:15:00'}});
assert.equal(date, '2026-12-05T08:15', 'and the draft gets ours back');
globalThis.customElements.get = tag => (tag === 'ha-icon' ? class {} : undefined);

// Role editor at scale: floors group rooms, sections fold to summaries, filter narrows rooms.
panel.data.floors = [{id: 'f0', name: 'Ground floor'}, {id: 'f1', name: 'First floor'}];
panel.data.areas = [{id: 'living_room', name: 'Living room', count: 2, floor_id: 'f0'}, {id: 'bedroom', name: 'Bedroom', count: 3, floor_id: 'f1'},
  ...Array.from({length: 6}, (_, i) => ({id: `r${i}`, name: `Room ${i}`, count: 1, floor_id: null}))];
panel.edit(panel.data.roles[0]);
assert.equal(panel.editing.tab, 'rooms', 'an existing role opens on Rooms');
panel.render();
// Editor tabs: counts per tab, and a dot only on tabs with unsaved changes.
const tabText = n => [...texts(n), ...(tags(n).some(c => c.attrs?.class === 'hpk-tabdot') ? ['changed'] : [])].join(', ');
const tabTexts = () => tags(panel.shadowRoot).filter(n => n.attrs?.role === 'tab').map(tabText);
assert.deepEqual(tabTexts(), ['Rooms, 1/8', 'Pages, 2/3', 'Features, 13/18', 'Preview', 'Settings']);
panel.editing.areas.bedroom = 'read';
panel.render();
assert.equal(tabTexts()[0], 'Rooms, 2/8, changed', 'changed tab gets a dot');
assert.equal(tabTexts()[2], 'Features, 13/18', 'untouched tabs stay clean');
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
assert.ok(asked, 'role with members asks before saving');
answer(false);
await saving;
assert.deepEqual(sent, [], 'cancel sends nothing');

// Pictures: a new user gets a person; an existing one is updated only when the picture changed.
await panel.syncPerson({id: null, name: 'Ana', picture: null, original: null}, 'u9');
await panel.syncPerson({id: 'g', person_id: 'p1', picture: '/api/image/serve/x/512x512', original: {picture: null}}, 'g');
await panel.syncPerson({id: 'g', person_id: 'p1', picture: null, original: {picture: null}}, 'g');
assert.deepEqual(sent, ['person/create', 'person/update']);
const withPicture = panel.avatar({name: 'Ana', picture: '/p.jpg'});
assert.equal(withPicture.children[0].tagName, 'IMG');
assert.deepEqual(texts(panel.avatar({name: 'Ana'})), ['A']);
// The editor's picture is HA's own picture upload (stored by HA, as in Settings → People).
panel.editUser(panel.data.users[1]);
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Picture upload available inside Home Assistant'), 'HA picture upload (stand-in outside HA)');
panel.editingUser = null;

console.log('Panel: editors, lists, page/data link, change tracking, default duration, user editor, version warning, ' +
  'HA dialogs/dropdowns/date picker, floors, folding, duplicate, confirmations and pictures work; admin passwords stay hidden');

// HA Default (HA's built-in Users group): named so everywhere, listed in Roles, never opens.
assert.equal(panel.roleName('system-users'), 'HA Default');
panel.editing = null; panel.editingUser = null;
panel.tab = 'roles';
panel.render();
const rows = tags(panel.shadowRoot).filter(n => n.attrs?.class?.startsWith('row'));
const builtIn = rows.find(n => n.attrs.class.includes('builtin'));
assert.ok(builtIn && texts(builtIn).includes('HA Default'), 'HA Default listed in Roles');
assert.ok(!builtIn.attrs.role && !builtIn.attrs.tabindex, 'HA Default row is not a button');
assert.ok(!texts(panel.shadowRoot).some(t => t === 'Full access'), 'old name gone');
console.log('Panel: HA Default listed read-only');

// Remove Access Manager (Roles tab): asks first, naming who leaves a role; cancelling sends nothing.
{
  assert.ok(texts(panel.shadowRoot).includes('Remove Access Manager'), 'Remove section on the Roles tab');
  const removeSent = [];
  const before = panel._hass;
  panel._hass = {callWS: async msg => { removeSent.push(msg); return {moved: []}; }};
  const roleIds = panel.data.roles.map(role => role.id);
  const cancelled = panel.uninstall('read_only');
  await Promise.resolve();
  assert.ok(asked && asked.danger && asked.text.includes('get Read only'), 'confirmation says what members get');
  assert.deepEqual(asked.items, panel.data.users.filter(u => (u.group_ids || [u.role]).some(id => roleIds.includes(id))).map(u => u.name));
  answer(false);
  await cancelled;
  assert.deepEqual(removeSent, [], 'cancel sends nothing');
  const savedLocation = globalThis.window;
  let went = null;
  globalThis.window = {location: {assign: url => { went = url; }}, scrollTo() {}};
  const removing = panel.uninstall('off');
  await Promise.resolve();
  answer(true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(removeSent, [{type: 'access_manager/uninstall', members: 'off'}]);
  answer(true);  // "Access Manager was removed"
  await removing;
  assert.equal(went, '/', 'leaves the removed panel');
  globalThis.window = savedLocation;
  panel._hass = before;
  panel.busy = false;
  console.log('Panel: Remove Access Manager asks first and sends the choice');
}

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
  menu = null;
  button.on.click({stopPropagation() {}, currentTarget: button});
  assert.deepEqual(menu.options.map(option => option.value), ['none', 'read', 'control'], 'menus only offer Hidden, See and Control');
  menu.onPick(level);
  await new Promise(resolve => setTimeout(resolve));
  const question = asked;
  if (question) answer(confirm);
  await new Promise(resolve => setTimeout(resolve));
  return question;
};
// New devices: changing it keeps every device already there as it is.
await pickLevel(byLabel('New devices in Living room: Control'), 'read');
assert.equal(d.areas.living_room, 'read');
assert.deepEqual(d.devices, {lamp: 'control', door: 'none'}, 'the lamp is pinned at Control, the door keeps Hidden');
await pickLevel(byLabel('New devices in Living room: See'), 'control');
assert.deepEqual(d.devices, {door: 'none'}, 'back to Control: the lamp follows the room again');
// Setting the room sets everything in it, after listing what changes, and leaves New devices alone.
let q = await pickLevel(byLabel('Access to Living room: Control for some of it'), 'read', false);
assert.equal(q.title, 'Set everything in Living room to See?');
assert.deepEqual(q.items, ['Living room lamp: Control', 'Front door › Door: Hidden', 'Front door › Door battery: Hidden']);
assert.deepEqual(d.devices, {door: 'none'}, 'cancel changes nothing');
q = await pickLevel(byLabel('Access to Living room: Control for some of it'), 'read', true);
assert.equal(d.areas.living_room, 'control', 'new devices still get Control');
assert.deepEqual(d.devices, {lamp: 'read', door: 'read'});
assert.equal(byLabel('Access to Living room: See').attrs.class, 'lvl lvl-read', 'all See: solid');
q = await pickLevel(byLabel('Access to Living room: See'), 'control');
assert.equal(q, null, 'everything already the same: no question');
assert.deepEqual(d.devices, {}, 'matching New devices again: no own settings left');
// A device does the same for its entities.
d.entities['sensor.door_battery'] = 'none';
panel.render();
q = await pickLevel(byLabel('Access to Front door: Control for some of it'), 'none', true);
assert.deepEqual(q.items, ['Front door › Door: Control']);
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
panel.editing = null;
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
assert.deepEqual(tabTexts(), ['Account', 'Access, changed']);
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
assert.ok(tabTexts().includes('Settings, changed'));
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
assert.equal(asked.check.checked, true, 'no trackers: ticked');
assert.equal(asked.check.label, 'Also delete Guest’s person');
assert.equal(asked.danger, true);
answer(true);
await deleting; await new Promise(r => setTimeout(r, 20));
assert.ok(delCalls.indexOf('access_manager/delete_user') >= 0 && delCalls.indexOf('person/delete') > delCalls.indexOf('access_manager/delete_user'), 'user, then person');
delCalls.length = 0;
deleting = panel.removeUser({id: 'g', name: 'Guest', person_id: 'p1', person_trackers: 2});
assert.equal(asked.check.checked, false, 'trackers: unticked');
answer(true);
await deleting; await new Promise(r => setTimeout(r, 20));
assert.ok(delCalls.includes('access_manager/delete_user') && !delCalls.includes('person/delete'), 'person kept');
delCalls.length = 0;
deleting = panel.removeUser({id: 'g', name: 'Guest', person_id: null});
assert.equal(asked.check, null, 'no person: no checkbox');
answer(false);
await deleting;
assert.ok(!delCalls.some(c => c.endsWith('delete_user') || c === 'person/delete'), 'cancel deletes nothing');
console.log('Panel: delete offers to remove the person, ticked only without trackers');

// Default role: picker on the Roles tab, badge on that role, New user starts with it.
panel.editing = null; panel.editingUser = null;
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
panel.editing = null; panel.editingUser = null;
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
if (asked) answer(true);  // "Save changes?" confirmation
await new Promise(r => setTimeout(r, 20));
assert.equal(tempCalls.find(m => m.type === 'access_manager/save_user').require_change, true, 'require_change sent');
// Non-admins: a 30-second sign-in QR code first, the password one tap away, in HA's dialog.
const code = panel.signin;
assert.ok(code, 'sign-in code shown after saving');
assert.equal(asked.title, 'Sign Tia in');
assert.equal(asked.text, code.box, 'the code is drawn inside the dialog');
assert.equal(asked.cancel, null, 'only Done');
assert.deepEqual(tempCalls.find(m => m.type === 'access_manager/sign_in_code'), {type: 'access_manager/sign_in_code', user_id: 't'});
assert.equal(code.url, 'https://ha.test/api/access_manager/sign_in/abc');
assert.equal(code.password, 'Temp-12345ab', 'password kept as a fallback');
const qrImg = tags(code.box).find(n => n.tagName === 'IMG' && n.attrs.class?.startsWith('qr'));
assert.ok(qrImg?.attrs.src.startsWith('data:image/svg+xml'), 'QR drawn');
assert.ok(texts(code.box).some(t => /^Expires in (29|30) s$/.test(t)), 'countdown');
assert.ok(!texts(code.box).includes('Temp-12345ab'), 'password hidden until asked');
code.showPassword = true; panel.drawCode(code);
assert.ok(texts(code.box).includes('Temp-12345ab'), 'password on request');
code.expires = Date.now() - 1; panel.drawCode(code);
assert.ok(texts(code.box).includes('Expired'), 'expires');
answer(true);
await saving2;
assert.equal(panel.signin, null, 'closed');
// Administrators still get the password dialog (no codes for admins).
panel.editUser({...panel.data.users[0], admin: true});
panel.editingUser.changePassword = true; panel.editingUser.password = 'Temp-12345ab';
const saving3 = panel.saveUser(panel.editingUser);
await new Promise(r => setTimeout(r, 0));
if (asked && asked.cancel) answer(true);
await new Promise(r => setTimeout(r, 20));
assert.ok(texts({children: [asked.text].flat().filter(Boolean)}).includes('Temp-12345ab'), 'admins: password shown once, with Copy');
assert.ok(texts({children: [asked.text].flat().filter(Boolean)}).includes('Copy'));
assert.equal(asked.cancel, null, 'only Done');
answer(true);
await saving3;
console.log('Panel: sign-in QR after a new password (password as fallback), admins get the password, alerts in the list');

// The Users list only names the role; it's changed in the user's editor, where saving asks first.
panel.editing = null; panel.editingUser = null; panel.tab = 'users';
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
panel.editing = null; panel.editingUser = null;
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
if (asked) answer(true);
await savingRole; await new Promise(r => setTimeout(r, 10));
assert.deepEqual(limitCalls.find(m => m.type === 'access_manager/save_role').limits, {temp_min: 16, temp_max: 26, light_max: 60});

// Pages and the profile page are allow lists: every page on still saves the list, never "all".
const PROFILE_ALL = ['edit_profile', 'sign_out', 'theme', 'dashboard', 'sidebar', 'language', 'region', 'browser',
  'password', 'mfa', 'sessions', 'tokens'];
panel.edit(panel.data.roles[0]);
panel.data.pages.forEach(page => panel.setPage(panel.editing, page.url_path, true));
assert.deepEqual([...panel.editing.profile].sort(), ['page', ...PROFILE_ALL].sort(), 'an older role keeps every profile part');
panel.editing.profile.delete('tokens');
panel.editing.profile.delete('theme');
panel.editing.tab = 'pages';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Profile page') && !texts(panel.shadowRoot).includes('Long-lived access tokens'),
  'Pages has the profile page itself, not its parts');
panel.editing.tab = 'features';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Long-lived access tokens'), 'its parts are under Features');
assert.ok(tabTexts().some(t => t.startsWith('Features') && t.endsWith('changed')), 'part changes mark the Features tab');
assert.ok(!tabTexts().some(t => t.startsWith('Pages') && t.endsWith('changed')), 'not the Pages tab');
limitCalls.length = 0;
const savingPages = panel.save(panel.editing);
await new Promise(r => setTimeout(r, 0));
if (asked) answer(true);
await savingPages; await new Promise(r => setTimeout(r, 10));
// The server defaults omitted flags to off, so the panel must send all six explicitly.
for (const flag of ['history_data', 'activity_data', 'notifications', 'assist', 'search', 'edit_dashboard']) {
  assert.equal(typeof limitCalls.find(m => m.type === 'access_manager/save_role')[flag], 'boolean', `${flag} sent`);
}
assert.ok(tempCalls.every(m => m.type !== 'access_manager/save_user' || typeof m.role_id === 'string'), 'role_id sent');
const savedPages = limitCalls.find(m => m.type === 'access_manager/save_role');
assert.deepEqual(savedPages.pages, panel.data.pages.map(page => page.url_path), 'all pages saved as a list');
assert.ok(!savedPages.profile.includes('tokens') && !savedPages.profile.includes('theme') && savedPages.profile.includes('page'));
panel.edit(null);
assert.deepEqual([...panel.editing.profile], ['page', 'sign_out', 'language', 'region', 'browser'],
  'a new role keeps Sign out, language and browser settings');
panel.editing.profile.delete('page');
panel.editing.tab = 'pages';
panel.render();
assert.ok(texts(panel.shadowRoot).some(t => t.includes('can’t sign themselves out')), 'warns that sign out goes with the page');
panel.editing.tab = 'features';
panel.render();
assert.ok(texts(panel.shadowRoot).some(t => t.includes('off on the Pages tab')), 'Features says the page is off');
panel.profileCard(panel.editing, () => {});
panel.editing.profile.add('theme'); panel.editing.profile.add('page');
assert.ok(panel.editing.profile.has('page'));
panel.editing = null;
console.log('Panel: pages and profile parts saved as allow lists');

// Other integrations: an allow list on the Features tab, off for a new role and for any not listed.
panel.data.integrations = [{domain: 'easy_sidebar_pro', name: 'Easy Sidebar Pro', commands: 5, routes: 0},
  {domain: 'alarmo', name: 'Alarmo', commands: 9, routes: 1}];
panel.edit(null);
assert.deepEqual([...panel.editing.integrations], [], 'a new role starts with no other integrations');
panel.edit({...panel.data.roles[0], integrations: ['alarmo', 'gone_now']});
panel.editing.tab = 'features';
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Other integrations') && texts(panel.shadowRoot).includes('Easy Sidebar Pro'),
  'Features lists the other integrations');
assert.ok(texts(panel.shadowRoot).includes('Not installed or not loaded right now'), 'a listed one that is gone still shows');
assert.ok(!tabTexts().some(t => t.startsWith('Features') && t.endsWith('changed')));
panel.editing.integrations.add('easy_sidebar_pro');
panel.render();
assert.ok(tabTexts().some(t => t.startsWith('Features') && t.endsWith('changed')), 'turning one on marks Features');
panel.setIntegration(panel.editing, 'alarmo', 'read');
assert.equal(panel.integrationLevel(panel.editing, 'alarmo'), 'read');
panel.render();
assert.ok(texts(panel.shadowRoot).includes('Show only') || panel.shadowRoot.querySelectorAll('*').length, 'levels drawn');
limitCalls.length = 0;
const savingOthers = panel.save(panel.editing);
await new Promise(r => setTimeout(r, 0));
if (asked) answer(true);
await savingOthers; await new Promise(r => setTimeout(r, 10));
const savedOthers = limitCalls.find(m => m.type === 'access_manager/save_role');
assert.deepEqual(savedOthers.integrations, ['easy_sidebar_pro', 'gone_now']);
assert.deepEqual(savedOthers.integrations_read, ['alarmo'], 'Show only is saved apart from On');
panel.editing = null;
panel.data.integrations = [];
console.log('Panel: other integrations are an allow list per role');

// Allowed actions: suggestions from the role's dashboards (never on until ticked), saved by name.
panel.data.actions = [{action: 'notify.mobile_app_door', dashboards: ['lovelace'], missing: false},
  {action: 'shell_command.gate', dashboards: ['kids-dash'], missing: false},
  {action: 'rest_command.old', dashboards: [], missing: true}];
panel.data.all_actions = ['notify.mobile_app_door', 'rest_command.ping', 'shell_command.gate'];
panel.edit({...panel.data.roles[0], pages: ['lovelace'], actions: ['rest_command.old']});
panel.editing.tab = 'features';
panel.render();
{
  const shown = texts(panel.shadowRoot);
  assert.ok(shown.includes('Allowed actions') && shown.includes('notify.mobile_app_door'), 'an action on the role’s dashboard is suggested');
  assert.ok(!shown.includes('shell_command.gate'), 'not one only on a page the role doesn’t get');
  assert.ok(shown.includes('Not available right now'), 'an allowed one that is gone still shows');
  assert.ok(!panel.editing.actions.has('notify.mobile_app_door'), 'suggested, not allowed');
}
panel.editing.actions.add('notify.mobile_app_door');
limitCalls.length = 0;
const savingActions = panel.save(panel.editing);
await new Promise(r => setTimeout(r, 0));
if (asked) answer(true);
await savingActions; await new Promise(r => setTimeout(r, 10));
assert.deepEqual(limitCalls.find(m => m.type === 'access_manager/save_role').actions, ['notify.mobile_app_door', 'rest_command.old']);
panel.editing = null;
panel.data.actions = []; panel.data.all_actions = [];
console.log('Panel: allowed actions suggested from dashboards, saved by name');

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

// Explanations sit behind the kit's "?" (the shared help-icon spec; its hover and tap behaviour is
// tested in the kit). No plain browser tooltips anywhere.
panel.tab = 'users';
panel.data.users.push({id: 'a', name: 'Ana', username: 'ana', admin: true, owner: true, active: true});
panel.render();
const helpButton = tags(panel.shadowRoot).find(n => n.attrs?.['aria-label'] === 'About Administrators');
assert.ok(helpButton, 'Administrators has a "?"');
const TIP = 'Full access to everything, including settings.';
assert.equal(helpButton.attrs['aria-description'], TIP, 'screen readers get the text');
assert.ok(!texts(panel.shadowRoot).includes(TIP), 'not shown as text until asked');
const noTitles = () => tags(panel.shadowRoot).filter(n => n.attrs?.title != null).map(n => n.tagName);
assert.deepEqual(noTitles(), [], 'no plain browser tooltips on the Users page');
panel.edit(panel.data.roles[0]);
panel.editing.tab = 'features';
panel.render();
assert.ok(tags(panel.shadowRoot).some(n => n.attrs?.class === 'cols'), 'Features and Limits side by side on wide screens');
assert.ok(!texts(panel.shadowRoot).includes('Search button and related-items lookup'), 'feature explanations moved behind "?"');
for (const tab of ['rooms', 'pages', 'features', 'preview', 'settings']) {
  panel.editing.tab = tab; panel.render();
  assert.deepEqual(noTitles(), [], `no plain browser tooltips on ${tab}`);
  assert.equal(nativeControls().length, 0, `no native controls on ${tab}`);
}
panel.editing = null; panel.tab = 'roles'; panel.render();
assert.deepEqual(noTitles(), [], 'no plain browser tooltips on Roles');
console.log('Panel: "?" help, no browser tooltips or native controls, two-column layouts');

// Several logins as one person: another login of someone, and shared logins (kiosks) grouped
// under a shared person. Neither keeps a person of its own.
{
  panel.editing = null; panel.editingUser = null; panel.tab = 'users';
  panel.data.hidden_users = [];
  panel.data.persons = [{id: 'p_main', name: 'Main', user_id: 'm', picture: '/main.jpg'},
                        {id: 'p_tab', name: 'Tablet', user_id: 't', picture: null}];
  panel.data.shared = [{id: 'shared:k1', name: 'Home'}];
  const base = {admin: false, owner: false, self: false, role: 'guest-access', enabled: true, active: true,
                status: 'active', local_only: false, temporary_password: false};
  panel.data.users = [
    {...base, id: 'm', name: 'Main', username: 'main', person_id: 'p_main', picture: '/main.jpg', belongs_to: null},
    {...base, id: 't', name: 'Tablet', username: 'tablet', person_id: 'p_tab', person_trackers: 0, picture: null, belongs_to: null},
    {...base, id: 'x', name: 'Second', username: 'second', person_id: null, picture: '/main.jpg',
     belongs_to: 'person:p_main', belongs_name: 'Main'},
    {...base, id: 'k', name: 'Hall kiosk', username: 'hall', person_id: null, picture: null,
     belongs_to: 'shared:k1', belongs_name: 'Home'},
  ];
  panel.render();
  const shown = texts(panel.shadowRoot);
  assert.ok(shown.includes('Home') && shown.includes('1 shared login'), 'shared person has its own section');
  assert.ok(shown.some(t => t.includes('Another login of Main')), 'another login names its person');
  const sections = tags(panel.shadowRoot).filter(n => texts(n).includes('People') && texts(n).includes('Main'));
  assert.ok(sections.length && !texts(sections.at(-1)).includes('Hall kiosk'), 'shared logins are not listed as people');

  // Moving Tablet to the shared person: the choice lists other people, never Tablet's own.
  panel.editUser(panel.data.users[1]);
  const values = panel.personOptions(panel.editingUser).map(option => option.value);
  assert.deepEqual(values, ['', 'person:p_main', 'shared:k1', 'shared:new']);
  panel.editingUser.belongs = 'shared:k1'; panel.editingUser.sharedName = 'Home';
  panel.render();
  assert.ok(texts(panel.shadowRoot).some(t => t.includes('removes Tablet’s own person')), 'the editor says their person goes');
  assert.ok(!texts(panel.shadowRoot).includes('Picture upload available inside Home Assistant'), 'no picture of their own');
  assert.ok(panel.riskyChanges(panel.editingUser).some(t => t.includes('removed from Settings → People')), 'confirmed before saving');
  const payloads = [];
  const data = panel.data;
  panel._hass = {callWS: async msg => { payloads.push(msg); return msg.type === 'access_manager/state' ? data : {user_id: msg.user_id}; }};
  const saving = panel.saveUser(panel.editingUser);
  answer(true);
  await saving;
  assert.deepEqual(payloads.map(msg => msg.type), ['access_manager/save_user', 'access_manager/state'], 'no person created');
  assert.equal(payloads[0].belongs_to, 'shared:k1');

  // A new shared person needs a name; renaming one goes with the save.
  panel.editUser(panel.data.users[1]);
  panel.editingUser.belongs = 'shared:new'; panel.editingUser.sharedName = ' ';
  assert.equal(panel.canSaveUser(), false, 'a new shared person needs a name');
  panel.editingUser.sharedName = 'Kiosks';
  assert.equal(panel.canSaveUser(), true);
  panel.editUser(panel.data.users[3]);
  assert.equal(panel.editingUser.sharedName, 'Home');
  panel.editingUser.sharedName = 'House';
  payloads.length = 0;
  await panel.saveUser(panel.editingUser);
  assert.deepEqual(payloads.slice(0, 2).map(msg => [msg.type, msg.name]), [['access_manager/rename_shared', 'House'], ['access_manager/save_user', 'Hall kiosk']]);

  // Back to their own person: a person is created again, without the other person's picture.
  panel.editUser(panel.data.users[2]);
  assert.equal(panel.editingUser.picture, null, 'another login doesn’t take its person’s picture as its own');
  panel.editingUser.belongs = '';
  payloads.length = 0;
  await panel.saveUser(panel.editingUser);
  assert.deepEqual(payloads.slice(0, 2).map(msg => msg.type), ['access_manager/save_user', 'person/create']);
  assert.equal(payloads[0].belongs_to, null);
  panel.editingUser = null;
  console.log('Panel: several logins as one person, shared people');
}

// Users in no group: labelled, listed with a notice, and never given HA Default by saving without a role.
{
  panel.editingUser = null;
  panel.tab = 'users';
  panel.data.users = [...panel.data.users, {id: 'u9', name: 'Ungrouped', role: 'none', admin: false, enabled: true, status: 'active', username: 'ung'}];
  panel.render();
  const shownText = texts(panel.shadowRoot);
  assert.ok(shownText.includes('No group – no access'), 'the badge names the state');
  assert.ok(shownText.includes('Assign a role'), 'the notice offers to assign a role');
  panel.editUser(panel.data.users.find(user => user.id === 'u9'));
  assert.equal(panel.editingUser.role, '', 'the editor does not preselect HA Default');
  assert.equal(panel.editingUser.noGroup, true);
  const calls = [];
  panel._hass = {callWS: async msg => { calls.push(msg.type); return {}; }};
  await panel.saveUser(panel.editingUser);
  assert.ok(!calls.includes('access_manager/save_user'), 'no save without picking a role');
  panel.editingUser.admin = true;  // An administrator needs no role; the server still requires a string.
  let saved;
  const data = panel.data;  // Saving reloads the panel's data.
  panel.ask = async () => true;
  panel._hass = {callWS: async msg => { if (msg.type === 'access_manager/save_user') saved = msg; return data; }};
  await panel.saveUser(panel.editingUser);
  assert.equal(saved?.admin, true);
  assert.equal(saved.role_id, '');
  delete panel.ask;
  // A role made before 0.21.5 can have the id 'none': its members do have a role.
  const legacy = {id: 'u10', name: 'Legacy', role: 'none', group_ids: ['none'], admin: false};
  assert.equal(panel.inNoGroup(legacy), false);
  assert.equal(panel.inNoGroup({...legacy, group_ids: []}), true);
  panel.data.users = [...panel.data.users, legacy];
  assert.deepEqual(panel.members('none').map(user => user.id), ['u10'], 'users in no group are not members of that role');
  panel.data.users = panel.data.users.filter(user => user.id !== 'u10');
  panel.data.users = panel.data.users.filter(user => user.id !== 'u9');
  panel.editingUser = null;
  console.log('Panel: users in no group');
}
