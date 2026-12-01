// Registry of combat formats. Selected at dungeon setup (state.settings.combatMode).
import tactical from './tactical.js';
import cards from './cards.js';
import action from './action.js';

export const MODES = [tactical, cards, action];
export const getMode = (id) => MODES.find((m) => m.id === id) || MODES[0];
