import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { getHeight, getTerrainNormal } from './terrain.js';

// Realistic military camo tints (NATO weathered olive-drab vs Opposing weathered russet-charcoal)
const FACTION_TINT = {
  ally:  new THREE.Color('#6b7b58'),
  enemy: new THREE.Color('#785848'),
};
const ARMOR_TINT = {
  ally:  new THREE.Color('#84946a'),
  enemy: new THREE.Color('#8c6252'),
};
const WRECK_TINT = new THREE.Color('#22201e');

let _aoTex = null;
function getContactAOTex() {
  if (_aoTex) return _aoTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(8, 10, 7, 0.70)');
  g.addColorStop(0.6, 'rgba(8, 10, 7, 0.34)');
  g.addColorStop(1, 'rgba(8, 10, 7, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _aoTex = new THREE.CanvasTexture(c);
  return _aoTex;
}

function makeContactAO(rx, rz) {
  const geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactAOTex(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 0.06;
  return m;
}

function makeSelectRing(radius, faction) {
  const geo = new THREE.RingGeometry(radius * 0.92, radius * 1.06, 28);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: faction === 'ally' ? 0xd4ae60 : 0xb35542,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 0.12;
  m.visible = false;
  return m;
}

function prepArmorTex(loader, path, isColor = true, rep = 3) {
  const t = loader.load(path);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.anisotropy = 8;
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class UnitVisualFactory {
  constructor(scene, models, texLoader = null) {
    this.scene = scene;
    this.models = models;
    this.group = new THREE.Group();
    this.group.name = 'Units';
    scene.add(this.group);

    // Load real Poly Haven PBR green_metal_rust texture set for gritty weathered tank/IFV/SPG armor
    if (texLoader) {
      this.armorDiff = prepArmorTex(texLoader, './assets/textures/green_metal_rust_diff.jpg', true, 4);
      this.armorNor  = prepArmorTex(texLoader, './assets/textures/green_metal_rust_nor.jpg', false, 4);
      this.armorArm  = prepArmorTex(texLoader, './assets/textures/green_metal_rust_arm.jpg', false, 4);
    }
  }

  _applyWeatheredArmor(mesh, faction, matsToTint) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const orig = mesh.material;
    const mName = (orig && orig.name) ? orig.name : '';

    if (mName === 'ArmorMat') {
      const m = new THREE.MeshStandardMaterial({
        name: 'ArmorMat',
        color: ARMOR_TINT[faction].clone(),
        map: this.armorDiff || (orig ? orig.map : null),
        normalMap: this.armorNor || null,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: this.armorArm || null,
        aoMap: this.armorArm || null,
        aoMapIntensity: 0.75,
        roughness: 0.86,
        metalness: 0.24,
      });
      mesh.material = m;
      matsToTint.push(m);
    } else if (mName === 'TrackMat') {
      const m = orig.clone();
      m.color.setHex(0x3a342c); // Mud-darkened weathered tracks
      m.roughness = 0.94;
      m.metalness = 0.22;
      mesh.material = m;
      matsToTint.push(m);
    } else if (mName === 'GunmetalMat') {
      const m = orig.clone();
      m.color.setHex(0x383c38);
      m.roughness = 0.50;
      m.metalness = 0.68;
      mesh.material = m;
      matsToTint.push(m);
    } else {
      const m = orig.clone();
      m.roughness = Math.max(m.roughness ?? 0.7, 0.68);
      mesh.material = m;
      matsToTint.push(m);
    }
  }

  createUnitVisual(unit) {
    const root = new THREE.Group();
    const tint = FACTION_TINT[unit.faction];

    if (unit.kind === 'infantry') {
      // REAL RIGGED HUMAN SOLDIER (Mixamo Soldier.glb + SkeletonUtils.clone + full-scale 3D Assault Rifle)
      const soldier = SkeletonUtils.clone(this.models.soldier.scene);
      soldier.scale.setScalar(1.04); // ~1.88m realistic human height
      soldier.rotation.y = Math.PI;

      let rightHandBone = null;
      let spineBone = null;
      const matsToTint = [];

      soldier.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = o.material.clone();
          if (o.material.name && o.material.name.includes('Visor')) {
            o.material.color.setHex(0x1a1d19);
            o.material.roughness = 0.30;
            o.material.metalness = 0.45;
          } else {
            o.material.color.copy(tint);
            o.material.roughness = 0.86;
            o.material.metalness = 0.10;
          }
          matsToTint.push(o.material);
        }
        if (o.isBone) {
          const n = o.name.toLowerCase();
          if (n.includes('righthand') && !n.includes('thumb') && !n.includes('index') && !n.includes('middle') && !n.includes('ring') && !n.includes('pinky')) {
            rightHandBone = o;
          }
          if (n === 'mixamorig:spine' || n === 'mixamorigspine') {
            spineBone = o;
          }
        }
      });

      // Attach full-size 3D M4/HK416 assault rifle to right hand bone!
      // NOTE: Mixamo Character armature has scale 0.01 (cm), so bone-local scale 118 = ~1.18m world rifle!
      if (rightHandBone && this.models.rifle) {
        const rifle = this.models.rifle.clone();
        rifle.scale.setScalar(92);
        rifle.position.set(2.0, 9.5, 4.0);
        rifle.rotation.set(Math.PI * 0.36, 0.22, -Math.PI * 0.08);
        rifle.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            o.material = o.material.clone();
            o.material.color.setHex(0x262927);
            o.material.roughness = 0.46;
            o.material.metalness = 0.72;
          }
        });
        rightHandBone.add(rifle);
      }

      const mixer = new THREE.AnimationMixer(soldier);
      const clips = this.models.soldier.animations || [];
      const actions = {};
      for (const c of clips) {
        actions[c.name] = mixer.clipAction(c);
      }
      if (actions.Idle) {
        actions.Idle.play();
      }

      root.add(soldier);
      root.add(makeContactAO(0.75, 0.75));
      const ring = makeSelectRing(1.15, unit.faction);
      root.add(ring);

      this.group.add(root);
      return {
        root,
        meshRoot: soldier,
        turret: null,
        mixer,
        actions,
        currentAnim: 'Idle',
        spineBone,
        ring,
        mats: matsToTint,
        recoil: 0,
        muzzleLocal: new THREE.Vector3(0.24, 1.38, 1.05),
      };
    }

    // --- ARMORED VEHICLES (MBT, IFV, SPG, RECON MRAP) ---
    const hullWrap = new THREE.Group();
    let turretWrap = null;
    let mixer = null;
    let driveAction = null;
    const matsToTint = [];
    let aoRx = 2.4, aoRz = 4.2, ringR = 3.8;
    let muzzleLocal = new THREE.Vector3(0, 2.0, 5.5);

    if (unit.kind === 'recon') {
      const mrap = SkeletonUtils.clone(this.models.reconMrap.scene);
      mrap.scale.setScalar(0.84);
      mrap.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = o.material.clone();
          o.material.color.lerp(tint, 0.45);
          o.material.roughness = Math.max(o.material.roughness ?? 0.65, 0.72);
          matsToTint.push(o.material);
        }
      });
      if (this.models.reconMrap.animations && this.models.reconMrap.animations.length) {
        mixer = new THREE.AnimationMixer(mrap);
        driveAction = mixer.clipAction(this.models.reconMrap.animations[0]);
        driveAction.play();
        driveAction.timeScale = 0;
      }
      hullWrap.add(mrap);
      aoRx = 1.9; aoRz = 3.7; ringR = 3.5;
      muzzleLocal.set(0, 2.25, 2.2);
    } else {
      const hullSrc = unit.kind === 'mbt' ? this.models.mbtHull
                    : unit.kind === 'ifv' ? this.models.ifvHull
                    : this.models.spgHull;
      const turrSrc = unit.kind === 'mbt' ? this.models.mbtTurret
                    : unit.kind === 'ifv' ? this.models.ifvTurret
                    : this.models.spgTurret;
      const pivot = unit.kind === 'mbt' ? [0, 1.48, 0.25]
                  : unit.kind === 'ifv' ? [0, 1.72, -0.05]
                  : [0, 1.54, -0.85];
      muzzleLocal = unit.kind === 'mbt' ? new THREE.Vector3(0, 0.48, 6.95)
                  : unit.kind === 'ifv' ? new THREE.Vector3(0, 0.40, 3.90)
                  : new THREE.Vector3(0, 1.45, 7.35);

      const hull = hullSrc.clone();
      hull.traverse((o) => {
        if (o.isMesh) this._applyWeatheredArmor(o, unit.faction, matsToTint);
      });
      hullWrap.add(hull);

      turretWrap = new THREE.Group();
      turretWrap.position.set(pivot[0], pivot[1], pivot[2]);
      const turr = turrSrc.clone();
      turr.traverse((o) => {
        if (o.isMesh) this._applyWeatheredArmor(o, unit.faction, matsToTint);
      });
      turretWrap.add(turr);
      hullWrap.add(turretWrap);

      aoRx = unit.kind === 'ifv' ? 2.1 : 2.5;
      aoRz = unit.kind === 'ifv' ? 3.8 : 4.5;
      ringR = unit.kind === 'ifv' ? 3.6 : 4.4;
    }

    root.add(hullWrap);
    root.add(makeContactAO(aoRx, aoRz));
    const ring = makeSelectRing(ringR, unit.faction);
    root.add(ring);

    this.group.add(root);
    return {
      root,
      meshRoot: hullWrap,
      turret: turretWrap,
      mixer,
      driveAction,
      ring,
      mats: matsToTint,
      recoil: 0,
      muzzleLocal,
    };
  }

  updateUnitVisual(unit, dt) {
    const v = unit.vis;
    if (!v) return;

    const y = getHeight(unit.x, unit.z);
    v.root.position.set(unit.x, y, unit.z);

    if (unit.dead) {
      if (unit.kind === 'infantry') {
        v.meshRoot.rotation.x = THREE.MathUtils.lerp(v.meshRoot.rotation.x, Math.PI * 0.48, dt * 6);
        v.meshRoot.position.y = THREE.MathUtils.lerp(v.meshRoot.position.y, 0.14, dt * 6);
      } else {
        if (!v._wrecked) {
          v._wrecked = true;
          for (const m of v.mats) {
            m.color.copy(WRECK_TINT);
            m.roughness = 0.96;
          }
          if (v.turret) v.turret.rotation.z = 0.08;
        }
      }
      v.ring.visible = false;
      return;
    }

    if (v.recoil > 0) v.recoil = Math.max(0, v.recoil - dt * 3.8);

    if (unit.kind === 'infantry') {
      v.root.rotation.y = unit.yaw;
      const spd = Math.hypot(unit.vx, unit.vz);
      const want = spd > 3.2 ? 'Run' : spd > 0.35 ? 'Walk' : 'Idle';
      if (v.actions && v.actions[want] && v.currentAnim !== want) {
        const prev = v.actions[v.currentAnim];
        const next = v.actions[want];
        if (prev) prev.fadeOut(0.18);
        next.reset().fadeIn(0.18).play();
        v.currentAnim = want;
      }
      if (v.mixer) {
        v.mixer.timeScale = want === 'Run' ? 1.15 : want === 'Walk' ? 1.05 : 0.85;
        v.mixer.update(dt);
      }
      const crouch = (spd < 0.4 && unit.inCombat) ? -0.28 : 0.0;
      v.meshRoot.position.y = THREE.MathUtils.lerp(v.meshRoot.position.y, crouch, dt * 8);
      if (v.spineBone) {
        v.spineBone.rotation.x = THREE.MathUtils.lerp(v.spineBone.rotation.x, crouch < -0.1 ? 0.24 - v.recoil * 0.14 : 0, dt * 10);
      }
    } else {
      const n = getTerrainNormal(unit.x, unit.z);
      const fwd = new THREE.Vector3(Math.sin(unit.yaw), 0, Math.cos(unit.yaw));
      const right = new THREE.Vector3().crossVectors(n, fwd).normalize();
      const alignedFwd = new THREE.Vector3().crossVectors(right, n).normalize();
      const mat4 = new THREE.Matrix4().makeBasis(right, n, alignedFwd);
      const targetQ = new THREE.Quaternion().setFromRotationMatrix(mat4);
      v.meshRoot.quaternion.slerp(targetQ, Math.min(1, dt * 7));

      if (v.turret) {
        let relYaw = unit.turretYaw - unit.yaw;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        v.turret.rotation.y = relYaw;
        const baseZ = unit.kind === 'mbt' ? 0.25 : unit.kind === 'ifv' ? -0.05 : -0.85;
        v.turret.position.z = baseZ - v.recoil * 0.35;
      }
      if (v.mixer && v.driveAction) {
        const spd = Math.hypot(unit.vx, unit.vz);
        v.driveAction.timeScale = spd * 0.28;
        v.mixer.update(dt);
      }
    }
  }

  getMuzzleWorldPos(unit) {
    const v = unit.vis;
    if (!v) return new THREE.Vector3(unit.x, getHeight(unit.x, unit.z) + 1.5, unit.z);
    const pt = v.muzzleLocal.clone();
    if (v.turret) {
      v.turret.localToWorld(pt);
    } else {
      v.root.localToWorld(pt);
    }
    return pt;
  }

  removeUnitVisual(unit) {
    if (unit.vis && unit.vis.root) {
      this.group.remove(unit.vis.root);
    }
  }
}
