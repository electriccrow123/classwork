// Seeded random number generation.
// Every random thing in a run flows from the run seed, so the same seed
// always produces the same floors, loot and rolls. Use `fork(label)` to make
// an independent stream (e.g. one per floor, one per chest) so adding new
// random calls in one system never shifts the results of another.

export function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export class RNG {
  constructor(seed) {
    this.label = String(seed);
    this.state = hashSeed(this.label);
  }

  /** Float in [0, 1). Mulberry32. */
  next() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max] inclusive. */
  int(min, max) { return min + Math.floor(this.next() * (max - min + 1)); }
  float(min, max) { return min + this.next() * (max - min); }
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }

  /** Roll NdS like a tabletop die, e.g. roll(1, 20). */
  roll(n, sides) {
    let total = 0;
    for (let i = 0; i < n; i++) total += this.int(1, sides);
    return total;
  }

  /** entries: [{ weight, value }] */
  weighted(entries) {
    const total = entries.reduce((s, e) => s + e.weight, 0);
    let r = this.next() * total;
    for (const e of entries) {
      r -= e.weight;
      if (r < 0) return e.value;
    }
    return entries[entries.length - 1].value;
  }

  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  fork(label) { return new RNG(`${this.label}/${label}`); }
}

const SEED_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A readable seed like "K7QX-29PL" (no 0/O/1/I confusion). */
export function randomSeed() {
  let s = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) s += '-';
    s += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
  }
  return s;
}

export function dailySeed(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `DAILY-${y}${m}${d}`;
}

export function normalizeSeed(input) {
  const s = String(input || '').trim().toUpperCase().replace(/\s+/g, '-').slice(0, 24);
  return s || randomSeed();
}
