// The board session for one floor.
//
// Two modes, Baldur's Gate style:
//   explore — no enemies awake. Tap a hero to lead; the party follows.
//   combat  — triggered when an enemy is spotted. Initiative order
//             (d20 + SPD/5); each unit gets a move budget + one action.
//
// Collision rules (D&D-like): you can pass through allies but not end on
// them; enemies block movement entirely; walls/pillars/chests block.

import { RNG } from '../core/rng.js';
import { generateFloor } from '../world/mapgen.js';
import { T, TILE } from '../world/tiles.js';
import { computeReach, buildPath, reachCost, NEIGHBORS_8 } from '../world/pathfinding.js';
import { computeVisible } from '../world/fov.js';
import { createHero, createEnemy } from '../entities/unit.js';
import { ENEMIES } from '../data/enemies.js';
import { grantXp } from '../data/progression.js';
import { rollLoot } from '../data/items.js';

export const EXPLORE_BUDGET = 30;
export const VISION_RADIUS = 7;

export class Game {
  constructor(run, settings, hooks = {}) {
    this.run = run;
    this.settings = settings;
    this.hooks = hooks;
    this.tweens = [];
    this.floaters = [];
    this.time = 0;
    this.loadFloor();
  }

  // ---- hooks --------------------------------------------------------------
  emit(type, data) { this.hooks.onEvent?.(type, data); }
  log(msg, kind = 'info') { this.hooks.onLog?.(msg, kind); }
  refresh() { this.hooks.onChange?.(); }

  // ---- queries ------------------------------------------------------------
  idx(x, y) { return y * this.map.width + x; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.map.width && y < this.map.height; }
  tileAt(x, y) { return this.map.tiles[this.idx(x, y)]; }
  unitAt(x, y) { return this.units.find((u) => u.alive && u.x === x && u.y === y) || null; }
  get heroes() { return this.units.filter((u) => u.team === 'hero' && u.alive); }
  get enemies() { return this.units.filter((u) => u.team === 'enemy' && u.alive); }
  isAdjacent(a, x, y) { return Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) === 1; }
  isVisible(x, y) { return !!this.visible[this.idx(x, y)]; }

  activeUnit() {
    if (this.mode === 'combat') return this.order[this.turnIndex] || null;
    return this.selected?.alive ? this.selected : null;
  }

  activeHero() {
    const u = this.activeUnit();
    return u && u.team === 'hero' ? u : null;
  }

  canEndAt(x, y) {
    if (!this.reach || !this.inBounds(x, y)) return false;
    if (x === this.reach.sx && y === this.reach.sy) return false;
    return Number.isFinite(reachCost(this.reach, x, y)) && !this.unitAt(x, y);
  }

  attackTargets() {
    const a = this.activeHero();
    if (!a || this.mode !== 'combat' || a.acted || this.phase !== 'input') return [];
    return this.enemies.filter((e) => this.isAdjacent(a, e.x, e.y));
  }

  canDescend() {
    const s = this.selected;
    return this.mode === 'explore' && this.phase === 'input' && s?.alive && this.tileAt(s.x, s.y) === T.STAIRS;
  }

  // ---- floor setup ----------------------------------------------------------
  loadFloor() {
    const { seed, floor } = this.run;
    this.map = generateFloor(seed, floor);
    this.rng = new RNG(`${seed}|floor:${floor}|play`);
    const size = this.map.width * this.map.height;
    this.explored = new Uint8Array(size);
    this.visible = new Uint8Array(size);
    this.units = [];
    this.order = [];
    this.turnIndex = 0;
    this.round = 0;
    this.mode = 'explore';
    this.phase = 'input';
    this.preview = null;
    this.reach = null;
    this.tweens = [];
    this.floaters = [];

    const spots = this.freeSpotsNear(this.map.start.x, this.map.start.y, this.run.party.length);
    this.run.party.forEach((rec, i) => {
      if (spots[i]) this.units.push(createHero(rec, spots[i].x, spots[i].y));
    });
    for (const s of this.map.enemySpawns) {
      this.units.push(createEnemy(ENEMIES[s.type], s.level, s.x, s.y));
    }
    this.selected = this.heroes[0];
    this.updateVision();
    this.recalc();
    this.emit('focus', { unit: this.selected, instant: true });
  }

  /** BFS outward from (x, y) collecting free walkable tiles. */
  freeSpotsNear(x, y, n, ignore = []) {
    const { width: W, height: H, tiles } = this.map;
    const seen = new Uint8Array(W * H);
    const out = [];
    const q = [[x, y]];
    seen[this.idx(x, y)] = 1;
    for (let h = 0; h < q.length && out.length < n; h++) {
      const [cx, cy] = q[h];
      const occ = this.units?.find((u) => u.alive && u.x === cx && u.y === cy && !ignore.includes(u));
      const t = tiles[this.idx(cx, cy)];
      if (!occ && TILE[t].walkable && t !== T.STAIRS) out.push({ x: cx, y: cy });
      for (const [dx, dy] of NEIGHBORS_8) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const i = this.idx(nx, ny);
        if (seen[i] || !TILE[tiles[i]].walkable) continue;
        seen[i] = 1;
        q.push([nx, ny]);
      }
    }
    return out;
  }

  // ---- vision -------------------------------------------------------------
  /** Recomputes FOV. Returns true if a sleeping enemy was newly spotted. */
  updateVision() {
    computeVisible(this.map, this.heroes, VISION_RADIUS, this.visible);
    for (let i = 0; i < this.visible.length; i++) if (this.visible[i]) this.explored[i] = 1;
    let spotted = false;
    for (const e of this.enemies) {
      if (!e.awake && this.isVisible(e.x, e.y)) {
        e.awake = true;
        spotted = true;
        this.floater(e.x, e.y, '!', '#ffd34d');
        if (this.mode === 'combat') {
          e.initiative = this.rollInitiative(e);
          this.order.push(e);
          this.log(`${e.name} joins the fight!`, 'warn');
        }
      }
    }
    return spotted;
  }

  // ---- reachability -----------------------------------------------------------
  recalc() {
    const a = this.activeHero();
    if (!a || this.phase !== 'input') {
      this.reach = null;
      this.refresh();
      return;
    }
    const budget = this.mode === 'combat' ? a.moveLeft : EXPLORE_BUDGET;
    this.reach = computeReach(this.map, a.x, a.y, budget, (x, y) => {
      if (!this.explored[this.idx(x, y)]) return false;
      const u = this.unitAt(x, y);
      return !u || u.team === 'hero';
    });
    this.refresh();
  }

  // ---- player input -------------------------------------------------------
  handleTap(tx, ty) {
    if (this.phase !== 'input' || !this.inBounds(tx, ty)) return;
    const actor = this.activeHero();
    if (!actor) return;
    const u = this.unitAt(tx, ty);

    if (u && u.team === 'hero') {
      if (u === actor) { this.preview = null; this.refresh(); return; }
      if (this.mode === 'explore') {
        this.selected = u;
        this.preview = null;
        this.recalc();
        this.emit('focus', { unit: u });
        this.emit('haptic', 8);
      } else {
        this.log(`${u.name} — Lv ${u.level} · HP ${u.hp}/${u.maxHp}`);
      }
      return;
    }

    if (u && u.team === 'enemy' && this.isVisible(tx, ty)) {
      if (this.mode === 'combat' && !actor.acted && this.isAdjacent(actor, tx, ty)) {
        this.attack(actor, u);
        return;
      }
      this.log(`${u.name} — Lv ${u.level} · HP ${u.hp}/${u.maxHp}${this.mode === 'combat' && !actor.acted ? ' · move next to it to strike' : ''}`);
      return;
    }

    if (this.tileAt(tx, ty) === T.CHEST && this.explored[this.idx(tx, ty)]) {
      if (this.isAdjacent(actor, tx, ty)) { this.openChest(tx, ty); return; }
      const spot = this.bestReachableNeighbor(tx, ty);
      if (spot) this.previewOrConfirm(spot.x, spot.y, tx, ty, { chest: { x: tx, y: ty } });
      else this.log('Too far to reach that chest this turn.');
      return;
    }

    if (this.canEndAt(tx, ty)) {
      this.previewOrConfirm(tx, ty, tx, ty, null);
      return;
    }

    if (this.preview) { this.preview = null; this.refresh(); }
  }

  bestReachableNeighbor(x, y) {
    let best = null;
    for (const [dx, dy] of NEIGHBORS_8) {
      const nx = x + dx, ny = y + dy;
      if (!this.canEndAt(nx, ny)) continue;
      const c = reachCost(this.reach, nx, ny);
      if (!best || c < best.c) best = { x: nx, y: ny, c };
    }
    return best;
  }

  previewOrConfirm(x, y, tapX, tapY, interact) {
    const p = this.preview;
    if (p && p.tapX === tapX && p.tapY === tapY) { this.confirmMove(); return; }
    this.preview = {
      x, y, tapX, tapY, interact,
      path: buildPath(this.reach, x, y),
      cost: reachCost(this.reach, x, y),
    };
    if (!this.settings.confirmMoves) { this.confirmMove(); return; }
    this.emit('haptic', 5);
    this.refresh();
  }

  async confirmMove() {
    const p = this.preview;
    const actor = this.activeHero();
    this.preview = null;
    if (!p || !p.path || !actor) return;
    this.phase = 'busy';
    this.reach = null;
    this.refresh();

    if (this.mode === 'combat') {
      actor.moveLeft = Math.max(0, actor.moveLeft - p.cost);
      await this.moveAlong(actor, p.path);
      if (p.interact?.chest && this.isAdjacent(actor, p.interact.chest.x, p.interact.chest.y)) {
        this.openChest(p.interact.chest.x, p.interact.chest.y);
      }
      this.phase = 'input';
      this.recalc();
      return;
    }

    // Exploration
    const result = await this.moveAlong(actor, p.path, { interruptible: true });
    if (result === 'interrupted') {
      this.log('Enemies spotted!', 'warn');
    } else {
      if (p.interact?.chest) this.openChest(p.interact.chest.x, p.interact.chest.y);
      if (this.settings.partyFollow) await this.followLeader(actor);
    }
    if (this.enemies.some((e) => e.awake)) { this.enterCombat(); return; }
    this.phase = 'input';
    this.recalc();
  }

  async followLeader(leader) {
    const followers = this.heroes.filter((h) => h !== leader);
    const spots = this.freeSpotsNear(leader.x, leader.y, followers.length + 1, followers)
      .filter((s) => s.x !== leader.x || s.y !== leader.y);
    const moves = followers.map((f, i) => {
      const s = spots[i];
      if (!s || (s.x === f.x && s.y === f.y)) return null;
      const reach = computeReach(this.map, f.x, f.y, EXPLORE_BUDGET * 2, (x, y) => {
        const u = this.unitAt(x, y);
        return !u || u.team === 'hero';
      });
      const path = buildPath(reach, s.x, s.y);
      return path ? this.moveAlong(f, path) : null;
    }).filter(Boolean);
    await Promise.all(moves);
  }

  async moveAlong(unit, path, { interruptible = false } = {}) {
    for (const step of path) {
      if (!unit.alive) break;
      const from = { x: unit.x, y: unit.y };
      unit.x = step.x;
      unit.y = step.y;
      if (step.x !== from.x) unit.facing = Math.sign(step.x - from.x);
      await this.tween(unit, from, step);
      if (unit.team === 'hero') {
        const spotted = this.updateVision();
        if (spotted && interruptible) return 'interrupted';
      }
    }
    return 'done';
  }

  tween(unit, from, to) {
    const diag = from.x !== to.x && from.y !== to.y;
    const dur = (diag ? 0.16 : 0.11) * TILE[this.tileAt(to.x, to.y)].cost / this.settings.animSpeed;
    return new Promise((res) => this.tweens.push({ unit, from, to, t: 0, dur, res }));
  }

  wait(sec) {
    return new Promise((res) => setTimeout(res, (sec * 1000) / this.settings.animSpeed));
  }

  // ---- combat ---------------------------------------------------------------
  rollInitiative(u) { return this.rng.roll(1, 20) + Math.floor(u.stats.spd / 5); }

  enterCombat() {
    this.mode = 'combat';
    this.preview = null;
    this.round = 1;
    const participants = [...this.heroes, ...this.enemies.filter((e) => e.awake)];
    for (const u of participants) u.initiative = this.rollInitiative(u);
    this.order = participants.sort((a, b) => b.initiative - a.initiative || (a.team === 'hero' ? -1 : 1));
    this.turnIndex = 0;
    this.emit('banner', { text: 'Combat!', sub: 'Initiative rolled', kind: 'combat' });
    this.emit('haptic', [20, 40, 20]);
    this.beginTurn();
  }

  beginTurn() {
    if (this.checkCombatEnd()) return;
    const u = this.order[this.turnIndex];
    u.moveLeft = u.move;
    u.acted = false;
    this.preview = null;
    this.emit('focus', { unit: u });
    if (u.team === 'hero') {
      this.selected = u;
      this.phase = 'input';
      this.recalc();
    } else {
      this.phase = 'busy';
      this.reach = null;
      this.refresh();
      this.runEnemyTurn(u);
    }
  }

  endTurn() {
    if (this.mode !== 'combat' || this.phase !== 'input') return;
    this.advanceTurn();
  }

  advanceTurn() {
    this.preview = null;
    this.reach = null;
    if (this.checkCombatEnd()) return;
    this.turnIndex++;
    if (this.turnIndex >= this.order.length) {
      this.turnIndex = 0;
      this.round++;
    }
    this.beginTurn();
  }

  /** Returns true if combat is over (victory or defeat). */
  checkCombatEnd() {
    if (this.mode !== 'combat') return true;
    if (!this.heroes.length) {
      this.phase = 'over';
      this.refresh();
      this.emit('defeat');
      return true;
    }
    if (!this.enemies.some((e) => e.awake)) {
      this.mode = 'explore';
      this.order = [];
      this.phase = 'input';
      if (!this.selected?.alive) this.selected = this.heroes[0];
      this.emit('banner', { text: 'Victory', sub: `Round ${this.round}`, kind: 'victory' });
      this.recalc();
      return true;
    }
    return false;
  }

  async runEnemyTurn(e) {
    await this.wait(0.3);
    if (!this.adjacentHeroes(e).length) {
      const path = this.planEnemyMove(e);
      if (path?.length) await this.moveAlong(e, path);
    }
    const targets = this.adjacentHeroes(e).sort((a, b) => a.hp - b.hp);
    if (targets.length) {
      await this.wait(0.15);
      this.attack(e, targets[0]);
      await this.wait(0.4);
    }
    if (this.mode !== 'combat' || this.phase === 'over') return;
    this.advanceTurn();
  }

  adjacentHeroes(e) { return this.heroes.filter((h) => this.isAdjacent(e, h.x, h.y)); }

  /** Simple AI: path toward the closest open tile next to any hero. */
  planEnemyMove(e) {
    const reach = computeReach(this.map, e.x, e.y, 80, (x, y) => {
      const u = this.unitAt(x, y);
      return !u || u.team === 'enemy';
    });
    let best = null;
    for (const h of this.heroes) {
      for (const [dx, dy] of NEIGHBORS_8) {
        const x = h.x + dx, y = h.y + dy;
        if (!this.inBounds(x, y) || this.unitAt(x, y)) continue;
        const c = reachCost(reach, x, y);
        if (Number.isFinite(c) && (!best || c < best.c)) best = { x, y, c };
      }
    }
    if (!best) return null;
    const full = buildPath(reach, best.x, best.y) || [];
    const cut = [];
    for (const s of full) {
      if (reachCost(reach, s.x, s.y) > e.move + 1e-6) break;
      cut.push(s);
    }
    while (cut.length && this.unitAt(cut[cut.length - 1].x, cut[cut.length - 1].y)) cut.pop();
    return cut;
  }

  /** Placeholder basic strike until class skills exist. */
  attack(a, t) {
    a.acted = true;
    if (t.x !== a.x) a.facing = Math.sign(t.x - a.x);
    const crit = this.rng.chance(0.08);
    const raw = a.power * this.rng.float(0.85, 1.15) * (crit ? 1.5 : 1);
    const dmg = Math.max(1, Math.round(raw - t.stats.def * 0.5));
    t.hp = Math.max(0, t.hp - dmg);
    t.flash = 0.25;
    this.floater(t.x, t.y, crit ? `${dmg}!` : `${dmg}`, crit ? '#ffd34d' : t.team === 'hero' ? '#ff7676' : '#ffffff');
    this.emit('haptic', crit ? [15, 30, 15] : 12);
    if (t.hp <= 0) this.kill(t);
    if (a.team === 'hero') {
      this.preview = null;
      if (!this.checkCombatEnd()) this.recalc();
    } else {
      this.refresh();
    }
  }

  kill(t) {
    t.alive = false;
    const i = this.order.indexOf(t);
    if (i >= 0) {
      this.order.splice(i, 1);
      if (i < this.turnIndex) this.turnIndex--;
    }
    if (t.team === 'enemy') {
      const xp = Math.round(t.def.xp * (1 + (t.level - 1) * 0.15));
      this.log(`${t.name} defeated! +${xp} XP`, 'good');
      for (const h of this.heroes) {
        const gained = grantXp(h, xp);
        if (gained) {
          this.floater(h.x, h.y, `LV ${h.level}!`, '#7fe08a');
          this.log(`${h.name} reached level ${h.level}!`, 'good');
        }
      }
    } else {
      this.log(`${t.name} has fallen!`, 'bad');
    }
  }

  // ---- interactions -----------------------------------------------------------
  openChest(x, y) {
    this.map.tiles[this.idx(x, y)] = T.CHEST_OPEN;
    const loot = rollLoot(new RNG(`${this.run.seed}|floor:${this.run.floor}|chest:${x},${y}`), this.run.floor);
    this.run.gold += loot.gold;
    this.run.inventory.push(loot.item);
    this.floater(x, y, `+${loot.gold}g`, '#ffd34d');
    this.log(`Found ${loot.item.name} ${'★'.repeat(loot.item.rarity)} and ${loot.gold} gold`, 'good');
    this.emit('haptic', [10, 20, 10]);
    this.recalc();
  }

  descend() {
    if (!this.canDescend()) return;
    this.syncRecords();
    this.restBetweenFloors();
    this.run.floor++;
    this.run.deepest = Math.max(this.run.deepest || 1, this.run.floor);
    this.loadFloor();
    this.emit('floor');
  }

  /** Copy hero progress back into the persistent run records. */
  syncRecords() {
    for (const u of this.units) {
      if (u.team !== 'hero' || !u.record) continue;
      u.record.level = u.level;
      u.record.xp = u.xp;
      // Fallen heroes get back up between floors at 25% HP.
      u.record.hp = u.alive ? u.hp : Math.ceil(u.maxHp * 0.25);
    }
  }

  /** Short rest on the stairs: everyone recovers 25% of max HP. */
  restBetweenFloors() {
    for (const rec of this.run.party) {
      if (rec.hp == null) continue;
      const u = this.units.find((x) => x.record === rec);
      if (u) rec.hp = Math.min(u.maxHp, rec.hp + Math.ceil(u.maxHp * 0.25));
    }
  }

  // ---- per-frame --------------------------------------------------------------
  floater(x, y, text, color) {
    this.floaters.push({ x, y, text, color, t: 0, life: 1.1 });
  }

  update(dt) {
    this.time += dt;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      tw.unit.rx = tw.from.x + (tw.to.x - tw.from.x) * e;
      tw.unit.ry = tw.from.y + (tw.to.y - tw.from.y) * e;
      if (k >= 1) {
        this.tweens.splice(i, 1);
        tw.res();
      }
    }
    for (const u of this.units) if (u.flash > 0) u.flash -= dt;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      if (f.t >= f.life) this.floaters.splice(i, 1);
    }
  }
}
