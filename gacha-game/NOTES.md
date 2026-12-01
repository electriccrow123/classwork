# Shardbound — Design & Dev Notes

A browser-playable, mobile-first gacha roguelike. Pull characters → unlock classes →
gear them across 22 equipment slots → grow abilities through perk trees → send a party
into a procedural dungeon where every encounter is fought in one of **three combat
formats** chosen before the run.

> This file is the living design doc. **Every contributor (human or agent) appends to
> the Changelog and to their area section when they add or change something.**

---

## 1. How to run

No build step. Plain ES modules, so it needs to be served over http (not `file://`):

```bash
cd gacha-game
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000 (on a phone: http://<your-pc-ip>:8000)
```

Also works on GitHub Pages as-is.

Node smoke tests for the DOM-free layers: `node tests/run-all.mjs`

---

## 2. Game pillars (from the original pitch)

| Pillar | Implementation |
|---|---|
| Gacha unlocks characters | `systems/gacha.js`, banners in `data/banners.js` |
| Characters unlock classes | each character pack declares classes; owning the character adds them to `state.unlockedClasses`; **any** owned character may then take **any** unlocked class |
| Deep inventory | 22 slots: head, 2 earrings, neck, torso, 2 bracers, 5 rings per hand (10), pants, underwear, feet, main hand, off hand |
| RPG item scaling | rarities common → mythic; affixes from `+1 attack` to multi-stat rolls to triggered special effects and granted abilities |
| Themed characters | each character is its own pack file (`data/characters/*.js`) with its own resource (e.g. Cowboy's bullets), signature abilities, classes and perk trees |
| Power-growth trees | every ability can own a perk tree; nodes modify the ability (add ice, more mana → more ice, extra hits, AoE, etc.) |
| Divinity/BG3 hotbar | 10-slot hotbar per character; abilities come from 4 tiers: **basic** (punch/kick/bite), **class**, **signature**, **item-granted** |
| Roguelike dungeon | walk around a procedural grid floor, bump enemies → fight |
| 3 combat formats | chosen at dungeon setup: **Tactical** (grid, AP, initiative — Divinity-like), **Cards** (deckbuilder from your hotbar), **Action** (real-time joystick + skill buttons — Future-Fight-like) |

---

## 3. Architecture

```
gacha-game/
  index.html            app shell
  css/main.css          global mobile-first styles + design tokens
  js/main.js            boot: register data, load save, start router
  js/core/              shared, owned by the lead — change only with care
    registry.js         global content registry (characters, classes, abilities, ...)
    state.js            save/load (localStorage), player profile helpers
    rng.js              seeded RNG
    ui.js               DOM helpers: h(), toast(), modal(), router
    events.js           tiny event bus
  js/data/              PURE DATA (no DOM). Everything content lives here.
    index.js            imports every pack and registers it
    basics.js           shared basic abilities (punch, kick, bite, claw...)
    characters/*.js     one pack per character (char + classes + abilities + perk trees)
    statuses.js         status effect definitions
    items.js            item bases, affixes, uniques, special effects
    enemies.js          enemy defs + enemy abilities
    banners.js          gacha banners
  js/systems/           PURE LOGIC (no DOM) — testable in node
    stats.js            final stat computation
    abilities.js        ability resolution + perk application + loadouts
    inventory.js        equip/unequip, item stat aggregation
    loot.js             random item generation
    gacha.js            pulls, pity, duplicates
  js/combat/
    engine.js           mode-agnostic battle model (PURE, no DOM)
    ai.js               enemy decision making (PURE)
    modes/index.js      registry of the 3 modes
    modes/tactical.js   grid / AP / initiative
    modes/cards.js      deckbuilder
    modes/action.js     real-time
  js/dungeon/           generation (pure) + exploration renderer
  js/screens/           one module per screen
  tests/                node smoke tests (*.test.mjs), run via tests/run-all.mjs
```

**Rule:** `data/`, `systems/`, `combat/engine.js`, `combat/ai.js`, `dungeon/generator.js`
must not touch `document`/`window` so they can be tested with plain `node`.

---

## 4. Data contracts (the source of truth — keep in sync with code)

### 4.1 Stats
Primary: `str dex int vit spi`.
Derived (what combat uses): `maxHp maxMana attack magic defense resistance speed crit critDmg dodge manaRegen lifesteal`.
Formulas live in `systems/stats.js`. Any modifier key may be any primary or derived
stat; a key ending in `Pct` (e.g. `attackPct: 10`) is a % multiplier applied last.

### 4.2 Character definition (`data/characters/*.js`)
```js
{
  id: 'cowboy', name: 'Dusty Hale', title: 'The Last Gunslinger',
  rarity: 5,                       // 3 | 4 | 5 stars
  theme: 'western', element: 'physical',
  icon: '🤠', color: '#c8873a',
  body: 'humanoid',                // 'humanoid' | 'beast' — decides basic attacks
  blockedSlots: [],                // e.g. a beast can't wear 'underwear'
  baseStats:  { str, dex, int, vit, spi },
  growth:     { str, dex, int, vit, spi },     // per level
  resource: { id: 'ammo', name: 'Bullets', icon: '🔸', max: 6, start: 6, regenPerTurn: 0 }, // optional
  basicAbilities: ['basic.punch', 'basic.kick'],
  signatureAbilities: [{ id: 'cowboy.quick_draw', level: 1 }, ...],
  classes: ['gunslinger', 'outlaw'],          // unlocked into the account when owned
  defaultClass: 'gunslinger',
  lore: '...'
}
```

### 4.3 Class definition
```js
{ id: 'gunslinger', name: 'Gunslinger', icon: '🔫', desc: '...',
  statBonus: { dex: 3, crit: 5 },             // flat, + per-level via statGrowth
  statGrowth: { dex: 0.5 },
  abilities: [{ id: 'gunslinger.fan_the_hammer', level: 1 }, { id: '...', level: 5 }],
  sourceCharacter: 'cowboy' }
```

### 4.4 Ability definition
```js
{
  id: 'iceblade.frost_slash', name: 'Frost Slash', icon: '🗡️',
  kind: 'basic' | 'class' | 'signature' | 'item' | 'enemy',
  desc: 'Short human text',
  tags: ['melee', 'sword', 'ice'],
  element: 'physical' | 'ice' | 'fire' | 'lightning' | 'poison' | 'holy' | 'shadow' | 'nature',
  target: 'enemy' | 'self' | 'ally' | 'allEnemies' | 'allAllies',
  range: 1,          // tiles (tactical/action). 1 = melee. ranged usually 4-6
  aoe: 0,            // radius in tiles around primary target (0 = single)
  cost: { ap: 1, mana: 0 /*, ammo: 1 — any character resource id */ },
  cooldown: 0,       // in TURNS. Real-time mode converts (see combat/engine.js)
  effects: [
    { type: 'damage', scale: 'attack' | 'magic', mult: 1.0, flat: 0, element?: 'ice', hits?: 1 },
    { type: 'heal', scale: 'magic', mult: 0.8, flat: 0, target?: 'self' | 'target' },
    { type: 'shield', scale: 'magic', mult: 0.5, flat: 0, duration: 2, target?: 'self' },
    { type: 'status', status: 'chill', chance: 0.3, duration: 2, stacks?: 1, target?: 'target' | 'self' },
    { type: 'resource', resource: 'ammo' | 'mana', amount: 6, target?: 'self' },  // amount 'max' = refill
    { type: 'move', kind: 'pull' | 'knockback' | 'dash', distance: 2 },          // modes interpret
    { type: 'cleanse', target?: 'self' },
  ],
}
```
`target` on an effect defaults to `'target'` (except resource → self).

### 4.5 Perk trees (`skillTrees`)
```js
{ abilityId: 'iceblade.frost_slash', nodes: [
  { id: 'fs_edge', name: 'Rime Edge', icon: '❄️', desc: '+ice damage', cost: 1, level: 1, requires: [],
    row: 0, col: 1,
    mods: [ { op: 'addEffect', effect: { type: 'damage', scale: 'magic', mult: 0.4, element: 'ice' } } ] },
  { id: 'fs_deep', name: 'Deep Rime', cost: 2, requires: ['fs_edge'], row: 1, col: 1,
    mods: [ { op: 'add', path: 'cost.mana', value: 4 },
            { op: 'effectMult', match: { element: 'ice' }, key: 'mult', value: 1.75 } ] },
]}
```
Mod ops (implemented in `systems/abilities.js` — add new ops there):
`add {path,value}` · `mult {path,value}` · `set {path,value}` · `addEffect {effect}` ·
`addTag {tag}` · `effectMult {match,key,value}` · `effectAdd {match,key,value}` ·
`effectSet {match,key,value}`. `match` filters effects by any of their fields.
`requiresAny: [...]` may be used instead of `requires` for OR-gates; `excludes: [...]` makes
branches mutually exclusive.

### 4.6 Owned character instance (`state.roster[charId]`)
```js
{ id, level, xp, stars, classId, equipment: { [slotKey]: itemUid|null },
  skillPoints, perks: { [abilityId]: [nodeId, ...] }, hotbar: [abilityId|null x10] }
```

### 4.7 Item instance (`state.inventory[]`)
```js
{ uid, baseId, name, icon, slot: 'head'|'earring'|'neck'|'torso'|'bracer'|'ring'|'pants'|'underwear'|'feet'|'mainHand'|'offHand',
  rarity: 'common'|'uncommon'|'rare'|'epic'|'legendary'|'mythic', itemLevel,
  stats: { attack: 1, str: 2, ... },             // already-rolled totals
  affixes: [{ id, text }],                        // display
  effects: [{ id, trigger: 'onHit'|'onCrit'|'onKill'|'onDamaged'|'onTurnStart'|'onBattleStart', chance, action: {...effect} , text }],
  grantsAbility: 'item.xxx' | null,
  equippedBy: charId | null, locked: false, desc }
```
Equipment slot keys: `head earringL earringR neck torso bracerL bracerR ringL1..ringL5
ringR1..ringR5 pants underwear feet mainHand offHand` (see `SLOT_KEYS` in `core/state.js`).

### 4.8 Combat
`combat/engine.js` builds a `battle` from party instances + enemy defs. All three modes use
the same engine for damage, statuses, resources and item triggers; modes only own
**positioning, turn structure, input and rendering**. Mode module contract:
```js
export default { id, name, icon, tagline, description,
  start({ root, battle, onEnd }) }   // onEnd({ outcome: 'victory'|'defeat'|'fled' })
```

### 4.9 Enemy definition
```js
{ id, name, icon, tier: 1..5, boss?: false, tags: [], baseLevel: 1,
  stats: { maxHp, maxMana, attack, magic, defense, resistance, speed, crit, critDmg, dodge },
  perLevel: { maxHp: 8, attack: 1.2, ... }, abilities: ['enemy.bite'], ai: 'brute'|'caster'|'skirmisher'|'support',
  xp, gold }
```

### 4.10 Combat engine API (`combat/engine.js`, `combat/ai.js`) — shared by all 3 modes
```js
createBattle({ party: [{ instance, hp?, mana?, resources? }], enemies: [{ id, level }], seed, mode }) -> battle
// battle = { units: Unit[], rng, log: string[], round, mode, listeners: [] }
// Unit = { uid, side: 'party'|'enemy', name, icon, color, charId?, enemyId?, level, boss,
//          stats: {maxHp,maxMana,attack,magic,defense,resistance,speed,crit,critDmg,dodge,manaRegen,lifesteal},
//          hp, mana, shield, resources: { [id]: { cur, max, name, icon, regenPerTurn } },
//          statuses: [{ id, duration, stacks, sourceUid }], abilities: ResolvedAbility[] (hotbar order),
//          cooldowns: { [abilityId]: remainingTurns }, itemEffects: [], alive,
//          x?, y?, ap? /* owned by the mode */ }
on(battle, fn)                         // subscribe to every event emitted
canUse(battle, unit, abilityId)        // -> { ok, reason }  (alive, cooldown, mana, resources, stun/silence). AP is the mode's job.
validTargets(battle, unit, ability)    // -> Unit[] by side/alive only; modes filter by range themselves
useAbility(battle, unit, abilityId, targetUid?) // -> { ok, reason?, events: Event[] }
   // pays costs, sets cooldown, resolves effects on primary target + AoE splash:
   //   ability.aoe > 0 and units have x/y -> units of the target's side within Chebyshev distance aoe
   //   ability.aoe > 0 and no positions     -> every alive unit on the target's side
   //   target 'allEnemies'/'allAllies'       -> whole side
   // fires item triggers (onHit/onCrit/onKill/onDamaged). 'move' effects only EMIT an event — modes apply them.
startTurn(battle, unit)  // -> { skip: bool, events } ticks DoT/HoT, durations, cooldowns, resource regen, mana regen, onTurnStart triggers
endTurn(battle, unit)
tickRealtime(battle, dt) // action mode: seconds. 1 turn == REALTIME_TURN_SECONDS (2s) for durations/cooldowns/DoT
isOver(battle)           // -> 'victory' | 'defeat' | null
getResults(battle)       // -> { outcome, party: [{ charId, hp, mana, resources, alive }], xp, gold, killed: [enemyId] }
computeDamagePreview(battle, unit, ability, target) // -> { min, max, critChance } for tooltips
// ai.js
chooseAction(battle, unit, { canReach?: (unit, target, ability) => bool }) // -> { abilityId, targetUid } | null
```
Event objects: `{ type: 'ability'|'damage'|'heal'|'miss'|'shield'|'status'|'statusExpire'|'resource'|'death'|'move'|'log', sourceUid?, targetUid?, amount?, element?, crit?, status?, abilityId?, kind?, distance?, text }`.
Every event carries a human `text` so modes can just print a combat log.

### 4.11 Other cross-area helpers
- `data/enemies.js` also exports `rollEncounter(rng, floor, { boss })` -> `[{ id, level }]`
- `systems/loot.js` exports `rollItem(rng, { itemLevel, rarity?, slot? })` and `rollLoot(rng, { floor, count, bonusRarity })` -> item instances
- `systems/inventory.js` exports `canEquip(inst, slotKey, item)`, `equip(inst, slotKey, uid)`, `unequip(inst, slotKey)`, `salvage(uid)`, `itemPower(item)`, `describeItem(item)`
- `systems/gacha.js` exports `pull(bannerId, count)` -> results
- `core/ui.js` exports `portrait(def, size)` for every character/enemy bubble

Each area also keeps its own notes in `docs/<area>.md` (design decisions, how to extend, TODOs).

---

## 5. Agent / area ownership (initial build)

| # | Area | Files |
|---|---|---|
| Lead | core, contracts, integration | `core/*`, `main.js`, `systems/stats.js`, `systems/abilities.js`, `index.html`, this doc |
| 1 | Content A: basics, Cowboy, Ice Blade | `data/basics.js`, `data/characters/cowboy.js`, `data/characters/iceblade.js` |
| 2 | Content B: 4 more heroes | `data/characters/{ember,grimfang,stormmonk,sunpriest}.js` |
| 3 | Items & loot & inventory logic | `data/items.js`, `systems/loot.js`, `systems/inventory.js` |
| 4 | Combat engine, statuses, enemies, AI | `combat/engine.js`, `combat/ai.js`, `data/statuses.js`, `data/enemies.js` |
| 5 | Tactical mode | `combat/modes/tactical.js` |
| 6 | Card mode | `combat/modes/cards.js` |
| 7 | Action mode | `combat/modes/action.js` |
| 8 | Dungeon | `dungeon/*`, `screens/dungeonSetup.js`, `screens/dungeon.js` |
| 9 | Gacha + hub | `systems/gacha.js`, `data/banners.js`, `screens/{home,gacha,roster}.js`, `css/main.css` polish |
| 10 | Character sheet UI | `screens/{character,inventory}.js` (equip doll, class pick, perk tree, hotbar editor) |

---

## 6. Roadmap / ideas parking lot
- More heroes per pack file; seasonal banners
- Item sets (2/4/6-piece bonuses) — `effects` already supports triggers
- Crafting / reforging affixes; item fusion
- Party synergies (element combos: chill + lightning = shatter)
- Boss floors with unique mechanics per combat mode
- Cloud save / export-import save string
- Sound + sprite art pass (currently emoji + CSS)

---

## 7. Changelog
- 2026-12-01 — Lead: project skeleton, contracts, core modules.
