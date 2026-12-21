// Access Manager admin panel. Plain web component; all changes go through admin-only websocket commands.
//
// Every Home Assistant element (header, tabs, cards, buttons, fields, switches, checkboxes,
// dropdowns, dialogs, tooltips, icons, picture upload) comes from the shared ha-panel-kit, so the
// user's theme and customisations apply exactly and an HA change needs only a kit fix. This file
// creates no ha-* elements and no native controls itself. Only what HA has no element for is drawn
// here, with HA theme variables: the list rows, the room cards and their level buttons, notices.
import {
  el, mdi, adopt, kitCss, loadHa, page, tabs as kitTabs, card, button, iconButton, icon, textField, numberField,
  switchToggle, checkbox, dropdown, openMenu, ask, sel, tooltip, pictureUpload, helpLabel, helpIcon, hideTip,
} from './ha-panel-kit-0.5.6/index.js';

const DATA_FOR_PAGE = {history: 'history_data', logbook: 'activity_data'};
const PAGE_NOTES = {home: 'Home Assistant’s built-in Overview: rooms and summaries, made automatically',
  lovelace: 'Original default dashboard; not in the sidebar, but reachable by its address'};
const DATA_NAME = {history_data: 'device history', activity_data: 'device activity'};
const FEATURES = [
  ['Device popups', [
    ['history_data', 'History of their devices', 'Graph in device popups and the History page'],
    ['activity_data', 'Activity of their devices', 'Event list in device popups and the Activity page'],
  ]],
  ['Dashboard header', [
    ['search', 'Search', 'Search button and related-items lookup'],
    ['assist', 'Assist', 'Voice and chat about their own devices, of those exposed to Assist'],
    ['edit_dashboard', 'Edit and dashboard tools', 'Edit overview or dashboard, Unused entities, Refresh'],
  ]],
  ['Other', [
    ['notifications', 'Notifications', 'Home Assistant notifications, shared by all users'],
  ]],
];
// The profile page's parts, in the order HA shows them. Like pages, an allow list: what a later
// HA adds to the profile page stays hidden until Access knows it.
const PROFILE_GROUPS = [
  ['Profile', [
    ['edit_profile', 'Edit name and picture', 'The Edit profile button'],
    ['sign_out', 'Sign out', 'The Log out button. Without it they stay signed in on that device.'],
    ['theme', 'Theme', 'Choose a theme and light or dark mode'],
  ]],
  ['Preferences', [
    ['dashboard', 'Default dashboard', 'Which dashboard opens first'],
    ['sidebar', 'Customize sidebar', 'Change the order of sidebar items and hide them'],
  ]],
  ['Language and region', [
    ['language', 'Language'],
    ['region', 'Time zone and formats', 'Time zone, number, time and date formats, first day of the week'],
  ]],
  ['Browser settings', [
    ['browser', 'Browser and app settings', 'Sidebar, vibration, push notifications, connection and keyboard shortcuts on that device'],
  ]],
  ['Security', [
    ['password', 'Change password'],
    ['mfa', 'Two-step verification', 'Set up or remove an authenticator app'],
    ['sessions', 'Signed-in devices', 'See where they are signed in and sign out other devices'],
    ['tokens', 'Long-lived access tokens', 'Tokens that let scripts and other apps act as them'],
  ]],
];
const PROFILE_PARTS = PROFILE_GROUPS.flatMap(([, items]) => items.map(([part]) => part));
// What a new role starts with: only what lets them see, never what changes Home Assistant or
// reaches beyond their own browser. Rooms, devices and pages start off.
// Profile: kept are signing out, language and browser settings; off are their name and picture
// (HA's person), theme, default dashboard, sidebar layout, password, two-step verification,
// signed-in devices and tokens.
const NEW_ROLE_PROFILE = ['page', 'sign_out', 'language', 'region', 'browser'];
// Features: history and activity of their own devices and Search only look. Assist controls
// their devices, editing changes dashboards, and notifications are shared by everyone.
const NEW_ROLE_FLAGS = ['history_data', 'activity_data', 'search'];
// What members get when Access Manager is removed from the panel (see uninstall.py).
const REMOVE_CHOICES = [
  {value: 'off', label: 'Turned off', then: 'are turned off', sub: 'Their logins are turned off and signed out, and keep Read only for when you turn them back on.'},
  {value: 'read_only', label: 'Read only', then: 'get Read only', sub: 'They see every device but can’t control anything.'},
  {value: 'full', label: 'HA Default', then: 'get HA Default', sub: 'They see and control every device, like before Access Manager.'},
];
const FLAGS = FEATURES.flatMap(([, items]) => items.map(([flag]) => flag));
const SHORT = {history_data: 'device history', activity_data: 'device activity', search: 'Search', assist: 'Assist',
  edit_dashboard: 'editing', notifications: 'notifications'};
const ICONS = {
  back: 'M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z',
  chevron: 'M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z',
  plus: 'M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z',
  rooms: 'M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z',
  pages: 'M13,3V9H21V3M13,21H21V11H13M3,21H11V15H3M3,13H11V3H3V13Z',
  features: 'M3,17V19H9V17H3M3,5V7H13V5H3M13,21V19H21V17H13V15H11V21H13M7,9V11H3V13H7V15H9V9H7M21,13V11H11V13H21M15,9H17V7H21V5H17V3H15V9Z',
  role: 'M12,4A4,4 0 0,1 16,8A4,4 0 0,1 12,12A4,4 0 0,1 8,8A4,4 0 0,1 12,4M12,14C16.42,14 20,15.79 20,18V20H4V18C4,15.79 7.58,14 12,14Z',
  eye: 'M12,9A3,3 0 0,0 9,12A3,3 0 0,0 12,15A3,3 0 0,0 15,12A3,3 0 0,0 12,9M12,17A5,5 0 0,1 7,12A5,5 0 0,1 12,7A5,5 0 0,1 17,12A5,5 0 0,1 12,17M12,4.5C7,4.5 2.73,7.67 1,12C2.73,16.33 7,19.5 12,19.5C17,19.5 21.27,16.33 23,12C21.27,7.67 17,4.5 12,4.5Z',
  eyeOff: 'M11.83,9L15,12.16C15,12.11 15,12.05 15,12A3,3 0 0,0 12,9C11.94,9 11.89,9 11.83,9M7.53,9.8L9.08,11.35C9.03,11.56 9,11.77 9,12A3,3 0 0,0 12,15C12.22,15 12.44,14.97 12.65,14.92L14.2,16.47C13.53,16.8 12.79,17 12,17A5,5 0 0,1 7,12C7,11.21 7.2,10.47 7.53,9.8M2,4.27L4.28,6.55L4.73,7C3.08,8.3 1.78,10 1,12C2.73,16.39 7,19.5 12,19.5C13.55,19.5 15.03,19.2 16.38,18.66L16.81,19.08L19.73,22L21,20.73L3.27,3M12,7A5,5 0 0,1 17,12C17,12.64 16.87,13.26 16.64,13.82L19.57,16.75C21.07,15.5 22.27,13.86 23,12C21.27,7.61 17,4.5 12,4.5C10.6,4.5 9.26,4.75 8,5.2L10.17,7.35C10.74,7.13 11.35,7 12,7Z',
  down: 'M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z',
  up: 'M7.41,15.41L12,10.83L16.59,15.41L18,14L12,8L6,14L7.41,15.41Z',
  delete: 'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z',
  key: 'M7,14A2,2 0 0,1 5,12A2,2 0 0,1 7,10A2,2 0 0,1 9,12A2,2 0 0,1 7,14M12.65,10C11.83,7.67 9.61,6 7,6A6,6 0 0,0 1,12A6,6 0 0,0 7,18C9.61,18 11.83,16.33 12.65,14H17V18H21V14H23V10H12.65Z',
  clock: 'M12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22C6.47,22 2,17.5 2,12A10,10 0 0,1 12,2M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z',
  shield: 'M12,1L3,5V11C3,16.55 6.84,21.74 12,23C17.16,21.74 21,16.55 21,11V5L12,1Z',
  check: 'M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z',
  control: 'M17,7H7A5,5 0 0,0 2,12A5,5 0 0,0 7,17H17A5,5 0 0,0 22,12A5,5 0 0,0 17,7M17,15A3,3 0 0,1 14,12A3,3 0 0,1 17,9A3,3 0 0,1 20,12A3,3 0 0,1 17,15Z',
  dash: 'M19,13H5V11H19V13Z',
  left: 'M15.41,16.58L10.83,12L15.41,7.41L14,6L8,12L14,18L15.41,16.58Z',
  right: 'M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z',
  // mdi:help-circle-outline: circle and "?" drawn together, so the "?" is always centred.
  help: 'M11,18H13V16H11V18M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,20C7.59,20 4,16.41 4,12C4,7.59 7.59,4 12,4C16.41,4 20,7.59 20,12C20,16.41 16.41,20 12,20M12,6A4,4 0 0,0 8,10H10A2,2 0 0,1 12,8A2,2 0 0,1 14,10C14,12 11,11.75 11,15H13C13,12.75 16,12.5 16,10A4,4 0 0,0 12,6Z',
  calendar: 'M19,19H5V8H19M16,1V3H8V1H6V3H5C3.89,3 3,3.89 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5C21,3.89 20.1,3 19,3H18V1M17,12H12V17H17V12Z',
  close: 'M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z',
  copy: 'M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z',
};
// HA's built-in non-admin group ("Users"): every entity, every non-admin page. Shown as a
// read-only role; it can't be edited or deleted because HA defines it in code.
const HA_DEFAULT = 'HA Default';
const NO_GROUP = 'No group – no access';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DURATION_UNITS = [['hours', 'hours', 1], ['days', 'days', 24], ['weeks', 'weeks', 168]];
const STATUS_TEXT = {active: 'Active', disabled: 'Disabled', scheduled: 'Scheduled', expired: 'Expired'};

// Dates in drafts are local "YYYY-MM-DDTHH:MM" strings (browser time, no timezone); ISO UTC on the wire.
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = value => value ? new Date(value).toISOString() : null;
const when = iso => new Date(iso).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});

// Action limits in the role editor: each has a switch and its own number fields (kept as text while typing).
const LIMIT_DEFAULTS = {'°C': {temp_min: 16, temp_max: 26}, '°F': {temp_min: 61, temp_max: 79}};
function limitDraft(limits, unit) {
  const saved = limits || {};
  const temps = LIMIT_DEFAULTS[unit] || LIMIT_DEFAULTS['°C'];
  const hasTemp = saved.temp_min != null || saved.temp_max != null;
  return {
    temp: hasTemp, temp_min: String(saved.temp_min ?? (hasTemp ? '' : temps.temp_min)),
    temp_max: String(saved.temp_max ?? (hasTemp ? '' : temps.temp_max)),
    light: saved.light_max != null, light_max: String(saved.light_max ?? 80),
    volume: saved.volume_max != null, volume_max: String(saved.volume_max ?? 50),
  };
}
function limitValues(draft) {
  const num = text => (String(text).trim() === '' ? null : Number(text));
  const out = {};
  if (draft?.temp) {
    if (num(draft.temp_min) != null) out.temp_min = num(draft.temp_min);
    if (num(draft.temp_max) != null) out.temp_max = num(draft.temp_max);
  }
  if (draft?.light) out.light_max = num(draft.light_max);
  if (draft?.volume) out.volume_max = num(draft.volume_max);
  return out;
}
function limitError(draft) {
  const v = limitValues(draft);
  const bad = x => x != null && !Number.isFinite(x);
  if (draft?.temp && v.temp_min == null && v.temp_max == null) return 'Enter a lowest or highest temperature.';
  if (bad(v.temp_min) || bad(v.temp_max)) return 'Enter temperatures as numbers.';
  if (v.temp_min != null && v.temp_max != null && v.temp_min > v.temp_max) return 'The lowest temperature must be below the highest.';
  for (const [key, label] of [['light_max', 'Brightness'], ['volume_max', 'Volume']]) {
    if (key in v && !(Number.isInteger(v[key]) && v[key] >= 1 && v[key] <= 100)) return `${label} must be a whole number from 1 to 100.`;
  }
  return '';
}

// QR code (byte mode, error correction M, versions 1–10: up to 213 bytes), drawn as an SVG data URL.
// Follows ISO/IEC 18004; checked module-for-module against the segno library in the tests.
const QR_ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];  // Error-correction codewords per block (M).
const QR_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];  // Blocks (M).

function qrMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function qrRawModules(ver) {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const align = Math.floor(ver / 7) + 2;
    result -= (25 * align - 10) * align - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function qrAlignment(ver) {
  if (ver === 1) return [];
  const count = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < count; pos -= step) result.splice(1, 0, pos);
  return result;
}

function qrCodewords(bytes, ver) {
  const raw = Math.floor(qrRawModules(ver) / 8);
  const eccLen = QR_ECC[ver], blocks = QR_BLOCKS[ver];
  const dataLen = raw - eccLen * blocks;
  const bits = [];
  const push = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(4, 4);
  push(bytes.length, ver < 10 ? 8 : 16);
  bytes.forEach(b => push(b, 8));
  push(0, Math.min(4, dataLen * 8 - bits.length));
  push(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < dataLen * 8; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // Reed–Solomon generator for this block size.
  const divisor = new Array(eccLen).fill(0);
  divisor[eccLen - 1] = 1;
  let root = 1;
  for (let i = 0; i < eccLen; i++) {
    for (let j = 0; j < eccLen; j++) {
      divisor[j] = qrMul(divisor[j], root);
      if (j + 1 < eccLen) divisor[j] ^= divisor[j + 1];
    }
    root = qrMul(root, 2);
  }
  const shortBlocks = blocks - raw % blocks, shortLen = Math.floor(raw / blocks);
  const all = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const block = data.slice(k, k + shortLen - eccLen + (i < shortBlocks ? 0 : 1));
    k += block.length;
    const ecc = new Array(eccLen).fill(0);
    for (const b of block) {
      const factor = b ^ ecc.shift();
      ecc.push(0);
      divisor.forEach((coef, n) => { ecc[n] ^= qrMul(coef, factor); });
    }
    if (i < shortBlocks) block.push(0);
    all.push(block.concat(ecc));
  }
  const result = [];
  for (let i = 0; i < all[0].length; i++) {
    all.forEach((block, j) => { if (i !== shortLen - eccLen || j >= shortBlocks) result.push(block[i]); });
  }
  return result;
}

// The QR matrix (rows of booleans, dark = true) for `text`; `fixedMask` is for tests.
function qrMatrix(text, fixedMask = null) {
  const bytes = [...new TextEncoder().encode(text)];
  let ver = 1;
  while (ver <= 10 && 4 + (ver < 10 ? 8 : 16) + bytes.length * 8 >
    (Math.floor(qrRawModules(ver) / 8) - QR_ECC[ver] * QR_BLOCKS[ver]) * 8) ver++;
  if (ver > 10) throw new Error('Too long for a QR code.');
  const size = ver * 4 + 17;
  const grid = Array.from({length: size}, () => new Array(size).fill(false));
  const fixed = Array.from({length: size}, () => new Array(size).fill(false));
  const set = (x, y, dark) => { grid[y][x] = dark; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
    }
  }
  const align = qrAlignment(ver), last = align.length - 1;
  align.forEach((ax, i) => align.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const formatBits = mask => {
    const data = mask;  // Error correction M has format bits 00.
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = i => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  formatBits(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1, a = size - 11 + i % 3, b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }
  const codewords = qrCodewords(bytes, ver);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
      if (!fixed[y][x] && i < codewords.length * 8) { grid[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
  const applyMask = mask => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x];
  };
  // Penalty: runs of five or more, 2×2 blocks, finder-like patterns and dark/light balance.
  const penalty = () => {
    let score = 0, dark = 0;
    const lines = [...grid, ...grid[0].map((_, x) => grid.map(row => row[x]))];
    for (const line of lines) {
      let run = 1;
      for (let k = 1; k <= line.length; k++) {
        if (k < line.length && line[k] === line[k - 1]) run++;
        else { if (run >= 5) score += run - 2; run = 1; }
      }
      const text = line.map(v => (v ? '1' : '0')).join('');
      for (const pattern of ['10111010000', '00001011101']) {
        for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40;
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (grid[y][x]) dark++;
      if (x < size - 1 && y < size - 1 && grid[y][x] === grid[y][x + 1] && grid[y][x] === grid[y + 1][x] && grid[y][x] === grid[y + 1][x + 1]) score += 3;
    }
    return score + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  };
  let mask = fixedMask, best = Infinity;
  if (mask === null) {
    for (let m = 0; m < 8; m++) {
      applyMask(m); formatBits(m);
      const score = penalty();
      if (score < best) { best = score; mask = m; }
      applyMask(m);
    }
  }
  applyMask(mask);
  formatBits(mask);
  return grid;
}

function qrImage(text) {
  const grid = qrMatrix(text), size = grid.length + 8;
  let path = '';
  grid.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  const svgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
}

function durationText(hours) {
  if (!hours) return 'No limit';
  const [, unit, size] = [...DURATION_UNITS].reverse().find(([, , size]) => hours % size === 0);
  const count = hours / size;
  return `${count} ${count === 1 ? unit.slice(0, -1) : unit}`;
}

function randomPassword() {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => chars[b % chars.length]).join('');
}

const css = `
:host{display:block;height:100%;background:var(--primary-background-color);color:var(--primary-text-color);font-family:var(--ha-font-family-body,Roboto,sans-serif)}
.limit{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0 16px 12px 16px}
.limit>.hpk-num,.limit>.hpk-hatext,.limit>.hpk-field{width:120px;flex:none}
.hentry{padding:12px 16px;border-top:1px solid var(--divider-color)}
.hentry:first-child{border-top:0}
.hentry ul{margin:4px 0 0;padding-left:18px;color:var(--secondary-text-color);font-size:14px;line-height:1.5}
.pv-room{padding:10px 16px 4px;font-weight:500}
.pv-row{display:flex;align-items:center;gap:8px;padding:6px 16px 6px 28px}
.chip.see{background:rgba(127,127,127,.15)}
.edtitle{margin:4px 0 12px;font-family:var(--ha-font-family-heading,inherit);font-size:var(--ha-font-size-2xl,24px);font-weight:var(--ha-font-weight-normal,400);line-height:1.3;color:var(--primary-text-color);overflow-wrap:anywhere}
main{max-width:1200px;margin:0 auto;padding:16px 16px 64px;box-sizing:border-box;container-type:inline-size}
main.single>*{max-width:928px;margin-left:auto;margin-right:auto}
/* Two columns when there's room (single on phones): each .colw is a column; on narrow screens its
   cards join the page's single column in source order, and .first moves a card to the top. */
.cols{display:flex;flex-direction:column}
.cols>.colw{display:contents}
.cols .first{order:-1}
.tgrid,.vgrid{display:block}
@container (min-width:880px){
  .cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 16px;align-items:start}
  .cols>.colw{display:block;min-width:0}
  .cols .first{order:0}
  .tgrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:8px}
  .tgrid>.row{border-top:1px solid var(--divider-color)}
  .vgrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding:0 12px 8px;align-items:start}
  .vgrid>.vroom{margin:0}
}
/* Cards are HA's own (through the kit); their rows run edge to edge. */
.hpk-card{display:block;margin:0 0 16px;overflow:hidden}
.flush>.hpk-card-body{padding:0}
.flush>.hpk-card-head{padding-bottom:12px}
.hpk-card-body>.row:first-child,.hpk-card-body>.csub+.row{border-top:0}
.csub{padding:0 16px 8px;font-size:13px;color:var(--secondary-text-color)}
.chev{width:24px;height:24px;fill:currentColor;color:var(--secondary-text-color);flex:none}
.group{display:flex;align-items:center;gap:12px;padding:16px 16px 4px;font-size:13px;font-weight:500;text-transform:uppercase;letter-spacing:.05em;color:var(--secondary-text-color);border-top:1px solid var(--divider-color)}
.row{display:flex;align-items:center;gap:12px;padding:10px 16px;min-height:52px;box-sizing:border-box;flex-wrap:wrap;border-top:1px solid var(--divider-color)}
.group+.row{border-top:0}
.group>ha-checkbox,.group>.hpk-checkrow{text-transform:none;letter-spacing:0;font-size:14px;color:var(--primary-text-color)}
.grow{flex:1;min-width:140px}
.title{font-weight:500;overflow-wrap:anywhere}
.sub{font-size:13px;color:var(--secondary-text-color);overflow-wrap:anywhere;margin-top:2px}
.sub.warn{color:var(--warning-color,#ffa600)}
.avatar{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:500;background:var(--secondary-background-color);color:var(--secondary-text-color);overflow:hidden}
.avatar img{width:100%;height:100%;object-fit:cover}
.chip,.badge{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--secondary-background-color);color:var(--secondary-text-color);white-space:nowrap}
.chip.off{color:var(--warning-color,#ffa600)}
.chip.on,.badge.on{background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.chip.bad{color:var(--error-color,#db4437)}
.fieldlabel{display:block;font-size:13px;color:var(--secondary-text-color);margin-bottom:6px}
.status{margin:0 0 16px;padding:12px 16px;border-radius:8px;font-size:14px;background:rgba(var(--rgb-success-color,67,160,71),.15)}
.status.error{background:rgba(var(--rgb-error-color,219,68,55),.15);color:var(--error-color,#db4437)}
.notice{margin:0 0 16px;padding:12px 16px;border-radius:8px;font-size:14px;background:rgba(var(--rgb-warning-color,255,166,0),.15)}
.empty{padding:16px;color:var(--secondary-text-color)}
.clickable{cursor:pointer}
.clickable:hover,.clickable:focus-visible{background:var(--secondary-background-color);outline:none}
.listhead{display:flex;align-items:center;gap:12px;margin:0 4px 12px}
.listhead.end{justify-content:flex-end}
.row.option{padding-left:32px}
.pad{padding:16px}
/* Visibility: one coloured level button per row; rooms are cards that open into an inset panel. */
.vtools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:0 16px 12px}
.vtools>.hpk-hatext,.vtools>.hpk-field{flex:1;min-width:200px;width:auto}
.vfloor{display:flex;align-items:center;gap:12px;padding:14px 16px 8px;font-size:12px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--secondary-text-color)}
.vfloor .lvl{text-transform:none;letter-spacing:0}
.vroom{margin:0 12px 8px;border:1px solid var(--divider-color);border-radius:12px;overflow:hidden}
.vroom.open{border-color:rgba(var(--rgb-primary-color,3,169,244),.45)}
.vlist{padding-bottom:8px}
.vrow{display:flex;align-items:center;gap:12px;padding:10px 12px 10px 14px;min-height:54px;box-sizing:border-box}
.vname{font-weight:500;overflow-wrap:anywhere}
.vrow .sub{margin-top:1px}
.nest{background:var(--secondary-background-color);border-top:1px solid var(--divider-color);padding:2px 0}
.nest .vrow{min-height:48px;padding:8px 12px 8px 22px}
.nest .vitem+.vitem,.nest .vitem+.vrow,.nest .vrow+.vrow,.nest .vrow+.vitem{border-top:1px solid var(--divider-color)}
.nest .nest{background:none;border-top:1px dashed var(--divider-color);margin-left:22px;border-left:2px solid var(--divider-color)}
.nest .nest .vrow{padding-left:14px}
.chev-space{width:24px;flex:none}
.lvl{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 8px 6px 10px;font:inherit;font-size:14px;font-weight:500;cursor:pointer;min-height:36px;border:1px solid transparent;white-space:nowrap;flex:none;color:inherit;background:none}
.lvl svg{width:18px;height:18px;fill:currentColor;flex:none}
.lvl svg.caret{width:16px;height:16px;opacity:.65}
.lvl small{font-size:11px;font-weight:400;opacity:.85}
.lvl .pre{font-weight:400;color:var(--secondary-text-color)}
.lvl-none{background:var(--secondary-background-color);color:var(--secondary-text-color);border-color:var(--divider-color)}
.lvl-read{background:rgba(var(--rgb-info-color,3,155,229),.16);color:var(--info-color,#039be5)}
.lvl-control{background:rgba(var(--rgb-success-color,67,160,71),.18);color:var(--success-color,#43a047)}
.lvl-mixed{background:var(--secondary-background-color);border-color:var(--divider-color)}
.lvl.follows{background:none;border:1px dashed currentColor;font-weight:400}
.lvl:disabled{opacity:.5;cursor:default}
.lvl:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
@media (max-width:600px){.vroom{margin:0 8px 8px}.nest .vrow{padding-left:16px}.vrow .grow,.vfloor .grow{min-width:0;overflow-wrap:anywhere}.lvl{gap:4px}}
.tabcount{font-size:12px;font-weight:400;opacity:.75;margin-left:6px}
.tabcount.need{color:var(--warning-color,#ffa600);opacity:1}
.warn-text{color:var(--warning-color,#ffa600)}
.secretbox{display:flex;gap:8px;align-items:center;margin-top:12px;padding:12px;border-radius:12px;background:var(--secondary-background-color)}
.secretbox .secret{flex:1;font-size:18px}
.qr{display:block;width:min(260px,70vw);height:auto;margin:16px auto 8px;border-radius:12px;image-rendering:pixelated}
.qr.expired{opacity:.15}
.qrinfo{text-align:center;color:var(--secondary-text-color);font-size:14px;min-height:20px}
.qrhost{text-align:center;color:var(--secondary-text-color);font-size:12px;overflow-wrap:anywhere}
.qrmore{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:12px}
.roleline .off{color:var(--warning-color,#ffa600)}
.row.nowrap{flex-wrap:nowrap}
.chipline{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
.row.nowrap .grow{min-width:0}
/* HA's own icons for rooms, floors and pages, in a soft circle like HA's area and dashboard lists. */
.vicon{flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--secondary-background-color);color:var(--secondary-text-color);--mdc-icon-size:20px}
.vroom.open>.vrow .vicon{background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.vfloor>ha-icon,.vfloor>.hpk-icon{--mdc-icon-size:18px;color:var(--secondary-text-color);flex:none}
.row>.vicon{margin-right:-2px}
.row.builtin{background:rgba(var(--rgb-primary-color,3,169,244),.04)}
.danger-zone{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:16px}
.danger-zone+.danger-zone{border-top:1px solid var(--divider-color)}
.fields{display:flex;flex-wrap:wrap;gap:12px 16px;padding:0 16px 16px}
.fields>*{flex:1;min-width:200px}
.fields.dates{flex-direction:column;padding-top:12px;gap:16px}
.pw{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.pw>.hpk-hatext,.pw>.hpk-field{flex:1;min-width:180px}
.secret{font-family:var(--code-font-family,monospace);font-size:16px;letter-spacing:.03em;overflow-wrap:anywhere}
.quick{display:flex;flex-wrap:wrap;gap:6px;padding:0 16px 12px}
.picture{display:flex;align-items:center;gap:8px;padding:0 16px 16px}
.picture>:first-child{flex:1;min-width:0}
.datewrap{display:flex;align-items:center;gap:4px}
.datewrap>:first-child{flex:1;min-width:0}
.hl{display:inline-flex}
@media (max-width:600px){
  main{padding:12px 12px 64px}
  .row.person{flex-wrap:nowrap}
  .row.person .grow{min-width:0}
  .row.person>.chev{display:none}
}
`;

// An MDI path as an inline icon, for the panel's own rows and level buttons.
const svg = (path, cls) => mdi(path, cls ? {class: cls} : {});

// Local "YYYY-MM-DDTHH:MM" drafts <-> HA's datetime selector ("YYYY-MM-DD HH:MM:SS", local time).
const toSelector = value => value ? `${value.replace('T', ' ')}:00` : null;
const fromSelector = value => value ? String(value).slice(0, 16).replace(' ', 'T') : '';


function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

class AccessManagerPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    adopt(this.shadowRoot, kitCss);
    this.tab = 'users';
    this.data = null;
    this.editing = null;
    this.editingUser = null;
    this.signin = null;  // The open sign-in code dialog's state.
    this.message = {text: 'Loading…', error: false};
    // The kit's dialog and menu; tests put stand-ins here.
    this.askImpl = ask;
    this.menuImpl = openMenu;
  }

  // HA's own confirmation dialog, through the kit; resolves true when confirmed.
  // `secret` shows a value with a Copy button; `cancel: false` leaves only the confirm button.
  ask({title, text, items, confirm = 'Confirm', danger = false, check = null, secret = null, cancel = true}) {
    const body = secret ? [text ? el('div', {}, text) : null, this.secretBox(secret)] : text;
    return this.askImpl(this.shadowRoot, {title, text: body, items, confirm, danger, check, cancel: cancel ? 'Cancel' : null});
  }

  // A value shown once (a new password), with a Copy button.
  secretBox(secret) {
    const copy = button('Copy', {appearance: 'outlined', onClick: async e => {
      const target = e.currentTarget;
      const done = text => { target.textContent = text; };
      try { await navigator.clipboard.writeText(secret); done('Copied'); return; } catch (err) { /* blocked */ }
      // Fallback for browsers or app views that block the clipboard API: a hidden, off-screen
      // field that is never shown, only used to copy.
      const area = document.createElement('textarea');
      area.value = secret;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.append(area);
      area.select();
      const copied = document.execCommand?.('copy');
      area.remove();
      done(copied ? 'Copied' : 'Select and copy');
    }});
    return el('div', {class: 'secretbox'}, el('span', {class: 'secret'}, secret), copy);
  }

  // HA's own dropdown, through the kit.
  dropdown(value, options, onPick, {label, disabled = false} = {}) {
    return dropdown({options, value, onChange: onPick, label, disabled});
  }

  // One button for a room's, device's or entity's level: coloured by level, opening the kit's menu.
  // A room or device whose insides differ shows the highest level inside, dashed, with "some".
  levelButton(value, {label, onPick, prefix, mixed = false, some = false} = {}) {
    const names = {none: 'Hidden', read: 'See', control: 'Control'};
    const icons = {none: ICONS.eyeOff, read: ICONS.eye, control: ICONS.control};
    const text = mixed ? 'Mixed' : names[value];
    const options = [
      {value: 'none', label: 'Hidden'},
      {value: 'read', label: 'See'},
      {value: 'control', label: 'Control'},
    ];
    const current = some || mixed ? null : value;
    const described = `${label}: ${text}${some ? ' for some of it' : ''}`;
    return el('button', {type: 'button', class: `lvl lvl-${mixed ? 'mixed' : value}${some ? ' follows' : ''}`, 'aria-haspopup': 'listbox',
      'aria-label': described, disabled: this.editing && !this.editing.editable,
      onclick: event => { event.stopPropagation(); this.menuImpl(event.currentTarget, options, current, onPick, label); }},
      mixed ? null : svg(icons[value]), prefix ? el('span', {class: 'pre'}, prefix) : null, el('span', {}, text),
      some ? el('small', {}, 'some') : null, svg(ICONS.down, 'caret'));
  }

  // A label with its "?" after it, both centred on one line (the shared help-icon spec, from the kit).
  labelled(text, help) {
    return help ? helpLabel(text, help) : text;
  }

  // A small "?" that explains a setting or section.
  help(text, about = 'this') {
    return text ? helpIcon(text, about) : null;
  }

  // HA's date-and-time picker (its datetime selector) for a local "YYYY-MM-DDTHH:MM" value
  // ('' = empty), with a clear button while it holds a date.
  datePicker(value, onPick, {label, empty, disabled = false} = {}) {
    const field = sel(this._hass, {datetime: {}}, toSelector(value), v => onPick(fromSelector(v)),
      {label, helper: value ? null : empty, ariaLabel: label});
    if (disabled) field.disabled = true;
    return el('div', {class: 'datewrap'}, field,
      value && !disabled ? iconButton({path: ICONS.close, label: `Clear ${label}`, onClick: () => onPick('')}) : null);
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    // HA loads its elements lazily; have them all before the first render (kit rule).
    if (first) loadHa(hass).catch(() => false).then(() => this.load());
  }

  // HA sets `narrow` on phones, where the sidebar is hidden: the header then shows HA's ☰ button.
  set narrow(narrow) {
    if (this._narrow === narrow) return;
    this._narrow = narrow;
    if (this.data) this.render();
  }

  disconnectedCallback() {
    hideTip();
  }

  async call(payload) {
    return this._hass.callWS(payload);
  }

  async load() {
    try {
      this.data = await this.call({type: 'access_manager/state'});
      this.message = {text: '', error: false};
    } catch (err) {
      this.message = {text: err.message || 'Could not load access settings.', error: true};
    }
    this.render();
  }

  say(text, error = false) {
    this.message = {text, error};
    clearTimeout(this._clear);
    if (text && !error) this._clear = setTimeout(() => { this.message = {text: ''}; this.render(); }, 5000);
  }

  async act(work, done) {
    this.busy = true;
    this.render();
    try {
      await work();
      this.say(done);
      this.data = await this.call({type: 'access_manager/state'});
      this.editing = null;
      this.editingUser = null;
    } catch (err) {
      this.say(err.message || 'Something went wrong.', true);
    }
    this.busy = false;
    this.render();
  }

  roleName(id) {
    if (id === this.data.full_access) return HA_DEFAULT;
    return this.data.roles.find(role => role.id === id)?.name || (id === 'none' ? NO_GROUP : id);
  }

  // In no group at all; a role made before 0.21.5 can have the id 'none' too.
  inNoGroup(user) {
    return user.role === 'none' && !user.admin && !user.group_ids?.length;
  }

  members(roleId) {
    return this.data.users.filter(user => !user.admin && user.role === roleId && !this.inNoGroup(user));
  }

  // The rooms in which a role sees anything, counting a Hidden room with a visible device in it.
  visibleRooms(role) {
    const devices = this.data.devices || [], entities = this.data.entities || [];
    const own = (map, id) => (map || {})[id];
    return this.data.areas.filter(area => {
      const room = role.areas[area.id] || 'none';
      const levels = [...devices.filter(d => d.area_id === area.id).flatMap(d => {
        const device = own(role.devices, d.id) || room;
        const members = entities.filter(e => e.device_id === d.id);
        return members.length ? members.map(e => own(role.entities, e.entity_id) || device) : [device];
      }), ...entities.filter(e => !e.device_id && e.area_id === area.id).map(e => own(role.entities, e.entity_id) || room)];
      return (levels.length ? levels : [room]).some(level => level !== 'none');
    }).map(area => area.id);
  }

  // Short facts about a role, for the Users and Roles lists.
  summary(role, short = false) {
    const areaNames = Object.fromEntries(this.data.areas.map(area => [area.id, area.name]));
    const rooms = this.visibleRooms(role);
    // Count only sidebar pages; a saved list can also hold HA's internal routes.
    const pages = role.pages ? this.data.pages.filter(page => role.pages.includes(page.url_path)).length : this.data.pages.length;
    const facts = [
      {text: rooms.length ? rooms.map(id => areaNames[id] || id).join(', ') : 'No rooms'},
      {text: role.pages ? `${pages} of ${this.data.pages.length} pages` : 'All pages'},
    ];
    if (role.profile && !role.profile.includes('page')) facts.push({text: 'No profile page', off: true});
    if (role.default_duration) facts.push({text: `Access for ${durationText(role.default_duration)}`});
    if (role.local_only) facts.push({text: 'Local network only'});
    if (role.limits && Object.keys(role.limits).length) facts.push({text: 'Limits'});
    const others = (role.integrations?.length || 0) + (role.integrations_read?.length || 0);
    if (others) facts.push({text: plural(others, 'other integration')});
    if (role.actions?.length) facts.push({text: plural(role.actions.length, 'allowed action')});
    const off = FLAGS.filter(flag => !role[flag]).map(flag => SHORT[flag]);
    if (off.length) facts.push({text: short ? `${plural(off.length, 'feature')} off` : `Off: ${off.join(', ')}`, off: true});
    return facts.filter(Boolean);
  }

  render() {
    const user = this.editingUser;
    const editing = !!this.editing || !!user;
    const draft = this.editing;
    const title = user ? (user.id ? user.name || 'Edit user' : 'New user')
      : draft ? (draft.id ? draft.name || 'Edit role' : 'New role') : 'Access';
    const status = this.message.text ? el('div', {class: `status${this.message.error ? ' error' : ''}`, role: 'status'}, this.message.text) : null;
    // Untested Home Assistant version, or parts of HA that weren't found: shown on every page.
    const compat = this.data?.compat;
    const warning = compat && !compat.ok ? el('div', {class: 'notice', role: 'alert'},
      el('div', {class: 'title'}, 'Access may not work correctly on this Home Assistant version'),
      el('div', {class: 'sub'}, compat.message || `Home Assistant ${compat.ha_version}; tested on ${compat.tested.join(' and ')}.`)) : null;
    const body = !this.data ? null : user ? this.renderUserEditor() : editing ? this.renderEditor()
      : this.tab === 'users' ? this.renderUsers() : this.tab === 'history' ? this.renderHistory() : this.renderRoles();
    const wide = !!this.data && (user ? user.tab === 'access' : editing || this.tab === 'users');
    hideTip();
    // HA's header: the sidebar button (or Back in an editor), the title, Save, and the tabs.
    // The page and its scrolling area are kept, so redraws don't lose the scroll position.
    let save = null;
    if (editing) {
      save = button(this.busy ? 'Saving…' : 'Save', {disabled: user ? !this.canSaveUser() : !this.canSave(),
        onClick: () => user ? this.saveUser(user) : this.save(draft)});
      save.id = 'save';
    }
    const tabRow = editing ? this.editorTabs() : kitTabs({label: 'Access', value: this.tab,
      tabs: [{id: 'users', label: 'Users'}, {id: 'roles', label: 'Roles'}, {id: 'history', label: 'History'}],
      onChange: id => { this.tab = id; this.say(''); this.render(); this.scrollTop(); }});
    // The header holds the tabs (as on HA's dashboards), so an editor names what it edits here.
    const heading = editing ? el('h1', {class: 'edtitle'}, title) : null;
    const main = el('main', {class: wide ? '' : 'single'}, heading, warning, status, body);
    const opts = {title, hass: this._hass, narrow: !!this._narrow, back: editing ? () => this.close() : null,
      actions: save ? [save] : [], tabs: tabRow};
    if (!this._page) {
      if (!this._style) this._style = el('style', {}, css);
      this._page = page(opts, main);
      this.shadowRoot.append(this._style, this._page);
    } else {
      this._page.refresh(opts, main);
    }
  }

  // Back to the top of the page, after switching tabs or opening an editor.
  scrollTop() {
    this._page?.scrollToTop?.();
  }

  // Keep the header's Save button in step with the draft while typing (no redraw).
  updateSave() {
    const save = this.shadowRoot.querySelector?.('#save');
    if (save) save.disabled = this.editingUser ? !this.canSaveUser() : !this.canSave();
  }

  // Tabs of the open editor. Each shows a short count and a dot when it has unsaved changes.
  editorTabs() {
    const draft = this.editingUser || this.editing;
    const list = this.editingUser ? this.userTabs() : this.roleTabs();
    return kitTabs({label: 'Editor', value: draft.tab,
      tabs: list.map(([id, text, count, changed, need]) => ({id, badge: changed ? 'Changed' : false,
        label: count ? el('span', {}, text, el('span', {class: `tabcount${need ? ' need' : ''}`}, count)) : text})),
      onChange: id => { draft.tab = id; this.render(); this.scrollTop(); }});
  }

  roleTabs() {
    const draft = this.editing;
    const now = this.roleParts(draft), was = draft.savedParts || {};
    const shown = this.visibleRooms(draft).length;
    const pages = this.data.pages.filter(page => this.pageOn(draft, page.url_path)).length + (draft.profile.has('page') ? 1 : 0);
    const parts = draft.profile.has('page') ? PROFILE_PARTS.filter(part => draft.profile.has(part)).length : 0;
    const others = this.otherIntegrations(draft);
    const features = FLAGS.filter(flag => draft[flag]).length + parts + others.filter(item => this.integrationLevel(draft, item.domain) !== 'off').length;
    return [
      ['rooms', 'Rooms', `${shown}/${this.data.areas.length}`, now.rooms !== was.rooms],
      ['pages', 'Pages', `${pages}/${this.data.pages.length + 1}`, now.pages !== was.pages],
      ['features', 'Features', `${features}/${FLAGS.length + PROFILE_PARTS.length + others.length}`, now.features !== was.features],
      ['preview', 'Preview', '', false],
      ['settings', 'Settings', draft.name.trim() ? '' : 'name needed', now.settings !== was.settings, !draft.name.trim()],
    ];
  }

  userTabs() {
    const draft = this.editingUser;
    const now = this.userParts(draft), was = draft.savedParts || {};
    return [['account', 'Account', '', now.account !== was.account],
            ['access', 'Access', '', now.access !== was.access]];
  }

  haIcon(name, fallback = 'mdi:texture-box') {
    return icon(name || fallback);
  }

  // HA's card (through the kit) with its title, the explanation behind "?", `extra` beside the
  // title (an "All" checkbox) and `sub` for short facts that change (counts). Rows run edge to edge.
  section({title, help, extra, sub, class: cls} = {}, ...children) {
    return card({title, help, header: extra, class: ['flush', cls].filter(Boolean).join(' ')},
      sub ? el('div', {class: 'csub'}, sub) : null, ...children);
  }

  renderUsers() {
    const hiddenIds = new Set(this.data.hidden_users || []);
    const shared = this.data.shared || [];
    const sharedIds = new Set(shared.map(item => item.id));
    const inShared = user => sharedIds.has(user.belongs_to);
    const people = this.data.users.filter(user => !user.admin && !hiddenIds.has(user.id) && !inShared(user));
    const hidden = this.data.users.filter(user => !user.admin && hiddenIds.has(user.id));
    const admins = this.data.users.filter(user => user.admin);
    const avatar = user => this.avatar(user);
    const setHidden = (user, on) => this.act(() => this.call({type: 'access_manager/hide_user', user_id: user.id, hidden: on}),
      on ? `${user.name} moved to Hidden users. Their access is unchanged.` : `${user.name} is back in People.`);
    const personRow = user => {
      const isHidden = hiddenIds.has(user.id);
      // The row only names the role; it's changed in the user's editor (Access tab), where saving asks first.
      const sub = [user.role === 'mixed' ? 'In several groups' : this.inNoGroup(user) ? 'No access until you assign a role' : '', inShared(user) && !isHidden ? '' : this.belongsLine(user)].filter(Boolean).join(' · ');
      const label = isHidden ? `Show ${user.name} in People` : `Move ${user.name} to Hidden users`;
      const stop = event => event.stopPropagation();  // The hide button inside a row doesn't open the user.
      return el('div', {class: 'row person clickable', tabindex: '0', role: 'button', 'aria-label': `Edit ${user.name}`,
        onclick: () => this.editUser(user), onkeydown: e => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.editUser(user))},
        avatar(user),
        el('div', {class: 'grow'},
          el('div', {class: 'title'}, user.name),
          sub ? el('div', {class: 'sub'}, sub) : null,
          this.userChips(user)),
        iconButton({path: isHidden ? ICONS.eye : ICONS.eyeOff, label, disabled: this.busy,
          onClick: e => { stop(e); setHidden(user, !isHidden); }}),
        el('span', {class: 'badge'}, user.role === 'mixed' ? 'Several groups' : this.inNoGroup(user) ? NO_GROUP : this.roleName(user.role)),
        svg(ICONS.chevron, 'chev'));
    };
    const open = this.hiddenOpen;
    const toggle = () => { this.hiddenOpen = !this.hiddenOpen; this.render(); };
    const ending = this.endingNotice();
    return [
      this.noGroupNotice(),
      this.temporaryNotice(),
      el('div', {class: 'listhead end'},
        button('New user', {icon: ICONS.plus, onClick: () => this.editUser(null)})),
      el('div', {class: 'cols'}, el('div', {class: 'colw'},
      this.section({title: 'People'},
        people.length ? people.map(personRow) : el('div', {class: 'empty'},
          hidden.length ? 'Everyone is in Hidden users.' : shared.length ? 'Everyone else is a shared login.' : 'No non-admin users yet. Add one with New user.')),
      // Each shared person (kiosks, wall tablets) with its logins; administrators stay under Administrators.
      shared.map(item => {
        const members = this.data.users.filter(user => user.belongs_to === item.id && !user.admin && !hiddenIds.has(user.id));
        return members.length ? this.section({title: item.name, sub: plural(members.length, 'shared login', 'shared logins'),
          help: 'A shared person: logins the whole household uses, such as kiosks and wall tablets. They count as one, with no person of their own in Settings → People, so presence cards don’t list them.'},
          members.map(personRow)) : null;
      }),
      hidden.length ? this.section({},
        el('div', {class: 'row clickable', role: 'button', tabindex: '0', 'aria-expanded': String(!!open), onclick: toggle,
          onkeydown: e => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle())},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled(`Hidden users (${hidden.length})`, 'Accounts you moved out of the way, such as add-on users. Their access stays the same.'))),
          svg(open ? ICONS.up : ICONS.down, 'chev')),
        open ? hidden.map(personRow) : null) : null),
      el('div', {class: 'colw'}, ending,
      admins.length ? this.section({title: 'Administrators', help: 'Full access to everything, including settings.'},
        admins.map(user => el('div', {class: 'row clickable nowrap', tabindex: '0', role: 'button', 'aria-label': `Edit ${user.name}`,
          onclick: () => this.editUser(user), onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.editUser(user))},
          avatar(user),
          el('div', {class: 'grow'}, el('div', {class: 'title'}, user.self ? `${user.name} (you)` : user.name),
            this.belongsLine(user) ? el('div', {class: 'sub'}, this.belongsLine(user)) : null, this.userChips(user)),
          el('span', {class: 'badge'}, user.owner ? 'Owner' : 'Administrator'), svg(ICONS.chevron, 'chev')))) : null)),
    ];
  }

  // Under a name: whose other login this is. Shared logins are listed under their shared person instead.
  belongsLine(user) {
    return user.belongs_to?.startsWith('person:') ? `Another login of ${user.belongs_name}`
      : user.belongs_to?.startsWith('shared:') ? `Shared: ${user.belongs_name}` : '';
  }

  // The Person choices for a user: their own, another HA person, a shared person, or a new shared one.
  personOptions(draft) {
    const persons = (this.data.persons || []).filter(person => !draft.id || person.user_id !== draft.id);
    return [
      {value: '', label: 'Their own person', sub: 'Listed on its own in Settings → People and presence cards'},
      ...persons.map(person => ({value: `person:${person.id}`, label: person.name, sub: `Another login of ${person.name}`})),
      ...(this.data.shared || []).map(item => ({value: item.id, label: item.name, sub: 'Shared person'})),
      {value: 'shared:new', label: 'New shared person…', sub: 'For logins the household shares, such as kiosks'},
    ];
  }

  // Users in no group: HA gives them no entity access, so Access treats them as a role with no grants.
  noGroupNotice() {
    const people = this.data.users.filter(user => this.inNoGroup(user));
    if (!people.length) return null;
    return el('div', {class: 'notice', role: 'status'},
      el('div', {class: 'title'}, `${plural(people.length, 'user', 'users')} in no group, with no access`),
      el('div', {class: 'sub'}, 'They can’t see or control anything until they have a role.'),
      people.map(user => el('div', {class: 'row nowrap'}, el('div', {class: 'grow'}, el('div', {class: 'title'}, user.name)),
        button('Assign a role', {onClick: () => { this.editUser(user); this.editingUser.tab = 'access'; this.render(); }}))));
  }

  // People still signing in with a password set in Access (also listed in HA's Repairs).
  temporaryNotice() {
    const people = this.data.users.filter(user => user.temporary_password);
    if (!people.length) return null;
    return el('div', {class: 'notice', role: 'status'},
      el('div', {class: 'title'}, this.labelled(`${plural(people.length, 'person', 'people')} still ${people.length === 1 ? 'uses' : 'use'} a temporary password`, 'Anyone who saw it can sign in as them. Open a person to reset it, or ask them to choose their own.', 'temporary passwords')),
      el('div', {class: 'sub'}, people.map(user => user.name).join(', ')));
  }

  // The user's picture from their person (Settings → People), or their initial.
  avatar(user, big = false, picture = user?.picture) {
    return el('div', {class: `avatar${big ? ' big' : ''}`, 'aria-hidden': 'true'},
      picture ? el('img', {src: picture, alt: ''}) : (user?.name || '?').trim().charAt(0).toUpperCase());
  }

  // Under a name: login and local-only as text, and at most one chip for when they can sign in.
  userChips(user) {
    const line = [user.username || 'No login', user.local_only ? 'Local network only' : null].filter(Boolean).join(' · ');
    const temp = user.temporary_password ? el('span', {class: 'chip off'}, 'Temporary password') : null;
    const chip = user.status === 'disabled' ? {text: 'Can’t sign in', bad: true}
      : user.status === 'expired' ? {text: `Ended ${when(user.ends_at)}`, bad: true}
      : user.status === 'scheduled' ? {text: `From ${when(user.starts_at)}`}
      : user.ends_at ? {text: `Until ${when(user.ends_at)}`, on: true} : null;
    return el('div', {class: 'sub chipline'}, el('span', {}, line),
      chip ? el('span', {class: `chip${chip.bad ? ' bad' : ''}${chip.on ? ' on' : ''}`}, chip.text) : null, temp);
  }

  editUser(user) {
    this.say('');
    const full = this.data.full_access;
    this.editingUser = user
      ? {id: user.id, name: user.name, username: user.username || '', hadLogin: Boolean(user.username),
         password: '', changePassword: false, require: !!user.must_change_password, admin: user.admin, owner: user.owner,
         self: user.self, local_only: user.local_only, enabled: user.enabled, mixed: user.role === 'mixed', noGroup: this.inNoGroup(user),
         role: user.admin || user.role === 'mixed' ? full : this.inNoGroup(user) ? '' : user.role,
         starts: toLocalInput(user.starts_at), ends: toLocalInput(user.ends_at), temporary: !!user.temporary_password,
         person_id: user.person_id, person_trackers: user.person_trackers || 0,
         picture: user.belongs_to ? null : user.picture || null,  // Another login shows its person's picture: not theirs to change.
         belongs: user.belongs_to || '', sharedName: this.sharedName(user.belongs_to), original: user, tab: 'account'}
      : {id: null, name: '', username: '', hadLogin: false, password: randomPassword(), changePassword: true, require: true,
         admin: false, owner: false, self: false, local_only: false, enabled: true, mixed: false, noGroup: false, role: this.defaultRole(),
         starts: '', ends: '', person_id: null, picture: null, belongs: '', sharedName: '', original: null, tab: 'account'};
    const draft = this.editingUser;
    const startHours = !user && this.data.roles.find(role => role.id === draft.role)?.default_duration;
    if (startHours) this.applyDuration(draft, startHours);
    draft.saved = this.userSnapshot(draft);
    draft.savedParts = this.userParts(draft);
    this.render();
    this.scrollTop();
  }

  userParts(draft) {
    return {
      account: JSON.stringify([draft.name.trim(), draft.username.trim(), draft.changePassword ? [draft.password, draft.require] : null, draft.picture,
        draft.belongs, draft.belongs.startsWith('shared:') ? draft.sharedName.trim() : '']),
      access: JSON.stringify([draft.admin, draft.local_only, draft.enabled, draft.role, draft.starts, draft.ends]),
    };
  }

  userSnapshot(draft) {
    return JSON.stringify(this.userParts(draft));
  }

  userDirty() {
    return !!this.editingUser && this.userSnapshot(this.editingUser) !== this.editingUser.saved;
  }

  canSaveUser() {
    const draft = this.editingUser;
    return !!draft && !this.busy && !!draft.name.trim() && (!!draft.id || !!draft.username.trim()) &&
      (!draft.changePassword || draft.password.length >= 8) && (this.userDirty() || !draft.id) &&
      (!draft.belongs.startsWith('shared:') || !!draft.sharedName.trim());
  }

  sharedName(id) {
    return (this.data.shared || []).find(item => item.id === id)?.name || '';
  }

  applyDuration(draft, hours) {
    if (!hours) { draft.ends = ''; return; }
    const start = draft.starts ? new Date(draft.starts) : new Date();
    draft.ends = toLocalInput(new Date(start.getTime() + hours * 3600e3).toISOString());
  }

  renderUserEditor() {
    const draft = this.editingUser;
    const locked = draft.owner || draft.self;  // The owner and yourself can't be locked out from here.
    const refresh = () => this.render();
    const updateSave = () => this.updateSave();
    const field = (label, key, opts = {}) => textField({label, value: draft[key], ...opts,
      onInput: value => { draft[key] = value; updateSave(); }});
    const roleOf = id => this.data.roles.find(role => role.id === id);
    const roleDefault = draft.admin ? null : roleOf(draft.role)?.default_duration;
    const byRole = !draft.admin && !!roleOf(draft.role)?.local_only;  // The role requires Local network only.

    // Password: Access sets a temporary one, shows it once after saving, and never keeps it.
    let password;
    const askNew = this.toggleRow('Ask for a new password at first sign-in', draft.self ? 'Not for your own account' : null,
      draft.require && !draft.self, on => { draft.require = on; updateSave(); refresh(); }, draft.self, false, '', null,
      'Their HA app asks them to choose their own password before going on.');
    if (draft.changePassword) {
      const short = () => !!draft.password && draft.password.length < 8;
      const warn = el('div', {class: 'sub warn', style: `margin-top:6px${short() ? '' : ';display:none'}`}, 'Use at least 8 characters.');
      password = [el('div', {class: 'fields'}, el('div', {},
        el('div', {class: 'fieldlabel'}, this.labelled(draft.id ? 'New password' : 'Password', 'Shown once after saving, so you can send it. Access doesn’t keep it.')),
        el('div', {class: 'pw'},
          // Administrators' passwords are typed hidden; a member's temporary one is shown, to send it.
          textField({type: draft.admin ? 'password' : 'text', value: draft.password, autocomplete: 'new-password',
            ariaLabel: draft.id ? 'New password' : 'Password', class: draft.admin ? '' : 'secret',
            onInput: value => { draft.password = value; warn.style.display = short() ? '' : 'none'; updateSave(); }}),
          button('Generate', {appearance: 'outlined', onClick: () => { draft.password = randomPassword(); refresh(); }}),
          draft.id ? button('Cancel', {appearance: 'plain', onClick: () => { draft.changePassword = false; draft.password = ''; refresh(); }}) : null),
        warn)),
        askNew];
    } else {
      const state = !draft.hadLogin ? 'No login yet'
        : draft.temporary ? (draft.require ? 'Temporary: they’ll be asked to change it' : 'Temporary: not changed yet')
        : 'Set by them, or outside Access';
      password = el('div', {class: 'row'},
        el('div', {class: 'grow'}, el('div', {class: 'sub'}, 'Password'),
          el('div', {class: `title${draft.temporary ? ' warn-text' : ''}`}, state)),
        button(draft.hadLogin ? 'Reset password' : 'Set password', {appearance: 'outlined', onClick: () => {
          draft.changePassword = true; draft.password = randomPassword(); draft.require = !draft.admin && !draft.self; refresh(); }}),
        draft.id && !draft.admin && !locked && draft.original?.enabled !== false && !this.userDirty()
          ? tooltip(button('Sign-in QR', {appearance: 'outlined', onClick: () => this.signIn({id: draft.id, name: draft.name.trim()})}),
            'A one-time code that signs their phone’s browser in') : null);
    }

    const status = !draft.enabled ? 'Off: they can’t sign in.'
      : draft.ends && new Date(draft.ends) <= new Date() ? 'Ended: they can’t sign in until you move the end date.'
      : draft.starts && new Date(draft.starts) > new Date() ? `They can sign in from ${when(fromLocalInput(draft.starts))}${draft.ends ? ` until ${when(fromLocalInput(draft.ends))}` : ''}.`
      : draft.ends ? `They can sign in until ${when(fromLocalInput(draft.ends))}, then are signed out everywhere.` : 'No time limit.';
    const dateField = (label, key, empty) =>
      this.datePicker(draft[key], value => { draft[key] = value; refresh(); }, {label, empty, disabled: locked});
    const quick = [[0, 'No end'], ...(roleDefault ? [[roleDefault, `Role default (${durationText(roleDefault)})`]] : []),
      [24, '1 day'], [168, '1 week'], [720, '30 days']];
    const roles = [{id: this.data.full_access, name: HA_DEFAULT}, ...this.data.roles];

    if (draft.tab === 'access') return [el('div', {class: 'cols'}, el('div', {class: 'colw'},
      this.section({title: 'Role and permissions'},
        draft.admin ? null : el('div', {class: 'fields'}, el('div', {},
          el('div', {class: 'fieldlabel'}, 'Role'),
          this.dropdown(draft.role, roles.map(option => ({value: option.id, label: option.name,
            sub: option.default_duration ? `Default access: ${durationText(option.default_duration)}` : null})), value => {
            draft.role = value; draft.mixed = false; draft.noGroup = false;
            const hours = roleOf(draft.role)?.default_duration;
            if (hours && !locked) this.applyDuration(draft, hours);
            refresh();
          }, {label: 'Role'}),
          draft.noGroup ? el('div', {class: 'sub', style: 'margin-top:6px'}, this.labelled(NO_GROUP, 'Pick a role to give them access.')) : null,
          draft.mixed ? el('div', {class: 'sub', style: 'margin-top:6px'}, this.labelled('In several groups now', 'Saving gives them only the role picked here.')) : null)),
        this.toggleRow('Administrator', locked ? 'Can’t be changed for the owner or yourself' : null,
          draft.admin, on => { draft.admin = on; if (on && draft.changePassword) draft.password = ''; refresh(); }, locked,
          false, '', null, 'Full access to everything, including settings.'),
        byRole ? this.toggleRow('Local network only', `Set by the ${this.roleName(draft.role)} role`, true, () => {}, true)
          : this.toggleRow('Local network only', null, draft.local_only,
            on => { draft.local_only = on; refresh(); }, draft.owner, false, '', null, 'They can only sign in from your home network.'))),
      el('div', {class: 'colw'}, this.section({title: 'When they can sign in', help: 'Outside these dates they’re turned off and signed out everywhere.'},
        this.toggleRow('Can sign in', locked ? 'The owner and you are always on' : null,
          draft.enabled, on => { draft.enabled = on; refresh(); }, locked),
        el('div', {class: 'fields dates'}, dateField('From', 'starts', 'Empty: from now'), dateField('Until', 'ends', 'Empty: no end')),
        locked ? null : el('div', {class: 'quick'}, quick.map(([hours, text]) =>
          button(text, {appearance: 'plain', size: 'small', onClick: () => { this.applyDuration(draft, hours); refresh(); }}))),
        el('div', {class: 'row'}, el('div', {class: 'sub'}, status)))))];

    const own = !draft.belongs;
    const shared = draft.belongs.startsWith('shared:');
    const personSection = this.section({title: 'Person', help: 'Several logins can be one person, such as your own and a kiosk you sign in to. A login that belongs to another person, or to a shared person, has no person of its own in Settings → People, so presence cards list everyone once. What they can see and do still comes from their role.'},
      el('div', {class: 'fields'}, el('div', {},
        el('div', {class: 'fieldlabel'}, 'Belongs to'),
        this.dropdown(draft.belongs, this.personOptions(draft), value => {
          draft.belongs = value;
          draft.sharedName = value === 'shared:new' ? '' : this.sharedName(value);
          refresh();
        }, {label: 'Belongs to'})),
        shared ? field(draft.belongs === 'shared:new' ? 'Shared person’s name' : 'Shared person’s name (renames it for every login)',
          'sharedName', {maxlength: 60, autocomplete: 'off', placeholder: 'For example: Home'}) : null),
      !own && draft.person_id ? el('div', {class: 'row'}, el('div', {class: 'sub warn'},
        `Saving removes ${draft.name.trim() || 'this login'}’s own person from Settings → People${draft.person_trackers
          ? `, and its ${plural(draft.person_trackers, 'phone or tracker', 'phones or trackers')} stop counting for presence` : ''}.`)) : null);

    return [
      this.section({title: 'Login'},
        // HA's own picture upload, as in Settings → People: HA stores the picture and crops it round.
        !own ? null : el('div', {class: 'picture'},
          pictureUpload({value: draft.picture, label: 'Picture', hass: this._hass, onChange: url => { draft.picture = url; refresh(); }}),
          this.help(draft.person_id || !draft.id ? 'Shown in the sidebar, on their profile and in Activity.'
            : 'Shown in the sidebar, on their profile and in Activity. Saving a picture also adds them to Settings → People.', 'the picture')),
        el('div', {class: 'fields'},
          field('Display name', 'name', {maxlength: 60, autocomplete: 'off', placeholder: 'For example: Ana'}),
          field('Username', 'username', {maxlength: 64, autocomplete: 'off', placeholder: 'Lowercase, no spaces'})),
        password),
      personSection,

      draft.id && !locked ? this.section({}, el('div', {class: 'danger-zone'},
        el('div', {class: 'grow'}, el('div', {class: 'title'}, 'Delete user')),
        button('Delete', {appearance: 'outlined', variant: 'danger', icon: ICONS.delete, disabled: this.busy, onClick: () => this.removeUser(draft)}))) : null,
    ];
  }

  // Changes worth a second look before saving: what someone can reach or how they sign in.
  riskyChanges(draft) {
    const was = draft.original;
    const name = draft.name.trim() || 'This user';
    if (!was) return draft.admin ? [`${name} will be an administrator: full access, including settings`] : [];
    const changes = [];
    if (draft.admin && !was.admin) changes.push('Becomes an administrator: full access to everything, including settings');
    if (!draft.admin && was.admin) changes.push(`Stops being an administrator; gets ${this.roleName(draft.role)}`);
    if (!draft.admin && !was.admin && draft.role !== was.role && !(was.role === 'mixed' && draft.mixed) && !(draft.noGroup && !draft.role))
      changes.push(`Role: ${was.role === 'mixed' ? 'several groups' : this.roleName(was.role)} → ${this.roleName(draft.role)}`);
    if (!draft.enabled && was.enabled) changes.push('Can’t sign in any more and is signed out everywhere');
    if (draft.ends && draft.ends !== toLocalInput(was.ends_at) && new Date(draft.ends) <= new Date())
      changes.push('The end date is in the past: they are signed out now');
    if (draft.changePassword && draft.password && draft.hadLogin) changes.push('New password: the old one stops working');
    const username = draft.username.trim().toLowerCase();
    if (username && draft.hadLogin && username !== (was.username || '').toLowerCase())
      changes.push(`Username: ${was.username} → ${username}`);
    const byRole = !draft.admin && !!this.data.roles.find(role => role.id === draft.role)?.local_only;
    if ((draft.local_only || byRole) && !was.local_only) changes.push(`Can only sign in from the home network${byRole ? ' (set by the role)' : ''}`);
    if (draft.belongs && draft.belongs !== (was.belongs_to || '') && draft.person_id)
      changes.push(`Their own person is removed from Settings → People${draft.person_trackers ? ', with its phones and trackers' : ''}; presence cards stop listing them`);
    return changes;
  }

  async saveUser(draft) {
    // Saving always sets one group: never give a user in no group HA Default by leaving the role empty.
    if (!draft.admin && draft.noGroup && !draft.role) { this.say('Pick a role for this user first.', true); this.render(); return; }
    const changes = this.riskyChanges(draft);
    if (changes.length && !await this.ask({title: `Save changes to ${draft.name.trim()}?`,
      text: 'These apply right away:', items: changes, confirm: 'Save'})) return;
    const payload = {type: 'access_manager/save_user', user_id: draft.id, name: draft.name.trim(),
      username: draft.username.trim() || null, admin: draft.admin, local_only: draft.local_only,
      enabled: draft.enabled, role_id: draft.role, starts_at: fromLocalInput(draft.starts), ends_at: fromLocalInput(draft.ends)};
    payload.belongs_to = draft.belongs || null;
    if (draft.belongs === 'shared:new') payload.shared_name = draft.sharedName.trim();
    const rename = draft.belongs.startsWith('shared:') && draft.belongs !== 'shared:new' &&
      draft.sharedName.trim() !== this.sharedName(draft.belongs) ? draft.sharedName.trim() : null;
    const newPassword = draft.changePassword && draft.password ? draft.password : null;
    if (newPassword) payload.password = newPassword;
    payload.require_change = !!newPassword && draft.require && !draft.self;
    await this.act(async () => {
      if (rename) await this.call({type: 'access_manager/rename_shared', shared_id: draft.belongs, name: rename});
      const {user_id: userId} = await this.call(payload);
      await this.syncPerson(draft, userId);
    }, `Saved ${draft.name.trim()}.`);
    // The only time this password is shown: Access doesn't keep it.
    if (newPassword && !this.message.error && !draft.self && !draft.admin && draft.enabled) {
      const saved = this.data.users.find(user => user.username === (payload.username || '').toLowerCase()) || {id: draft.id};
      await this.signIn({id: saved.id, name: draft.name.trim()}, newPassword);
    } else if (newPassword && !this.message.error && !draft.self) {
      await this.ask({title: `Send ${draft.name.trim()} their password`,
        text: payload.require_change ? 'They’ll choose their own when they first sign in. This is the only time it’s shown.'
          : 'This is the only time it’s shown.',
        secret: newPassword, confirm: 'Done', cancel: false});
    }
  }

  // The picture lives on the user's person, as in Settings → People. New users get a person
  // like HA's own "Add person" does; existing users get one only when a picture is added.
  // A login that belongs to another person or a shared one has none of its own; one moved back
  // to their own person gets one again.
  async syncPerson(draft, userId) {
    if (draft.belongs) return;
    const changed = draft.picture !== (draft.original?.picture || null);
    if (draft.person_id) {
      if (changed) await this.call({type: 'person/update', person_id: draft.person_id, picture: draft.picture});
    } else if (!draft.id || draft.picture || draft.original?.belongs_to) {
      await this.call({type: 'person/create', name: draft.name.trim(), user_id: userId, picture: draft.picture});
    }
  }

  async removeUser(draft) {
    // A person can hold phones and presence history: offered ticked only when it has none.
    const trackers = draft.person_trackers || 0;
    const check = draft.person_id ? {checked: trackers === 0, label: `Also delete ${draft.name}’s person`,
      sub: trackers ? `It has ${plural(trackers, 'phone or tracker', 'phones or trackers')}; their presence history goes too.`
        : 'Nothing else uses it: no phones or trackers.'} : null;
    if (!await this.ask({title: `Delete ${draft.name}?`,
      text: 'Their user and login are removed and can’t be restored.',
      confirm: 'Delete', danger: true, check})) return;
    const withPerson = !!check?.checked;
    this.act(async () => {
      await this.call({type: 'access_manager/delete_user', user_id: draft.id});
      if (withPerson) await this.call({type: 'person/delete', person_id: draft.person_id});
    }, `Deleted ${draft.name}${withPerson ? ' and their person' : ''}.`);
  }

  // HA Default in the Roles list: who has it, and why it can't be opened.
  builtInRow() {
    const users = this.members(this.data.full_access);
    return el('div', {class: 'row builtin', 'aria-label': `${HA_DEFAULT} (built in, read-only)`},
      el('div', {class: 'grow'}, el('div', {class: 'title'}, HA_DEFAULT),
        el('div', {class: 'sub'}, 'Everything except settings')),
      users.length ? el('span', {class: 'badge'}, plural(users.length, 'person', 'people')) : null,
      this.defaultRole() === this.data.full_access ? el('span', {class: 'badge on'}, 'Default') : null,
      el('span', {class: 'badge'}, 'Read-only'));
  }

  async setDefaultRole(roleId) {
    if (roleId === this.defaultRole()) return;
    this.act(() => this.call({type: 'access_manager/set_default_role', role_id: roleId}),
      `New users now get ${this.roleName(roleId)}.`);
  }

  defaultRole() {
    return this.data.default_role || this.data.full_access;
  }

  renderRoles() {
    const options = [{value: this.data.full_access, label: HA_DEFAULT},
      ...this.data.roles.filter(role => role.editable).map(role => ({value: role.id, label: role.name}))];
    return [
      el('div', {class: 'listhead end'},
        button('New role', {icon: ICONS.plus, onClick: () => this.edit(null)})),
      this.section({},
        el('div', {class: 'row'},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled('New users get', 'The role for users added here or in Settings → People. Administrators keep full access.'))),
          this.dropdown(this.defaultRole(), options, roleId => this.setDefaultRole(roleId),
            {label: 'Role for new users', disabled: this.busy}))),
      this.section({},
        this.builtInRow(),
        this.data.roles.map(role => {
          const users = this.members(role.id);
          const facts = this.summary(role, true);
          return el('div', {class: 'row clickable', tabindex: '0', role: 'button', 'aria-label': `Edit ${role.name}`,
            onclick: () => this.edit(role), onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.edit(role))},
            el('div', {class: 'grow'},
              el('div', {class: 'title'}, role.name, role.editable ? null : el('span', {class: 'chip off', style: 'margin-left:8px'}, 'Custom rules')),
              el('div', {class: 'sub roleline'}, facts.map((fact, i) => [i ? ' · ' : null,
                fact.off ? el('span', {class: 'off'}, fact.text) : fact.text]))),
            users.length ? tooltip(el('span', {class: 'badge'}, plural(users.length, 'person', 'people')), users.map(u => u.name).join(', ')) : null,
            this.defaultRole() === role.id ? tooltip(el('span', {class: 'badge on'}, 'Default'), 'New users get this role') : null,
            svg(ICONS.chevron, 'chev'));
        }),
        this.data.roles.length ? null : el('div', {class: 'empty'}, 'No roles yet. Create one to limit what a person sees.')),
      this.renderRemove(),
    ];
  }

  // Remove Access Manager cleanly: members leave their roles for the group picked here first,
  // since Home Assistant has no screen to change a role left behind.
  renderRemove() {
    const choice = this.removeChoice || 'off';
    return this.section({title: 'Remove Access Manager',
      sub: 'Everyone with a role leaves it, the roles and Access’s settings and history are deleted, and the integration is removed. Removing it from Settings → Devices & services instead keeps every role in force.'},
      el('div', {class: 'row'},
        el('div', {class: 'grow'}, el('div', {class: 'title'}, 'People with a role get')),
        this.dropdown(choice, REMOVE_CHOICES, value => { this.removeChoice = value; this.render(); },
          {label: 'What people with a role get', disabled: this.busy})),
      el('div', {class: 'danger-zone'},
        el('div', {class: 'grow'}, el('div', {class: 'sub'}, REMOVE_CHOICES.find(item => item.value === choice).sub)),
        button('Remove Access Manager', {appearance: 'outlined', variant: 'danger', icon: ICONS.delete, disabled: this.busy,
          onClick: () => this.uninstall(choice)})));
  }

  async uninstall(choice) {
    const people = this.data.users.filter(user => this.data.roles.some(role => (user.group_ids || [user.role]).includes(role.id)));
    const picked = REMOVE_CHOICES.find(item => item.value === choice);
    if (!await this.ask({title: 'Remove Access Manager?',
      text: `${people.length ? `These people leave their role and ${picked.then}:` : 'Nobody has a role now.'} Roles, settings and history are deleted. This can’t be undone.`,
      items: people.map(user => user.name), confirm: 'Remove', danger: true})) return;
    this.busy = true;
    this.render();
    try {
      await this.call({type: 'access_manager/uninstall', members: choice});
    } catch (err) {
      this.busy = false;
      this.say(err.message || 'Something went wrong.', true);
      return;
    }
    await this.ask({title: 'Access Manager was removed', text: 'Its files stay in custom_components until you delete them or remove it in the Marketplace.', confirm: 'OK', cancel: false});
    window.location.assign('/');
  }

  edit(role) {
    this.say('');
    this.editing = role
      ? {id: role.id, name: role.name, areas: {...role.areas}, devices: {...(role.devices || {})}, entities: {...role.entities}, editable: role.editable, deviceQuery: '',
         pages: new Set(role.pages ?? this.data.pages.map(page => page.url_path)),
         profile: new Set(role.profile ?? ['page', ...PROFILE_PARTS]), integrations: new Set(role.integrations || []),
         integrationsRead: new Set(role.integrations_read || []), actions: new Set(role.actions || []), actionQuery: '',
         ...Object.fromEntries(FLAGS.map(flag => [flag, role[flag] !== false]))}
      : {id: null, name: '', areas: {}, devices: {}, entities: {}, editable: true, deviceQuery: '',
         pages: new Set(), profile: new Set(NEW_ROLE_PROFILE), integrations: new Set(), integrationsRead: new Set(), actions: new Set(), actionQuery: '', ...Object.fromEntries(FLAGS.map(flag => [flag, NEW_ROLE_FLAGS.includes(flag)]))};
    this.editing.limits = limitDraft(role?.limits, this.tempUnit());
    // Default access duration as a count and unit, e.g. 72 h -> 3 days.
    const hours = role?.default_duration;
    const unit = hours ? [...DURATION_UNITS].reverse().find(([, , size]) => hours % size === 0) : null;
    Object.assign(this.editing, {durationUnit: unit ? unit[0] : 'none', durationCount: unit ? String(hours / unit[2]) : '1',
      tab: role ? 'rooms' : 'settings', pageQuery: '', openRooms: new Set(), openDevices: new Set(),
      local_only: role?.local_only === true});
    this.editing.saved = this.snapshot(this.editing);
    this.editing.savedParts = this.roleParts(this.editing);
    this.render();
    this.scrollTop();
  }

  // What each editor tab holds, for its change dot; together they are the role's snapshot.
  roleParts(draft) {
    const levels = map => Object.entries(map).filter(([, level]) => level !== 'none').sort();
    const all = map => Object.entries(map).sort();  // Device and entity settings: Hidden counts too.
    return {
      rooms: JSON.stringify([levels(draft.areas), all(draft.devices), all(draft.entities)]),
      pages: JSON.stringify([this.data.pages.filter(page => draft.pages.has(page.url_path)).map(page => page.url_path),
        draft.profile.has('page')]),
      features: JSON.stringify([FLAGS.map(flag => draft[flag]), PROFILE_PARTS.filter(part => draft.profile.has(part)),
        limitValues(draft.limits), [...draft.integrations].sort(), [...draft.integrationsRead].sort(), [...draft.actions].sort()]),
      settings: JSON.stringify([draft.name.trim(), this.durationHours(draft), !!draft.local_only]),
    };
  }

  // The profile parts to save, in a fixed order.
  profileOf(draft) {
    return ['page', ...PROFILE_PARTS].filter(part => draft.profile.has(part));
  }

  snapshot(draft) {
    return JSON.stringify(this.roleParts(draft));
  }

  // The role's default access duration in hours; null = no limit, NaN = not a valid entry.
  durationHours(draft) {
    if (draft.durationUnit === 'none') return null;
    const count = Number(draft.durationCount);
    const size = DURATION_UNITS.find(([id]) => id === draft.durationUnit)[2];
    return Number.isInteger(count) && count >= 1 && count * size <= 24 * 366 ? count * size : NaN;
  }

  dirty() {
    return !!this.editing && this.snapshot(this.editing) !== this.editing.saved;
  }

  canSave() {
    const draft = this.editing;
    return !!draft && draft.editable && !!draft.name.trim() && !this.busy && !Number.isNaN(this.durationHours(draft)) &&
      !limitError(draft.limits) &&
      (this.dirty() || !draft.id);
  }

  async close() {
    const discard = what => this.ask({title: `Discard your changes to this ${what}?`, confirm: 'Discard', danger: true});
    if (this.editingUser) {
      if (this.userDirty() && !await discard('user')) return;
      this.editingUser = null;
      this.say('');
      this.render();
      return;
    }
    if (this.dirty() && !await discard('role')) return;
    this.editing = null;
    this.say('');
    this.render();
  }

  // Page switches and their data: a History/Activity page can't work without its device data,
  // so turning the page on also turns the data on, and data off shows the page as off.
  pageOn(draft, url) {
    const needs = DATA_FOR_PAGE[url];
    return draft.pages.has(url) && (!needs || draft[needs]);
  }

  setPage(draft, url, on) {
    if (on) {
      draft.pages.add(url);
      if (DATA_FOR_PAGE[url]) draft[DATA_FOR_PAGE[url]] = true;
    } else {
      draft.pages.delete(url);
    }
  }

  // A copy of the role being edited (with any unsaved changes), as a new unsaved role.
  duplicate(draft) {
    const base = draft.name.trim().replace(/ \(\d+\)$/, '') || 'Role';
    const taken = new Set(this.data.roles.map(role => role.name.toLowerCase()));
    let number = 1;
    while (taken.has(`${base} (${number})`.toLowerCase())) number += 1;
    this.editing = {...draft, id: null, name: `${base} (${number})`.slice(0, 40), editable: true,
      areas: {...draft.areas}, devices: {...draft.devices}, entities: {...draft.entities}, pages: new Set(draft.pages),
      profile: new Set(draft.profile), integrations: new Set(draft.integrations), integrationsRead: new Set(draft.integrationsRead), actions: new Set(draft.actions), actionQuery: '', limits: JSON.parse(JSON.stringify(draft.limits)), preview: null,
      tab: 'settings', openRooms: new Set(draft.openRooms), openDevices: new Set(draft.openDevices), saved: '', savedParts: {}};
    this.say(`Copied from ${draft.name.trim()}. Change what you need, then save.`);
    this.render();
    this.scrollTop();
  }

  renderEditor() {
    const draft = this.editing;
    const refresh = () => this.render();
    const devices = this.data.devices || [];
    const deviceById = Object.fromEntries(devices.map(d => [d.id, d]));
    const areaName = Object.fromEntries(this.data.areas.map(a => [a.id, a.name]));
    const entitiesOf = id => this.data.entities.filter(e => e.device_id === id);
    const devicesIn = areaId => devices.filter(d => (d.area_id || null) === areaId);
    const looseIn = areaId => this.data.entities.filter(e => !e.device_id && (e.area_id || null) === areaId);
    const roomLevel = areaId => (areaId && draft.areas[areaId]) || 'none';
    // What a device or entity gets from above when it has no level of its own.
    const deviceFallback = d => roomLevel(d.area_id);
    const entityFallback = e => (e.device_id && draft.devices[e.device_id]) || roomLevel(e.area_id);
    const deviceLevel = d => draft.devices[d.id] || deviceFallback(d);
    const entityLevel = e => draft.entities[e.entity_id] || entityFallback(e);
    // Every button sums up what's below it: solid only when all of it has that level, else the
    // highest level below, dashed and marked "some". Entities (and devices with no entities)
    // are the bottom, so their buttons are always solid.
    const RANK = {none: 0, read: 1, control: 2};
    const NAMES = {none: 'Hidden', read: 'See', control: 'Control'};
    const leavesOfDevice = d => {
      const members = entitiesOf(d.id);
      return members.length ? members.map(e => ({name: members.length > 1 ? `${d.name} › ${e.name}` : d.name, level: entityLevel(e)}))
        : [{name: d.name, level: deviceLevel(d)}];
    };
    const leavesOf = areaIds => areaIds.flatMap(areaId => [...devicesIn(areaId).flatMap(leavesOfDevice),
      ...looseIn(areaId).map(e => ({name: e.name, level: entityLevel(e)}))]);
    const summary = (leaves, fallback) => {
      const kinds = [...new Set(leaves.map(leaf => leaf.level))];
      if (kinds.length <= 1) return {value: kinds[0] || fallback, some: false};
      return {value: kinds.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)), some: true};
    };
    // Setting a level sets everything below it. Own settings that match what would be inherited
    // are dropped, so the saved role stays small.
    const setEntity = (e, level) => {
      if (level === entityFallback(e)) delete draft.entities[e.entity_id]; else draft.entities[e.entity_id] = level;
    };
    const setDevice = (d, level) => {
      if (level === deviceFallback(d)) delete draft.devices[d.id]; else draft.devices[d.id] = level;
      entitiesOf(d.id).forEach(e => { delete draft.entities[e.entity_id]; });
      entitiesOf(d.id).forEach(e => { if (entityLevel(e) !== level) setEntity(e, level); });
    };
    const setRooms = (areaIds, level) => areaIds.forEach(areaId => {
      devicesIn(areaId).forEach(d => setDevice(d, level));
      looseIn(areaId).forEach(e => setEntity(e, level));
    });
    // When what's below differs, say what will change before changing it.
    const cascade = async (leaves, level, title, apply) => {
      if (new Set(leaves.map(leaf => leaf.level)).size > 1) {
        const changing = leaves.filter(leaf => leaf.level !== level).map(leaf => `${leaf.name}: ${NAMES[leaf.level]}`);
        const shown = changing.slice(0, 6);
        if (changing.length > 6) shown.push(`and ${changing.length - 6} more`);
        if (!await this.ask({title, text: `These change to ${NAMES[level]}:`, items: shown, confirm: 'Set all'})) return;
      }
      apply();
      refresh();
    };
    // A room's own level is what devices added to it later get. Changing it pins the devices
    // already there at what they have now, so they don't change.
    const pinNewDevices = (areaId, level) => {
      const old = roomLevel(areaId);
      if (level === old) return;
      devicesIn(areaId).forEach(d => {
        if (!(d.id in draft.devices)) draft.devices[d.id] = old;
        else if (draft.devices[d.id] === level) delete draft.devices[d.id];
      });
      looseIn(areaId).forEach(e => {
        if (!(e.entity_id in draft.entities)) draft.entities[e.entity_id] = old;
        else if (draft.entities[e.entity_id] === level) delete draft.entities[e.entity_id];
      });
      draft.areas[areaId] = level;
    };
    const setNewDevices = (areaIds, level) => { areaIds.forEach(areaId => pinNewDevices(areaId, level)); refresh(); };
    const toggle = (set, id) => { set.has(id) ? set.delete(id) : set.add(id); refresh(); };
    const opener = (open, onToggle) => ({class: 'vrow clickable', role: 'button', tabindex: '0', 'aria-expanded': String(open),
      onclick: onToggle, onkeydown: e => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle())});
    const chevron = open => svg(open ? ICONS.up : ICONS.down, 'chev');
    const entityRow = (e, path) => el('div', {class: 'vrow'},
      el('div', {class: 'grow'}, el('div', {class: 'vname'}, e.name), el('div', {class: 'sub'}, path || e.entity_id)),
      this.levelButton(entityLevel(e), {label: `Access to ${e.name}`, onPick: level => { setEntity(e, level); refresh(); }}),
      el('span', {class: 'chev-space'}));
    const deviceRow = (d, path) => {
      const members = entitiesOf(d.id);
      const many = members.length > 1;
      const open = many && draft.openDevices.has(d.id);
      const meta = [path, many ? plural(members.length, 'entity', 'entities') : null].filter(Boolean).join(' · ');
      const leaves = leavesOfDevice(d);
      const sum = summary(leaves, deviceLevel(d));
      const pick = level => cascade(leaves, level, `Set all of ${d.name} to ${NAMES[level]}?`, () => setDevice(d, level));
      return el('div', {class: 'vitem'},
        el('div', many ? opener(open, () => toggle(draft.openDevices, d.id)) : {class: 'vrow'},
          el('div', {class: 'grow'}, el('div', {class: 'vname'}, d.name), meta ? el('div', {class: 'sub'}, meta) : null),
          this.levelButton(sum.value, {some: sum.some, label: `Access to ${d.name}`, onPick: pick}),
          many ? chevron(open) : el('span', {class: 'chev-space'})),
        open ? el('div', {class: 'nest'}, members.map(e => entityRow(e))) : null);
    };
    // Search finds rooms, devices and entities anywhere in the home, with where they are.
    const hitsFor = query => query ? [
      ...devices.filter(d => d.name.toLowerCase().includes(query)).map(d => ({device: d})),
      ...this.data.entities.filter(e => e.entity_id.includes(query) || e.name.toLowerCase().includes(query)).map(e => ({entity: e})),
    ].slice(0, 30) : [];
    const where = item => {
      const areaId = item.device ? item.device.area_id : item.entity.area_id;
      const device = item.entity?.device_id && deviceById[item.entity.device_id];
      return [areaId ? areaName[areaId] : 'No room', device ? device.name : null].filter(Boolean).join(' › ');
    };
    // A floor's (or the whole home's) button sums up its rooms the same way.
    const groupButton = (areas, prefix, label, place) => {
      const ids = areas.map(a => a.id);
      const leaves = leavesOf(ids);
      const sum = summary(leaves, summary(ids.map(id => ({level: roomLevel(id)})), 'none').value);
      return this.levelButton(sum.value, {some: sum.some, prefix, label,
        onPick: level => cascade(leaves, level, `Set everything ${place} to ${NAMES[level]}?`, () => setRooms(ids, level))});
    };
    const newDevicesButton = (areas, label, prefix) => {
      const levels = [...new Set(areas.map(a => roomLevel(a.id)))];
      return this.levelButton(levels.length === 1 ? levels[0] : 'none', {mixed: levels.length > 1, prefix, label,
        onPick: level => setNewDevices(areas.map(a => a.id), level)});
    };
    const floors = this.data.floors || [];
    const floorName = Object.fromEntries(floors.map(floor => [floor.id, floor.name]));
    const areasFor = query => this.data.areas.filter(area => !query || area.name.toLowerCase().includes(query) ||
      (floorName[area.floor_id] || '').toLowerCase().includes(query));
    const groupsFor = (query, shownAreas) => query ? [[null, shownAreas]] : floors.length
      ? [...floors.map(floor => [floor.name, shownAreas.filter(a => a.floor_id === floor.id), floor.icon || 'mdi:home-floor-0']),
         ['No floor', shownAreas.filter(a => !floorName[a.floor_id]), 'mdi:layers-off-outline']].filter(([, areas]) => areas.length)
      : [[null, shownAreas]];
    const floorHead = (title, areas, icon) => el('div', {class: 'vfloor'}, icon ? this.haIcon(icon) : null, el('span', {class: 'grow'}, title),
      areas.length > 1 ? groupButton(areas, 'All:', `Access to all rooms on ${title}`, `on ${title}`) : null);
    const roomCard = (key, title, count, items, level, icon, head = null) => {
      const open = draft.openRooms.has(key);
      return el('div', {class: `vroom${open ? ' open' : ''}`},
        el('div', count ? opener(open, () => toggle(draft.openRooms, key)) : {class: 'vrow'},
          el('div', {class: 'vicon'}, this.haIcon(icon)),
          el('div', {class: 'grow'}, el('div', {class: 'vname'}, title), el('div', {class: 'sub'}, count ? plural(count, 'device') : 'Nothing in it')),
          level, count ? chevron(open) : el('span', {class: 'chev-space'})),
        open ? el('div', {class: 'nest'}, head, items) : null);
    };
    const roomRow = area => {
      const inRoom = devicesIn(area.id), loose = looseIn(area.id);
      const newDevices = el('div', {class: 'vrow'},
        el('div', {class: 'grow'}, el('div', {class: 'vname'}, this.labelled('New devices', `What devices added to ${area.name} later get. Changing it leaves the devices already there as they are. When one gets See or Control this way, Access tells you in Settings → Repairs.`, 'New devices'))),
        newDevicesButton([area], `New devices in ${area.name}`),
        el('span', {class: 'chev-space'}));
      const items = draft.openRooms.has(area.id) ? [...inRoom.map(d => deviceRow(d)), ...loose.map(e => entityRow(e))] : null;
      const leaves = leavesOf([area.id]);
      const sum = summary(leaves, roomLevel(area.id));
      const pick = level => cascade(leaves, level, `Set everything in ${area.name} to ${NAMES[level]}?`, () => setRooms([area.id], level));
      return roomCard(area.id, area.name, inRoom.length + loose.length, items,
        this.levelButton(sum.value, {some: sum.some, label: `Access to ${area.name}`, onPick: pick}), area.icon, newDevices);
    };
    const noRoomCount = devicesIn(null).length + looseIn(null).length;
    const noRoomLeaves = leavesOf([null]);
    const noRoomSum = summary(noRoomLeaves, 'none');
    const noRoom = noRoomCount ? roomCard('', 'Not in any room', noRoomCount,
      draft.openRooms.has('') ? [...devicesIn(null).map(d => deviceRow(d)), ...looseIn(null).map(e => entityRow(e))] : null,
      this.levelButton(noRoomSum.value, {some: noRoomSum.some, label: 'Access to things not in any room',
        onPick: level => cascade(noRoomLeaves, level, `Set everything not in a room to ${NAMES[level]}?`, () => setRooms([null], level))}),
      'mdi:map-marker-off-outline') : null;
    const users = draft.id ? this.members(draft.id) : [];
    // Typing in a search box redraws only the list under it, so the box keeps focus.
    const vlist = el('div', {class: 'vlist'});
    const drawRooms = () => {
      const query = draft.deviceQuery.trim().toLowerCase();
      const hits = hitsFor(query), shownAreas = areasFor(query);
      vlist.replaceChildren(...[
        groupsFor(query, shownAreas).map(([floor, areas, icon]) => [floor ? floorHead(floor, areas, icon) : null, el('div', {class: 'vgrid'}, areas.map(roomRow))]),
        !this.data.areas.length ? el('div', {class: 'empty'}, 'No rooms defined in Home Assistant.') : null,
        query ? [hits.length ? el('div', {class: 'vfloor'}, 'Devices and entities') : null,
          hits.length ? el('div', {class: 'vroom open'}, el('div', {class: 'nest', style: 'border-top:0'},
            hits.map(item => item.device ? deviceRow(item.device, where(item)) : entityRow(item.entity, where(item))))) : null,
          !hits.length && !shownAreas.length ? el('div', {class: 'empty'}, 'Nothing matches.') : null]
          : noRoom ? [el('div', {class: 'vfloor'}, 'Elsewhere'), el('div', {class: 'vgrid'}, noRoom)] : null,
      ].flat(Infinity).filter(Boolean));
    };
    const search = textField({type: 'search', value: draft.deviceQuery, placeholder: 'Search rooms, devices or entities',
      ariaLabel: 'Search rooms, devices or entities', onInput: value => { draft.deviceQuery = value; drawRooms(); }});
    const allPages = on => {
      this.data.pages.forEach(page => this.setPage(draft, page.url_path, on));
      draft.profile[on ? 'add' : 'delete']('page');
      refresh();
    };

    const notice = draft.editable ? null : el('div', {class: 'notice'},
      this.labelled('Read-only here', 'This role has rules the editor can’t show, made outside Access Manager.'));

    if (draft.tab === 'pages') {
      const grid = el('div', {class: 'tgrid'});
      const drawPages = () => {
        const pageQuery = draft.pageQuery.trim().toLowerCase();
        grid.replaceChildren(...this.data.pages.filter(page => !pageQuery || page.title.toLowerCase().includes(pageQuery) ||
          page.url_path.includes(pageQuery)).map(page => {
          const needs = DATA_FOR_PAGE[page.url_path];
          const blocked = needs && !draft[needs];
          return this.toggleRow(page.title,
            blocked ? `Off with ${DATA_NAME[needs]}; turning it on turns that on too` : null,
            this.pageOn(draft, page.url_path), on => { this.setPage(draft, page.url_path, on); refresh(); }, false, blocked, '',
            page.icon || 'mdi:view-dashboard', PAGE_NOTES[page.url_path]);
        }), ...(!pageQuery || 'profile page'.includes(pageQuery) ? [this.profilePageRow(draft, refresh)] : []));
      };
      drawPages();
      return [notice, this.section({title: 'Sidebar pages',
        help: 'Pages that are off are gone from the sidebar and blocked by address. Only pages you turn on are shown: a page an integration adds later starts off.',
        extra: this.master('All pages', [...this.data.pages.map(page => this.pageOn(draft, page.url_path)), draft.profile.has('page')], allPages)},
      this.data.pages.length > 8 ? el('div', {class: 'vtools'}, textField({type: 'search', value: draft.pageQuery, placeholder: 'Filter pages',
        ariaLabel: 'Filter pages', onInput: value => { draft.pageQuery = value; drawPages(); }})) : null,
      grid)];
    }

    if (draft.tab === 'features') return [notice, el('div', {class: 'cols'}, el('div', {class: 'colw'}, this.section({title: 'Features',
      help: 'Features that are off are hidden in the app and also refused by Home Assistant.',
      extra: this.master('All features', FLAGS.map(flag => draft[flag]), on => { FLAGS.forEach(flag => { draft[flag] = on; }); refresh(); })},
      FEATURES.map(([group, items]) => {
        const flags = items.map(([flag]) => flag);
        return [
          el('div', {class: 'group'}, el('span', {class: 'grow'}, group),
            items.length > 1 ? this.master(`All of ${group}`, flags.map(flag => draft[flag]),
              on => { flags.forEach(flag => { draft[flag] = on; }); refresh(); }) : null),
          items.map(([flag, title, help]) => this.toggleRow(title, null, draft[flag], on => { draft[flag] = on; refresh(); }, false, false, 'option', null, help)),
        ];
      })), this.limitsCard(draft)), el('div', {class: 'colw'}, this.profileCard(draft, refresh), this.integrationsCard(draft, refresh), this.actionsCard(draft, refresh)))];

    if (draft.tab === 'preview') return [notice, ...this.renderPreview(draft)];

    if (draft.tab === 'settings') {
      const nameInput = textField({label: 'Role name', value: draft.name, maxlength: 40, placeholder: 'For example: Guest',
        disabled: !draft.editable, onInput: value => { draft.name = value; this.updateSave(); }});
      return [notice, el('div', {class: 'cols'}, el('div', {class: 'colw'},
        this.section({}, el('div', {class: 'pad'}, nameInput,
          el('div', {class: 'sub', style: 'margin-top:8px'}, users.length ? `Used by ${users.map(u => u.name).join(', ')}`
            : 'Not given to anyone yet'))),
        this.section({title: 'Default access duration', help: 'Fills in the end date when a user gets this role. You can still change it per user.'},
          el('div', {class: 'row'},
            el('div', {class: 'grow'}, el('div', {class: 'title'}, 'New members can sign in for')),
            draft.durationUnit === 'none' ? null : numberField({value: Number(draft.durationCount) || 1, min: 1, step: 1, label: 'Duration',
              disabled: !draft.editable, onChange: value => { draft.durationCount = String(value); this.updateSave(); }}),
            this.dropdown(draft.durationUnit, [['none', 'No limit'], ...DURATION_UNITS].map(([id, text]) => ({value: id, label: text})),
              value => { draft.durationUnit = value; refresh(); }, {label: 'Duration unit', disabled: !draft.editable})))),
        el('div', {class: 'colw'}, this.section({title: 'Sign-in'},
          this.toggleRow('Local network only', null, !!draft.local_only, on => { draft.local_only = on; refresh(); }, !draft.editable,
            false, '', null, 'Every member can only sign in from your home network. Turning it off gives each their own setting back.')),
        draft.id ? this.section({},
          el('div', {class: 'danger-zone'},
            el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled('Duplicate', 'Starts a new role from this one, with your unsaved changes.'))),
            button('Duplicate', {appearance: 'outlined', icon: ICONS.copy, disabled: this.busy, onClick: () => this.duplicate(draft)})),
          el('div', {class: 'danger-zone'},
            el('div', {class: 'grow'}, el('div', {class: 'title'}, 'Delete'),
              users.length ? el('div', {class: 'sub'}, `Give ${users.map(u => u.name).join(', ')} another role first`) : null),
            button('Delete', {appearance: 'outlined', variant: 'danger', icon: ICONS.delete, disabled: this.busy || users.length > 0,
              onClick: () => this.remove(draft)}))) : null))];
    }

    drawRooms();
    return [notice, this.section({title: 'Rooms and devices', help: 'Hidden: doesn’t exist for them. See: shown but can’t be used. Control: shown and usable. Open a room to set a device or entity on its own; a dashed button means only some of what’s inside has that level.'},
      el('div', {class: 'vtools'}, search,
        this.data.areas.length > 1 ? groupButton(this.data.areas, 'All rooms:', 'Access to all rooms', 'in every room') : null,
        this.data.areas.length > 1 ? newDevicesButton(this.data.areas, 'New devices in every room', 'New devices:') : null),
      vlist)];
  }

  // An "All" checkbox for a whole section or group (HA's checkbox, through the kit): checked when
  // all are on, empty when all are off, and a dash when mixed. Square and labelled, so it can't be
  // mistaken for an option's round switch. Clicking it from mixed turns everything on.
  master(label, states, onChange) {
    const all = states.every(Boolean), some = states.some(Boolean);
    return checkbox({checked: all, mixed: some && !all, label, text: 'All', disabled: this.editing && !this.editing.editable,
      onChange: () => onChange(!all)});
  }

  // Other (custom) integrations whose commands members may use: installed now, plus any the role
  // still lists that isn't (removed, or not loaded yet).
  otherIntegrations(draft) {
    const known = this.data.integrations || [];
    const domains = new Set(known.map(item => item.domain));
    const listed = [...(draft?.integrations || []), ...(draft?.integrationsRead || [])];
    return [...known, ...[...new Set(listed)].filter(domain => !domains.has(domain)).sort()
      .map(domain => ({domain, name: domain, missing: true}))];
  }

  // The Features tab's allow list of other integrations: all off until turned on, including any
  // installed later. Their frontend parts (a sidebar editor's pencil, say) get nothing from the
  // server while off, and what they'd do through Home Assistant's own commands is checked as usual.
  integrationLevel(draft, domain) {
    return draft.integrations.has(domain) ? 'on' : draft.integrationsRead.has(domain) ? 'read' : 'off';
  }

  setIntegration(draft, domain, level) {
    draft.integrations[level === 'on' ? 'add' : 'delete'](domain);
    draft.integrationsRead[level === 'read' ? 'add' : 'delete'](domain);
  }

  integrationsCard(draft, refresh) {
    const items = this.otherIntegrations(draft);
    const levels = [{value: 'off', label: 'Off'}, {value: 'read', label: 'Show only'}, {value: 'on', label: 'On'}];
    return this.section({title: 'Other integrations',
      help: 'Integrations you installed yourself, for example from HACS, can add their own commands and buttons for every user. Off: members can’t use it. Show only: they see what it shows (such as a sidebar layout you set for everyone) but anything that would save or change something is refused, and buttons it adds to the sidebar’s header are hidden. On: they can use all of it. Any installed later starts off.',
      extra: items.length > 1 ? this.master('All other integrations', items.map(item => draft.integrations.has(item.domain)),
        on => { items.forEach(item => this.setIntegration(draft, item.domain, on ? 'on' : 'off')); refresh(); }) : null},
    items.length ? items.map(item => el('div', {class: 'row option'},
      el('div', {class: 'grow'}, el('div', {class: 'title'}, item.name),
        el('div', {class: `sub${item.missing ? ' warn' : ''}`}, item.missing ? 'Not installed or not loaded right now' : item.domain)),
      this.dropdown(this.integrationLevel(draft, item.domain), levels,
        value => { this.setIntegration(draft, item.domain, value); refresh(); }, {label: item.name, disabled: !draft.editable})))
      : el('div', {class: 'empty'}, 'No other integration adds commands right now. Any you install later starts off.'));
  }

  // Allowed actions (actions.py): actions Home Assistant doesn't check, which members can't run
  // unless the role allows them by name. Those the role's dashboards use come first, as suggestions.
  actionsCard(draft, refresh) {
    const catalog = this.data.actions || [];
    const titles = Object.fromEntries((this.data.pages || []).map(page => [page.url_path, page.title]));
    const onPages = item => item.dashboards.filter(page => this.pageOn(draft, page));
    const suggested = catalog.filter(item => onPages(item).length);
    const shown = new Set(suggested.map(item => item.action));
    const allowed = [...draft.actions].sort().filter(action => !shown.has(action));
    const row = (action, sub, warn = false) => this.toggleRow(action, sub, draft.actions.has(action),
      on => { draft.actions[on ? 'add' : 'delete'](action); refresh(); }, !draft.editable, warn);
    const found = el('div', {});
    const drawFound = () => {
      const query = draft.actionQuery.trim().toLowerCase();
      found.replaceChildren(...(query ? (this.data.all_actions || []).filter(action => action.includes(query)
        && !draft.actions.has(action) && !shown.has(action)).slice(0, 20).map(action => row(action, null)) : []));
    };
    drawFound();
    return this.section({title: 'Allowed actions',
      help: 'Members can’t run actions that don’t act on a device, such as a shell command or a notification, unless you allow them here. Allowing one lets members run it from anywhere, not only from a button. Actions the role’s dashboards run are listed for you to allow; nothing is allowed until you turn it on.'},
      suggested.map(item => row(item.action, `On ${onPages(item).map(page => titles[page] || page).join(', ')}`)),
      allowed.map(action => {
        const item = catalog.find(entry => entry.action === action);
        return row(action, item?.missing ? 'Not available right now' : 'Allowed by name', !!item?.missing);
      }),
      !suggested.length && !allowed.length ? el('div', {class: 'empty'}, 'None of this role’s dashboards runs an action that needs allowing.') : null,
      el('div', {class: 'vtools'}, textField({type: 'search', value: draft.actionQuery, placeholder: 'Find another action',
        ariaLabel: 'Find another action', disabled: !draft.editable, onInput: value => { draft.actionQuery = value; drawFound(); }})),
      found);
  }

  // The profile page and its parts, for the Pages tab.
  // The profile page on the Pages tab: the button with their name at the bottom of the sidebar.
  profilePageRow(draft, refresh) {
    const on = draft.profile.has('page');
    return this.toggleRow('Profile page', on ? null : 'They can’t sign themselves out',
      on, value => { draft.profile[value ? 'add' : 'delete']('page'); refresh(); }, false, !on, '', 'mdi:account-circle',
      'Their own page, opened from their name at the bottom of the sidebar. What it shows is under Features.');
  }

  // What the profile page shows, on the Features tab. Off with the page itself (on Pages);
  // turning a part on turns the page back on, like History and its device data.
  profileCard(draft, refresh) {
    const pageOn = draft.profile.has('page');
    const shown = part => pageOn && draft.profile.has(part);
    const set = (parts, on) => {
      parts.forEach(part => draft.profile[on ? 'add' : 'delete'](part));
      if (on) draft.profile.add('page');
      refresh();
    };
    return this.section({title: 'Profile page',
      help: 'What their profile page shows. Parts that are off are hidden; changing their name or picture, password, two-step verification, signed-in devices, tokens, sidebar or language is also refused by Home Assistant. Only the parts listed here are shown: anything a later Home Assistant adds to the page starts hidden.',
      extra: this.master('All of the profile page', PROFILE_PARTS.map(shown), on => set(PROFILE_PARTS, on))},
    pageOn ? null : el('div', {class: 'sub warn pad'}, 'The profile page is off on the Pages tab. Turning a part on turns it back on.'),
    PROFILE_GROUPS.map(([group, items]) => {
      const parts = items.map(([part]) => part);
      return [
        el('div', {class: 'group'}, el('span', {class: 'grow'}, group),
          items.length > 1 ? this.master(`All of ${group}`, parts.map(shown), on => set(parts, on)) : null),
        items.map(([part, title, help]) => this.toggleRow(title, null, shown(part), on => set([part], on),
          false, false, 'option', null, help)),
      ];
    }));
  }

  // `sub` is for state worth seeing at a glance (why it's locked, what it depends on); the
  // explanation goes behind "?" (`help`).
  // A setting with HA's switch (through the kit).
  toggleRow(title, sub, checked, onChange, disabled = false, warn = false, extraClass = '', icon = null, help = null) {
    return el('div', {class: `row ${extraClass}`.trim()},
      icon ? el('div', {class: 'vicon'}, this.haIcon(icon)) : null,
      el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled(title, help)),
        sub ? el('div', {class: `sub${warn ? ' warn' : ''}`}, sub) : null),
      switchToggle({checked: !!checked, label: title, disabled, onChange}));
  }

  // A one-time sign-in QR code for a user, valid for 30 seconds, in HA's dialog; `password` is the
  // temporary password just set, offered as a fallback. Resolves when the dialog is closed.
  async signIn(user, password = null) {
    const o = {title: `Sign ${user.name} in`, name: user.name, userId: user.id, password,
      showPassword: false, url: null, expires: 0, error: '', box: el('div', {class: 'signin'})};
    this.signin = o;
    this.drawCode(o);
    this.newCode(o);
    try {
      await this.askImpl(this.shadowRoot, {title: o.title, text: o.box, confirm: 'Done', cancel: null});
    } finally {
      clearInterval(this._qrTimer);
      if (this.signin === o) this.signin = null;
    }
  }

  // The inside of the sign-in dialog.
  drawCode(o) {
    const left = Math.max(0, Math.ceil((o.expires - Date.now()) / 1000));
    o.box.replaceChildren(...[
      el('div', {}, this.labelled('Scan with their phone’s camera, then tap Sign in.', 'Works once. It opens in their phone’s browser, not the Home Assistant app.')),
      o.error ? el('div', {class: 'sub warn'}, o.error)
        : o.url ? [el('img', {class: `qr${left ? '' : ' expired'}`, src: qrImage(o.url), alt: `Sign-in code for ${o.name}`}),
          el('div', {class: 'qrinfo', role: 'timer'}, left ? `Expires in ${left} s` : 'Expired'),
          el('div', {class: 'qrhost'}, new URL(o.url).host)]
        : el('div', {class: 'qrinfo'}, 'Making a code…'),
      o.password && o.showPassword ? el('div', {class: 'secretbox'}, el('span', {class: 'secret'}, o.password)) : null,
      el('div', {class: 'qrmore'},
        button('New code', {appearance: 'plain', disabled: !!o.url && left > 0, onClick: () => this.newCode(o)}),
        o.password && !o.showPassword ? button('Show the password instead', {appearance: 'plain',
          onClick: () => { o.showPassword = true; this.drawCode(o); }}) : null),
    ].flat().filter(Boolean));
  }

  async newCode(o) {
    clearInterval(this._qrTimer);
    o.url = null; o.error = '';
    this.drawCode(o);
    try {
      const {path, expires_in: seconds} = await this.call({type: 'access_manager/sign_in_code', user_id: o.userId});
      o.url = `${window.location.origin}${path}`;
      o.expires = Date.now() + seconds * 1000;
    } catch (err) {
      o.error = err.message || 'Couldn’t make a code.';
    }
    if (this.signin !== o) return;
    this.drawCode(o);
    this._qrTimer = setInterval(() => {
      if (this.signin !== o) { clearInterval(this._qrTimer); return; }
      this.drawCode(o);
      if (Date.now() >= o.expires) clearInterval(this._qrTimer);
    }, 1000);
  }

  limitsOf(draft) {
    return limitValues(draft.limits);
  }

  tempUnit() {
    return this.data?.temperature_unit || this._hass?.config?.unit_system?.temperature || '°C';
  }

  // Limits on top of Control: members' requests are kept inside them, and anything that still
  // ends past a limit after their action is set back.
  limitsCard(draft) {
    const limits = draft.limits;
    const refresh = () => this.render();
    const unit = this.tempUnit();
    const errorBox = el('div', {class: 'sub warn'});
    const errorRow = el('div', {class: 'row'}, errorBox);
    const check = () => {
      const error = limitError(limits);
      errorBox.textContent = error;
      errorRow.style.display = error ? '' : 'none';
      this.updateSave();
    };
    // Percentages are whole numbers in HA's number box. Temperatures may be left empty for an
    // open-ended range, so they're HA's text field with a decimal keypad.
    const percent = (key, label) => numberField({value: Number(limits[key]) || 1, min: 1, max: 100, step: 1, label,
      disabled: !draft.editable, onChange: value => { limits[key] = String(value); check(); }});
    const temp = (key, label) => textField({value: limits[key], ariaLabel: label, inputmode: 'decimal',
      disabled: !draft.editable, onInput: value => { limits[key] = value.replace(',', '.'); check(); }});
    const row = (flag, title, help, fields) => [
      this.toggleRow(title, null, limits[flag], on => { limits[flag] = on; refresh(); }, !draft.editable, false, 'option', null, help),
      limits[flag] ? el('div', {class: 'limit'}, fields) : null];
    const error = limitError(limits);
    errorBox.textContent = error;
    errorRow.style.display = error ? '' : 'none';
    return this.section({title: 'Limits', help: 'For devices they can control. Requests past a limit are brought back inside it.'},
      row('temp', 'Thermostats', 'Keeps the set temperature in a range.', [
        el('span', {class: 'sub'}, 'Between'), temp('temp_min', `Lowest temperature (${unit})`),
        el('span', {class: 'sub'}, 'and'), temp('temp_max', `Highest temperature (${unit})`), el('span', {class: 'sub'}, unit)]),
      row('light', 'Lights', 'Caps the brightness.', [
        el('span', {class: 'sub'}, 'Up to'), percent('light_max', 'Maximum brightness (%)'), el('span', {class: 'sub'}, '%')]),
      row('volume', 'Speakers and TVs', 'Caps the volume.', [
        el('span', {class: 'sub'}, 'Up to'), percent('volume_max', 'Maximum volume (%)'), el('span', {class: 'sub'}, '%')]),
      errorRow);
  }

  // What a member would get with the role as it is now in the editor (unsaved changes included),
  // resolved by the server exactly as saving would.
  renderPreview(draft) {
    const key = this.roleParts(draft).rooms;
    if (!draft.preview || draft.preview.key !== key) {
      draft.preview = {key, levels: null, error: ''};
      this.call({type: 'access_manager/preview_role', areas: draft.areas, devices: draft.devices, entities: draft.entities})
        .then(result => { if (draft.preview?.key === key) { draft.preview.levels = result.levels; this.render(); } })
        .catch(err => { if (draft.preview?.key === key) { draft.preview.error = err.message || 'Couldn’t load the preview.'; this.render(); } });
    }
    const levels = draft.preview.levels;
    const pages = this.data.pages.filter(page => this.pageOn(draft, page.url_path)).map(page => page.title);
    const on = FLAGS.filter(flag => draft[flag]).map(flag => SHORT[flag]);
    const profileTitles = Object.fromEntries(PROFILE_GROUPS.flatMap(([, items]) => items.map(([part, title]) => [part, title])));
    const profile = draft.profile.has('page') ? PROFILE_PARTS.filter(part => draft.profile.has(part)).map(part => profileTitles[part]) : null;
    const limits = limitValues(draft.limits);
    const unit = this.tempUnit();
    const limitText = [
      limits.temp_min != null || limits.temp_max != null ? `Thermostats ${limits.temp_min ?? '…'}–${limits.temp_max ?? '…'} ${unit}` : null,
      limits.light_max != null ? `Lights up to ${limits.light_max}%` : null,
      limits.volume_max != null ? `Volume up to ${limits.volume_max}%` : null].filter(Boolean);
    const summary = this.section({title: 'What members get', help: 'What someone with this role gets, including your unsaved changes.'},
      this.factRow('Pages', pages.length ? pages.join(', ') : 'None'),
      this.factRow('Profile page', !profile ? 'Hidden' : profile.length ? profile.join(', ') : 'Only their name'),
      this.factRow('Features', on.length ? on.map(text => text[0].toUpperCase() + text.slice(1)).join(', ') : 'None'),
      this.factRow('Other integrations', (() => {
        const names = this.otherIntegrations(draft).filter(item => this.integrationLevel(draft, item.domain) !== 'off')
          .map(item => draft.integrations.has(item.domain) ? item.name : `${item.name} (show only)`);
        return names.length ? names.join(', ') : 'None';
      })()),
      this.factRow('Allowed actions', draft.actions.size ? [...draft.actions].sort().join(', ') : 'None'),
      this.factRow('Limits', limitText.length ? limitText.join(', ') : 'None'),
      draft.local_only ? this.factRow('Sign-in', 'Local network only') : null);
    const pair = second => [el('div', {class: 'cols'}, el('div', {class: 'colw'}, summary), el('div', {class: 'colw'}, second))];
    if (draft.preview.error) return pair(this.section({title: 'Devices'}, el('div', {class: 'empty'}, draft.preview.error)));
    if (!levels) return pair(this.section({title: 'Devices'}, el('div', {class: 'empty'}, 'Loading…')));
    const byId = Object.fromEntries(this.data.entities.map(e => [e.entity_id, e]));
    const areaName = Object.fromEntries(this.data.areas.map(a => [a.id, a.name]));
    const deviceById = Object.fromEntries((this.data.devices || []).map(d => [d.id, d]));
    const rooms = new Map();
    for (const [entityId, level] of Object.entries(levels)) {
      const entity = byId[entityId] || {entity_id: entityId, name: entityId};
      const device = entity.device_id && deviceById[entity.device_id];
      const room = (device ? device.area_id : entity.area_id) || entity.area_id || null;
      const itemKey = device ? `d:${device.id}` : `e:${entityId}`;
      if (!rooms.has(room)) rooms.set(room, new Map());
      const items = rooms.get(room);
      const item = items.get(itemKey) || {name: device ? device.name : entity.name, total: device ? device.count : 1, see: 0, control: 0};
      item[level === 'control' ? 'control' : 'see'] += 1;
      items.set(itemKey, item);
    }
    const count = Object.keys(levels).length;
    const controls = Object.values(levels).filter(level => level === 'control').length;
    const order = [...rooms.keys()].sort((a, b) => a === null ? 1 : b === null ? -1 : (areaName[a] || a).localeCompare(areaName[b] || b));
    return pair(this.section({title: 'Devices', sub: count ? `${plural(count, 'entity', 'entities')}: ${controls} they can control, ${count - controls} see only` : null},
      count ? order.map(room => [
        el('div', {class: 'pv-room'}, room ? areaName[room] || room : 'No room'),
        [...rooms.get(room).values()].sort((a, b) => a.name.localeCompare(b.name)).map(item => el('div', {class: 'pv-row'},
          el('div', {class: 'grow'}, item.name,
            item.total > 1 && item.see + item.control < item.total
              ? el('span', {class: 'sub', style: 'margin-left:8px'}, `${item.see + item.control} of ${item.total}`) : null),
          el('span', {class: `chip ${item.control ? 'on' : 'see'}`}, item.control ? (item.see ? 'Control + see' : 'Control') : 'See')))])
        : el('div', {class: 'empty'}, 'Nothing: members see no devices. Give rooms a level on the Rooms tab.')));
  }

  factRow(title, text) {
    return el('div', {class: 'row'}, el('div', {class: 'grow'}, el('div', {class: 'title'}, title), el('div', {class: 'sub'}, text)));
  }

  // People whose access ends within a day, with quick ways to give them more time.
  endingNotice() {
    const soon = Date.now() + 24 * 3600 * 1000;
    const people = this.data.users.filter(user => !user.admin && user.status === 'active' && user.ends_at &&
      new Date(user.ends_at).getTime() <= soon);
    if (!people.length) return null;
    return this.section({title: 'Access ending soon', help: 'Access that ends within a day. When it ends, they’re signed out everywhere.', class: 'first'},
      people.map(user => el('div', {class: 'row nowrap'},
        this.avatar(user),
        el('div', {class: 'grow'}, el('div', {class: 'title'}, user.name), el('div', {class: 'sub'}, `Until ${when(user.ends_at)}`)),
        [[24, '+1 day'], [168, '+1 week']].map(([hours, text]) => {
          const more = button(text, {appearance: 'plain', disabled: this.busy, onClick: () => this.extend(user, hours)});
          more.setAttribute('aria-label', `Give ${user.name} ${text.slice(1)} more`);
          return more;
        }))));
  }

  extend(user, hours) {
    this.act(() => this.call({type: 'access_manager/extend_user', user_id: user.id, hours}),
      `${user.name} now has ${durationText(hours).toLowerCase()} more.`);
  }

  renderHistory() {
    const entries = this.data.history || [];
    const shown = entries.slice(0, this.historyCount || 50);
    const change = item => typeof item === 'string' ? item : `${item.text} ${when(item.time)}`;
    return [this.section({title: 'Changes', help: 'Changes made in Access, and what Access did on its own (such as ending someone’s access). Only administrators see this.'},
      shown.length ? shown.map(entry => el('div', {class: 'hentry'},
        el('div', {class: 'title'}, entry.text),
        el('div', {class: 'sub'}, `${when(entry.at)} · ${entry.by}`),
        entry.changes?.length ? el('ul', {}, entry.changes.map(item => el('li', {}, change(item)))) : null))
        : el('div', {class: 'empty'}, 'No changes yet. Changes you make from now on are listed here.'),
      entries.length > shown.length ? el('div', {class: 'row'}, button('Show more', {appearance: 'plain', onClick: () => {
        this.historyCount = shown.length + 50; this.render(); }})) : null)];
  }

  async save(draft) {
    const users = draft.id ? this.members(draft.id) : [];
    if (users.length && !await this.ask({title: `Save ${draft.name.trim()}?`,
      text: `The changes apply right away to ${users.map(u => u.name).join(', ')}, also on devices where they are signed in.`,
      confirm: 'Save'})) return;
    this.act(() => this.call({type: 'access_manager/save_role', role_id: draft.id, name: draft.name, areas: draft.areas,
      devices: draft.devices, entities: draft.entities, pages: this.data.pages.map(p => p.url_path).filter(url => this.pageOn(draft, url)),
      profile: this.profileOf(draft), integrations: [...draft.integrations].sort(),
      integrations_read: [...draft.integrationsRead].sort(),
      actions: [...draft.actions].sort(),
      ...Object.fromEntries(FLAGS.map(flag => [flag, draft[flag]])), default_duration: this.durationHours(draft),
      local_only: !!draft.local_only, limits: this.limitsOf(draft)}),
      `Saved ${draft.name.trim()}.`).then(() => { if (!this.editing) { this.tab = 'roles'; this.render(); } });
  }

  async remove(draft) {
    if (!await this.ask({title: `Delete the role ${draft.name}?`, text: 'This can’t be undone.', confirm: 'Delete', danger: true})) return;
    this.act(() => this.call({type: 'access_manager/delete_role', role_id: draft.id}), `Deleted ${draft.name}.`);
  }
}

// An open tab may load a newer version of this module after an upgrade; define only once.
if (!customElements.get('access-manager-panel')) customElements.define('access-manager-panel', AccessManagerPanel);
