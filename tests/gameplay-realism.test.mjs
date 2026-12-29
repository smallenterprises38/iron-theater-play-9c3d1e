import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattlefieldSim } from '../src/sim.js';
import { FIXED_STEP_SECONDS } from '../src/simulation/clock.js';
import {
  UNIT_STATS, DAMAGE_VS, COMBAT, FIRE_MISSION, REAL_EFFECTIVE_RANGE_M, RANGE_SCALE, compressedRange, damageMultiplier,
} from '../src/simulation/gameplay-config.js';

const KINDS = ['infantry', 'recon', 'ifv', 'mbt', 'spg'];

// Build an empty battlefield with only the units a test places itself.
function arena() {
  const sim = new BattlefieldSim({ buildings: [], seed: 5 });
  sim.units.length = 0;
  sim.reinforceTimer = 1e9; // no reinforcements during the measurement
  return sim;
}

function run(sim, seconds) {
  for (let i = 0; i < Math.round(seconds / FIXED_STEP_SECONDS); i++) sim.update(FIXED_STEP_SECONDS);
}

test('realism: every unit kind is configured and the roster is unchanged', () => {
  assert.deepEqual(Object.keys(UNIT_STATS).sort(), [...KINDS].sort());
  const sim = new BattlefieldSim({ buildings: [], seed: 1 });
  assert.deepEqual([...new Set(sim.units.map(u => u.kind))].sort(), [...KINDS].sort());
});

test('realism: ranges follow the documented square-root compression of real effective ranges', () => {
  assert.ok(Math.abs(RANGE_SCALE - 64 / Math.sqrt(3000)) < 1e-12);
  assert.deepEqual(REAL_EFFECTIVE_RANGE_M, { infantry: 500, recon: 1800, ifv: 3000, mbt: 3000, spg: 21000 });
  for (const k of KINDS) assert.equal(UNIT_STATS[k].range, compressedRange(REAL_EFFECTIVE_RANGE_M[k]), k);
  assert.equal(UNIT_STATS.mbt.range, 64);
  assert.equal(UNIT_STATS.infantry.range, 26.1);
  assert.equal(UNIT_STATS.recon.range, 49.6);
  assert.equal(UNIT_STATS.ifv.range, 64);
  assert.equal(UNIT_STATS.spg.range, 169.3);
});

test('realism: artillery clearly outranges every direct-fire weapon and keeps the real ordering', () => {
  const s = UNIT_STATS;
  for (const k of ['infantry', 'recon', 'ifv', 'mbt']) assert.ok(s.spg.range > 2.5 * s[k].range, k);
  assert.ok(s.infantry.range < s.recon.range);
  assert.ok(s.recon.range < s.ifv.range);
  assert.equal(s.ifv.range, s.mbt.range); // both 3,000 m in real life
  assert.ok(s.spg.range < 220, 'artillery range still fits the 220 m map');
  assert.ok(s.spg.minRange > 0 && s.spg.minRange < s.infantry.range);
});

test('realism: speed order is MRAP > Bradley > tank > howitzer', () => {
  const s = UNIT_STATS;
  assert.ok(s.recon.speed > s.ifv.speed);
  assert.ok(s.ifv.speed > s.mbt.speed);
  assert.ok(s.mbt.speed > s.spg.speed);
});

test('realism: howitzer fires at its real maximum rate of 4 rounds per minute, tank at a loader pace', () => {
  assert.equal(UNIT_STATS.spg.fireRate, 15); // 4 rpm maximum for 3 minutes
  assert.ok(60 / UNIT_STATS.spg.fireRate <= 4);
  assert.ok(UNIT_STATS.mbt.fireRate >= 7.5); // <= 8 rounds/min for a human loader
  assert.ok(UNIT_STATS.infantry.magazine === 30 && UNIT_STATS.infantry.reloadTime >= 2.5);
  assert.ok(FIRE_MISSION.cooldown >= 45);
});

test('realism: howitzer on the map fires no faster than one round every ~12.75 s', () => {
  const sim = arena();
  const spg = sim.spawnUnit('spg', 'ally', -60, 30);
  const target = sim.spawnUnit('infantry', 'enemy', -60, 30 + 80);
  target.speed = 0;
  spg.speed = 0;
  const shots = [];
  for (let i = 0; i < 20 * 120; i++) {
    target.hp = target.maxHp; // keep the target alive
    target.dead = false;
    for (const e of sim.update(FIXED_STEP_SECONDS)) if (e.type === 'shot' && e.pose.id === spg.id) shots.push(sim.time);
  }
  assert.ok(shots.length >= 5, 'howitzer should fire several rounds in 2 minutes, got ' + shots.length);
  for (let i = 1; i < shots.length; i++) assert.ok(shots[i] - shots[i - 1] >= 15 * 0.85 - 1e-9, 'gap ' + (shots[i] - shots[i - 1]));
});

test('realism: rifles cannot damage armoured vehicles, .50 cal cannot hurt an Abrams', () => {
  for (const t of ['recon', 'ifv', 'mbt', 'spg']) assert.equal(damageMultiplier('infantry', t), 0, t);
  assert.equal(damageMultiplier('recon', 'mbt'), 0);
  const sim = arena();
  const rifle = sim.spawnUnit('infantry', 'ally', 0, 0);
  const tank = sim.spawnUnit('mbt', 'enemy', 8, 0);
  rifle.speed = 0; tank.speed = 0;
  let rifleShots = 0;
  for (let i = 0; i < 20 * 60; i++) {
    rifleShots += sim.update(FIXED_STEP_SECONDS).filter(e => e.type === 'shot' && e.pose.id === rifle.id).length;
  }
  assert.equal(tank.hp, tank.maxHp);
  assert.ok(rifle.dead || rifle.hp < rifle.maxHp, 'tank should still be able to kill the rifleman');
  void rifleShots;
});

test('realism: Bradley 25 mm is weak against an Abrams, tank gun and 155 mm HE beat light armour', () => {
  assert.ok(DAMAGE_VS.ifv.mbt <= 0.15);
  assert.ok(DAMAGE_VS.ifv.mbt < DAMAGE_VS.ifv.ifv);
  assert.ok(DAMAGE_VS.mbt.mbt >= 1);
  assert.ok(DAMAGE_VS.spg.mbt < DAMAGE_VS.spg.infantry);
  assert.ok(DAMAGE_VS.recon.ifv < DAMAGE_VS.recon.infantry);
  for (const a of KINDS) for (const t of KINDS) {
    const m = damageMultiplier(a, t);
    assert.ok(m >= 0 && m <= 1.5, a + '->' + t);
  }
});

test('realism: splash damage from a shell respects the armour table', () => {
  const sim = arena();
  const tank = sim.spawnUnit('mbt', 'enemy', 0, 0);
  const rifle = sim.spawnUnit('infantry', 'enemy', 1, 0);
  sim.detonateShell(0.5, 0, 100, 8, 1, 'infantry');
  assert.equal(tank.hp, tank.maxHp);
  assert.ok(rifle.hp < rifle.maxHp);
  const before = tank.hp;
  sim.detonateShell(0, 0, 100, 8, 1, 'spg');
  assert.ok(tank.hp < before, '155 mm HE should still hurt a tank');
  assert.ok(before - tank.hp < 100 * DAMAGE_VS.spg.infantry, 'but less than it hurts infantry');
});

test('realism: accuracy is lower on the move, and the howitzer only fires from a halt', () => {
  for (const k of KINDS) assert.ok(UNIT_STATS[k].accuracy.moving < UNIT_STATS[k].accuracy.stationary, k);
  assert.equal(UNIT_STATS.spg.canFireMoving, false);
  assert.ok(COMBAT.rangeAccuracyFalloff > 0 && COMBAT.rangeAccuracyFalloff < 1);
  // Stabilised tank loses less accuracy on the move than a rifleman.
  const ratio = k => UNIT_STATS[k].accuracy.moving / UNIT_STATS[k].accuracy.stationary;
  assert.ok(ratio('mbt') > ratio('infantry'));
});

test('realism: a moving howitzer holds fire until it stops', () => {
  const sim = arena();
  const spg = sim.spawnUnit('spg', 'ally', -50, 40);
  const target = sim.spawnUnit('recon', 'enemy', -50, 40 + 70);
  target.speed = 0;
  spg.orderMode = 'defend';
  spg.targetPos = { x: -50, z: 40 };
  let shotsWhileMoving = 0;
  for (let i = 0; i < 20 * 40; i++) {
    spg.vx = 3; spg.vz = 0; // force the "moving" state each tick
    target.hp = target.maxHp; target.dead = false;
    const events = sim.update(FIXED_STEP_SECONDS);
    if (Math.hypot(spg.vx, spg.vz) > COMBAT.movingSpeedThreshold) {
      shotsWhileMoving += events.filter(e => e.type === 'shot' && e.pose.id === spg.id).length;
    }
  }
  assert.equal(shotsWhileMoving, 0);
});

test('realism: rifleman reloads after a 30-round magazine', () => {
  const sim = arena();
  const a = sim.spawnUnit('infantry', 'ally', 0, 0);
  const b = sim.spawnUnit('infantry', 'enemy', 10, 0);
  a.speed = 0; b.speed = 0;
  b.cooldown = 1e9;
  let shots = 0, reloads = 0, prevMag = a.magLeft;
  for (let i = 0; i < 20 * 90; i++) {
    b.cooldown = 1e9; b.hp = b.maxHp; b.dead = false;
    shots += sim.update(FIXED_STEP_SECONDS).filter(e => e.type === 'shot' && e.pose.id === a.id).length;
    if (a.magLeft > prevMag) { reloads++; assert.ok(a.cooldown > a.fireRate, 'reload should be longer than a normal shot interval'); }
    prevMag = a.magLeft;
  }
  assert.ok(shots > 30, 'should fire more than one magazine in 90 s, got ' + shots);
  assert.ok(reloads >= 1, 'should have reloaded at least once');
});

test('realism: commander fire mission cooldown is the configured value', () => {
  const sim = new BattlefieldSim({ buildings: [], seed: 3 });
  sim.issueOrder('arty', 0, 0);
  sim.update(FIXED_STEP_SECONDS);
  assert.equal(sim.artyCooldown, FIRE_MISSION.cooldown);
});

test('realism: config cites the real figure next to its values and sim has no inline stats', () => {
  const cfg = readFileSync(new URL('../src/simulation/gameplay-config.js', import.meta.url), 'utf8');
  for (const needle of ['500 m', '1,800 m', '3,000 m', '21 km', '4 rounds/min', '105 km/h', '30-round']) {
    assert.ok(cfg.includes(needle), 'missing citation ' + needle);
  }
  const sim = readFileSync(new URL('../src/sim.js', import.meta.url), 'utf8');
  assert.ok(sim.includes("from './simulation/gameplay-config.js'"));
  assert.ok(!/fireRate:\s*[0-9]/.test(sim), 'stats should not be hard-coded in sim.js');
});

test('realism: battle stays alive and finite for 5 minutes', () => {
  const sim = new BattlefieldSim({ buildings: [], seed: 2026 });
  run(sim, 300);
  assert.ok(sim.units.some(u => !u.dead && u.faction === 'ally'));
  assert.ok(sim.units.some(u => !u.dead && u.faction === 'enemy'));
  assert.ok(sim.units.every(u => Number.isFinite(u.hp) && u.hp >= 0));
});
