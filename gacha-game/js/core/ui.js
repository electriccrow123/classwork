// DOM helpers + screen router. Browser only.

/**
 * Hyperscript: h('div.card#id', { onclick, style: {...}, class: 'x', dataset: {} }, ...children)
 * Children may be strings, numbers, nodes, arrays, null/false (skipped).
 */
export function h(tag, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null && attrs !== false) children.unshift(attrs);
    attrs = {};
  }
  const [, name = 'div', rest = ''] = tag.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(name || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'class' || k === 'className') String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function toast(msg, { type = 'info', ms = 2200 } = {}) {
  let host = document.getElementById('toasts');
  if (!host) { host = h('div#toasts'); document.body.appendChild(host); }
  const t = h(`div.toast.toast-${type}`, msg);
  host.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

/**
 * modal({ title, content: Node|string, actions: [{ label, primary, onClick, close=true }], dismissable=true, className })
 * returns { close, el }
 */
export function modal({ title, content, actions = [], dismissable = true, className = '' } = {}) {
  const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
  const overlay = h('div.modal-overlay', {
    onclick: (e) => { if (dismissable && e.target === overlay) close(); },
  },
  h('div.modal', { class: className },
    title && h('div.modal-title', title, dismissable && h('button.modal-x', { onclick: close, 'aria-label': 'Close' }, '✕')),
    h('div.modal-body', content),
    actions.length > 0 && h('div.modal-actions', actions.map((a) => h(`button.btn${a.primary ? '.btn-primary' : ''}`, {
      disabled: a.disabled,
      onclick: () => { a.onClick?.(); if (a.close !== false) close(); },
    }, a.label)))));
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return { close, el: overlay };
}

export function confirmDialog(title, text) {
  return new Promise((resolve) => {
    modal({ title, content: text, dismissable: false, actions: [
      { label: 'Cancel', onClick: () => resolve(false) },
      { label: 'Confirm', primary: true, onClick: () => resolve(true) },
    ] });
  });
}

// ---------------- Router ----------------
// Screen module: export default { id, title, icon, nav: bool, hideNav: bool, render(root, params) -> cleanup? }
const screens = new Map();
let current = { id: null, cleanup: null, params: null };
const historyStack = [];

export function registerScreen(screen) { screens.set(screen.id, screen); }
export function getScreens() { return [...screens.values()]; }
export function currentScreen() { return current.id; }

export function go(id, params = {}, { replace = false } = {}) {
  const screen = screens.get(id);
  if (!screen) { console.error(`[router] no screen ${id}`); return; }
  if (current.id && !replace) historyStack.push({ id: current.id, params: current.params });
  try { current.cleanup?.(); } catch (e) { console.error(e); }
  const root = clear(document.getElementById('screen'));
  root.className = `screen screen-${id}`;
  document.body.classList.toggle('hide-nav', !!screen.hideNav);
  current = { id, params, cleanup: null };
  try {
    current.cleanup = screen.render(root, params) || null;
  } catch (e) {
    console.error(`[router] render ${id} failed`, e);
    root.appendChild(h('div.panel', h('h2', 'Something broke'), h('pre.error', String(e.stack || e))));
  }
  renderNav();
  root.scrollTop = 0;
}

export function back(fallback = 'home') {
  const prev = historyStack.pop();
  if (prev) go(prev.id, prev.params, { replace: true });
  else go(fallback, {}, { replace: true });
}

/** Re-render the current screen with the same params (e.g. after state change). */
export function refresh() { if (current.id) go(current.id, current.params, { replace: true }); }

function renderNav() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  clear(nav);
  for (const s of screens.values()) {
    if (!s.nav) continue;
    nav.appendChild(h(`button.nav-btn${s.id === current.id ? '.active' : ''}`, { onclick: () => go(s.id) },
      h('span.nav-icon', s.icon || '•'), h('span.nav-label', s.title)));
  }
}

// ------------- small shared widgets -------------
export const RARITY_COLORS = {
  common: '#9aa4b2', uncommon: '#4cc471', rare: '#4c9bff', epic: '#b25cff', legendary: '#ffb02e', mythic: '#ff4d6d',
  3: '#4c9bff', 4: '#b25cff', 5: '#ffb02e',
};
export const stars = (n) => '★'.repeat(n);

export function bar(value, max, { color = 'var(--hp)', label = '' } = {}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return h('div.bar', h('div.bar-fill', { style: { width: `${pct}%`, background: color } }),
    h('div.bar-text', label || `${Math.round(value)}/${Math.round(max)}`));
}

/** Small currency header pill row. */
export function currencyBar(currencies) {
  const icons = { gems: '💎', gold: '🪙', tickets: '🎟️', shards: '✨' };
  return h('div.currency-bar', Object.entries(icons).map(([k, icon]) =>
    h('span.currency', { title: k }, icon, ' ', String(currencies[k] ?? 0))));
}

/** Character/enemy portrait bubble. def needs { icon, color }. size in px. */
export function portrait(def, size = 56, extraClass = '') {
  return h(`div.portrait${extraClass ? '.' + extraClass : ''}`, {
    style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.6)}px`,
      background: `radial-gradient(circle at 35% 30%, ${def?.color || '#556'}cc, ${def?.color || '#556'}33 70%)`,
      borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      border: `2px solid ${def?.color || '#556'}` },
  }, def?.icon || '❔');
}
