// Core smoke test: registry loads, validates, starter character computes stats & loadout.
import assert from 'node:assert/strict';
import { registerAllData } from '../js/data/index.js';
import { validateRegistry, Registry } from '../js/core/registry.js';
import { grantCharacter, resetState } from '../js/core/state.js';
import { computeStats } from '../js/systems/stats.js';
import { getLoadout, getHotbar } from '../js/systems/abilities.js';

registerAllData();
const problems = validateRegistry();
assert.deepEqual(problems, [], problems.join('\n'));
resetState();
for (const id of Object.keys(Registry.characters)) {
  const { instance } = grantCharacter(id);
  const st = computeStats(instance).final;
  assert.ok(st.maxHp > 0 && Number.isFinite(st.attack), `${id} stats`);
  assert.ok(getLoadout(instance).length > 0, `${id} loadout`);
  assert.ok(getHotbar(instance).some(Boolean), `${id} hotbar`);
}
