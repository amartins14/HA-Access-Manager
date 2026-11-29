// Access Manager admin panel. Plain web component; all changes go through admin-only websocket commands.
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
    ['assist', 'Assist', 'Voice and chat; answers about any device exposed to Assist'],
    ['edit_dashboard', 'Edit and dashboard tools', 'Edit overview or dashboard, Unused entities, Refresh'],
  ]],
  ['Other', [
    ['notifications', 'Notifications', 'Home Assistant notifications, shared by all users'],
  ]],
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
  copy: 'M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z',
};
// HA's built-in non-admin group ("Users"): every entity, every non-admin page. Shown as a
// read-only role; it can't be edited or deleted because HA defines it in code.
const HA_DEFAULT = 'HA Default';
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
:host{display:block;min-height:100%;background:var(--primary-background-color);color:var(--primary-text-color);font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
.top{position:sticky;top:0;z-index:2;background:var(--app-header-background-color,var(--primary-background-color));color:var(--app-header-text-color,var(--primary-text-color));border-bottom:1px solid var(--divider-color)}
.bar{display:flex;align-items:center;gap:8px;height:56px;padding:0 12px;max-width:1200px;margin:0 auto;box-sizing:border-box}
.bar h1{font-size:20px;font-weight:400;margin:0 0 0 4px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tabs{display:flex;max-width:1200px;margin:0 auto;padding:0 8px;box-sizing:border-box;overflow-x:auto;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tabs button{flex:none}
.limit{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0 16px 12px 16px}
.limit input{width:72px}
.hentry{padding:12px 16px;border-top:1px solid var(--divider-color)}
.hentry:first-of-type{border-top:0}
.hentry ul{margin:4px 0 0;padding-left:18px;color:var(--secondary-text-color);font-size:14px;line-height:1.5}
.pv-room{padding:10px 16px 4px;font-weight:500}
.pv-row{display:flex;align-items:center;gap:8px;padding:6px 16px 6px 28px}
.chip.see{background:rgba(127,127,127,.15)}

.tabs button{border:0;background:none;color:var(--secondary-text-color);font:inherit;font-weight:500;padding:12px 16px;cursor:pointer;border-bottom:2px solid transparent;min-height:48px}
.tabs button[aria-selected=true]{color:var(--primary-color);border-bottom-color:var(--primary-color)}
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
/* "?" next to a setting or section: the explanation shows on hover and in a popover on tap. */
.hl{display:inline-flex;align-items:center;gap:6px;max-width:100%;vertical-align:top}
.hl>span{min-width:0}
.help{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;margin:0;border:0;border-radius:50%;background:none;color:var(--secondary-text-color);cursor:pointer;-webkit-tap-highlight-color:transparent}
.help svg{display:block;width:18px;height:18px;fill:currentColor}
.help::after{content:'';position:absolute;inset:-11px}
.help:hover{color:var(--primary-color)}
.help:focus-visible{color:var(--primary-color);outline:2px solid var(--primary-color);outline-offset:2px}
.tip{position:fixed;z-index:12;pointer-events:none;width:min(300px,calc(100vw - 16px));box-sizing:border-box;background:var(--card-background-color);color:var(--primary-text-color);border:1px solid var(--divider-color);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.3);padding:12px 14px;font-size:14px;line-height:1.45}
.card{background:var(--card-background-color);border-radius:var(--ha-card-border-radius,12px);border:1px solid var(--divider-color);margin:0 0 16px;overflow:hidden}
.head{display:flex;gap:12px;align-items:flex-start;padding:16px 16px 12px}
.head h2{font-size:17px;font-weight:500;margin:2px 0 4px}
.head p{margin:0;font-size:14px;line-height:1.4;color:var(--secondary-text-color)}
.icon{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.icon svg,.ibtn svg,.btn svg,.chev{width:24px;height:24px;fill:currentColor}
.group{padding:16px 16px 4px;font-size:13px;font-weight:500;text-transform:uppercase;letter-spacing:.05em;color:var(--secondary-text-color);border-top:1px solid var(--divider-color)}
.row{display:flex;align-items:center;gap:12px;padding:10px 16px;min-height:52px;box-sizing:border-box;flex-wrap:wrap;border-top:1px solid var(--divider-color)}
.head+.row,.group+.row{border-top:0}
.grow{flex:1;min-width:140px}
.title{font-weight:500;overflow-wrap:anywhere}
.sub{font-size:13px;color:var(--secondary-text-color);overflow-wrap:anywhere;margin-top:2px}
.sub.warn{color:var(--warning-color,#ffa600)}
.avatar{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:500;background:var(--secondary-background-color);color:var(--secondary-text-color)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.chip,.badge{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--secondary-background-color);color:var(--secondary-text-color);white-space:nowrap}
.chip.off{color:var(--warning-color,#ffa600)}
select,input[type=text],input[type=search]{font:inherit;color:inherit;background:var(--secondary-background-color);border:1px solid var(--divider-color);border-radius:8px;padding:8px 10px;min-height:44px;box-sizing:border-box;max-width:100%}
input[type=text],input[type=search]{width:100%}
label.field{display:block;font-size:13px;color:var(--secondary-text-color);margin-bottom:6px}
.btn,.ibtn{font:inherit;font-weight:500;border:1px solid var(--divider-color);background:var(--card-background-color);color:inherit;border-radius:8px;padding:8px 16px;min-height:40px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.btn.primary{background:var(--primary-color);border-color:var(--primary-color);color:var(--text-primary-color,#fff)}
.btn.danger{color:var(--error-color,#db4437)}
.btn.text{border-color:transparent;background:none;color:var(--primary-color);padding:6px 10px;min-height:32px}
.btn:disabled{opacity:.5;cursor:default}
.ibtn{border:0;background:none;padding:8px;border-radius:50%;min-height:40px;color:inherit}
.person .ibtn{color:var(--secondary-text-color)}
.ibtn:hover{background:var(--secondary-background-color)}
.head.clickable{align-items:center}
.status{margin:0 0 16px;padding:12px 16px;border-radius:8px;font-size:14px;background:rgba(var(--rgb-success-color,67,160,71),.15)}
.status.error{background:rgba(var(--rgb-error-color,219,68,55),.15);color:var(--error-color,#db4437)}
.notice{margin:0 0 16px;padding:12px 16px;border-radius:8px;font-size:14px;background:rgba(var(--rgb-warning-color,255,166,0),.15)}
.empty{padding:16px;color:var(--secondary-text-color)}
.clickable{cursor:pointer}
.clickable:hover,.clickable:focus-visible{background:var(--secondary-background-color);outline:none}
.chev{color:var(--secondary-text-color);flex:none}
.listhead{display:flex;align-items:center;gap:12px;margin:0 4px 12px}
.switch{appearance:none;width:44px;height:24px;border-radius:12px;background:var(--disabled-color,#888);position:relative;cursor:pointer;margin:0;flex:none;transition:background .15s}
.switch::after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s}
.switch:checked{background:var(--primary-color)}
.switch:checked::after{left:23px}
.switch:disabled{opacity:.4;cursor:default}
.switch:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
.switch:indeterminate{background:var(--primary-color);opacity:.55}
.switch:indeterminate::after{left:13px}
.group{display:flex;align-items:center;gap:12px;padding-right:16px}
.group .switch{text-transform:none}
.row.option{padding-left:32px}
label.grow{cursor:pointer}
.pad{padding:0 16px 16px}
/* Visibility: one coloured level button per row; rooms are cards that open into an inset panel. */
.vtools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:0 16px 12px}
.vtools input{flex:1;min-width:200px;width:auto}
.vfloor{display:flex;align-items:center;gap:12px;padding:14px 16px 8px;font-size:12px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--secondary-text-color)}
.vfloor .lvl{text-transform:none;letter-spacing:0}
.vroom{margin:0 12px 8px;border:1px solid var(--divider-color);border-radius:12px;overflow:hidden}
.vroom.open{border-color:rgba(var(--rgb-primary-color,3,169,244),.45)}
.vlist{padding-bottom:8px}
.vrow{display:flex;align-items:center;gap:12px;padding:10px 12px 10px 14px;min-height:54px;box-sizing:border-box}
.vrow.clickable{cursor:pointer}
.vrow.clickable:hover,.vrow.clickable:focus-visible{background:var(--secondary-background-color);outline:none}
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
.tabs{overflow-x:auto;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tabs button{white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.tabs .count{font-size:12px;font-weight:400;opacity:.75}
.tabs .count.need{color:var(--warning-color,#ffa600);opacity:1}
.tabs .dot{width:7px;height:7px;border-radius:50%;background:var(--primary-color);flex:none}
@media (max-width:600px){.tabs.editor button{flex:none;padding:12px 14px}}
.chead{display:flex;align-items:center;gap:12px;padding:14px 16px 10px}
.ctitle{font-size:16px;font-weight:500}
.chead .sub{margin-top:2px}
.hint{margin:0;padding:0 16px 12px;font-size:13px;color:var(--secondary-text-color);line-height:1.4}
.listhead.end{justify-content:flex-end}
.badge.on{background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.warn-text{color:var(--warning-color,#ffa600)}
.secretbox{display:flex;gap:8px;align-items:center;margin-top:12px;padding:12px;border-radius:12px;background:var(--secondary-background-color)}
.secretbox .secret{flex:1;font-size:18px}
.qr{display:block;width:min(260px,70vw);height:auto;margin:16px auto 8px;border-radius:12px;image-rendering:pixelated}
.qr.expired{opacity:.15}
.qrinfo{text-align:center;color:var(--secondary-text-color);font-size:14px;min-height:20px}
.qrhost{text-align:center;color:var(--secondary-text-color);font-size:12px;overflow-wrap:anywhere}
.roleline .off{color:var(--warning-color,#ffa600)}
.row.nowrap{flex-wrap:nowrap}
.chipline{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
.row.nowrap .grow{min-width:0}
/* HA's own icons for rooms, floors and pages, in a soft circle like HA's area and dashboard lists. */
.vicon{flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--secondary-background-color);color:var(--secondary-text-color);--mdc-icon-size:20px}
.vroom.open>.vrow .vicon{background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.vfloor ha-icon{--mdc-icon-size:18px;color:var(--secondary-text-color);flex:none}
.row>.vicon{margin-right:-2px}
.row.builtin{background:rgba(var(--rgb-primary-color,3,169,244),.04)}
.danger-zone{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:16px}
input[type=password],input[type=datetime-local],input[type=number]{font:inherit;color:inherit;background:var(--secondary-background-color);border:1px solid var(--divider-color);border-radius:8px;padding:8px 10px;min-height:44px;box-sizing:border-box;width:100%;max-width:100%}
input[type=number]{width:96px}
.fields{display:flex;flex-wrap:wrap;gap:12px 16px;padding:0 16px 16px}
.fields>div{flex:1;min-width:200px}
.pw{display:flex;gap:8px;align-items:center}
.pw input{flex:1;min-width:0}
.secret{font-family:var(--code-font-family,monospace);font-size:16px;letter-spacing:.03em;overflow-wrap:anywhere}
.quick{display:flex;flex-wrap:wrap;gap:6px;padding:0 16px 12px}
.chip.on{background:rgba(var(--rgb-primary-color,3,169,244),.15);color:var(--primary-color)}
.chip.bad{color:var(--error-color,#db4437)}
.avatar{overflow:hidden}
.avatar img{width:100%;height:100%;object-fit:cover}
.avatar.big{width:72px;height:72px;font-size:28px}
.picture{display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:0 16px 16px}
/* Dropdown button and its menu: drawn by the panel so they follow the HA theme everywhere. */
.dd{font:inherit;color:inherit;background:var(--secondary-background-color);border:1px solid var(--divider-color);border-radius:8px;padding:8px 8px 8px 12px;min-height:44px;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;cursor:pointer;max-width:100%;text-align:left}
.dd span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dd svg{width:20px;height:20px;fill:var(--secondary-text-color);flex:none}
.dd:disabled{opacity:.5;cursor:default}
.dd.wide{width:100%}
.dd:focus-visible,.tri:focus-visible,.cal button:focus-visible,.menu button:focus-visible{outline:2px solid var(--primary-color);outline-offset:1px}
.scrim{position:fixed;inset:0;z-index:10;background:transparent}
.scrim.dim{background:rgba(0,0,0,.45)}
.menu{position:fixed;z-index:11;background:var(--card-background-color);color:var(--primary-text-color);border:1px solid var(--divider-color);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.3);padding:6px 0;max-height:min(360px,60vh);overflow:auto;min-width:180px;box-sizing:border-box}
.menu button{display:flex;flex-direction:column;align-items:flex-start;width:100%;border:0;background:none;color:inherit;font:inherit;text-align:left;padding:10px 16px;cursor:pointer;min-height:44px}
.menu button:hover,.menu button:focus{background:var(--secondary-background-color);outline:none}
.menu button[aria-selected=true]{color:var(--primary-color);font-weight:500}
.menu button small{color:var(--secondary-text-color);font-size:12px;font-weight:400}
.dialog{position:fixed;z-index:11;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;background:var(--card-background-color);color:var(--primary-text-color);border-radius:var(--ha-dialog-border-radius,24px);box-shadow:0 12px 40px rgba(0,0,0,.4);padding:24px}
.dialog h2{margin:0 0 12px;font-size:20px;font-weight:400}
.dialog p{margin:0 0 8px;line-height:1.45;color:var(--secondary-text-color)}
.dialog ul{margin:8px 0 0;padding-left:20px;line-height:1.6}
.dialog .actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px;flex-wrap:wrap}
.dcheck{display:flex;gap:12px;align-items:flex-start;margin-top:16px;padding:12px;border-radius:12px;background:var(--secondary-background-color);cursor:pointer}
.dcheck input{width:20px;height:20px;margin:2px 0 0;accent-color:var(--primary-color);flex:none}
.dcheck>span{display:flex;flex-direction:column;gap:2px}
.btn.danger.fill{background:var(--error-color,#db4437);border-color:var(--error-color,#db4437);color:#fff}
@media (max-width:600px){.menu.sheet{left:0!important;right:0!important;bottom:0!important;top:auto!important;width:100%!important;border-radius:16px 16px 0 0;max-height:70vh;padding-bottom:16px}}
/* Date and time picker. */
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin:8px 0}
.cal span{font-size:12px;text-align:center;color:var(--secondary-text-color);padding:4px 0}
.cal button{font:inherit;border:0;background:none;color:inherit;border-radius:50%;aspect-ratio:1;cursor:pointer;min-height:36px}
.cal button:hover{background:var(--secondary-background-color)}
.cal button.today{box-shadow:inset 0 0 0 1px var(--primary-color)}
.cal button.picked{background:var(--primary-color);color:var(--text-primary-color,#fff)}
.cal button:disabled{opacity:.35;cursor:default}
.month{display:flex;align-items:center;gap:8px}
.month strong{flex:1;font-weight:500;text-align:center}
.time{display:flex;align-items:center;gap:8px;justify-content:center}
.time input{width:64px;text-align:center;font:inherit;font-size:20px;color:inherit;background:var(--secondary-background-color);border:1px solid var(--divider-color);border-radius:8px;padding:6px;min-height:44px;box-sizing:border-box}
/* "All" checkbox for a whole section or group: square, labelled, unlike the round switches of single options. */
.tri{display:inline-flex;align-items:center;gap:8px;font:inherit;font-size:14px;font-weight:500;color:var(--primary-color);background:none;border:1px solid var(--divider-color);border-radius:8px;padding:6px 12px 6px 8px;cursor:pointer;min-height:36px;text-transform:none;letter-spacing:0;flex:none}
.tri i{width:18px;height:18px;border-radius:4px;border:2px solid var(--primary-color);display:grid;place-items:center;box-sizing:border-box}
.tri i svg{width:14px;height:14px;fill:var(--text-primary-color,#fff)}
.tri[aria-checked=true] i,.tri[aria-checked=mixed] i{background:var(--primary-color)}
.filter{padding:0 16px 12px}
@media (max-width:600px){
  main{padding:12px 12px 64px}
  .tabs button{flex:1}
  .level .grow{flex-basis:100%}
  .bar .btn.primary{padding:8px 14px}
  .person select,.person>div>.dd{margin-left:52px}
  .row.person{flex-wrap:nowrap}
  .row.person .grow{min-width:0}
  .row.person>.chev{display:none}
}
`;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter(child => child != null));
  return node;
}

function svg(path, cls) {
  const node = document.createElementNS ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement('svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('aria-hidden', 'true');
  if (cls) node.setAttribute('class', cls);
  const p = document.createElementNS ? document.createElementNS('http://www.w3.org/2000/svg', 'path') : document.createElement('path');
  p.setAttribute('d', path);
  node.append(p);
  return node;
}


function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

class AccessManagerPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this.tab = 'users';
    this.data = null;
    this.editing = null;
    this.editingUser = null;
    this.overlay = null;  // The open dropdown, date picker or dialog (drawn by the panel, themed).
    this.message = {text: 'Loading…', error: false};
    this.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.overlay) { event.preventDefault(); this.dismiss(); }
    });
  }

  // Overlays ------------------------------------------------------------------------------
  dismiss(result = false) {
    const overlay = this.overlay;
    this.overlay = null;
    this.render();
    overlay?.resolve?.(result);
    overlay?.anchor?.focus?.();
  }

  // A themed confirmation dialog; resolves true when confirmed.
  ask({title, text, items, confirm = 'Confirm', danger = false, check = null, secret = null, cancel = true}) {
    return new Promise(resolve => {
      this.overlay = {kind: 'dialog', title, text, items, confirm, danger, check, secret, cancel, resolve};
      this.render();
      this.shadowRoot.querySelector?.('.dialog .confirm')?.focus?.();
    });
  }

  // A themed dropdown: a button that opens the panel's own menu.
  dropdown(value, options, onPick, {label, disabled = false, wide = false} = {}) {
    const current = options.find(option => option.value === value);
    return el('button', {type: 'button', class: `dd${wide ? ' wide' : ''}`, 'aria-label': label, 'aria-haspopup': 'listbox',
      disabled, onclick: event => { event.stopPropagation(); this.openMenu(event.currentTarget, options, value, onPick, label); }},
      el('span', {}, current ? current.label : 'Choose…'), svg(ICONS.down));
  }

  openMenu(anchor, options, value, onPick, label) {
    this.overlay = {kind: 'menu', anchor, rect: anchor.getBoundingClientRect?.(), options, value, onPick, label};
    this.render();
    const items = [...(this.shadowRoot.querySelectorAll?.('.menu button') || [])];
    (items.find(item => item.getAttribute('aria-selected') === 'true') || items[0])?.focus?.();
  }

  // One button for a room's, device's or entity's level: coloured by level, opening a menu.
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
      'aria-label': described, title: described, disabled: this.editing && !this.editing.editable,
      onclick: event => { event.stopPropagation(); this.openMenu(event.currentTarget, options, current, onPick, label); }},
      mixed ? null : svg(icons[value]), prefix ? el('span', {class: 'pre'}, prefix) : null, el('span', {}, text),
      some ? el('small', {}, 'some') : null, svg(ICONS.down, 'caret'));
  }

  // A label with its "?" after it, both centred on one line (the shared help-icon spec).
  labelled(text, help, about) {
    return help ? el('span', {class: 'hl'}, el('span', {}, text), this.help(help, about)) : text;
  }

  // A small "?" that explains a setting or section. With a mouse it shows while hovered (and
  // while focused, for keyboards); clicking leaves nothing open. On touch screens a tap shows it
  // until the next tap anywhere or a scroll. It's drawn outside render(), so redraws close it.
  help(text, about = 'this') {
    if (!text) return null;
    return el('button', {type: 'button', class: 'help', 'aria-label': `About ${about}`, 'aria-description': text,
      onpointerenter: event => { if (event.pointerType === 'mouse') this.showTip(event.currentTarget, text); },
      onpointerleave: event => { if (event.pointerType === 'mouse') this.hideTip(); },
      onfocus: event => { if (!this._tipTouch) this.showTip(event.currentTarget, text); },
      onblur: () => { if (!this._tipTouch) this.hideTip(); },
      onpointerdown: event => { this._tipTouch = event.pointerType !== 'mouse'; },
      onclick: event => {
        event.preventDefault(); event.stopPropagation();
        if (!this._tipTouch) return;
        const anchor = event.currentTarget;
        if (this._tip?.anchor === anchor) { this.hideTip(); return; }
        this.showTip(anchor, text);
        // Closed by the next tap anywhere or a scroll.
        // A tap on the same "?" is left to its click, which closes it.
        const close = event => { if (!event?.composedPath?.().includes(anchor)) this.hideTip(); };
        this._tip.off = () => { globalThis.removeEventListener?.('pointerdown', close, true); globalThis.removeEventListener?.('scroll', close, true); };
        setTimeout(() => { if (this._tip?.anchor === anchor) {
          globalThis.addEventListener?.('pointerdown', close, true); globalThis.addEventListener?.('scroll', close, true); } }, 0);
      }}, svg(ICONS.help));
  }

  showTip(anchor, text) {
    this.hideTip();
    const r = anchor.getBoundingClientRect?.() || {left: 16, bottom: 80, top: 80};
    const room = typeof innerWidth === 'undefined' ? 320 : innerWidth;
    const width = Math.min(300, room - 16);
    const left = Math.max(8, Math.min(r.left - 12, room - width - 8));
    const below = typeof innerHeight === 'undefined' || r.bottom < innerHeight * 0.6;
    const node = el('div', {class: 'tip', role: 'tooltip',
      style: `left:${left}px;` + (below ? `top:${r.bottom + 8}px` : `bottom:${innerHeight - r.top + 8}px`)}, text);
    this.shadowRoot.append(node);
    this._tip = {anchor, node};
  }

  hideTip() {
    const tip = this._tip;
    if (!tip) return;
    this._tip = null;
    tip.off?.();
    tip.node.remove?.();
  }

  // A themed date-and-time picker for a local "YYYY-MM-DDTHH:MM" value ('' = empty).
  datePicker(value, onPick, {label, placeholder, disabled = false} = {}) {
    return el('button', {type: 'button', class: 'dd wide', 'aria-label': label, 'aria-haspopup': 'dialog', disabled,
      onclick: event => {
        const anchor = event.currentTarget;
        const base = value ? new Date(value) : new Date();
        if (!value) base.setMinutes(0, 0, 0);
        this.overlay = {kind: 'date', anchor, label, onPick, picked: value ? new Date(value) : null,
          view: new Date(base.getFullYear(), base.getMonth(), 1), hour: base.getHours(), minute: base.getMinutes()};
        this.render();
      }},
      el('span', {}, value ? when(fromLocalInput(value)) : placeholder), svg(ICONS.calendar));
  }

  renderOverlay() {
    const o = this.overlay;
    if (!o) return null;
    if (o.kind === 'dialog') {
      return [el('div', {class: 'scrim dim', onclick: () => this.dismiss(false)}),
        el('div', {class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': o.title},
          el('h2', {}, o.title), o.text ? el('p', {}, o.text) : null,
          o.items?.length ? el('ul', {}, o.items.map(item => el('li', {}, item))) : null,
          o.secret ? el('div', {class: 'secretbox'}, el('span', {class: 'secret'}, o.secret),
            el('button', {type: 'button', class: 'btn', onclick: async e => {
              const button = e.currentTarget;
              try { await navigator.clipboard.writeText(o.secret); button.textContent = 'Copied'; return; } catch (err) { /* blocked */ }
              // Fallback for browsers or app views that block the clipboard API.
              const area = document.createElement('textarea');
              area.value = o.secret;
              area.setAttribute('readonly', '');
              area.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
              document.body.append(area);
              area.select();
              const copied = document.execCommand?.('copy');
              area.remove();
              button.textContent = copied ? 'Copied' : 'Select and copy';
            }}, 'Copy')) : null,
          o.check ? el('label', {class: 'dcheck'},
            el('input', {type: 'checkbox', checked: o.check.checked, onchange: e => { o.check.checked = e.target.checked; }}),
            el('span', {}, el('span', {class: 'title'}, o.check.label), o.check.sub ? el('span', {class: 'sub'}, o.check.sub) : null)) : null,
          el('div', {class: 'actions'},
            o.cancel ? el('button', {class: 'btn text', onclick: () => this.dismiss(false)}, 'Cancel') : null,
            el('button', {class: `btn confirm ${o.danger ? 'danger fill' : 'primary'}`, onclick: () => this.dismiss(true)}, o.confirm)))];
    }
    if (o.kind === 'signin') {
      const left = Math.max(0, Math.ceil((o.expires - Date.now()) / 1000));
      return [el('div', {class: 'scrim dim', onclick: () => this.dismiss(true)}),
        el('div', {class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title},
          el('h2', {}, o.title),
          el('p', {}, this.labelled('Scan with their phone’s camera, then tap Sign in.', 'Works once. It opens in their phone’s browser, not the Home Assistant app.', 'the sign-in code')),
          o.error ? el('p', {class: 'warn'}, o.error)
            : o.url ? [el('img', {class: `qr${left ? '' : ' expired'}`, src: qrImage(o.url), alt: `Sign-in code for ${o.name}`}),
              el('div', {class: 'qrinfo', id: 'qr-left', role: 'timer'}, left ? `Expires in ${left} s` : 'Expired'),
              el('div', {class: 'qrhost'}, new URL(o.url).host)]
            : el('div', {class: 'qrinfo'}, 'Making a code…'),
          o.password ? (o.showPassword ? el('div', {class: 'secretbox'}, el('span', {class: 'secret'}, o.password))
            : el('div', {style: 'text-align:center'}, el('button', {type: 'button', class: 'btn text',
              onclick: () => { o.showPassword = true; this.render(); }}, 'Show the password instead'))) : null,
          el('div', {class: 'actions'},
            el('button', {class: 'btn text', disabled: !!o.url && left > 0, onclick: () => this.newCode(o)}, 'New code'),
            el('button', {class: 'btn confirm primary', onclick: () => this.dismiss(true)}, 'Done')))];
    }
    if (o.kind === 'menu') {
      const r = o.rect || {left: 16, bottom: 80, top: 80, width: 200};
      const below = typeof innerHeight === 'undefined' || r.bottom < innerHeight * 0.6;
      // Keep the menu on screen: right-align it with its button when it would run off the edge.
      const width = Math.max(180, r.width);
      const room = typeof innerWidth === 'undefined' ? Infinity : innerWidth;
      const left = r.left + width > room - 8 ? Math.max(8, r.left + r.width - width) : Math.max(8, r.left);
      const style = `left:${left}px;min-width:${width}px;max-width:calc(100vw - 16px);` +
        (below ? `top:${r.bottom + 4}px` : `bottom:${(typeof innerHeight === 'undefined' ? 0 : innerHeight) - r.top + 4}px`);
      const move = (event, step) => {
        const items = [...this.shadowRoot.querySelectorAll('.menu button')];
        const at = items.indexOf(this.shadowRoot.activeElement);
        items[(at + step + items.length) % items.length]?.focus();
        event.preventDefault();
      };
      return [el('div', {class: 'scrim', onclick: () => this.dismiss()}),
        el('div', {class: 'menu sheet', role: 'listbox', 'aria-label': o.label, style,
          onkeydown: e => e.key === 'ArrowDown' ? move(e, 1) : e.key === 'ArrowUp' ? move(e, -1) : null},
          o.options.map(option => el('button', {type: 'button', role: 'option', 'aria-selected': String(option.value === o.value),
            onclick: () => { this.overlay = null; o.onPick(option.value); if (this.overlay === null) this.render(); }},
            option.label, option.sub ? el('small', {}, option.sub) : null)))];
    }
    // Date picker: a month grid (weeks start on Monday) and the time.
    const view = o.view;
    const first = (new Date(view.getFullYear(), view.getMonth(), 1).getDay() + 6) % 7;
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    const today = new Date();
    const same = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    const shift = months => { o.view = new Date(view.getFullYear(), view.getMonth() + months, 1); this.render(); };
    const clamp = (value, max) => Math.min(max, Math.max(0, Number.parseInt(value, 10) || 0));
    const finish = () => {
      const base = o.picked || new Date();
      const picked = new Date(base.getFullYear(), base.getMonth(), base.getDate(), o.hour, o.minute);
      this.overlay = null;
      o.onPick(toLocalInput(picked.toISOString()));
      if (this.overlay === null) this.render();
    };
    return [el('div', {class: 'scrim dim', onclick: () => this.dismiss()}),
      el('div', {class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.label},
        el('h2', {}, o.label),
        el('div', {class: 'month'},
          el('button', {class: 'ibtn', 'aria-label': 'Previous month', onclick: () => shift(-1)}, svg(ICONS.left)),
          el('strong', {}, view.toLocaleDateString([], {month: 'long', year: 'numeric'})),
          el('button', {class: 'ibtn', 'aria-label': 'Next month', onclick: () => shift(1)}, svg(ICONS.right))),
        el('div', {class: 'cal'},
          WEEKDAYS.map(day => el('span', {}, day)),
          Array.from({length: first}, () => el('span', {})),
          Array.from({length: days}, (_, i) => {
            const date = new Date(view.getFullYear(), view.getMonth(), i + 1);
            return el('button', {type: 'button', class: `${same(date, today) ? 'today' : ''} ${same(date, o.picked) ? 'picked' : ''}`.trim(),
              'aria-pressed': String(!!same(date, o.picked)), 'aria-label': date.toLocaleDateString([], {dateStyle: 'full'}),
              onclick: () => { o.picked = date; this.render(); }}, String(i + 1));
          })),
        el('div', {class: 'time'},
          el('input', {type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': 'Hour', value: String(o.hour).padStart(2, '0'),
            onchange: e => { o.hour = clamp(e.target.value, 23); e.target.value = String(o.hour).padStart(2, '0'); }}),
          el('strong', {}, ':'),
          el('input', {type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': 'Minute', value: String(o.minute).padStart(2, '0'),
            onchange: e => { o.minute = clamp(e.target.value, 59); e.target.value = String(o.minute).padStart(2, '0'); }})),
        el('div', {class: 'actions'},
          el('button', {class: 'btn text', onclick: () => { this.overlay = null; o.onPick(''); if (this.overlay === null) this.render(); }}, 'Clear'),
          el('button', {class: 'btn text', onclick: () => this.dismiss()}, 'Cancel'),
          el('button', {class: 'btn primary', onclick: finish}, 'Done')))];
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this.menuButton) this.menuButton.hass = hass;
    if (first) this.load();
  }

  // HA sets `narrow` on phones, where the sidebar is hidden: show HA's own ☰ button to open it.
  set narrow(narrow) {
    if (this._narrow === narrow) return;
    this._narrow = narrow;
    if (narrow && !this.menuButton) {
      this.menuButton = document.createElement('ha-menu-button');
      this.menuButton.hass = this._hass;
    }
    if (this.menuButton) this.menuButton.narrow = narrow;
    if (this._hass) this.render();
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
    return this.data.roles.find(role => role.id === id)?.name || id;
  }

  members(roleId) {
    return this.data.users.filter(user => !user.admin && user.role === roleId);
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
    if (role.default_duration) facts.push({text: `Access for ${durationText(role.default_duration)}`});
    if (role.local_only) facts.push({text: 'Local network only'});
    if (role.limits && Object.keys(role.limits).length) facts.push({text: 'Limits'});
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
    const top = el('div', {class: 'top'},
      el('div', {class: 'bar'},
        editing
          ? el('button', {class: 'ibtn', 'aria-label': 'Back', title: 'Back', onclick: () => this.close()}, svg(ICONS.back))
          : this._narrow ? this.menuButton : null,
        el('h1', {}, title),
        editing ? el('button', {class: 'btn primary', id: 'save', disabled: user ? !this.canSaveUser() : !this.canSave(),
          onclick: () => user ? this.saveUser(user) : this.save(draft)}, this.busy ? 'Saving…' : 'Save') : null),
      editing ? this.editorTabs() : el('div', {class: 'tabs', role: 'tablist'},
        [['users', 'Users'], ['roles', 'Roles'], ['history', 'History']].map(([id, text]) => el('button', {role: 'tab',
          'aria-selected': String(this.tab === id), onclick: () => { this.tab = id; this.say(''); this.render(); }}, text))));
    const status = this.message.text ? el('div', {class: `status${this.message.error ? ' error' : ''}`, role: 'status'}, this.message.text) : null;
    // Untested Home Assistant version, or parts of HA that weren't found: shown on every page.
    const compat = this.data?.compat;
    const warning = compat && !compat.ok ? el('div', {class: 'notice', role: 'alert'},
      el('div', {class: 'title'}, 'Access may not work correctly on this Home Assistant version'),
      el('div', {class: 'sub'}, compat.message || `Home Assistant ${compat.ha_version}; tested on ${compat.tested.join(' and ')}.`)) : null;
    const body = !this.data ? null : user ? this.renderUserEditor() : editing ? this.renderEditor()
      : this.tab === 'users' ? this.renderUsers() : this.tab === 'history' ? this.renderHistory() : this.renderRoles();
    const wide = !!this.data && (user ? user.tab === 'access' : editing || this.tab === 'users');
    this.hideTip();
    this.shadowRoot.replaceChildren(el('style', {}, css), top, el('main', {class: wide ? '' : 'single'}, warning, status, body),
      ...[this.renderOverlay()].flat().filter(Boolean));
  }

  // Tabs of the open editor. Each shows a short count and a dot when it has unsaved changes.
  editorTabs() {
    const draft = this.editingUser || this.editing;
    const tabs = this.editingUser ? this.userTabs() : this.roleTabs();
    return el('div', {class: 'tabs editor', role: 'tablist'}, tabs.map(([id, text, count, changed, need]) =>
      el('button', {role: 'tab', 'aria-selected': String(draft.tab === id), 'aria-label': [text, count, changed ? 'changed' : null].filter(Boolean).join(', '),
        onclick: () => { draft.tab = id; this.render(); if (typeof window !== 'undefined') window.scrollTo?.(0, 0); }},
        text, count ? el('span', {class: `count${need ? ' need' : ''}`}, count) : null,
        changed ? el('span', {class: 'dot', title: 'Changed'}) : null)));
  }

  roleTabs() {
    const draft = this.editing;
    const now = this.roleParts(draft), was = draft.savedParts || {};
    const shown = this.visibleRooms(draft).length;
    const pages = this.data.pages.filter(page => this.pageOn(draft, page.url_path)).length;
    const features = FLAGS.filter(flag => draft[flag]).length;
    return [
      ['rooms', 'Rooms', `${shown}/${this.data.areas.length}`, now.rooms !== was.rooms],
      ['pages', 'Pages', `${pages}/${this.data.pages.length}`, now.pages !== was.pages],
      ['features', 'Features', `${features}/${FLAGS.length}`, now.features !== was.features],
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
    return el('ha-icon', {icon: name || fallback});
  }

  // A card's title, with its explanation behind "?"; `sub` is for short facts that change (counts).
  cardHead(title, help, extra, sub) {
    return el('div', {class: 'chead'},
      el('div', {class: 'grow'}, el('div', {class: 'ctitle'}, this.labelled(title, help, title)), sub ? el('div', {class: 'sub'}, sub) : null), extra);
  }

  renderUsers() {
    const hiddenIds = new Set(this.data.hidden_users || []);
    const people = this.data.users.filter(user => !user.admin && !hiddenIds.has(user.id));
    const hidden = this.data.users.filter(user => !user.admin && hiddenIds.has(user.id));
    const admins = this.data.users.filter(user => user.admin);
    const avatar = user => this.avatar(user);
    const setHidden = (user, on) => this.act(() => this.call({type: 'access_manager/hide_user', user_id: user.id, hidden: on}),
      on ? `${user.name} moved to Hidden users. Their access is unchanged.` : `${user.name} is back in People.`);
    const personRow = user => {
      const isHidden = hiddenIds.has(user.id);
      // The row only names the role; it's changed in the user's editor (Access tab), where saving asks first.
      const sub = user.role === 'mixed' ? 'In several groups' : '';
      const label = isHidden ? `Show ${user.name} in People` : `Move ${user.name} to Hidden users`;
      const stop = event => event.stopPropagation();  // The hide button inside a row doesn't open the user.
      return el('div', {class: 'row person clickable', tabindex: '0', role: 'button', 'aria-label': `Edit ${user.name}`,
        onclick: () => this.editUser(user), onkeydown: e => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.editUser(user))},
        avatar(user),
        el('div', {class: 'grow'},
          el('div', {class: 'title'}, user.name),
          sub ? el('div', {class: 'sub'}, sub) : null,
          this.userChips(user)),
        el('button', {class: 'ibtn', 'aria-label': label, title: label, disabled: this.busy, onclick: e => { stop(e); setHidden(user, !isHidden); }},
          svg(isHidden ? ICONS.eye : ICONS.eyeOff)),
        el('span', {class: 'badge'}, user.role === 'mixed' ? 'Several groups' : this.roleName(user.role)),
        svg(ICONS.chevron, 'chev'));
    };
    const open = this.hiddenOpen;
    const toggle = () => { this.hiddenOpen = !this.hiddenOpen; this.render(); };
    const ending = this.endingNotice();
    return [
      this.temporaryNotice(),
      el('div', {class: 'listhead end'},
        el('button', {class: 'btn primary', onclick: () => this.editUser(null)}, svg(ICONS.plus), 'New user')),
      el('div', {class: 'cols'}, el('div', {class: 'colw'},
      el('section', {class: 'card'},
        this.cardHead('People'),
        people.length ? people.map(personRow) : el('div', {class: 'empty'},
          hidden.length ? 'Everyone is in Hidden users.' : 'No non-admin users yet. Add one with New user.')),
      hidden.length ? el('section', {class: 'card'},
        el('div', {class: 'head clickable', role: 'button', tabindex: '0', 'aria-expanded': String(!!open), onclick: toggle,
          onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle())},
          el('div', {class: 'grow'}, el('div', {class: 'ctitle'}, this.labelled(`Hidden users (${hidden.length})`, 'Accounts you moved out of the way, such as add-on users. Their access stays the same.', 'Hidden users'))),
          svg(open ? ICONS.up : ICONS.down, 'chev')),
        open ? hidden.map(personRow) : null) : null),
      el('div', {class: 'colw'}, ending,
      admins.length ? el('section', {class: 'card'},
        this.cardHead('Administrators', 'Full access to everything, including settings.'),
        admins.map(user => el('div', {class: 'row clickable nowrap', tabindex: '0', role: 'button', 'aria-label': `Edit ${user.name}`,
          onclick: () => this.editUser(user), onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), this.editUser(user))},
          avatar(user),
          el('div', {class: 'grow'}, el('div', {class: 'title'}, user.self ? `${user.name} (you)` : user.name), this.userChips(user)),
          el('span', {class: 'badge'}, user.owner ? 'Owner' : 'Administrator'), svg(ICONS.chevron, 'chev')))) : null)),
    ];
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
         self: user.self, local_only: user.local_only, enabled: user.enabled, mixed: user.role === 'mixed',
         role: user.admin || user.role === 'mixed' ? full : user.role,
         starts: toLocalInput(user.starts_at), ends: toLocalInput(user.ends_at), temporary: !!user.temporary_password,
         person_id: user.person_id, person_trackers: user.person_trackers || 0, picture: user.picture || null,
         original: user, tab: 'account'}
      : {id: null, name: '', username: '', hadLogin: false, password: randomPassword(), changePassword: true, require: true,
         admin: false, owner: false, self: false, local_only: false, enabled: true, mixed: false, role: this.defaultRole(),
         starts: '', ends: '', person_id: null, picture: null, original: null, tab: 'account'};
    const draft = this.editingUser;
    const startHours = !user && this.data.roles.find(role => role.id === draft.role)?.default_duration;
    if (startHours) this.applyDuration(draft, startHours);
    draft.saved = this.userSnapshot(draft);
    draft.savedParts = this.userParts(draft);
    this.render();
    if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
  }

  userParts(draft) {
    return {
      account: JSON.stringify([draft.name.trim(), draft.username.trim(), draft.changePassword ? [draft.password, draft.require] : null, draft.picture]),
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
      (!draft.changePassword || draft.password.length >= 8) && (this.userDirty() || !draft.id);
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
    const updateSave = () => { const save = this.shadowRoot.querySelector('#save'); if (save) save.disabled = !this.canSaveUser(); };
    const field = (label, key, attrs = {}) => el('div', {},
      el('label', {class: 'field', for: `u-${key}`}, label),
      el('input', {type: 'text', id: `u-${key}`, value: draft[key], ...attrs,
        oninput: e => { draft[key] = e.target.value; updateSave(); }}));
    const roleOf = id => this.data.roles.find(role => role.id === id);
    const roleDefault = draft.admin ? null : roleOf(draft.role)?.default_duration;
    const byRole = !draft.admin && !!roleOf(draft.role)?.local_only;  // The role requires Local network only.

    // Password: Access sets a temporary one, shows it once after saving, and never keeps it.
    let password;
    const askNew = this.toggleRow('Ask for a new password at first sign-in', draft.self ? 'Not for your own account' : null,
      draft.require && !draft.self, on => { draft.require = on; updateSave(); refresh(); }, draft.self, false, '', null,
      'Their HA app asks them to choose their own password before going on.');
    if (draft.changePassword) {
      password = [el('div', {class: 'fields'}, el('div', {},
        el('label', {class: 'field', for: 'u-password'}, this.labelled(draft.id ? 'New password' : 'Password', 'Shown once after saving, so you can send it. Access doesn’t keep it.', 'the password')),
        el('div', {class: 'pw'},
          el('input', {type: draft.admin ? 'password' : 'text', id: 'u-password', value: draft.password,
            autocomplete: 'new-password', class: draft.admin ? '' : 'secret',
            oninput: e => { draft.password = e.target.value; updateSave(); }}),
          el('button', {type: 'button', class: 'btn', onclick: () => { draft.password = randomPassword(); refresh(); }}, 'Generate'),
          draft.id ? el('button', {type: 'button', class: 'btn text', onclick: () => { draft.changePassword = false; draft.password = ''; refresh(); }}, 'Cancel') : null),
        draft.password && draft.password.length < 8 ? el('div', {class: 'sub warn', style: 'margin-top:6px'}, 'Use at least 8 characters.') : null)),
        askNew];
    } else {
      const state = !draft.hadLogin ? 'No login yet'
        : draft.temporary ? (draft.require ? 'Temporary: they’ll be asked to change it' : 'Temporary: not changed yet')
        : 'Set by them, or outside Access';
      password = el('div', {class: 'row'},
        el('div', {class: 'grow'}, el('div', {class: 'sub'}, 'Password'),
          el('div', {class: `title${draft.temporary ? ' warn-text' : ''}`}, state)),
        el('button', {type: 'button', class: 'btn', onclick: () => {
          draft.changePassword = true; draft.password = randomPassword(); draft.require = !draft.admin && !draft.self; refresh(); }},
          draft.hadLogin ? 'Reset password' : 'Set password'),
        draft.id && !draft.admin && !locked && draft.original?.enabled !== false && !this.userDirty()
          ? el('button', {type: 'button', class: 'btn', title: 'A one-time code that signs their phone’s browser in',
            onclick: () => this.signIn({id: draft.id, name: draft.name.trim()})}, 'Sign-in QR') : null);
    }

    const status = !draft.enabled ? 'Off: they can’t sign in.'
      : draft.ends && new Date(draft.ends) <= new Date() ? 'Ended: they can’t sign in until you move the end date.'
      : draft.starts && new Date(draft.starts) > new Date() ? `They can sign in from ${when(fromLocalInput(draft.starts))}${draft.ends ? ` until ${when(fromLocalInput(draft.ends))}` : ''}.`
      : draft.ends ? `They can sign in until ${when(fromLocalInput(draft.ends))}, then are signed out everywhere.` : 'No time limit.';
    const dateField = (label, key, placeholder) => el('div', {},
      el('div', {class: 'field'}, label),
      this.datePicker(draft[key], value => { draft[key] = value; refresh(); }, {label, placeholder, disabled: locked}));
    const quick = [[0, 'No end'], ...(roleDefault ? [[roleDefault, `Role default (${durationText(roleDefault)})`]] : []),
      [24, '1 day'], [168, '1 week'], [720, '30 days']];
    const roles = [{id: this.data.full_access, name: HA_DEFAULT}, ...this.data.roles];

    if (draft.tab === 'access') return [el('div', {class: 'cols'}, el('div', {class: 'colw'},
      el('section', {class: 'card'},
        this.cardHead('Role and permissions'),
        draft.admin ? null : el('div', {class: 'fields'}, el('div', {},
          el('div', {class: 'field'}, 'Role'),
          this.dropdown(draft.role, roles.map(option => ({value: option.id, label: option.name,
            sub: option.default_duration ? `Default access: ${durationText(option.default_duration)}` : null})), value => {
            draft.role = value; draft.mixed = false;
            const hours = roleOf(draft.role)?.default_duration;
            if (hours && !locked) this.applyDuration(draft, hours);
            refresh();
          }, {label: 'Role', wide: true}),
          draft.mixed ? el('div', {class: 'sub', style: 'margin-top:6px'}, this.labelled('In several groups now', 'Saving gives them only the role picked here.', 'several groups')) : null)),
        this.toggleRow('Administrator', locked ? 'Can’t be changed for the owner or yourself' : null,
          draft.admin, on => { draft.admin = on; if (on && draft.changePassword) draft.password = ''; refresh(); }, locked,
          false, '', null, 'Full access to everything, including settings.'),
        byRole ? this.toggleRow('Local network only', `Set by the ${this.roleName(draft.role)} role`, true, () => {}, true)
          : this.toggleRow('Local network only', null, draft.local_only,
            on => { draft.local_only = on; refresh(); }, draft.owner, false, '', null, 'They can only sign in from your home network.'))),
      el('div', {class: 'colw'}, el('section', {class: 'card'},
        this.cardHead('When they can sign in', 'Outside these dates they’re turned off and signed out everywhere.'),
        this.toggleRow('Can sign in', locked ? 'The owner and you are always on' : null,
          draft.enabled, on => { draft.enabled = on; refresh(); }, locked),
        el('div', {class: 'fields', style: 'padding-top:12px'}, dateField('From', 'starts', 'Now'), dateField('Until', 'ends', 'No end')),
        locked ? null : el('div', {class: 'quick'}, quick.map(([hours, text]) =>
          el('button', {type: 'button', class: 'btn text', onclick: () => { this.applyDuration(draft, hours); refresh(); }}, text))),
        el('div', {class: 'row'}, el('div', {class: 'sub'}, status)))))];

    return [
      el('section', {class: 'card'},
        this.cardHead('Login'),
        el('div', {class: 'picture'},
          this.avatar(draft, true, draft.picture),
          el('label', {class: 'btn'}, draft.picture ? 'Change picture' : 'Add picture',
            el('input', {type: 'file', accept: 'image/*', style: 'display:none', onchange: e => this.uploadPicture(draft, e.target.files?.[0])})),
          draft.picture ? el('button', {type: 'button', class: 'btn text', onclick: () => { draft.picture = null; refresh(); }}, 'Remove') : null,
          this.help(draft.person_id || !draft.id ? 'Shown in the sidebar, on their profile and in Activity.'
            : 'Shown in the sidebar, on their profile and in Activity. Saving a picture also adds them to Settings → People.', 'the picture')),
        el('div', {class: 'fields'},
          field('Display name', 'name', {maxlength: '60', autocomplete: 'off', placeholder: 'For example: Ana'}),
          field('Username', 'username', {maxlength: '64', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
            placeholder: 'Lowercase, no spaces'})),
        password),

      draft.id && !locked ? el('section', {class: 'card'}, el('div', {class: 'danger-zone'},
        el('div', {class: 'grow'}, el('div', {class: 'title'}, 'Delete user')),
        el('button', {class: 'btn danger', disabled: this.busy, onclick: () => this.removeUser(draft)}, svg(ICONS.delete), 'Delete'))) : null,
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
    if (!draft.admin && !was.admin && draft.role !== was.role && !(was.role === 'mixed' && draft.mixed))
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
    return changes;
  }

  async saveUser(draft) {
    const changes = this.riskyChanges(draft);
    if (changes.length && !await this.ask({title: `Save changes to ${draft.name.trim()}?`,
      text: 'These apply right away:', items: changes, confirm: 'Save'})) return;
    const payload = {type: 'access_manager/save_user', user_id: draft.id, name: draft.name.trim(),
      username: draft.username.trim() || null, admin: draft.admin, local_only: draft.local_only,
      enabled: draft.enabled, role_id: draft.role, starts_at: fromLocalInput(draft.starts), ends_at: fromLocalInput(draft.ends)};
    const newPassword = draft.changePassword && draft.password ? draft.password : null;
    if (newPassword) payload.password = newPassword;
    payload.require_change = !!newPassword && draft.require && !draft.self;
    await this.act(async () => {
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
  async syncPerson(draft, userId) {
    const changed = draft.picture !== (draft.original?.picture || null);
    if (draft.person_id) {
      if (changed) await this.call({type: 'person/update', person_id: draft.person_id, picture: draft.picture});
    } else if (!draft.id || draft.picture) {
      await this.call({type: 'person/create', name: draft.name.trim(), user_id: userId, picture: draft.picture});
    }
  }

  async uploadPicture(draft, file) {
    if (!file) return;
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await this._hass.fetchWithAuth('/api/image/upload', {method: 'POST', body: form});
      if (!response.ok) throw new Error(`Upload failed (${response.status})`);
      const {id} = await response.json();
      draft.picture = `/api/image/serve/${id}/512x512`;
    } catch (err) {
      this.say(err.message || 'Could not upload the picture.', true);
    }
    this.render();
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
        el('button', {class: 'btn primary', onclick: () => this.edit(null)}, svg(ICONS.plus), 'New role')),
      el('section', {class: 'card'},
        el('div', {class: 'row'},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled('New users get', 'The role for users added here or in Settings → People. Administrators keep full access.', 'New users get'))),
          this.dropdown(this.defaultRole(), options, roleId => this.setDefaultRole(roleId),
            {label: 'Role for new users', disabled: this.busy}))),
      el('section', {class: 'card'},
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
            users.length ? el('span', {class: 'badge', title: users.map(u => u.name).join(', ')}, plural(users.length, 'person', 'people')) : null,
            this.defaultRole() === role.id ? el('span', {class: 'badge on', title: 'New users get this role'}, 'Default') : null,
            svg(ICONS.chevron, 'chev'));
        }),
        this.data.roles.length ? null : el('div', {class: 'empty'}, 'No roles yet. Create one to limit what a person sees.')),
    ];
  }

  edit(role) {
    this.say('');
    this.editing = role
      ? {id: role.id, name: role.name, areas: {...role.areas}, devices: {...(role.devices || {})}, entities: {...role.entities}, editable: role.editable, deviceQuery: '',
         pages: new Set(role.pages ?? this.data.pages.map(page => page.url_path)),
         ...Object.fromEntries(FLAGS.map(flag => [flag, role[flag] !== false]))}
      : {id: null, name: '', areas: {}, devices: {}, entities: {}, editable: true, deviceQuery: '',
         pages: new Set(), ...Object.fromEntries(FLAGS.map(flag => [flag, false]))};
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
    if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
  }

  // What each editor tab holds, for its change dot; together they are the role's snapshot.
  roleParts(draft) {
    const levels = map => Object.entries(map).filter(([, level]) => level !== 'none').sort();
    const all = map => Object.entries(map).sort();  // Device and entity settings: Hidden counts too.
    return {
      rooms: JSON.stringify([levels(draft.areas), all(draft.devices), all(draft.entities)]),
      pages: JSON.stringify(this.data.pages.filter(page => draft.pages.has(page.url_path)).map(page => page.url_path)),
      features: JSON.stringify([FLAGS.map(flag => draft[flag]), limitValues(draft.limits)]),
      settings: JSON.stringify([draft.name.trim(), this.durationHours(draft), !!draft.local_only]),
    };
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

  filterBox(draft, key, placeholder) {
    return el('div', {class: 'filter'}, el('input', {type: 'search', id: `filter-${key}`, placeholder, 'aria-label': placeholder,
      value: draft[key], oninput: event => {
        draft[key] = event.target.value; this.render();
        const input = this.shadowRoot.querySelector(`#filter-${key}`);
        input?.focus(); input?.setSelectionRange(input.value.length, input.value.length);
      }}));
  }

  // A copy of the role being edited (with any unsaved changes), as a new unsaved role.
  duplicate(draft) {
    const base = draft.name.trim().replace(/ \(\d+\)$/, '') || 'Role';
    const taken = new Set(this.data.roles.map(role => role.name.toLowerCase()));
    let number = 1;
    while (taken.has(`${base} (${number})`.toLowerCase())) number += 1;
    this.editing = {...draft, id: null, name: `${base} (${number})`.slice(0, 40), editable: true,
      areas: {...draft.areas}, devices: {...draft.devices}, entities: {...draft.entities}, pages: new Set(draft.pages),
      limits: JSON.parse(JSON.stringify(draft.limits)), preview: null,
      tab: 'settings', openRooms: new Set(draft.openRooms), openDevices: new Set(draft.openDevices), saved: '', savedParts: {}};
    this.say(`Copied from ${draft.name.trim()}. Change what you need, then save.`);
    this.render();
    if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
  }

  renderEditor() {
    const draft = this.editing;
    const refresh = () => this.render();
    const query = draft.deviceQuery.trim().toLowerCase();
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
    const hits = query ? [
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
    const shownAreas = this.data.areas.filter(area => !query || area.name.toLowerCase().includes(query) ||
      (floorName[area.floor_id] || '').toLowerCase().includes(query));
    const groups = query ? [[null, shownAreas]] : floors.length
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
        el('div', {class: 'grow'}, el('div', {class: 'vname'}, this.labelled('New devices', `What devices added to ${area.name} later get. Changing it leaves the devices already there as they are.`, 'New devices'))),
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
    const pageQuery = draft.pageQuery.trim().toLowerCase();
    const users = draft.id ? this.members(draft.id) : [];
    const search = el('input', {type: 'search', id: 'device-search', placeholder: 'Search rooms, devices or entities', value: draft.deviceQuery,
      'aria-label': 'Search rooms, devices or entities', oninput: event => {
        draft.deviceQuery = event.target.value; refresh();
        const input = this.shadowRoot.querySelector('#device-search');
        input.focus(); input.setSelectionRange(input.value.length, input.value.length);
      }});
    const allPages = on => { this.data.pages.forEach(page => this.setPage(draft, page.url_path, on)); refresh(); };

    const notice = draft.editable ? null : el('div', {class: 'notice'},
      this.labelled('Read-only here', 'This role has rules the editor can’t show, made outside Access Manager.', 'read-only roles'));
    const nameInput = el('input', {type: 'text', id: 'role-name', value: draft.name, maxlength: '40', placeholder: 'For example: Guest',
      oninput: event => {
        draft.name = event.target.value;
        const save = this.shadowRoot.querySelector('#save');
        if (save) save.disabled = !this.canSave();
        const heading = this.shadowRoot.querySelector('.bar h1');
        if (heading && draft.id) heading.textContent = draft.name || 'Edit role';
      }});

    if (draft.tab === 'pages') return [notice, el('section', {class: 'card'},
      this.cardHead('Sidebar pages', 'Pages that are off are gone from the sidebar and blocked by address. Their profile page always stays.',
        this.data.pages.length ? this.master('All pages', this.data.pages.map(page => this.pageOn(draft, page.url_path)), allPages) : null),
      this.data.pages.length > 8 ? this.filterBox(draft, 'pageQuery', 'Filter pages') : null,
      this.data.pages.length ? el('div', {class: 'tgrid'}, this.data.pages.filter(page => !pageQuery || page.title.toLowerCase().includes(pageQuery) ||
        page.url_path.includes(pageQuery)).map(page => {
        const needs = DATA_FOR_PAGE[page.url_path];
        const blocked = needs && !draft[needs];
        return this.toggleRow(page.title,
          blocked ? `Off with ${DATA_NAME[needs]}; turning it on turns that on too` : null,
          this.pageOn(draft, page.url_path), on => { this.setPage(draft, page.url_path, on); refresh(); }, false, blocked, '',
          page.icon || 'mdi:view-dashboard', PAGE_NOTES[page.url_path]);
      })) : el('div', {class: 'empty'}, 'No pages available to non-admins.'))];

    if (draft.tab === 'features') return [notice, el('div', {class: 'cols'}, el('div', {class: 'colw'}, el('section', {class: 'card'},
      this.cardHead('Features', 'Features that are off are hidden in the app and also refused by Home Assistant.',
        this.master('All features', FLAGS.map(flag => draft[flag]), on => { FLAGS.forEach(flag => { draft[flag] = on; }); refresh(); })),
      FEATURES.map(([group, items]) => {
        const flags = items.map(([flag]) => flag);
        return [
          el('div', {class: 'group'}, el('span', {class: 'grow'}, group),
            items.length > 1 ? this.master(`All of ${group}`, flags.map(flag => draft[flag]),
              on => { flags.forEach(flag => { draft[flag] = on; }); refresh(); }) : null),
          items.map(([flag, title, help]) => this.toggleRow(title, null, draft[flag], on => { draft[flag] = on; refresh(); }, false, false, 'option', null, help)),
        ];
      }))), el('div', {class: 'colw'}, this.limitsCard(draft)))];

    if (draft.tab === 'preview') return [notice, ...this.renderPreview(draft)];

    if (draft.tab === 'settings') return [notice, el('div', {class: 'cols'}, el('div', {class: 'colw'},
      el('section', {class: 'card'}, el('div', {class: 'pad', style: 'padding-top:16px'},
        el('label', {class: 'field', for: 'role-name'}, 'Role name'), nameInput,
        el('div', {class: 'sub', style: 'margin-top:8px'}, users.length ? `Used by ${users.map(u => u.name).join(', ')}`
          : 'Not given to anyone yet'))),
      el('section', {class: 'card'},
        this.cardHead('Default access duration', 'Fills in the end date when a user gets this role. You can still change it per user.'),
        el('div', {class: 'row'},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, 'New members can sign in for')),
          draft.durationUnit === 'none' ? null : el('input', {type: 'number', min: '1', step: '1', value: draft.durationCount,
            'aria-label': 'Duration', oninput: e => {
              draft.durationCount = e.target.value;
              const save = this.shadowRoot.querySelector('#save');
              if (save) save.disabled = !this.canSave();
            }}),
          this.dropdown(draft.durationUnit, [['none', 'No limit'], ...DURATION_UNITS].map(([id, text]) => ({value: id, label: text})),
            value => { draft.durationUnit = value; refresh(); }, {label: 'Duration unit'})))),
      el('div', {class: 'colw'}, el('section', {class: 'card'},
        this.cardHead('Sign-in'),
        this.toggleRow('Local network only', null, !!draft.local_only, on => { draft.local_only = on; refresh(); }, !draft.editable,
          false, '', null, 'Every member can only sign in from your home network. Turning it off gives each their own setting back.')),
      draft.id ? el('section', {class: 'card'},
        el('div', {class: 'danger-zone'},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, this.labelled('Duplicate', 'Starts a new role from this one, with your unsaved changes.', 'Duplicate'))),
          el('button', {class: 'btn', disabled: this.busy, onclick: () => this.duplicate(draft)}, svg(ICONS.copy), 'Duplicate')),
        el('div', {class: 'danger-zone', style: 'border-top:1px solid var(--divider-color)'},
          el('div', {class: 'grow'}, el('div', {class: 'title'}, 'Delete'),
            users.length ? el('div', {class: 'sub'}, `Give ${users.map(u => u.name).join(', ')} another role first`) : null),
          el('button', {class: 'btn danger', disabled: this.busy || users.length > 0, onclick: () => this.remove(draft)},
            svg(ICONS.delete), 'Delete'))) : null))];

    return [notice, el('section', {class: 'card'},
      this.cardHead('Rooms and devices', 'Hidden: doesn’t exist for them. See: shown but can’t be used. Control: shown and usable. Open a room to set a device or entity on its own; a dashed button means only some of what’s inside has that level.'),
      el('div', {class: 'vtools'}, search,
        this.data.areas.length > 1 ? groupButton(this.data.areas, 'All rooms:', 'Access to all rooms', 'in every room') : null,
        this.data.areas.length > 1 ? newDevicesButton(this.data.areas, 'New devices in every room', 'New devices:') : null),
      el('div', {class: 'vlist'},
        groups.map(([floor, areas, icon]) => [floor ? floorHead(floor, areas, icon) : null, el('div', {class: 'vgrid'}, areas.map(roomRow))]),
        !this.data.areas.length ? el('div', {class: 'empty'}, 'No rooms defined in Home Assistant.') : null,
        query ? [hits.length ? el('div', {class: 'vfloor'}, 'Devices and entities') : null,
          hits.length ? el('div', {class: 'vroom open'}, el('div', {class: 'nest', style: 'border-top:0'},
            hits.map(item => item.device ? deviceRow(item.device, where(item)) : entityRow(item.entity, where(item))))) : null,
          !hits.length && !shownAreas.length ? el('div', {class: 'empty'}, 'Nothing matches.') : null]
          : noRoom ? [el('div', {class: 'vfloor'}, 'Elsewhere'), el('div', {class: 'vgrid'}, noRoom)] : null))];
  }

  // An "All" checkbox for a whole section or group: checked when all are on, empty when all are
  // off, and a dash when mixed. Square and labelled, so it can't be mistaken for an option's
  // round switch. Clicking it from mixed turns everything on.
  master(label, states, onChange) {
    const all = states.every(Boolean), some = states.some(Boolean);
    const state = all ? 'true' : some ? 'mixed' : 'false';
    return el('button', {type: 'button', role: 'checkbox', class: 'tri', 'aria-checked': state, 'aria-label': label, title: label,
      onclick: event => { event.stopPropagation(); onChange(!all); }},
      el('i', {}, all ? svg(ICONS.check) : some ? svg(ICONS.dash) : null), 'All');
  }

  // `sub` is for state worth seeing at a glance (why it's locked, what it depends on); the
  // explanation goes behind "?" (`help`).
  toggleRow(title, sub, checked, onChange, disabled = false, warn = false, extraClass = '', icon = null, help = null) {
    const id = `t${Math.random().toString(36).slice(2)}`;
    return el('div', {class: `row ${extraClass}`.trim()},
      icon ? el('div', {class: 'vicon'}, this.haIcon(icon)) : null,
      el('label', {class: 'grow', for: id}, el('div', {class: 'title'}, this.labelled(title, help, title)),
        sub ? el('div', {class: `sub${warn ? ' warn' : ''}`}, sub) : null),
      el('input', {type: 'checkbox', role: 'switch', class: 'switch', id, checked, disabled,
        onchange: e => onChange(e.target.checked)}));
  }

  // A one-time sign-in QR code for a user, valid for 30 seconds; `password` is the temporary
  // password just set, offered as a fallback.
  signIn(user, password = null) {
    return new Promise(resolve => {
      const o = {kind: 'signin', title: `Sign ${user.name} in`, name: user.name, userId: user.id, password,
        showPassword: false, url: null, expires: 0, error: '', resolve};
      this.overlay = o;
      this.newCode(o);
    });
  }

  async newCode(o) {
    clearInterval(this._qrTimer);
    o.url = null; o.error = '';
    this.render();
    try {
      const {path, expires_in: seconds} = await this.call({type: 'access_manager/sign_in_code', user_id: o.userId});
      o.url = `${window.location.origin}${path}`;
      o.expires = Date.now() + seconds * 1000;
    } catch (err) {
      o.error = err.message || 'Couldn’t make a code.';
    }
    if (this.overlay !== o) return;
    this.render();
    this._qrTimer = setInterval(() => {
      if (this.overlay !== o) { clearInterval(this._qrTimer); return; }
      const left = Math.max(0, Math.ceil((o.expires - Date.now()) / 1000));
      const label = this.shadowRoot.querySelector('#qr-left');
      if (left && label) { label.textContent = `Expires in ${left} s`; return; }
      clearInterval(this._qrTimer);
      this.render();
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
    const number = (key, label, attrs = {}) => el('input', {type: 'number', value: limits[key], 'aria-label': label, step: 'any', ...attrs,
      disabled: !draft.editable, oninput: e => {
        limits[key] = e.target.value;
        const save = this.shadowRoot.querySelector('#save');
        if (save) save.disabled = !this.canSave();
        const error = this.shadowRoot.querySelector('#limit-error');
        if (error) error.textContent = limitError(limits);
      }});
    const row = (flag, title, help, fields) => [
      this.toggleRow(title, null, limits[flag], on => { limits[flag] = on; refresh(); }, !draft.editable, false, 'option', null, help),
      limits[flag] ? el('div', {class: 'limit'}, fields) : null];
    const error = limitError(limits);
    return el('section', {class: 'card'},
      this.cardHead('Limits', 'For devices they can control. Requests past a limit are brought back inside it.'),
      row('temp', 'Thermostats', 'Keeps the set temperature in a range.', [
        el('span', {class: 'sub'}, 'Between'), number('temp_min', `Lowest temperature (${unit})`),
        el('span', {class: 'sub'}, 'and'), number('temp_max', `Highest temperature (${unit})`), el('span', {class: 'sub'}, unit)]),
      row('light', 'Lights', 'Caps the brightness.', [
        el('span', {class: 'sub'}, 'Up to'), number('light_max', 'Maximum brightness (%)', {min: '1', max: '100', step: '1'}),
        el('span', {class: 'sub'}, '%')]),
      row('volume', 'Speakers and TVs', 'Caps the volume.', [
        el('span', {class: 'sub'}, 'Up to'), number('volume_max', 'Maximum volume (%)', {min: '1', max: '100', step: '1'}),
        el('span', {class: 'sub'}, '%')]),
      el('div', {class: 'row', style: error ? '' : 'display:none'}, el('div', {class: 'sub warn', id: 'limit-error'}, error)));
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
    const limits = limitValues(draft.limits);
    const unit = this.tempUnit();
    const limitText = [
      limits.temp_min != null || limits.temp_max != null ? `Thermostats ${limits.temp_min ?? '…'}–${limits.temp_max ?? '…'} ${unit}` : null,
      limits.light_max != null ? `Lights up to ${limits.light_max}%` : null,
      limits.volume_max != null ? `Volume up to ${limits.volume_max}%` : null].filter(Boolean);
    const summary = el('section', {class: 'card'},
      this.cardHead('What members get', 'What someone with this role gets, including your unsaved changes.'),
      this.factRow('Pages', pages.length ? pages.join(', ') : 'None (only their profile)'),
      this.factRow('Features', on.length ? on.map(text => text[0].toUpperCase() + text.slice(1)).join(', ') : 'None'),
      this.factRow('Limits', limitText.length ? limitText.join(', ') : 'None'),
      draft.local_only ? this.factRow('Sign-in', 'Local network only') : null);
    const pair = second => [el('div', {class: 'cols'}, el('div', {class: 'colw'}, summary), el('div', {class: 'colw'}, second))];
    if (draft.preview.error) return pair(el('section', {class: 'card'}, el('div', {class: 'empty'}, draft.preview.error)));
    if (!levels) return pair(el('section', {class: 'card'}, el('div', {class: 'empty'}, 'Loading…')));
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
    return pair(el('section', {class: 'card'},
      this.cardHead('Devices', null, null, count ? `${plural(count, 'entity', 'entities')}: ${controls} they can control, ${count - controls} see only` : null),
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
    return el('section', {class: 'card first'},
      this.cardHead('Access ending soon', 'Access that ends within a day. When it ends, they’re signed out everywhere.'),
      people.map(user => el('div', {class: 'row nowrap'},
        this.avatar(user),
        el('div', {class: 'grow'}, el('div', {class: 'title'}, user.name), el('div', {class: 'sub'}, `Until ${when(user.ends_at)}`)),
        [[24, '+1 day'], [168, '+1 week']].map(([hours, text]) => el('button', {class: 'btn text', disabled: this.busy,
          'aria-label': `Give ${user.name} ${text.slice(1)} more`, onclick: () => this.extend(user, hours)}, text)))));
  }

  extend(user, hours) {
    this.act(() => this.call({type: 'access_manager/extend_user', user_id: user.id, hours}),
      `${user.name} now has ${durationText(hours).toLowerCase()} more.`);
  }

  renderHistory() {
    const entries = this.data.history || [];
    const shown = entries.slice(0, this.historyCount || 50);
    const change = item => typeof item === 'string' ? item : `${item.text} ${when(item.time)}`;
    return [el('section', {class: 'card'},
      this.cardHead('Changes', 'Changes made in Access, and what Access did on its own (such as ending someone’s access). Only administrators see this.'),
      shown.length ? shown.map(entry => el('div', {class: 'hentry'},
        el('div', {class: 'title'}, entry.text),
        el('div', {class: 'sub'}, `${when(entry.at)} · ${entry.by}`),
        entry.changes?.length ? el('ul', {}, entry.changes.map(item => el('li', {}, change(item)))) : null))
        : el('div', {class: 'empty'}, 'No changes yet. Changes you make from now on are listed here.'),
      entries.length > shown.length ? el('div', {class: 'row'}, el('button', {class: 'btn text', onclick: () => {
        this.historyCount = shown.length + 50; this.render(); }}, 'Show more')) : null)];
  }

  async save(draft) {
    const users = draft.id ? this.members(draft.id) : [];
    if (users.length && !await this.ask({title: `Save ${draft.name.trim()}?`,
      text: `The changes apply right away to ${users.map(u => u.name).join(', ')}, also on devices where they are signed in.`,
      confirm: 'Save'})) return;
    const every = this.data.pages.every(page => this.pageOn(draft, page.url_path));
    this.act(() => this.call({type: 'access_manager/save_role', role_id: draft.id, name: draft.name, areas: draft.areas,
      devices: draft.devices, entities: draft.entities, pages: every ? null : this.data.pages.map(p => p.url_path).filter(url => this.pageOn(draft, url)),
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
