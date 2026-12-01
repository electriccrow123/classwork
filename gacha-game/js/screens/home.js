// STUB screen — to be implemented.
import { h } from '../core/ui.js';
export default {
  id: 'home', title: 'home', icon: '🏠', nav: true,
  render(root, params) { root.appendChild(h('div.panel', h('h2', 'home'), h('p', 'Coming soon'))); },
};
