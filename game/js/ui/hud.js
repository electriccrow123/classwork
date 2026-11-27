// In-run HUD: top bar, initiative strip, unit card, action buttons, toasts.

import { RARITY, xpToNext, MAX_LEVEL } from '../data/progression.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function portraitHtml({ color, glyph, team }, small = false) {
  const cls = `portrait${small ? ' sm' : ''}${team === 'enemy' ? ' enemy' : ''}`;
  return `<div class="${cls}" style="background:${color}"><span>${esc(glyph)}</span></div>`;
}

export function starsHtml(rarity) {
  const r = RARITY[rarity];
  return `<span class="stars" style="color:${r.color}">${'★'.repeat(r.stars)}</span>`;
}

export class Hud {
  constructor() {
    this.root = $('hud');
    this.toastsEl = $('toasts');
    this.bannerEl = $('banner');
    this.lastOrderKey = '';
  }

  show(on) { this.root.hidden = !on; }

  update(game) {
    if (!game) return;
    const { run, map } = game;
    $('hud-floor-name').textContent = `Floor ${run.floor}`;
    $('hud-sub').textContent = `${map.biome.name} · Seed ${run.seed}`;

    const mode = $('hud-mode');
    if (game.mode === 'combat') {
      mode.textContent = `Combat · Rd ${game.round}`;
      mode.className = 'chip combat';
    } else {
      mode.textContent = 'Exploring';
      mode.className = 'chip';
    }
    $('hud-gold').textContent = `${run.gold} g`;

    this.renderUnitCard(game);
    this.renderTurnOrder(game);

    const hero = game.activeHero();
    $('btn-end').hidden = !(game.mode === 'combat' && hero && game.phase === 'input');
    $('btn-descend').hidden = !game.canDescend();
    $('hint').textContent = this.hintFor(game);
  }

  hintFor(game) {
    if (game.phase === 'over') return '';
    const hero = game.activeHero();
    if (game.mode === 'combat') {
      if (!hero) return 'Enemy turn…';
      if (game.phase !== 'input') return '';
      if (game.preview) return 'Tap the marked tile again to confirm';
      if (game.attackTargets().length) return 'Tap a red-ringed enemy to strike, or move';
      if (hero.acted && hero.moveLeft < 1) return 'Out of actions — End Turn';
      return 'Tap a blue tile to move · get adjacent to strike';
    }
    if (game.phase !== 'input') return '';
    if (game.canDescend()) return 'You found the stairs — Descend when ready';
    if (game.preview) return 'Tap again to move there';
    return 'Tap to plan a move · tap a hero to lead · drag / pinch the map';
  }

  renderUnitCard(game) {
    const u = game.activeUnit();
    const card = $('unit-card');
    if (!u) { card.innerHTML = ''; return; }
    const isHero = u.team === 'hero';
    const hpPct = Math.max(0, (u.hp / u.maxHp) * 100);
    const hpColor = isHero ? (hpPct > 35 ? 'var(--good)' : 'var(--warn)') : 'var(--bad)';
    const sub = isHero
      ? `Lv ${u.level} ${esc(u.def.name)} ${starsHtml(u.rarity)}`
      : `Lv ${u.level} · Enemy`;
    const xpBar = isHero && u.level < MAX_LEVEL
      ? `<div class="bar xp"><i style="width:${(u.xp / xpToNext(u.level)) * 100}%"></i></div>` : '';
    let right;
    if (game.mode === 'combat') {
      right = `MOV ${fmt(u.moveLeft)}/${u.move} · ${u.acted ? 'Acted' : 'Ready'}`;
    } else {
      right = `MOV ${u.move} · SPD ${u.stats.spd}`;
    }
    card.innerHTML = `
      ${portraitHtml(u)}
      <div class="info">
        <div class="nm">${esc(u.name)}</div>
        <div class="cl">${sub}</div>
        <div class="bar"><i style="width:${hpPct}%;background:${hpColor}"></i></div>
        ${xpBar}
        <div class="meta"><span>HP ${u.hp}/${u.maxHp}</span><span>${right}</span></div>
      </div>`;
  }

  renderTurnOrder(game) {
    const el = $('turn-order');
    if (game.mode !== 'combat') { el.hidden = true; this.lastOrderKey = ''; return; }
    el.hidden = false;
    const key = `${game.round}|${game.turnIndex}|${game.order.map((u) => `${u.id}:${u.hp}`).join(',')}`;
    if (key === this.lastOrderKey) return;
    this.lastOrderKey = key;
    const n = game.order.length;
    const slots = [];
    for (let k = 0; k < Math.min(n, 8); k++) {
      const u = game.order[(game.turnIndex + k) % n];
      slots.push(`<div class="turn-slot${k === 0 ? ' current' : ''}">${portraitHtml(u, true)}<span class="ini">${u.initiative}</span></div>`);
    }
    el.innerHTML = `<span class="round-chip">Rd ${game.round}</span>${slots.join('')}`;
  }

  toast(msg, kind = 'info') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = msg;
    this.toastsEl.prepend(t);
    while (this.toastsEl.children.length > 3) this.toastsEl.lastChild.remove();
    setTimeout(() => t.classList.add('fade'), 2200);
    setTimeout(() => t.remove(), 2700);
  }

  banner(text, sub = '', kind = '') {
    const b = this.bannerEl;
    b.hidden = true;
    b.className = `banner ${kind}`;
    b.querySelector('.banner-text').textContent = text;
    b.querySelector('.banner-sub').textContent = sub;
    void b.offsetWidth; // restart animation
    b.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { b.hidden = true; }, 1700);
  }
}
