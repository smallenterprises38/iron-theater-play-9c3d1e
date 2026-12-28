// Startup-only quality profiles. Preserve the same assets and scene layout.
export const PROFILES = Object.freeze({
  desktop: Object.freeze({ name: 'Desktop', dprCap: 1.5, maxPixels: 2400000, shadowSize: 4096, shadowInterval: 0.10,
    ao: true, aoSamples: 16, bloom: true, arm: true, normalStrength: 0.82, anisotropy: 8,
    terrainInnerStep: 0.40, terrainOuterStep: 2.0, heroTrees: 3, particleLimit: 86, particleReserve: 18, particleScale: 1,
    lights: 3, tracers: 36, craters: 14, contactOpacity: 0.30 }),
  balanced: Object.freeze({ name: 'Balanced', dprCap: 1.25, maxPixels: 1500000, shadowSize: 2048, shadowInterval: 0.16,
    ao: true, aoSamples: 8, bloom: false, arm: true, normalStrength: 0.72, anisotropy: 4,
    terrainInnerStep: 0.55, terrainOuterStep: 2.5, heroTrees: 2, particleLimit: 64, particleReserve: 14, particleScale: 0.78,
    lights: 2, tracers: 24, craters: 10, contactOpacity: 0.36 }),
  mobile: Object.freeze({ name: 'Mobile', dprCap: 1.0, maxPixels: 800000, shadowSize: 1024, shadowInterval: 0.25,
    ao: false, aoSamples: 0, bloom: false, arm: false, normalStrength: 0.58, anisotropy: 2,
    terrainInnerStep: 0.80, terrainOuterStep: 3.0, heroTrees: 0, particleLimit: 42, particleReserve: 10, particleScale: 0.56,
    lights: 1, tracers: 16, craters: 8, contactOpacity: 0.46 }),
});

export function resolveQuality(requested, { coarse = false, touchPoints = 0, phoneUA = false, deviceMemory, width = 1280 } = {}) {
  const valid = Object.hasOwn(PROFILES, requested) ? requested : null;
  if (valid) return valid;
  if (phoneUA || (coarse && touchPoints > 0) || (deviceMemory && deviceMemory <= 4)) return 'mobile';
  if (width < 1000 || (deviceMemory && deviceMemory <= 8)) return 'balanced';
  return 'desktop';
}

// A pixel budget, not just DPR, protects high-resolution phones and monitors.
// No lower bound is imposed that could violate that budget on a huge display.
export function renderPixelRatio(width, height, dpr, profile) {
  const w = Math.max(1, width), h = Math.max(1, height);
  const desired = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.min(desired, profile.dprCap, Math.sqrt(profile.maxPixels / (w * h)));
}

export function shadowMapSize(profile, maxTextureSize) {
  const cap = Math.max(1, Math.min(profile.shadowSize, maxTextureSize));
  return Math.pow(2, Math.floor(Math.log2(cap)));
}

// Seamless non-uniform grid: high density near the village, coarse outskirts.
export function terrainAxis(halfSize, innerHalf, innerStep, outerStep) {
  if (![halfSize, innerHalf, innerStep, outerStep].every(Number.isFinite) ||
      !(halfSize > innerHalf && innerHalf > 0 && innerStep > 0 && outerStep > 0)) throw new RangeError('Invalid terrain grid');
  const sections = [[-halfSize, -innerHalf, outerStep], [-innerHalf, innerHalf, innerStep], [innerHalf, halfSize, outerStep]];
  const axis = [-halfSize];
  for (const [a, b, step] of sections) {
    const n = Math.ceil((b - a) / step);
    for (let i = 1; i <= n; i++) axis.push(i === n ? b : a + (b - a) * i / n);
  }
  return axis;
}

export function makeRandom(seed = 2026) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// -2: reject; -1: free slot; >=0: evict a lower-priority visual.
export function particleSlot(particles, priority, profile) {
  if (priority === 0 && particles.length >= profile.particleLimit - profile.particleReserve) return -2;
  if (particles.length < profile.particleLimit) return -1;
  let index = -1;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (p.priority >= priority) continue;
    if (index < 0 || p.priority < particles[index].priority ||
        (p.priority === particles[index].priority && p.age / p.life > particles[index].age / particles[index].life)) index = i;
  }
  return index < 0 ? -2 : index;
}
