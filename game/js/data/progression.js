// Leveling framework: levels 1–200, XP curve, rarity (gacha star) scaling,
// and per-skill upgrade levels. Shared by heroes and enemies.

import { STAT_KEYS } from './classes.js';

export const MAX_LEVEL = 200;

// Star rarity from the gacha pull. Multiplies all stats; higher rarity
// characters will also unlock extra skill slots / ascension later.
export const RARITY = {
  1: { stars: 1, label: 'Common',    mult: 0.90, color: '#9aa0a6' },
  2: { stars: 2, label: 'Uncommon',  mult: 0.95, color: '#6fd08c' },
  3: { stars: 3, label: 'Rare',      mult: 1.00, color: '#5aa9ff' },
  4: { stars: 4, label: 'Epic',      mult: 1.08, color: '#c07cff' },
  5: { stars: 5, label: 'Legendary', mult: 1.16, color: '#ffc94d' },
};

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level) {
  if (level >= MAX_LEVEL) return Infinity;
  return Math.floor(40 * Math.pow(level, 1.55) + 60);
}

export function statsFor(def, level, rarity = 3) {
  const mult = (RARITY[rarity] || RARITY[3]).mult;
  const out = {};
  for (const k of STAT_KEYS) {
    out[k] = Math.round((def.base[k] + def.growth[k] * (level - 1)) * mult);
  }
  return out;
}

/** Adds XP to a unit, applying level-ups. Returns number of levels gained. */
export function grantXp(unit, amount) {
  if (unit.level >= MAX_LEVEL) return 0;
  unit.xp += amount;
  let gained = 0;
  while (unit.level < MAX_LEVEL && unit.xp >= xpToNext(unit.level)) {
    unit.xp -= xpToNext(unit.level);
    unit.level++;
    gained++;
  }
  if (unit.level >= MAX_LEVEL) unit.xp = 0;
  if (gained) {
    const oldMax = unit.stats.hp;
    unit.stats = statsFor(unit.def, unit.level, unit.rarity);
    unit.hp += unit.stats.hp - oldMax; // keep damage taken, add new max HP
  }
  return gained;
}

// --- Skills ----------------------------------------------------------------
// Each character will own skills like { id, level, maxLevel }. Upgrading is
// separate from character level so builds can diverge.
export const SKILL_MAX_LEVEL = 10;

export function skillUpgradeCost(skillLevel) {
  return { gold: Math.floor(100 * Math.pow(skillLevel, 1.8)), materials: skillLevel };
}
