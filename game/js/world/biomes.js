// Visual themes per depth band. Every 3 floors the dungeon changes biome.
// Later these can also carry enemy tables, hazards and music.

export const BIOMES = [
  {
    id: 'crypt', name: 'Sunken Crypt',
    bg: '#07060b', floor: '#3b3646', floorAlt: '#36313f', speck: '#4a4456',
    wall: '#15131c', wallTop: '#4d4660', wallFace: '#2a2535',
    water: '#25476a', waterHi: '#4f86b3', rubble: '#5b5366', accent: '#9d8cff',
  },
  {
    id: 'caverns', name: 'Ember Caverns',
    bg: '#0b0605', floor: '#47332b', floorAlt: '#422f28', speck: '#5a4033',
    wall: '#1a0f0c', wallTop: '#6b4232', wallFace: '#38221a',
    water: '#7a3416', waterHi: '#e0742c', rubble: '#6e5244', accent: '#ff9a4d',
  },
  {
    id: 'grove', name: 'Hollow Grove',
    bg: '#040906', floor: '#2f4233', floorAlt: '#2b3d2f', speck: '#3e5643',
    wall: '#0d1810', wallTop: '#3f5c3f', wallFace: '#1f3222',
    water: '#1f5a5a', waterHi: '#55b5a8', rubble: '#4d5e44', accent: '#7fe08a',
  },
];

export function biomeForFloor(floor) {
  return BIOMES[Math.floor((floor - 1) / 3) % BIOMES.length];
}
