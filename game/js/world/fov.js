// Line of sight. Tiles are visible if an unblocked Bresenham line reaches
// them from any viewer within `radius`. Walls touching a visible floor are
// also revealed so room outlines read cleanly.

import { TILE } from './tiles.js';

export function computeVisible(map, viewers, radius, out) {
  const { width: W, height: H, tiles } = map;
  out.fill(0);
  const r2 = radius * radius + radius;

  const los = (x0, y0, x1, y1) => {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, x = x0, y = y0;
    for (;;) {
      if (x === x1 && y === y1) return true;
      if ((x !== x0 || y !== y0) && TILE[tiles[y * W + x]].opaque) return false;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  };

  for (const v of viewers) {
    const y0 = Math.max(0, v.y - radius), y1 = Math.min(H - 1, v.y + radius);
    const x0 = Math.max(0, v.x - radius), x1 = Math.min(W - 1, v.x + radius);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - v.x, dy = ty - v.y;
        if (dx * dx + dy * dy > r2) continue;
        const i = ty * W + tx;
        if (!out[i] && los(v.x, v.y, tx, ty)) out[i] = 1;
      }
    }
  }

  // Reveal opaque tiles bordering visible open tiles.
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (out[i] !== 1 || TILE[tiles[i]].opaque) continue;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const j = (y + oy) * W + (x + ox);
          if (!out[j] && TILE[tiles[j]].opaque) out[j] = 2;
        }
      }
    }
  }
  return out;
}
