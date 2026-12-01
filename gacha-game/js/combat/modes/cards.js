// STUB mode — to be implemented. See NOTES.md §4.8.
export default {
  id: 'cards', name: 'Cards', icon: '🃏', tagline: '', description: '',
  start({ root, battle, onEnd }) { root.textContent = 'Cards mode not implemented'; setTimeout(() => onEnd({ outcome: 'victory' }), 500); },
};
