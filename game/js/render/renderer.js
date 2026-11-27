// Canvas renderer + camera. Draws a "view" — normally a Game, but the main
// menu passes a lightweight backdrop with the same shape.

import { T } from '../world/tiles.js';
import { reachCost } from '../world/pathfinding.js';

export const TS = 48; // world pixels per tile

const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, zoom: 0.9 };
    this.follow = null;
    this.settings = { showGrid: false };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.dpr = dpr;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
  }

  // ---- camera ---------------------------------------------------------------
  focus(unit, instant = false) {
    this.follow = unit;
    if (instant && unit) {
      this.cam.x = (unit.rx + 0.5) * TS;
      this.cam.y = (unit.ry + 0.5) * TS;
    }
  }

  pan(dx, dy) {
    this.follow = null;
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
  }

  zoomAt(f, sx, sy) {
    const before = this.screenToWorld(sx, sy);
    this.cam.zoom = Math.min(2.6, Math.max(0.45, this.cam.zoom * f));
    const after = this.screenToWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.w / 2) / this.cam.zoom + this.cam.x, y: (sy - this.h / 2) / this.cam.zoom + this.cam.y };
  }

  screenToTile(sx, sy) {
    const p = this.screenToWorld(sx, sy);
    return { x: Math.floor(p.x / TS), y: Math.floor(p.y / TS) };
  }

  clampCamera(map) {
    this.cam.x = Math.max(0, Math.min(map.width * TS, this.cam.x));
    this.cam.y = Math.max(0, Math.min(map.height * TS, this.cam.y));
  }

  // ---- frame ------------------------------------------------------------------
  draw(view, dt) {
    const { ctx, cam } = this;
    const map = view.map;
    const b = map.biome;

    if (this.follow) {
      const k = Math.min(1, dt * 7);
      cam.x += ((this.follow.rx + 0.5) * TS - cam.x) * k;
      cam.y += ((this.follow.ry + 0.5) * TS - cam.y) * k;
    }
    this.clampCamera(map);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = b.bg;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    const tl = this.screenToTile(0, 0), br = this.screenToTile(this.w, this.h);
    const x0 = Math.max(0, tl.x - 1), y0 = Math.max(0, tl.y - 1);
    const x1 = Math.min(map.width - 1, br.x + 1), y1 = Math.min(map.height - 1, br.y + 1);
    const time = view.time || 0;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * map.width + x;
        if (!view.explored[i]) continue;
        this.drawTile(map, x, y, time);
        if (!view.visible[i]) {
          ctx.fillStyle = 'rgba(4,3,8,0.58)';
          ctx.fillRect(x * TS, y * TS, TS, TS);
        }
      }
    }

    if (this.settings.showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const t = map.tiles[y * map.width + x];
          if (view.explored[y * map.width + x] && t !== T.WALL) ctx.rect(x * TS + 0.5, y * TS + 0.5, TS - 1, TS - 1);
        }
      }
      ctx.stroke();
    }

    if (view.reach) this.drawReach(view, x0, y0, x1, y1, b);
    if (view.preview) this.drawPreview(view, b);
    this.drawUnits(view, time);
    this.drawFloaters(view);

    ctx.restore();
  }

  drawTile(map, x, y, time) {
    const { ctx } = this;
    const b = map.biome;
    const t = map.tiles[y * map.width + x];
    const px = x * TS, py = y * TS;
    const h = hash2(x, y);

    if (t === T.WALL) {
      const at = (xx, yy) => (xx < 0 || yy < 0 || xx >= map.width || yy >= map.height ? T.WALL : map.tiles[yy * map.width + xx]);
      let edge = false;
      for (let oy = -1; oy <= 1 && !edge; oy++) for (let ox = -1; ox <= 1; ox++) if (at(x + ox, y + oy) !== T.WALL) { edge = true; break; }
      if (!edge) return; // solid rock: leave as background
      const below = at(x, y + 1);
      ctx.fillStyle = b.wall;
      ctx.fillRect(px, py, TS, TS);
      // lit rim on sides that face open space
      ctx.fillStyle = b.wallTop;
      if (at(x, y - 1) !== T.WALL) ctx.fillRect(px, py, TS, 5);
      if (at(x - 1, y) !== T.WALL) ctx.fillRect(px, py, 5, TS);
      if (at(x + 1, y) !== T.WALL) ctx.fillRect(px + TS - 5, py, 5, TS);
      if (below !== T.WALL) {
        ctx.fillRect(px, py + TS * 0.55 - 5, TS, 5);
        ctx.fillStyle = b.wallFace;
        ctx.fillRect(px, py + TS * 0.55, TS, TS * 0.45);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(px, py + TS - 4, TS, 4);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(px + (h % 3) * 14 + 4, py + TS * 0.62, 10, 4);
      }
      return;
    }

    // Floor base
    ctx.fillStyle = (x + y) & 1 ? b.floor : b.floorAlt;
    ctx.fillRect(px, py, TS, TS);
    if (h % 5 === 0) {
      ctx.fillStyle = b.speck;
      ctx.fillRect(px + (h % 31) + 6, py + ((h >> 5) % 31) + 6, 4, 4);
    }

    switch (t) {
      case T.WATER: {
        ctx.fillStyle = b.water;
        ctx.fillRect(px, py, TS, TS);
        ctx.strokeStyle = b.waterHi;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2;
        const off = Math.sin(time * 2 + x * 0.9 + y * 0.6) * 4;
        ctx.beginPath();
        ctx.moveTo(px + 8, py + 18 + off);
        ctx.quadraticCurveTo(px + 18, py + 12 + off, px + 28, py + 18 + off);
        ctx.moveTo(px + 20, py + 34 - off);
        ctx.quadraticCurveTo(px + 30, py + 28 - off, px + 40, py + 34 - off);
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }
      case T.RUBBLE: {
        ctx.fillStyle = b.rubble;
        for (let k = 0; k < 4; k++) {
          const hk = hash2(x * 7 + k, y * 13 - k);
          ctx.beginPath();
          ctx.arc(px + 8 + (hk % 32), py + 8 + ((hk >> 6) % 32), 3 + (hk % 4), 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case T.PILLAR: {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.ellipse(px + TS / 2, py + TS * 0.78, TS * 0.36, TS * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = b.wallFace;
        ctx.fillRect(px + TS * 0.2, py + TS * 0.2, TS * 0.6, TS * 0.58);
        ctx.fillStyle = b.wallTop;
        ctx.fillRect(px + TS * 0.14, py + TS * 0.08, TS * 0.72, TS * 0.2);
        break;
      }
      case T.DOOR: {
        ctx.fillStyle = '#5a3b22';
        ctx.fillRect(px + 2, py + 2, 6, TS - 4);
        ctx.fillRect(px + TS - 8, py + 2, 6, TS - 4);
        ctx.fillStyle = 'rgba(90,59,34,0.35)';
        ctx.fillRect(px + 8, py + 2, TS - 16, TS - 4);
        break;
      }
      case T.STAIRS: {
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = `rgba(0,0,0,${0.25 + k * 0.17})`;
          ctx.fillRect(px + 6 + k * 3, py + 6 + k * 9, TS - 12 - k * 6, 9);
        }
        ctx.strokeStyle = b.accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(time * 3);
        ctx.strokeRect(px + 3, py + 3, TS - 6, TS - 6);
        ctx.globalAlpha = 1;
        break;
      }
      case T.CHEST:
      case T.CHEST_OPEN: {
        const open = t === T.CHEST_OPEN;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(px + 9, py + 32, 30, 6);
        ctx.fillStyle = open ? '#4b3523' : '#8a5a2b';
        ctx.fillRect(px + 9, py + 18, 30, 18);
        ctx.fillStyle = open ? '#2b1d12' : '#a86f36';
        ctx.fillRect(px + 9, py + (open ? 12 : 12), 30, open ? 6 : 9);
        ctx.fillStyle = open ? '#6b6b6b' : '#ffd34d';
        ctx.fillRect(px + 21, py + 20, 6, 6);
        if (!open) {
          ctx.globalAlpha = 0.25 + 0.2 * Math.sin(time * 4 + x);
          ctx.fillStyle = '#ffd34d';
          ctx.fillRect(px + 6, py + 9, 36, 30);
          ctx.globalAlpha = 1;
        }
        break;
      }
      default:
        break;
    }
  }

  drawReach(view, x0, y0, x1, y1, b) {
    const { ctx } = this;
    const combat = view.mode === 'combat';
    ctx.fillStyle = combat ? 'rgba(90,169,255,0.20)' : 'rgba(255,255,255,0.07)';
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (view.canEndAt(x, y)) ctx.fillRect(x * TS + 2, y * TS + 2, TS - 4, TS - 4);
      }
    }
    if (combat) {
      // outline edge of reach for clarity
      ctx.strokeStyle = 'rgba(120,190,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const inR = (x, y) => (view.inBounds(x, y) && Number.isFinite(reachCost(view.reach, x, y)));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (!inR(x, y)) continue;
          const px = x * TS, py = y * TS;
          if (!inR(x, y - 1)) { ctx.moveTo(px, py); ctx.lineTo(px + TS, py); }
          if (!inR(x, y + 1)) { ctx.moveTo(px, py + TS); ctx.lineTo(px + TS, py + TS); }
          if (!inR(x - 1, y)) { ctx.moveTo(px, py); ctx.lineTo(px, py + TS); }
          if (!inR(x + 1, y)) { ctx.moveTo(px + TS, py); ctx.lineTo(px + TS, py + TS); }
        }
      }
      ctx.stroke();
    }
  }

  drawPreview(view, b) {
    const { ctx } = this;
    const p = view.preview;
    const a = view.activeHero();
    if (!p?.path || !a) return;
    ctx.strokeStyle = b.accent;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([2, 9]);
    ctx.beginPath();
    ctx.moveTo((a.x + 0.5) * TS, (a.y + 0.5) * TS);
    for (const s of p.path) ctx.lineTo((s.x + 0.5) * TS, (s.y + 0.5) * TS);
    ctx.stroke();
    ctx.setLineDash([]);

    const cx = (p.x + 0.5) * TS, cy = (p.y + 0.5) * TS;
    const pulse = 1 + 0.08 * Math.sin(view.time * 6);
    ctx.strokeStyle = b.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(cx - (TS / 2 - 4) * pulse, cy - (TS / 2 - 4) * pulse, (TS - 8) * pulse, (TS - 8) * pulse);

    const label = view.mode === 'combat'
      ? `${fmt(p.cost)} / ${fmt(a.moveLeft)}`
      : `${fmt(p.cost)}`;
    ctx.font = 'bold 13px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 12;
    ctx.fillStyle = 'rgba(10,8,16,0.85)';
    roundRect(ctx, cx - w / 2, cy - TS * 0.95, w, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy - TS * 0.95 + 10);
  }

  drawUnits(view, time) {
    const { ctx } = this;
    const active = view.activeUnit?.();
    const targets = new Set(view.attackTargets?.() || []);
    const units = view.units
      .filter((u) => u.alive && (u.team === 'hero' || view.visible[u.y * view.map.width + u.x]))
      .sort((a, b) => a.ry - b.ry);

    for (const u of units) {
      const cx = (u.rx + 0.5) * TS, cy = (u.ry + 0.5) * TS;
      const bob = Math.sin(time * 3 + u.id) * 1.5;
      const r = TS * 0.32;

      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.95, r * 0.95, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      if (u === active) {
        ctx.strokeStyle = '#ffd34d';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 5);
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 0.95, r * 1.25, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (targets.has(u)) {
        ctx.strokeStyle = '#ff4d5e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, r * (1.35 + 0.08 * Math.sin(time * 8)), 0, Math.PI * 2);
        ctx.stroke();
      }

      const by = cy + bob - 2;
      ctx.fillStyle = u.flash > 0 ? '#ffffff' : u.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (u.team === 'hero') {
        ctx.arc(cx, by, r, 0, Math.PI * 2);
      } else {
        // enemies are diamonds so teams read by shape, not just color
        ctx.moveTo(cx, by - r * 1.1);
        ctx.lineTo(cx + r * 1.05, by);
        ctx.lineTo(cx, by + r * 1.1);
        ctx.lineTo(cx - r * 1.05, by);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.font = `bold ${Math.round(r * 1.05)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(u.glyph, cx, by + 1);

      // facing pip
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(cx + u.facing * r * 0.8, by - r * 0.55, 2.5, 0, Math.PI * 2);
      ctx.fill();

      if (view.mode === 'combat' || u.hp < u.maxHp) {
        const w = TS * 0.7, h = 5;
        const hx = cx - w / 2, hy = by - r - 11;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(hx - 1, hy - 1, w + 2, h + 2);
        const pct = u.hp / u.maxHp;
        ctx.fillStyle = u.team === 'hero' ? (pct > 0.35 ? '#5ad17e' : '#f2c14e') : '#ff5a66';
        ctx.fillRect(hx, hy, w * pct, h);
      }
    }
  }

  drawFloaters(view) {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of view.floaters || []) {
      const k = f.t / f.life;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const x = (f.x + 0.5) * TS, y = (f.y + 0.1) * TS - k * 30;
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }
}

function fmt(n) { return Number.isInteger(n) ? String(n) : n.toFixed(1); }

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
