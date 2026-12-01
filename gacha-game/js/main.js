// Boot: register content, load save, register screens, start router.
import { registerAllData } from './data/index.js';
import { validateRegistry, Registry } from './core/registry.js';
import { getState, grantCharacter, getOwnedList } from './core/state.js';
import { registerScreen, go } from './core/ui.js';

import home from './screens/home.js';
import roster from './screens/roster.js';
import character from './screens/character.js';
import inventory from './screens/inventory.js';
import gacha from './screens/gacha.js';
import dungeonSetup from './screens/dungeonSetup.js';
import dungeon from './screens/dungeon.js';

registerAllData();
const problems = validateRegistry();
if (problems.length) console.warn('[registry] problems:\n' + problems.join('\n'));

getState();
// Starter hero so a new player can play immediately.
if (getOwnedList().length === 0) {
  const starter = Registry.characters.cowboy ? 'cowboy' : Object.keys(Registry.characters)[0];
  if (starter) grantCharacter(starter);
}

// Order here = bottom nav order (for nav:true screens).
for (const s of [home, roster, gacha, inventory, dungeonSetup, character, dungeon]) registerScreen(s);

window.__game = { go, getState }; // debug handle
go('home');
