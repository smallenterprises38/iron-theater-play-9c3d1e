import { FIXED_STEP_SECONDS, delayTicks } from './simulation/clock.js';
import { DEFAULT_SEED, SeededRandom } from './simulation/random.js';
import { TickEventQueue } from './simulation/events.js';
import { SpatialGrid } from './simulation/spatial-grid.js';
import { UNIT_STATS, COMBAT, FIRE_MISSION, damageMultiplier } from './simulation/gameplay-config.js';
import { getHeight, getGroundHeight, getRiverX, getRiverHalfWidth, BRIDGES, HALF_WORLD, WATER_LEVEL, isInWater, isOnBridge } from './simulation/terrain-math.js';

export const SECTORS = [
  { id: 'west',    name: 'West Town',       x: -44, z: -2,  owner: 'ally',  capture: 100 },
  { id: 'bridge',  name: 'Viaduct',         x:  -2, z: -4.9, owner: 'neutral', capture: 0 },
  { id: 'square',  name: 'Kestrel',         x:  34, z: -4.5, owner: 'enemy', capture: -100 },
  { id: 'north',   name: 'North Br.',       x:  -6, z: -56.0, owner: 'neutral', capture: 0 },
  { id: 'ridge',   name: 'East Ridge',      x:  58, z: -48, owner: 'enemy', capture: -100 },
];

// Unit stats, armour table and fire-mission values live in simulation/gameplay-config.js.
export { UNIT_STATS };
function clamp(x, min, max) { return Math.min(max, Math.max(min, x)); }

function angleLerp(cur, target, t) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, t);
}

export class BattlefieldSim {
  constructor({ buildings = [], seed = DEFAULT_SEED } = {}) {
    this.buildings = buildings;
    this._visualEvents = [];

    this.units = [];
    this.wrecks = [];
    this.nextId = 1;
    this.tick = 0;
    this.time = 0;
    this.seed = seed;
    this.rng = new SeededRandom(seed);
    this.fxRng = new SeededRandom((seed ^ 0x9e3779b9) >>> 0);
    this.events = new TickEventQueue();
    this.spatial = new SpatialGrid(12);
    this._doctrine = 'balanced'; // 'aggressive' | 'balanced' | 'defensive'
    this.activeOrder = null;
    this.artyCooldown = 0;
    this.reservesCooldown = 0;
    this.reinforceTimer = 4.0;
    this.selectedUnit = null;

    this.sectors = SECTORS.map(s => ({ ...s }));
    this._spawnInitialForces();
  }

  // Data-only presentation events. The returned array belongs to one fixed tick.
  _emit(type, payload) { this._visualEvents.push({ type, ...payload }); }
  _feed(message, faction) { this._emit('feed', { message, faction }); }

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
      minRange: st.minRange || 0,
      magazine: st.magazine || 0,
      magLeft: st.magazine || 0,
      reloadTime: st.reloadTime || 0,
      heavy: st.heavy,
      radius: st.radius,
      cooldown: this.rng.next() * st.fireRate,
      targetPos: null,
      targetUnit: null,
      inCombat: false,
      dead: false,
      deadTime: 0,
      orderMode: null,
      smokeTimer: 0,
    };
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

  // Keep the existing HUD API; inputs take effect at the next simulation tick.
  get doctrine() { return this._doctrine; }
  set doctrine(value) {
    if (!['aggressive', 'balanced', 'defensive'].includes(value)) return;
    this.events.scheduleAt(this.tick + 1, 'doctrine', { value });
  }

  issueOrder(order, wx, wz) {
    if (!['assault', 'defend', 'recon', 'arty', 'reserves', 'retreat'].includes(order)) return;
    if (order === 'reserves' || order === 'retreat') { wx = 0; wz = 0; }
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
    this.events.scheduleAt(this.tick + 1, 'order', { order, wx, wz });
  }

  _dispatchEvent({ type, payload }) {
    if (type === 'order') this._applyOrder(payload.order, payload.wx, payload.wz);
    else if (type === 'doctrine') this._doctrine = payload.value;
    else if (type === 'impact') {
      this.detonateShell(
        payload.wx + (this.rng.next() - 0.5) * FIRE_MISSION.scatter * 2,
        payload.wz + (this.rng.next() - 0.5) * FIRE_MISSION.scatter * 2,
        FIRE_MISSION.dmg, FIRE_MISSION.splash, FIRE_MISSION.vfxScale, FIRE_MISSION.source
      );
    } else throw new Error('Unknown simulation event: ' + type);
  }

  // Diagnostic plain-data snapshot for repeatability checks, not a save/load format.
  getGameplaySnapshot() {
    return {
      seed: this.seed, tick: this.tick, time: this.time,
      rng: this.rng.snapshot(), nextId: this.nextId, doctrine: this.doctrine,
      artyCooldown: this.artyCooldown, reservesCooldown: this.reservesCooldown,
      reinforceTimer: this.reinforceTimer,
      nextEventSequence: this.events.nextSequence,
      events: this.events.pending.map(e => ({ ...e, payload: { ...e.payload } })),
      units: this.units.map(u => {
        const { targetUnit, targetPos, smokeTimer, ...state } = u;
        return { ...state, targetUnitId: targetUnit?.id ?? null,
          targetPos: targetPos ? { ...targetPos } : null };
      }),
      sectors: this.sectors.map(({ id, owner, capture }) => ({ id, owner, capture })),
      buildings: this.buildings.map(({ x, z, hp, state }) => ({ x, z, hp, state })),
    };
  }

  _applyOrder(order, wx, wz) {
    if (order === 'arty') {
      if (this.artyCooldown > 0) {
        this._feed('Artillery battery reloading...', 'ally');
        return;
      }
      this.artyCooldown = FIRE_MISSION.cooldown;
      this._feed('155mm Fire Mission inbound!', 'ally');
      for (let i = 0; i < FIRE_MISSION.shells; i++) {
        this.events.scheduleAt(
          this.tick + delayTicks((FIRE_MISSION.firstDelayMs + i * FIRE_MISSION.intervalMs) / 1000), 'impact', { wx, wz }
        );
      }
      return;
    }

    if (order === 'reserves') {
      if (this.reservesCooldown > 0) {
        this._feed('Reserves staging — stand by...', 'ally');
        return;
      }
      this.reservesCooldown = 18;
      this.spawnUnit('mbt', 'ally', -84, (this.rng.next() - 0.5) * 14);
      this.spawnSquad('ally', -80, (this.rng.next() - 0.5) * 20, 4);
      this._feed('Allied armored reserves entering from West!', 'ally');
      return;
    }

    if (order === 'retreat') {
      for (const u of this.units) {
        if (!u.dead && u.faction === 'ally') {
          u.orderMode = 'retreat';
          u.targetPos = { x: -62 + (this.rng.next() - 0.5) * 16, z: (this.rng.next() - 0.5) * 32 };
        }
      }
      this._feed('Tactical pullback ordered to West staging line.', 'ally');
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
        x: clamp(wx + (this.rng.next() - 0.5) * spread, -HALF_WORLD + 8, HALF_WORLD - 8),
        z: clamp(wz + (this.rng.next() - 0.5) * spread, -HALF_WORLD + 8, HALF_WORLD - 8),
      };
      count++;
    }
    const labels = { assault: 'Assault', defend: 'Defensive hold', recon: 'Forward recon' };
    this._feed((labels[order] || order) + ' order issued to ' + count + ' units.', 'ally');
  }

  detonateShell(x, z, dmg, splash, vfxScale = 1.1, sourceKind = null) {
    const y = getHeight(x, z);
    this._emit('explosion', { x, y: y + 0.3, z, scale: vfxScale, crater: true, sound: vfxScale });
    for (const u of this.units) {
      if (u.dead) continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d < splash) {
        const falloff = 1 - (d / splash) * 0.7;
        this._damageUnit(u, dmg * falloff * (sourceKind ? damageMultiplier(sourceKind, u.kind) : 1));
      }
    }
    for (const b of this.buildings) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < splash + b.radius * 0.65) {
        this._damageBuilding(b, dmg * 0.85);
      }
    }
  }

  _damageBuilding(b, amount) {
    if (b.state === 'ruined') return;
    b.hp = Math.max(0, b.hp - amount);
    if (b.hp <= 0) {
      b.state = 'ruined';
      this._emit('explosion', { x: b.x, y: b.y + 2.0, z: b.z, scale: 2.2, crater: true });
    } else if (b.hp < b.maxHp * 0.65 && b.state === 'intact') {
      b.state = 'damaged';
      this._emit('smoke', { x: b.x, y: b.y + b.h * 0.6, z: b.z, scale: 2.8, color: 0x2b2926 });
    }
  }

  _damageUnit(u, amount) {
    if (u.dead) return;
    u.hp -= amount;
    if (u.hp <= 0) {
      u.hp = 0;
      u.dead = true;
      this.spatial.remove(u.id);
      u.deadTime = 0;
      if (u.kind !== 'infantry') {
        const y = getHeight(u.x, u.z);
        this._emit('explosion', { x: u.x, y: y + 1.1, z: u.z, scale: 1.45, crater: true, sound: 1.3 });
        this._feed((u.faction === 'ally' ? 'Allied ' : 'Opposing ') + u.name + ' knocked out!', u.faction === 'ally' ? 'enemy' : 'ally');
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
      x: clamp(best.x + offsetX + (this.rng.next() - 0.5) * spread, -HALF_WORLD + 10, HALF_WORLD - 10),
      z: clamp(best.z + (this.rng.next() - 0.5) * spread, -HALF_WORLD + 10, HALF_WORLD - 10),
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
      u.z = clamp(u.z, br.z - maxLat, br.z + maxLat);
    }
  }

  _steerWaypoint(u, tx, tz) {
    // Strict bridge centerline approach & crossing so vehicles NEVER drive off bridges into water!
    const uRx = getRiverX(u.z);
    const tRx = getRiverX(tz);
    const uSide = u.x < uRx ? -1 : 1;
    const tSide = tx < tRx ? -1 : 1;
    const laneOff = clamp(((u.id % 3) - 1) * 0.95, -1.6, 1.6);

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
    if (dt !== FIXED_STEP_SECONDS) throw new RangeError('BattlefieldSim requires a fixed 20 Hz step');
    this._visualEvents = [];
    this.tick++;
    this.time = this.tick * FIXED_STEP_SECONDS;
    if (this.artyCooldown > 0) this.artyCooldown = Math.max(0, this.artyCooldown - dt);
    if (this.reservesCooldown > 0) this.reservesCooldown = Math.max(0, this.reservesCooldown - dt);

    this.events.drainThrough(this.tick, event => this._dispatchEvent(event));

    // Continuous autonomous off-map reinforcements so the war stays alive forever
    this.reinforceTimer -= dt;
    if (this.reinforceTimer <= 0) {
      this.reinforceTimer = 8.5;
      for (const fac of ['ally', 'enemy']) {
        const alive = this.units.filter(u => !u.dead && u.faction === fac);
        const inf = alive.filter(u => u.kind === 'infantry').length;
        const veh = alive.filter(u => u.kind !== 'infantry').length;
        const spawnX = fac === 'ally' ? -88 : 88;
        const spawnZ = (this.rng.next() < 0.65) ? (this.rng.next() - 0.5) * 16 : -52 + (this.rng.next() - 0.5) * 12;
        if (inf < 10) {
          this.spawnSquad(fac, spawnX, spawnZ, 4);
        }
        if (veh < 4) {
          const pool = ['mbt', 'ifv', 'recon', 'ifv'];
          const kind = pool[Math.floor(this.rng.next() * pool.length)];
          this.spawnUnit(kind, fac, spawnX, spawnZ + (this.rng.next() - 0.5) * 8);
        }
      }
    }

    // Update damaged/ruined building smoke wisps
    for (const b of this.buildings) {
      if (b.state === 'damaged' || b.state === 'ruined') {
        b.smokeTimer -= dt;
        if (b.smokeTimer <= 0) {
          b.smokeTimer = b.state === 'ruined' ? 0.55 + this.fxRng.next() * 0.45 : 1.1 + this.fxRng.next() * 0.7;
          this._emit('smoke', { x: b.x, y: b.y + (b.state === 'ruined' ? 1.4 : b.h * 0.75),
            z: b.z, scale: b.state === 'ruined' ? 1.35 : 0.85, color: 0x2c2926 });
        }
      }
    }

    // Rebuild after queued inputs and reinforcements. Refresh moved points in place
    // so the existing sequential update order remains intact.
    this.spatial.rebuild(this.units.filter(u => !u.dead));

    // Update units
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.dead) {
        u.deadTime += dt;
        if (u.kind !== 'infantry' && u.deadTime < 35) {
          u.smokeTimer -= dt;
          if (u.smokeTimer <= 0) {
            u.smokeTimer = 0.35 + this.fxRng.next() * 0.25;
            const y = getHeight(u.x, u.z);
            this._emit('wreckFire', { x: u.x, y: y + 0.9, z: u.z, scale: 0.9 });
          }
        }
        // Clean up old corpses/wrecks after 38s (infantry after 14s)
        if ((u.kind === 'infantry' && u.deadTime > 14) || u.deadTime > 42) {
          this.units.splice(i, 1);
        }
        continue;
      }

      // 1. Target acquisition
      let nearest = null;
      let nearestD = u.range * COMBAT.acquisitionFactor;
      let nearestUseful = null;
      let nearestUsefulD = nearestD;
      for (const other of this.spatial.queryRadius(u.x, u.z, nearestD)) {
        if (other.dead || other.faction === u.faction) continue;
        const d = Math.hypot(other.x - u.x, other.z - u.z);
        if (d < u.minRange) continue; // inside the weapon's minimum range (indirect fire)
        if (d < nearestD) { nearestD = d; nearest = other; }
        // Prefer the nearest enemy this weapon can actually damage (riflemen do not waste fire on tanks).
        if (d < nearestUsefulD && damageMultiplier(u.kind, other.kind) > 0) { nearestUsefulD = d; nearestUseful = other; }
      }
      if (nearestUseful) { nearest = nearestUseful; nearestD = nearestUsefulD; }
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
            u.x = clamp(nx, -HALF_WORLD + 5, HALF_WORLD - 5);
            u.z = clamp(nz, -HALF_WORLD + 5, HALF_WORLD - 5);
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

      this.spatial.upsert(u);

      // 3. Aiming & Firing
      u.cooldown -= dt;
      if (nearest) {
        const aimYaw = Math.atan2(nearest.x - u.x, nearest.z - u.z);
        if (u.kind === 'infantry' && stopToFire) {
          u.yaw = angleLerp(u.yaw, aimYaw, dt * 9.0);
        }
        u.turretYaw = angleLerp(u.turretYaw, aimYaw, dt * (u.kind === 'mbt' || u.kind === 'spg' ? 2.6 : 5.0));

        const moving = Math.hypot(u.vx, u.vz) > COMBAT.movingSpeedThreshold;
        const st = UNIT_STATS[u.kind];
        const mayFire = nearestD <= u.range && nearestD >= u.minRange && u.cooldown <= 0
          && !(moving && !st.canFireMoving);
        if (mayFire) {
          const [jLo, jHi] = COMBAT.directFireJitter;
          u.cooldown = u.fireRate * (jLo + this.rng.next() * (jHi - jLo));
          if (u.magazine > 0) {
            u.magLeft--;
            if (u.magLeft <= 0) {
              u.magLeft = u.magazine;
              u.cooldown = Math.max(u.cooldown, u.reloadTime);
            }
          }
          const tY = getHeight(nearest.x, nearest.z) + (nearest.kind === 'infantry' ? 1.1 : 1.4);
          const dirX = Math.sin(u.turretYaw), dirZ = Math.cos(u.turretYaw);

          const fScale = u.kind === 'infantry' ? 0.45 : u.kind === 'ifv' ? 0.85 : u.kind === 'recon' ? 0.65 : 1.35;
          // Snapshot the firing pose rather than reading a stale Three.js transform.
          this._emit('shot', {
            pose: { id: u.id, kind: u.kind, x: u.x, z: u.z, yaw: u.yaw, turretYaw: u.turretYaw },
            target: { x: nearest.x + (this.fxRng.next() - 0.5) * 1.4, y: tY,
              z: nearest.z + (this.fxRng.next() - 0.5) * 1.4 },
            dirX, dirZ, scale: fScale, ally: u.faction === 'ally', heavy: u.heavy,
          });

          // Hit chance: stationary vs moving shooter, falling off toward maximum range.
          const baseAcc = moving ? st.accuracy.moving : st.accuracy.stationary;
          const rangeFrac = Math.min(1, nearestD / u.range);
          const hitChance = baseAcc * (1 - COMBAT.rangeAccuracyFalloff * rangeFrac);

          if (u.splash > 0) {
            const hit = this.rng.next() < hitChance;
            const scatter = hit ? COMBAT.splashHitScatter * 2 : COMBAT.splashMissScatter * 2;
            this.detonateShell(
              nearest.x + (this.rng.next() - 0.5) * scatter,
              nearest.z + (this.rng.next() - 0.5) * scatter,
              u.dmg, u.splash, u.heavy ? 1.15 : 0.72, u.kind
            );
          } else if (this.rng.next() < hitChance) {
            this._damageUnit(nearest, u.dmg * damageMultiplier(u.kind, nearest.kind));
          }
        }
      } else {
        u.turretYaw = angleLerp(u.turretYaw, u.yaw, dt * 2.2);
      }

    }

    // Update sector capture progress
    for (const s of this.sectors) {
      let allyNear = 0, enemyNear = 0;
      for (const u of this.spatial.queryRadius(s.x, s.z, 22)) {
        if (u.dead) continue;
        if (Math.hypot(u.x - s.x, u.z - s.z) < 22) {
          if (u.faction === 'ally') allyNear++;
          else enemyNear++;
        }
      }
      if (allyNear !== enemyNear) {
        s.capture = clamp(s.capture + (allyNear - enemyNear) * 5.5 * dt, -100, 100);
      }
      const prev = s.owner;
      s.owner = s.capture >= 45 ? 'ally' : s.capture <= -45 ? 'enemy' : 'neutral';
      if (prev !== s.owner && s.owner !== 'neutral') {
        this._feed(s.name + ' secured by ' + (s.owner === 'ally' ? 'Allied Forces' : 'Opposing Forces') + '!', s.owner);
      }
    }
    return this._visualEvents;
  }
}
