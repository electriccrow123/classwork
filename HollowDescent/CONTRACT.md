# The Hollow Descent — Shared Team Contract

Everyone building this mod follows this file. It overrides your own guesses.

## Concept
"The Hollow Descent" is a custom 18-level Baldur's Gate 3 campaign. It is a roguelike dungeon crawl
through a living labyrinth called **the Hollow**, which sits beneath a ruined city.
Each **Depth** (floor) is a massive maze, about the size of a BG3 Act map. Corridors lead to
rooms: combat rooms, elite rooms, treasure rooms, rest shrines, events, a merchant and a boss arena.
**Each time the party descends, the layout, encounters and loot are re-rolled from a seed.**
This build covers **Depth 1 and Depth 2 only**. Depth 1 takes the party from level 1 to 2, Depth 2 from 2 to 3,
and each Depth ends with a boss.
Long-term target: 18 Depths ≈ 18 levels, with one Depth giving roughly one character level.
(Vanilla BG3 caps at 12. The framework must plan for a level-cap extension through the Script Extender.)

## Technical reality (be honest in docs)
- BG3 maps (levels) can only be authored in **Larian's BG3 Toolkit** (the Windows editor). Text files cannot produce
  terrain or meshes. Our approach is a **modular prefab maze**. We build one huge level from a grid of
  identical-size **cells** (20m x 20m). Each cell is a room or corridor prefab with door sockets on 4 sides (N/E/S/W).
  At runtime, **BG3 Script Extender (Norbyte, Lua)** reads a seeded generated layout. It opens and closes gates
  or blockers, teleports the party in, and spawns enemies, loot and NPCs at marker points.
- Anything that *can* be real mod data **is** real mod data: Stats `.txt` (items, characters, spells, statuses,
  passives, treasure tables), `meta.lsx`, localization `.xml`, Lua for Script Extender, and Osiris story goals.
- Python tools in `Tools/` generate and validate layouts offline. They also preview them as PNG or ASCII.

## Folder layout (repo path: HollowDescent/)
```
HollowDescent/
  CONTRACT.md                     (this file)
  README.md                       (overview, written by the Framework agent)
  Design/                         (design docs: GDD, progression, systems, per-agent docs)
  Tools/                          (Python: maze generator, loot roller sim, validators)
  Mods/HollowDescent/meta.lsx
  Mods/HollowDescent/ScriptExtender/Config.json
  Mods/HollowDescent/ScriptExtender/Lua/BootstrapServer.lua
  Mods/HollowDescent/ScriptExtender/Lua/Server/*.lua
  Mods/HollowDescent/Story/RawFiles/Goals/*.txt   (Osiris)
  Mods/HollowDescent/Localization/English/HollowDescent.loca.xml  (each agent ALSO keeps its own fragment, see below)
  Public/HollowDescent/Stats/Generated/Data/*.txt
  Public/HollowDescent/Stats/Generated/TreasureTable.txt
  Public/HollowDescent/Levels/   (Map agent: layout data, prefab catalog, Toolkit build guide)
```

## Ownership (do not write other agents' files)
| Agent | Owns |
|---|---|
| Framework | README.md, Design/GDD.md, Design/Progression.md, Mods/.../meta.lsx, ScriptExtender/Config.json, BootstrapServer.lua, Lua/Server/Core.lua, RunManager.lua, Seed.lua, Progression.lua, Story goals, merging Localization at the end is done by lead |
| Map | Design/MapDesign.md, Tools/mazegen.py (+ tests/previews), Public/HollowDescent/Levels/**, Lua/Server/MapBuilder.lua, Lua/Server/Data/Layout_*.lua |
| Items | Design/Items.md, Data/HD_Items_*.txt, Data/HD_Spells_Items.txt, Data/HD_Statuses_Items.txt, Data/HD_Passives_Items.txt, TreasureTable.txt, Tools/lootsim.py, Lua/Server/LootGen.lua |
| Creatures | Design/Bestiary.md, Data/HD_Characters.txt, Data/HD_Spells_Creatures.txt, Data/HD_Statuses_Creatures.txt, Data/HD_Passives_Creatures.txt, Lua/Server/EncounterGen.lua, Lua/Server/BossAI.lua, Lua/Server/Data/Encounters.lua, NPC dialogue outlines in Design/Dialogue/*.md |

Localization: each agent writes its own `Mods/HollowDescent/Localization/English/fragments/<Agent>.xml` with
`<content contentuid="..." version="1">Text</content>` lines. The lead merges them.

## Naming and ID rules
- Every stat entry name starts with `HD_`. Examples: `HD_Weapon_Rustfang`, `HD_Boss_WardenOfChains`, `HD_Status_Hollowmark`.
- Depth-scoped names: `HD_D1_...`, `HD_D2_...`.
- Localization handles: `h` + 32 hex chars + `g` + 4 hex chars. Generate them randomly.
  UUIDs: real random v4.
- Mod UUID: `7a3f1c2e-5b8d-4e6a-9c1f-2d4b6e8a0c13`. Mod Name/Folder: `HollowDescent`.
- Lua: global module table `HD = HD or {}`. Each file registers itself as `HD.<Module> = {}`.
  All modules use `HD.Seed.Rng(stream)` for randomness, never `math.random` directly.
  Core.lua provides `HD.Seed.Rng(streamName)`, which returns an object with `:Int(a,b)`, `:Float()`, `:Pick(list)` and `:Weighted(tbl)`.

## Shared runtime interfaces (Lua, Script Extender)
Framework (`RunManager`) calls the other modules in this order when the party descends to Depth N:
1. `HD.MapBuilder.Generate(depth, seed)` returns `layout`.
   ```
   layout = { depth=N, seed=S, width=W, height=H,
              cells = { [ "x,y" ] = { x=,y=, type="corridor|combat|elite|treasure|shrine|event|merchant|boss|start|stairs",
                                       doors={N=bool,E=bool,S=bool,W=bool}, prefab="HD_Prefab_...", markers={...} } },
              start="x,y", boss="x,y", stairs="x,y" }
   ```
   The layout is then applied to the world with `HD.MapBuilder.Apply(layout)`.
2. `HD.EncounterGen.Populate(layout, depth, rng)` spawns monsters in the combat, elite and boss cells, and NPCs in the merchant and event cells.
3. `HD.LootGen.Populate(layout, depth, rng)` fills the chests in treasure cells and the loot on fallen enemies.
   It also provides `HD.LootGen.Roll(tableName, depth, rng)`.
4. `HD.Progression` awards XP and Hollow Shards (the meta currency) and tracks deaths and unlocks.

Encounter budget: `budget = 100 * depth * partySizeFactor`. Each creature row in `Encounters.lua` has a `cost`.
Loot rarity weights by depth live in LootGen and are documented in Design/Items.md.

## Depth themes
- **Depth 1 — The Rustworks Warrens.** Collapsed dwarven foundry tunnels, rust, ooze, kobolds and scrap constructs.
  The boss is **The Warden of Chains**, a corroded iron golem-jailer. Party levels 1→2.
- **Depth 2 — The Fungal Undercroft.** A bioluminescent mushroom forest and drowned crypts, with myconids, the undead
  and a spore cult. The boss is **Mother Mycelia**, a fungal hag fused with a giant spore tree. Party levels 2→3.
- A safe hub floor sits between Depths: **The Lantern Stair**. It holds a merchant, a respec point and a meta-upgrade
  altar that spends Hollow Shards.

## Original content only
Use only original names, characters and art concepts. Use BG3 vanilla assets **only as referenced templates or
visuals** (RootTemplate UUIDs/stat `using` parents such as `_BaseWeapon`, `WPN_Longsword` and `_Base` characters),
which is normal modding practice. Do not recreate other games' dungeons or characters.

## Quality bar
- Stat .txt files must follow real BG3 syntax:
  `new entry "X"` / `type "Weapon"` / `using "WPN_Longsword"` / `data "Key" "Value"`.
- Lua must be syntactically valid. Check it with `luac -p` if available, or install `lua5.4` via apt.
- Python tools must run with `python3` and have a `--help` option.
- Do not commit. The lead commits.
