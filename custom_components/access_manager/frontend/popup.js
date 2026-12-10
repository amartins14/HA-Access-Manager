// Access Manager: shows only the parts of HA's device popups, dashboard menu and profile page that
// the user's role gets. Loaded for every user; admins and users without a role get null and nothing
// changes. Presentation only: the server already refuses what these parts would use.
// It also shows the "Choose your own password" screen to users with a temporary password.
// Items are matched by their Material Design icon, because their labels are translated.
// Toolbars are allow lists too: a button or menu item shows only when its icon is one Access
// knows and the role keeps, so whatever HA or another integration adds later stays hidden.
const ICONS = {
  history: ['M9 17H7V10H9V17'], // mdiChartBoxOutline: the popup header's History button
  add_to: ['M18 11H15V14H13V11H10V9H13V6H15V9H18'], // mdiPlusBoxMultipleOutline: "Add to" the phone app
  snapshot: ['M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z'], // mdiDownload: a camera's snapshot
  search: ['M9.5,3A6.5,6.5 0 0,1 16,9.5'], // mdiMagnify
  assist: ['M9,22A1,1 0 0,1 8,21V18H4'], // mdiCommentProcessingOutline
  // Edit overview/dashboard (mdiPencil) plus a dashboard's own tools: Refresh, Unused entities.
  edit_dashboard: ['M20.71,7.04C21.1,6.65', 'M17.65,6.35C16.2,4.9', 'M11,13.5V21.5H3V13.5'],
};

function iconsFor(parts) {
  return parts.flatMap(part => ICONS[part] || []);
}

// Items in a toolbar slot: an icon button, or a menu (its ⋮ or other trigger plus items with
// an icon). A menu shows while one of its items does.
function allowIcons(shadow, slot, icons) {
  if (!shadow) return;
  const item = `[slot="${slot}"]`;
  allowOnly(shadow, [item, `${item} > :not([slot="trigger"])`]);
  const known = el => Boolean(el) && icons.some(path => (el.path || '').startsWith(path));
  shadow.querySelectorAll(item).forEach(element => {
    const children = [...element.children];
    if (!children.some(child => child.getAttribute('slot') === 'trigger')) { keep(element, known(element)); return; }
    const entries = children.filter(child => child.getAttribute('slot') !== 'trigger');
    entries.forEach(entry => keep(entry, known(entry.querySelector('ha-svg-icon[slot="icon"]'))));
    keep(element, entries.some(entry => entry.hasAttribute(KEEP)));
  });
}

function dashboardMenu(access) {
  const icons = iconsFor(['search', 'assist', 'edit_dashboard'].filter(flag => access[flag]));
  return root => allowIcons(root.shadowRoot, 'actionItems', icons);
}

// Device popup header: History (with the device data), and the phone app's "Add to" and a
// camera's snapshot, which only use what the popup already shows. Settings, Related, Details
// and anything newer are HA's admin tools or unknown: hidden.
function popupHeader(access) {
  const icons = iconsFor(['add_to', 'snapshot', ...(access.history_data ? ['history'] : [])]);
  return dialog => allowIcons(dialog.shadowRoot, 'headerActionItems', icons);
}

// The profile page, as an allow list: each row, card and sub-page is shown only when it is one
// Access knows and the role keeps, so whatever a later HA adds stays hidden. Matched by HA's
// element names and addresses (labels are translated).
const PROFILE_ROWS = {
  'ha-pick-dashboard-row': 'dashboard', 'ha-row-item': 'sidebar',
  'ha-pick-language-row': 'language', 'ha-pick-time-zone-row': 'region', 'ha-pick-number-format-row': 'region',
  'ha-pick-time-format-row': 'region', 'ha-pick-date-format-row': 'region', 'ha-pick-first-weekday-row': 'region',
  'ha-force-narrow-row': 'browser', 'ha-set-vibrate-row': 'browser', 'ha-push-notifications-row': 'browser',
  'ha-set-suspend-row': 'browser', 'ha-enable-shortcuts-row': 'browser',
  'ha-change-password-card': 'password', 'ha-mfa-modules-card': 'mfa', 'ha-refresh-tokens-card': 'sessions',
  'ha-long-lived-access-tokens-card': 'tokens',
};
const PROFILE_SECTIONS = {
  'ha-profile-section-preferences': ['/profile/preferences', ['dashboard', 'sidebar']],
  'ha-profile-section-localization': ['/profile/localization', ['language', 'region']],
  'ha-profile-section-browser': ['/profile/browser', ['browser']],
  'ha-profile-section-security': ['/profile/security', ['password', 'mfa', 'sessions', 'tokens']],
};

function hide(element, hidden) {
  if (hidden) element.style.display = 'none';
}

// An allow list in a shadow root: whatever matches `selector` is hidden by a style unless Access
// marked it as kept. Something another card or a later HA adds afterwards (a sidebar
// organiser's section, say) is hidden from the moment it appears, not only after a render.
const KEEP = 'data-access-keep';
function allowOnly(root, selectors) {
  if (!root || root.querySelector('style[data-access-allow]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-access-allow', '');
  style.textContent = selectors.map(selector => `${selector}:not([${KEEP}])`).join(',') + '{display:none!important}';
  root.appendChild(style);
}

function keep(element, kept) {
  element.toggleAttribute(KEEP, Boolean(kept));
}

function profilePage(allowed) {
  const parts = new Set(allowed);
  const paths = new Set(Object.values(PROFILE_SECTIONS)
    .filter(([, sectionParts]) => sectionParts.some(part => parts.has(part))).map(([path]) => path));
  // The page itself: its sidebar button (and the button's tooltip).
  if (!parts.has('page')) {
    afterRender('ha-sidebar', sidebar => {
      sidebar.shadowRoot?.querySelectorAll('#sidebar-profile, [for="sidebar-profile"]').forEach(item => hide(item, true));
    });
    return;
  }
  // Main page: their name card (with Edit profile and Log out), Theme, and the list of sub-pages.
  afterRender('ha-profile-dashboard', dashboard => {
    allowOnly(dashboard.shadowRoot, ['.container > *', '.container > * .actions > *']);
    dashboard.shadowRoot?.querySelectorAll('.container > *').forEach(card => {
      if (card.querySelector('ha-user-badge')) {
        keep(card, true);
        card.querySelectorAll('.actions > *').forEach(action =>
          keep(action, parts.has(action.getAttribute('variant') === 'danger' ? 'sign_out' : 'edit_profile')));
      } else if (card.querySelector('ha-pick-theme-row')) {
        keep(card, parts.has('theme'));
      } else if (card.querySelector('ha-config-navigation-list')) {
        keep(card, paths.size);
      }  // Anything else stays hidden.
    });
  });
  afterRender('ha-config-navigation-list', list => {
    const pages = list.pages || [];
    if (!pages.some(page => (page.path || '').startsWith('/profile/'))) return;  // Not the profile page's list.
    const kept = pages.filter(page => paths.has(page.path));
    if (kept.length !== pages.length) list.pages = kept;
  });
  // Sub-pages: keep their description and the rows the role keeps; one with nothing left goes back.
  for (const [tag, [path, sectionParts]] of Object.entries(PROFILE_SECTIONS)) {
    afterRender(tag, section => {
      if (!sectionParts.some(part => parts.has(part)) && location.pathname.startsWith(path)) {
        history.replaceState(null, '', '/profile');
        window.dispatchEvent(new CustomEvent('location-changed', {detail: {replace: true}}));
      }
      allowOnly(section.shadowRoot, ['.container > *', '.container > ha-card > :not(.card-content)']);
      section.shadowRoot?.querySelectorAll('.container > *').forEach(child => {
        const name = child.tagName.toLowerCase();
        if (name !== 'ha-card') { keep(child, parts.has(PROFILE_ROWS[name])); return; }
        const rows = [...child.children].filter(row => !row.classList.contains('card-content'));  // Not its description.
        rows.forEach(row => keep(row, parts.has(PROFILE_ROWS[row.tagName.toLowerCase()])));
        keep(child, rows.some(row => row.hasAttribute(KEEP)));
      });
    });
  }
}

// A dashboard section left with nothing but its heading: HA's own Overview puts a "Summaries"
// heading over cards only admins see (Repairs, Updates), which hide themselves for members.
// The heading is hidden the way those cards hide (the card element's `hidden`), so HA itself
// then hides the whole section; it comes back as soon as something under it shows again.
const emptyHeadings = new WeakSet();
function emptySectionHeading(grid) {
  const cards = grid.cards || [];
  const isHeading = card => card.config?.type === 'heading' && !card.config.entities?.length
    && !card.config.badges?.length;
  const others = cards.filter(card => !isHeading(card));
  const empty = !grid.lovelace?.editMode && others.length > 0 && others.every(card => card.hidden);
  for (const card of cards.filter(isHeading)) {
    const element = card._element;  // HuiCard keeps it here while hidden too.
    if (!element || typeof card._updateVisibility !== 'function') continue;
    if (empty && !element.hidden) {
      emptyHeadings.add(element);
      element.hidden = true;
      card._updateVisibility();
    } else if (!empty && emptyHeadings.has(element)) {
      emptyHeadings.delete(element);
      element.hidden = false;
      card._updateVisibility();
    }
  }
}

// The sidebar's header (its menu button and title): HA draws its own parts as ha-* elements, so a
// native button there was added by another integration's script, such as a sidebar editor's
// pencil. Hidden unless the role has another integration fully on; their commands are refused
// for members anyway (integration_gate.py).
function sidebarHeader(sidebar) {
  allowOnly(sidebar.shadowRoot, ['.menu > button']);
}

async function connected() {
  for (;;) {
    const ha = document.querySelector('home-assistant');
    if (ha?.hass?.connection) return ha.hass;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

function hideLinks(root, prefix) {
  root?.querySelectorAll(`a[href^="${prefix}"]`).forEach(link => { link.style.display = 'none'; });
}

// Run `apply` after every render of a (lazily loaded) HA element, using Lit's public `updated` hook.
function afterRender(tag, apply) {
  customElements.whenDefined(tag).then(() => {
    const proto = customElements.get(tag).prototype;
    const original = proto.updated;
    proto.updated = function (...args) {
      if (original) original.apply(this, args);
      try { apply(this); } catch (err) { console.warn('Access Manager popup', tag, err); }
    };
    // Elements drawn before the user's settings arrived (e.g. the first dashboard header).
    for (const element of findAll(tag.toUpperCase())) {
      try { apply(element); } catch (err) { console.warn('Access Manager popup', tag, err); }
    }
  });
}

function findAll(tagName, root = document, found = []) {
  for (const element of root.querySelectorAll('*')) {
    if (element.tagName === tagName) found.push(element);
    if (element.shadowRoot) findAll(tagName, element.shadowRoot, found);
  }
  return found;
}

function section(dataAllowed, pageAllowed, prefix) {
  return element => {
    if (!dataAllowed) element.style.display = 'none';
    else if (!pageAllowed) hideLinks(element.shadowRoot, prefix);
  };
}

// First sign-in with a temporary password set in Access: choose your own before going on.
// They just signed in with it, so only the new password is asked (twice); Access checks on the
// server that they still have the temporary one before setting it. There's no close button.
const PASSWORD_CSS = `
.am-pw{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);display:grid;place-items:center;padding:16px;font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
.am-pw form{width:min(400px,100%);box-sizing:border-box;background:var(--card-background-color,#1c1c1c);color:var(--primary-text-color,#e1e1e1);border-radius:var(--ha-dialog-border-radius,24px);padding:24px;box-shadow:0 12px 40px rgba(0,0,0,.4)}
.am-pw h2{margin:0 0 8px;font-size:22px;font-weight:400}
.am-pw p{margin:0 0 8px;color:var(--secondary-text-color,#9b9b9b);line-height:1.45;font-size:14px}
.am-pw ul{margin:0 0 8px;padding-left:20px;font-size:13px;line-height:1.7;color:var(--secondary-text-color,#9b9b9b)}
.am-pw li.ok{color:var(--success-color,#43a047)}
.am-pw label{display:block;font-size:13px;color:var(--secondary-text-color,#9b9b9b);margin:12px 0 6px}
.am-pw input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;color:inherit;background:var(--secondary-background-color,#202124);border:1px solid var(--divider-color,rgba(225,225,225,.12));border-radius:8px;padding:10px 12px;min-height:44px}
.am-pw .err{color:var(--error-color,#db4437);font-size:14px;min-height:20px;margin-top:12px}
.am-pw button{margin-top:16px;width:100%;font:inherit;font-weight:500;border:0;border-radius:8px;padding:12px;min-height:44px;cursor:pointer;background:var(--primary-color,#03a9f4);color:var(--text-primary-color,#fff)}
.am-pw button:disabled{opacity:.6;cursor:default}`;
const MIN_PASSWORD = 8;  // Same rules as the server (users.check_password).

function passwordScreen(hass) {
  const username = (hass.user?.name || '').toLowerCase();
  const wrap = document.createElement('div');
  wrap.className = 'am-pw';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.innerHTML = `<style>${PASSWORD_CSS}</style>
    <form novalidate>
      <h2>Choose your own password</h2>
      <p>You signed in with a temporary password. Choose a new one that only you know.</p>
      <ul><li data-rule="length">At least ${MIN_PASSWORD} characters</li><li data-rule="same">Both entries match</li></ul>
      <label for="am-new">New password</label><input id="am-new" type="password" autocomplete="new-password" required>
      <label for="am-rep">New password again</label><input id="am-rep" type="password" autocomplete="new-password" required>
      <div class="err" role="alert"></div>
      <button type="submit">Save password</button>
    </form>`;
  const form = wrap.querySelector('form');
  const error = wrap.querySelector('.err');
  const button = wrap.querySelector('button');
  const value = id => wrap.querySelector(id).value;
  const rules = () => ({length: value('#am-new').length >= MIN_PASSWORD,
    same: !!value('#am-new') && value('#am-new') === value('#am-rep')});
  const showRules = () => {
    const state = rules();
    wrap.querySelectorAll('li[data-rule]').forEach(item => item.classList.toggle('ok', state[item.dataset.rule]));
  };
  wrap.querySelectorAll('input').forEach(input => input.addEventListener('input', showRules));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.textContent = '';
    const state = rules();
    if (!state.length) { error.textContent = `Use at least ${MIN_PASSWORD} characters.`; return; }
    if (!state.same) { error.textContent = 'The two entries don’t match.'; return; }
    if (username && value('#am-new').trim().toLowerCase() === username) { error.textContent = 'Don’t use your name as the password.'; return; }
    button.disabled = true;
    try {
      await hass.callWS({type: 'access_manager/set_my_password', new_password: value('#am-new')});
      wrap.remove();
    } catch (err) {
      error.textContent = err?.message || 'Couldn’t change the password.';
      button.disabled = false;
    }
  });
  // No way around it: Escape and clicks outside do nothing.
  wrap.addEventListener('keydown', event => { if (event.key === 'Escape') event.preventDefault(); }, true);
  document.body.append(wrap);
  wrap.querySelector('#am-new').focus();
}

async function passwordGate(hass) {
  try {
    const status = await hass.callWS({type: 'access_manager/my_password'});
    if (status?.must_change) passwordScreen(hass);
  } catch (err) {
    // Manager disabled or older server: nothing to ask.
  }
}

async function start() {
  let access;
  const hass = await connected();
  passwordGate(hass);
  try {
    access = await hass.callWS({type: 'access_manager/my_access'});
  } catch (err) {
    return; // Manager disabled or older server: leave HA's popup as it is.
  }
  if (!access) return;
  afterRender('ha-more-info-history', section(access.history_data, access.history_page, '/history'));
  afterRender('ha-more-info-logbook', section(access.activity_data, access.activity_page, '/logbook'));
  afterRender('hui-root', dashboardMenu(access));
  if (Array.isArray(access.profile)) profilePage(access.profile);
  if (!access.sidebar_tools) afterRender('ha-sidebar', sidebarHeader);
  afterRender('hui-grid-section', emptySectionHeading);
  afterRender('ha-more-info-dialog', popupHeader(access));
}

if (!window.__accessManagerPopup) {
  window.__accessManagerPopup = true;
  start();
}
