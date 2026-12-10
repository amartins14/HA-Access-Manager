// Loads popup.js for a member with a restricted role, against a tiny DOM stand-in shaped like
// HA's own elements (no browser needed), and checks that every surface it filters is an allow
// list: what the role keeps shows, and anything else (including items Access has never heard
// of, which HA or another integration may add) stays hidden. 0.15.1 fixed the profile page;
// these guard it and the dashboard menu and device popup header that had the same deny list.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const KEEP = 'data-access-keep';

// A selector engine for the selectors popup.js uses: tag, #id, .class, [attr], [attr="v"],
// :not(...), * and the ' ' and '>' combinators, in comma lists.
function splitTop(text, separator) {
  const parts = []; let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && separator(c, text, i)) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
function matchesCompound(node, compound) {
  let rest = compound.trim();
  while (rest) {
    let m;
    if ((m = rest.match(/^:not\(/))) {
      let depth = 1, i = 5;
      for (; depth; i++) { if (rest[i] === '(') depth++; else if (rest[i] === ')') depth--; }
      if (matches(node, rest.slice(5, i - 1))) return false;
      rest = rest.slice(i);
    } else if ((m = rest.match(/^\*/))) rest = rest.slice(1);
    else if ((m = rest.match(/^[a-zA-Z][\w-]*/))) { if (node.tagName !== m[0].toUpperCase()) return false; rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^#([\w-]+)/))) { if (node.getAttribute('id') !== m[1]) return false; rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^\.([\w-]+)/))) { if (!node.classList.contains(m[1])) return false; rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^\[([\w-]+)(?:="([^"]*)")?\]/))) {
      if (!node.hasAttribute(m[1]) || (m[2] !== undefined && node.getAttribute(m[1]) !== m[2])) return false;
      rest = rest.slice(m[0].length);
    } else throw new Error(`selector not supported here: ${compound}`);
  }
  return true;
}
function matchesChain(node, selector, scope) {
  const tokens = selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
  const test = (el, index) => {
    if (!el || el === scope || !matchesCompound(el, tokens[index])) return false;
    if (index === 0) return true;
    const combinator = tokens[index - 1];
    if (combinator === '>') return test(el.parentElement, index - 2);
    for (let up = el.parentElement; up && up !== scope; up = up.parentElement) if (test(up, index - 1)) return true;
    return false;
  };
  return test(node, tokens.length - 1);
}
function matches(node, selector, scope) {
  return splitTop(selector, c => c === ',').some(part => matchesChain(node, part, scope));
}

class FakeElement {
  constructor(tag, attrs = {}, children = [], props = {}) {
    this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.parentElement = null;
    this.style = {}; this.shadowRoot = null; this.textContent = '';
    for (const [key, value] of Object.entries(attrs)) this.setAttribute(key, value);
    children.forEach(child => this.appendChild(child));
    Object.assign(this, props);
  }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  hasAttribute(key) { return key in this.attrs; }
  removeAttribute(key) { delete this.attrs[key]; }
  toggleAttribute(key, force) { if (force) this.attrs[key] = ''; else delete this.attrs[key]; return Boolean(force); }
  get classList() { return {contains: name => (this.attrs.class || '').split(/\s+/).includes(name)}; }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
  querySelectorAll(selector) { return this.descendants().filter(node => matches(node, selector, this)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  attachShadow(...children) { this.shadowRoot = new FakeElement('#shadow-root', {}, children); return this; }
}
const el = (tag, attrs, children, props) => new FakeElement(tag, attrs, children, props);

// Whether an element shows: hidden by an inline style, or by a popup.js allow-list style in its
// shadow root that matches it unless it is marked kept.
function shown(element, root) {
  if (element.style.display === 'none') return false;
  for (const style of root.querySelectorAll('style')) {
    const rule = style.textContent.replace(/\{display:none!important\}$/, '');
    if (matches(element, rule, root)) return false;
  }
  return true;
}
function visible(element, root) {
  for (let node = element; node && node !== root; node = node.parentElement) if (!shown(node, root)) return false;
  return true;
}

// Icon paths (start of each mdi path) as HA's elements carry them.
const ICON = {
  search: 'M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11', assist: 'M9,22A1,1 0 0,1 8,21V18H4A2,2',
  pencil: 'M20.71,7.04C21.1,6.65 21.1,6', refresh: 'M17.65,6.35C16.2,4.9 14.21,4', shape: 'M11,13.5V21.5H3V13.5H11',
  dots: 'M12,16A2,2 0 0,1 14,18A2,2', chart: 'M9 17H7V10H9V17M13 17', cog: 'M12,8A4,4 0 0,1 16,12',
  plusBox: 'M18 11H15V14H13V11H10V9H13V6H15V9H18M20', download: 'M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z',
  link: 'M3.9,12C3.9,10.29', info: 'M11,9H13V7H11', star: 'M12,17.27L18.18,21', puzzle: 'M20.5,11H19V7',
};
const button = (slot, path, attrs = {}) => el('ha-icon-button', {slot, ...attrs}, [], {path});
const item = path => el('ha-dropdown-item', {}, [el('ha-svg-icon', {slot: 'icon'}, [], {path})]);
const menu = (slot, ...items) => el('ha-dropdown', {slot}, [button('trigger', ICON.dots), ...items]);

// Loads popup.js fresh for one member, with HA's elements already drawn in `tree`.
const POPUP = readFileSync(new URL('../custom_components/access_manager/frontend/popup.js', import.meta.url), 'utf8');
async function load(access, tree) {
  const registry = new Map();
  globalThis.window = globalThis;
  delete globalThis.__accessManagerPopup;
  globalThis.location = {pathname: '/lovelace/0'};
  globalThis.history = {replaceState() {}};
  globalThis.dispatchEvent = () => {};
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  const ha = el('home-assistant', {}, [], {hass: {connection: {}, user: {name: 'Guest'}, callWS: async msg => {
    if (msg.type === 'access_manager/my_access') return access;
    if (msg.type === 'access_manager/my_password') return {must_change: false};
    throw new Error(msg.type);
  }}});
  const body = el('body', {}, [ha, ...tree]);
  globalThis.document = {
    body, createElement: tag => el(tag),
    querySelector: selector => body.querySelector(selector) || (matches(body, selector) ? body : null),
    querySelectorAll: selector => body.querySelectorAll(selector),
  };
  for (const node of body.descendants()) {
    const tag = node.tagName.toLowerCase();
    if (!registry.has(tag)) registry.set(tag, class { updated() {} });
    Object.setPrototypeOf(node, Object.create(registry.get(tag).prototype, Object.getOwnPropertyDescriptors(FakeElement.prototype)));
  }
  globalThis.customElements = {whenDefined: async () => {}, get: tag => registry.get(tag) || class {}};
  // A fresh copy each time (HA loads it once per page); Node would cache an import of it.
  new Function(POPUP)();
  for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));
  // Draw once more, as HA does after a change: the afterRender hooks run again.
  for (const node of body.descendants()) node.updated?.();
}

// A restricted member: Search on, Assist and dashboard editing off, device data off, and a
// profile page with only their name card, Theme and the language row.
const member = {history_data: false, activity_data: false, history_page: false, activity_page: false,
  search: true, assist: false, edit_dashboard: false, profile: ['page', 'theme', 'language']};

// --- Dashboard menu (hui-root) --------------------------------------------------------------
{
  const search = button('actionItems', ICON.search);
  const assist = button('actionItems', ICON.assist);
  const extra = button('actionItems', ICON.puzzle);  // An item a later HA or a panel adds.
  const refresh = item(ICON.refresh), unused = item(ICON.shape), pencil = item(ICON.pencil), unknown = item(ICON.star);
  const overflow = menu('actionItems', refresh, unused, pencil, unknown);
  const tabs = el('ha-tab-group');
  const root = el('hui-root').attachShadow(search, assist, extra, overflow, tabs);
  const shadow = root.shadowRoot;
  await load(member, [root]);
  assert.ok(visible(search, shadow), 'Search is kept: the role has it');
  assert.ok(!visible(assist, shadow), 'Assist is hidden: the role has it off');
  assert.ok(!visible(extra, shadow), 'a toolbar button Access does not know is hidden');
  for (const entry of [refresh, unused, pencil, unknown]) assert.ok(!visible(entry, shadow), 'menu item hidden');
  assert.ok(!visible(overflow, shadow), 'the ⋮ menu goes when nothing in it is left');
  assert.ok(visible(tabs, shadow), 'the dashboard’s own tabs are untouched');

  // Something added after the menu drew is hidden from the moment it appears.
  const late = shadow.appendChild(button('actionItems', ICON.puzzle));
  assert.ok(!visible(late, shadow), 'a button added later is hidden before any render');
  const lateItem = overflow.appendChild(item(ICON.star));
  assert.ok(!visible(lateItem, shadow), 'a menu item added later is hidden');
}
{
  // Every flag on: every known item shows, an unknown one still doesn't.
  const pencil = item(ICON.pencil), unknown = item(ICON.star);
  const overflow = menu('actionItems', pencil, unknown);
  const assist = button('actionItems', ICON.assist);
  const root = el('hui-root').attachShadow(assist, overflow);
  await load({...member, assist: true, edit_dashboard: true}, [root]);
  const shadow = root.shadowRoot;
  assert.ok(visible(assist, shadow) && visible(overflow, shadow) && visible(pencil, shadow), 'kept items show');
  assert.ok(!visible(unknown, shadow), 'an unknown menu item stays hidden even with every flag on');
}

// --- Device popup header (ha-more-info-dialog) ----------------------------------------------
{
  const history = button('headerActionItems', ICON.chart);
  const settings = button('headerActionItems', ICON.cog);  // Admin-only today; hidden if HA ever shows it.
  const addTo = button('headerActionItems', ICON.plusBox);
  const snapshot = item(ICON.download), related = item(ICON.link), details = item(ICON.info);
  const camera = menu('headerActionItems', snapshot, related, details);
  const extra = button('headerActionItems', ICON.puzzle);
  const close = button('headerNavigationIcon', 'M19,6.41L17.59,5');
  const dialog = el('ha-more-info-dialog').attachShadow(close, history, settings, addTo, camera, extra);
  await load(member, [dialog]);
  const shadow = dialog.shadowRoot;
  assert.ok(!visible(history, shadow), 'History is hidden without device data');
  assert.ok(!visible(settings, shadow) && !visible(extra, shadow), 'unknown header buttons are hidden');
  assert.ok(visible(addTo, shadow), '“Add to” (the phone app) is kept');
  assert.ok(visible(camera, shadow) && visible(snapshot, shadow), 'a camera’s snapshot is kept');
  assert.ok(!visible(related, shadow) && !visible(details, shadow), 'Related and Details are hidden');
  assert.ok(visible(close, shadow), 'the close button is untouched');
}
{
  const history = button('headerActionItems', ICON.chart);
  const dialog = el('ha-more-info-dialog').attachShadow(history);
  await load({...member, history_data: true}, [dialog]);
  assert.ok(visible(history, dialog.shadowRoot), 'History shows with device data');
}

// --- Profile page ---------------------------------------------------------------------------
{
  const signOut = el('ha-button', {variant: 'danger'}), edit = el('ha-button');
  const nameCard = el('ha-card', {}, [el('ha-user-badge'), el('div', {class: 'actions'}, [edit, signOut])]);
  const theme = el('ha-card', {}, [el('ha-pick-theme-row')]);
  const organiser = el('ha-card', {}, [el('div')]);  // A sidebar organiser's section (0.15.1).
  const list = el('ha-card', {}, [el('ha-config-navigation-list', {}, [], {pages: [
    {path: '/profile/preferences'}, {path: '/profile/localization'}, {path: '/profile/security'}]})]);
  const dashboard = el('ha-profile-dashboard').attachShadow(el('div', {class: 'container'}, [nameCard, theme, organiser, list]));
  await load(member, [dashboard]);
  const shadow = dashboard.shadowRoot;
  assert.ok(visible(nameCard, shadow) && visible(theme, shadow) && visible(list, shadow), 'kept cards show');
  assert.ok(!visible(edit, shadow) && !visible(signOut, shadow), 'Edit profile and Log out are off for this role');
  assert.ok(!visible(organiser, shadow), 'a card Access does not know is hidden');
  const late = shadow.querySelector('.container').appendChild(el('ha-card', {}, [el('div')]));
  assert.ok(!visible(late, shadow), 'a card added after the page drew is hidden');
  const navigation = list.querySelector('ha-config-navigation-list');
  assert.deepEqual(navigation.pages.map(page => page.path), ['/profile/localization'], 'only kept sub-pages are listed');
}
{
  const language = el('ha-pick-language-row'), timeZone = el('ha-pick-time-zone-row'), unknownRow = el('ha-pick-something-new-row');
  const card = el('ha-card', {}, [el('div', {class: 'card-content'}), language, timeZone, unknownRow]);
  const section = el('ha-profile-section-localization').attachShadow(el('div', {class: 'container'}, [card]));
  await load(member, [section]);
  const shadow = section.shadowRoot;
  assert.ok(visible(card, shadow) && visible(language, shadow), 'the language row the role keeps shows');
  assert.ok(visible(card.children[0], shadow), 'the card’s description stays');
  assert.ok(!visible(timeZone, shadow), 'region rows are off for this role');
  assert.ok(!visible(unknownRow, shadow), 'a row Access does not know is hidden');
}

// --- Device popup history and activity --------------------------------------------------------
{
  const history = el('ha-more-info-history'), logbook = el('ha-more-info-logbook');
  await load(member, [history, logbook]);
  assert.equal(history.style.display, 'none', 'device history is hidden without the data');
  assert.equal(logbook.style.display, 'none', 'device activity is hidden without the data');
}

// --- Sidebar header: buttons another integration's script adds (Easy Sidebar Pro's pencil) ----
{
  const toggle = el('ha-icon-button', {class: 'menu-toggle'});
  const title = el('div', {class: 'title'});
  const pencil = el('button', {class: 'esp-btn esp-edit'});
  const header = el('div', {class: 'menu'}, [toggle, title, pencil]);
  const sidebar = el('ha-sidebar').attachShadow(header);
  await load(member, [sidebar]);
  const shadow = sidebar.shadowRoot;
  assert.ok(!visible(pencil, shadow), 'a sidebar editor’s pencil is hidden for members');
  assert.ok(visible(toggle, shadow) && visible(title, shadow), 'HA’s own header stays');
  const late = header.appendChild(el('button', {class: 'esp-btn esp-all'}));
  assert.ok(!visible(late, shadow), 'one added later is hidden too');
}
{
  const pencil = el('button', {class: 'esp-btn esp-edit'});
  const sidebar = el('ha-sidebar').attachShadow(el('div', {class: 'menu'}, [pencil]));
  await load({...member, sidebar_tools: true}, [sidebar]);
  assert.ok(visible(pencil, sidebar.shadowRoot), 'kept when the role has another integration fully on');
}

// --- Admins and users without a role: nothing changes ---------------------------------------
{
  const extra = button('actionItems', ICON.puzzle);
  const root = el('hui-root').attachShadow(extra);
  await load(null, [root]);
  assert.ok(visible(extra, root.shadowRoot), 'no role: HA’s menu is left as it is');
  assert.equal(root.shadowRoot.querySelectorAll('style').length, 0);
}

console.log('popup.js: every filtered surface is an allow list for a restricted member');
