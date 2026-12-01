#!/usr/bin/env python3
"""lootsim.py - The Hollow Descent loot simulator and cross-file validator (Items agent).

Simulation mirrors Mods/HollowDescent/ScriptExtender/Lua/Server/LootGen.lua. It parses the Lua data tables
(items, rarity-by-depth, affixes, room tables, pity constants), so there is no second copy of the numbers.

Validator checks:
  * every HD_ name referenced in the Items stats files (spells/statuses/passives/items) is defined
  * every I_<stat> / T_<table> in TreasureTable.txt exists; required tables are present
  * every item/stat name used in LootGen.lua exists in stats, Lua rarities match stats Rarity
  * every pool item in stats appears in the Lua mirror table and vice versa
  * localization handles referenced by stats exist in fragments/Items.xml and are well-formed
  * TreasureTable room weights match the Lua RarityByDepth rows
  * item count targets (>=45 total, >=14 weapons, >=14 armour)

Examples:
  python3 Tools/lootsim.py                 # validate + simulate 10,000 runs
  python3 Tools/lootsim.py --validate      # validator only (exit code 1 on failure)
  python3 Tools/lootsim.py --simulate --runs 50000 --seed 7
"""
import argparse
import glob
import math
import os
import random
import re
import sys
from collections import Counter, defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
DATA_DIR = os.path.join(ROOT, "Public/HollowDescent/Stats/Generated/Data")
TT_FILE = os.path.join(ROOT, "Public/HollowDescent/Stats/Generated/TreasureTable.txt")
LUA_FILE = os.path.join(ROOT, "Mods/HollowDescent/ScriptExtender/Lua/Server/LootGen.lua")
LOCA_DIR = os.path.join(ROOT, "Mods/HollowDescent/Localization/English")
ITEMS_LOCA = os.path.join(LOCA_DIR, "fragments/Items.xml")
ITEM_FILES = ["HD_Items_Weapons.txt", "HD_Items_Armor.txt", "HD_Items_Consumables.txt",
              "HD_Spells_Items.txt", "HD_Statuses_Items.txt", "HD_Passives_Items.txt"]
RARITIES = ["Common", "Uncommon", "Rare", "VeryRare", "Legendary"]
RANK = {r: i + 1 for i, r in enumerate(RARITIES)}
REQUIRED_TABLES = ["HD_TT_D1_Combat", "HD_TT_D1_Elite", "HD_TT_D1_Treasure", "HD_TT_D1_Boss",
                   "HD_TT_D2_Combat", "HD_TT_D2_Elite", "HD_TT_D2_Treasure", "HD_TT_D2_Boss", "HD_TT_Merchant_Hub"]
# Default room mix per Depth (typical layouts from the Map agent's generator; override with --rooms).
DEFAULT_ROOMS = {1: "combat=8,elite=2,treasure=3,boss=1,merchant=0",
                 2: "combat=10,elite=3,treasure=4,boss=1,merchant=1"}


# ----------------------------------------------------------------------------- parsing
def parse_stats(paths):
    """Returns {name: {"type":..., "using":..., "data":{k:v}, "file":...}}"""
    entries = {}
    for path in paths:
        cur = None
        with open(path, encoding="utf-8") as f:
            for ln, line in enumerate(f, 1):
                line = line.strip()
                if not line or line.startswith("//"):
                    continue
                m = re.match(r'new entry "([^"]+)"$', line)
                if m:
                    cur = m.group(1)
                    prev = entries.get(cur)
                    entries[cur] = {"type": None, "using": None, "data": {}, "file": os.path.basename(path), "line": ln}
                    if prev:
                        entries[cur]["dup"] = prev["file"]
                        prev_owned = prev["file"] in ITEM_FILES
                        if prev_owned:
                            entries[cur]["file"] = prev["file"]
                    continue
                m = re.match(r'type "([^"]+)"$', line)
                if m and cur:
                    entries[cur]["type"] = m.group(1)
                    continue
                m = re.match(r'using "([^"]+)"$', line)
                if m and cur:
                    entries[cur]["using"] = m.group(1)
                    continue
                m = re.match(r'data "([^"]+)" "(.*)"$', line)
                if m and cur:
                    entries[cur]["data"][m.group(1)] = m.group(2)
                    continue
                raise ValueError(f"{path}:{ln}: unrecognised stats line: {line}")
    return entries


def parse_treasure(path):
    tables = {}
    cur = None
    with open(path, encoding="utf-8") as f:
        for ln, line in enumerate(f, 1):
            line = line.strip()
            if not line or line.startswith("//"):
                continue
            m = re.match(r'new treasuretable "([^"]+)"$', line)
            if m:
                cur = m.group(1)
                tables[cur] = []
                continue
            if line == "CanMerge 1":
                continue
            m = re.match(r'new subtable "([^"]+)"$', line)
            if m:
                tables[cur].append({"spec": m.group(1), "rows": []})
                continue
            m = re.match(r'object category "([^"]+)",(\d+)((?:,\d+){7})$', line)
            if m:
                tables[cur][-1]["rows"].append((m.group(1), int(m.group(2))))
                continue
            raise ValueError(f"{path}:{ln}: unrecognised treasure line: {line}")
    return tables


def lua_value(v):
    if v.startswith('"'):
        return v[1:-1]
    if v in ("true", "false"):
        return v == "true"
    return float(v) if "." in v else int(v)


KV = re.compile(r'(\w+)\s*=\s*("[^"]*"|-?[\d.]+|true|false)')


def lua_section(src, tag):
    m = re.search(rf"-- @sim-{tag}-begin(.*?)-- @sim-{tag}-end", src, re.S)
    if not m:
        raise ValueError(f"LootGen.lua: missing @sim-{tag} section")
    return m.group(1)


def parse_lua(path):
    src = open(path, encoding="utf-8").read()
    items = [{k: lua_value(v) for k, v in KV.findall(line)}
             for line in lua_section(src, "items").splitlines() if "name=" in line]
    rarity = {}
    for line in lua_section(src, "rarity").splitlines():
        m = re.match(r"\s*\[(\d+)\]\s*=\s*\{(.*)\}", line)
        if m:
            rarity[int(m.group(1))] = {k: float(v) for k, v in KV.findall(m.group(2))}
    affixes = [{k: lua_value(v) for k, v in KV.findall(line)}
               for line in lua_section(src, "affix").splitlines() if "id=" in line]
    tables = {}
    for line in lua_section(src, "tables").splitlines():
        m = re.match(r"\s*(HD_TT_\w+)\s*=\s*\{(.*)\}", line)
        if m:
            tables[m.group(1)] = {k: lua_value(v) for k, v in KV.findall(m.group(2))}
    consts = {k: int(v) for k, v in re.findall(r"LootGen\.(PITY_\w+)\s*=\s*(\d+)", src)}
    chance = [float(x) for x in re.search(r"LootGen\.AffixChance\s*=\s*\{([^}]*)\}", src).group(1).split(",")]
    strings = set(re.findall(r'"(HD_[A-Za-z0-9_]+)"', src))
    return dict(items=items, rarity=rarity, affixes=affixes, tables=tables, consts=consts,
                affix_chance=chance, strings=strings, src=src)


# ----------------------------------------------------------------------------- validator
def validate(verbose=True):
    errors, notes = [], []
    all_stats_files = sorted(glob.glob(os.path.join(DATA_DIR, "*.txt")))
    stats = parse_stats(all_stats_files)
    own = {n: e for n, e in stats.items() if e["file"] in ITEM_FILES}
    for f in ITEM_FILES:
        if not os.path.exists(os.path.join(DATA_DIR, f)):
            errors.append(f"missing stats file {f}")
    for n, e in own.items():
        if e.get("dup"):
            errors.append(f"duplicate entry {n} (defined again in another stats file)")
        if not n.startswith("HD_"):
            errors.append(f"{n}: name must start with HD_")
        if not e["type"]:
            errors.append(f"{n}: missing type")
    defined = set(stats)
    # HD_ references inside data values
    for n, e in own.items():
        for k, v in e["data"].items():
            if k == "StackId":
                continue  # stack ids are free-form group names, not references
            if v.count("(") != v.count(")"):
                errors.append(f"{n}.{k}: unbalanced parentheses: {v}")
            for ref in re.findall(r"\bHD_[A-Za-z0-9_]+", v):
                if ref not in defined:
                    errors.append(f"{n}.{k}: references undefined {ref}")
    # spells referenced from consumable template comments
    for f in ITEM_FILES[:3]:
        for ref in re.findall(r"UseSpell (HD_\w+)", open(os.path.join(DATA_DIR, f)).read()):
            if ref not in defined:
                errors.append(f"{f}: OnUse spell {ref} undefined")
    items = {n: e for n, e in own.items() if e["type"] in ("Weapon", "Armor", "Object")}
    # treasure tables
    tt = parse_treasure(TT_FILE)
    for req in REQUIRED_TABLES:
        if req not in tt:
            errors.append(f"TreasureTable: required table {req} missing")
    for t, subs in tt.items():
        if not t.startswith("HD_TT_"):
            errors.append(f"TreasureTable: {t} must start with HD_TT_")
        for s in subs:
            if not re.match(r"^(-1|\d+,\d+(;\d+,\d+)*)$", s["spec"]):
                errors.append(f"TreasureTable {t}: bad subtable spec {s['spec']}")
            for cat, w in s["rows"]:
                if cat.startswith("I_"):
                    if cat[2:] not in items:
                        errors.append(f"TreasureTable {t}: item {cat} not defined in item stats")
                elif cat.startswith("T_"):
                    if cat[2:] not in tt:
                        errors.append(f"TreasureTable {t}: sub-table {cat} not defined")
                elif cat != "Gold":
                    errors.append(f"TreasureTable {t}: unknown category {cat}")
    # Lua mirror
    lua = parse_lua(LUA_FILE)
    lua_names = {i["name"] for i in lua["items"]}
    for i in lua["items"]:
        e = items.get(i["name"])
        if not e:
            errors.append(f"LootGen.lua: item {i['name']} not defined in stats")
            continue
        srar = e["data"].get("Rarity", "Common")
        if srar != i["rarity"] and not (i["kind"] == "Key"):
            errors.append(f"LootGen.lua: {i['name']} rarity {i['rarity']} != stats {srar}")
        if i.get("use") and i["use"] not in defined:
            errors.append(f"LootGen.lua: {i['name']} use-spell {i['use']} undefined")
        if bool(i["unique"]) != (e["data"].get("Unique") == "1") and i["kind"] != "Key":
            errors.append(f"LootGen.lua: {i['name']} unique flag mismatch with stats")
    for n in items:
        if n not in lua_names:
            errors.append(f"LootGen.lua: stats item {n} missing from LootGen.Items mirror")
    for s in lua["strings"]:
        if re.match(r"^HD_TT_D\d*_?$", s):
            continue  # prefix of a dynamically built table name ("HD_TT_D" .. depth .. "_Combat")
        if s.startswith("HD_TT_"):
            if s not in tt:
                errors.append(f"LootGen.lua: table {s} not in TreasureTable.txt")
        elif s.startswith("HD_Affix_"):
            continue
        elif s not in defined:
            errors.append(f"LootGen.lua: references undefined stat {s}")
    for t in lua["tables"]:
        if t not in tt:
            errors.append(f"LootGen.lua: Tables.{t} has no TreasureTable.txt counterpart")
    for b in re.findall(r'"(HD_Status_ShrineBoon_\w+)"', lua["src"]):
        if stats.get(b, {}).get("type") != "StatusData":
            errors.append(f"LootGen.lua: shrine boon {b} is not a StatusData")
    if sorted(lua["rarity"]) != list(range(1, 19)):
        errors.append("LootGen.lua: RarityByDepth must have rows 1..18")
    # TreasureTable combat weights == Lua rarity rows
    for d in (1, 2):
        rows = dict(tt.get(f"HD_TT_D{d}_Combat", [{"rows": []}])[0]["rows"])
        for r in ("Common", "Uncommon", "Rare"):
            want = int(round(lua["rarity"][d][r]))
            got = rows.get(f"T_HD_TT_D{d}_Gear_{r}")
            if got != want:
                errors.append(f"TreasureTable HD_TT_D{d}_Combat {r} weight {got} != Lua {want}")
    # localization
    loca_text = ""
    for p in glob.glob(os.path.join(LOCA_DIR, "**/*.xml"), recursive=True):
        loca_text += open(p, encoding="utf-8").read()
    if not os.path.exists(ITEMS_LOCA):
        errors.append("missing fragments/Items.xml")
    own_loca = open(ITEMS_LOCA, encoding="utf-8").read() if os.path.exists(ITEMS_LOCA) else ""
    uids = re.findall(r'contentuid="([^"]+)"', own_loca)
    for u, c in Counter(uids).items():
        if c > 1:
            errors.append(f"Items.xml: duplicate contentuid {u}")
        if not re.match(r"^h[0-9a-f]{32}g[0-9a-f]{4}$", u):
            errors.append(f"Items.xml: malformed handle {u}")
    known = set(re.findall(r'contentuid="([^"]+)"', loca_text))
    for n, e in own.items():
        for k in ("DisplayName", "Description"):
            v = e["data"].get(k)
            if v:
                h = v.split(";")[0]
                if h not in known:
                    errors.append(f"{n}.{k}: handle {h} not found in localization")
    # Items.md documents a handle for each item
    md = open(os.path.join(ROOT, "Design/Items.md"), encoding="utf-8").read() if os.path.exists(os.path.join(ROOT, "Design/Items.md")) else ""
    for n in items:
        if f"`{n}`" not in md:
            errors.append(f"Design/Items.md: item {n} not documented")
    # counts
    by_type = Counter(e["type"] for e in items.values())
    by_rar = Counter(e["data"].get("Rarity", "Common") for e in items.values())
    if len(items) < 45:
        errors.append(f"only {len(items)} items (need >= 45)")
    if by_type["Weapon"] < 14 or by_type["Armor"] < 14:
        errors.append(f"weapons {by_type['Weapon']} / armour {by_type['Armor']} below 14")
    notes.append(f"stats entries scanned: {len(stats)} across {len(all_stats_files)} files "
                 f"({len(own)} Items-owned: {len(items)} items, "
                 f"{sum(1 for e in own.values() if e['type']=='SpellData')} spells, "
                 f"{sum(1 for e in own.values() if e['type']=='StatusData')} statuses, "
                 f"{sum(1 for e in own.values() if e['type']=='PassiveData')} passives)")
    notes.append("items by type: " + ", ".join(f"{k}={v}" for k, v in sorted(by_type.items())))
    notes.append("items by rarity: " + ", ".join(f"{r}={by_rar[r]}" for r in RARITIES if by_rar[r]))
    notes.append(f"treasure tables: {len(tt)}; Lua mirror items: {len(lua['items'])}; affixes: {len(lua['affixes'])}; "
                 f"loca handles: {len(uids)}")
    if verbose:
        print("== Validator ==")
        for n in notes:
            print("  " + n)
        for e in errors:
            print("  ERROR: " + e)
        print("  RESULT: " + ("PASS" if not errors else f"FAIL ({len(errors)} errors)"))
    return not errors


# ----------------------------------------------------------------------------- simulator (mirror of LootGen.lua)
class Sim:
    def __init__(self, lua, rng):
        self.lua, self.rng = lua, rng
        self.c = lua["consts"]
        self.since_rare = 0
        self.max_dry = 0
        self.pity_forced = 0

    def f(self):
        return self.rng.random()

    def rand_int(self, a, b):
        if b <= a:
            return a
        return min(b, a + math.floor(self.f() * (b - a + 1)))

    def chance(self, p):
        if p >= 1:
            self.f()
            return True
        return self.f() < p

    def pick(self, lst):
        total = sum(max(0, w) for _, w in lst)
        roll = self.f() * total
        if total <= 0:
            return None
        acc = 0
        for v, w in lst:
            acc += max(0, w)
            if roll < acc:
                return v
        return lst[-1][0]

    def roll_rarity(self, depth, t):
        base = self.lua["rarity"][max(1, min(18, depth))]
        mult = {"Common": t["cm"], "Uncommon": t["um"], "Rare": t["rm"], "VeryRare": t["rm"], "Legendary": t["rm"]}
        forced = self.since_rare >= self.c["PITY_HARD"]
        lst = []
        for r in RARITIES:
            w = base[r] * mult[r]
            if r == "Rare" and self.since_rare >= self.c["PITY_SOFT"]:
                w += (self.since_rare - self.c["PITY_SOFT"] + 1) * self.c["PITY_STEP"]
            if forced and RANK[r] < 3:
                w = 0
            lst.append((r, w))
        r = self.pick(lst) or "Common"
        if forced:
            self.pity_forced += 1
        if RANK[r] >= 3:
            self.since_rare = 0
        else:
            self.since_rare += 1
            self.max_dry = max(self.max_dry, self.since_rare)
        return r

    def gear_pool(self, depth, rarity):
        return [(i, 2 if i["depth"] == min(depth, 2) else 1) for i in self.lua["items"]
                if i["pool"] and i["kind"] in ("Weapon", "Armor") and i["rarity"] == rarity and i["depth"] <= depth]

    def cons_pool(self, depth):
        return [(i, 3 if i["rarity"] == "Common" else 1) for i in self.lua["items"]
                if i["pool"] and i["kind"] == "Consumable" and i["depth"] <= depth]

    def affix_weight(self, a, depth):
        w = a["weight"] * (1 + a["scale"] * (depth - a["minDepth"]))
        return w * 1.5 if a["theme"] == min(depth, 2) else w

    def roll_affixes(self, item, rarity, depth, bonus):
        rank = RANK[rarity]
        p1 = self.lua["affix_chance"][rank - 1] + 0.02 * (depth - 1)
        if rank < 4:
            p1 = min(p1, 0.95)
        count = 0
        if self.chance(p1):
            count = 1
            p2 = min(0.6, 0.10 + 0.03 * depth) + (0.15 if rank >= 3 else 0)
            if rank >= 2 and self.chance(p2):
                count = 2
        count = min(2, count + bonus)
        chosen, used = [], set()
        for _ in range(count):
            c = [(a, self.affix_weight(a, depth)) for a in self.lua["affixes"]
                 if a["pos"] not in used and depth >= a["minDepth"] and rank >= a["minRarity"]
                 and (a["slot"] == "Any" or a["slot"] == item["kind"])]
            a = self.pick(c)
            if not a:
                break
            used.add(a["pos"])
            chosen.append(a["id"])
        return chosen

    def roll_gear(self, depth, t):
        rarity = self.roll_rarity(depth, t)
        rank, emp = RANK[rarity], 0
        pool = self.gear_pool(depth, rarity)
        while not pool and rank > 1:
            rank -= 1
            emp += 1
            rarity = RARITIES[rank - 1]
            pool = self.gear_pool(depth, rarity)
        it = self.pick(pool)
        if not it:
            return None
        return {"stat": it["name"], "kind": it["kind"], "rarity": rarity, "affixes": self.roll_affixes(it, rarity, depth, emp)}

    def roll(self, name, depth):
        t = self.lua["tables"][name]
        drops = []
        if t["bossUnique"] == 1:
            for it in self.lua["items"]:
                if it["unique"] and it["depth"] == t["depth"] and it["kind"] in ("Weapon", "Armor"):
                    if it["kind"] == "Weapon" or self.chance(0.5):
                        drops.append({"stat": it["name"], "kind": it["kind"], "rarity": it["rarity"], "affixes": [], "boss": True})
        if self.chance(t["dropChance"]):
            for _ in range(self.rand_int(t["gearMin"], t["gearMax"])):
                d = self.roll_gear(depth, t)
                if d:
                    drops.append(d)
        for _ in range(t["consCount"]):
            if self.chance(t["consChance"]):
                it = self.pick(self.cons_pool(depth))
                if it:
                    drops.append({"stat": it["name"], "kind": "Consumable", "rarity": it["rarity"], "affixes": []})
        if t["shards"] > 0:
            drops.append({"stat": "HD_Object_HollowShard", "kind": "Key", "count": t["shards"]})
        if t["tokenChance"] > 0 and self.chance(t["tokenChance"]):
            drops.append({"stat": "HD_Object_ShrineToken", "kind": "Key", "count": 1})
        if t["goldMax"] > 0:
            drops.append({"gold": self.rand_int(t["goldMin"], t["goldMax"])})
        return drops


def parse_rooms(spec):
    out = {}
    for part in spec.split(","):
        k, v = part.split("=")
        out[k.strip()] = int(v)
    return out


def simulate(runs, seed, rooms):
    lua = parse_lua(LUA_FILE)
    rng = random.Random(seed)
    stats = {d: dict(rar=Counter(), gold=[], rares=[], uniques=0, cons=0, affix=Counter(), shards=0, items=0,
                     affix_ids=Counter()) for d in (1, 2)}
    max_dry, forced = 0, 0
    for _ in range(runs):
        sim = Sim(lua, rng)  # new run: pity resets (Populate at Depth 1 calls ResetRun)
        for d in (1, 2):
            cells = []
            for rtype, n in rooms[d].items():
                cells += [rtype] * n
            rng.shuffle(cells)  # Populate walks cells in sorted-key order; layouts vary per seed
            gold = rares = 0
            st = stats[d]
            for c in cells:
                name = "HD_TT_Merchant_Hub" if c == "merchant" else f"HD_TT_D{d}_{c.capitalize()}"
                for dr in sim.roll(name, d):
                    if "gold" in dr:
                        gold += dr["gold"]
                    elif dr["kind"] in ("Weapon", "Armor"):
                        if dr.get("boss"):
                            st["uniques"] += 1
                            continue
                        if c == "merchant":
                            continue  # shop stock is bought, not found
                        st["rar"][dr["rarity"]] += 1
                        st["affix"][len(dr["affixes"])] += 1
                        st["affix_ids"].update(dr["affixes"])
                        st["items"] += 1
                        if RANK[dr["rarity"]] >= 3:
                            rares += 1
                    elif dr["kind"] == "Consumable" and c != "merchant":
                        st["cons"] += 1
                    elif dr["stat"] == "HD_Object_HollowShard":
                        st["shards"] += dr["count"]
            st["gold"].append(gold)
            st["rares"].append(rares)
        max_dry = max(max_dry, sim.max_dry)
        forced += sim.pity_forced
    print(f"== Simulation: {runs} runs, seed {seed} ==")
    for d in (1, 2):
        st = stats[d]
        tot = sum(st["rar"].values()) or 1
        print(f"\nDepth {d}  rooms: " + ", ".join(f"{k}={v}" for k, v in rooms[d].items()))
        print("  Gear rarity distribution (random drops, excl. boss uniques and shop):")
        for r in RARITIES:
            n = st["rar"][r]
            print(f"    {r:<10} {n:>8}  {100.0 * n / tot:6.2f}%  {'#' * int(50 * n / tot)}")
        g = sorted(st["gold"])
        rr = st["rares"]
        print(f"  Gear items per run:        {st['items'] / runs:6.2f}")
        print(f"  Expected Rare+ per run:    {sum(rr) / runs:6.2f}   (runs with zero: {100.0 * rr.count(0) / runs:.2f}%)")
        print(f"  Boss uniques per run:      {st['uniques'] / runs:6.2f}")
        print(f"  Consumables per run:       {st['cons'] / runs:6.2f}")
        print(f"  Hollow Shards per run:     {st['shards'] / runs:6.2f}")
        print(f"  Gold per run:              mean {sum(g) / runs:7.1f}  p10 {g[len(g) // 10]}  median {g[len(g) // 2]}  p90 {g[9 * len(g) // 10]}")
        at = sum(st["affix"].values()) or 1
        print("  Affix count on gear:       " + "  ".join(f"{k}: {100.0 * st['affix'][k] / at:5.1f}%" for k in (0, 1, 2)))
        top = ", ".join(f"{k} {100.0 * v / max(1, sum(st['affix_ids'].values())):.0f}%" for k, v in st["affix_ids"].most_common(5))
        print(f"  Top affixes:               {top}")
    print(f"\nPity: longest dry streak {max_dry} gear rolls (hard pity at {lua['consts']['PITY_HARD']}); "
          f"hard-pity forced rolls {forced / runs:.3f} per run")
    ok = max_dry <= lua["consts"]["PITY_HARD"]
    print("Pity check: " + ("PASS" if ok else "FAIL"))
    return ok


def main():
    ap = argparse.ArgumentParser(description="The Hollow Descent loot simulator + stats/treasure/Lua cross-validator.",
                                 epilog="With no mode flag, runs --validate then --simulate.")
    ap.add_argument("--validate", action="store_true", help="only run the cross-file validator")
    ap.add_argument("--simulate", action="store_true", help="only run the Monte-Carlo loot simulation")
    ap.add_argument("--runs", type=int, default=10000, help="number of simulated runs (default 10000)")
    ap.add_argument("--seed", type=int, default=1337, help="simulation RNG seed (default 1337)")
    ap.add_argument("--rooms-d1", default=DEFAULT_ROOMS[1], help=f"Depth 1 room mix (default '{DEFAULT_ROOMS[1]}')")
    ap.add_argument("--rooms-d2", default=DEFAULT_ROOMS[2], help=f"Depth 2 room mix (default '{DEFAULT_ROOMS[2]}')")
    a = ap.parse_args()
    both = not a.validate and not a.simulate
    ok = True
    if a.validate or both:
        ok = validate() and ok
    if a.simulate or both:
        if both:
            print()
        ok = simulate(a.runs, a.seed, {1: parse_rooms(a.rooms_d1), 2: parse_rooms(a.rooms_d2)}) and ok
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
