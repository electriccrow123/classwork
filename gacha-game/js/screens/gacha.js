// STUB screen — to be implemented.
import { h } from '../core/ui.js';
export default {
  id: 'gacha', title: 'gacha', icon: '🎰', nav: true,
  render(root, params) { root.appendChild(h('div.panel', h('h2', 'gacha'), h('p', 'Coming soon'))); },
};
