// Units on the board. Heroes wrap a persistent run record (level, xp, hp)
// that survives between floors; enemies are created fresh per floor.

import { CLASSES } from '../data/classes.js';
import { statsFor } from '../data/progression.js';

let nextId = 1;

export class Unit {
  constructor(o) {
    this.id = nextId++;
    this.team = o.team;            // 'hero' | 'enemy'
    this.name = o.name;
    this.def = o.def;              // class or enemy definition
    this.glyph = o.glyph;
    this.color = o.color;
    this.level = o.level;
    this.rarity = o.rarity ?? 3;
    this.xp = o.xp ?? 0;
    this.stats = statsFor(this.def, this.level, this.rarity);
    this.hp = o.hp == null ? this.stats.hp : Math.min(o.hp, this.stats.hp);
    this.x = o.x; this.y = o.y;    // logical tile
    this.rx = o.x; this.ry = o.y;  // render position (tweened)
    this.facing = 1;
    this.alive = true;
    this.awake = o.team === 'hero';
    this.moveLeft = 0;
    this.acted = false;
    this.initiative = 0;
    this.flash = 0;
    this.skills = o.skills ?? [];  // [{ id, level }] — filled by the skills system later
    this.record = o.record ?? null;
  }

  get maxHp() { return this.stats.hp; }
  get move() { return this.def.move; }
  get power() { return Math.max(this.stats.atk, this.stats.mag); }
}

export function createHero(record, x, y) {
  const cls = CLASSES[record.classId];
  return new Unit({
    team: 'hero', name: record.name, def: cls, glyph: record.name[0], color: cls.color,
    level: record.level, rarity: record.rarity, xp: record.xp, hp: record.hp, x, y, record,
  });
}

export function createEnemy(def, level, x, y) {
  return new Unit({
    team: 'enemy', name: def.name, def, glyph: def.glyph, color: def.color, level, rarity: 3, x, y,
  });
}
