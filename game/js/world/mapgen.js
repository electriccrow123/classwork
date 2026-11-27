// Procedural floor generation. A floor is fully determined by (runSeed, floor):
// rooms → corridors (spanning tree + a few loops) → doors → stairs in the
// farthest room → terrain decor → chests → enemy spawns.
// Anything that could block a path is placed with a connectivity check, so
// every walkable tile is always reachable from the start.

import { RNG } from '../core/rng.js';
import { T, TILE } from './tiles.js';
import { biomeForFloor } from './biomes.js';
import { enemyTableForFloor } from '../data/enemies.js';

export function generateFloor(seed, floor) {
  const rng = new RNG(`${seed}|floor:${floor}`);
  const biome = biomeForFloor(floor);
  const W = Math.min(64, 36 + floor * 2);
  const H = Math.min(48, 28 + floor * 2);
  const tiles = new Uint8Array(W * H).fill(T.WALL);
  const roomOf = new Int16Array(W * H).fill(-1);
  const idx = (x, y) => y * W + x;

  // --- Rooms -------------------------------------------------------------
  const rooms = [];
  const target = Math.min(14, 6 + Math.floor(floor / 2) + rng.int(0, 2));
  for (let a = 0; a < 500 && rooms.length < target; a++) {
    const w = rng.int(4, 9), h = rng.int(4, 7);
    const x = rng.int(1, W - w - 2), y = rng.int(1, H - h - 2);
    const overlaps = rooms.some((o) =>
      x - 2 < o.x + o.w && x + w + 2 > o.x && y - 2 < o.y + o.h && y + h + 2 > o.y);
    if (overlaps) continue;
    rooms.push({ id: rooms.length, x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  for (const r of rooms) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        tiles[idx(x, y)] = T.FLOOR;
        roomOf[idx(x, y)] = r.id;
      }
    }
  }

  // --- Corridors ---------------------------------------------------------
  const carve = (x, y) => {
    if (x < 1 || y < 1 || x > W - 2 || y > H - 2) return;
    if (tiles[idx(x, y)] === T.WALL) tiles[idx(x, y)] = T.FLOOR;
  };
  const corridor = (a, b) => {
    let x = a.cx, y = a.cy;
    const horizFirst = rng.chance(0.5);
    const stepX = () => { while (x !== b.cx) { x += Math.sign(b.cx - x); carve(x, y); } };
    const stepY = () => { while (y !== b.cy) { y += Math.sign(b.cy - y); carve(x, y); } };
    if (horizFirst) { stepX(); stepY(); } else { stepY(); stepX(); }
  };
  const manhattan = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);

  const connected = [rooms[0]];
  const rest = rooms.slice(1);
  while (rest.length) {
    let best = null;
    for (const a of connected) {
      for (let k = 0; k < rest.length; k++) {
        const d = manhattan(a, rest[k]);
        if (!best || d < best.d) best = { a, k, d };
      }
    }
    const b = rest.splice(best.k, 1)[0];
    corridor(best.a, b);
    connected.push(b);
  }
  const loops = 1 + Math.floor(rooms.length / 4);
  for (let k = 0; k < loops; k++) {
    const a = rng.pick(rooms), b = rng.pick(rooms);
    if (a !== b) corridor(a, b);
  }

  // --- Doors: corridor tiles entering a room through a 1-wide gap --------
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y);
      if (tiles[i] !== T.FLOOR || roomOf[i] !== -1) continue;
      const wall = (xx, yy) => tiles[idx(xx, yy)] === T.WALL;
      const room = (xx, yy) => roomOf[idx(xx, yy)] !== -1;
      const horizontalGap = wall(x, y - 1) && wall(x, y + 1) && (room(x - 1, y) || room(x + 1, y));
      const verticalGap = wall(x - 1, y) && wall(x + 1, y) && (room(x, y - 1) || room(x, y + 1));
      const doorNear = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tiles[idx(x + dx, y + dy)] === T.DOOR);
      if ((horizontalGap || verticalGap) && !doorNear && rng.chance(0.55)) tiles[i] = T.DOOR;
    }
  }

  // --- Connectivity helpers ---------------------------------------------
  const start = { x: rooms[0].cx, y: rooms[0].cy };
  const flood = () => {
    const dist = new Int32Array(W * H).fill(-1);
    const q = [idx(start.x, start.y)];
    dist[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = idx(x + dx, y + dy);
        if (dist[j] === -1 && TILE[tiles[j]].walkable) { dist[j] = dist[i] + 1; q.push(j); }
      }
    }
    return { dist, count: q.length };
  };
  const walkableCount = () => tiles.reduce((n, t) => n + (TILE[t].walkable ? 1 : 0), 0);
  const tryBlock = (x, y, type) => {
    const i = idx(x, y);
    if (tiles[i] !== T.FLOOR || (x === start.x && y === start.y)) return false;
    const prev = tiles[i];
    tiles[i] = type;
    if (flood().count !== walkableCount()) { tiles[i] = prev; return false; }
    return true;
  };

  // --- Stairs in the farthest room ---------------------------------------
  const { dist } = flood();
  let stairsRoom = rooms[rooms.length - 1];
  for (const r of rooms.slice(1)) {
    if (dist[idx(r.cx, r.cy)] > dist[idx(stairsRoom.cx, stairsRoom.cy)]) stairsRoom = r;
  }
  const stairs = { x: stairsRoom.cx, y: stairsRoom.cy };
  tiles[idx(stairs.x, stairs.y)] = T.STAIRS;

  // --- Decor ---------------------------------------------------------------
  const inRoom = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  for (const r of rooms) {
    if (r === rooms[0]) continue;
    if (rng.chance(0.3)) { // pool of shallow water
      const px = rng.int(r.x, r.x + r.w - 1), py = rng.int(r.y, r.y + r.h - 1), rad = rng.int(1, 2);
      for (let y = py - rad; y <= py + rad; y++) {
        for (let x = px - rad; x <= px + rad; x++) {
          if (inRoom(r, x, y) && (x - px) ** 2 + (y - py) ** 2 <= rad * rad + 1 && tiles[idx(x, y)] === T.FLOOR) {
            tiles[idx(x, y)] = T.WATER;
          }
        }
      }
    }
    if (rng.chance(0.45)) { // scattered rubble
      const n = rng.int(2, 5);
      for (let k = 0; k < n; k++) {
        const x = rng.int(r.x, r.x + r.w - 1), y = rng.int(r.y, r.y + r.h - 1);
        if (tiles[idx(x, y)] === T.FLOOR) tiles[idx(x, y)] = T.RUBBLE;
      }
    }
    if (r.w >= 7 && r.h >= 6 && rng.chance(0.55)) { // pillars give cover later
      const x0 = r.x + 2, x1 = r.x + r.w - 3, y0 = r.y + 2, y1 = r.y + r.h - 3;
      for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) tryBlock(x, y, T.PILLAR);
    }
  }

  // --- Chests --------------------------------------------------------------
  const chests = [];
  const chestCount = rng.int(1, 2) + (floor % 3 === 0 ? 1 : 0);
  const otherRooms = rooms.slice(1);
  for (let k = 0, tries = 0; k < chestCount && tries < 40; tries++) {
    const r = rng.pick(otherRooms);
    const x = rng.int(r.x, r.x + r.w - 1), y = rng.int(r.y, r.y + r.h - 1);
    if (tryBlock(x, y, T.CHEST)) { chests.push({ x, y }); k++; }
  }

  // --- Enemies -------------------------------------------------------------
  const table = enemyTableForFloor(floor);
  const enemySpawns = [];
  const taken = new Set();
  const maxPerRoom = Math.min(3, 1 + Math.floor(floor / 3));
  for (const r of otherRooms) {
    const n = rng.int(0, maxPerRoom) + (r === stairsRoom ? 1 : 0);
    for (let k = 0, tries = 0; k < n && tries < 20; tries++) {
      const x = rng.int(r.x, r.x + r.w - 1), y = rng.int(r.y, r.y + r.h - 1);
      const i = idx(x, y);
      if (!TILE[tiles[i]].walkable || tiles[i] === T.STAIRS || taken.has(i)) continue;
      taken.add(i);
      enemySpawns.push({ type: rng.weighted(table), x, y, level: Math.max(1, floor * 2 - 1 + rng.int(-1, 1)) });
      k++;
    }
  }

  return { seed, floor, width: W, height: H, tiles, rooms, start, stairs, chests, enemySpawns, biome };
}
