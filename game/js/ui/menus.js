// Menu screen rendering: roster/party picker and settings.

import { ROSTER, MAX_PARTY } from '../data/roster.js';
import { CLASSES } from '../data/classes.js';
import { statsFor } from '../data/progression.js';
import { portraitHtml, starsHtml } from './hud.js';

const $ = (id) => document.getElementById(id);

export const DEFAULT_SETTINGS = {
  confirmMoves: true,
  partyFollow: true,
  showGrid: false,
  animSpeed: 1,
  haptics: true,
};

const SETTING_DEFS = [
  { key: 'confirmMoves', label: 'Confirm moves', desc: 'Tap once to preview a path, tap again to move', type: 'toggle' },
  { key: 'partyFollow', label: 'Party follows leader', desc: 'While exploring', type: 'toggle' },
  { key: 'showGrid', label: 'Show grid', type: 'toggle' },
  { key: 'animSpeed', label: 'Animation speed', type: 'seg', options: [[1, '1×'], [1.5, '1.5×'], [2, '2×']] },
  { key: 'haptics', label: 'Vibration', desc: 'On supported phones', type: 'toggle' },
];

export function renderSettings(settings, onChange) {
  const list = $('settings-list');
  list.innerHTML = '';
  for (const def of SETTING_DEFS) {
    const row = document.createElement('div');
    row.className = 'setting';
    row.innerHTML = `<div><div>${def.label}</div>${def.desc ? `<div class="desc">${def.desc}</div>` : ''}</div>`;
    if (def.type === 'toggle') {
      const btn = document.createElement('button');
      btn.className = `toggle${settings[def.key] ? ' on' : ''}`;
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-checked', String(!!settings[def.key]));
      btn.setAttribute('aria-label', def.label);
      btn.onclick = () => { settings[def.key] = !settings[def.key]; onChange(); renderSettings(settings, onChange); };
      row.append(btn);
    } else {
      const seg = document.createElement('div');
      seg.className = 'seg';
      for (const [val, label] of def.options) {
        const b = document.createElement('button');
        b.textContent = label;
        if (settings[def.key] === val) b.className = 'on';
        b.onclick = () => { settings[def.key] = val; onChange(); renderSettings(settings, onChange); };
        seg.append(b);
      }
      row.append(seg);
    }
    list.append(row);
  }
}

export function renderRoster(party, onToggle) {
  const grid = $('roster-grid');
  grid.innerHTML = '';
  for (const r of ROSTER) {
    const cls = CLASSES[r.classId];
    const s = statsFor(cls, 1, r.rarity);
    const inParty = party.includes(r.id);
    const card = document.createElement('button');
    card.className = `hero-card${inParty ? ' in-party' : ''}`;
    card.innerHTML = `
      ${inParty ? `<span class="check">${party.indexOf(r.id) + 1}</span>` : ''}
      ${portraitHtml({ color: cls.color, glyph: r.name[0], team: 'hero' })}
      <div class="name">${r.name}</div>
      <div class="sub">${r.title}</div>
      <div class="sub">${cls.name} · ${cls.role} ${starsHtml(r.rarity)}</div>
      <div class="stat-line">HP ${s.hp} · ATK ${s.atk} · DEF ${s.def}<br>MAG ${s.mag} · RES ${s.res} · SPD ${s.spd} · MOV ${cls.move}</div>`;
    card.onclick = () => onToggle(r.id);
    grid.append(card);
  }
  $('party-count').textContent = `Party ${party.length}/${MAX_PARTY} — tap characters to add or remove. Lv 1 stats shown (cap Lv 200).`;
}

export function renderPartyStrip(el, party) {
  el.innerHTML = party.map((id) => {
    const r = ROSTER.find((x) => x.id === id);
    if (!r) return '';
    return portraitHtml({ color: CLASSES[r.classId].color, glyph: r.name[0], team: 'hero' }, true);
  }).join('');
}
