// Final stat computation. DOM-free.
import { getCharacter, getClass } from '../core/registry.js';
import { getItem, SLOT_KEYS } from '../core/state.js';

export const PRIMARY = ['str', 'dex', 'int', 'vit', 'spi'];
export const DERIVED = ['maxHp', 'maxMana', 'attack', 'magic', 'defense', 'resistance', 'speed', 'crit', 'critDmg', 'dodge', 'manaRegen', 'lifesteal'];
export const ALL_STATS = [...PRIMARY, ...DERIVED];

export const STAT_LABELS = {
  str: 'Strength', dex: 'Dexterity', int: 'Intellect', vit: 'Vitality', spi: 'Spirit',
  maxHp: 'Max HP', maxMana: 'Max Mana', attack: 'Attack', magic: 'Magic', defense: 'Defense',
  resistance: 'Resistance', speed: 'Speed', crit: 'Crit %', critDmg: 'Crit Dmg %', dodge: 'Dodge %',
  manaRegen: 'Mana Regen', lifesteal: 'Lifesteal %',
};

/** Human label for any stat key, including xxxPct keys. */
export function statLabel(key) {
  if (key.endsWith('Pct')) return `${STAT_LABELS[key.slice(0, -3)] || key.slice(0, -3)} %`;
  return STAT_LABELS[key] || key;
}

function addInto(target, mods, scale = 1) {
  for (const [k, v] of Object.entries(mods || {})) target[k] = (target[k] || 0) + v * scale;
}

/** Derived stats from primaries (before flat/pct derived modifiers). */
export function deriveFromPrimary(p) {
  return {
    maxHp: 40 + p.vit * 12 + p.str * 2,
    maxMana: 20 + p.spi * 8 + p.int * 2,
    attack: p.str * 2 + p.dex * 1,
    magic: p.int * 2.5 + p.spi * 0.5,
    defense: p.vit * 1 + p.str * 0.5,
    resistance: p.spi * 1 + p.int * 0.5,
    speed: 10 + p.dex * 0.5,
    crit: 5 + p.dex * 0.4,
    critDmg: 150,
    dodge: p.dex * 0.2,
    manaRegen: 2 + p.spi * 0.2,
    lifesteal: 0,
  };
}

/** Collect all flat modifiers from equipped items for an owned instance. */
export function equippedItems(inst) {
  return SLOT_KEYS.map((k) => getItem(inst.equipment?.[k])).filter(Boolean);
}

/**
 * Compute final stats for an owned character instance.
 * opts.items: override item list (e.g. for previewing an equip swap)
 * Returns { primary, derived, mods, final } where final = merged primary+derived (rounded).
 */
export function computeStats(inst, opts = {}) {
  const def = getCharacter(inst.id);
  if (!def) throw new Error(`computeStats: unknown character ${inst.id}`);
  const cls = inst.classId ? getClass(inst.classId) : null;
  const lvl = inst.level - 1;
  const starMult = 1 + 0.05 * ((inst.stars || 1) - 1);

  const primary = {};
  for (const k of PRIMARY) primary[k] = ((def.baseStats?.[k] || 0) + (def.growth?.[k] || 0) * lvl) * starMult;

  // gather modifiers: class bonus + class growth + items
  const mods = {};
  if (cls) {
    addInto(mods, cls.statBonus);
    addInto(mods, cls.statGrowth, lvl);
  }
  const items = opts.items || equippedItems(inst);
  for (const it of items) addInto(mods, it.stats);
  if (opts.extraMods) addInto(mods, opts.extraMods);

  for (const k of PRIMARY) primary[k] += mods[k] || 0;
  for (const k of PRIMARY) primary[k] *= 1 + (mods[`${k}Pct`] || 0) / 100;

  const derived = deriveFromPrimary(primary);
  for (const k of DERIVED) derived[k] += mods[k] || 0;
  for (const k of DERIVED) derived[k] *= 1 + (mods[`${k}Pct`] || 0) / 100;

  // clamps
  derived.crit = Math.min(derived.crit, 75);
  derived.dodge = Math.min(derived.dodge, 50);

  const final = {};
  for (const k of PRIMARY) final[k] = Math.round(primary[k]);
  for (const k of DERIVED) final[k] = Math.round(derived[k] * 10) / 10;
  final.maxHp = Math.round(final.maxHp);
  final.maxMana = Math.round(final.maxMana);
  return { primary, derived, mods, final };
}

/** Single number for sorting/displaying "power". */
export function powerRating(inst) {
  const f = computeStats(inst).final;
  return Math.round(f.maxHp * 0.3 + f.maxMana * 0.1 + f.attack * 2 + f.magic * 2 + f.defense * 1.5 + f.resistance * 1.5 + f.speed * 2 + f.crit * 2);
}
