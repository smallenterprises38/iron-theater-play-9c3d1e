// Mulberry32: small reproducible 32-bit PRNG for game simulation, not security.
export const DEFAULT_SEED = 0x49524f4e;

export class SeededRandom {
  constructor(seed = DEFAULT_SEED) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new RangeError('Seed must be an unsigned 32-bit integer');
    }
    this.state = seed >>> 0;
  }

  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  snapshot() { return this.state; }
  restore(state) {
    this.state = new SeededRandom(state).state;
  }
}
