// STUB mode — to be implemented. See NOTES.md §4.8.
export default {
  id: 'tactical', name: 'Tactical', icon: '🧭', tagline: '', description: '',
  start({ root, battle, onEnd }) { root.textContent = 'Tactical mode not implemented'; setTimeout(() => onEnd({ outcome: 'victory' }), 500); },
};
