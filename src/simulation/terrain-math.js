// Shared deterministic terrain queries; no renderer dependency.
export const WORLD_SIZE = 220;
export const HALF_WORLD = WORLD_SIZE * 0.5;
export const WATER_LEVEL = -1.35;

function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x, z, oct = 4) {
  let v = 0, amp = 0.5, freq = 1.0;
  for (let i = 0; i < oct; i++) {
    v += smoothNoise(x * freq, z * freq) * amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return v;
}

export function getRiverX(z) {
  return Math.sin(z * 0.024) * 14.0 + Math.cos(z * 0.011) * 5.0 - 2.0;
}
export function getRiverHalfWidth(z) {
  return 8.5 + Math.sin(z * 0.035 + 1.2) * 1.6;
}

export const BRIDGES = [
  { id: 'central', name: 'Central Viaduct', z: 0, width: 10.5, deckY: 2.05 },
  { id: 'north',   name: 'North Stone Bridge', z: -52, width: 8.6, deckY: 2.05 },
];

export function isOnBridge(x, z) {
  for (const b of BRIDGES) {
    const rx = getRiverX(b.z);
    const rw = getRiverHalfWidth(b.z) + 5.5;
    if (Math.abs(z - b.z) <= b.width * 0.55 && Math.abs(x - rx) <= rw) {
      return b;
    }
  }
  return null;
}

export function getRoadFactor(x, z) {
  const mainZ = Math.sin(x * 0.022) * 4.5 * Math.min(1, Math.abs(x) / 38);
  const dMain = Math.abs(z - mainZ) / 4.2;

  const northZ = -52 + Math.sin(x * 0.025 + 1.0) * 3.5 * Math.min(1, Math.abs(x) / 35);
  const dNorth = Math.abs(z - northZ) / 3.4;

  const westX = -36 + Math.sin(z * 0.03) * 3.2;
  const dWest = (z > -72 && z < 66) ? Math.abs(x - westX) / 3.2 : 99;

  const eastX = 34 + Math.cos(z * 0.028) * 3.5;
  const dEast = (z > -72 && z < 66) ? Math.abs(x - eastX) / 3.2 : 99;

  const d = Math.min(dMain, dNorth, dWest, dEast);
  return Math.max(0, Math.min(1, 1.0 - (d - 0.55) / 0.55));
}

export function getGroundHeight(x, z) {
  const rEdge = Math.hypot(x * 0.85, z * 0.85);
  const hillRim = Math.max(0, (rEdge - 52) / 58);
  let h = hillRim * hillRim * 11.5;

  const g1 = Math.exp(-((x - 62) ** 2 + (z + 56) ** 2) / 980) * 7.8;
  const g2 = Math.exp(-((x + 66) ** 2 + (z - 52) ** 2) / 1100) * 5.8;
  const g3 = Math.exp(-((x - 64) ** 2 + (z - 54) ** 2) / 1050) * 6.5;
  const g4 = Math.exp(-((x + 58) ** 2 + (z + 60) ** 2) / 1000) * 5.2;
  h += g1 + g2 + g3 + g4;

  h += (fbm(x * 0.028 + 11.3, z * 0.028 - 4.7, 4) - 0.45) * 4.2;
  h += (fbm(x * 0.085, z * 0.085, 2) - 0.5) * 0.65;

  const townMask = Math.exp(-((x + 4) ** 2 / 1800 + (z) ** 2 / 900));
  h = h * (1 - townMask * 0.68) + 1.85 * (townMask * 0.68);

  const rx = getRiverX(z);
  const rw = getRiverHalfWidth(z);
  const distR = Math.abs(x - rx);
  if (distR < rw + 10) {
    const t = Math.max(0, Math.min(1, (distR - rw * 0.45) / (rw * 0.85 + 6.5)));
    const s = t * t * (3 - 2 * t);
    const bedY = -3.3 + Math.sin(z * 0.1) * 0.18;
    h = bedY + (h - bedY) * s;
  }

  const road = getRoadFactor(x, z);
  if (road > 0.01 && distR > rw + 3) {
    h = h * (1 - road * 0.25) + Math.max(1.65, h) * (road * 0.25);
  }

  return h;
}

export function getHeight(x, z) {
  const b = isOnBridge(x, z);
  if (b) {
    const rx = getRiverX(b.z);
    const rw = getRiverHalfWidth(b.z) + 5.5;
    const dist = Math.abs(x - rx);
    const gh = getGroundHeight(x, z);
    if (dist < rw - 3.5) return b.deckY;
    const t = Math.max(0, Math.min(1, (dist - (rw - 3.5)) / 3.5));
    return b.deckY * (1 - t) + Math.max(gh, b.deckY - 0.5) * t;
  }
  return getGroundHeight(x, z);
}

export function isInWater(x, z) {
  if (isOnBridge(x, z)) return false;
  return getGroundHeight(x, z) < WATER_LEVEL + 0.18;
}
