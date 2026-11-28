// Access Manager: removes the parts of HA's device popups and dashboard menu that the user's
// role doesn't get. Loaded for every user; admins and users without a role get null and nothing
// changes. Presentation only: the server already refuses what these parts would use.
// It also shows the "Choose your own password" screen to users with a temporary password.
// Items are matched by their Material Design icon, because their labels are translated.
const CHART_ICON = 'M9 17H7V10H9V17'; // mdiChartBoxOutline: the popup header's History button
const MENU_ICONS = {
  search: ['M9.5,3A6.5,6.5 0 0,1 16,9.5'], // mdiMagnify
  assist: ['M9,22A1,1 0 0,1 8,21V18H4'], // mdiCommentProcessingOutline
  // Edit overview/dashboard (mdiPencil) plus a dashboard's own tools: Refresh, Unused entities.
  edit_dashboard: ['M20.71,7.04C21.1,6.65', 'M17.65,6.35C16.2,4.9', 'M11,13.5V21.5H3V13.5'],
};
const MORE_ICON = 'M12,16A2,2 0 0,1 14,18'; // mdiDotsVertical: the narrow-screen ⋮ menu

function dashboardMenu(access) {
  const hidden = Object.entries(MENU_ICONS).filter(([flag]) => !access[flag]).flatMap(([, paths]) => paths);
  return root => {
    const shadow = root.shadowRoot;
    if (!shadow) return;
    const matches = el => hidden.some(path => (el.path || '').startsWith(path));
    // Wide screens: toolbar icon buttons. Narrow screens: menu items whose icon matches.
    shadow.querySelectorAll('ha-icon-button').forEach(button => { if (matches(button)) button.style.display = 'none'; });
    shadow.querySelectorAll('ha-svg-icon[slot="icon"]').forEach(icon => {
      if (matches(icon) && icon.parentElement) icon.parentElement.style.display = 'none';
    });
    // Drop the ⋮ menu itself when nothing in it is left.
    shadow.querySelectorAll('ha-icon-button[slot="trigger"]').forEach(trigger => {
      if (!(trigger.path || '').startsWith(MORE_ICON) || !trigger.parentElement) return;
      const menu = trigger.parentElement;
      const items = [...menu.children].filter(child => child !== trigger);
      if (items.length && items.every(item => item.style.display === 'none')) menu.style.display = 'none';
    });
  };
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
  if (!access.search || !access.assist || !access.edit_dashboard) afterRender('hui-root', dashboardMenu(access));
  if (!access.history_data) {
    afterRender('ha-more-info-dialog', dialog => {
      dialog.shadowRoot?.querySelectorAll('[slot="headerActionItems"]').forEach(button => {
        if ((button.path || '').startsWith(CHART_ICON)) button.style.display = 'none';
      });
    });
  }
}

if (!window.__accessManagerPopup) {
  window.__accessManagerPopup = true;
  start();
}
