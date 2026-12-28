import * as THREE from 'three';
import { getGroundHeight } from './terrain.js';

function prepTex(loader, path, isColor = true, rx = 2, ry = 2) {
  const t = loader.load(path);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BUILDING_SPECS = [
  { id: 'b01', name: 'Kestrel Town Hall',   x: -24, z: -12, w: 11.5, d: 8.2, h: 7.4, style: 'brick',   roof: 'clay',  rot: 0.04,  stories: 2 },
  { id: 'b02', name: 'West Corner House',   x: -22, z:  11, w:  8.4, d: 6.8, h: 6.2, style: 'plaster', roof: 'slate', rot: -0.05, stories: 2 },
  { id: 'b03', name: 'Kestrel Church',      x: -44, z: -14, w:  9.2, d:14.5, h: 7.6, style: 'stone',   roof: 'slate', rot: 0.02,  stories: 2, church: true },
  { id: 'b04', name: 'Baker Rowhouse',      x: -45, z:  12, w:  8.8, d: 6.5, h: 5.8, style: 'brick',   roof: 'clay',  rot: 0.12,  stories: 2 },
  { id: 'b05', name: 'West Courtyard Inn',  x: -31, z: -26, w:  9.6, d: 7.0, h: 6.0, style: 'plaster', roof: 'clay',  rot: 0.0,   stories: 2 },
  { id: 'b06', name: 'Riverfront Mill',     x: -25, z:  27, w: 10.2, d: 7.2, h: 6.6, style: 'stone',   roof: 'slate', rot: -0.14, stories: 2 },
  { id: 'b07', name: 'Bridgehead Manor',    x:  22, z: -11, w: 10.4, d: 7.4, h: 6.8, style: 'plaster', roof: 'clay',  rot: -0.06, stories: 2 },
  { id: 'b08', name: 'East Depot',          x:  24, z:  12, w: 11.2, d: 7.6, h: 6.2, style: 'brick',   roof: 'slate', rot: 0.05,  stories: 2 },
  { id: 'b09', name: 'Clockmaker House',    x:  44, z: -12, w:  8.2, d: 6.6, h: 6.0, style: 'brick',   roof: 'clay',  rot: 0.08,  stories: 2 },
  { id: 'b10', name: 'East Apothecary',     x:  45, z:  13, w:  8.6, d: 6.8, h: 5.8, style: 'plaster', roof: 'slate', rot: -0.10, stories: 2 },
  { id: 'b11', name: 'Old Granary',         x:  28, z:  28, w:  9.8, d: 6.8, h: 5.6, style: 'stone',   roof: 'clay',  rot: 0.16,  stories: 2 },
  { id: 'b12', name: 'North Town Villa',    x:  26, z: -28, w:  8.8, d: 6.6, h: 6.2, style: 'plaster', roof: 'clay',  rot: -0.08, stories: 2 },
  { id: 'b13', name: 'North Tollhouse',     x: -24, z: -43, w:  7.8, d: 6.0, h: 5.2, style: 'stone',   roof: 'slate', rot: 0.05,  stories: 2 },
  { id: 'b14', name: 'North Farmhouse',     x:  22, z: -42, w:  9.4, d: 6.4, h: 5.4, style: 'brick',   roof: 'clay',  rot: -0.12, stories: 2 },
  { id: 'b15', name: 'North Barn',          x:  38, z: -62, w: 10.6, d: 7.0, h: 5.2, style: 'stone',   roof: 'clay',  rot: 0.22,  stories: 1 },
  { id: 'b16', name: 'West Crossroads',     x: -54, z: -44, w:  8.6, d: 6.4, h: 5.6, style: 'plaster', roof: 'slate', rot: -0.04, stories: 2 },
  { id: 'b17', name: 'NE Hilltop Bunker',   x:  62, z: -54, w:  9.0, d: 7.2, h: 3.6, style: 'bunker',  roof: 'flat',  rot: -0.45, stories: 1 },
  { id: 'b18', name: 'SW Stone Farmstead',  x: -60, z:  48, w: 10.2, d: 6.8, h: 5.6, style: 'stone',   roof: 'clay',  rot: 0.30,  stories: 2 },
  { id: 'b19', name: 'SW Timber Barn',      x: -48, z:  56, w:  9.0, d: 6.4, h: 4.8, style: 'brick',   roof: 'slate', rot: -0.22, stories: 1 },
  { id: 'b20', name: 'SE Ridge Bunker',     x:  60, z:  50, w:  8.8, d: 7.0, h: 3.5, style: 'bunker',  roof: 'flat',  rot: 0.42,  stories: 1 },
];

export function buildVillageAndProps(scene, texLoader) {
  const group = new THREE.Group();
  group.name = 'Buildings';

  const mats = {
    brick: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/brick_wall_001_diff.jpg', true, 2.5, 1.8),
      normalMap: prepTex(texLoader, './assets/textures/brick_wall_001_nor.jpg', false, 2.5, 1.8),
      roughnessMap: prepTex(texLoader, './assets/textures/brick_wall_001_arm.jpg', false, 2.5, 1.8),
      color: 0xd8cfc6,
      roughness: 0.88, metalness: 0.04,
    }),
    plaster: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/beige_wall_001_diff.jpg', true, 2.2, 1.6),
      normalMap: prepTex(texLoader, './assets/textures/beige_wall_001_nor.jpg', false, 2.2, 1.6),
      roughnessMap: prepTex(texLoader, './assets/textures/beige_wall_001_arm.jpg', false, 2.2, 1.6),
      color: 0xcbc2b2,
      roughness: 0.90, metalness: 0.02,
    }),
    stone: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2.4, 1.8),
      normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2.4, 1.8),
      roughnessMap: prepTex(texLoader, './assets/textures/castle_wall_slates_arm.jpg', false, 2.4, 1.8),
      color: 0xb5afa3,
      roughness: 0.88, metalness: 0.05,
    }),
    stoneTrim: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 1.2, 0.5),
      color: 0x9c968b,
      roughness: 0.90, metalness: 0.04,
    }),
    bunker: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2.0, 1.2),
      normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2.0, 1.2),
      color: 0x7e7d75, roughness: 0.92, metalness: 0.06,
    }),
    clay: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_diff.jpg', true, 3.0, 2.2),
      normalMap: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_nor.jpg', false, 3.0, 2.2),
      roughnessMap: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_arm.jpg', false, 3.0, 2.2),
      color: 0xc29e88,
      roughness: 0.84, metalness: 0.05,
    }),
    slate: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_diff.jpg', true, 3.0, 2.2),
      normalMap: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_nor.jpg', false, 3.0, 2.2),
      roughnessMap: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_arm.jpg', false, 3.0, 2.2),
      color: 0x8e9396,
      roughness: 0.82, metalness: 0.08,
    }),
    trimWood:  new THREE.MeshStandardMaterial({ color: 0x3b2d21, roughness: 0.88, metalness: 0.04 }),
    doorWood:  new THREE.MeshStandardMaterial({ color: 0x2e2218, roughness: 0.86, metalness: 0.06 }),
    mullion:   new THREE.MeshStandardMaterial({ color: 0x23201c, roughness: 0.78, metalness: 0.12 }),
    shutter:   new THREE.MeshStandardMaterial({ color: 0x2e3b30, roughness: 0.86, metalness: 0.05 }),
    glass:     new THREE.MeshStandardMaterial({ color: 0x161b1e, roughness: 0.15, metalness: 0.35 }),
    glassWarm: new THREE.MeshStandardMaterial({ color: 0x201c16, emissive: 0x3b260e, emissiveIntensity: 0.28, roughness: 0.16, metalness: 0.35 }),
    charred:   new THREE.MeshStandardMaterial({ color: 0x1e1b18, roughness: 0.96, metalness: 0.02 }),
    scorch:    new THREE.MeshStandardMaterial({ color: 0x282420, roughness: 0.96, metalness: 0.02 }),
    rubble:    new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/brick_wall_001_diff.jpg', true, 2, 2),
      normalMap: prepTex(texLoader, './assets/textures/brick_wall_001_nor.jpg', false, 2, 2),
      color: 0x6c6056, roughness: 0.95, metalness: 0.02,
    }),
    sandbag:   new THREE.MeshStandardMaterial({ color: 0x87785c, roughness: 0.95, metalness: 0.02 }),
  };

  const scorchTex = prepTex(texLoader, './assets/textures/vfx_crater.png', true, 1, 1);
  scorchTex.wrapS = scorchTex.wrapT = THREE.ClampToEdgeWrapping;
  const scorchDecalMat = new THREE.MeshBasicMaterial({
    map: scorchTex, color: 0x2a2520, transparent: true, opacity: 0.82, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });

  function makeGableRoof(w, d, roofH, mat) {
    const hw = w * 0.5 + 0.52;
    const hd = d * 0.5 + 0.52;
    const g = new THREE.Group();
    const slopeLen = Math.hypot(hd, roofH);
    const angle = Math.atan2(roofH, hd);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.22, slopeLen), mat);
      panel.position.set(0, roofH * 0.5, side * hd * 0.5);
      panel.rotation.x = side * angle;
      panel.castShadow = true; panel.receiveShadow = true;
      g.add(panel);

      // Lower eave fascia board trim
      const eave = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.08, 0.26, 0.14), mats.trimWood);
      eave.position.set(0, -0.04, side * (hd - 0.04));
      eave.castShadow = true; eave.receiveShadow = true;
      g.add(eave);

      // Gable verge trim boards on left/right ends
      for (const endX of [-1, 1]) {
        const verge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, slopeLen + 0.08), mats.trimWood);
        verge.position.set(endX * (hw - 0.04), roofH * 0.5 - 0.04, side * hd * 0.5);
        verge.rotation.x = side * angle;
        verge.castShadow = true;
        g.add(verge);
      }
    }
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.12, 0.28, 0.34), mats.trimWood);
    ridge.position.set(0, roofH + 0.04, 0);
    ridge.castShadow = true;
    g.add(ridge);
    return g;
  }

  function makeGableTriangles(w, d, roofH, wallMat) {
    const shape = new THREE.Shape();
    shape.moveTo(-d * 0.5, 0);
    shape.lineTo(d * 0.5, 0);
    shape.lineTo(0, roofH);
    shape.closePath();
    const g = new THREE.Group();
    const triGeo = new THREE.ShapeGeometry(shape);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(triGeo, wallMat);
      m.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      m.position.x = side * (w * 0.5 - 0.02);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  // Detailed recessed architectural window with reflective glass, + mullions, lintel, sill & shutters
  function addWindow(parent, wx, wy, wallZ, side, warm) {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wallZ);
    const out = side; // +1 for front (+Z), -1 for back (-Z)

    // Recessed dark reflective glass pane
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.00, 1.42, 0.05), warm ? mats.glassWarm : mats.glass);
    pane.position.z = out * 0.03;
    wg.add(pane);

    // Outer recessed window frame (4 bars projecting proud of glass)
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.09, 0.14), mats.trimWood);
    frameTop.position.set(0, 0.72, out * 0.06);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.14), mats.trimWood);
    frameBot.position.set(0, -0.71, out * 0.06);
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.46, 0.14), mats.trimWood);
    frameL.position.set(-0.53, 0, out * 0.06);
    const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.46, 0.14), mats.trimWood);
    frameR.position.set(0.53, 0, out * 0.06);
    wg.add(frameTop, frameBot, frameL, frameR);

    // Crisp dark + mullion crossbars
    const mulV = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.38, 0.08), mats.mullion);
    mulV.position.set(0, 0, out * 0.065);
    const mulH = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.055, 0.08), mats.mullion);
    mulH.position.set(0, 0.08, out * 0.065);
    wg.add(mulV, mulH);

    // Stone lintel (top) and projecting stone sill (bottom)
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.18, 0.22), mats.stoneTrim);
    lintel.position.set(0, 0.84, out * 0.09);
    lintel.castShadow = true; lintel.receiveShadow = true;
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.15, 0.28), mats.stoneTrim);
    sill.position.set(0, -0.80, out * 0.12);
    sill.castShadow = true; sill.receiveShadow = true;
    wg.add(lintel, sill);

    // Weathered dark wood shutters
    for (const ss of [-1, 1]) {
      const shut = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.46, 0.07), mats.shutter);
      shut.position.set(ss * 0.77, 0, out * 0.07);
      shut.castShadow = true; shut.receiveShadow = true;
      wg.add(shut);
    }
    parent.add(wg);
  }

  // Detailed recessed paneled wooden door with frame, lintel & stone steps
  function addDoor(parent, wx, wallZ, side) {
    const dg = new THREE.Group();
    dg.position.set(wx, 1.42, wallZ);
    const out = side;

    // Recessed dark oak door leaf
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.26, 2.24, 0.06), mats.doorWood);
    leaf.position.z = out * 0.03;
    dg.add(leaf);

    // Raised wooden door panels (upper + lower)
    const pUp = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 0.05), mats.trimWood);
    pUp.position.set(0, 0.44, out * 0.06);
    const pLo = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.82, 0.05), mats.trimWood);
    pLo.position.set(0, -0.48, out * 0.06);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.09), mats.mullion);
    handle.position.set(0.46, -0.05, out * 0.08);
    dg.add(pUp, pLo, handle);

    // Outer recessed timber surround
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.36, 0.18), mats.trimWood);
    jambL.position.set(-0.68, 0, out * 0.08);
    const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.36, 0.18), mats.trimWood);
    jambR.position.set(0.68, 0, out * 0.08);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.14, 0.18), mats.trimWood);
    head.position.set(0, 1.15, out * 0.08);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.22, 0.26), mats.stoneTrim);
    lintel.position.set(0, 1.30, out * 0.10);
    lintel.castShadow = true; lintel.receiveShadow = true;
    dg.add(jambL, jambR, head, lintel);

    // Stone threshold steps
    const step1 = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.28, 0.68), mats.stoneTrim);
    step1.position.set(0, -1.08, out * 0.34);
    step1.castShadow = true; step1.receiveShadow = true;
    const step2 = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.18, 0.96), mats.stoneTrim);
    step2.position.set(0, -1.24, out * 0.44);
    step2.receiveShadow = true;
    dg.add(step1, step2);

    parent.add(dg);
  }

  // Jagged broken masonry wall generator for realistic CoH3 ruins
  function makeJaggedWall(length, maxH, thickness, wallMat, seedOffset) {
    const shape = new THREE.Shape();
    const half = length * 0.5;
    shape.moveTo(-half, 0);
    const segs = 6;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = -half + t * length;
      const arch = 1.0 - Math.abs(t - 0.5) * 0.95;
      const jag = 0.42 + 0.58 * Math.abs(Math.sin((i + seedOffset) * 2.15));
      const y = Math.max(0.45, maxH * arch * jag);
      shape.lineTo(x, y);
    }
    shape.lineTo(half, 0);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.translate(0, 0, -thickness * 0.5);
    const m = new THREE.Mesh(geo, wallMat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  const buildings = [];

  for (let bi = 0; bi < BUILDING_SPECS.length; bi++) {
    const spec = BUILDING_SPECS[bi];
    const root = new THREE.Group();
    const gy = getGroundHeight(spec.x, spec.z);
    root.position.set(spec.x, gy, spec.z);
    root.rotation.y = spec.rot;

    const wallMat = mats[spec.style] || mats.brick;
    const roofMat = mats[spec.roof] || mats.clay;

    const intact = new THREE.Group();

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.42, 2.2, spec.d + 0.42), mats.stone);
    plinth.position.y = -0.78;
    plinth.castShadow = true; plinth.receiveShadow = true;
    intact.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), wallMat);
    body.position.y = spec.h * 0.5 + 0.25;
    body.castShadow = true; body.receiveShadow = true;
    intact.add(body);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.34, 0.24, spec.d + 0.34), mats.stoneTrim);
    cornice.position.y = spec.h + 0.22;
    cornice.castShadow = true; cornice.receiveShadow = true;
    intact.add(cornice);

    const cols = Math.max(2, Math.floor(spec.w / 2.7));
    const rows = spec.stories;
    if (spec.style === 'bunker') {
      for (const side of [-1, 1]) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.65, 0.48, 0.22), mats.charred);
        slit.position.set(0, 2.2, side * (spec.d * 0.5 + 0.02));
        intact.add(slit);
      }
      const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.5, 0.45, spec.d + 0.5), mats.bunker);
      lip.position.y = spec.h + 0.4;
      lip.castShadow = true; lip.receiveShadow = true;
      intact.add(lip);
    } else {
      for (const side of [-1, 1]) {
        const fz = side * (spec.d * 0.5);
        for (let r = 0; r < rows; r++) {
          const wy = 1.85 + r * 2.75;
          if (wy > spec.h - 0.5) continue;
          for (let c = 0; c < cols; c++) {
            const wx = -spec.w * 0.36 + (cols === 1 ? 0 : (c / (cols - 1)) * spec.w * 0.72);
            if (r === 0 && c === Math.floor(cols / 2) && side === 1) {
              addDoor(intact, wx, fz, side);
              continue;
            }
            const warm = ((c + r + bi) % 6 === 0);
            addWindow(intact, wx, wy, fz, side, warm);
          }
        }
      }

      const roofH = Math.min(3.4, spec.d * 0.42);
      const roof = makeGableRoof(spec.w, spec.d, roofH, roofMat);
      roof.position.y = spec.h + 0.25;
      intact.add(roof);
      const gables = makeGableTriangles(spec.w, spec.d, roofH, wallMat);
      gables.position.y = spec.h + 0.25;
      intact.add(gables);

      // Brick chimney with stone cap + terracotta flue pots
      const chimX = spec.w * 0.28, chimZ = -spec.d * 0.18;
      const chimY = spec.h + roofH * 0.85;
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.3, 0.95), mats.brick);
      chim.position.set(chimX, chimY, chimZ);
      chim.castShadow = true; chim.receiveShadow = true;
      intact.add(chim);
      const chimCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.16, 1.12), mats.stoneTrim);
      chimCap.position.set(chimX, chimY + 1.18, chimZ);
      chimCap.castShadow = true;
      intact.add(chimCap);
      for (const px of [-0.22, 0.22]) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.36, 8), mats.clay);
        pot.position.set(chimX + px, chimY + 1.40, chimZ);
        pot.castShadow = true;
        intact.add(pot);
      }

      if (spec.church) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 14.5, 4.4), mats.stone);
        tower.position.set(0, 7.5, spec.d * 0.36);
        tower.castShadow = true; tower.receiveShadow = true;
        intact.add(tower);
        const belfry = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 4.6), mats.charred);
        belfry.position.set(0, 12.6, spec.d * 0.36);
        intact.add(belfry);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(3.2, 7.2, 4), mats.slate);
        spire.rotation.y = Math.PI * 0.25;
        spire.position.set(0, 18.3, spec.d * 0.36);
        spire.castShadow = true; spire.receiveShadow = true;
        intact.add(spire);
      }
    }
    root.add(intact);

    // Damaged scorch overlay
    const dmgOverlay = new THREE.Group();
    dmgOverlay.visible = false;
    const sc1 = new THREE.Mesh(new THREE.PlaneGeometry(spec.w * 0.55, spec.h * 0.55), scorchDecalMat);
    sc1.position.set(spec.w * 0.14, spec.h * 0.55, spec.d * 0.5 + 0.08);
    dmgOverlay.add(sc1);
    const sc2 = new THREE.Mesh(new THREE.PlaneGeometry(spec.w * 0.5, spec.h * 0.5), scorchDecalMat);
    sc2.rotation.y = Math.PI;
    sc2.position.set(-spec.w * 0.12, spec.h * 0.48, -(spec.d * 0.5 + 0.08));
    dmgOverlay.add(sc2);
    root.add(dmgOverlay);

    // Realistic CoH3 Ruined State: irregular jagged masonry walls, charred timber beams,
    // organic heaped brick/stone rubble piles blending into scorched dirt (ZERO flat grey square slab!)
    const ruined = new THREE.Group();
    ruined.visible = false;

    // Organic circular scorched dirt ground patch (NO rectangular slab!)
    const scorchPatch = new THREE.Mesh(new THREE.PlaneGeometry(spec.w * 1.42, spec.d * 1.45), scorchDecalMat);
    scorchPatch.rotation.x = -Math.PI * 0.5;
    scorchPatch.position.y = 0.07;
    ruined.add(scorchPatch);

    // 4 jagged collapsed masonry wall sections
    const wNorth = makeJaggedWall(spec.w * 0.68, spec.h * 0.54, 0.56, wallMat, bi * 1.3 + 0.5);
    wNorth.position.set(-spec.w * 0.14, -0.15, -spec.d * 0.45);
    ruined.add(wNorth);

    const wWest = makeJaggedWall(spec.d * 0.62, spec.h * 0.48, 0.56, wallMat, bi * 1.7 + 1.2);
    wWest.rotation.y = Math.PI * 0.5;
    wWest.position.set(-spec.w * 0.46, -0.15, -spec.d * 0.15);
    ruined.add(wWest);

    const wEast = makeJaggedWall(spec.d * 0.52, spec.h * 0.36, 0.54, wallMat, bi * 2.1 + 2.4);
    wEast.rotation.y = Math.PI * 0.5;
    wEast.position.set(spec.w * 0.45, -0.15, spec.d * 0.20);
    ruined.add(wEast);

    const wSouth = makeJaggedWall(spec.w * 0.46, spec.h * 0.28, 0.52, wallMat, bi * 0.9 + 3.1);
    wSouth.position.set(spec.w * 0.22, -0.15, spec.d * 0.45);
    ruined.add(wSouth);

    // Charred fallen roof timber beams angled into the collapsed center
    for (let bIdx = 0; bIdx < 6; bIdx++) {
      const len = 3.2 + (bIdx % 3) * 1.1;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.22), mats.charred);
      const ang = bIdx * 1.05 + bi * 0.4;
      beam.position.set(Math.cos(ang) * spec.w * 0.18, 0.65 + (bIdx % 3) * 0.35, Math.sin(ang) * spec.d * 0.18);
      beam.rotation.set(0.28 + (bIdx % 2) * 0.22, ang, 0.25 + (bIdx % 3) * 0.18);
      beam.castShadow = true; beam.receiveShadow = true;
      ruined.add(beam);
    }

    // Organic heaped brick/stone rubble mounds spilling naturally onto the ground
    for (let k = 0; k < 26; k++) {
      const a = k * 2.39996 + bi * 0.3;
      const normR = Math.sqrt((k + 0.5) / 26);
      const rx = Math.cos(a) * normR * spec.w * 0.52;
      const rz = Math.sin(a) * normR * spec.d * 0.52;
      const moundH = (1.0 - normR * 0.85) * 1.35;
      const chunkR = 0.42 + ((k * 7) % 5) * 0.18;
      const rMat = k % 4 === 0 ? mats.charred : (k % 3 === 0 ? mats.stone : mats.rubble);
      const rb = new THREE.Mesh(new THREE.DodecahedronGeometry(chunkR, 0), rMat);
      rb.position.set(rx, Math.max(0.12, moundH * 0.55 + (k % 3) * 0.14), rz);
      rb.scale.set(1.25, 0.58 + (k % 2) * 0.22, 1.05);
      rb.rotation.set(k * 0.5, k * 1.1, k * 0.3);
      rb.castShadow = true; rb.receiveShadow = true;
      ruined.add(rb);
    }
    root.add(ruined);

    if (spec.style !== 'bunker') {
      const wallCover = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.72, 1.05, 0.48), mats.stone);
      wallCover.position.set(0, 0.55, spec.d * 0.5 + 2.3);
      wallCover.castShadow = true; wallCover.receiveShadow = true;
      root.add(wallCover);
    } else {
      for (const side of [-1, 1]) {
        const sb = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.95, 1.1), mats.sandbag);
        sb.position.set(side * 2.5, 0.45, spec.d * 0.5 + 1.8);
        sb.castShadow = true; sb.receiveShadow = true;
        root.add(sb);
      }
    }

    group.add(root);

    const bObj = {
      ...spec,
      y: gy,
      radius: Math.max(spec.w, spec.d) * 0.56,
      hp: spec.style === 'bunker' ? 420 : 240,
      maxHp: spec.style === 'bunker' ? 420 : 240,
      state: 'intact',
      root, intact, dmgOverlay, ruined,
      smokeTimer: 0,
      damage(amount, vfx) {
        if (this.state === 'ruined') return;
        this.hp = Math.max(0, this.hp - amount);
        if (this.hp <= 0) {
          this.state = 'ruined';
          this.intact.visible = false;
          this.dmgOverlay.visible = false;
          this.ruined.visible = true;
          if (vfx) vfx.spawnExplosion(this.x, this.y + 2.0, this.z, 2.2);
        } else if (this.hp < this.maxHp * 0.65 && this.state === 'intact') {
          this.state = 'damaged';
          this.dmgOverlay.visible = true;
          if (vfx) vfx.spawnSmoke(this.x, this.y + this.h * 0.6, this.z, 2.8, 0x2b2926);
        }
      }
    };
    buildings.push(bObj);
  }

  scene.add(group);
  return { group, buildings };
}
