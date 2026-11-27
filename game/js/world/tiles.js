// Tile definitions. Add new terrain here; pathfinding, vision and the
// renderer all read from this table.

export const T = {
  WALL: 0,
  FLOOR: 1,
  RUBBLE: 2,
  WATER: 3,
  PILLAR: 4,
  DOOR: 5,
  STAIRS: 6,
  CHEST: 7,
  CHEST_OPEN: 8,
};

// cost = movement cost to ENTER the tile (diagonal steps multiply it by 1.5).
export const TILE = {
  [T.WALL]:       { name: 'Wall',          walkable: false, opaque: true,  cost: Infinity },
  [T.FLOOR]:      { name: 'Floor',         walkable: true,  opaque: false, cost: 1 },
  [T.RUBBLE]:     { name: 'Rubble',        walkable: true,  opaque: false, cost: 2, difficult: true },
  [T.WATER]:      { name: 'Shallow Water', walkable: true,  opaque: false, cost: 2, difficult: true },
  [T.PILLAR]:     { name: 'Pillar',        walkable: false, opaque: true,  cost: Infinity },
  [T.DOOR]:       { name: 'Doorway',       walkable: true,  opaque: false, cost: 1 },
  [T.STAIRS]:     { name: 'Stairs Down',   walkable: true,  opaque: false, cost: 1 },
  [T.CHEST]:      { name: 'Chest',         walkable: false, opaque: false, cost: Infinity, interact: 'chest' },
  [T.CHEST_OPEN]: { name: 'Opened Chest',  walkable: false, opaque: false, cost: Infinity },
};

export const isWalkable = (t) => TILE[t].walkable;
export const isOpaque = (t) => TILE[t].opaque;
