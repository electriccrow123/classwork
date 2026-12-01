// Ability resolution, perk trees, loadouts & hotbars. DOM-free.
import { getAbility, getSkillTree, getCharacter, getClass } from '../core/registry.js';
import { getItem, SLOT_KEYS, HOTBAR_SIZE, save } from '../core/state.js';
import { emit } from '../core/events.js';

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}
const matches = (effect, match = {}) => Object.entries(match).every(([k, v]) => effect[k] === v);

/** Mod operations. Add new ops here (and document them in NOTES.md §4.5). */
export const MOD_OPS = {
  add: (a, m) => setPath(a, m.path, (getPath(a, m.path) || 0) + m.value),
  mult: (a, m) => setPath(a, m.path, (getPath(a, m.path) || 0) * m.value),
  set: (a, m) => setPath(a, m.path, clone(m.value)),
  addEffect: (a, m) => { a.effects = a.effects || []; a.effects.push(clone(m.effect)); },
  addTag: (a, m) => { a.tags = a.tags || []; if (!a.tags.includes(m.tag)) a.tags.push(m.tag); },
  effectMult: (a, m) => { for (const e of a.effects || []) if (matches(e, m.match)) e[m.key] = (e[m.key] || 0) * m.value; },
  effectAdd: (a, m) => { for (const e of a.effects || []) if (matches(e, m.match)) e[m.key] = (e[m.key] || 0) + m.value; },
  effectSet: (a, m) => { for (const e of a.effects || []) if (matches(e, m.match)) e[m.key] = clone(m.value); },
};

export function applyMods(ability, mods) {
  for (const m of mods || []) {
    const fn = MOD_OPS[m.op];
    if (!fn) { console.warn(`[abilities] unknown mod op ${m.op}`); continue; }
    fn(ability, m);
  }
  return ability;
}

/**
 * Return a fresh copy of the ability with the given perk node ids applied (in tree order).
 * resolved.perks lists the applied node names for UI.
 */
export function resolveAbility(abilityId, perkIds = []) {
  const base = getAbility(abilityId);
  if (!base) return null;
  const a = clone(base);
  a.cost = { ap: 1, mana: 0, ...(a.cost || {}) };
  a.effects = a.effects || [];
  a.tags = a.tags || [];
  a.range = a.range ?? 1;
  a.aoe = a.aoe ?? 0;
  a.cooldown = a.cooldown ?? 0;
  a.target = a.target || 'enemy';
  a.appliedPerks = [];
  const tree = getSkillTree(abilityId);
  if (tree && perkIds.length) {
    for (const node of tree.nodes) {
      if (perkIds.includes(node.id)) {
        applyMods(a, node.mods);
        a.appliedPerks.push(node.name);
      }
    }
  }
  return a;
}

// ---------- perk purchasing ----------
export function perkState(inst, abilityId, nodeId) {
  const tree = getSkillTree(abilityId);
  const node = tree?.nodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, reason: 'Unknown perk' };
  const owned = inst.perks?.[abilityId] || [];
  if (owned.includes(nodeId)) return { ok: false, owned: true, reason: 'Owned' };
  if ((node.level || 1) > inst.level) return { ok: false, reason: `Requires level ${node.level}` };
  if (node.requires?.length && !node.requires.every((r) => owned.includes(r))) return { ok: false, reason: 'Requires previous perk' };
  if (node.requiresAny?.length && !node.requiresAny.some((r) => owned.includes(r))) return { ok: false, reason: 'Requires a previous perk' };
  if (node.excludes?.some((x) => owned.includes(x))) return { ok: false, reason: 'Conflicts with a chosen perk' };
  if ((node.cost || 1) > inst.skillPoints) return { ok: false, reason: 'Not enough skill points' };
  return { ok: true };
}

export function buyPerk(inst, abilityId, nodeId) {
  const st = perkState(inst, abilityId, nodeId);
  if (!st.ok) return st;
  const node = getSkillTree(abilityId).nodes.find((n) => n.id === nodeId);
  inst.skillPoints -= node.cost || 1;
  inst.perks[abilityId] = [...(inst.perks[abilityId] || []), nodeId];
  save();
  emit('roster:changed', inst);
  return { ok: true };
}

/** Refund every perk on one ability (or all if abilityId omitted). */
export function refundPerks(inst, abilityId) {
  const ids = abilityId ? [abilityId] : Object.keys(inst.perks || {});
  for (const aid of ids) {
    const tree = getSkillTree(aid);
    for (const nid of inst.perks[aid] || []) inst.skillPoints += tree?.nodes.find((n) => n.id === nid)?.cost || 1;
    delete inst.perks[aid];
  }
  save();
  emit('roster:changed', inst);
}

// ---------- loadouts ----------
/**
 * Every ability this character can currently put on the hotbar.
 * Returns [{ id, source: 'basic'|'class'|'signature'|'item', unlocked, level, ability(resolved) }]
 * Locked entries (level too low) are included with unlocked=false so the UI can preview them.
 */
export function getLoadout(inst) {
  const def = getCharacter(inst.id);
  const cls = inst.classId ? getClass(inst.classId) : null;
  const out = [];
  const seen = new Set();
  const push = (id, source, level = 1) => {
    if (seen.has(id) || !getAbility(id)) return;
    seen.add(id);
    out.push({ id, source, level, unlocked: inst.level >= level, ability: resolveAbility(id, inst.perks?.[id] || []) });
  };
  for (const id of def.basicAbilities || []) push(id, 'basic');
  for (const s of def.signatureAbilities || []) push(s.id, 'signature', s.level || 1);
  for (const a of cls?.abilities || []) push(a.id, 'class', a.level || 1);
  for (const k of SLOT_KEYS) {
    const it = getItem(inst.equipment?.[k]);
    if (it?.grantsAbility) push(it.grantsAbility, 'item');
  }
  return out;
}

/** Hotbar ability ids, auto-filling empty bars with unlocked abilities. Invalid ids are dropped. */
export function getHotbar(inst) {
  const usable = getLoadout(inst).filter((l) => l.unlocked);
  const usableIds = new Set(usable.map((l) => l.id));
  let bar = (inst.hotbar || []).map((id) => (id && usableIds.has(id) ? id : null));
  if (bar.every((x) => !x)) {
    // default: signature → class → basic
    const order = ['signature', 'class', 'basic', 'item'];
    const sorted = usable.slice().sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
    bar = sorted.slice(0, HOTBAR_SIZE).map((l) => l.id);
  }
  while (bar.length < HOTBAR_SIZE) bar.push(null);
  return bar.slice(0, HOTBAR_SIZE);
}

export function setHotbarSlot(inst, index, abilityId) {
  const bar = getHotbar(inst);
  const existing = bar.indexOf(abilityId);
  if (abilityId && existing >= 0) bar[existing] = bar[index]; // swap
  bar[index] = abilityId;
  inst.hotbar = bar;
  save();
  emit('roster:changed', inst);
}

/** Resolved abilities on the hotbar, in order, nulls removed. Used by combat. */
export function getCombatAbilities(inst) {
  return getHotbar(inst).filter(Boolean).map((id) => resolveAbility(id, inst.perks?.[id] || []));
}

/** Plain-language summary of an ability's effects (for tooltips & cards). */
export function describeEffects(ability) {
  const parts = [];
  for (const e of ability.effects || []) {
    switch (e.type) {
      case 'damage': parts.push(`${e.hits > 1 ? `${e.hits}× ` : ''}${Math.round(e.mult * 100)}% ${e.scale}${e.flat ? ` +${e.flat}` : ''} ${e.element || ability.element || 'physical'} dmg`); break;
      case 'heal': parts.push(`Heal ${Math.round(e.mult * 100)}% ${e.scale}${e.flat ? ` +${e.flat}` : ''}`); break;
      case 'shield': parts.push(`Shield ${Math.round(e.mult * 100)}% ${e.scale} (${e.duration || 2}t)`); break;
      case 'status': parts.push(`${Math.round((e.chance ?? 1) * 100)}% ${e.status} ${e.duration || 1}t${e.target === 'self' ? ' (self)' : ''}`); break;
      case 'resource': parts.push(`${e.amount === 'max' ? 'Refill' : `${e.amount > 0 ? '+' : ''}${e.amount}`} ${e.resource}`); break;
      case 'move': parts.push(`${e.kind} ${e.distance}`); break;
      case 'cleanse': parts.push('Cleanse'); break;
      default: parts.push(e.type);
    }
  }
  return parts.join(' · ');
}

export function describeCost(ability) {
  return Object.entries(ability.cost || {}).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ');
}
