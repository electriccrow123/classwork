# Project Deepwell (working title)

Mobile-first, turn-based tactical roguelike. Plain HTML5 canvas + JavaScript modules — **no build step**.

## Run it

Any static server works (ES modules don't load from `file://`):

```bash
cd game
python3 -m http.server 8000
# open http://localhost:8000 — on a phone, use your computer's LAN IP
```

It also works as-is on GitHub Pages. On a phone, "Add to Home Screen" launches it fullscreen.

## Controls

| Action | Touch | Desktop |
|---|---|---|
| Plan a move | Tap a tile (path preview) | Click |
| Confirm move | Tap the same tile again | Click again |
| Lead with another hero (explore) | Tap the hero | Click |
| Strike (combat) | Tap a red-ringed adjacent enemy | Click |
| Pan / zoom | Drag / pinch | Arrows or drag / wheel or +/- |
| End turn · center · pause | Buttons | Space · C · Esc |

## How it plays now

- **Explore mode**: no enemies awake. The party moves freely and followers trail the leader. Fog of war; you can only path through explored tiles.
- **Combat mode**: spotting an enemy interrupts movement and rolls initiative (d20 + SPD/5). Each unit gets its MOV budget plus one action.
- **Movement**: 8 directions (D&D style). Diagonals cost 1.5 and can't cut wall corners; difficult terrain (water, rubble) costs double.
- **Collisions**: you can pass through allies but can't end on them. Enemies, walls, pillars, and chests block.
- **Floors**: stairs are always in the farthest room. Every 3 floors the biome changes. Heroes recover 25% HP between floors.
- **Saves**: the run saves at the start of each floor and on Save & Quit. A floor restarts fresh on Continue, since it rebuilds from the seed.

## Code map

```
js/
  main.js               screen flow, game loop, input wiring, save/load
  core/rng.js           seeded RNG (mulberry32), seed strings, fork() streams
  core/input.js         tap / drag / pinch / wheel
  core/storage.js       safe localStorage
  world/mapgen.js       procedural floors from (seed, floor)
  world/tiles.js        terrain table (walkable, opaque, move cost)
  world/biomes.js       palettes per depth band
  world/pathfinding.js  Dijkstra reach + paths (8-dir, D&D costs)
  world/fov.js          line of sight / fog
  game/game.js          explore/combat state machine, turns, AI, interactions
  entities/unit.js      Unit (heroes + enemies)
  data/classes.js       class registry (placeholder archetypes)
  data/progression.js   Lv 1–200 XP curve, rarity stars, skill upgrade cost
  data/roster.js        collectible characters (future gacha pool)
  data/enemies.js       enemy defs + per-floor spawn table
  data/items.js         loot table
  render/renderer.js    canvas renderer + camera
  ui/hud.js, ui/menus.js
```

## Extending

- **New character**: add an entry to `data/roster.js` (it can reuse or add a class in `data/classes.js`).
- **New class**: add base stats, growth, MOV, and later a `gimmick` and `skills`. Stats scale automatically to Lv 200.
- **New terrain**: add it to `world/tiles.js`, place it in `mapgen.js`, and draw it in `renderer.drawTile`.
- **Determinism**: use `new RNG(\`${seed}|...label\`)` or `rng.fork(label)` for any new random system, so existing seeds keep generating the same floors.
- **Skills**: `Game.attack()` is the placeholder strike. Class skills will replace it as the action menu.
