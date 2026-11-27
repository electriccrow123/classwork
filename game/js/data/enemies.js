// Enemy definitions. Same stat shape as classes so progression.statsFor works.

export const ENEMIES = {
  gloop: {
    id: 'gloop', name: 'Gloop', glyph: 'g', color: '#5fcf7a', move: 4, xp: 18,
    minFloor: 1, weight: 5,
    base: { hp: 40, atk: 9, def: 3, mag: 0, res: 2, spd: 4 },
    growth: { hp: 6, atk: 1.0, def: 0.5, mag: 0, res: 0.3, spd: 0.3 },
  },
  rattler: {
    id: 'rattler', name: 'Bone Rattler', glyph: 'r', color: '#d8d2c0', move: 5, xp: 24,
    minFloor: 1, weight: 4,
    base: { hp: 52, atk: 12, def: 6, mag: 0, res: 3, spd: 7 },
    growth: { hp: 7, atk: 1.3, def: 0.8, mag: 0, res: 0.4, spd: 0.5 },
  },
  skulker: {
    id: 'skulker', name: 'Skulker', glyph: 'k', color: '#e07b45', move: 6, xp: 30,
    minFloor: 2, weight: 3,
    base: { hp: 48, atk: 15, def: 4, mag: 0, res: 4, spd: 12 },
    growth: { hp: 6, atk: 1.6, def: 0.5, mag: 0, res: 0.5, spd: 0.9 },
  },
  warden: {
    id: 'warden', name: 'Hollow Warden', glyph: 'W', color: '#9a86ff', move: 4, xp: 60,
    minFloor: 4, weight: 1,
    base: { hp: 120, atk: 18, def: 12, mag: 8, res: 10, spd: 5 },
    growth: { hp: 12, atk: 1.6, def: 1.2, mag: 0.8, res: 1.0, spd: 0.4 },
  },
};

export function enemyTableForFloor(floor) {
  return Object.values(ENEMIES)
    .filter((e) => floor >= e.minFloor)
    .map((e) => ({ weight: e.weight, value: e.id }));
}
