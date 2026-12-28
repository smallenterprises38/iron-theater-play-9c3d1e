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
  'vec2 uvA = vWorldPos.xz * 0.11;',
  'vec2 uvB = vWorldPos.xz * 0.037 + vec2(3.1, 7.4);',
  'vec2 uvRoad = vWorldPos.xz * 0.19;',
  'vec3 cGrass  = mix(texture2D(uGrass, uvA).rgb, texture2D(uGrass, uvB * 1.4).rgb, 0.38);',
  'vec3 cForest = mix(texture2D(uForest, uvA * 1.05).rgb, texture2D(uForest, uvB).rgb, 0.35);',
  'vec3 cMud    = texture2D(uMud, uvA * 1.15).rgb;',
  'vec3 cRock   = mix(texture2D(uRock, uvA * 0.9).rgb, texture2D(uRock, uvB * 1.1).rgb, 0.4);',
  'vec3 cRoad   = texture2D(uRoad, uvRoad).rgb * 0.92;',
  'float macro = vnoise(vWorldPos.xz * 0.025);',
  'float micro = vnoise(vWorldPos.xz * 0.095 + 12.0);',
  'cGrass *= mix(vec3(0.42, 0.56, 0.34), vec3(0.64, 0.70, 0.44), macro * 0.7 + micro * 0.3);',
  'cForest *= vec3(0.58, 0.64, 0.48);',
  'cRoad *= vec3(0.72, 0.70, 0.66);',
  'vec4 w = vSplat;',
  'vec3 col = cGrass * w.r + cForest * w.g + cRoad * w.b + cMud * w.a;',
  'float slope = clamp((1.0 - vWorldNorm.y) * 3.8 - 0.25, 0.0, 1.0);',
  'col = mix(col, cRock * 0.88, slope * (1.0 - w.b * 0.8));',
  'float wet = 1.0 - smoothstep(-1.4, 0.35, vWorldPos.y);',
  'col *= mix(1.0, 0.52, wet);',
  'float cloud = vnoise(vWorldPos.xz * 0.014 + vec2(1.7, 2.3));',
  'col *= mix(0.86, 1.06, cloud);',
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
    const riverMud = Math.max(0, Math.min(1, 1.0 - (distR - rw * 0.7) / 6.5));
    const forestNoise = fbm(x * 0.032 + 5.1, z * 0.032 - 8.2, 3);
    const forest = Math.max(0, Math.min(1, (forestNoise - 0.42) * 2.4)) * (1 - road) * (1 - riverMud);
    const grass = Math.max(0.05, 1.0 - road - riverMud - forest * 0.75);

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
    roughness: 0.90,
    metalness: 0.02,
    normalMap: tGrassNor,
    normalScale: new THREE.Vector2(0.85, 0.85),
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

  // Realistic animated river water
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterNor = prepTex(texLoader, './assets/textures/aerial_grass_rock_nor.jpg', false, 18);
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#24322b'),
    roughness: 0.16,
    metalness: 0.32,
    normalMap: waterNor,
    normalScale: new THREE.Vector2(0.32, 0.32),
    transparent: true,
    opacity: 0.88,
    envMapIntensity: 1.35,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Detailed stone arch bridges
  const matStone = new THREE.MeshStandardMaterial({
    map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2),
    normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2),
    roughnessMap: prepTex(texLoader, './assets/textures/castle_wall_slates_arm.jpg', false, 2),
    roughness: 0.88, metalness: 0.05,
  });
  const matCobble = new THREE.MeshStandardMaterial({
    map: prepTex(texLoader, './assets/textures/cobblestone_02_diff.jpg', true, 4),
    normalMap: prepTex(texLoader, './assets/textures/cobblestone_02_nor.jpg', false, 4),
    roughness: 0.85, metalness: 0.04,
  });
  const matSandbag = new THREE.MeshStandardMaterial({
    color: 0x9c8c6e, roughness: 0.94, metalness: 0.02,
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
      ramp.receiveShadow = true;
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

  // Trees, Poly Haven shrubs, boulders & instanced meadow grass
  let seed = 1337;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const isClearForProp = (x, z, pad = 5.5) => {
    if (Math.abs(x) > HALF_WORLD - 6 || Math.abs(z) > HALF_WORLD - 6) return false;
    if (getRoadFactor(x, z) > 0.08) return false;
    const rx = getRiverX(z);
    if (Math.abs(x - rx) < getRiverHalfWidth(z) + pad) return false;
    if (Math.abs(x + 2) < 34 && Math.abs(z) < 22) return false;
    return true;
  };

  const treePositions = [];
  for (let attempt = 0; attempt < 650 && treePositions.length < 96; attempt++) {
    const x = (rand() * 2 - 1) * (HALF_WORLD - 8);
    const z = (rand() * 2 - 1) * (HALF_WORLD - 8);
    if (!isClearForProp(x, z, 5.2)) continue;
    const fn = fbm(x * 0.036 + 5.1, z * 0.036 - 8.2, 3);
    if (fn < 0.43 && rand() > 0.14) continue;
    let tooClose = false;
    for (const tp of treePositions) {
      if ((tp.x - x) ** 2 + (tp.z - z) ** 2 < 34) { tooClose = true; break; }
    }
    if (tooClose) continue;
    treePositions.push({ x, z, isPine: (fn > 0.56 || getGroundHeight(x, z) > 5.5) ? rand() < 0.72 : rand() < 0.38 });
  }

  for (const tp of treePositions) {
    const src = tp.isPine ? models.pineTree : models.oakTree;
    if (!src) continue;
    const clone = src.clone();
    const sc = (tp.isPine ? 0.85 : 0.82) + rand() * 0.42;
    clone.scale.set(sc, sc * (0.92 + rand() * 0.2), sc);
    clone.position.set(tp.x, getGroundHeight(tp.x, tp.z) - 0.15, tp.z);
    clone.rotation.y = rand() * Math.PI * 2;
    clone.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    group.add(clone);
  }

  if (models.shrub) {
    let placedShrubs = 0;
    for (let attempt = 0; attempt < 360 && placedShrubs < 56; attempt++) {
      const x = (rand() * 2 - 1) * (HALF_WORLD - 10);
      const z = (rand() * 2 - 1) * (HALF_WORLD - 10);
      if (getRoadFactor(x, z) > 0.15) continue;
      if (getGroundHeight(x, z) < WATER_LEVEL + 0.45) continue;
      if (Math.abs(x + 2) < 28 && Math.abs(z) < 16) continue;
      const sh = models.shrub.clone();
      const sc = 0.75 + rand() * 0.85;
      sh.scale.setScalar(sc);
      sh.position.set(x, getGroundHeight(x, z) - 0.05, z);
      sh.rotation.y = rand() * Math.PI * 2;
      sh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      group.add(sh);
      placedShrubs++;
    }
  }

  if (models.boulder) {
    let placedBoulders = 0;
    for (let attempt = 0; attempt < 260 && placedBoulders < 26; attempt++) {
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
      placedBoulders++;
    }
  }

  const grassTex = prepTex(texLoader, './assets/textures/vfx_grass_card.png', true, 1);
  grassTex.wrapS = grassTex.wrapT = THREE.ClampToEdgeWrapping;
  const p1 = new THREE.PlaneGeometry(1.45, 0.82);
  p1.translate(0, 0.34, 0);
  const p2 = p1.clone();
  p2.rotateY(Math.PI * 0.5);
  const gPos = new Float32Array(p1.attributes.position.array.length * 2);
  gPos.set(p1.attributes.position.array, 0);
  gPos.set(p2.attributes.position.array, p1.attributes.position.array.length);
  const gUv = new Float32Array(p1.attributes.uv.array.length * 2);
  gUv.set(p1.attributes.uv.array, 0);
  gUv.set(p2.attributes.uv.array, p1.attributes.uv.array.length);
  const gIdx = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7];
  const tuftGeo = new THREE.BufferGeometry();
  tuftGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  tuftGeo.setAttribute('uv', new THREE.BufferAttribute(gUv, 2));
  tuftGeo.setIndex(gIdx);
  tuftGeo.computeVertexNormals();

  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
  });

  const GRASS_COUNT = 3200;
  const grassInst = new THREE.InstancedMesh(tuftGeo, grassMat, GRASS_COUNT);
  grassInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let gi = 0;
  for (let attempt = 0; attempt < 9500 && gi < GRASS_COUNT; attempt++) {
    const x = (rand() * 2 - 1) * (HALF_WORLD - 6);
    const z = (rand() * 2 - 1) * (HALF_WORLD - 6);
    if (getRoadFactor(x, z) > 0.14) continue;
    const y = getGroundHeight(x, z);
    if (y < WATER_LEVEL + 0.55) continue;
    const sc = 0.65 + rand() * 0.95;
    dummy.position.set(x, y - 0.04, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(sc, sc * (0.75 + rand() * 0.55), sc);
    dummy.updateMatrix();
    grassInst.setMatrixAt(gi, dummy.matrix);
    const shade = 0.62 + rand() * 0.34;
    color.setRGB(shade * (0.94 + rand() * 0.12), shade, shade * 0.86);
    grassInst.setColorAt(gi, color);
    gi++;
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
