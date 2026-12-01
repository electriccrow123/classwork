# The Hollow Descent: Items, Loot and Affixes

Owner: Items agent. This document covers Depth 1 (The Rustworks Warrens) and Depth 2 (The Fungal Undercroft),
and it sets the rarity curve for all 18 Depths.

Files this design drives:

| File | Contents |
|---|---|
| `Public/HollowDescent/Stats/Generated/Data/HD_Items_Weapons.txt` | Weapon stats |
| `Public/HollowDescent/Stats/Generated/Data/HD_Items_Armor.txt` | Armour, shields, helms, gloves, boots, cloaks, amulets and rings, including the Foundry-Warden set |
| `Public/HollowDescent/Stats/Generated/Data/HD_Items_Consumables.txt` | Potions, elixirs, scrolls, throwables and key items (`type "Object"`) |
| `Public/HollowDescent/Stats/Generated/Data/HD_Spells_Items.txt` | Spells granted by items and consumable/throw spells |
| `Public/HollowDescent/Stats/Generated/Data/HD_Statuses_Items.txt` | On-hit statuses, consumable buffs, set markers and shrine boons |
| `Public/HollowDescent/Stats/Generated/Data/HD_Passives_Items.txt` | On-hit passives and set bonuses |
| `Public/HollowDescent/Stats/Generated/TreasureTable.txt` | Engine-side treasure tables per room type and depth |
| `Mods/HollowDescent/ScriptExtender/Lua/Server/LootGen.lua` | Runtime loot: seeded rolls, affixes, pity and spawning |
| `Tools/lootsim.py` | Monte-Carlo simulator and cross-file validator |
| `Mods/HollowDescent/Localization/English/fragments/Items.xml` | Names and descriptions (handles) |

Item count by rarity: Common: 12, Uncommon: 22, Rare: 14, VeryRare: 4 (total 52).

---

## 1. Item philosophy for a roguelike

A run lasts 18 Depths and can end at any of them. Items should change **how you play this run**. Small stat
creep matters less.

1. **Build-defining items over stat sticks.** Every Rare or better item has a verb: something you can build a turn around.
   - *Chainbreaker* and *The Last Link* turn "Restrain the target" into a damage engine. *Binding Chain*, the *Scroll of
     Binding Chains* and the Chain-Bound status feed both of them.
   - *Rustfang*, the *Rust Bomb* and the Riveted/Rusted affixes stack **Corroded** (-1 AC). `HD_Status_Corroded` is defined
     by the Creatures agent (`HD_Statuses_Creatures.txt`), because Depth 1 oozes use it too, and the items reuse it. They give martial parties a
     reason to focus one target.
   - *Rotwhisper*, *Heartwood of the Mother* and *Glowrot Gloves* lean on poison and rot. The *Seedheart of Mycelia*
     turns being **Poisoned** into healing, so a Spore Bloom thrown at your own feet becomes a play.
2. **Synergies cross item types.** Each depth has a theme: rust and fire for Depth 1, poison, rot and light for Depth 2. The
   affix table favours the current depth's theme (x1.5), so a run drifts toward the depth you are in. The weapons, armour,
   consumables and shrine boons all touch the same status vocabulary: Corroded, Chain-Bound, Glowmarked, Rotting and
   Spore-Choked.
3. **Set pieces as a mid-run goal.** The 3-piece **Foundry-Warden** set (Visor, Tongs and Cuirass) drops from
   Depth 1 elites and treasure, and it can still drop on Depth 2 at half weight. Two pieces are worth wearing; three pieces
   turn a frontliner into a wall that punishes melee attackers.
4. **Bosses always pay out.** Each boss drops its signature unique weapon. There is a 50% chance of its unique jewellery,
   two Rare-or-better gear rolls, Hollow Shards and a guaranteed consumable bundle.
5. **Rolls happen once, from the seed.** `LootGen.Populate` rolls every chest, corpse drop, shrine boon and merchant
   shelf when the Depth is generated. It uses `HD.Seed.Rng`, so the same seed always gives the same loot and save-scumming
   a chest cannot reroll it.
6. **Bad luck has a floor.** Pity protection (section 4) guarantees a Rare at least every 11 gear rolls.

## 2. Rarity tiers

| Tier | BG3 `Rarity` | Colour | Role | Affix chance (1st) |
|---|---|---|---|---|
| Common | `Common` | white | Baseline gear and basic potions | 10% |
| Uncommon | `Uncommon` | green | One clean bonus (`AC(1)`, a resistance, `Initiative(2)`) | 35% |
| Rare | `Rare` | blue | Build-defining: on-hit passives, granted spells, set pieces | 75% |
| Very Rare | `VeryRare` | purple | Boss uniques (`Unique 1`); random drops start at Depth 4 | 100% |
| Legendary | `Legendary` | gold | Depth 9+ only; reserved for deep-run bosses | 100% |

The first-affix chance gains +2% per Depth (capped at 95% below Very Rare). The chance of a second affix is
`min(0.6, 0.10 + 0.03 * depth)`, plus 0.15 for Rare and above. Only Uncommon and better items can roll a second affix.

### Gear rarity weights by Depth

These are the base weights, before room multipliers and pity. Percentages are the share of the row.
`LootGen.RarityByDepth` holds the same numbers, and `lootsim.py` parses them from there.

Formula: Common `max(20, 70-4(d-1))`, Uncommon `min(38, 25+1.5(d-1))`, Rare `min(28, 5+1.5(d-1))`,
Very Rare `min(14, 1.2(d-3))` from Depth 4, Legendary `min(6, 0.6(d-8))` from Depth 9.

| Depth | Common | Uncommon | Rare | Very Rare | Legendary |
|---|---|---|---|---|---|
| 1 | 70 (70%) | 25.0 (25%) | 5.0 (5%) | 0 (0%) | 0 (0%) |
| 2 | 66 (67%) | 26.5 (27%) | 6.5 (7%) | 0 (0%) | 0 (0%) |
| 3 | 62 (63%) | 28.0 (29%) | 8.0 (8%) | 0 (0%) | 0 (0%) |
| 4 | 58 (59%) | 29.5 (30%) | 9.5 (10%) | 1.2 (1%) | 0 (0%) |
| 5 | 54 (55%) | 31.0 (32%) | 11.0 (11%) | 2.4 (2%) | 0 (0%) |
| 6 | 50 (51%) | 32.5 (33%) | 12.5 (13%) | 3.6 (4%) | 0 (0%) |
| 7 | 46 (47%) | 34.0 (34%) | 14.0 (14%) | 4.8 (5%) | 0 (0%) |
| 8 | 42 (42%) | 35.5 (36%) | 15.5 (16%) | 6.0 (6%) | 0 (0%) |
| 9 | 38 (38%) | 37.0 (37%) | 17.0 (17%) | 7.2 (7%) | 0.6 (1%) |
| 10 | 34 (34%) | 38 (38%) | 18.5 (18%) | 8.4 (8%) | 1.2 (1%) |
| 11 | 30 (30%) | 38 (38%) | 20.0 (20%) | 9.6 (10%) | 1.8 (2%) |
| 12 | 26 (26%) | 38 (39%) | 21.5 (22%) | 10.8 (11%) | 2.4 (2%) |
| 13 | 22 (22%) | 38 (39%) | 23.0 (23%) | 12.0 (12%) | 3.0 (3%) |
| 14 | 20 (20%) | 38 (38%) | 24.5 (25%) | 13.2 (13%) | 3.6 (4%) |
| 15 | 20 (20%) | 38 (37%) | 26.0 (25%) | 14 (14%) | 4.2 (4%) |
| 16 | 20 (19%) | 38 (36%) | 27.5 (26%) | 14 (13%) | 4.8 (5%) |
| 17 | 20 (19%) | 38 (36%) | 28 (27%) | 14 (13%) | 5.4 (5%) |
| 18 | 20 (19%) | 38 (36%) | 28 (26%) | 14 (13%) | 6 (6%) |

In this build, Depths 1–2 have **no Very Rare or Legendary items in the random pools**. Those tiers exist only as boss
uniques. If the roller picks a tier with an empty pool, the item drops one tier lower and gets **+1 affix for each tier lost**
(it is "empowered"). The curve therefore already works at Depth 4+ before any deep-depth items are authored.

### Room multipliers (LootGen.Tables)

| Table | Drop chance | Gear rolls | Common / Uncommon / Rare multipliers | Consumables | Gold (D1 / D2) | Extras |
|---|---|---|---|---|---|---|
| `HD_TT_Dn_Combat` | 45% (D1), 50% (D2) | 1 | 1 / 1 / 1 | 50% x1 | 5–20 / 10–30 | – |
| `HD_TT_Dn_Elite` | 100% | 1–2 | 0.4 / 1.5 / 2.5 | 1 | 20–50 / 30–70 | D1: one elite carries the Warden's Rusted Key |
| `HD_TT_Dn_Treasure` | 100% | 2–3 | 1 / 1.3 / 2.0 | 1 | 30–80 / 50–120 | 25% Ember Votive |
| `HD_TT_Dn_Boss` | 100% | 2 (Rare+ only) | 0 / 0 / 1 | 2 | 100–160 / 150–220 | Unique weapon, 50% unique jewellery, Hollow Shards (1 on D1, 2 on D2); D1 boss also drops the Sporeheart Seed |
| `HD_TT_Merchant_Hub` | 100% | 2 | 0 / 3 / 1 | 4 | – | Fixed stock: 3x Foundry Draught and 1x Lantern Ward scroll, plus 1 Ember Votive |

For Depths 3+ the tables do not exist yet. `LootGen.ResolveTable` falls back to the Depth 2 table of the same room type
and scales gold by `depth/2`, while rarity still follows the Depth curve.

## 3. Affix system

Affixes are rolled at runtime and are not authored as separate stat entries. Authoring them as entries would mean
*items x affixes* stat entries. LootGen spawns the base item (a unique instance created with `Osi.CreateAt`). It records
`{stat, affixes}` against the item GUID in `PersistentVars`, and it listens to the Osiris `Equipped` and `Unequipped` events:

- On equip: `Osi.AddBoosts(character, affix.boosts, "HD_Affix_<id>", item)`
- On unequip: `Osi.RemoveBoosts(character, affix.boosts, 0, "HD_Affix_<id>", item)`

An item gets at most **one prefix and one suffix** (0–2 affixes). Each affix has a slot filter (Weapon, Armor or Any), a
minimum rarity, a minimum depth and a weight. The effective weight is
`weight * (1 + scale * (depth - minDepth))`, multiplied by 1.5 when the affix's theme matches the current depth.

| Affix | Pos | Slot | Boosts | Theme | Min rarity / depth |
|---|---|---|---|---|---|
| Rusted | prefix | Weapon | `CharacterWeaponDamage(1d4,Acid)` | D1 | Common / 1 |
| Slagforged | prefix | Weapon | `CharacterWeaponDamage(1d4,Fire)` | D1 | Uncommon / 1 |
| Sporeborn | prefix | Any | `Resistance(Poison,Resistant)` | D2 | Common / 1 |
| Gravecold | prefix | Weapon | `CharacterWeaponDamage(1d4,Cold)` | D2 | Uncommon / 2 |
| Riveted | prefix | Armor | `AC(1)` | D1 | Uncommon / 1 |
| Glowing | prefix | Any | `DarkvisionRangeMin(12)` | D2 | Common / 1 |
| Chainbreaker | prefix | Any | `Advantage(SavingThrow,Strength);StatusImmunity(RESTRAINED)` | D1 | Rare / 1 |
| of Rust | suffix | Armor | `Resistance(Acid,Resistant)` | D1 | Common / 1 |
| of the Foundry | suffix | Any | `Resistance(Fire,Resistant)` | D1 | Common / 1 |
| of Quickening Cogs | suffix | Any | `Initiative(2)` | D1 | Common / 1 |
| of the Undercroft | suffix | Armor | `RollBonus(SavingThrow,1)` | D2 | Uncommon / 2 |
| of Mycelial Mending | suffix | Armor | `IncreaseMaxHP(5)` | D2 | Common / 1 |
| of the Lantern | suffix | Weapon | `RollBonus(Attack,1)` | – | Rare / 1 |
| of Brawn | suffix | Any | `Ability(Strength,1)` | – | Rare / 2 |
| of Iron Will | suffix | Any | `Ability(Wisdom,1)` | – | Rare / 2 |

Example: *Rusted Rivet Spike of Quickening Cogs* or *Sporeborn Mycelial Mantle of Mycelial Mending*.

**Honest limits.** BG3 has no supported API to give one item instance a new display name. LootGen builds the affixed name
(`LootGen.AffixedName`) and stores it with the item, but the in-game name stays the base name. The boosts do show in the
character sheet and tooltips while the item is equipped. A later polish pass could rename instances through SE entity
components or `Ext.Loca` dynamic handles. Affixed items that are stacked into an inventory with `TemplateAddTo` would lose
their identity, so LootGen always creates affixed items with `CreateAt` and then moves them with `ToInventory`.

## 4. Pity and bad-luck protection

LootGen keeps a per-run counter `sinceRare` (persisted, and reset by `LootGen.ResetRun()` or when `Populate` runs Depth 1).
Only gear rolls count.

- **Soft pity:** after 5 gear rolls in a row without a Rare or better, the Rare weight gains +4 per extra roll.
- **Hard pity:** after 10 such rolls, the next gear roll cannot be Common or Uncommon.
- Any Rare+ roll resets the counter. Boss uniques do not count, because they are not rolled.

`Tools/lootsim.py` reports the longest dry streak observed, which must never exceed 10.

### Simulated outcome (`python3 Tools/lootsim.py`, 10,000 runs, seed 1337)

The simulation assumes a typical room mix: D1 has 8 combat, 2 elite, 3 treasure and 1 boss room; D2 has 10 combat, 3 elite,
4 treasure, 1 boss and 1 merchant. Change the mix with `--rooms-d1` and `--rooms-d2`.

| | Depth 1 | Depth 2 |
|---|---|---|
| Gear found per run (excluding boss uniques and the shop) | 16.1 | 21.5 |
| Common / Uncommon / Rare share | 50% / 27% / 23% | 47% / 29% / 24% |
| Expected Rare+ per run | 3.7 | 5.1 |
| Runs with no Rare | 0% | 0% |
| Boss uniques per run | 1.5 | 1.5 |
| Consumables per run | 11 | 14 |
| Gold per run (mean) | ~465 | ~875 |
| Gear with 0 / 1 / 2 affixes | 69% / 26% / 6% | 65% / 27% / 7% |

The longest dry streak observed was 10, which is the hard-pity limit.

## 5. Loot sources

| Source | When rolled | How it is delivered |
|---|---|---|
| **Treasure room chests** | `Populate` | One chest for each `chest` marker. Markers come from `HD.MapBuilder.GetMarkers(cellKey,"chest")` (nil-checked), with `cell.markers` and then the cell centre as fallbacks. The first chest uses `HD_TT_Dn_Treasure`; extra chests use `HD_TT_Dn_Combat`. If the marker has a `guid` (a chest placed in the prefab), the loot goes into it with `Osi.TemplateAddTo`. If not, LootGen creates `LootGen.CHEST_TEMPLATE`, or drops the items on the ground with `Osi.CreateAt`. |
| **Combat room enemies** | `Populate` (pre-rolled) | Stored per cell. On the Osiris `Died` event, each dead enemy in the cell gets one pending drop in its corpse inventory, and the first one also gets the gold. The cell is found with `HD.EncounterGen.GetCellOf(guid)` if present, or else from the death position and the 20 m grid. Any remainder is dumped when `HD.EncounterGen.IsCellCleared(cell)` is true, or through `LootGen.OnCellCleared`. |
| **Elite enemies** | `Populate` | As combat rooms, but using `HD_TT_Dn_Elite`. On Depth 1, one elite cell (chosen by the seed) also carries the **Warden's Rusted Key**, which opens the boss gate. |
| **Bosses** | `Populate` | `HD_TT_Dn_Boss`: the unique weapon (The Last Link from the Warden of Chains; Heartwood of the Mother from Mother Mycelia), a 50% chance of the unique jewellery (Warden's Shackle; Seedheart of Mycelia), 2 Rare+ gear rolls, 2 consumables, Hollow Shards and gold. The Warden also drops the **Sporeheart Seed** that opens Mycelia's grove on Depth 2. |
| **Merchant (Lantern Stair hub)** | `Populate` for `merchant` cells, or on demand | `HD.LootGen.StockMerchant(guid, cellKey)` adds the fixed stock (Foundry Draughts and a Lantern Ward scroll) plus an `HD_TT_Merchant_Hub` roll to the trader's inventory. |
| **Rest shrines** | `Populate` for `shrine` cells | One boon per shrine, chosen by the seed: Ember (+1 attack), Iron (+1 AC), Moss (+8 max HP) or Cog (+3 Initiative), each lasting until long rest. The Framework or the event handler calls `HD.LootGen.GrantShrineBoon(char, cellKey)`, which applies `HD_Status_ShrineBoon_*` with `Osi.ApplyStatus`. **Ember Votives** (found in treasure rooms or bought) are meant to buy an extra boon at any shrine. |
| **Hollow Shards** | Boss tables | `HD_Object_HollowShard` is the meta currency item. Progression (Framework) converts it at the Lantern Stair altar. |

### Engine-side TreasureTable.txt

`TreasureTable.txt` mirrors the same structure in BG3's native format. It is used by anything that references a table
directly, such as a container placed in the Toolkit with `HD_TT_D1_Treasure` as its treasure table, or a creature
template with a `HD_TT_Dn_Elite` drop. It uses rarity sub-tables (`HD_TT_Dn_Gear_<Rarity>`), so the weights match the
Depth curve. Item rows are `I_<StatName>`, nested tables are `T_<TableName>` and gold uses the engine's `Gold` category.
The Lua roller remains the source of truth for seeded runs, because native treasure rolls are not seed-controlled.

## 6. Item list

### Weapons

| Stat name | Name | Rarity | Depth | Parent (`using`) | Effect summary | Flavor |
|---|---|---|---|---|---|---|
| `HD_D1_Weapon_ScrapCleaver` | Scrap Cleaver | Common | D1 | `WPN_Longsword` | - | *A blade hammered out of a foundry shutter. It holds an edge about as well as it holds a grudge: barely, but forever.* |
| `HD_D1_Weapon_RivetDagger` | Rivet Spike | Common | D1 | `WPN_Dagger` | - | *A rivet the length of a forearm, ground to a point by a kobold with a lot of free time.* |
| `HD_D2_Weapon_CapstalkStaff` | Capstalk Staff | Common | D2 | `WPN_Quarterstaff` | - | *The petrified stem of an undercroft mushroom. Faintly warm, faintly damp, entirely sturdy.* |
| `HD_D2_Weapon_GravemossBow` | Gravemoss Shortbow | Common | D2 | `WPN_Shortbow` | - | *Strung with dried crypt-sinew and wrapped in moss that never quite stops growing.* |
| `HD_D1_Weapon_Rustfang` | Rustfang | Uncommon | D1 | `WPN_Dagger` | DefaultBoosts: `WeaponProperty(Magical)`; PassivesMainHand: `HD_Passive_RustfangBite` | *Every cut leaves a bloom of orange flakes. Armour struck by Rustfang remembers it.* |
| `HD_D1_Weapon_FoundryMaul` | Banked-Coal Maul | Uncommon | D1 | `WPN_Warhammer` | DefaultBoosts: `WeaponProperty(Magical)`; BoostsOnEquipMainHand: `CharacterWeaponDamage(1d4,Fire)` | *The head is a hollow crucible still packed with embers that refuse to go out.* |
| `HD_D1_Weapon_Slagspitter` | Slagspitter | Uncommon | D1 | `WPN_Shortbow` | DefaultBoosts: `WeaponProperty(Magical)`; BoostsOnEquipMainHand: `Initiative(1)`; PassivesMainHand: `HD_Passive_SlagShot` | *Its arrowheads are dipped in molten slag before each fight. Nobody remembers who keeps the slag hot.* |
| `HD_D2_Weapon_Sporecutter` | Sporecutter Sickle | Uncommon | D2 | `WPN_Sickle` | DefaultBoosts: `WeaponProperty(Magical)`; BoostsOnEquipMainHand: `CharacterWeaponDamage(1d4,Poison)` | *Used by the cult to harvest glowcaps. The crescent edge weeps a pale, choking dust.* |
| `HD_D2_Weapon_LanternrootStaff` | Lanternroot Staff | Uncommon | D2 | `WPN_Quarterstaff` | DefaultBoosts: `WeaponProperty(Magical)`; BoostsOnEquipMainHand: `UnlockSpell(HD_Projectile_SporeBolt);RollBonus(SpellAttack,1)` | *A root that grew toward a lantern for three hundred years and finally learned to carry its light.* |
| `HD_D2_Weapon_CryptNeedle` | Crypt Needle | Uncommon | D2 | `WPN_Rapier` | DefaultBoosts: `WeaponProperty(Magical)`; BoostsOnEquipMainHand: `IF(Tagged('UNDEAD',context.Target)):CharacterWeaponDamage(1d6,Radiant)` | *A mourner's rapier, blessed at a funeral nobody attended. It still knows what belongs in the ground.* |
| `HD_D1_Weapon_Chainbreaker` | Chainbreaker | Rare | D1 | `WPN_Longsword` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; BoostsOnEquipMainHand: `StatusImmunity(RESTRAINED);Advantage(SavingThrow,Strength)`; PassivesMainHand: `HD_Passive_Chainbreaker` | *Forged from the bolt-cutters of a prisoner who escaped the Warrens. It has never once been held still.* |
| `HD_D1_Weapon_EmberwrightHammer` | Emberwright's Hammer | Rare | D1 | `WPN_Warhammer` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; BoostsOnEquipMainHand: `UnlockSpell(HD_Shout_StokeTheForge)` | *The tool of the last dwarven smith of the Rustworks. Strike the anvil once and the forge answers.* |
| `HD_D2_Weapon_BiolumeLongbow` | Biolume Longbow | Rare | D2 | `WPN_Longbow` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; PassivesMainHand: `HD_Passive_Glowmark` | *Its arrows trail blue light and leave a stain of glowing spores that no shadow can hide.* |
| `HD_D2_Weapon_Rotwhisper` | Rotwhisper | Rare | D2 | `WPN_Dagger` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; PassivesMainHand: `HD_Passive_Rotwhisper` | *It murmurs about decay. Those it cuts begin, slowly, to agree.* |
| `HD_D1_Weapon_TheLastLink` | The Last Link | VeryRare (Unique) | D1 | `WPN_Flail` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; BoostsOnEquipMainHand: `UnlockSpell(HD_Target_BindingChain)`; PassivesOnEquip: `HD_Passive_IronJailer` | *Torn from the Warden of Chains as it fell. The final link of its jailer's chain still remembers every prisoner it held.* |
| `HD_D2_Weapon_MyceliaHeartwood` | Heartwood of the Mother | VeryRare (Unique) | D2 | `WPN_Quarterstaff` | DefaultBoosts: `WeaponEnchantment(1);WeaponProperty(Magical)`; BoostsOnEquipMainHand: `UnlockSpell(HD_Target_SporeBloom);RollBonus(SpellAttack,1);Resistance(Poison,Resistant)`; PassivesOnEquip: `HD_Passive_Sporemother` | *Cut from the spore tree that Mother Mycelia became. Its rings count years of quiet, patient rot.* |

### Armour, shields and jewellery

| Stat name | Name | Rarity | Depth | Parent (`using`) | Effect summary | Flavor |
|---|---|---|---|---|---|---|
| `HD_D1_Armor_ScrapmailVest` | Scrapmail Vest | Common | D1 | `ARM_ChainShirt_Body` | - | *Chain links salvaged from a dozen broken hoists. No two of them agree on a size.* |
| `HD_D1_Armor_SootstainedLeathers` | Soot-Stained Leathers | Common | D1 | `ARM_Leather_Body` | - | *Foundry apron leather, cut and laced into armour. It smells of coal forever.* |
| `HD_D1_Armor_RivetedBuckler` | Riveted Hatch-Lid | Common | D1 | `ARM_Shield` | - | *A maintenance hatch with a handle welded on. Surprisingly good at stopping things.* |
| `HD_D2_Armor_CapmossBoots` | Capmoss Treads | Common | D2 | `ARM_Boots_Leather` | - | *Soles grown from spongy cap-moss. Silent on crypt stone, and they never slip.* |
| `HD_D1_Armor_SlagwalkerBoots` | Slagwalker Boots | Uncommon | D1 | `ARM_Boots_Leather` | Boosts: `Resistance(Fire,Resistant)` | *Hobnailed with iron that was poured, not forged. The heat of the floor stays below them.* |
| `HD_D1_Armor_LinkwardShield` | Linkward Shield | Uncommon | D1 | `ARM_Shield` | Boosts: `AC(1)` | *Its face is wrapped in a tight lattice of chain that catches blades and does not let go easily.* |
| `HD_D1_Armor_OxidizedSaintAmulet` | Medal of the Oxidized Saint | Uncommon | D1 | `ARM_Amulet` | Boosts: `Resistance(Acid,Resistant);RollBonus(SavingThrow,1)` | *A miners' patron saint, worn green by sweat and prayer. The rust has never touched the face.* |
| `HD_D1_Armor_CogwheelBand` | Cogwheel Band | Uncommon | D1 | `ARM_Ring` | Boosts: `Initiative(2)` | *A tiny gear that still turns on its own, ticking faster whenever danger is near.* |
| `HD_D2_Armor_LumencapHood` | Lumencap Hood | Uncommon | D2 | `ARM_Helmet_Leather` | Boosts: `DarkvisionRangeMin(12);Advantage(Skill,Perception)` | *Lined with luminous gill-fungus. The wearer sees in the dark, and so, unfortunately, can everyone else.* |
| `HD_D2_Armor_SporeweaveCloak` | Sporeweave Cloak | Uncommon | D2 | `ARM_Cloak` | Boosts: `Resistance(Poison,Resistant)` | *Woven by myconid hands from hyphae threads. It breathes in spores so you don't have to.* |
| `HD_D2_Armor_DrownedChoirRing` | Ring of the Drowned Choir | Rare | D2 | `ARM_Ring` | Boosts: `RollBonus(SavingThrow,1);Advantage(Concentration)` | *Pulled from a flooded ossuary. Hold it to your ear and you hear a hymn sung underwater.* |
| `HD_D2_Armor_MycelialMantle` | Mycelial Mantle | Rare | D2 | `ARM_StuddedLeather_Body` | Boosts: `AC(1)`; PassivesOnEquip: `HD_Passive_SymbioticRegrowth` | *Living armour. It knits your wounds shut with fine white threads, and asks only for a little of your warmth.* |
| `HD_D2_Armor_GlowrotGloves` | Glowrot Gloves | Rare | D2 | `ARM_Gloves_Leather` | Boosts: `CharacterWeaponDamage(1d4,Poison)` | *Their fingertips leak a gentle green light, and anything you strike starts to rot from the bruise outward.* |
| `HD_D2_Armor_SporewardenShield` | Sporewarden's Bulwark | Rare | D2 | `ARM_Shield` | Boosts: `AC(1);Resistance(Poison,Resistant)`; PassivesOnEquip: `HD_Passive_SporeThorns` | *A shield grown, not built. Strike it and it exhales a cloud of choking spores into your face.* |
| `HD_D1_Armor_ForgeheartAmulet` | Forgeheart Pendant | Rare | D1 | `ARM_Amulet` | Boosts: `Ability(Constitution,1);Resistance(Fire,Resistant)` | *A coal from the Rustworks' first fire, caged in iron. Your heartbeat keeps it lit.* |
| `HD_D1_Armor_FoundryWarden_Helm` | Foundry-Warden Visor | Rare | D1 | `ARM_Helmet_Metal` | Boosts: `Advantage(SavingThrow,Constitution)`; StatusOnEquip: `HD_Status_FW_Helm`; PassivesOnEquip: `HD_Passive_FoundryWarden_Set2;HD_Passive_FoundryWarden_Set3` | *Part of the Foundry-Warden set. A riveted visor with a slit no wider than a coin. The wardens watched the furnaces, and the furnaces watched back.* |
| `HD_D1_Armor_FoundryWarden_Gauntlets` | Foundry-Warden Tongs | Rare | D1 | `ARM_Gloves_Metal` | Boosts: `Ability(Strength,1)`; StatusOnEquip: `HD_Status_FW_Gauntlets`; PassivesOnEquip: `HD_Passive_FoundryWarden_Set2;HD_Passive_FoundryWarden_Set3` | *Part of the Foundry-Warden set. Heavy gauntlets made to lift crucibles bare-handed.* |
| `HD_D1_Armor_FoundryWarden_Cuirass` | Foundry-Warden Cuirass | Rare | D1 | `ARM_ScaleMail_Body` | Boosts: `Resistance(Fire,Resistant)`; StatusOnEquip: `HD_Status_FW_Cuirass`; PassivesOnEquip: `HD_Passive_FoundryWarden_Set2;HD_Passive_FoundryWarden_Set3` | *Part of the Foundry-Warden set. Overlapping plates cut from cooling-vat lids, each stamped with a warden's number.* |
| `HD_D2_Armor_SeedheartAmulet` | Seedheart of Mycelia | VeryRare (Unique) | D2 | `ARM_Amulet` | Boosts: `IncreaseMaxHP(10);Resistance(Necrotic,Resistant)`; PassivesOnEquip: `HD_Passive_SeedheartCommunion` | *The last seed of Mother Mycelia, still beating. It wants to grow. Let it grow in you.* |
| `HD_D1_Armor_WardensShackle` | Warden's Shackle | VeryRare (Unique) | D1 | `ARM_Ring` | Boosts: `StatusImmunity(PRONE);Advantage(Ability,Strength);AC(1)` | *An iron manacle shrunk to a ring. Whoever wears it is never truly moved against their will.* |

### Consumables and key items

| Stat name | Name | Rarity | Depth | Parent (`using`) | Effect summary | Flavor |
|---|---|---|---|---|---|---|
| `HD_Potion_FoundryDraught` | Foundry Draught | Common | D1 | `OBJ_Potion_Healing` | Use: `HD_Shout_Consume_FoundryDraught` | *Tastes like hot iron and honey. Heals 2d4+2. The dwarves drank it between shifts.* |
| `HD_Potion_GreaterFoundryDraught` | Crucible Draught | Uncommon | D1 | `OBJ_Potion_Healing` | Use: `HD_Shout_Consume_GreaterFoundryDraught` | *Brewed in a crucible that once poured steel. Heals 4d4+4.* |
| `HD_Potion_GlowcapTonic` | Glowcap Tonic | Uncommon | D2 | `OBJ_Potion_Healing` | Use: `HD_Shout_Consume_GlowcapTonic` | *Pressed glowcap juice. Grants darkvision and poison resistance until a long rest. Your teeth will glow.* |
| `HD_Elixir_Ironblood` | Elixir of Ironblood | Rare | D1 | `OBJ_Potion_Healing` | Use: `HD_Shout_Consume_Ironblood` | *Thick as molten metal and twice as heavy going down. +1 AC and +5 maximum HP until long rest.* |
| `HD_Elixir_Sporesight` | Elixir of Sporesight | Uncommon | D2 | `OBJ_Potion_Healing` | Use: `HD_Shout_Consume_Sporesight` | *Brewed from the eyes of a mushroom that sees in every direction. Advantage on Perception until long rest.* |
| `HD_Scroll_BindingChain` | Scroll of Binding Chains | Uncommon | D1 | `OBJ_Scroll_MagicMissile` | Use: `HD_Target_BindingChain` | *Read aloud and rust-red chains burst from the floor to bind one creature (Strength save).* |
| `HD_Scroll_SporeBloom` | Scroll of Spore Bloom | Uncommon | D2 | `OBJ_Scroll_MagicMissile` | Use: `HD_Target_SporeBloom` | *A spore-dusted page. Reading it scatters a choking bloom over the target area (Constitution save).* |
| `HD_Scroll_LanternWard` | Scroll of the Lantern Ward | Common | D1 | `OBJ_Scroll_MagicMissile` | Use: `HD_Target_LanternWard` | *A prayer from the Lantern Stair. Grants an ally 6 temporary hit points and a steady light.* |
| `HD_Grenade_SlagFlask` | Slag Flask | Common | D1 | `OBJ_Grenade_AlchemistFire` | Use: `HD_Projectile_Throw_SlagFlask` | *A clay flask of molten slag. Throw it and step back. 2d4 fire in a small burst.* |
| `HD_Grenade_RustBomb` | Rust Bomb | Uncommon | D1 | `OBJ_Grenade_AlchemistFire` | Use: `HD_Projectile_Throw_RustBomb` | *A jar of ravenous rust-ooze. It eats armour first: 2d4 acid, and struck creatures are Corroded.* |
| `HD_Grenade_SporePod` | Spore Pod | Common | D2 | `OBJ_Grenade_AlchemistFire` | Use: `HD_Projectile_Throw_SporePod` | *A ripe puffball. Bursts into a poisonous cloud: 1d6 poison and Poisoned on a failed Constitution save.* |
| `HD_Grenade_GraveSalt` | Grave-Salt Pouch | Uncommon | D2 | `OBJ_Grenade_AlchemistFire` | Use: `HD_Projectile_Throw_GraveSalt` | *Salt from a consecrated crypt. Thrown, it burns undead for 2d6 radiant damage.* |
| `HD_Object_HollowShard` | Hollow Shard | Rare | D1 | `_Item` | - | *A splinter of the labyrinth's own heart. Spend it at the meta-altar on the Lantern Stair. It is warm, and it hums when you go deeper.* |
| `HD_Object_WardensRustedKey` | Warden's Rusted Key | Uncommon | D1 | `_Item` | - | *A key as long as a forearm. It opens the boss gate of the Rustworks Warrens, and nothing else, ever.* |
| `HD_Object_SporeheartSeed` | Sporeheart Seed | Uncommon | D2 | `_Item` | - | *A pulsing seed that the roots of the Undercroft part for. It opens Mother Mycelia's grove.* |
| `HD_Object_ShrineToken` | Ember Votive | Uncommon | D1 | `_Item` | - | *A token left at a rest shrine. Offer it at any shrine to receive a boon until your next long rest.* |


### Foundry-Warden set: how the bonus works

Each piece has `StatusOnEquip` set to a hidden marker status (`HD_Status_FW_Helm`, `HD_Status_FW_Gauntlets` or
`HD_Status_FW_Cuirass`). The status is present only while that piece is worn. Each piece also grants both set passives
through `PassivesOnEquip`. The passives check the markers in conditional boosts:

- `HD_Passive_FoundryWarden_Set2`: if any two markers are present, `AC(1)` and `Initiative(2)`.
- `HD_Passive_FoundryWarden_Set3`: if all three are present, `DamageReduction(All,Flat,2)`. In addition, an `OnAttacked`
  functor applies **Iron Retort** (1d4 Fire per turn and -1 AC) to melee attackers that hit.

If the same passive is granted by more than one piece, the engine applies it once, so the bonus never stacks.

## 7. RootTemplates, visuals and localization (honest status)

Item **RootTemplates** (the `.lsf` game objects that hold the mesh, icon, display name and use-actions) can only be made in
**Larian's BG3 Toolkit**, and they are not part of this text build. What this means in practice:

- Each item's stats entry inherits its parent's RootTemplate through `using`. Until the Toolkit pass is done, every item
  spawns with the vanilla parent's mesh and name, and our stats on top. LootGen resolves templates through
  `Ext.Stats.Get(stat).RootTemplate`, which can be overridden in `LootGen.TemplateOverrides[stat] = "<uuid>"` once the
  Toolkit templates exist.
- **Display names and descriptions** of items live on the RootTemplate (`DisplayName` and `Description` TranslatedString),
  not in item stats. The handles are already generated in `Localization/English/fragments/Items.xml`; assign them in the
  Toolkit's template editor using the table below. Spells, statuses and passives *do* take `DisplayName` and `Description` in
  stats, so those entries reference their handles directly (`"h...;1"`).
- **Consumable effects**: in BG3 a potion, scroll or grenade gets its use-effect from the RootTemplate's `OnUsePeaceActions`
  (UseSpell / Consume). `HD_Items_Consumables.txt` comments name the HD_ spell that each template must cast; the spells are
  in `HD_Spells_Items.txt`.
- **Vanilla parent names** (`WPN_*`, `ARM_*`, `OBJ_*`, `_Item`) follow the vanilla `Shared`/`Gustav` stats. Check
  `ARM_Helmet_*`, `ARM_Gloves_*`, `ARM_Cloak`, `OBJ_Grenade_AlchemistFire`, `OBJ_Scroll_MagicMissile` and `_Item`
  against the current game patch. The icon names in spell, status and passive entries are vanilla icon atlas names and
  should be checked the same way. The gold template UUID in LootGen (`1c3c9c74-...`) is the vanilla gold pile commonly used
  by mods.

### Template and visual mapping

| Stat name | DisplayName handle | Description handle | Vanilla visual to reuse |
|---|---|---|---|
| `HD_D1_Weapon_ScrapCleaver` | `h557f710a6ba0c0bc0b1e3629ff9e0fb3g3671` | `h0eee8b44d1dee15104a3284b75bfff81g0f88` | WPN_Longsword root template, rusted/iron material tint |
| `HD_D1_Weapon_RivetDagger` | `hf892a5ca5201dc52db7982b6f7b7c486g59dd` | `hf80c0ce3f4e267533f5f226a2c1f7457g8954` | WPN_Dagger root template |
| `HD_D2_Weapon_CapstalkStaff` | `h4cc96853ea48e49f5e5c8b4cf2e039a3gae08` | `hfc4916df98dab759b952e9a43d40b9d6g7bee` | WPN_Quarterstaff root template (wooden) |
| `HD_D2_Weapon_GravemossBow` | `h85168f3149653f074870ee9331d4cc96gf576` | `ha3ccd82c0d7223ee96798b63e41063b9g1f01` | WPN_Shortbow root template |
| `HD_D1_Weapon_Rustfang` | `hf65bb9e0580195f6c38ef3e7808b3e1cge548` | `h0dd4d5fcb0b1a46fe809a93f97dc350bg484b` | WPN_Dagger root template, orange-rust material override |
| `HD_D1_Weapon_FoundryMaul` | `h4f11438278ac13516a93250b619430c9g6488` | `h557453f727f0d9cef4c573d38094137dgc09e` | WPN_Warhammer root template, emissive orange VFX (reuse fire-weapon glow) |
| `HD_D1_Weapon_Slagspitter` | `hf67ed0545b2ca5bb1fcb1c857cec5cfcg23d4` | `h722e9dbbdaa897a579e71f60a4b9e81fg0460` | WPN_Shortbow root template, darkened metal limbs |
| `HD_D2_Weapon_Sporecutter` | `hf188cf9208915c07294b53e9578aad0bgdce0` | `h34c3015623d8a4283e006903b10883ecg244f` | WPN_Sickle root template, green emissive edge |
| `HD_D2_Weapon_LanternrootStaff` | `h41f114acaa231d348385f7f201156becgad42` | `he07afe0da6ba05e963b6e50610960811g5f4d` | WPN_Quarterstaff root template + light source attachment (reuse glowing staff VFX) |
| `HD_D2_Weapon_CryptNeedle` | `h8bfe0f54a51cee74338b130a6bd843f5g2619` | `hbf268cdd9f123c3646d389760953352bg80d0` | WPN_Rapier root template, silvered blade |
| `HD_D1_Weapon_Chainbreaker` | `hae13d1099e33b53d709f20646dbd9e2cga43f` | `h48e39e9c403eda616a4586038fb4e1bdg484f` | WPN_Longsword root template, broken-chain pommel decal |
| `HD_D1_Weapon_EmberwrightHammer` | `h81af5a3a4bb41c245f418b75198c3f1bgf4cf` | `h36064fef125b8646aabefecacae685edgab7c` | WPN_Warhammer root template, glowing runes (reuse flame weapon VFX) |
| `HD_D2_Weapon_BiolumeLongbow` | `h35448d3b252a2feee4982ef710279879gb57b` | `h85c826795e875f0127a97660400c719bg4e50` | WPN_Longbow root template, blue emissive string |
| `HD_D2_Weapon_Rotwhisper` | `h02153b46ba38e08d2f7b91a0a785426dgc86c` | `hcbe73835b5e71daf9bcb383342def703g43ff` | WPN_Dagger root template, black-green blade |
| `HD_D1_Weapon_TheLastLink` | `h9b893a99a09b39472fd3a01c8fd31923gf48c` | `h5eaf0be3334447d4923bf074d40a665dge4ca` | WPN_Flail root template, oversized chain head (Toolkit: scale 1.15, corroded iron material) |
| `HD_D2_Weapon_MyceliaHeartwood` | `h5e761fd32993da8ea42635d9c86b8d9bg2515` | `hf2771e885eeb7a536df9cc60dbd9ca8dge369` | WPN_Quarterstaff root template, fungal growth decal + green spore particle VFX |
| `HD_D1_Armor_ScrapmailVest` | `h54689e920857025fbd582feb8881ea99g27f4` | `h139c10fde0c15dac81952bea3e862552gb5ba` | ARM_ChainShirt_Body root template |
| `HD_D1_Armor_SootstainedLeathers` | `h48749fbd0aee93c589fc6328226e9fa8g2b69` | `h5a9adbb064462f65faa9883f22562bdfgc7ec` | ARM_Leather_Body root template, darkened dye |
| `HD_D1_Armor_RivetedBuckler` | `h10545ba9f7a826a977bfbd3c59087d5bg3b76` | `hf65eb6fef12976cad7756b21752d762dgb859` | ARM_Shield root template (wooden/metal standard shield) |
| `HD_D2_Armor_CapmossBoots` | `hf72c1e986ec501c52951c1d739208ba8gab24` | `haf64684f1586d643238ab0768091d344gafa1` | ARM_Boots_Leather root template |
| `HD_D1_Armor_SlagwalkerBoots` | `hc70dcc389f2ba28a81edc65829d75dd1g423b` | `h770b9911b7360805494a7cabfc3fb880gf687` | ARM_Boots_Leather root template, metal-capped (or ARM_Boots_Metal visual) |
| `HD_D1_Armor_LinkwardShield` | `heee52fe39932698b5b8bb424f89e7ef7ge782` | `hbb026ea97fa1d6d0a120d9fafb0921fegfac6` | ARM_Shield root template, metal shield variant |
| `HD_D1_Armor_OxidizedSaintAmulet` | `hec3811a62204a5e291779691838e14e4g2689` | `h6baf8e64b2bf3ce85d5c11e76a65ee94g398b` | ARM_Amulet root template (copper/green material) |
| `HD_D1_Armor_CogwheelBand` | `hd803573fbb311b7526724ae8069f1ae6g2a5b` | `h9309c8714ff849913385e0d195e4da22g83ef` | ARM_Ring root template (iron) |
| `HD_D2_Armor_LumencapHood` | `h7bf108d3ea04e6614628de48f8963c80g714b` | `h89cac16a9036dcf153d0bb8c75f59b79g9a3e` | ARM_Helmet_Leather root template (hood), cyan emissive lining |
| `HD_D2_Armor_SporeweaveCloak` | `h3f7c69377696700d923b8fd6f4f40a54gb885` | `h77e0b09b84bd21e17ba1d51b209e74b0g65d3` | ARM_Cloak root template, mottled green dye |
| `HD_D2_Armor_DrownedChoirRing` | `hbc5827f2207590260e95f896c128f1bcg1c56` | `ha9a0b8541fa0505bff63939166e2efafg6cdc` | ARM_Ring root template (pale stone) |
| `HD_D2_Armor_MycelialMantle` | `h4a94224cf5ea0c94a14bf5965d19067fg4c7a` | `h2fb5ead4c57d8d58de147b4921250b22g21c2` | ARM_StuddedLeather_Body root template, fungal overlay material |
| `HD_D2_Armor_GlowrotGloves` | `h41c6bd9036268b4a7be868108ce9a85agb84d` | `h53f268c3cd91927d7210ee99df25c36fgc009` | ARM_Gloves_Leather root template, green emissive fingertips |
| `HD_D2_Armor_SporewardenShield` | `h44a145113597815f2050a9b86763cea0g9a51` | `hfc6fdabfc75c5b94cdeb5c49e62302f6g7e36` | ARM_Shield root template, organic shield variant |
| `HD_D1_Armor_ForgeheartAmulet` | `h5c92a5c3c5dfd427e24c61840d50cde4g1a16` | `h8331402d2ae7304cb926e10ab8c37488g52cf` | ARM_Amulet root template, glowing ember gem |
| `HD_D1_Armor_FoundryWarden_Helm` | `hf6e3629d9ca3183ed37502af1d28eb2fg74f1` | `h1f9b6c9fd7827653551fb3064f9ef7c6gdc92` | ARM_Helmet_Metal root template, soot-black + brass trim |
| `HD_D1_Armor_FoundryWarden_Gauntlets` | `h3f948b7943e47997d05a0e4b5ffa1087gd528` | `h4a6a556c2f03cae8a8978d63ee84e821g45c1` | ARM_Gloves_Metal root template, soot-black + brass trim |
| `HD_D1_Armor_FoundryWarden_Cuirass` | `h6daf8837a2e59f91ef4cc136c9b8626bg2c10` | `hb1219b03f8e62f4e9edfde1f3adc0226g5fa0` | ARM_ScaleMail_Body root template, soot-black + brass trim |
| `HD_D2_Armor_SeedheartAmulet` | `h693ac21c6cd15f5a5790f43df23e284dga322` | `h4055ab4879812e0d9a980b23857816bdg0ddb` | ARM_Amulet root template, pulsing green gem VFX |
| `HD_D1_Armor_WardensShackle` | `h3f0b7cf73d734a4a33d1ed7e25f3f524g2841` | `h2e91643dd96934354ef70923029b5398gfc36` | ARM_Ring root template, heavy iron band |
| `HD_Potion_FoundryDraught` | `hca2a38a0fd529f93ced4c8e254a3144fge502` | `hae92a8e047577e2fa0dedb9ac34412d1g846a` | OBJ_Potion_Healing root template (red) |
| `HD_Potion_GreaterFoundryDraught` | `h2729bae0b491a43c2be34eba1a59ef53gd23f` | `he9ec7109459ad22e57662646525c541fg9051` | OBJ_Potion_Healing_Greater root template (or OBJ_Potion_Healing with orange tint) |
| `HD_Potion_GlowcapTonic` | `h6cb7ea51492ffbc974fbd4af51e13bb7gd289` | `hfd2a66ec94710dd34c2cf68fd02e143bgfbd3` | OBJ_Potion_Healing root template with cyan liquid material |
| `HD_Elixir_Ironblood` | `hc6fcc68d2385e5ca04b4a4d509265b90ge984` | `h9b3291d18f0fbe7d8072814946d56d7eg377d` | Vanilla elixir bottle visual (any OBJ_Elixir_* root template), grey liquid |
| `HD_Elixir_Sporesight` | `hbae6c7cb84b49c6391d0ab8454e23d37gfe59` | `hb1ca90e2a571e53042efcb64036ed805g72f7` | Vanilla elixir bottle visual, luminous green liquid |
| `HD_Scroll_BindingChain` | `h9a57aa0b13b72839d9ba36d08abf2d22g9e14` | `h8b50cd5ef0522411d11c61b671723c57g34fb` | Vanilla scroll root template (OBJ_Scroll_*), red seal |
| `HD_Scroll_SporeBloom` | `hfc30a1fa61970650ce89499a2c296f93g20d8` | `he1ba923ad41cc97fc035cc214de86640gcf45` | Vanilla scroll root template, green seal |
| `HD_Scroll_LanternWard` | `h453e04a8f7642e4f298878ae180ec37ag906e` | `h372fa3c76fb5797b84b858809f7ed917g4650` | Vanilla scroll root template, gold seal |
| `HD_Grenade_SlagFlask` | `h76ad163c017c989fdf96dda5744f81e8g14c4` | `h4107b69e45e38cfa082e46206e7212a9gf5c8` | Alchemist's Fire root template |
| `HD_Grenade_RustBomb` | `h71a8377dc7a26c8c89e6138681a0a078g5f42` | `h2b7391eaf40aa964666a8398c2d2e0a9g1e94` | Acid vial root template (vanilla acid flask visual) |
| `HD_Grenade_SporePod` | `ha3576cf580f564e5ed480cd844a2347ag392d` | `hd2e1f8d8b7e967b61a7a80708c6b29fdgcd9a` | Vanilla smokepowder/poison grenade visual, green tint |
| `HD_Grenade_GraveSalt` | `h607845964930485fae3a4f7b48424a13g61b7` | `h15d10a6a8cdba213e214bc040c54f689g1db3` | Vanilla holy water flask visual |
| `HD_Object_HollowShard` | `h0756615e943cafcd7aa58c52a54f2257g5107` | `ha0599d0f69a22993ededf61004f3f6c8gd2e8` | Vanilla gem visual (any LOOT_Gem root template), violet tint |
| `HD_Object_WardensRustedKey` | `h277c16d60a865ec30d1dd72e03260a35g327e` | `hb48b56611c030ca15528bfdcc7ab30f1gd095` | Vanilla large iron key visual |
| `HD_Object_SporeheartSeed` | `h28599e6b947f64c74dd8351ca15e3184gaaef` | `hb7b4544190e4116a3bc09100815749a2gc10d` | Vanilla seed/nut loot visual, green emissive |
| `HD_Object_ShrineToken` | `hc9f4db1bed0d0e9932966307201fd46eg0e73` | `h070988fb5e409e1d3b9e637b50b464d6g22af` | Vanilla candle/votive visual |
