import * as THREE from 'three';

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

export function getTerrainNormal(x, z) {
  const eps = 0.7;
  const hL = getHeight(x - eps, z);
  const hR = getHeight(x + eps, z);
  const hD = getHeight(x, z - eps);
  const hU = getHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

export function isInWater(x, z) {
  if (isOnBridge(x, z)) return false;
  return getGroundHeight(x, z) < WATER_LEVEL + 0.18;
}

function prepTex(loader, path, isColor = true, repeat = 1) {
  const t = loader.load(path);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Organic woodland grove centers around valley flanks & ridges
const GROVE_CENTERS = [
  { x: -72, z: -64, r: 22, pineBias: 0.78 },
  { x: -78, z: -18, r: 20, pineBias: 0.68 },
  { x: -74, z:  32, r: 22, pineBias: 0.72 },
  { x: -42, z:  64, r: 20, pineBias: 0.45 },
  { x: -16, z: -74, r: 18, pineBias: 0.60 },
  { x:  66, z: -68, r: 22, pineBias: 0.80 },
  { x:  74, z: -20, r: 20, pineBias: 0.65 },
  { x:  72, z:  28, r: 22, pineBias: 0.72 },
  { x:  44, z:  68, r: 20, pineBias: 0.50 },
  { x: -58, z:  10, r: 15, pineBias: 0.55 },
  { x:  58, z: -38, r: 15, pineBias: 0.62 },
  { x:  18, z:  56, r: 16, pineBias: 0.48 },
];

function getGroveMask(x, z) {
  let m = 0;
  for (const g of GROVE_CENTERS) {
    const d2 = (x - g.x) ** 2 + (z - g.z) ** 2;
    const v = Math.exp(-d2 / (g.r * g.r * 0.65));
    if (v > m) m = v;
  }
  return m;
}

const VERT_COMMON = [
  '#include <common>',
  'attribute vec4 aSplat;',
  'varying vec4 vSplat;',
  'varying vec3 vWorldPos;',
  'varying vec3 vWorldNorm;'
].join('\n');

const VERT_BEGIN = [
  '#include <begin_vertex>',
  'vSplat = aSplat;',
  'vec4 wp = modelMatrix * vec4(transformed, 1.0);',
  'vWorldPos = wp.xyz;',
  'vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);'
].join('\n');

const FRAG_COMMON = [
  '#include <common>',
  'uniform sampler2D uGrass;',
  'uniform sampler2D uForest;',
  'uniform sampler2D uMud;',
  'uniform sampler2D uRock;',
  'uniform sampler2D uRoad;',
  'varying vec4 vSplat;',
  'varying vec3 vWorldPos;',
  'varying vec3 vWorldNorm;',
  'float hash21(vec2 p) {',
  '  p = fract(p * vec2(123.34, 456.21));',
  '  p += dot(p, p + 45.32);',
  '  return fract(p.x * p.y);',
  '}',
  'float vnoise(vec2 p) {',
  '  vec2 i = floor(p);',
  '  vec2 f = fract(p);',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return mix(',
  '    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),',
  '    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),',
  '    f.y',
  '  );',
  '}'
].join('\n');

const FRAG_MAP = [
  'vec2 uvA = vWorldPos.xz * 0.12;',
  'vec2 uvB = vWorldPos.xz * 0.039 + vec2(3.1, 7.4);',
  'vec2 uvRoad = vWorldPos.xz * 0.21;',
  'vec3 cGrass  = mix(texture2D(uGrass, uvA).rgb, texture2D(uGrass, uvB * 1.4).rgb, 0.42);',
  'vec3 cForest = mix(texture2D(uForest, uvA * 1.05).rgb, texture2D(uForest, uvB).rgb, 0.38);',
  'vec3 cMud    = texture2D(uMud, uvA * 1.15).rgb;',
  'vec3 cRock   = mix(texture2D(uRock, uvA * 0.9).rgb, texture2D(uRock, uvB * 1.1).rgb, 0.4);',
  'vec3 cRoad   = texture2D(uRoad, uvRoad).rgb;',
  'float macro = vnoise(vWorldPos.xz * 0.024);',
  'float micro = vnoise(vWorldPos.xz * 0.095 + 12.0);',
  // Authentic rich dark European olive-green meadow grass (ZERO pale beige!)
  'cGrass  *= mix(vec3(0.28, 0.39, 0.20), vec3(0.44, 0.52, 0.27), macro * 0.65 + micro * 0.35);',
  // Rich dark woodland floor under groves
  'cForest *= vec3(0.36, 0.40, 0.26);',
  // Dark damp riverbank mud & dirt verges
  'cMud    *= vec3(0.44, 0.38, 0.31);',
  // Darker weathered European cobblestone street
  'cRoad   *= vec3(0.54, 0.51, 0.46);',
  'vec4 w = vSplat;',
  // Subtle mud/dirt verge along road shoulders
  'float verge = smoothstep(0.04, 0.35, w.b) * (1.0 - smoothstep(0.42, 0.80, w.b));',
  'vec3 col = cGrass * w.r + cForest * w.g + cRoad * w.b + cMud * w.a;',
  'col = mix(col, cMud * 0.92, verge * 0.55);',
  'float slope = clamp((1.0 - vWorldNorm.y) * 3.8 - 0.25, 0.0, 1.0);',
  'col = mix(col, cRock * 0.72, slope * (1.0 - w.b * 0.8));',
  'float wet = 1.0 - smoothstep(-1.4, 0.45, vWorldPos.y);',
  'col *= mix(1.0, 0.42, wet);',
  'float cloud = vnoise(vWorldPos.xz * 0.015 + vec2(1.7, 2.3));',
  'col *= mix(0.84, 1.06, cloud);',
  'diffuseColor.rgb *= col;'
].join('\n');

export function buildTerrainAndEnvironment(scene, texLoader, models) {
  const group = new THREE.Group();
  group.name = 'Environment';

  const SEGS = 192;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGS, SEGS);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const splats = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getGroundHeight(x, z);
    pos.setY(i, y);

    const rx = getRiverX(z);
    const rw = getRiverHalfWidth(z);
    const distR = Math.abs(x - rx);

    const road = (distR > rw + 1.5) ? getRoadFactor(x, z) : 0;
    const riverMud = Math.max(0, Math.min(1, 1.0 - (distR - rw * 0.72) / 6.2));
    const forestNoise = fbm(x * 0.032 + 5.1, z * 0.032 - 8.2, 3);
    const grove = getGroveMask(x, z);
    const forest = Math.max(0, Math.min(1, Math.max((forestNoise - 0.44) * 2.1, grove * 1.15))) * (1 - road) * (1 - riverMud);
    const grass = Math.max(0.05, 1.0 - road - riverMud - forest * 0.80);

    const sum = grass + forest + road + riverMud + 1e-5;
    splats[i * 4 + 0] = grass / sum;
    splats[i * 4 + 1] = forest / sum;
    splats[i * 4 + 2] = road / sum;
    splats[i * 4 + 3] = riverMud / sum;
  }
  geo.computeVertexNormals();
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splats, 4));

  const tGrass  = prepTex(texLoader, './assets/textures/aerial_grass_rock_diff.jpg', true, 1);
  const tForest = prepTex(texLoader, './assets/textures/brown_mud_leaves_01_diff.jpg', true, 1);
  const tMud    = prepTex(texLoader, './assets/textures/brown_mud_diff.jpg', true, 1);
  const tRock   = prepTex(texLoader, './assets/textures/aerial_rocks_02_diff.jpg', true, 1);
  const tRoad   = prepTex(texLoader, './assets/textures/cobblestone_02_diff.jpg', true, 1);
  const tGrassNor = prepTex(texLoader, './assets/textures/aerial_grass_rock_nor.jpg', false, 24);

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    normalMap: tGrassNor,
    normalScale: new THREE.Vector2(0.95, 0.95),
  });

  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrass  = { value: tGrass };
    shader.uniforms.uForest = { value: tForest };
    shader.uniforms.uMud    = { value: tMud };
    shader.uniforms.uRock   = { value: tRock };
    shader.uniforms.uRoad   = { value: tRoad };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERT_COMMON)
      .replace('#include <begin_vertex>', VERT_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAG_COMMON)
      .replace('#include <map_fragment>', FRAG_MAP);
  };

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = 'Terrain';
  group.add(terrainMesh);

  // Realistic animated dark European river water
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterNor = prepTex(texLoader, './assets/textures/aerial_grass_rock_nor.jpg', false, 18);
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1d2a23'),
    roughness: 0.14,
    metalness: 0.36,
    normalMap: waterNor,
    normalScale: new THREE.Vector2(0.36, 0.36),
    transparent: true,
    opacity: 0.90,
    envMapIntensity: 1.25,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Detailed weathered stone arch bridges
  const matStone = new THREE.MeshStandardMaterial({
    map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2),
    normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2),
    roughnessMap: prepTex(texLoader, './assets/textures/castle_wall_slates_arm.jpg', false, 2),
    color: 0xa29c90,
    roughness: 0.90, metalness: 0.05,
  });
  const matCobble = new THREE.MeshStandardMaterial({
    map: prepTex(texLoader, './assets/textures/cobblestone_02_diff.jpg', true, 4),
    normalMap: prepTex(texLoader, './assets/textures/cobblestone_02_nor.jpg', false, 4),
    color: 0x7c776c,
    roughness: 0.88, metalness: 0.04,
  });
  const matSandbag = new THREE.MeshStandardMaterial({
    color: 0x85775b, roughness: 0.95, metalness: 0.02,
  });

  for (const b of BRIDGES) {
    const bg = new THREE.Group();
    const rx = getRiverX(b.z);
    const span = (getRiverHalfWidth(b.z) + 6.5) * 2;
    bg.position.set(rx, 0, b.z);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.65, b.width), matCobble);
    deck.position.y = b.deckY - 0.32;
    deck.castShadow = true; deck.receiveShadow = true;
    bg.add(deck);

    for (const side of [-1, 1]) {
      const pz = side * (b.width * 0.5 - 0.38);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(span, 1.05, 0.72), matStone);
      wall.position.set(0, b.deckY + 0.42, pz);
      wall.castShadow = true; wall.receiveShadow = true;
      bg.add(wall);

      const numP = 5;
      for (let i = 0; i < numP; i++) {
        const px = -span * 0.46 + (i / (numP - 1)) * span * 0.92;
        const post = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.28, 0.95), matStone);
        post.position.set(px, b.deckY + 0.50, pz);
        post.castShadow = true; post.receiveShadow = true;
        bg.add(post);
      }
    }

    for (const px of [-span * 0.32, 0, span * 0.32]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, b.deckY + 4.2, b.width + 1.2), matStone);
      pier.position.set(px, (b.deckY - 4.2) * 0.5, 0);
      pier.castShadow = true; pier.receiveShadow = true;
      bg.add(pier);
    }

    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 0.96, 0.55, 0.85), matStone);
      beam.position.set(0, b.deckY - 0.85, side * (b.width * 0.44));
      beam.castShadow = true; beam.receiveShadow = true;
      bg.add(beam);
    }
    for (const endSide of [-1, 1]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.55, b.width - 0.4), matCobble);
      ramp.position.set(endSide * (span * 0.5 + 1.8), b.deckY - 0.48, 0);
      ramp.rotation.z = -endSide * 0.08;
      ramp.castShadow = true; ramp.receiveShadow = true;
      bg.add(ramp);
    }

    for (const endX of [-span * 0.52, span * 0.52]) {
      for (const side of [-1, 1]) {
        const sb = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.78, 2.2), matSandbag);
        sb.position.set(endX, getHeight(rx + endX, b.z + side * (b.width * 0.36)) + 0.36, side * (b.width * 0.36));
        sb.castShadow = true; sb.receiveShadow = true;
        bg.add(sb);
      }
    }
    group.add(bg);
  }

  // Dense organic woodland groves (Pine + Oak), shrubs & boulders
  let seed = 1337;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const isClearForProp = (x, z, pad = 5.2) => {
    if (Math.abs(x) > HALF_WORLD - 6 || Math.abs(z) > HALF_WORLD - 6) return false;
    if (getRoadFactor(x, z) > 0.08) return false;
    const rx = getRiverX(z);
    if (Math.abs(x - rx) < getRiverHalfWidth(z) + pad) return false;
    if (Math.abs(x + 2) < 34 && Math.abs(z) < 22) return false;
    return true;
  };

  // Natural warm-olive color multipliers for pine needles (cancels blue-teal channel -> deep dark conifer green!)
  const pineTintPalette = [0x888f42, 0x7b853b, 0x929648, 0x737d37];

  const treePositions = [];
  // 1) Dense overlapping woodland groves around GROVE_CENTERS
  for (const g of GROVE_CENTERS) {
    let placedInGrove = 0;
    for (let attempt = 0; attempt < 95 && placedInGrove < 11; attempt++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * g.r;
      const x = g.x + Math.cos(ang) * rad;
      const z = g.z + Math.sin(ang) * rad;
      if (!isClearForProp(x, z, 5.0)) continue;
      let tooClose = false;
      for (const tp of treePositions) {
        if ((tp.x - x) ** 2 + (tp.z - z) ** 2 < 17) { tooClose = true; break; }
      }
      if (tooClose) continue;
      treePositions.push({ x, z, isPine: rand() < g.pineBias });
      placedInGrove++;
    }
  }
  // 2) A few organic edge/ridge trees to tie the valley together
  for (let attempt = 0; attempt < 260 && treePositions.length < 152; attempt++) {
    const x = (rand() * 2 - 1) * (HALF_WORLD - 9);
    const z = (rand() * 2 - 1) * (HALF_WORLD - 9);
    if (!isClearForProp(x, z, 5.5)) continue;
    const fn = fbm(x * 0.036 + 5.1, z * 0.036 - 8.2, 3);
    if (fn < 0.48 && rand() > 0.10) continue;
    let tooClose = false;
    for (const tp of treePositions) {
      if ((tp.x - x) ** 2 + (tp.z - z) ** 2 < 24) { tooClose = true; break; }
    }
    if (tooClose) continue;
    treePositions.push({ x, z, isPine: (fn > 0.56 || getGroundHeight(x, z) > 5.5) ? rand() < 0.72 : rand() < 0.40 });
  }

  for (let ti = 0; ti < treePositions.length; ti++) {
    const tp = treePositions[ti];
    const src = tp.isPine ? models.pineTree : models.oakTree;
    if (!src) continue;
    const clone = src.clone();
    const sc = (tp.isPine ? 0.88 : 0.84) + rand() * 0.44;
    clone.scale.set(sc, sc * (0.90 + rand() * 0.24), sc);
    clone.position.set(tp.x, getGroundHeight(tp.x, tp.z) - 0.18, tp.z);
    clone.rotation.y = rand() * Math.PI * 2;
    const pineHex = pineTintPalette[ti % pineTintPalette.length];
    const oakShade = new THREE.Color().setHSL(0.24 + (rand() - 0.5) * 0.04, 0.34, 0.24 + rand() * 0.06);
    clone.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.geometry && !o.geometry.attributes.normal) {
          o.geometry.computeVertexNormals();
        }
        const mName = (o.material && o.material.name) ? o.material.name : '';
        if (tp.isPine && (mName.includes('Foliage') || mName.includes('Pine'))) {
          o.material = o.material.clone();
          o.material.color.setHex(pineHex);
          o.material.roughness = 0.90;
          o.material.metalness = 0.0;
        } else if (!tp.isPine && (mName.includes('Foliage') || mName.includes('Oak'))) {
          o.material = o.material.clone();
          o.material.color.copy(oakShade);
          o.material.roughness = 0.88;
          o.material.metalness = 0.0;
        }
      }
    });
    group.add(clone);
  }

  // Shrubs clustered organically near woodland edges & riverbanks
  if (models.shrub) {
    let placedShrubs = 0;
    for (let attempt = 0; attempt < 420 && placedShrubs < 64; attempt++) {
      let x, z;
      if (placedShrubs < 42 && treePositions.length > 0) {
        const tp = treePositions[Math.floor(rand() * treePositions.length)];
        const ang = rand() * Math.PI * 2;
        const rad = 2.4 + rand() * 4.2;
        x = tp.x + Math.cos(ang) * rad;
        z = tp.z + Math.sin(ang) * rad;
      } else {
        x = (rand() * 2 - 1) * (HALF_WORLD - 10);
        z = (rand() * 2 - 1) * (HALF_WORLD - 10);
      }
      if (Math.abs(x) > HALF_WORLD - 8 || Math.abs(z) > HALF_WORLD - 8) continue;
      if (getRoadFactor(x, z) > 0.12) continue;
      if (getGroundHeight(x, z) < WATER_LEVEL + 0.45) continue;
      if (Math.abs(x + 2) < 28 && Math.abs(z) < 16) continue;
      const sh = models.shrub.clone();
      const sc = 0.72 + rand() * 0.78;
      sh.scale.setScalar(sc);
      sh.position.set(x, getGroundHeight(x, z) - 0.06, z);
      sh.rotation.y = rand() * Math.PI * 2;
      sh.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = o.material.clone();
          o.material.color.multiplyScalar(0.74);
        }
      });
      group.add(sh);
      placedShrubs++;
    }
  }

  const boulderPositions = [];
  if (models.boulder) {
    let placedBoulders = 0;
    for (let attempt = 0; attempt < 280 && placedBoulders < 28; attempt++) {
      const x = (rand() * 2 - 1) * (HALF_WORLD - 12);
      const z = (rand() * 2 - 1) * (HALF_WORLD - 12);
      if (getRoadFactor(x, z) > 0.12) continue;
      const y = getGroundHeight(x, z);
      const rx = getRiverX(z);
      const nearRiver = Math.abs(Math.abs(x - rx) - getRiverHalfWidth(z)) < 3.5;
      if (!nearRiver && y < 4.5) continue;
      const bld = models.boulder.clone();
      const sc = 0.85 + rand() * 1.45;
      bld.scale.set(sc, sc * (0.7 + rand() * 0.45), sc);
      bld.position.set(x, y - 0.25, z);
      bld.rotation.set(rand() * 0.3, rand() * Math.PI * 2, rand() * 0.3);
      bld.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      group.add(bld);
      boulderPositions.push({ x, z });
      placedBoulders++;
    }
  }

  // Soft, low-profile ground-hugging foliage concentrated ONLY along riverbanks,
  // woodland edges, boulders, and building edges (ZERO sparse dark X-crosses on open lawns!)
  const grassTex = prepTex(texLoader, './assets/textures/vfx_grass_card.png', true, 1);
  grassTex.wrapS = grassTex.wrapT = THREE.ClampToEdgeWrapping;

  const planes = [];
  for (let k = 0; k < 3; k++) {
    const p = new THREE.PlaneGeometry(0.86, 0.40);
    p.translate(0, 0.20, 0);
    p.rotateX(0.18);
    p.rotateY((k * Math.PI) / 3);
    planes.push(p);
  }
  const vCount = planes[0].attributes.position.count;
  const gPos = new Float32Array(vCount * 3 * 3);
  const gNor = new Float32Array(vCount * 3 * 3);
  const gUv  = new Float32Array(vCount * 2 * 3);
  const gIdx = [];
  for (let k = 0; k < 3; k++) {
    gPos.set(planes[k].attributes.position.array, k * vCount * 3);
    gUv.set(planes[k].attributes.uv.array, k * vCount * 2);
    // Point ALL normals upward (0,1,0) so grass blends seamlessly with terrain lighting (zero dark X shadows!)
    for (let v = 0; v < vCount; v++) {
      gNor[(k * vCount + v) * 3 + 0] = 0;
      gNor[(k * vCount + v) * 3 + 1] = 1;
      gNor[(k * vCount + v) * 3 + 2] = 0;
    }
    const base = k * vCount;
    gIdx.push(base + 0, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const tuftGeo = new THREE.BufferGeometry();
  tuftGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  tuftGeo.setAttribute('normal',   new THREE.BufferAttribute(gNor, 3));
  tuftGeo.setAttribute('uv',       new THREE.BufferAttribute(gUv, 2));
  tuftGeo.setIndex(gIdx);

  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    color: 0xcbd4a8,
    alphaTest: 0.40,
    side: THREE.DoubleSide,
    roughness: 0.94,
    metalness: 0.0,
  });

  const GRASS_COUNT = 950;
  const grassInst = new THREE.InstancedMesh(tuftGeo, grassMat, GRASS_COUNT);
  grassInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let gi = 0;

  const tryPlaceGrass = (x, z, scaleBoost = 1.0) => {
    if (gi >= GRASS_COUNT) return false;
    if (Math.abs(x) > HALF_WORLD - 6 || Math.abs(z) > HALF_WORLD - 6) return false;
    if (getRoadFactor(x, z) > 0.08) return false;
    const y = getGroundHeight(x, z);
    if (y < WATER_LEVEL + 0.35) return false;
    const sc = (0.62 + rand() * 0.65) * scaleBoost;
    dummy.position.set(x, y - 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(sc, sc * (0.72 + rand() * 0.45), sc);
    dummy.updateMatrix();
    grassInst.setMatrixAt(gi, dummy.matrix);
    const s = 0.92 + rand() * 0.22;
    color.setRGB(s * 0.88, s * 0.96, s * 0.74);
    grassInst.setColorAt(gi, color);
    gi++;
    return true;
  };

  // A) Riverbank reeds & bankside grass
  for (let i = 0; i < 420 && gi < 360; i++) {
    const z = (rand() * 2 - 1) * (HALF_WORLD - 8);
    const rx = getRiverX(z);
    const rw = getRiverHalfWidth(z);
    const side = rand() < 0.5 ? -1 : 1;
    const x = rx + side * (rw + 0.8 + rand() * 3.4);
    tryPlaceGrass(x, z, 1.08);
  }
  // B) Woodland edge & under-tree undergrowth
  for (let i = 0; i < 520 && gi < 740; i++) {
    const tp = treePositions[Math.floor(rand() * treePositions.length)];
    if (!tp) break;
    const ang = rand() * Math.PI * 2;
    const rad = 1.4 + rand() * 3.8;
    tryPlaceGrass(tp.x + Math.cos(ang) * rad, tp.z + Math.sin(ang) * rad, 0.95);
  }
  // C) Around boulders
  for (const bp of boulderPositions) {
    for (let k = 0; k < 5 && gi < GRASS_COUNT; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = 1.1 + rand() * 2.2;
      tryPlaceGrass(bp.x + Math.cos(ang) * rad, bp.z + Math.sin(ang) * rad, 0.92);
    }
  }
  // D) Subtle foundation weeds along Kestrel village building perimeters
  const townAnchors = [
    [-24,-12],[-22,11],[-44,-14],[-45,12],[-31,-26],[-25,27],
    [22,-11],[24,12],[44,-12],[45,13],[28,28],[26,-28],[-24,-43],[22,-42],
  ];
  for (const [bx, bz] of townAnchors) {
    for (let k = 0; k < 6 && gi < GRASS_COUNT; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = 5.4 + rand() * 1.8;
      tryPlaceGrass(bx + Math.cos(ang) * rad, bz + Math.sin(ang) * rad, 0.85);
    }
  }

  grassInst.count = gi;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  group.add(grassInst);

  scene.add(group);

  return {
    group,
    terrainMesh,
    waterMesh,
    update(dt, time) {
      waterNor.offset.x = (time * 0.018) % 1;
      waterNor.offset.y = (time * 0.055) % 1;
    }
  };
}
