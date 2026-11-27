// Placeholder loot table. Items persist through the run (roguelike inventory)
// and will later feed gear, skill upgrades and crafting.

const LOOT = [
  { id: 'draught',  name: 'Healing Draught', kind: 'consumable', weight: 6 },
  { id: 'ember',    name: 'Ember Shard',     kind: 'material',   weight: 5 },
  { id: 'tome',     name: 'Skill Tome',      kind: 'material',   weight: 2 },
  { id: 'blade',    name: 'Notched Blade',   kind: 'gear',       weight: 2 },
  { id: 'charm',    name: 'Warding Charm',   kind: 'gear',       weight: 2 },
  { id: 'sigil',    name: 'Summon Sigil',    kind: 'currency',   weight: 1 },
];

export function rollLoot(rng, floor) {
  const base = rng.weighted(LOOT.map((l) => ({ weight: l.weight, value: l })));
  let rarity = 1;
  const bump = Math.min(0.45, 0.12 + floor * 0.03);
  while (rarity < 5 && rng.chance(bump)) rarity++;
  return {
    gold: rng.int(5, 15) * floor,
    item: { id: base.id, name: base.name, kind: base.kind, rarity },
  };
}
