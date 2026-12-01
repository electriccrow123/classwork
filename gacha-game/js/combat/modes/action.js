// STUB mode — to be implemented. See NOTES.md §4.8.
export default {
  id: 'action', name: 'Action', icon: '⚡', tagline: '', description: '',
  start({ root, battle, onEnd }) { root.textContent = 'Action mode not implemented'; setTimeout(() => onEnd({ outcome: 'victory' }), 500); },
};
