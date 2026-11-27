// Grid movement: 8 directions, D&D style.
// Orthogonal step = 1, diagonal step = 1.5 (averages the 5ft/10ft rule),
// multiplied by the cost of the tile being entered (difficult terrain = 2).
// Diagonals may not cut wall corners.

import { TILE } from './tiles.js';

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.5], [1, -1, 1.5], [-1, 1, 1.5], [-1, -1, 1.5],
];
export const NEIGHBORS_8 = DIRS.map(([dx, dy]) => [dx, dy]);

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(p, v) {
    const a = this.a;
    a.push([p, v]);
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (a[j][0] <= a[i][0]) break;
      [a[i], a[j]] = [a[j], a[i]];
      i = j;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Dijkstra flood from (sx, sy) up to `budget` movement.
 * canPass(x, y) lets callers block tiles (e.g. enemy-occupied).
 */
export function computeReach(map, sx, sy, budget, canPass = () => true) {
  const { width: W, height: H, tiles } = map;
  const dist = new Float32Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const start = sy * W + sx;
  dist[start] = 0;
  const heap = new MinHeap();
  heap.push(0, start);

  while (heap.size) {
    const [d, i] = heap.pop();
    if (d > dist[i]) continue;
    const x = i % W, y = (i - x) / W;
    for (const [dx, dy, c] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      const t = TILE[tiles[ni]];
      if (!t.walkable) continue;
      if (dx && dy && (!TILE[tiles[y * W + nx]].walkable || !TILE[tiles[ny * W + x]].walkable)) continue;
      if (!canPass(nx, ny)) continue;
      const nd = d + c * t.cost;
      if (nd > budget + 1e-6 || nd >= dist[ni]) continue;
      dist[ni] = nd;
      prev[ni] = i;
      heap.push(nd, ni);
    }
  }
  return { W, dist, prev, start, sx, sy };
}

export function reachCost(reach, x, y) {
  return reach.dist[y * reach.W + x];
}

/** Steps from the reach origin (exclusive) to (x, y) (inclusive), or null. */
export function buildPath(reach, x, y) {
  let i = y * reach.W + x;
  if (!Number.isFinite(reach.dist[i])) return null;
  const out = [];
  while (i !== reach.start) {
    out.push({ x: i % reach.W, y: Math.floor(i / reach.W) });
    i = reach.prev[i];
    if (i < 0) return null;
  }
  return out.reverse();
}
