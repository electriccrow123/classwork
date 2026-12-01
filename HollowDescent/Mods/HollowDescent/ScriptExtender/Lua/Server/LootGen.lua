-- =============================================================================
-- The Hollow Descent :: LootGen.lua  (owner: Items agent)
-- Server-side loot generation for BG3 Script Extender.
--
-- Public interface (see CONTRACT.md):
--   HD.LootGen.Populate(layout, depth, rng)   -- fill treasure chests, pre-roll enemy drops,
--                                                shrine boons and merchant stock for a Depth
--   HD.LootGen.Roll(tableName, depth, rng)    -- roll one loot table -> list of drops
-- Extra helpers used by other modules:
--   HD.LootGen.ResetRun()                     -- clear per-run pity counters (call on new run)
--   HD.LootGen.OnCellCleared(cellKey, x,y,z)  -- dump any undistributed enemy loot at a point
--   HD.LootGen.GrantShrineBoon(charGuid, cellKey)
--   HD.LootGen.StockMerchant(merchantGuid, cellKeyOrNil)
--   HD.LootGen.GiveDrops(drops, holderGuid)   -- add a Roll() result to an inventory
--   HD.LootGen.StripRunItems(partyGuids)      -- called by RunManager on a party wipe
--
-- Randomness: ONLY through the rng object from HD.Seed.Rng(stream). We only call
-- rng:Float() (and derive ints/weighted picks from it) so behaviour is identical in
-- Tools/lootsim.py, which mirrors this file and parses the data tables below.
--
-- The data tables between the "@sim" markers are parsed by Tools/lootsim.py: keep one
-- entry per line and keep the key=value layout.
-- =============================================================================

HD = HD or {}
HD.LootGen = HD.LootGen or {}
local LootGen = HD.LootGen

LootGen.RarityOrder = { "Common", "Uncommon", "Rare", "VeryRare", "Legendary" }
LootGen.RarityRank = { Common = 1, Uncommon = 2, Rare = 3, VeryRare = 4, Legendary = 5 }

-- Pity / bad-luck protection (gear rolls only)
LootGen.PITY_SOFT = 5   -- after this many non-Rare gear rolls, Rare weight grows
LootGen.PITY_STEP = 4   -- +weight per roll beyond PITY_SOFT
LootGen.PITY_HARD = 10  -- this many non-Rare gear rolls in a row => next gear roll is Rare or better

-- Gold coin template (vanilla LOOT_Gold_A root template, used by many mods).
LootGen.GOLD_TEMPLATE = "1c3c9c74-34a1-4685-989e-410dc080be6f"
-- Optional container template to spawn at chest markers when the prefab has no pre-placed chest.
-- Set by the Map agent / Toolkit build (UUID of a chest RootTemplate). nil => items drop on the ground.
LootGen.CHEST_TEMPLATE = nil
-- Optional explicit RootTemplate UUIDs per stat (filled in after the Toolkit pass). When missing we
-- resolve the stat's RootTemplate through Ext.Stats (inherited from the vanilla `using` parent).
LootGen.TemplateOverrides = {}

-- @sim-items-begin
LootGen.Items = {
    { name="HD_D1_Weapon_ScrapCleaver", kind="Weapon", slot="MainHand", rarity="Common", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_RivetDagger", kind="Weapon", slot="MainHand", rarity="Common", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_CapstalkStaff", kind="Weapon", slot="TwoHand", rarity="Common", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_GravemossBow", kind="Weapon", slot="Ranged", rarity="Common", depth=2, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_Rustfang", kind="Weapon", slot="MainHand", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_FoundryMaul", kind="Weapon", slot="MainHand", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_Slagspitter", kind="Weapon", slot="Ranged", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_Sporecutter", kind="Weapon", slot="MainHand", rarity="Uncommon", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_LanternrootStaff", kind="Weapon", slot="TwoHand", rarity="Uncommon", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_CryptNeedle", kind="Weapon", slot="MainHand", rarity="Uncommon", depth=2, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_Chainbreaker", kind="Weapon", slot="MainHand", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_EmberwrightHammer", kind="Weapon", slot="MainHand", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_BiolumeLongbow", kind="Weapon", slot="Ranged", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Weapon_Rotwhisper", kind="Weapon", slot="MainHand", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D1_Weapon_TheLastLink", kind="Weapon", slot="MainHand", rarity="VeryRare", depth=1, unique=true, pool=false, use="" },
    { name="HD_D2_Weapon_MyceliaHeartwood", kind="Weapon", slot="TwoHand", rarity="VeryRare", depth=2, unique=true, pool=false, use="" },
    { name="HD_D1_Armor_ScrapmailVest", kind="Armor", slot="Breast", rarity="Common", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_SootstainedLeathers", kind="Armor", slot="Breast", rarity="Common", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_RivetedBuckler", kind="Armor", slot="Shield", rarity="Common", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_CapmossBoots", kind="Armor", slot="Boots", rarity="Common", depth=2, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_SlagwalkerBoots", kind="Armor", slot="Boots", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_LinkwardShield", kind="Armor", slot="Shield", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_OxidizedSaintAmulet", kind="Armor", slot="Amulet", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_CogwheelBand", kind="Armor", slot="Ring", rarity="Uncommon", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_LumencapHood", kind="Armor", slot="Helmet", rarity="Uncommon", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_SporeweaveCloak", kind="Armor", slot="Cloak", rarity="Uncommon", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_DrownedChoirRing", kind="Armor", slot="Ring", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_MycelialMantle", kind="Armor", slot="Breast", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_GlowrotGloves", kind="Armor", slot="Gloves", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_SporewardenShield", kind="Armor", slot="Shield", rarity="Rare", depth=2, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_ForgeheartAmulet", kind="Armor", slot="Amulet", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_FoundryWarden_Helm", kind="Armor", slot="Helmet", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_FoundryWarden_Gauntlets", kind="Armor", slot="Gloves", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D1_Armor_FoundryWarden_Cuirass", kind="Armor", slot="Breast", rarity="Rare", depth=1, unique=false, pool=true, use="" },
    { name="HD_D2_Armor_SeedheartAmulet", kind="Armor", slot="Amulet", rarity="VeryRare", depth=2, unique=true, pool=false, use="" },
    { name="HD_D1_Armor_WardensShackle", kind="Armor", slot="Ring", rarity="VeryRare", depth=1, unique=true, pool=false, use="" },
    { name="HD_Potion_FoundryDraught", kind="Consumable", slot="Potion", rarity="Common", depth=1, unique=false, pool=true, use="HD_Shout_Consume_FoundryDraught" },
    { name="HD_Potion_GreaterFoundryDraught", kind="Consumable", slot="Potion", rarity="Uncommon", depth=1, unique=false, pool=true, use="HD_Shout_Consume_GreaterFoundryDraught" },
    { name="HD_Potion_GlowcapTonic", kind="Consumable", slot="Potion", rarity="Uncommon", depth=2, unique=false, pool=true, use="HD_Shout_Consume_GlowcapTonic" },
    { name="HD_Elixir_Ironblood", kind="Consumable", slot="Elixir", rarity="Rare", depth=1, unique=false, pool=true, use="HD_Shout_Consume_Ironblood" },
    { name="HD_Elixir_Sporesight", kind="Consumable", slot="Elixir", rarity="Uncommon", depth=2, unique=false, pool=true, use="HD_Shout_Consume_Sporesight" },
    { name="HD_Scroll_BindingChain", kind="Consumable", slot="Scroll", rarity="Uncommon", depth=1, unique=false, pool=true, use="HD_Target_BindingChain" },
    { name="HD_Scroll_SporeBloom", kind="Consumable", slot="Scroll", rarity="Uncommon", depth=2, unique=false, pool=true, use="HD_Target_SporeBloom" },
    { name="HD_Scroll_LanternWard", kind="Consumable", slot="Scroll", rarity="Common", depth=1, unique=false, pool=true, use="HD_Target_LanternWard" },
    { name="HD_Grenade_SlagFlask", kind="Consumable", slot="Grenade", rarity="Common", depth=1, unique=false, pool=true, use="HD_Projectile_Throw_SlagFlask" },
    { name="HD_Grenade_RustBomb", kind="Consumable", slot="Grenade", rarity="Uncommon", depth=1, unique=false, pool=true, use="HD_Projectile_Throw_RustBomb" },
    { name="HD_Grenade_SporePod", kind="Consumable", slot="Grenade", rarity="Common", depth=2, unique=false, pool=true, use="HD_Projectile_Throw_SporePod" },
    { name="HD_Grenade_GraveSalt", kind="Consumable", slot="Grenade", rarity="Uncommon", depth=2, unique=false, pool=true, use="HD_Projectile_Throw_GraveSalt" },
    { name="HD_Object_HollowShard", kind="Key", slot="KeyItem", rarity="Rare", depth=1, unique=false, pool=false, use="" },
    { name="HD_Object_WardensRustedKey", kind="Key", slot="KeyItem", rarity="Uncommon", depth=1, unique=false, pool=false, use="" },
    { name="HD_Object_SporeheartSeed", kind="Key", slot="KeyItem", rarity="Uncommon", depth=2, unique=false, pool=false, use="" },
    { name="HD_Object_ShrineToken", kind="Key", slot="KeyItem", rarity="Uncommon", depth=1, unique=false, pool=false, use="" },
}
-- @sim-items-end

-- Rarity weights for gear by depth 1..18 (documented in Design/Items.md).
-- @sim-rarity-begin
LootGen.RarityByDepth = {
    [1] = { Common=70, Uncommon=25.0, Rare=5.0, VeryRare=0, Legendary=0 },
    [2] = { Common=66, Uncommon=26.5, Rare=6.5, VeryRare=0, Legendary=0 },
    [3] = { Common=62, Uncommon=28.0, Rare=8.0, VeryRare=0, Legendary=0 },
    [4] = { Common=58, Uncommon=29.5, Rare=9.5, VeryRare=1.2, Legendary=0 },
    [5] = { Common=54, Uncommon=31.0, Rare=11.0, VeryRare=2.4, Legendary=0 },
    [6] = { Common=50, Uncommon=32.5, Rare=12.5, VeryRare=3.6, Legendary=0 },
    [7] = { Common=46, Uncommon=34.0, Rare=14.0, VeryRare=4.8, Legendary=0 },
    [8] = { Common=42, Uncommon=35.5, Rare=15.5, VeryRare=6.0, Legendary=0 },
    [9] = { Common=38, Uncommon=37.0, Rare=17.0, VeryRare=7.2, Legendary=0.6 },
    [10] = { Common=34, Uncommon=38, Rare=18.5, VeryRare=8.4, Legendary=1.2 },
    [11] = { Common=30, Uncommon=38, Rare=20.0, VeryRare=9.6, Legendary=1.8 },
    [12] = { Common=26, Uncommon=38, Rare=21.5, VeryRare=10.8, Legendary=2.4 },
    [13] = { Common=22, Uncommon=38, Rare=23.0, VeryRare=12.0, Legendary=3.0 },
    [14] = { Common=20, Uncommon=38, Rare=24.5, VeryRare=13.2, Legendary=3.6 },
    [15] = { Common=20, Uncommon=38, Rare=26.0, VeryRare=14, Legendary=4.2 },
    [16] = { Common=20, Uncommon=38, Rare=27.5, VeryRare=14, Legendary=4.8 },
    [17] = { Common=20, Uncommon=38, Rare=28, VeryRare=14, Legendary=5.4 },
    [18] = { Common=20, Uncommon=38, Rare=28, VeryRare=14, Legendary=6 },
}
-- @sim-rarity-end

-- Affixes: rolled at runtime, applied to the wielder as Boosts while the item is equipped.
-- slot: Weapon | Armor | Any.  theme: depth whose drops favour it (x1.5).  scale: weight growth per depth.
-- @sim-affix-begin
LootGen.Affixes = {
    { id="Rusted", label="Rusted", pos="prefix", slot="Weapon", boosts="CharacterWeaponDamage(1d4,Acid)", theme=1, minDepth=1, minRarity=1, weight=10, scale=0.00 },
    { id="Slagforged", label="Slagforged", pos="prefix", slot="Weapon", boosts="CharacterWeaponDamage(1d4,Fire)", theme=1, minDepth=1, minRarity=2, weight=8, scale=0.05 },
    { id="Sporeborn", label="Sporeborn", pos="prefix", slot="Any", boosts="Resistance(Poison,Resistant)", theme=2, minDepth=1, minRarity=1, weight=8, scale=0.05 },
    { id="Gravecold", label="Gravecold", pos="prefix", slot="Weapon", boosts="CharacterWeaponDamage(1d4,Cold)", theme=2, minDepth=2, minRarity=2, weight=7, scale=0.08 },
    { id="Riveted", label="Riveted", pos="prefix", slot="Armor", boosts="AC(1)", theme=1, minDepth=1, minRarity=2, weight=5, scale=0.10 },
    { id="Glowing", label="Glowing", pos="prefix", slot="Any", boosts="DarkvisionRangeMin(12)", theme=2, minDepth=1, minRarity=1, weight=8, scale=0.00 },
    { id="Chainbreaker", label="Chainbreaker", pos="prefix", slot="Any", boosts="Advantage(SavingThrow,Strength);StatusImmunity(RESTRAINED)", theme=1, minDepth=1, minRarity=3, weight=4, scale=0.10 },
    { id="OfRust", label="of Rust", pos="suffix", slot="Armor", boosts="Resistance(Acid,Resistant)", theme=1, minDepth=1, minRarity=1, weight=9, scale=0.00 },
    { id="OfTheFoundry", label="of the Foundry", pos="suffix", slot="Any", boosts="Resistance(Fire,Resistant)", theme=1, minDepth=1, minRarity=1, weight=8, scale=0.03 },
    { id="OfCogs", label="of Quickening Cogs", pos="suffix", slot="Any", boosts="Initiative(2)", theme=1, minDepth=1, minRarity=1, weight=9, scale=0.00 },
    { id="OfTheUndercroft", label="of the Undercroft", pos="suffix", slot="Armor", boosts="RollBonus(SavingThrow,1)", theme=2, minDepth=2, minRarity=2, weight=6, scale=0.08 },
    { id="OfMending", label="of Mycelial Mending", pos="suffix", slot="Armor", boosts="IncreaseMaxHP(5)", theme=2, minDepth=1, minRarity=1, weight=8, scale=0.05 },
    { id="OfTheLantern", label="of the Lantern", pos="suffix", slot="Weapon", boosts="RollBonus(Attack,1)", theme=0, minDepth=1, minRarity=3, weight=4, scale=0.12 },
    { id="OfBrawn", label="of Brawn", pos="suffix", slot="Any", boosts="Ability(Strength,1)", theme=0, minDepth=2, minRarity=3, weight=3, scale=0.12 },
    { id="OfIronWill", label="of Iron Will", pos="suffix", slot="Any", boosts="Ability(Wisdom,1)", theme=0, minDepth=2, minRarity=3, weight=3, scale=0.12 },
}
-- @sim-affix-end

-- Chance that an item gets a first affix, by rarity rank (+2% per depth, capped at 95%).
LootGen.AffixChance = { 0.10, 0.35, 0.75, 1.00, 1.00 }

-- Room loot tables. Names match Public/HollowDescent/Stats/Generated/TreasureTable.txt.
-- cm/um/rm = multipliers on Common/Uncommon/Rare(+) weights.  bossUnique = guaranteed depth unique.
-- @sim-tables-begin
LootGen.Tables = {
    HD_TT_D1_Combat = { depth=1, dropChance=0.45, gearMin=1, gearMax=1, consChance=0.50, consCount=1, goldMin=5, goldMax=20, cm=1.0, um=1.0, rm=1.0, bossUnique=0, shards=0, tokenChance=0.00 },
    HD_TT_D1_Elite = { depth=1, dropChance=1.00, gearMin=1, gearMax=2, consChance=1.00, consCount=1, goldMin=20, goldMax=50, cm=0.4, um=1.5, rm=2.5, bossUnique=0, shards=0, tokenChance=0.00 },
    HD_TT_D1_Treasure = { depth=1, dropChance=1.00, gearMin=2, gearMax=3, consChance=1.00, consCount=1, goldMin=30, goldMax=80, cm=1.0, um=1.3, rm=2.0, bossUnique=0, shards=0, tokenChance=0.25 },
    HD_TT_D1_Boss = { depth=1, dropChance=1.00, gearMin=2, gearMax=2, consChance=1.00, consCount=2, goldMin=100, goldMax=160, cm=0.0, um=0.0, rm=1.0, bossUnique=1, shards=1, tokenChance=0.00 },
    HD_TT_D2_Combat = { depth=2, dropChance=0.50, gearMin=1, gearMax=1, consChance=0.50, consCount=1, goldMin=10, goldMax=30, cm=1.0, um=1.0, rm=1.0, bossUnique=0, shards=0, tokenChance=0.00 },
    HD_TT_D2_Elite = { depth=2, dropChance=1.00, gearMin=1, gearMax=2, consChance=1.00, consCount=1, goldMin=30, goldMax=70, cm=0.4, um=1.5, rm=2.5, bossUnique=0, shards=0, tokenChance=0.00 },
    HD_TT_D2_Treasure = { depth=2, dropChance=1.00, gearMin=2, gearMax=3, consChance=1.00, consCount=1, goldMin=50, goldMax=120, cm=1.0, um=1.3, rm=2.0, bossUnique=0, shards=0, tokenChance=0.25 },
    HD_TT_D2_Boss = { depth=2, dropChance=1.00, gearMin=2, gearMax=2, consChance=1.00, consCount=2, goldMin=150, goldMax=220, cm=0.0, um=0.0, rm=1.0, bossUnique=1, shards=2, tokenChance=0.00 },
    HD_TT_Merchant_Hub = { depth=2, dropChance=1.00, gearMin=2, gearMax=2, consChance=1.00, consCount=4, goldMin=0, goldMax=0, cm=0.0, um=3.0, rm=1.0, bossUnique=0, shards=0, tokenChance=1.00 },
}
-- @sim-tables-end

-- Fixed merchant stock (always present on the Lantern Stair, in addition to HD_TT_Merchant_Hub rolls).
LootGen.MerchantFixed = {
    { stat = "HD_Potion_FoundryDraught", count = 3 },
    { stat = "HD_Scroll_LanternWard", count = 1 },
}

-- Shrine boons (statuses in HD_Statuses_Items.txt).
LootGen.ShrineBoons = { "HD_Status_ShrineBoon_Ember", "HD_Status_ShrineBoon_Iron", "HD_Status_ShrineBoon_Moss", "HD_Status_ShrineBoon_Cog" }

-- Room type -> table suffix
LootGen.RoomTables = { combat = "Combat", elite = "Elite", treasure = "Treasure", boss = "Boss" }

-- =============================================================================
-- Internal helpers
-- =============================================================================
local function log(fmt, ...)
    local msg = "[HD.LootGen] " .. string.format(fmt, ...)
    if Ext and Ext.Utils and Ext.Utils.Print then Ext.Utils.Print(msg) else print(msg) end
end

local function getRng(rng, stream)
    if rng then return rng end
    assert(HD.Seed and HD.Seed.Rng, "HD.LootGen needs HD.Seed.Rng (Core.lua) to be loaded")
    return HD.Seed.Rng(stream or "loot")
end

-- Integer in [a,b] derived from rng:Float() (mirrored exactly by lootsim.py).
local function randInt(rng, a, b)
    if b <= a then return a end
    local v = a + math.floor(rng:Float() * (b - a + 1))
    if v > b then v = b end
    return v
end

local function chance(rng, p)
    if p >= 1 then rng:Float() return true end -- always consume one draw to keep streams aligned
    return rng:Float() < p
end

-- list = { {value, weight}, ... } ; deterministic order required.
local function pickWeighted(rng, list)
    local total = 0
    for _, e in ipairs(list) do total = total + math.max(0, e[2]) end
    local roll = rng:Float() * total
    if total <= 0 then return nil end
    local acc = 0
    for _, e in ipairs(list) do
        acc = acc + math.max(0, e[2])
        if roll < acc then return e[1] end
    end
    return list[#list][1]
end

local function sortedKeys(t)
    local keys = {}
    for k in pairs(t or {}) do keys[#keys + 1] = k end
    table.sort(keys)
    return keys
end

local ItemsByName = {}
for _, it in ipairs(LootGen.Items) do ItemsByName[it.name] = it end
LootGen.ItemsByName = ItemsByName

function LootGen.GetItem(name) return ItemsByName[name] end

-- =============================================================================
-- Persistent per-run state (pity counters, affixed items, pending drops)
-- =============================================================================
local function state()
    local pv = (type(PersistentVars) == "table") and PersistentVars or nil
    local root = pv or LootGen
    root.HD_Loot = root.HD_Loot or {}
    local s = root.HD_Loot
    s.sinceRare = s.sinceRare or 0
    s.affixed = s.affixed or {}        -- itemGuid -> { stat=, affixes={ids} }
    s.pending = s.pending or {}        -- cellKey -> { drops = {...} }
    s.boons = s.boons or {}            -- cellKey -> status name
    s.merchant = s.merchant or {}      -- cellKey -> drops
    return s
end
LootGen.State = state

function LootGen.ResetRun()
    local s = state()
    s.sinceRare = 0
    s.pending, s.boons, s.merchant = {}, {}, {}
end

-- =============================================================================
-- Rolling
-- =============================================================================
function LootGen.RarityWeights(depth)
    local d = math.max(1, math.min(18, depth or 1))
    return LootGen.RarityByDepth[d]
end

-- Rolls a rarity for one gear item, applying table multipliers and pity.
function LootGen.RollRarity(depth, tbl, rng)
    local s = state()
    local base = LootGen.RarityWeights(depth)
    local mult = { Common = tbl.cm, Uncommon = tbl.um, Rare = tbl.rm, VeryRare = tbl.rm, Legendary = tbl.rm }
    local list = {}
    local forced = s.sinceRare >= LootGen.PITY_HARD
    for _, r in ipairs(LootGen.RarityOrder) do
        local w = base[r] * mult[r]
        if r == "Rare" and s.sinceRare >= LootGen.PITY_SOFT then
            w = w + (s.sinceRare - LootGen.PITY_SOFT + 1) * LootGen.PITY_STEP
        end
        if forced and LootGen.RarityRank[r] < 3 then w = 0 end
        list[#list + 1] = { r, w }
    end
    local rarity = pickWeighted(rng, list) or "Common"
    if LootGen.RarityRank[rarity] >= 3 then s.sinceRare = 0 else s.sinceRare = s.sinceRare + 1 end
    return rarity
end

local function gearPool(depth, rarity)
    local pool = {}
    for _, it in ipairs(LootGen.Items) do
        if it.pool and (it.kind == "Weapon" or it.kind == "Armor") and it.rarity == rarity and it.depth <= depth then
            pool[#pool + 1] = { it, (it.depth == math.min(depth, 2)) and 2 or 1 }
        end
    end
    return pool
end

local function consumablePool(depth)
    local pool = {}
    for _, it in ipairs(LootGen.Items) do
        if it.pool and it.kind == "Consumable" and it.depth <= depth then
            pool[#pool + 1] = { it, (it.rarity == "Common") and 3 or 1 }
        end
    end
    return pool
end

function LootGen.AffixWeight(a, depth)
    local w = a.weight * (1 + a.scale * (depth - a.minDepth))
    if a.theme == math.min(depth, 2) then w = w * 1.5 end
    return w
end

-- Returns a list of affix ids (0..2) for an item.
function LootGen.RollAffixes(item, rarity, depth, rng, bonus)
    local rank = LootGen.RarityRank[rarity] or 1
    local p1 = LootGen.AffixChance[rank] + 0.02 * (depth - 1)
    if rank < 4 then p1 = math.min(p1, 0.95) end
    local count = 0
    if chance(rng, p1) then
        count = 1
        local p2 = math.min(0.6, 0.10 + 0.03 * depth) + ((rank >= 3) and 0.15 or 0)
        if rank >= 2 and chance(rng, p2) then count = 2 end
    end
    count = math.min(2, count + (bonus or 0))
    local chosen, usedPos = {}, {}
    for _ = 1, count do
        local cands = {}
        for _, a in ipairs(LootGen.Affixes) do
            if not usedPos[a.pos] and depth >= a.minDepth and rank >= a.minRarity
                and (a.slot == "Any" or a.slot == item.kind) then
                cands[#cands + 1] = { a, LootGen.AffixWeight(a, depth) }
            end
        end
        local a = pickWeighted(rng, cands)
        if not a then break end
        usedPos[a.pos] = true
        chosen[#chosen + 1] = a.id
    end
    return chosen
end

local AffixById = {}
for _, a in ipairs(LootGen.Affixes) do AffixById[a.id] = a end
LootGen.AffixById = AffixById

function LootGen.AffixedName(stat, affixIds)
    local base = stat
    local pre, suf = "", ""
    for _, id in ipairs(affixIds or {}) do
        local a = AffixById[id]
        if a and a.pos == "prefix" then pre = a.label .. " " end
        if a and a.pos == "suffix" then suf = " " .. a.label end
    end
    return pre .. base .. suf
end

-- One gear drop. Empty pools (e.g. VeryRare at Depth 1-2: those only come from bosses) downgrade
-- to the next tier that has items and grant +1 affix per tier lost ("empowered").
function LootGen.RollGear(depth, tbl, rng)
    local rarity = LootGen.RollRarity(depth, tbl, rng)
    local rank, empower = LootGen.RarityRank[rarity], 0
    local pool = gearPool(depth, rarity)
    while #pool == 0 and rank > 1 do
        rank = rank - 1
        empower = empower + 1
        rarity = LootGen.RarityOrder[rank]
        pool = gearPool(depth, rarity)
    end
    local it = pickWeighted(rng, pool)
    if not it then return nil end
    local affixes = LootGen.RollAffixes(it, rarity, depth, rng, empower)
    return { stat = it.name, kind = it.kind, rarity = rarity, affixes = affixes, count = 1 }
end

function LootGen.ResolveTable(tableName, depth)
    local tbl = LootGen.Tables[tableName]
    if tbl then return tbl, 1.0 end
    -- Future depths: reuse the deepest authored table of the same room type, scaling gold.
    local suffix = tableName:match("^HD_TT_D%d+_(%a+)$")
    if suffix then
        local fallback = LootGen.Tables["HD_TT_D2_" .. suffix]
        if fallback then return fallback, math.max(1, depth) / fallback.depth end
    end
    return nil, 1.0
end

-- Roll a loot table. Returns a list of drops:
--   { stat=, kind=, rarity=, affixes={ids}, count= }   or   { gold = n }
function LootGen.Roll(tableName, depth, rng)
    rng = getRng(rng, "loot")
    depth = depth or 1
    local tbl, goldScale = LootGen.ResolveTable(tableName, depth)
    local drops = {}
    if not tbl then
        log("unknown loot table %s", tostring(tableName))
        return drops
    end
    if tbl.bossUnique == 1 then
        for _, it in ipairs(LootGen.Items) do
            if it.unique and it.depth == tbl.depth and (it.kind == "Weapon" or it.kind == "Armor") then
                -- each boss drops its signature weapon; its unique jewellery is a 50% bonus
                if it.kind == "Weapon" or chance(rng, 0.5) then
                    drops[#drops + 1] = { stat = it.name, kind = it.kind, rarity = it.rarity, affixes = {}, count = 1 }
                end
            end
        end
    end
    if chance(rng, tbl.dropChance) then
        local n = randInt(rng, tbl.gearMin, tbl.gearMax)
        for _ = 1, n do
            local d = LootGen.RollGear(depth, tbl, rng)
            if d then drops[#drops + 1] = d end
        end
    end
    for _ = 1, tbl.consCount do
        if chance(rng, tbl.consChance) then
            local it = pickWeighted(rng, consumablePool(depth))
            if it then drops[#drops + 1] = { stat = it.name, kind = it.kind, rarity = it.rarity, affixes = {}, count = 1 } end
        end
    end
    if tbl.shards > 0 then
        drops[#drops + 1] = { stat = "HD_Object_HollowShard", kind = "Key", rarity = "Rare", affixes = {}, count = tbl.shards }
    end
    if tbl.tokenChance > 0 and chance(rng, tbl.tokenChance) then
        drops[#drops + 1] = { stat = "HD_Object_ShrineToken", kind = "Key", rarity = "Uncommon", affixes = {}, count = 1 }
    end
    if tbl.goldMax > 0 then
        drops[#drops + 1] = { gold = math.floor(randInt(rng, tbl.goldMin, tbl.goldMax) * goldScale) }
    end
    return drops
end

-- =============================================================================
-- Spawning (Osiris through Script Extender)
-- =============================================================================
function LootGen.TemplateFor(stat)
    if LootGen.TemplateOverrides[stat] then return LootGen.TemplateOverrides[stat] end
    if Ext and Ext.Stats and Ext.Stats.Get then
        local ok, s = pcall(Ext.Stats.Get, stat)
        if ok and s and s.RootTemplate and s.RootTemplate ~= "" then return s.RootTemplate end
    end
    return nil
end

local function remember(itemGuid, drop)
    if itemGuid and drop.affixes and #drop.affixes > 0 then
        state().affixed[itemGuid] = { stat = drop.stat, affixes = drop.affixes,
                                      name = LootGen.AffixedName(drop.stat, drop.affixes) }
    end
end

-- Add drops into an inventory (chest, corpse, merchant, character).
function LootGen.GiveDrops(drops, holder)
    if not (Osi and holder) then return end
    for _, d in ipairs(drops) do
        if d.gold then
            if d.gold > 0 then Osi.TemplateAddTo(LootGen.GOLD_TEMPLATE, holder, d.gold, 0) end
        else
            local tpl = LootGen.TemplateFor(d.stat)
            if not tpl then
                log("no RootTemplate for %s (create it in the Toolkit)", d.stat)
            elseif d.affixes and #d.affixes > 0 then
                -- Affixed items must be distinct instances: spawn next to the holder, then move in.
                local x, y, z = Osi.GetPosition(holder)
                local guid = Osi.CreateAt(tpl, x or 0, y or 0, z or 0, 0, 0, "")
                if guid then
                    remember(guid, d)
                    Osi.ToInventory(guid, holder, 1, 0, 1)
                end
            else
                Osi.TemplateAddTo(tpl, holder, d.count or 1, 0)
            end
        end
    end
end

-- Drop items at a world position (no container available).
function LootGen.DropAt(drops, x, y, z)
    if not Osi then return end
    for i, d in ipairs(drops) do
        local ox, oz = (i % 3) * 0.6 - 0.6, math.floor(i / 3) * 0.6
        if d.gold then
            if d.gold > 0 then
                local g = Osi.CreateAt(LootGen.GOLD_TEMPLATE, x + ox, y, z + oz, 0, 1, "")
                if g and Osi.SetStackAmount then Osi.SetStackAmount(g, d.gold) end
            end
        else
            local tpl = LootGen.TemplateFor(d.stat)
            if tpl then
                for _ = 1, (d.count or 1) do
                    local guid = Osi.CreateAt(tpl, x + ox, y, z + oz, 0, 1, "")
                    remember(guid, d)
                end
            end
        end
    end
end

local function markerPos(m)
    if type(m) ~= "table" then return nil end
    if m.x then return m.x, m.y or 0, m.z or 0 end
    if m.pos then return m.pos[1] or m.pos.x, m.pos[2] or m.pos.y, m.pos[3] or m.pos.z end
    if m[1] then return m[1], m[2], m[3] end
    return nil
end

local function chestMarkers(cellKey, cell)
    if HD.MapBuilder and HD.MapBuilder.GetMarkers then
        local ok, list = pcall(HD.MapBuilder.GetMarkers, cellKey, "chest")
        if ok and type(list) == "table" and #list > 0 then return list end
    end
    if cell and type(cell.markers) == "table" then
        if type(cell.markers.chest) == "table" then
            return cell.markers.chest[1] and cell.markers.chest or { cell.markers.chest }
        end
        local out = {}
        for _, m in ipairs(cell.markers) do
            if type(m) == "table" and (m.kind == "chest" or m.type == "chest") then out[#out + 1] = m end
        end
        return out
    end
    return {}
end

local function placeChest(drops, marker)
    if not Osi then return end
    if marker.guid then -- chest pre-placed in the prefab
        LootGen.GiveDrops(drops, marker.guid)
        return
    end
    local x, y, z = markerPos(marker)
    if not x then return end
    if LootGen.CHEST_TEMPLATE then
        local chest = Osi.CreateAt(LootGen.CHEST_TEMPLATE, x, y, z, 0, 1, "")
        if chest then LootGen.GiveDrops(drops, chest) return end
    end
    LootGen.DropAt(drops, x, y, z)
end

local function cellCenter(layout, cell)
    local size = layout.cellSize or 20
    local ox = layout.origin and (layout.origin.x or layout.origin[1]) or 0
    local oy = layout.origin and (layout.origin.y or layout.origin[2]) or 0
    local oz = layout.origin and (layout.origin.z or layout.origin[3]) or 0
    return ox + (cell.x + 0.5) * size, oy, oz + (cell.y + 0.5) * size
end

-- =============================================================================
-- Populate
-- =============================================================================
function LootGen.Populate(layout, depth, rng)
    rng = getRng(rng, "loot")
    depth = depth or (layout and layout.depth) or 1
    if depth == 1 then LootGen.ResetRun() end
    local s = state()
    s.pending, s.boons, s.merchant = {}, {}, {}
    LootGen.CurrentLayout = layout
    local d = math.min(depth, 2)
    local summary = { chests = 0, pendingCells = 0, items = 0 }
    -- Sorted iteration: pairs() order is not deterministic, the seed must reproduce the same loot.
    for _, key in ipairs(sortedKeys(layout and layout.cells)) do
        local cell = layout.cells[key]
        local suffix = LootGen.RoomTables[cell.type]
        if cell.type == "treasure" then
            local markers = chestMarkers(key, cell)
            if #markers == 0 then
                local x, y, z = cellCenter(layout, cell)
                markers = { { x = x, y = y, z = z } }
            end
            for i, m in ipairs(markers) do
                -- first chest uses the treasure table, extra chests in the same room roll combat-grade loot
                local tname = (i == 1) and ("HD_TT_D" .. d .. "_Treasure") or ("HD_TT_D" .. d .. "_Combat")
                local drops = LootGen.Roll(tname, depth, rng)
                placeChest(drops, m)
                summary.chests = summary.chests + 1
                summary.items = summary.items + #drops
            end
        elseif suffix then
            -- enemy drops: rolled now (deterministic), handed out as enemies in the cell die
            local drops = LootGen.Roll("HD_TT_D" .. d .. "_" .. suffix, depth, rng)
            if cell.type == "boss" then
                local keyItem = (d == 1) and "HD_Object_SporeheartSeed" or nil -- D1 boss drops the key to D2's grove
                if keyItem then drops[#drops + 1] = { stat = keyItem, kind = "Key", rarity = "Uncommon", affixes = {}, count = 1 } end
            end
            s.pending[key] = { drops = drops }
            summary.pendingCells = summary.pendingCells + 1
            summary.items = summary.items + #drops
        elseif cell.type == "shrine" then
            s.boons[key] = LootGen.ShrineBoons[randInt(rng, 1, #LootGen.ShrineBoons)]
        elseif cell.type == "merchant" then
            s.merchant[key] = LootGen.Roll("HD_TT_Merchant_Hub", depth, rng)
        end
    end
    -- The Warden's key is carried by one elite of Depth 1 (it opens the boss gate).
    if d == 1 then
        local elites = {}
        for _, key in ipairs(sortedKeys(s.pending)) do
            if layout.cells[key].type == "elite" then elites[#elites + 1] = key end
        end
        local key = (#elites > 0) and elites[randInt(rng, 1, #elites)] or nil
        if key then
            table.insert(s.pending[key].drops, 1, { stat = "HD_Object_WardensRustedKey", kind = "Key", rarity = "Uncommon", affixes = {}, count = 1 })
        end
    end
    log("Depth %d populated: %d chests, %d enemy cells with drops, %d drop entries", depth, summary.chests, summary.pendingCells, summary.items)
    return summary
end

-- =============================================================================
-- Runtime hooks
-- =============================================================================
local function cellKeyOf(guid)
    if HD.EncounterGen and HD.EncounterGen.GetCellOf then
        local ok, key = pcall(HD.EncounterGen.GetCellOf, guid)
        if ok and key then return key end
    end
    local layout = LootGen.CurrentLayout
    if not (layout and Osi) then return nil end
    local x, _, z = Osi.GetPosition(guid)
    if not x then return nil end
    local size = layout.cellSize or 20
    local ox = layout.origin and (layout.origin.x or layout.origin[1]) or 0
    local oz = layout.origin and (layout.origin.z or layout.origin[3]) or 0
    return string.format("%d,%d", math.floor((x - ox) / size), math.floor((z - oz) / size))
end

-- Each enemy death in a cell receives one pending drop (gold goes with the first death).
function LootGen.OnEnemyDied(guid)
    local key = cellKeyOf(guid)
    local p = key and state().pending[key]
    if not p or #p.drops == 0 then return end
    local give = {}
    for i = #p.drops, 1, -1 do
        if p.drops[i].gold then give[#give + 1] = table.remove(p.drops, i) end
    end
    if #p.drops > 0 then give[#give + 1] = table.remove(p.drops, 1) end
    local cleared = HD.EncounterGen and HD.EncounterGen.IsCellCleared and HD.EncounterGen.IsCellCleared(key)
    if cleared then
        for _, d in ipairs(p.drops) do give[#give + 1] = d end
        p.drops = {}
    end
    LootGen.GiveDrops(give, guid)
end

function LootGen.OnCellCleared(cellKey, x, y, z)
    local p = state().pending[cellKey]
    if p and #p.drops > 0 then
        LootGen.DropAt(p.drops, x, y, z)
        p.drops = {}
    end
end

function LootGen.GrantShrineBoon(charGuid, cellKey)
    local boon = cellKey and state().boons[cellKey]
    if not boon then boon = LootGen.ShrineBoons[randInt(getRng(nil, "shrine"), 1, #LootGen.ShrineBoons)] end
    if Osi then Osi.ApplyStatus(charGuid, boon, -1, 1, charGuid) end
    return boon
end

function LootGen.StockMerchant(merchantGuid, cellKey)
    local drops = cellKey and state().merchant[cellKey] or LootGen.Roll("HD_TT_Merchant_Hub", 2, getRng(nil, "merchant"))
    local all = {}
    for _, f in ipairs(LootGen.MerchantFixed) do
        all[#all + 1] = { stat = f.stat, kind = "Consumable", affixes = {}, count = f.count }
    end
    for _, d in ipairs(drops) do if not d.gold then all[#all + 1] = d end end
    LootGen.GiveDrops(all, merchantGuid)
end

-- Roguelike reset: remove every run item (HD_ items from LootGen.Items) from the party.
-- Hollow Shards are kept unless keepShards == false (Progression banks/converts them).
function LootGen.StripRunItems(party, keepShards)
    if not Osi then return 0 end
    local removed = 0
    local s = state()
    for guid in pairs(s.affixed) do
        if Osi.RequestDelete then pcall(Osi.RequestDelete, guid) end
        removed = removed + 1
    end
    s.affixed = {}
    for _, char in ipairs(party or {}) do
        for _, it in ipairs(LootGen.Items) do
            if not (it.name == "HD_Object_HollowShard" and keepShards ~= false) then
                local tpl = LootGen.TemplateFor(it.name)
                local n = tpl and Osi.TemplateIsInInventory(tpl, char) or 0
                if n and n > 0 then
                    Osi.TemplateRemoveFrom(tpl, char, n)
                    removed = removed + n
                end
            end
        end
    end
    LootGen.ResetRun()
    return removed
end

local function affixBoosts(id)
    local a = AffixById[id]
    return a and a.boosts or nil
end

function LootGen.OnEquipped(item, character)
    local rec = state().affixed[item]
    if not (rec and Osi) then return end
    for _, id in ipairs(rec.affixes) do
        local b = affixBoosts(id)
        if b then Osi.AddBoosts(character, b, "HD_Affix_" .. id, item) end
    end
end

function LootGen.OnUnequipped(item, character)
    local rec = state().affixed[item]
    if not (rec and Osi) then return end
    for _, id in ipairs(rec.affixes) do
        local b = affixBoosts(id)
        if b then Osi.RemoveBoosts(character, b, 0, "HD_Affix_" .. id, item) end
    end
end

function LootGen.RegisterListeners()
    if LootGen._listening or not (Ext and Ext.Osiris and Ext.Osiris.RegisterListener) then return end
    LootGen._listening = true
    Ext.Osiris.RegisterListener("Died", 1, "after", function(guid)
        if Osi.IsPartyMember(guid, 1) == 1 then return end
        LootGen.OnEnemyDied(guid)
    end)
    Ext.Osiris.RegisterListener("Equipped", 2, "after", LootGen.OnEquipped)
    Ext.Osiris.RegisterListener("Unequipped", 2, "after", LootGen.OnUnequipped)
end

if Ext and Ext.Events and Ext.Events.SessionLoaded then
    Ext.Events.SessionLoaded:Subscribe(LootGen.RegisterListeners)
end

return LootGen
