// Class registry. Each class is pure data: base stats at level 1, growth per
// level, movement, and (later) its unique gimmick + skill tree.
// These are placeholder archetypes so the board is testable; the real
// character classes and builds will replace or extend them.

export const STAT_KEYS = ['hp', 'atk', 'def', 'mag', 'res', 'spd'];

export const CLASSES = {
  vanguard: {
    id: 'vanguard', name: 'Vanguard', role: 'Defender', color: '#e0b04a', move: 5,
    base:   { hp: 120, atk: 14, def: 12, mag: 3, res: 8, spd: 7 },
    growth: { hp: 11, atk: 1.5, def: 1.5, mag: 0.3, res: 1.0, spd: 0.5 },
    gimmick: 'TBD — e.g. Guard stance / taunt',
    skills: [],
  },
  ranger: {
    id: 'ranger', name: 'Ranger', role: 'Marksman', color: '#6fd08c', move: 7,
    base:   { hp: 85, atk: 16, def: 7, mag: 4, res: 6, spd: 12 },
    growth: { hp: 8, atk: 1.8, def: 0.8, mag: 0.4, res: 0.7, spd: 1.0 },
    gimmick: 'TBD — e.g. Mark targets / high ground bonus',
    skills: [],
  },
  arcanist: {
    id: 'arcanist', name: 'Arcanist', role: 'Caster', color: '#8f8cff', move: 5,
    base:   { hp: 75, atk: 5, def: 5, mag: 18, res: 11, spd: 9 },
    growth: { hp: 7, atk: 0.4, def: 0.6, mag: 2.0, res: 1.2, spd: 0.8 },
    gimmick: 'TBD — e.g. Element combos on terrain',
    skills: [],
  },
  cleric: {
    id: 'cleric', name: 'Cleric', role: 'Support', color: '#f2e6b8', move: 5,
    base:   { hp: 95, atk: 9, def: 9, mag: 14, res: 13, spd: 8 },
    growth: { hp: 9, atk: 0.8, def: 1.0, mag: 1.6, res: 1.4, spd: 0.6 },
    gimmick: 'TBD — e.g. Faith meter / auras',
    skills: [],
  },
  shade: {
    id: 'shade', name: 'Shade', role: 'Skirmisher', color: '#e0627a', move: 7,
    base:   { hp: 80, atk: 17, def: 6, mag: 6, res: 6, spd: 14 },
    growth: { hp: 7.5, atk: 1.9, def: 0.6, mag: 0.6, res: 0.6, spd: 1.2 },
    gimmick: 'TBD — e.g. Backstab from flanks / stealth',
    skills: [],
  },
};
