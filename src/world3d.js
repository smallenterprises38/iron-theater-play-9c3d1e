// src/world3d.js — 9 Strategic Objectives, Destructible 3D Towns/Bases, Multi-Layered 3D Forests & Fortifications
(function(G) {
  'use strict';

  const OBJECTIVES_DEF = [
    { id: 'west_hq', name: 'West HQ', x: -172, z: 0, owner: 'blue', supply: 3, kind: 'hq', radius: 22 },
    { id: 'pine_ridge', name: 'Pine Ridge', x: -88, z: -76, owner: 'blue', supply: 2, kind: 'outpost', radius: 18 },
    { id: 'supply_depot', name: 'Supply Depot', x: -92, z: 68, owner: 'blue', supply: 3, kind: 'depot', radius: 18 },
    { id: 'iron_bridge', name: 'Iron Bridge', x: G.Terrain.BRIDGES[0].x, z: -82, owner: 'neutral', supply: 2, kind: 'bridge', radius: 18 },
    { id: 'kestrel_town', name: 'Kestrel Town', x: -24, z: 4, owner: 'neutral', supply: 3, kind: 'town', radius: 22 },
    { id: 'crossroads', name: 'Crossroads Alpha', x: 64, z: -56, owner: 'red', supply: 2, kind: 'outpost', radius: 18 },
    { id: 'hill_204', name: 'Hill 204', x: 72, z: 74, owner: 'red', supply: 2, kind: 'outpost', radius: 18 },
    { id: 'east_crossing', name: 'East Crossing', x: G.Terrain.BRIDGES[2].x, z: 84, owner: 'neutral', supply: 2, kind: 'bridge', radius: 18 },
    { id: 'east_hq', name: 'East HQ', x: 172, z: 0, owner: 'red', supply: 3, kind: 'hq', radius: 22 }
  ];

  // Forest grove centers (woodlands providing infantry cover & concealment)
  const FOREST_GROVES = [
    { x: -124, z: -92, r: 30, count: 44, pine: 0.85 },
    { x: -64, z: -94, r: 24, count: 32, pine: 0.8 },
    { x: -134, z: 86, r: 28, count: 38, pine: 0.6 },
    { x: -54, z: 46, r: 24, count: 30, pine: 0.45 },
    { x: -52, z: -38, r: 22, count: 28, pine: 0.5 },
    { x: 46, z: -18, r: 22, count: 28, pine: 0.5 },
    { x: 112, z: -88, r: 30, count: 42, pine: 0.75 },
    { x: 120, z: 88, r: 30, count: 40, pine: 0.7 },
    { x: 38, z: 54, r: 22, count: 26, pine: 0.55 },
    { x: -18, z: -58, r: 18, count: 22, pine: 0.6 },
    { x: 108, z: 18, r: 22, count: 26, pine: 0.5 },
    { x: -126, z: -26, r: 20, count: 24, pine: 0.6 }
  ];

  function createWorld(scene) {
    const T = G.Terrain;
    const buildings = [];
    const coverSpots = [];
    const objectives = [];
    const radarDishes = [];

    // Procedural masonry & roof tile textures for rich 3D architecture
    function makeBrickTex(baseHex, mortarHex, isTile) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = baseHex; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = mortarHex; g.lineWidth = isTile ? 2 : 1.5;
      const stepY = isTile ? 12 : 16;
      for (let y = 0; y < 128; y += stepY) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke();
        const off = ((y / stepY) % 2) * 14;
        for (let x = off; x < 128; x += 28) {
          g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + stepY); g.stroke();
        }
      }
      // Subtle weathering noise
      for (let i = 0; i < 240; i++) {
        g.fillStyle = i % 2 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
        g.fillRect((i * 37) % 128, (i * 73) % 128, 4, 4);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      return tex;
    }

    const mats = {
      plaster1: new THREE.MeshStandardMaterial({ map: makeBrickTex('#b6aa94', 'rgba(80,72,60,0.22)', false), roughness: 0.9 }),
      plaster2: new THREE.MeshStandardMaterial({ map: makeBrickTex('#9f9380', 'rgba(65,58,48,0.28)', false), roughness: 0.9 }),
      stone: new THREE.MeshStandardMaterial({ map: makeBrickTex('#847e74', 'rgba(42,40,36,0.38)', false), roughness: 0.92 }),
      concrete: new THREE.MeshStandardMaterial({ color: 0x73716b, roughness: 0.88 }),
      darkConcrete: new THREE.MeshStandardMaterial({ color: 0x575652, roughness: 0.9 }),
      roofRed: new THREE.MeshStandardMaterial({ map: makeBrickTex('#854a3b', 'rgba(48,22,16,0.42)', true), roughness: 0.85 }),
      roofSlate: new THREE.MeshStandardMaterial({ map: makeBrickTex('#4a4e54', 'rgba(24,26,29,0.45)', true), roughness: 0.85 }),
      roofOlive: new THREE.MeshStandardMaterial({ color: 0x4f5646, roughness: 0.85 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x594331, roughness: 0.9 }),
      sandbag: new THREE.MeshStandardMaterial({ color: 0x9b8b6d, roughness: 0.95 }),
      windowDark: new THREE.MeshStandardMaterial({ color: 0x242628, roughness: 0.35, metalness: 0.25 }),
      rubble: new THREE.MeshStandardMaterial({ color: 0x5a554e, roughness: 0.96 }),
      charred: new THREE.MeshStandardMaterial({ color: 0x35312d, roughness: 0.95 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x65696e, roughness: 0.5, metalness: 0.5 }),
      blueFlag: new THREE.MeshStandardMaterial({ color: 0x3e6ca3, roughness: 0.7, side: THREE.DoubleSide }),
      redFlag: new THREE.MeshStandardMaterial({ color: 0xc2483e, roughness: 0.7, side: THREE.DoubleSide }),
      neutralFlag: new THREE.MeshStandardMaterial({ color: 0x9a9588, roughness: 0.7, side: THREE.DoubleSide })
    };

    // Helper: create a destructible 3D building with intact + damaged + rubble sub-groups
    function addBuilding(x, z, w, d, h, style, rotY) {
      const y = T.getGroundHeight(x, z);
      const root = new THREE.Group();
      root.position.set(x, y, z);
      root.rotation.y = rotY || 0;

      // Intact group
      const intact = new THREE.Group();
      const wallMat = style === 'bunker' ? mats.darkConcrete :
                      style === 'warehouse' ? mats.concrete :
                      style === 'stone' ? mats.stone :
                      (Math.abs(Math.floor(x + z)) % 2 === 0 ? mats.plaster1 : mats.plaster2);

      // Main walls
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      body.position.y = h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      intact.add(body);

      // Foundation plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.9, d + 0.4), mats.darkConcrete);
      plinth.position.y = 0.25;
      intact.add(plinth);

      if (style === 'house' || style === 'stone') {
        // Pitched gable roof (4-sided pyramid/prism look)
        const roofMat = (Math.abs(Math.floor(x * 3)) % 2 === 0) ? mats.roofRed : mats.roofSlate;
        const roofH = Math.min(3.2, Math.min(w, d) * 0.42);
        const roofGeo = new THREE.ConeGeometry(Math.hypot(w, d) * 0.53, roofH, 4);
        roofGeo.rotateY(Math.PI / 4);
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.scale.set(w / Math.max(w, d) * 1.05, 1, d / Math.max(w, d) * 1.05);
        roof.position.y = h + roofH * 0.5;
        roof.castShadow = true;
        intact.add(roof);

        // Roof cornice / eave trim & stone chimney
        const eave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, 0.35, d + 0.55), mats.wood);
        eave.position.y = h + 0.05;
        intact.add(eave);

        const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.2, 0.85), mats.stone);
        chimney.position.set(w * 0.24, h + roofH * 0.65, -d * 0.16);
        chimney.castShadow = true;
        intact.add(chimney);

        // Wooden entrance door
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.1, 0.16), mats.wood);
        door.position.set(0, 1.15, d * 0.5 + 0.03);
        intact.add(door);

        // Windows along front & back
        const winCount = Math.max(1, Math.floor(w / 3.2));
        for (let wi = 0; wi < winCount; wi++) {
          const wx = -w * 0.32 + (winCount === 1 ? 0 : (wi / (winCount - 1)) * w * 0.64);
          for (let side of [-1, 1]) {
            const win = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.3, 0.14), mats.windowDark);
            win.position.set(wx, h * 0.56, side * (d * 0.5 + 0.02));
            intact.add(win);
          }
        }
      } else if (style === 'warehouse') {
        // Corrugated hangar roof
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.8, d + 0.6), mats.roofOlive);
        roof.position.y = h + 0.4;
        roof.castShadow = true;
        intact.add(roof);
        // Large bay door
        const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, h * 0.68, 0.2), mats.windowDark);
        door.position.set(0, h * 0.35, d * 0.5 + 0.05);
        intact.add(door);
      } else if (style === 'bunker') {
        // Concrete firing slit & reinforced roof slab
        const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 1.0, 0.9, d + 1.0), mats.concrete);
        slab.position.y = h + 0.4;
        slab.castShadow = true;
        intact.add(slab);
        const slit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.65, d + 0.25), mats.windowDark);
        slit.position.y = h * 0.68;
        intact.add(slit);
      } else if (style === 'tower') {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, 3.8, 4), mats.roofSlate);
        cap.rotateY(Math.PI / 4);
        cap.position.y = h + 1.9;
        cap.castShadow = true;
        intact.add(cap);
      }
      root.add(intact);

      // Rubble / Ruined group (hidden until destroyed)
      const ruined = new THREE.Group();
      ruined.visible = false;
      const basePile = new THREE.Mesh(new THREE.BoxGeometry(w * 0.95, 1.3, d * 0.95), mats.rubble);
      basePile.position.y = 0.6;
      basePile.receiveShadow = true;
      ruined.add(basePile);
      // Jagged broken wall stubs
      const stub1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, h * 0.45, 0.8), mats.charred);
      stub1.position.set(-w * 0.24, h * 0.22, -d * 0.38);
      stub1.rotation.z = 0.08;
      stub1.castShadow = true;
      ruined.add(stub1);
      const stub2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, h * 0.36, d * 0.48), mats.rubble);
      stub2.position.set(w * 0.34, h * 0.18, d * 0.18);
      stub2.rotation.x = -0.07;
      stub2.castShadow = true;
      ruined.add(stub2);
      for (let ri = 0; ri < 5; ri++) {
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 + (ri % 3) * 0.35, 0), ri % 2 ? mats.charred : mats.rubble);
        chunk.position.set((ri - 2) * (w * 0.18), 0.75 + (ri % 2) * 0.4, ((ri * 37) % 5 - 2) * (d * 0.14));
        chunk.scale.set(1.2, 0.7, 1.0);
        chunk.castShadow = true;
        ruined.add(chunk);
      }
      root.add(ruined);

      scene.add(root);

      const bObj = {
        x, z, y, w, d, h,
        radius: Math.max(w, d) * 0.55,
        hp: style === 'bunker' ? 320 : 160,
        maxHp: style === 'bunker' ? 320 : 160,
        state: 'intact', // intact | damaged | ruined
        root, intact, ruined, body
      };
      buildings.push(bObj);

      // Register infantry cover spots around building perimeter
      const off = bObj.radius + 2.6;
      coverSpots.push({ x: x + off, z: z, kind: 'building', cover: 0.65 });
      coverSpots.push({ x: x - off, z: z, kind: 'building', cover: 0.65 });
      coverSpots.push({ x: x, z: z + off, kind: 'building', cover: 0.65 });
      coverSpots.push({ x: x, z: z - off, kind: 'building', cover: 0.65 });

      return bObj;
    }

    // Helper: sandbag fortification wall
    function addSandbags(x, z, len, rotY) {
      const y = T.getGroundHeight(x, z);
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.rotation.y = rotY || 0;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.25, 1.1), mats.sandbag);
      wall.position.y = 0.62;
      wall.castShadow = true; wall.receiveShadow = true;
      grp.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(len * 0.96, 0.45, 0.9), mats.sandbag);
      cap.position.y = 1.35;
      grp.add(cap);
      scene.add(grp);
      coverSpots.push({ x: x - Math.sin(rotY || 0) * 1.8, z: z - Math.cos(rotY || 0) * 1.8, kind: 'sandbag', cover: 0.72 });
    }

    // Helper: rotating military radar tower at HQs
    function addRadarTower(x, z) {
      const y = T.getGroundHeight(x, z);
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 8.5, 6), mats.metal);
      mast.position.y = 4.25;
      mast.castShadow = true;
      grp.add(mast);
      const dish = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.7, 0.45), mats.metal);
      dish.position.y = 8.8;
      dish.castShadow = true;
      grp.add(dish);
      scene.add(grp);
      radarDishes.push(dish);
    }

    // Build Kestrel Town (Central tactical urban cluster)
    const townSpecs = [
      [-32, -8, 8.5, 6.2, 5.2, 'house', 0.05],
      [-20, -10, 7.5, 6.0, 4.8, 'stone', -0.06],
      [-11, -7, 6.8, 5.6, 4.6, 'house', 0.12],
      [-33, 12, 9.0, 6.4, 5.4, 'stone', -0.04],
      [-21, 14, 7.2, 5.8, 4.8, 'house', 0.08],
      [-11, 13, 8.0, 6.0, 5.0, 'house', -0.05],
      [-26, 2, 5.6, 5.6, 10.5, 'tower', 0], // Kestrel Church/Clocktower
      [-40, 2, 7.4, 5.6, 4.6, 'house', 0.18],
      [-18, 24, 7.0, 5.5, 4.4, 'stone', -0.1]
    ];
    for (const s of townSpecs) addBuilding(s[0], s[1], s[2], s[3], s[4], s[5], s[6]);
    addSandbags(-8, -1, 7.5, Math.PI / 2);
    addSandbags(-8, 9, 7.5, Math.PI / 2);
    addSandbags(-38, -5, 7.0, Math.PI / 2);

    // West HQ (Blue Command Base)
    addBuilding(-182, -10, 12, 8, 5.0, 'warehouse', 0);
    addBuilding(-182, 11, 12, 8, 5.0, 'warehouse', 0);
    addBuilding(-166, -12, 8.5, 7.0, 4.2, 'bunker', 0.1);
    addBuilding(-166, 12, 8.5, 7.0, 4.2, 'bunker', -0.1);
    addRadarTower(-176, 0);
    addSandbags(-152, -7, 9, Math.PI / 2);
    addSandbags(-152, 7, 9, Math.PI / 2);

    // East HQ (Red Command Base)
    addBuilding(182, -10, 12, 8, 5.0, 'warehouse', 0);
    addBuilding(182, 11, 12, 8, 5.0, 'warehouse', 0);
    addBuilding(166, -12, 8.5, 7.0, 4.2, 'bunker', -0.1);
    addBuilding(166, 12, 8.5, 7.0, 4.2, 'bunker', 0.1);
    addRadarTower(176, 0);
    addSandbags(152, -7, 9, Math.PI / 2);
    addSandbags(152, 7, 9, Math.PI / 2);

    // Supply Depot (SW)
    addBuilding(-98, 62, 11, 7, 4.8, 'warehouse', 0.12);
    addBuilding(-86, 75, 10, 6.5, 4.6, 'warehouse', -0.08);
    addBuilding(-100, 75, 6.5, 5.5, 3.6, 'bunker', 0);
    addSandbags(-78, 66, 8, Math.PI / 2);

    // Pine Ridge Outpost (NW)
    addBuilding(-92, -82, 7.5, 6.0, 3.6, 'bunker', 0.25);
    addBuilding(-82, -70, 5.2, 5.2, 7.8, 'tower', 0);
    addSandbags(-77, -76, 9, Math.PI / 2 + 0.2);
    addSandbags(-86, -65, 8, 0.15);

    // Crossroads Alpha (NE)
    addBuilding(58, -64, 8.2, 6.0, 4.8, 'stone', 0.15);
    addBuilding(72, -62, 7.5, 5.8, 4.5, 'house', -0.12);
    addBuilding(68, -46, 6.8, 5.5, 3.6, 'bunker', 0.2);
    addSandbags(54, -54, 8, Math.PI / 2);

    // Hill 204 (SE)
    addBuilding(76, 80, 7.8, 6.2, 3.6, 'bunker', -0.2);
    addBuilding(66, 70, 5.0, 5.0, 7.4, 'tower', 0);
    addSandbags(60, 74, 9, Math.PI / 2 - 0.18);
    addSandbags(70, 62, 8, -0.15);

    // Bridgehead pillboxes
    addBuilding(T.BRIDGES[0].x - 20, -74, 6.0, 5.2, 3.4, 'bunker', 0);
    addBuilding(T.BRIDGES[0].x + 20, -90, 6.0, 5.2, 3.4, 'bunker', 0);
    addBuilding(T.BRIDGES[2].x - 20, 76, 6.0, 5.2, 3.4, 'bunker', 0);
    addBuilding(T.BRIDGES[2].x + 20, 92, 6.0, 5.2, 3.4, 'bunker', 0);

    // Build 9 Objective Flagpoles & Subtle Ground Perimeter Rings
    for (let i = 0; i < OBJECTIVES_DEF.length; i++) {
      const def = OBJECTIVES_DEF[i];
      const y = T.getWalkableHeight(def.x, def.z);
      const grp = new THREE.Group();
      grp.position.set(def.x, y, def.z);

      // Flagpole
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 10.5, 6), mats.metal);
      pole.position.y = 5.25;
      pole.castShadow = true;
      grp.add(pole);

      // Animated 3D cloth banner
      const flagMat = def.owner === 'blue' ? mats.blueFlag : def.owner === 'red' ? mats.redFlag : mats.neutralFlag;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.3, 0.12), flagMat.clone());
      flag.position.set(2.2, 9.0, 0);
      flag.castShadow = true;
      grp.add(flag);

      // Subtle tactical ground perimeter ring (warm brass/navy/crimson, low opacity)
      const ringGeo = new THREE.RingGeometry(def.radius - 0.65, def.radius, 40);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: def.owner === 'blue' ? 0x3f6da3 : def.owner === 'red' ? 0xc2483e : 0xb8a882,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.25;
      grp.add(ring);

      scene.add(grp);

      objectives.push({
        id: def.id,
        name: def.name,
        x: def.x,
        z: def.z,
        y,
        radius: def.radius,
        supply: def.supply,
        kind: def.kind,
        owner: def.owner,
        capture: def.owner === 'blue' ? 100 : def.owner === 'red' ? -100 : 0, // +100 blue, -100 red
        contested: false,
        flag,
        ring
      });
    }

    // Build Multi-Layered 3D Forests using InstancedMesh (high detail + 60fps!)
    const treePositions = [];
    let seed = 17;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    for (const grove of FOREST_GROVES) {
      for (let i = 0; i < grove.count; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * grove.r;
        const tx = grove.x + Math.cos(ang) * dist;
        const tz = grove.z + Math.sin(ang) * dist;
        if (Math.abs(tx) > T.HALF_W - 14 || Math.abs(tz) > T.HALF_H - 14) continue;
        if (T.isWater(tx, tz)) continue;
        if (T.roadDistance(tx, tz) < 7.5) continue;
        // Skip inside buildings
        let blocked = false;
        for (let b = 0; b < buildings.length; b++) {
          if (Math.hypot(tx - buildings[b].x, tz - buildings[b].z) < buildings[b].radius + 4.5) {
            blocked = true; break;
          }
        }
        if (blocked) continue;
        const ty = T.getGroundHeight(tx, tz);
        if (ty < -0.5) continue;
        const scale = 0.78 + rand() * 0.58;
        const isPine = rand() < grove.pine;
        treePositions.push({ x: tx, y: ty, z: tz, scale, isPine, rot: rand() * Math.PI * 2 });
        if (i % 4 === 0) {
          coverSpots.push({ x: tx, z: tz, kind: 'forest', cover: 0.52 });
        }
      }
    }

    const pineTrees = treePositions.filter(t => t.isPine);
    const oakTrees = treePositions.filter(t => !t.isPine);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3d2d, roughness: 0.95 });
    const pineMat1 = new THREE.MeshStandardMaterial({ color: 0x354a32, roughness: 0.9 });
    const pineMat2 = new THREE.MeshStandardMaterial({ color: 0x3f5738, roughness: 0.9 });
    const oakMat = new THREE.MeshStandardMaterial({ color: 0x4b6137, roughness: 0.9 });

    const dummy = new THREE.Object3D();

    // Instanced Pine Trees (trunk + 3 stacked conical tiers)
    if (pineTrees.length > 0) {
      const pTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.45, 3.6, 5), trunkMat, pineTrees.length);
      const pTier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 4.8, 7), pineMat1, pineTrees.length);
      const pTier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.1, 4.4, 7), pineMat2, pineTrees.length);
      const pTier3 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.4, 3.6, 7), pineMat1, pineTrees.length);
      pTrunk.castShadow = true; pTier1.castShadow = true; pTier2.castShadow = true; pTier3.castShadow = true;
      pTier1.receiveShadow = true; pTier2.receiveShadow = true;

      for (let i = 0; i < pineTrees.length; i++) {
        const t = pineTrees[i];
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.scale, t.scale, t.scale);
        dummy.position.set(t.x, t.y + 1.8 * t.scale, t.z);
        dummy.updateMatrix(); pTrunk.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 4.2 * t.scale, t.z);
        dummy.updateMatrix(); pTier1.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 6.4 * t.scale, t.z);
        dummy.updateMatrix(); pTier2.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 8.3 * t.scale, t.z);
        dummy.updateMatrix(); pTier3.setMatrixAt(i, dummy.matrix);
      }
      scene.add(pTrunk, pTier1, pTier2, pTier3);
    }

    // Instanced Oak Trees (trunk + layered dodecahedron foliage canopy)
    if (oakTrees.length > 0) {
      const oTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.32, 0.52, 3.8, 5), trunkMat, oakTrees.length);
      const oCrown1 = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.6, 0), oakMat, oakTrees.length);
      const oCrown2 = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.9, 0), pineMat2, oakTrees.length);
      oTrunk.castShadow = true; oCrown1.castShadow = true; oCrown2.castShadow = true;
      oCrown1.receiveShadow = true;

      for (let i = 0; i < oakTrees.length; i++) {
        const t = oakTrees[i];
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.scale, t.scale * 0.9, t.scale);
        dummy.position.set(t.x, t.y + 1.9 * t.scale, t.z);
        dummy.updateMatrix(); oTrunk.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 5.2 * t.scale, t.z);
        dummy.updateMatrix(); oCrown1.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x + Math.cos(t.rot) * 1.1 * t.scale, t.y + 6.2 * t.scale, t.z + Math.sin(t.rot) * 1.1 * t.scale);
        dummy.updateMatrix(); oCrown2.setMatrixAt(i, dummy.matrix);
      }
      scene.add(oTrunk, oCrown1, oCrown2);
    }

    // Damage a building from shell/artillery hit
    function damageBuilding(b, dmg) {
      if (b.state === 'ruined') return;
      b.hp -= dmg;
      if (b.hp <= 0) {
        b.hp = 0;
        b.state = 'ruined';
        b.intact.visible = false;
        b.ruined.visible = true;
      } else if (b.hp < b.maxHp * 0.55 && b.state === 'intact') {
        b.state = 'damaged';
        // Darken & scorch building body
        b.body.material = mats.charred;
      }
    }

    // Check if position is inside forest cover
    function isInForest(x, z) {
      for (let i = 0; i < FOREST_GROVES.length; i++) {
        const g = FOREST_GROVES[i];
        if (Math.hypot(x - g.x, z - g.z) < g.r) return true;
      }
      return false;
    }

    // Update animated world props (radar dishes, flags)
    function updateWorld(dt, time) {
      for (let i = 0; i < radarDishes.length; i++) {
        radarDishes[i].rotation.y += dt * 1.15;
      }
      for (let i = 0; i < objectives.length; i++) {
        const o = objectives[i];
        o.flag.rotation.y = Math.sin(time * 2.8 + i) * 0.22;
        const capNorm = Math.abs(o.capture) / 100;
        o.flag.position.y = 4.2 + capNorm * 4.8;
        const col = o.owner === 'blue' ? 0x3e6ca3 : o.owner === 'red' ? 0xc2483e : 0xa39b89;
        o.flag.material.color.setHex(col);
        o.ring.material.color.setHex(o.contested ? 0xd4953a : col);
        o.ring.material.opacity = o.contested ? (0.48 + Math.sin(time * 6) * 0.18) : 0.36;
      }
    }

    return {
      buildings,
      coverSpots,
      objectives,
      FOREST_GROVES,
      treeCount: treePositions.length,
      damageBuilding,
      isInForest,
      updateWorld
    };
  }

  G.World = { createWorld, OBJECTIVES_DEF };
})(window.IronTheater = window.IronTheater || {});
