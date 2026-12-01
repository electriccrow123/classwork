// Player save state. Works in browser (localStorage) and node (memory fallback).
import { Registry, getCharacter } from './registry.js';
import { emit } from './events.js';

export const SAVE_KEY = 'shardbound.save.v1';
export const SAVE_VERSION = 1;
export const MAX_LEVEL = 60;
export const HOTBAR_SIZE = 10;

/** Equipment slot keys -> item slot type. Order = display order. */
export const SLOT_DEFS = [
  { key: 'head', type: 'head', label: 'Head' },
  { key: 'earringL', type: 'earring', label: 'Earring (L)' },
  { key: 'earringR', type: 'earring', label: 'Earring (R)' },
  { key: 'neck', type: 'neck', label: 'Neck' },
  { key: 'torso', type: 'torso', label: 'Torso' },
  { key: 'bracerL', type: 'bracer', label: 'Bracer (L)' },
  { key: 'bracerR', type: 'bracer', label: 'Bracer (R)' },
  { key: 'mainHand', type: 'mainHand', label: 'Main Hand' },
  { key: 'offHand', type: 'offHand', label: 'Off Hand' },
  ...[1, 2, 3, 4, 5].map((i) => ({ key: `ringL${i}`, type: 'ring', label: `Ring L${i}` })),
  ...[1, 2, 3, 4, 5].map((i) => ({ key: `ringR${i}`, type: 'ring', label: `Ring R${i}` })),
  { key: 'pants', type: 'pants', label: 'Pants' },
  { key: 'underwear', type: 'underwear', label: 'Underwear' },
  { key: 'feet', type: 'feet', label: 'Feet' },
];
export const SLOT_KEYS = SLOT_DEFS.map((s) => s.key);
export const SLOT_TYPES = [...new Set(SLOT_DEFS.map((s) => s.type))];
export const slotType = (key) => SLOT_DEFS.find((s) => s.key === key)?.type;

const storage = (() => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* ignore */ }
  const mem = {};
  return { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
})();

let state = null;

export function newState() {
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    currencies: { gems: 3000, gold: 500, tickets: 2, shards: 0 },
    roster: {},
    unlockedClasses: [],
    inventory: [],
    gacha: { pity: {}, history: [] },
    settings: { combatMode: 'tactical', sound: true },
    progress: { deepestFloor: 0, runs: 0, kills: 0 },
    lastParty: [],
  };
}

export function getState() {
  if (!state) load();
  return state;
}

export function load() {
  try {
    const raw = storage.getItem(SAVE_KEY);
    state = raw ? migrate(JSON.parse(raw)) : newState();
  } catch (e) {
    console.error('[state] corrupt save, starting fresh', e);
    state = newState();
  }
  return state;
}

function migrate(s) {
  const fresh = newState();
  // shallow-fill any missing top-level keys so older saves keep working
  for (const k of Object.keys(fresh)) if (s[k] === undefined) s[k] = fresh[k];
  for (const k of Object.keys(fresh.currencies)) if (s.currencies[k] === undefined) s.currencies[k] = fresh.currencies[k];
  // ensure every roster entry has every slot key
  for (const inst of Object.values(s.roster)) {
    inst.equipment = inst.equipment || {};
    for (const key of SLOT_KEYS) if (!(key in inst.equipment)) inst.equipment[key] = null;
    inst.perks = inst.perks || {};
    inst.hotbar = inst.hotbar || Array(HOTBAR_SIZE).fill(null);
  }
  s.version = SAVE_VERSION;
  return s;
}

let saveTimer = null;
export function save(immediate = false) {
  if (!state) return;
  const write = () => {
    try { storage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { console.error('[state] save failed', e); }
  };
  emit('state:changed', state);
  if (immediate) return write();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(write, 150);
}

export function resetState() {
  storage.removeItem(SAVE_KEY);
  state = newState();
  save(true);
  return state;
}

export function exportSave() { return btoa(unescape(encodeURIComponent(JSON.stringify(getState())))); }
export function importSave(str) {
  state = migrate(JSON.parse(decodeURIComponent(escape(atob(str)))));
  save(true);
}

// ---------- currencies ----------
export function getCurrency(id) { return getState().currencies[id] || 0; }
export function addCurrency(id, amount) {
  const s = getState();
  s.currencies[id] = Math.max(0, (s.currencies[id] || 0) + amount);
  emit('currency:changed', { id, value: s.currencies[id] });
  save();
}
export function spendCurrency(id, amount) {
  if (getCurrency(id) < amount) return false;
  addCurrency(id, -amount);
  return true;
}

// ---------- roster ----------
export function ownsCharacter(id) { return !!getState().roster[id]; }
export function getOwned(id) { return getState().roster[id]; }
export function getOwnedList() { return Object.values(getState().roster); }

/**
 * Grant a character. If already owned, increases stars (dupe) instead.
 * Returns { instance, isNew, starsGained }.
 */
export function grantCharacter(charId) {
  const def = getCharacter(charId);
  if (!def) throw new Error(`grantCharacter: unknown ${charId}`);
  const s = getState();
  let inst = s.roster[charId];
  if (inst) {
    const before = inst.stars;
    inst.stars = Math.min(6, inst.stars + 1);
    if (inst.stars === before) addCurrency('shards', 20 * def.rarity);
    save();
    emit('roster:changed', inst);
    return { instance: inst, isNew: false, starsGained: inst.stars - before };
  }
  inst = {
    id: charId,
    level: 1,
    xp: 0,
    stars: 1,
    classId: def.defaultClass || def.classes?.[0] || null,
    equipment: Object.fromEntries(SLOT_KEYS.map((k) => [k, null])),
    skillPoints: 1,
    perks: {},
    hotbar: Array(HOTBAR_SIZE).fill(null),
    obtainedAt: Date.now(),
  };
  s.roster[charId] = inst;
  for (const cl of def.classes || []) if (!s.unlockedClasses.includes(cl)) s.unlockedClasses.push(cl);
  save();
  emit('roster:changed', inst);
  return { instance: inst, isNew: true, starsGained: 0 };
}

export function xpToNext(level) { return Math.floor(60 * Math.pow(level, 1.55)); }

/** Adds xp, handles level ups (1 skill point per level, +1 bonus every 5). Returns levels gained. */
export function grantXp(inst, amount) {
  let gained = 0;
  inst.xp += Math.floor(amount);
  while (inst.level < MAX_LEVEL && inst.xp >= xpToNext(inst.level)) {
    inst.xp -= xpToNext(inst.level);
    inst.level++;
    inst.skillPoints += inst.level % 5 === 0 ? 2 : 1;
    gained++;
  }
  if (inst.level >= MAX_LEVEL) inst.xp = 0;
  save();
  if (gained) emit('roster:changed', inst);
  return gained;
}

// ---------- inventory (raw add/remove; equip logic lives in systems/inventory.js) ----------
export function addItem(item) {
  getState().inventory.push(item);
  save();
  emit('inventory:changed', { added: item });
  return item;
}
export function removeItem(uid) {
  const s = getState();
  const idx = s.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return null;
  const [item] = s.inventory.splice(idx, 1);
  for (const inst of Object.values(s.roster)) {
    for (const k of SLOT_KEYS) if (inst.equipment[k] === uid) inst.equipment[k] = null;
  }
  save();
  emit('inventory:changed', { removed: item });
  return item;
}
export function getItem(uid) { return uid ? getState().inventory.find((i) => i.uid === uid) : null; }

export function isClassUnlocked(classId) { return getState().unlockedClasses.includes(classId); }
export function allUnlockedClasses() { return getState().unlockedClasses.map((id) => Registry.classes[id]).filter(Boolean); }
