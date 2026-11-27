// App entry: screen flow, game loop, input wiring, save/load.

import { randomSeed, dailySeed, normalizeSeed } from './core/rng.js';
import * as store from './core/storage.js';
import { attachInput } from './core/input.js';
import { Renderer, TS } from './render/renderer.js';
import { Game } from './game/game.js';
import { generateFloor } from './world/mapgen.js';
import { Hud } from './ui/hud.js';
import { DEFAULT_SETTINGS, renderSettings, renderRoster, renderPartyStrip } from './ui/menus.js';
import { ROSTER, DEFAULT_PARTY, MAX_PARTY, rosterById } from './data/roster.js';

const $ = (id) => document.getElementById(id);

// ---- state --------------------------------------------------------------------
const settings = { ...DEFAULT_SETTINGS, ...store.load('settings', {}) };
let party = store.load('party', DEFAULT_PARTY).filter((id) => rosterById(id));
if (!party.length) party = [...DEFAULT_PARTY];

const renderer = new Renderer($('board'));
renderer.settings = settings;
const hud = new Hud();
let game = null;
let screen = 'main';
let backTarget = 'main';

// ---- menu backdrop: a slowly drifting, fully revealed random floor -----------------
const backdrop = (() => {
  const map = generateFloor(randomSeed(), 1 + Math.floor(Math.random() * 7));
  const n = map.width * map.height;
  return { map, explored: new Uint8Array(n).fill(1), visible: new Uint8Array(n).fill(1), units: [], floaters: [], time: 0, mode: 'explore' };
})();

// ---- screens ------------------------------------------------------------------
function showScreen(name) {
  if ((name === 'settings' || name === 'party') && screen !== name) backTarget = screen;
  if (name === 'back') name = backTarget;
  screen = name;
  document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.id !== `screen-${name}`; });

  if (name === 'main') {
    const saved = store.load('run', null);
    $('btn-continue').hidden = !saved;
    $('continue-info').textContent = saved ? `Saved run: Floor ${saved.floor} · Seed ${saved.seed}` : '';
  } else if (name === 'newrun') {
    $('seed-input').value = randomSeed();
    renderPartyStrip($('newrun-party'), party);
  } else if (name === 'party') {
    renderRoster(party, toggleParty);
  } else if (name === 'settings') {
    renderSettings(settings, () => store.save('settings', settings));
  } else if (name === 'pause') {
    const r = game.run;
    $('pause-info').textContent = `Floor ${r.floor} · Seed ${r.seed} · ${r.gold} gold · ${r.inventory.length} items`;
  } else if (name === 'bag') {
    const items = game.run.inventory;
    $('bag-list').innerHTML = items.length
      ? items.map((it) => `<div class="bag-item"><span>${it.name}</span><span class="muted">${'★'.repeat(it.rarity)} ${it.kind}</span></div>`).join('')
      : '<div class="muted">Empty. Open chests to find loot.</div>';
  }
}

function toggleParty(id) {
  if (party.includes(id)) {
    if (party.length > 1) party = party.filter((p) => p !== id);
  } else if (party.length < MAX_PARTY) {
    party = [...party, id];
  }
  store.save('party', party);
  renderRoster(party, toggleParty);
}

// ---- runs ---------------------------------------------------------------------
function newRun(seed) {
  return {
    version: 1,
    seed,
    floor: 1,
    deepest: 1,
    gold: 0,
    inventory: [],
    party: party.map((id) => {
      const r = rosterById(id);
      return { rosterId: r.id, name: r.name, classId: r.classId, rarity: r.rarity, level: 1, xp: 0, hp: null };
    }),
  };
}

const hooks = {
  onChange: () => hud.update(game),
  onLog: (msg, kind) => hud.toast(msg, kind),
  onEvent: (type, data) => {
    switch (type) {
      case 'focus': renderer.focus(data.unit, data.instant); break;
      case 'banner': hud.banner(data.text, data.sub, data.kind); break;
      case 'haptic': if (settings.haptics) navigator.vibrate?.(data); break;
      case 'floor':
        hud.banner(`Floor ${game.run.floor}`, game.map.biome.name, 'floor');
        saveRun();
        break;
      case 'defeat':
        store.remove('run');
        setTimeout(() => {
          $('gameover-info').textContent = `Fell on floor ${game.run.floor} · Seed ${game.run.seed}`;
          showScreen('gameover');
        }, 1000);
        break;
      default: break;
    }
  },
};

function startGame(run) {
  game = new Game(run, settings, hooks);
  renderer.cam.zoom = 0.9;
  renderer.focus(game.selected, true);
  hud.show(true);
  showScreen(null);
  hud.update(game);
  hud.banner(`Floor ${run.floor}`, game.map.biome.name, 'floor');
  saveRun();
}

function saveRun() {
  if (!game || game.phase === 'over') return;
  game.syncRecords();
  store.save('run', game.run);
}

function leaveToMenu() {
  game = null;
  hud.show(false);
  showScreen('main');
}

// ---- buttons ------------------------------------------------------------------
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => showScreen(b.dataset.go); });

$('btn-continue').onclick = () => {
  const saved = store.load('run', null);
  if (saved) startGame(saved);
};
$('btn-seed-random').onclick = () => { $('seed-input').value = randomSeed(); };
$('btn-seed-daily').onclick = () => { $('seed-input').value = dailySeed(); };
$('btn-start').onclick = () => startGame(newRun(normalizeSeed($('seed-input').value)));

$('btn-menu').onclick = () => showScreen('pause');
$('btn-resume').onclick = () => showScreen(null);
$('btn-bag').onclick = () => showScreen('bag');
$('btn-quit').onclick = () => { saveRun(); leaveToMenu(); };
$('btn-abandon').onclick = () => {
  if (window.confirm('Abandon this run? Progress will be lost.')) { store.remove('run'); leaveToMenu(); }
};
$('btn-retry').onclick = () => startGame(newRun(game.run.seed));
$('btn-to-main').onclick = leaveToMenu;
$('btn-clear-save').onclick = () => {
  if (window.confirm('Delete the saved run?')) { store.remove('run'); }
};

$('btn-end').onclick = () => game?.endTurn();
$('btn-descend').onclick = () => game?.descend();
$('btn-center').onclick = () => { const u = game?.activeUnit(); if (u) renderer.focus(u); };

// ---- board input --------------------------------------------------------------
attachInput($('board'), {
  onTap: (x, y) => {
    if (!game || screen) return;
    const t = renderer.screenToTile(x, y);
    game.handleTap(t.x, t.y);
  },
  onPan: (dx, dy) => { if (game && !screen) renderer.pan(dx, dy); },
  onZoom: (f, x, y) => { if (game && !screen) renderer.zoomAt(f, x, y); },
});

window.addEventListener('keydown', (e) => {
  if (!game || e.target.tagName === 'INPUT') return;
  if (e.key === 'Escape') { showScreen(screen === 'pause' ? null : 'pause'); return; }
  if (screen) return;
  const step = 60;
  switch (e.key) {
    case ' ': case 'Enter': e.preventDefault(); game.endTurn(); break;
    case 'c': { const u = game.activeUnit(); if (u) renderer.focus(u); break; }
    case 'ArrowLeft': renderer.pan(step, 0); break;
    case 'ArrowRight': renderer.pan(-step, 0); break;
    case 'ArrowUp': renderer.pan(0, step); break;
    case 'ArrowDown': renderer.pan(0, -step); break;
    case '+': case '=': renderer.zoomAt(1.15, renderer.w / 2, renderer.h / 2); break;
    case '-': renderer.zoomAt(1 / 1.15, renderer.w / 2, renderer.h / 2); break;
    default: break;
  }
});

document.addEventListener('visibilitychange', () => { if (document.hidden) saveRun(); });

// ---- loop -----------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game) {
    if (screen !== 'pause' && screen !== 'bag') game.update(dt);
    renderer.draw(game, dt);
  } else {
    backdrop.time += dt;
    const m = backdrop.map;
    renderer.follow = null;
    renderer.cam.zoom = 0.7;
    renderer.cam.x = (m.width * TS) / 2 + Math.sin(backdrop.time * 0.05) * m.width * TS * 0.3;
    renderer.cam.y = (m.height * TS) / 2 + Math.cos(backdrop.time * 0.04) * m.height * TS * 0.25;
    renderer.draw(backdrop, dt);
  }
  requestAnimationFrame(frame);
}

showScreen('main');
requestAnimationFrame(frame);

// Expose for debugging in the browser console.
window.deepwell = { get game() { return game; }, renderer, settings, ROSTER };
