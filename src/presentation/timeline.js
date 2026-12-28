import { FIXED_STEP_SECONDS } from '../simulation/clock.js';

const clamp01 = value => Math.max(0, Math.min(1, value));
const lerp = (a, b, t) => a + (b - a) * t;

// Use the shortest arc (e.g. +179 to -179 degrees).
export function lerpAngle(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
}

function copyUnit(u) {
  return { id: u.id, kind: u.kind, faction: u.faction, x: u.x, z: u.z,
    yaw: u.yaw, turretYaw: u.turretYaw, vx: u.vx, vz: u.vz,
    dead: u.dead, inCombat: u.inCombat };
}

function captureFrame(sim) {
  return {
    tick: sim.tick,
    units: new Map(sim.units.map(u => [u.id, copyUnit(u)])),
    sectors: sim.sectors.map(({ id, x, z, owner }) => ({ id, x, z, owner })),
    buildings: sim.buildings.map(({ id, state }) => ({ id, state })),
  };
}

// A renderer reads immutable-by-contract copies, never the authoritative units.
// One tick of presentation latency allows genuine interpolation, not extrapolation.
export class PresentationTimeline {
  constructor(sim) {
    this.current = captureFrame(sim);
    this.previous = this.current;
    this.presentedTick = sim.tick;
    this.pending = [];
  }

  capture(sim, events) {
    if (sim.tick !== this.current.tick + 1 || !Array.isArray(events)) {
      throw new RangeError('Presentation must capture every fixed tick in order');
    }
    this.previous = this.current;
    this.current = captureFrame(sim);
    // Keep an entry for empty ticks as well: effects advance exactly once/tick.
    this.pending.push({ tick: sim.tick, events });
  }

  present(alpha, { snap = false } = {}) {
    if (!Number.isFinite(alpha)) throw new RangeError('Invalid interpolation alpha');
    const t = snap ? 1 : clamp01(alpha);
    const prev = this.previous, curr = this.current;
    const targetTick = lerp(prev.tick, curr.tick, t);
    if (targetTick + 1e-8 < this.presentedTick) throw new RangeError('Presentation time cannot rewind');
    const presentedTick = Math.max(targetTick, this.presentedTick);
    const delta = (presentedTick - this.presentedTick) * FIXED_STEP_SECONDS;
    this.presentedTick = presentedTick;
    // Discrete changes (spawn, removal, death, sector/building ownership) become
    // visible at the same tick as their presentation events.
    const discrete = t >= 1 ? curr : prev;
    const units = [];
    for (const [id, base] of discrete.units) {
      const from = prev.units.get(id), to = curr.units.get(id);
      if (!from || !to || t >= 1) { units.push({ ...base }); continue; }
      units.push({ ...base,
        x: lerp(from.x, to.x, t), z: lerp(from.z, to.z, t),
        vx: lerp(from.vx, to.vx, t), vz: lerp(from.vz, to.vz, t),
        yaw: lerpAngle(from.yaw, to.yaw, t), turretYaw: lerpAngle(from.turretYaw, to.turretYaw, t),
      });
    }
    let dueCount = 0;
    while (dueCount < this.pending.length && this.pending[dueCount].tick <= presentedTick) dueCount++;
    const batches = this.pending.splice(0, dueCount);
    const frame = {
      tick: presentedTick, time: presentedTick * FIXED_STEP_SECONDS, delta, units,
      sectors: discrete.sectors, buildings: discrete.buildings, batches,
    };
    // QA manual stepping lands on the actual tick and resumes without rewinding.
    if (snap) this.previous = this.current;
    return frame;
  }
}
