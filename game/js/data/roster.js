// Starter roster: placeholder characters so a party can be formed.
// Later this becomes the gacha collection (pulled characters, dupes, etc).

export const ROSTER = [
  { id: 'aldric',  name: 'Aldric',  classId: 'vanguard', rarity: 4, title: 'Oathbound Shield' },
  { id: 'sera',    name: 'Sera',    classId: 'ranger',   rarity: 3, title: 'Thornwind Scout' },
  { id: 'myrr',    name: 'Myrr',    classId: 'arcanist', rarity: 4, title: 'Lantern Savant' },
  { id: 'tamsin',  name: 'Tamsin',  classId: 'cleric',   rarity: 3, title: 'Dawnkeeper' },
  { id: 'vex',     name: 'Vex',     classId: 'shade',    rarity: 5, title: 'Knife in the Hush' },
  { id: 'bruna',   name: 'Bruna',   classId: 'vanguard', rarity: 2, title: 'Ironhide Recruit' },
];

export const MAX_PARTY = 4;
export const DEFAULT_PARTY = ['aldric', 'sera', 'myrr', 'tamsin'];

export const rosterById = (id) => ROSTER.find((r) => r.id === id);
