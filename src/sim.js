import * as THREE from 'three';
import { getHeight, getGroundHeight, getRiverX, getRiverHalfWidth, BRIDGES, HALF_WORLD, WATER_LEVEL, isInWater, isOnBridge } from './terrain.js';

export const SECTORS = [
  { id: 'west',    name: 'West Town',       x: -44, z: -2,  owner: 'ally',  capture: 100 },
  { id: 'bridge',  name: 'Viaduct',         x:  -2, z: -4.9, owner: 'neutral', capture: 0 },
  { id: 'square',  name: 'Kestrel',         x:  34, z: -4.5, owner: 'enemy', capture: -100 },
  { id: 'north',   name: 'North Br.',       x:  -6, z: -56.0, owner: 'neutral', capture: 0 },
  { id: 'ridge',   name: 'East Ridge',      x:  58, z: -48, owner: 'enemy', capture: -100 },
];

const UNIT_STATS = {
  infantry: { name: 'Rifleman',       hp: 85,  speed: 5.4, range: 34, fireRate: 1.05, dmg: 12, splash: 0,   heavy: false, radius: 0.7 },
  recon:    { name: 'Cougar MRAP',    hp: 210, speed: 9.2, range: 44, fireRate: 0.65, dmg: 18, splash: 0,   heavy: false, radius: 2.5 },
  ifv:      { name: 'Bradley IFV',    hp: 340, speed: 7.4, range: 52, fireRate: 0.55, dmg: 26, splash: 2.2, heavy: false, radius: 2.8 },
  mbt:      { name: 'Main Battle Tank', hp: 560, speed: 6.2, range: 64, fireRate: 2.8,  dmg: 95, splash: 4.2, heavy: true,  radius: 3.3 },
  spg:      { name: '155mm Howitzer', hp: 280, speed: 5.0, range: 98, fireRate: 5.2,  dmg: 130, splash: 8.5, heavy: true, radius: 3.3 },
};

function angleLerp(cur, target, t) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, t);
}

export class BattlefieldSim {
  constructor(scene, visualFactory, buildings, vfx, audio, onFeed) {
    this.scene = scene;
    this.visualFactory = visualFactory;
    this.buildings = buildings;
    this.vfx = vfx;
    this.audio = audio;
    this.onFeed = onFeed || (() => {});

    this.units = [];
    this.wrecks = [];
    this.nextId = 1;
    this.time = 0;
    this.doctrine = 'balanced'; // 'aggressive' | 'balanced' | 'defensive'
    this.activeOrder = null;
    this.artyCooldown = 0;
    this.reservesCooldown = 0;
    this.reinforceTimer = 4.0;
    this.selectedUnit = null;

    this.sectors = SECTORS.map(s => ({ ...s }));
    this._buildSectorFlags();
    this._spawnInitialForces();
  }

  _buildSectorFlags() {
    this.flagGroup = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3833, roughness: 0.7, metalness: 0.5 });
    for (const s of this.sectors) {
      const g = new THREE.Group();
      const y = getHeight(s.x, s.z);
      g.position.set(s.x, y, s.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), poleMat);
      pole.position.y = 3.1;
      pole.castShadow = true;
      g.add(pole);
      const fMat = new THREE.MeshStandardMaterial({ color: 0x8e8772, roughness: 0.85, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.15), fMat);
      flag.position.set(1.05, 5.4, 0);
      flag.castShadow = true;
      g.add(flag);
      s._flagMat = fMat;
      s._flagMesh = flag;
      this.flagGroup.add(g);
    }
    this.scene.add(this.flagGroup);
  }

  spawnUnit(kind, faction, x, z, squadId = 0) {
    const st = UNIT_STATS[kind];
    const u = {
      id: this.nextId++,
      kind,
      name: st.name,
      faction,
      squadId,
      x, z,
      vx: 0, vz: 0,
      yaw: faction === 'ally' ? Math.PI * 0.5 : -Math.PI * 0.5,
      turretYaw: faction === 'ally' ? Math.PI * 0.5 : -Math.PI * 0.5,
      hp: st.hp,
      maxHp: st.hp,
      speed: st.speed,
      range: st.range,
      fireRate: st.fireRate,
      dmg: st.dmg,
      splash: st.splash,
      heavy: st.heavy,
      radius: st.radius,
      cooldown: Math.random() * st.fireRate,
      targetPos: null,
      targetUnit: null,
      inCombat: false,
      dead: false,
      deadTime: 0,
      orderMode: null,
      smokeTimer: 0,
      vis: null,
    };
    u.vis = this.visualFactory.createUnitVisual(u);
    this.visualFactory.updateUnitVisual(u, 0.016);
    this.units.push(u);
    return u;
  }

  spawnSquad(faction, cx, cz, count = 4) {
    const sid = this.nextId;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + 0.4;
      const r = 1.9 + (i % 2) * 0.8;
      this.spawnUnit('infantry', faction, cx + Math.cos(ang) * r, cz + Math.sin(ang) * r, sid);
    }
  }

  _spawnInitialForces() {
    // ALLIED NATO FORCE (West side pushing toward Central Viaduct & North Bridge)
    this.spawnUnit('mbt',   'ally', -16, -0.5); // Tank rolling onto Central Viaduct approach!
    this.spawnUnit('ifv',   'ally', -28,  5.5);
    this.spawnUnit('recon', 'ally', -32, -48);
    this.spawnUnit('spg',   'ally', -64,  10);
    this.spawnSquad('ally', -21, -6.5, 4);      // Kestrel West infantry in cover near Town Hall
    this.spawnSquad('ally', -19,  7.5, 4);      // Viaduct south infantry
    this.spawnSquad('ally', -22, -48, 4);       // North Bridge infantry

    // OPPOSING FORCE (East side contesting Central Viaduct, Kestrel East & North Bridge)
    this.spawnUnit('mbt',   'enemy',  17,  0.6); // Opposing MBT contesting Viaduct!
    this.spawnUnit('ifv',   'enemy',  28, -5.0);
    this.spawnUnit('recon', 'enemy',  26, -51);
    this.spawnUnit('spg',   'enemy',  66, -12);
    this.spawnSquad('enemy',  18, -6.5, 4);     // Bridgehead Manor defenders
    this.spawnSquad('enemy',  19,  7.5, 4);     // East Depot defenders
    this.spawnSquad('enemy',  18, -48, 4);      // North Bridge defenders
  }

  issueOrder(order, wx, wz) {
    if (order === 'arty') {
      if (this.artyCooldown > 0) {
        this.onFeed('Artillery battery reloading...', 'ally');
        return;
      }
      this.artyCooldown = 14;
      this.onFeed('155mm Fire Mission inbound!', 'ally');
      for (let i = 0; i < 4; i++) {
        setTimeout(() => {
          const sx = wx + (Math.random() - 0.5) * 14;
          const sz = wz + (Math.random() - 0.5) * 14;
          this.detonateShell(sx, sz, 115, 9.0, 1.55);
        }, 450 + i * 380);
      }
      return;
    }

    if (order === 'reserves') {
      if (this.reservesCooldown > 0) {
        this.onFeed('Reserves staging — stand by...', 'ally');
        return;
      }
      this.reservesCooldown = 18;
      this.spawnUnit('mbt', 'ally', -84, (Math.random() - 0.5) * 14);
      this.spawnSquad('ally', -80, (Math.random() - 0.5) * 20, 4);
      this.onFeed('Allied armored reserves entering from West!', 'ally');
      return;
    }

    if (order === 'retreat') {
      for (const u of this.units) {
        if (!u.dead && u.faction === 'ally') {
          u.orderMode = 'retreat';
          u.targetPos = { x: -62 + (Math.random() - 0.5) * 16, z: (Math.random() - 0.5) * 32 };
        }
      }
      this.onFeed('Tactical pullback ordered to West staging line.', 'ally');
      return;
    }

    // Point-targeted orders: assault, defend, recon
    let count = 0;
    for (const u of this.units) {
      if (u.dead || u.faction !== 'ally') continue;
      if (order === 'recon' && u.kind !== 'recon' && u.kind !== 'infantry') continue;
      u.orderMode = order;
      const spread = u.kind === 'infantry' ? 6.5 : 10.5;
      u.targetPos = {
        x: THREE.MathUtils.clamp(wx + (Math.random() - 0.5) * spread, -HALF_WORLD + 8, HALF_WORLD - 8),
        z: THREE.MathUtils.clamp(wz + (Math.random() - 0.5) * spread, -HALF_WORLD + 8, HALF_WORLD - 8),
      };
      count++;
    }
    const labels = { assault: 'Assault', defend: 'Defensive hold', recon: 'Forward recon' };
    this.onFeed((labels[order] || order) + ' order issued to ' + count + ' units.', 'ally');
  }

  detonateShell(x, z, dmg, splash, vfxScale = 1.1) {
    const y = getHeight(x, z);
    this.vfx.spawnExplosion(x, y + 0.3, z, vfxScale, true);
    this.audio.playExplosion(vfxScale);
    for (const u of this.units) {
      if (u.dead) continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d < splash) {
        const falloff = 1 - (d / splash) * 0.7;
        this._damageUnit(u, dmg * falloff);
      }
    }
    for (const b of this.buildings) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < splash + b.radius * 0.65) {
        b.damage(dmg * 0.85, this.vfx);
      }
    }
  }

  _damageUnit(u, amount) {
    if (u.dead) return;
    u.hp -= amount;
    if (u.hp <= 0) {
      u.hp = 0;
      u.dead = true;
      u.deadTime = 0;
      if (u.kind !== 'infantry') {
        const y = getHeight(u.x, u.z);
        this.vfx.spawnExplosion(u.x, y + 1.1, u.z, 1.45, true);
        this.audio.playExplosion(1.3);
        this.onFeed((u.faction === 'ally' ? 'Allied ' : 'Opposing ') + u.name + ' knocked out!', u.faction === 'ally' ? 'enemy' : 'ally');
      }
    }
  }

  _pickObjective(u) {
    // Choose a contested or enemy sector based on doctrine
    let best = this.sectors[1]; // Central Viaduct default
    let bestScore = -1e9;
    for (const s of this.sectors) {
      const d = Math.hypot(s.x - u.x, s.z - u.z);
      const isOurs = s.owner === u.faction;
      const isContested = s.owner === 'neutral';
      let score = -d * 0.5;
      if (!isOurs) score += (this.doctrine === 'aggressive' || u.faction === 'enemy') ? 52 : 34;
      if (isContested) score += 28;
      if (this.doctrine === 'defensive' && u.faction === 'ally' && isOurs) score += 35;
      score += Math.sin(u.id * 1.7 + s.x) * 14;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    const spread = u.kind === 'spg' ? 22 : (u.kind === 'infantry' ? 8 : 11);
    const offsetX = u.kind === 'spg' ? (u.faction === 'ally' ? -36 : 36) : 0;
    return {
      x: THREE.MathUtils.clamp(best.x + offsetX + (Math.random() - 0.5) * spread, -HALF_WORLD + 10, HALF_WORLD - 10),
      z: THREE.MathUtils.clamp(best.z + (Math.random() - 0.5) * spread, -HALF_WORLD + 10, HALF_WORLD - 10),
    };
  }

  _isBlockedWater(x, z, radius = 1.0) {
    const br = isOnBridge(x, z);
    if (br) {
      const maxLat = Math.max(0.8, Math.min(1.8, br.width * 0.5 - radius - 0.85));
      return Math.abs(z - br.z) > maxLat + 0.35;
    }
    if (isInWater(x, z)) return true;
    const margin = radius >= 1.5 ? 0.55 : 0.25;
    if (getGroundHeight(x, z) < WATER_LEVEL + margin) return true;
    if (radius >= 1.5) {
      const r = radius * 0.68;
      if (isInWater(x + r, z) || isInWater(x - r, z) || isInWater(x, z + r) || isInWater(x, z - r)) {
        return true;
      }
    }
    return false;
  }

  _clampToBridgeIfOn(u) {
    const br = isOnBridge(u.x, u.z);
    if (br) {
      const maxLat = Math.max(0.8, Math.min(1.8, br.width * 0.5 - u.radius - 0.85));
      u.z = THREE.MathUtils.clamp(u.z, br.z - maxLat, br.z + maxLat);
    }
  }

  _steerWaypoint(u, tx, tz) {
    // Strict bridge centerline approach & crossing so vehicles NEVER drive off bridges into water!
    const uRx = getRiverX(u.z);
    const tRx = getRiverX(tz);
    const uSide = u.x < uRx ? -1 : 1;
    const tSide = tx < tRx ? -1 : 1;
    const laneOff = THREE.MathUtils.clamp(((u.id % 3) - 1) * 0.95, -1.6, 1.6);

    const curB = isOnBridge(u.x, u.z);
    if (curB && uSide !== tSide) {
      const bRx = getRiverX(curB.z);
      const exitX = bRx - uSide * (getRiverHalfWidth(curB.z) + 10.0);
      return { x: exitX, z: curB.z + laneOff };
    }

    if (uSide !== tSide) {
      let bestB = BRIDGES[0];
      let bestD = Infinity;
      for (const b of BRIDGES) {
        const d = Math.abs(u.z - b.z) + Math.abs(tz - b.z) * 0.6;
        if (d < bestD) { bestD = d; bestB = b; }
      }
      const bRx = getRiverX(bestB.z);
      const rw = getRiverHalfWidth(bestB.z);
      const approachX = bRx + uSide * (rw + 10.5);
      // Must line up strictly within ±1.8m of bridge centerline BEFORE entering bridge deck!
      if (Math.abs(u.z - bestB.z) > 1.85 && Math.abs(u.x - bRx) > rw + 3.5) {
        return { x: approachX, z: bestB.z + laneOff };
      }
      return { x: bRx - uSide * (rw + 10.0), z: bestB.z + laneOff };
    }
    return { x: tx, z: tz };
  }

  update(dt) {
    this.time += dt;
    if (this.artyCooldown > 0) this.artyCooldown = Math.max(0, this.artyCooldown - dt);
    if (this.reservesCooldown > 0) this.reservesCooldown = Math.max(0, this.reservesCooldown - dt);

    // Continuous autonomous off-map reinforcements so the war stays alive forever
    this.reinforceTimer -= dt;
    if (this.reinforceTimer <= 0) {
      this.reinforceTimer = 8.5;
      for (const fac of ['ally', 'enemy']) {
        const alive = this.units.filter(u => !u.dead && u.faction === fac);
        const inf = alive.filter(u => u.kind === 'infantry').length;
        const veh = alive.filter(u => u.kind !== 'infantry').length;
        const spawnX = fac === 'ally' ? -88 : 88;
        const spawnZ = (Math.random() < 0.65) ? (Math.random() - 0.5) * 16 : -52 + (Math.random() - 0.5) * 12;
        if (inf < 10) {
          this.spawnSquad(fac, spawnX, spawnZ, 4);
        }
        if (veh < 4) {
          const pool = ['mbt', 'ifv', 'recon', 'ifv'];
          const kind = pool[Math.floor(Math.random() * pool.length)];
          this.spawnUnit(kind, fac, spawnX, spawnZ + (Math.random() - 0.5) * 8);
        }
      }
    }

    // Update damaged/ruined building smoke wisps
    for (const b of this.buildings) {
      if (b.state === 'damaged' || b.state === 'ruined') {
        b.smokeTimer -= dt;
        if (b.smokeTimer <= 0) {
          b.smokeTimer = b.state === 'ruined' ? 0.55 + Math.random() * 0.45 : 1.1 + Math.random() * 0.7;
          this.vfx.spawnSmoke(b.x, b.y + (b.state === 'ruined' ? 1.4 : b.h * 0.75), b.z, b.state === 'ruined' ? 1.35 : 0.85, 0x2c2926);
        }
      }
    }

    // Update units
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.dead) {
        u.deadTime += dt;
        if (u.kind !== 'infantry' && u.deadTime < 35) {
          u.smokeTimer -= dt;
          if (u.smokeTimer <= 0) {
            u.smokeTimer = 0.35 + Math.random() * 0.25;
            const y = getHeight(u.x, u.z);
            this.vfx.spawnWreckFire(u.x, y + 0.9, u.z, 0.9);
          }
        }
        this.visualFactory.updateUnitVisual(u, dt);
        // Clean up old corpses/wrecks after 38s (infantry after 14s)
        if ((u.kind === 'infantry' && u.deadTime > 14) || u.deadTime > 42) {
          this.visualFactory.removeUnitVisual(u);
          this.units.splice(i, 1);
        }
        continue;
      }

      // 1. Target acquisition
      let nearest = null;
      let nearestD = u.range * 1.15;
      for (const other of this.units) {
        if (other.dead || other.faction === u.faction) continue;
        const d = Math.hypot(other.x - u.x, other.z - u.z);
        if (d < nearestD) { nearestD = d; nearest = other; }
      }
      u.targetUnit = nearest;
      u.inCombat = Boolean(nearest && nearestD <= u.range);

      // 2. Objective selection & bridge-aware movement
      if (!u.targetPos || Math.hypot(u.targetPos.x - u.x, u.targetPos.z - u.z) < 4.5) {
        if (u.orderMode !== 'defend') {
          u.targetPos = this._pickObjective(u);
          u.orderMode = null;
        }
      }

      const stopToFire = u.inCombat && (u.kind === 'infantry' || u.kind === 'spg' || nearestD < u.range * 0.72);
      if (u.targetPos && !stopToFire) {
        const wp = this._steerWaypoint(u, u.targetPos.x, u.targetPos.z);
        const dx = wp.x - u.x;
        const dz = wp.z - u.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.2) {
          const desiredYaw = Math.atan2(dx, dz);
          u.yaw = angleLerp(u.yaw, desiredYaw, dt * (u.kind === 'infantry' ? 8.0 : 2.8));
          const spd = u.speed * (u.inCombat ? 0.65 : 1.0);
          const nx = u.x + Math.sin(u.yaw) * spd * dt;
          const nz = u.z + Math.cos(u.yaw) * spd * dt;
          // Prevent driving/walking into river water, off bridge edges, or inside buildings
          let blocked = this._isBlockedWater(nx, nz, u.radius);
          if (!blocked) {
            for (const b of this.buildings) {
              if (Math.hypot(nx - b.x, nz - b.z) < b.radius + u.radius * 0.7) {
                blocked = true;
                break;
              }
            }
          }
          if (!blocked) {
            u.vx = (nx - u.x) / dt;
            u.vz = (nz - u.z) / dt;
            u.x = THREE.MathUtils.clamp(nx, -HALF_WORLD + 5, HALF_WORLD - 5);
            u.z = THREE.MathUtils.clamp(nz, -HALF_WORLD + 5, HALF_WORLD - 5);
            this._clampToBridgeIfOn(u);
          } else {
            // Slide around obstacle smoothly
            u.yaw += 0.9 * dt;
            u.vx *= 0.5; u.vz *= 0.5;
          }
        } else {
          u.vx *= 0.8; u.vz *= 0.8;
        }
      } else {
        u.vx *= 0.8; u.vz *= 0.8;
      }

      // Soft unit separation (river & bridge-parapet safe!)
      for (const other of this.units) {
        if (other === u || other.dead) continue;
        const dx = u.x - other.x, dz = u.z - other.z;
        const d = Math.hypot(dx, dz);
        const minD = u.radius + other.radius + 0.6;
        if (d > 0.01 && d < minD) {
          const push = (minD - d) * 1.4 * dt;
          const px = u.x + (dx / d) * push;
          const pz = u.z + (dz / d) * push;
          if (!this._isBlockedWater(px, pz, u.radius)) {
            u.x = px;
            u.z = pz;
            this._clampToBridgeIfOn(u);
          }
        }
      }

      // 3. Aiming & Firing
      u.cooldown -= dt;
      if (nearest) {
        const aimYaw = Math.atan2(nearest.x - u.x, nearest.z - u.z);
        if (u.kind === 'infantry' && stopToFire) {
          u.yaw = angleLerp(u.yaw, aimYaw, dt * 9.0);
        }
        u.turretYaw = angleLerp(u.turretYaw, aimYaw, dt * (u.kind === 'mbt' || u.kind === 'spg' ? 2.6 : 5.0));

        if (nearestD <= u.range && u.cooldown <= 0) {
          u.cooldown = u.fireRate * (0.85 + Math.random() * 0.3);
          const mPos = this.visualFactory.getMuzzleWorldPos(u);
          const tY = getHeight(nearest.x, nearest.z) + (nearest.kind === 'infantry' ? 1.1 : 1.4);
          const dirX = Math.sin(u.turretYaw), dirZ = Math.cos(u.turretYaw);

          const fScale = u.kind === 'infantry' ? 0.45 : u.kind === 'ifv' ? 0.85 : u.kind === 'recon' ? 0.65 : 1.35;
          this.vfx.spawnMuzzleFlash(mPos.x, mPos.y, mPos.z, dirX, dirZ, fScale);
          this.vfx.spawnTracer(mPos.x, mPos.y, mPos.z, nearest.x + (Math.random() - 0.5) * 1.4, tY, nearest.z + (Math.random() - 0.5) * 1.4, u.faction === 'ally', u.heavy);
          this.audio.playShot(u.kind);
          if (u.vis) u.vis.recoil = 1.0;

          if (u.splash > 0) {
            this.detonateShell(nearest.x + (Math.random() - 0.5) * 2.5, nearest.z + (Math.random() - 0.5) * 2.5, u.dmg, u.splash, u.heavy ? 1.15 : 0.72);
          } else {
            // Direct hit chance (cover & range factored)
            if (Math.random() < 0.78) {
              this._damageUnit(nearest, u.dmg);
            }
          }
        }
      } else {
        u.turretYaw = angleLerp(u.turretYaw, u.yaw, dt * 2.2);
      }

      if (u.vis) {
        u.vis.ring.visible = (this.selectedUnit === u);
      }
      this.visualFactory.updateUnitVisual(u, dt);
    }

    // Update sector capture progress & flag colors
    for (const s of this.sectors) {
      let allyNear = 0, enemyNear = 0;
      for (const u of this.units) {
        if (u.dead) continue;
        if (Math.hypot(u.x - s.x, u.z - s.z) < 22) {
          if (u.faction === 'ally') allyNear++;
          else enemyNear++;
        }
      }
      if (allyNear !== enemyNear) {
        s.capture = THREE.MathUtils.clamp(s.capture + (allyNear - enemyNear) * 5.5 * dt, -100, 100);
      }
      const prev = s.owner;
      s.owner = s.capture >= 45 ? 'ally' : s.capture <= -45 ? 'enemy' : 'neutral';
      if (prev !== s.owner && s.owner !== 'neutral') {
        this.onFeed(s.name + ' secured by ' + (s.owner === 'ally' ? 'Allied Forces' : 'Opposing Forces') + '!', s.owner);
      }
      if (s._flagMat) {
        s._flagMat.color.setHex(s.owner === 'ally' ? 0x4f7396 : s.owner === 'enemy' ? 0x9e4939 : 0x8e8772);
      }
      if (s._flagMesh) {
        s._flagMesh.rotation.y = Math.sin(this.time * 2.6 + s.x) * 0.22;
      }
    }
  }
}
