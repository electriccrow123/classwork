// Registers every content pack. To add a character: create data/characters/<id>.js
// exporting a default pack, import it here and add it to PACKS.
import { registerPack } from '../core/registry.js';
import basics from './basics.js';
import statuses from './statuses.js';
import items from './items.js';
import enemies from './enemies.js';
import banners from './banners.js';
import cowboy from './characters/cowboy.js';
import iceblade from './characters/iceblade.js';
import ember from './characters/ember.js';
import grimfang from './characters/grimfang.js';
import stormmonk from './characters/stormmonk.js';
import sunpriest from './characters/sunpriest.js';

export const PACKS = [basics, statuses, items, enemies, banners, cowboy, iceblade, ember, grimfang, stormmonk, sunpriest];

let done = false;
export function registerAllData() {
  if (done) return;
  done = true;
  for (const p of PACKS) registerPack(p);
}
