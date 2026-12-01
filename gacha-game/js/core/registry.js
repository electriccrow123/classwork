// Global content registry. Data packs register here; systems read from here.
// DOM-free.

export const Registry = {
  characters: {},
  classes: {},
  abilities: {},
  skillTrees: {},   // abilityId -> { abilityId, nodes: [] }
  statuses: {},
  itemBases: {},
  affixes: {},
  uniques: {},
  itemEffects: {},
  enemies: {},
  banners: {},
  dungeons: {},
};

function put(bucket, list, kind) {
  for (const entry of list || []) {
    const key = kind === 'skillTrees' ? entry.abilityId : entry.id;
    if (!key) throw new Error(`[registry] ${kind} entry missing id: ${JSON.stringify(entry).slice(0, 80)}`);
    if (bucket[key]) console.warn(`[registry] duplicate ${kind} id "${key}" — overriding`);
    bucket[key] = entry;
  }
}

/**
 * Register a content pack. Any subset of keys is allowed:
 * { characters, classes, abilities, skillTrees, statuses, itemBases, affixes,
 *   uniques, itemEffects, enemies, banners, dungeons }
 */
export function registerPack(pack) {
  for (const kind of Object.keys(Registry)) {
    if (pack[kind]) put(Registry[kind], pack[kind], kind);
  }
}

export const getCharacter = (id) => Registry.characters[id];
export const getClass = (id) => Registry.classes[id];
export const getAbility = (id) => Registry.abilities[id];
export const getSkillTree = (abilityId) => Registry.skillTrees[abilityId];
export const getStatus = (id) => Registry.statuses[id];
export const getEnemy = (id) => Registry.enemies[id];

/** Validate cross references; returns array of problem strings. */
export function validateRegistry() {
  const problems = [];
  const ab = Registry.abilities;
  for (const c of Object.values(Registry.characters)) {
    for (const id of c.basicAbilities || []) if (!ab[id]) problems.push(`char ${c.id}: missing basic ability ${id}`);
    for (const s of c.signatureAbilities || []) if (!ab[s.id]) problems.push(`char ${c.id}: missing signature ${s.id}`);
    for (const cl of c.classes || []) if (!Registry.classes[cl]) problems.push(`char ${c.id}: missing class ${cl}`);
  }
  for (const cl of Object.values(Registry.classes)) {
    for (const a of cl.abilities || []) if (!ab[a.id]) problems.push(`class ${cl.id}: missing ability ${a.id}`);
  }
  for (const t of Object.values(Registry.skillTrees)) {
    if (!ab[t.abilityId]) problems.push(`skillTree for unknown ability ${t.abilityId}`);
    const ids = new Set(t.nodes.map((n) => n.id));
    for (const n of t.nodes) for (const r of [...(n.requires || []), ...(n.requiresAny || [])]) {
      if (!ids.has(r)) problems.push(`tree ${t.abilityId}: node ${n.id} requires unknown ${r}`);
    }
  }
  for (const e of Object.values(Registry.enemies)) {
    for (const id of e.abilities || []) if (!ab[id]) problems.push(`enemy ${e.id}: missing ability ${id}`);
  }
  for (const a of Object.values(ab)) {
    for (const ef of a.effects || []) {
      if (ef.type === 'status' && Object.keys(Registry.statuses).length && !Registry.statuses[ef.status]) {
        problems.push(`ability ${a.id}: unknown status ${ef.status}`);
      }
    }
  }
  return problems;
}
