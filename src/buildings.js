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
      roughness: 0.88, metalness: 0.04,
    }),
    plaster: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/beige_wall_001_diff.jpg', true, 2.2, 1.6),
      normalMap: prepTex(texLoader, './assets/textures/beige_wall_001_nor.jpg', false, 2.2, 1.6),
      roughnessMap: prepTex(texLoader, './assets/textures/beige_wall_001_arm.jpg', false, 2.2, 1.6),
      roughness: 0.90, metalness: 0.02,
    }),
    stone: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2.4, 1.8),
      normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2.4, 1.8),
      roughnessMap: prepTex(texLoader, './assets/textures/castle_wall_slates_arm.jpg', false, 2.4, 1.8),
      roughness: 0.88, metalness: 0.05,
    }),
    bunker: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/castle_wall_slates_diff.jpg', true, 2.0, 1.2),
      normalMap: prepTex(texLoader, './assets/textures/castle_wall_slates_nor.jpg', false, 2.0, 1.2),
      color: 0x8f8e86, roughness: 0.92, metalness: 0.06,
    }),
    clay: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_diff.jpg', true, 3.0, 2.2),
      normalMap: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_nor.jpg', false, 3.0, 2.2),
      roughnessMap: prepTex(texLoader, './assets/textures/clay_roof_tiles_02_arm.jpg', false, 3.0, 2.2),
      roughness: 0.82, metalness: 0.05,
    }),
    slate: new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_diff.jpg', true, 3.0, 2.2),
      normalMap: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_nor.jpg', false, 3.0, 2.2),
      roughnessMap: prepTex(texLoader, './assets/textures/grey_roof_tiles_02_arm.jpg', false, 3.0, 2.2),
      roughness: 0.80, metalness: 0.08,
    }),
    trimWood: new THREE.MeshStandardMaterial({ color: 0x4b3a2b, roughness: 0.88, metalness: 0.04 }),
    shutter:  new THREE.MeshStandardMaterial({ color: 0x3b483d, roughness: 0.84, metalness: 0.05 }),
    glass:    new THREE.MeshStandardMaterial({ color: 0x1b2124, roughness: 0.14, metalness: 0.72 }),
    glassWarm:new THREE.MeshStandardMaterial({ color: 0x3e3222, emissive: 0x5c3f1c, emissiveIntensity: 0.45, roughness: 0.2, metalness: 0.4 }),
    scorch:   new THREE.MeshStandardMaterial({ color: 0x221f1c, roughness: 0.96, metalness: 0.02 }),
    rubble:   new THREE.MeshStandardMaterial({
      map: prepTex(texLoader, './assets/textures/brick_wall_001_diff.jpg', true, 3, 3),
      color: 0x62574f, roughness: 0.95, metalness: 0.02,
    }),
    sandbag:  new THREE.MeshStandardMaterial({ color: 0x9b8b6c, roughness: 0.94, metalness: 0.02 }),
  };

  function makeGableRoof(w, d, roofH, mat) {
    const hw = w * 0.5 + 0.45;
    const hd = d * 0.5 + 0.45;
    const g = new THREE.Group();
    const slopeLen = Math.hypot(hd, roofH);
    const angle = Math.atan2(roofH, hd);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.22, slopeLen), mat);
      panel.position.set(0, roofH * 0.5, side * hd * 0.5);
      panel.rotation.x = side * angle;
      panel.castShadow = true; panel.receiveShadow = true;
      g.add(panel);
    }
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.1, 0.28, 0.34), mats.trimWood);
    ridge.position.set(0, roofH + 0.04, 0);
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

  const buildings = [];

  for (const spec of BUILDING_SPECS) {
    const root = new THREE.Group();
    const gy = getGroundHeight(spec.x, spec.z);
    root.position.set(spec.x, gy, spec.z);
    root.rotation.y = spec.rot;

    const wallMat = mats[spec.style] || mats.brick;
    const roofMat = mats[spec.roof] || mats.clay;

    const intact = new THREE.Group();

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.45, 2.2, spec.d + 0.45), mats.stone);
    plinth.position.y = -0.75;
    plinth.receiveShadow = true;
    intact.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), wallMat);
    body.position.y = spec.h * 0.5 + 0.25;
    body.castShadow = true; body.receiveShadow = true;
    intact.add(body);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.32, 0.26, spec.d + 0.32), mats.stone);
    cornice.position.y = spec.h + 0.22;
    intact.add(cornice);

    const cols = Math.max(2, Math.floor(spec.w / 2.7));
    const rows = spec.stories;
    if (spec.style === 'bunker') {
      for (const side of [-1, 1]) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.65, 0.48, 0.22), mats.scorch);
        slit.position.set(0, 2.2, side * (spec.d * 0.5 + 0.02));
        intact.add(slit);
      }
      const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.5, 0.45, spec.d + 0.5), mats.bunker);
      lip.position.y = spec.h + 0.4;
      lip.castShadow = true; lip.receiveShadow = true;
      intact.add(lip);
    } else {
      for (const side of [-1, 1]) {
        const fz = side * (spec.d * 0.5 + 0.04);
        for (let r = 0; r < rows; r++) {
          const wy = 1.85 + r * 2.75;
          if (wy > spec.h - 0.5) continue;
          for (let c = 0; c < cols; c++) {
            const wx = -spec.w * 0.36 + (cols === 1 ? 0 : (c / (cols - 1)) * spec.w * 0.72);
            if (r === 0 && c === Math.floor(cols / 2) && side === 1) {
              const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.35, 0.16), mats.trimWood);
              doorFrame.position.set(wx, 1.42, fz);
              intact.add(doorFrame);
              const step = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 0.65), mats.stone);
              step.position.set(wx, 0.38, fz + 0.26);
              intact.add(step);
              continue;
            }
            const warm = ((c + r + Math.round(spec.w)) % 5 === 0);
            const pane = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.48, 0.10), warm ? mats.glassWarm : mats.glass);
            pane.position.set(wx, wy, fz);
            intact.add(pane);
            const sill = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 0.24), mats.stone);
            sill.position.set(wx, wy - 0.78, fz + side * 0.05);
            intact.add(sill);
            for (const ss of [-1, 1]) {
              const shut = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.44, 0.08), mats.shutter);
              shut.position.set(wx + ss * 0.72, wy, fz + side * 0.02);
              intact.add(shut);
            }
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

      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.3, 0.95), mats.brick);
      chim.position.set(spec.w * 0.28, spec.h + roofH * 0.85, -spec.d * 0.18);
      chim.castShadow = true;
      intact.add(chim);

      if (spec.church) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 14.5, 4.4), mats.stone);
        tower.position.set(0, 7.5, spec.d * 0.36);
        tower.castShadow = true; tower.receiveShadow = true;
        intact.add(tower);
        const belfry = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 4.6), mats.scorch);
        belfry.position.set(0, 12.6, spec.d * 0.36);
        intact.add(belfry);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(3.2, 7.2, 4), mats.slate);
        spire.rotation.y = Math.PI * 0.25;
        spire.position.set(0, 18.3, spec.d * 0.36);
        spire.castShadow = true;
        intact.add(spire);
      }
    }
    root.add(intact);

    const scorchTex = prepTex(texLoader, './assets/textures/vfx_crater.png', true, 1, 1);
    scorchTex.wrapS = scorchTex.wrapT = THREE.ClampToEdgeWrapping;
    const scorchDecalMat = new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, opacity: 0.78, depthWrite: false });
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

    const ruined = new THREE.Group();
    ruined.visible = false;
    const rPlinth = new THREE.Mesh(new THREE.BoxGeometry(spec.w + 0.4, 2.0, spec.d + 0.4), mats.stone);
    rPlinth.position.y = -0.7;
    ruined.add(rPlinth);

    const stubs = [
      { x: -spec.w * 0.44, z: -spec.d * 0.32, sx: 0.65, sy: spec.h * 0.52, sz: spec.d * 0.36 },
      { x: -spec.w * 0.26, z: -spec.d * 0.46, sx: spec.w * 0.42, sy: spec.h * 0.46, sz: 0.65 },
      { x:  spec.w * 0.44, z:  spec.d * 0.28, sx: 0.65, sy: spec.h * 0.38, sz: spec.d * 0.42 },
      { x:  spec.w * 0.22, z:  spec.d * 0.46, sx: spec.w * 0.48, sy: spec.h * 0.30, sz: 0.65 },
    ];
    for (const st of stubs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(st.sx, st.sy, st.sz), wallMat);
      m.position.set(st.x, st.sy * 0.5 + 0.2, st.z);
      m.castShadow = true; m.receiveShadow = true;
      ruined.add(m);
    }
    const floor = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.92, 0.35, spec.d * 0.92), mats.scorch);
    floor.position.y = 0.32;
    ruined.add(floor);
    for (let k = 0; k < 14; k++) {
      const a = k * 2.399;
      const rad = (k % 4) * 0.85;
      const rb = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.55 + (k % 3) * 0.35, 0),
        k % 3 === 0 ? mats.scorch : mats.rubble
      );
      rb.position.set(Math.cos(a) * rad * 1.1, 0.55 + (k % 3) * 0.22, Math.sin(a) * rad * 0.85);
      rb.scale.set(1.2, 0.55, 1.0);
      rb.rotation.set(k * 0.4, k * 0.9, k * 0.2);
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
          if (vfx) vfx.spawnSmoke(this.x, this.y + this.h * 0.6, this.z, 2.8, 0x3b3834);
        }
      }
    };
    buildings.push(bObj);
  }

  scene.add(group);
  return { group, buildings };
}
