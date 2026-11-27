// Touch-first input: tap, one-finger drag to pan, two-finger pinch to zoom.
// Mouse wheel zooms on desktop.

export function attachInput(el, { onTap, onPan, onZoom }) {
  const pts = new Map();
  let start = null, moved = false, downAt = 0, pinch = null;

  const local = (e) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture?.(e.pointerId);
    const p = local(e);
    pts.set(e.pointerId, p);
    if (pts.size === 1) {
      start = { ...p };
      moved = false;
      downAt = performance.now();
    } else {
      moved = true;
      pinch = null;
    }
  });

  el.addEventListener('pointermove', (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    if (pts.size === 1) {
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) > 10) moved = true;
      if (moved) onPan(p.x - prev.x, p.y - prev.y);
      pts.set(e.pointerId, p);
    } else if (pts.size === 2) {
      pts.set(e.pointerId, p);
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) {
        onZoom(d / pinch.d, mx, my);
        onPan(mx - pinch.mx, my - pinch.my);
      }
      pinch = { d, mx, my };
    }
  });

  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = local(e);
    pts.delete(e.pointerId);
    pinch = null;
    if (pts.size === 0 && !moved && e.type === 'pointerup' && performance.now() - downAt < 600) {
      onTap(p.x, p.y);
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    onZoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  }, { passive: false });
}
