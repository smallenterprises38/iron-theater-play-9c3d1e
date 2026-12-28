// src/units3d.js — Individually Modelled 3D Military Vehicles & Articulated Animated 3D Soldiers
(function(G) {
  'use strict';

  // Faction material palettes (Authentic tactical colors, ZERO cyan/teal!)
  const PALETTES = {
    blue: {
      hull: 0x52616e,
      hullDark: 0x3b4752,
      accent: 0x4b7eb3,
      uniform: 0x495b48,
      vest: 0x36434f,
      helmet: 0x3e5266,
      skin: 0xc9a384,
      track: 0x26282a,
      gun: 0x2d3033,
      pennant: 0x5288c4
    },
    red: {
      hull: 0x625049,
      hullDark: 0x463833,
      accent: 0xc2483e,
      uniform: 0x5c5142,
      vest: 0x473934,
      helmet: 0x5e3c36,
      skin: 0xc7a182,
      track: 0x252423,
      gun: 0x2c2b2a,
      pennant: 0xd45348
    }
  };

  // Cache shared materials per faction for high performance
  const MAT_CACHE = {};
  function getMats(faction) {
    if (MAT_CACHE[faction]) return MAT_CACHE[faction];
    const p = PALETTES[faction];
    MAT_CACHE[faction] = {
      hull: new THREE.MeshStandardMaterial({ color: p.hull, roughness: 0.68, metalness: 0.22 }),
      hullDark: new THREE.MeshStandardMaterial({ color: p.hullDark, roughness: 0.76, metalness: 0.28 }),
      accent: new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.6, metalness: 0.15 }),
      uniform: new THREE.MeshStandardMaterial({ color: p.uniform, roughness: 0.88 }),
      vest: new THREE.MeshStandardMaterial({ color: p.vest, roughness: 0.82 }),
      helmet: new THREE.MeshStandardMaterial({ color: p.helmet, roughness: 0.65, metalness: 0.12 }),
      skin: new THREE.MeshStandardMaterial({ color: p.skin, roughness: 0.85 }),
      track: new THREE.MeshStandardMaterial({ color: p.track, roughness: 0.92, metalness: 0.15 }),
      gun: new THREE.MeshStandardMaterial({ color: p.gun, roughness: 0.45, metalness: 0.6 }),
      pennant: new THREE.MeshStandardMaterial({ color: p.pennant, roughness: 0.65, side: THREE.DoubleSide }),
      glass: new THREE.MeshStandardMaterial({ color: 0x2a3136, roughness: 0.25, metalness: 0.5 }),
      charred: new THREE.MeshStandardMaterial({ color: 0x242220, roughness: 0.96, metalness: 0.1 })
    };
    return MAT_CACHE[faction];
  }

  // Unit type definitions (stats, roles, speeds, armor, firepower)
  const UNIT_DEFS = {
    infantry: {
      name: 'Rifle Squad', short: 'INF', category: 'infantry', count: 5,
      hp: 100, speed: 7.4, range: 36, vision: 56, reload: 0.55, dmg: 6.5, armor: 0,
      ap: 0.15, radius: 3.6, cost: 22, capPower: 2.2
    },
    at_team: {
      name: 'Anti-Tank Team', short: 'AT', category: 'infantry', count: 3,
      hp: 75, speed: 6.5, range: 48, vision: 60, reload: 3.4, dmg: 38, armor: 0,
      ap: 0.92, radius: 3.0, cost: 28, capPower: 1.4
    },
    recon: {
      name: 'Recon 4x4', short: 'REC', category: 'vehicle', count: 1,
      hp: 110, speed: 16.5, range: 42, vision: 86, reload: 0.65, dmg: 7.5, armor: 0.25,
      ap: 0.35, radius: 3.0, cost: 30, capPower: 1.2
    },
    ifv: {
      name: 'IFV Autocannon', short: 'IFV', category: 'vehicle', count: 1,
      hp: 195, speed: 12.2, range: 52, vision: 66, reload: 0.38, dmg: 11, armor: 0.52,
      ap: 0.6, radius: 3.5, cost: 42, capPower: 1.5
    },
    mbt: {
      name: 'Main Battle Tank', short: 'MBT', category: 'vehicle', count: 1,
      hp: 340, speed: 9.8, range: 64, vision: 64, reload: 3.1, dmg: 56, armor: 0.85,
      ap: 0.95, radius: 4.0, cost: 65, capPower: 1.3
    },
    spg: {
      name: 'SPG Artillery', short: 'SPG', category: 'artillery', count: 1,
      hp: 160, speed: 7.6, range: 168, minRange: 44, vision: 52, reload: 5.8, dmg: 48, armor: 0.32,
      ap: 0.72, radius: 4.0, cost: 58, capPower: 0.5
    }
  };

  // Build an articulated 3D Soldier (legs, torso/vest, backpack, arms, weapon, helmet)
  function buildSoldierMesh(mats, isATLead) {
    const g = new THREE.Group();

    // Hip pivot so crouching lowers the whole upper body naturally
    const bodyRoot = new THREE.Group();
    bodyRoot.position.y = 0.95;
    g.add(bodyRoot);

    // Legs (pivoted at hip)
    const legGeo = new THREE.BoxGeometry(0.24, 0.92, 0.26);
    const bootGeo = new THREE.BoxGeometry(0.26, 0.24, 0.36);

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.18, 0, 0);
    const llMesh = new THREE.Mesh(legGeo, mats.uniform);
    llMesh.position.y = -0.46; llMesh.castShadow = true;
    const lbMesh = new THREE.Mesh(bootGeo, mats.track);
    lbMesh.position.set(0, -0.84, 0.05);
    leftLeg.add(llMesh, lbMesh);
    bodyRoot.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.18, 0, 0);
    const rlMesh = new THREE.Mesh(legGeo, mats.uniform);
    rlMesh.position.y = -0.46; rlMesh.castShadow = true;
    const rbMesh = new THREE.Mesh(bootGeo, mats.track);
    rbMesh.position.set(0, -0.84, 0.05);
    rightLeg.add(rlMesh, rbMesh);
    bodyRoot.add(rightLeg);

    // Torso + tactical vest + backpack
    const torso = new THREE.Group();
    bodyRoot.add(torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.36), mats.vest);
    chest.position.y = 0.39; chest.castShadow = true;
    torso.add(chest);

    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.22), mats.hullDark);
    pack.position.set(0, 0.42, -0.26);
    torso.add(pack);

    // Shoulder faction identification stripe
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.18), mats.accent);
    patch.position.set(0, 0.64, 0);
    torso.add(patch);

    // Head + Combat Helmet
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), mats.skin);
    head.position.set(0, 0.96, 0.02);
    torso.add(head);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.24, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.62), mats.helmet);
    helmet.position.set(0, 1.04, 0.0);
    helmet.castShadow = true;
    torso.add(helmet);

    // Left arm
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.38, 0.68, 0);
    const laMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.22), mats.uniform);
    laMesh.position.y = -0.28; laMesh.castShadow = true;
    leftArm.add(laMesh);
    torso.add(leftArm);

    // Right arm + Weapon (Rifle or AT Rocket Launcher)
    const rightArm = new THREE.Group();
    rightArm.position.set(0.38, 0.68, 0);
    const raMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.22), mats.uniform);
    raMesh.position.y = -0.28; raMesh.castShadow = true;
    rightArm.add(raMesh);

    const weapon = new THREE.Group();
    if (isATLead) {
      // Shoulder-mounted Anti-Tank launcher tube
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.75, 7), mats.hullDark);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0.05, -0.1, 0.35);
      tube.castShadow = true;
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.25, 7), mats.accent);
      cone.rotation.x = Math.PI / 2;
      cone.position.set(0.05, -0.1, -0.52);
      weapon.add(tube, cone);
    } else {
      // Assault rifle
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.55), mats.gun);
      stock.position.set(-0.04, -0.44, 0.35);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.78, 5), mats.gun);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(-0.04, -0.41, 0.85);
      weapon.add(stock, barrel);
    }
    rightArm.add(weapon);
    torso.add(rightArm);

    // Scale slightly to 1.18x so articulated limbs read crisply from elevated bird's-eye view
    g.scale.set(1.18, 1.18, 1.18);

    return {
      group: g,
      bodyRoot,
      torso,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      alive: true,
      fallProg: 0,
      recoil: 0
    };
  }

  // Build detailed multi-part 3D Main Battle Tank (MBT)
  function buildMBTMesh(mats) {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);

    // Main sloped hull chassis
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.15, 6.2), mats.hull);
    body.position.set(0, 1.05, 0);
    body.castShadow = true; body.receiveShadow = true;
    hull.add(body);

    // Sloped front glacis plate
    const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.7, 1.6), mats.hull);
    glacis.position.set(0, 1.05, 3.35);
    glacis.rotation.x = 0.42;
    glacis.castShadow = true;
    hull.add(glacis);

    // Rear engine deck & louvers
    const engine = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 1.8), mats.hullDark);
    engine.position.set(0, 1.68, -1.9);
    hull.add(engine);

    // Twin armored track assemblies + side skirts
    for (const s of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 6.6), mats.track);
      track.position.set(s * 1.72, 0.56, 0);
      track.castShadow = true;
      hull.add(track);

      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 6.3), mats.hullDark);
      skirt.position.set(s * 2.02, 0.96, 0);
      skirt.castShadow = true;
      hull.add(skirt);
    }

    // Faction ID stripe on hull front & rear
    const idBar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.55), mats.accent);
    idBar.position.set(0, 1.65, -0.35);
    hull.add(idBar);

    // Independently rotating 3D Turret
    const turret = new THREE.Group();
    turret.position.set(0, 1.72, 0.25);
    hull.add(turret);

    const tBase = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.92, 3.2), mats.hull);
    tBase.position.set(0, 0.46, -0.2);
    tBase.castShadow = true; tBase.receiveShadow = true;
    turret.add(tBase);

    // Angled turret cheeks
    const tFront = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.78, 1.0), mats.hullDark);
    tFront.position.set(0, 0.42, 1.55);
    tFront.castShadow = true;
    turret.add(tFront);

    // Rear bustle rack + faction recognition panel
    const bustle = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.95), mats.hullDark);
    bustle.position.set(0, 0.56, -2.05);
    turret.add(bustle);
    const tStripe = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 0.7), mats.accent);
    tStripe.position.set(0, 0.94, -0.9);
    turret.add(tStripe);

    // Commander cupola & hatch
    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.34, 8), mats.hullDark);
    cupola.position.set(-0.55, 1.05, -0.35);
    turret.add(cupola);

    // Whip antenna & small tactical pennant
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 2.8, 4), mats.gun);
    ant.position.set(0.95, 2.2, -1.5);
    turret.add(ant);
    const pen = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.95), mats.pennant);
    pen.position.set(0.95, 3.2, -1.95);
    turret.add(pen);

    // Recoiling Cannon Barrel assembly
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.48, 1.85);
    turret.add(barrelGroup);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 4.6, 8), mats.gun);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 2.3);
    barrel.castShadow = true;
    barrelGroup.add(barrel);

    // Bore evacuator (fume extractor)
    const evac = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.95, 8), mats.hullDark);
    evac.rotation.x = Math.PI / 2;
    evac.position.set(0, 0, 2.4);
    barrelGroup.add(evac);

    return { root, hull, turret, barrelGroup, wheels: [] };
  }

  // Build 3D IFV (Tracked Armoured Fighting Vehicle with Autocannon + ATGM pod)
  function buildIFVMesh(mats) {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.25, 5.4), mats.hull);
    body.position.set(0, 1.05, 0);
    body.castShadow = true; body.receiveShadow = true;
    hull.add(body);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.8, 1.2), mats.hull);
    nose.position.set(0, 0.98, 2.9);
    nose.rotation.x = 0.45;
    hull.add(nose);

    for (const s of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.92, 5.6), mats.track);
      track.position.set(s * 1.48, 0.48, 0);
      track.castShadow = true;
      hull.add(track);
    }

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.5), mats.accent);
    stripe.position.set(0, 1.72, -1.5);
    hull.add(stripe);

    const turret = new THREE.Group();
    turret.position.set(0, 1.72, 0.45);
    hull.add(turret);

    const tBox = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 2.1), mats.hullDark);
    tBox.position.set(0, 0.39, 0);
    tBox.castShadow = true;
    turret.add(tBox);

    // Side ATGM launcher pod
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 1.45), mats.accent);
    pod.position.set(1.08, 0.48, -0.1);
    turret.add(pod);

    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.42, 1.05);
    turret.add(barrelGroup);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.75, 6), mats.gun);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 1.35);
    barrel.castShadow = true;
    barrelGroup.add(barrel);

    return { root, hull, turret, barrelGroup, wheels: [] };
  }

  // Build 3D Recon Armored Car (4x4 Wheeled Scout)
  function buildReconMesh(mats) {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 4.3), mats.hull);
    chassis.position.set(0, 1.0, 0);
    chassis.castShadow = true; chassis.receiveShadow = true;
    hull.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.62, 2.1), mats.hullDark);
    cabin.position.set(0, 1.72, -0.15);
    cabin.castShadow = true;
    hull.add(cabin);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.36, 0.18), mats.glass);
    visor.position.set(0, 1.76, 0.92);
    hull.add(visor);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.12, 0.5), mats.accent);
    stripe.position.set(0, 1.5, 1.55);
    hull.add(stripe);

    // 4 spinning 3D off-road wheels
    const wheels = [];
    const wGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.46, 10);
    wGeo.rotateZ(Math.PI / 2);
    const wOffsets = [[-1.18, 0.56, 1.35], [1.18, 0.56, 1.35], [-1.18, 0.56, -1.35], [1.18, 0.56, -1.35]];
    for (const wo of wOffsets) {
      const w = new THREE.Mesh(wGeo, mats.track);
      w.position.set(wo[0], wo[1], wo[2]);
      w.castShadow = true;
      hull.add(w);
      wheels.push(w);
    }

    // Roof recon turret + optics mast
    const turret = new THREE.Group();
    turret.position.set(0, 2.08, -0.2);
    hull.add(turret);

    const tRing = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.32, 8), mats.hullDark);
    tRing.position.y = 0.16;
    turret.add(tRing);

    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.25, 0.45);
    turret.add(barrelGroup);

    const mg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.65, 5), mats.gun);
    mg.rotation.x = Math.PI / 2;
    mg.position.set(0, 0, 0.8);
    barrelGroup.add(mg);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.35, 5), mats.gun);
    mast.position.set(-0.35, 0.78, -0.3);
    const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.35), mats.accent);
    sensor.position.set(-0.35, 1.48, -0.3);
    turret.add(mast, sensor);

    return { root, hull, turret, barrelGroup, wheels };
  }

  // Build 3D Self-Propelled Artillery (SPG) with elevating long 155mm howitzer
  function buildSPGMesh(mats) {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);

    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.2, 6.8), mats.hull);
    body.position.set(0, 1.08, 0);
    body.castShadow = true; body.receiveShadow = true;
    hull.add(body);

    for (const s of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 7.0), mats.track);
      track.position.set(s * 1.75, 0.56, 0);
      track.castShadow = true;
      hull.add(track);
    }

    // Rear recoil spades
    const spade = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.85, 0.45), mats.hullDark);
    spade.position.set(0, 0.65, -3.55);
    hull.add(spade);

    // Rear-mounted enclosed howitzer turret
    const turret = new THREE.Group();
    turret.position.set(0, 1.72, -0.95);
    hull.add(turret);

    const tBox = new THREE.Mesh(new THREE.BoxGeometry(2.85, 1.45, 3.6), mats.hullDark);
    tBox.position.set(0, 0.72, 0);
    tBox.castShadow = true;
    turret.add(tBox);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.14, 0.6), mats.accent);
    stripe.position.set(0, 1.48, -0.9);
    turret.add(stripe);

    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.88, 1.65);
    barrelGroup.rotation.x = -0.38; // Elevated indirect-fire angle
    turret.add(barrelGroup);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 5.8, 8), mats.gun);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 2.9);
    barrel.castShadow = true;
    barrelGroup.add(barrel);

    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.65), mats.hullDark);
    brake.position.set(0, 0, 5.8);
    barrelGroup.add(brake);

    return { root, hull, turret, barrelGroup, wheels: [] };
  }

  // Create full 3D visual representation for any unit formation
  function createUnitVisual(unit, scene) {
    const mats = getMats(unit.faction);
    const def = UNIT_DEFS[unit.type];
    const root = new THREE.Group();

    // Subtle ground selection ring (ONLY shown when player selects unit!)
    const selGeo = new THREE.RingGeometry(def.radius * 0.9, def.radius * 1.15, 28);
    selGeo.rotateX(-Math.PI / 2);
    const selMat = new THREE.MeshBasicMaterial({
      color: 0xd4953a,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });
    const selRing = new THREE.Mesh(selGeo, selMat);
    selRing.position.y = 0.22;
    selRing.visible = false;
    root.add(selRing);

    let vehicle = null;
    let soldiers = null;

    if (def.category === 'infantry') {
      soldiers = [];
      const offsets = def.count === 5
        ? [[0, 0.8], [-1.9, -0.4], [1.9, -0.4], [-1.1, -2.0], [1.2, -2.0]]
        : [[0, 0.6], [-1.5, -1.1], [1.5, -1.1]];
      for (let i = 0; i < def.count; i++) {
        const s = buildSoldierMesh(mats, unit.type === 'at_team' && i === 0);
        s.offsetX = offsets[i][0];
        s.offsetZ = offsets[i][1];
        s.phase = i * 1.37;
        s.group.position.set(s.offsetX, 0, s.offsetZ);
        root.add(s.group);
        soldiers.push(s);
      }
    } else {
      if (unit.type === 'mbt') vehicle = buildMBTMesh(mats);
      else if (unit.type === 'ifv') vehicle = buildIFVMesh(mats);
      else if (unit.type === 'recon') vehicle = buildReconMesh(mats);
      else vehicle = buildSPGMesh(mats);
      root.add(vehicle.root);
    }

    scene.add(root);

    return {
      root,
      selRing,
      vehicle,
      soldiers,
      mats
    };
  }

  // Update 3D model animations, terrain alignment, turret tracking, soldier stride & crouching
  function updateUnitVisual(unit, dt, time) {
    const vis = unit.vis;
    if (!vis) return;
    const T = G.Terrain;
    const y = T.getWalkableHeight(unit.x, unit.z);
    vis.root.position.set(unit.x, y, unit.z);
    vis.selRing.visible = !!unit.selected;

    if (vis.vehicle) {
      const v = vis.vehicle;
      v.root.rotation.y = unit.heading;

      // Terrain slope pitch & roll suspension alignment
      const norm = T.getNormal(unit.x, unit.z);
      const fwdX = Math.sin(unit.heading), fwdZ = Math.cos(unit.heading);
      const rightX = Math.cos(unit.heading), rightZ = -Math.sin(unit.heading);
      const slopePitch = -(norm.x * fwdX + norm.z * fwdZ) * 0.72;
      const slopeRoll = (norm.x * rightX + norm.z * rightZ) * 0.72;

      // Recoil hull rock + barrel kickback recovery
      unit.recoil = Math.max(0, unit.recoil - dt * 3.2);
      const recoilRock = -unit.recoil * 0.085;
      v.hull.rotation.x += (slopePitch + recoilRock - v.hull.rotation.x) * Math.min(1, dt * 8);
      v.hull.rotation.z += (slopeRoll - v.hull.rotation.z) * Math.min(1, dt * 8);

      // Independent 3D Turret rotation relative to hull
      let relTurret = unit.turretHeading - unit.heading;
      while (relTurret > Math.PI) relTurret -= Math.PI * 2;
      while (relTurret < -Math.PI) relTurret += Math.PI * 2;
      v.turret.rotation.y = relTurret;

      // Barrel kickback
      if (v.barrelGroup) {
        const baseZ = unit.type === 'mbt' ? 1.85 : unit.type === 'spg' ? 1.65 : unit.type === 'ifv' ? 1.05 : 0.45;
        v.barrelGroup.position.z = baseZ - unit.recoil * (unit.type === 'mbt' || unit.type === 'spg' ? 0.85 : 0.25);
        if (unit.type === 'spg') {
          const targetPitch = unit.state === 'ARTY_FIRE' ? -0.62 : -0.34;
          v.barrelGroup.rotation.x += (targetPitch - v.barrelGroup.rotation.x) * Math.min(1, dt * 4);
        }
      }

      // Spin 4x4 recon wheels proportional to speed
      if (v.wheels.length && unit.curSpeed > 0.2) {
        for (let i = 0; i < v.wheels.length; i++) {
          v.wheels[i].rotation.x += unit.curSpeed * dt * 1.6;
        }
      }
    } else if (vis.soldiers) {
      const aliveTarget = Math.max(1, Math.ceil((unit.hp / unit.maxHp) * vis.soldiers.length));
      const moving = unit.curSpeed > 0.5;
      const crouching = (!moving && (unit.inCover || unit.state === 'ENGAGE' || unit.state === 'TAKE_COVER' || unit.state === 'SUPPRESSED')) || unit.state === 'SUPPRESSED';
      const aiming = unit.target && (unit.state === 'ENGAGE' || unit.state === 'TAKE_COVER');
      const faceYaw = aiming ? unit.turretHeading : unit.heading;
      const cosH = Math.cos(unit.heading), sinH = Math.sin(unit.heading);

      for (let i = 0; i < vis.soldiers.length; i++) {
        const s = vis.soldiers[i];
        if (i >= aliveTarget && s.alive) {
          s.alive = false;
        }
        // Position each soldier in tactical formation & follow exact terrain height underneath them
        const wxOff = s.offsetX * cosH + s.offsetZ * sinH;
        const wzOff = -s.offsetX * sinH + s.offsetZ * cosH;
        const sy = T.getWalkableHeight(unit.x + wxOff, unit.z + wzOff) - y;
        s.group.position.set(wxOff, sy, wzOff);

        if (!s.alive) {
          s.fallProg = Math.min(1, s.fallProg + dt * 3.5);
          s.group.rotation.x = s.fallProg * (Math.PI / 2);
          s.bodyRoot.position.y = 0.95 * (1 - s.fallProg * 0.72);
          continue;
        }

        s.group.rotation.x = 0;
        s.group.rotation.y = faceYaw;
        s.recoil = Math.max(0, s.recoil - dt * 7);

        if (moving) {
          // Animated walking/running stride!
          const strideFreq = unit.curSpeed * 1.45;
          const ph = time * strideFreq + s.phase;
          const swing = Math.sin(ph) * 0.72;
          s.leftLeg.rotation.x = swing;
          s.rightLeg.rotation.x = -swing;
          s.leftArm.rotation.x = -swing * 0.55;
          s.rightArm.rotation.x = -0.35 + swing * 0.25;
          s.torso.rotation.x = 0.16; // Forward combat jog lean
          s.bodyRoot.position.y = 0.95 + Math.abs(Math.cos(ph)) * 0.1;
        } else if (crouching) {
          // Realistic crouching/kneeling cover stance!
          const low = unit.state === 'SUPPRESSED' ? 0.45 : 0.62;
          s.bodyRoot.position.y += (low - s.bodyRoot.position.y) * Math.min(1, dt * 10);
          s.leftLeg.rotation.x = -0.95;
          s.rightLeg.rotation.x = 0.75;
          s.torso.rotation.x = unit.state === 'SUPPRESSED' ? 0.35 : 0.14;
          s.rightArm.rotation.x = aiming ? (-1.35 + s.recoil * 0.28) : -0.65;
          s.leftArm.rotation.x = aiming ? -1.15 : -0.5;
        } else {
          // Ready standing stance
          s.bodyRoot.position.y += (0.95 - s.bodyRoot.position.y) * Math.min(1, dt * 10);
          s.leftLeg.rotation.x *= 0.85;
          s.rightLeg.rotation.x *= 0.85;
          s.torso.rotation.x *= 0.85;
          s.rightArm.rotation.x = aiming ? (-1.35 + s.recoil * 0.28) : -0.4;
          s.leftArm.rotation.x = aiming ? -1.1 : -0.2;
        }
      }
    }
  }

  // Convert destroyed vehicle into charred burning wreck mesh
  function makeWreck(unit) {
    if (!unit.vis || !unit.vis.vehicle) return null;
    const charred = unit.vis.mats.charred;
    unit.vis.vehicle.root.traverse(obj => {
      if (obj.isMesh) {
        obj.material = charred;
      }
    });
    unit.vis.selRing.visible = false;
    // Slightly tilt wrecked turret
    unit.vis.vehicle.turret.rotation.z = (Math.random() - 0.5) * 0.28;
    unit.vis.vehicle.turret.rotation.x = (Math.random() - 0.5) * 0.18;
    return unit.vis.root;
  }

  G.Units3D = {
    UNIT_DEFS,
    createUnitVisual,
    updateUnitVisual,
    makeWreck
  };
})(window.IronTheater = window.IronTheater || {});
