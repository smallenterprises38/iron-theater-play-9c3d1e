import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FixedStepClock, FIXED_STEP_SECONDS } from '../src/simulation/clock.js';
// V2.1 runs production simulation and terrain math with no Three.js module at all.
import { BattlefieldSim } from '../src/sim.js';
import { getHeight } from '../src/simulation/terrain-math.js';

function createSim(seed = 2026, noisyCosmetics = false) {
  const feed = [];
  const effects = [];
  const buildings = [{
    id: 'test-building',
    x: -40, z: 20, y: getHeight(-40, 20), h: 5, radius: 4, hp: 240, maxHp: 240,
    state: 'intact', smokeTimer: 0,
  }];
  const sim = new BattlefieldSim({ buildings, seed });
  // This is a separate consumer of data events, not part of game state.
  const update = sim.update.bind(sim);
  sim.update = dt => {
    const events = update(dt);
    for (const event of events) {
      if (event.type === 'feed') feed.push([event.message, event.faction]);
      else {
        if (noisyCosmetics) for (let i = 0; i < 10; i++) Math.random();
        effects.push(event);
      }
    }
    return events;
  };
  return { sim, feed, effects };
}

function commands(sim) {
  // Identical game inputs: all enqueued against the same current simulation tick.
  sim.doctrine = 'defensive';
  sim.issueOrder('defend', -42, 18);
  sim.issueOrder('arty', -40, 20);
  sim.issueOrder('reserves', 0, 0);
}

test('actual sim: initial state, queued inputs, tick and snapshots', () => {
  const { sim, feed } = createSim();
  assert.equal(sim.units.length, 32);
  assert.equal(sim.sectors.length, 5);
  commands(sim);
  assert.equal(sim.doctrine, 'balanced');
  assert.equal(sim.events.size, 4);
  assert.throws(() => sim.update(0.01), RangeError);
  sim.update(FIXED_STEP_SECONDS);
  assert.equal(sim.tick, 1);
  assert.equal(sim.time, FIXED_STEP_SECONDS);
  assert.equal(sim.doctrine, 'defensive');
  assert.equal(sim.artyCooldown, 45); // gameplay-realism-v1: fire mission cooldown raised from 14 s to 45 s
  assert.equal(sim.reservesCooldown, 18);
  assert.ok(sim.units.length >= 37);
  assert.ok(feed.some(([message]) => message.includes('reserves entering')));
  const snapshot = sim.getGameplaySnapshot();
  assert.doesNotThrow(() => JSON.stringify(snapshot));
  snapshot.units[0].x = 9999;
  assert.notEqual(sim.units[0].x, 9999);
});

test('actual sim: command events execute once; pending delayed effects and cooldown freeze when paused', async () => {
  const { sim } = createSim();
  const clock = new FixedStepClock();
  const step = dt => sim.update(dt);
  const impacts = [];
  const dispatch = sim._dispatchEvent.bind(sim);
  sim._dispatchEvent = event => {
    if (event.type === 'impact') impacts.push(sim.tick);
    dispatch(event);
  };
  sim.issueOrder('arty', -40, 20);
  sim.issueOrder('arty', -40, 20); // second input rejected by existing cooldown logic
  clock.stepTicks(1, step);
  assert.equal(sim.events.size, 4);
  clock.stepTicks(8, step);
  clock.setPaused(true);
  const before = sim.getGameplaySnapshot();
  // Real wall time must not trigger pending gameplay events.
  await new Promise(resolve => setTimeout(resolve, 500));
  clock.advance(2, step);
  assert.deepEqual(sim.getGameplaySnapshot(), before);
  assert.deepEqual(impacts, []);
  clock.setPaused(false);
  clock.stepTicks(30, step);
  assert.deepEqual(impacts, [10, 18, 26, 33]);
  assert.equal(sim.events.size, 0);
  assert.equal(sim.tick, clock.tick);
});

test('actual sim: identical inputs at identical ticks across render schedules', () => {
  const run = (fps, noisyCosmetics) => {
    const { sim } = createSim(37, noisyCosmetics);
    const clock = new FixedStepClock();
    commands(sim);
    const step = dt => {
      sim.update(dt);
      if (sim.tick === 120) {
        sim.issueOrder('assault', 40, -8);
        sim.doctrine = 'aggressive';
      }
      if (sim.tick === 240) sim.issueOrder('retreat', 0, 0);
    };
    for (let i = 0; i < fps * 20; i++) clock.advance(1 / fps, step);
    assert.equal(clock.tick, 400);
    assert.equal(sim.tick, 400);
    return sim.getGameplaySnapshot();
  };
  const baseline = run(30, false);
  assert.deepEqual(run(60, true), baseline);
  assert.deepEqual(run(120, true), baseline);
});

test('actual sim: different seeds diverge even with same input', () => {
  const a = createSim(11).sim, b = createSim(12).sim;
  commands(a); commands(b);
  for (let i = 0; i < 100; i++) { a.update(FIXED_STEP_SECONDS); b.update(FIXED_STEP_SECONDS); }
  assert.notDeepEqual(a.getGameplaySnapshot().units, b.getGameplaySnapshot().units);
});

test('actual sim: indexed proximity queries match brute-force results throughout run', () => {
  const grid = createSim(55).sim, brute = createSim(55).sim;
  commands(grid); commands(brute);
  brute.spatial.queryRadius = (x, z, radius) => brute.units
    .filter(u => !u.dead && Math.hypot(u.x - x, u.z - z) <= radius);
  for (let i = 0; i < 400; i++) {
    grid.update(FIXED_STEP_SECONDS);
    brute.update(FIXED_STEP_SECONDS);
    assert.equal(grid.spatial.size, grid.units.filter(u => !u.dead).length);
    assert.deepEqual(grid.getGameplaySnapshot(), brute.getGameplaySnapshot(), 'tick ' + grid.tick);
  }
});

test('actual sim: continuous run maintains finite state, sector bounds, cleanup and replenishment', () => {
  const { sim } = createSim(99);
  const initialId = sim.nextId;
  for (let i = 0; i < 1400; i++) sim.update(FIXED_STEP_SECONDS);
  assert.ok(sim.nextId > initialId, 'reinforcements should have entered');
  assert.equal(sim.time, 70);
  assert.ok(sim.units.length > 0);
  assert.ok(sim.units.every(u => [u.x, u.z, u.hp, u.yaw].every(Number.isFinite) && u.hp >= 0));
  assert.ok(sim.sectors.every(s => s.capture >= -100 && s.capture <= 100));
  assert.ok(sim.units.every(u => !u.dead || u.deadTime <= 42.05));
});

test('actual sim: gameplay snapshots match V2 baseline at ticks 1, 120, 400, 1400', () => {
  // Re-captured on gameplay-realism-v1 (Node v24.24.0) after the intentional
  // gameplay realism tuning. Originally captured from the verified V2 source
  // before the refactor. Still guards determinism of the seeded scenario.
  const expected = new Map([
    [1, 'adb234628508148e4a7b2de844c07b79fdbd9bc55d3234f5d92a429ce9dbcc1b'],
    [120, '77c90857b3431e7e0ba8a822c87132b019be12d598ff8a5cbc950c731edcf73d'],
    [400, '2f363671eb6a09bc1d7fd0fa4e48b6a1b5462696f6fc62b720d3564c25070c7b'],
    [1400, '5ed4a08c50d99ee1b5b256fac6811a6d72120131ff3c820426d190f5d5954df0'],
  ]);
  const sim = createSim(37).sim;
  commands(sim);
  for (let tick = 1; tick <= 1400; tick++) {
    sim.update(FIXED_STEP_SECONDS);
    if (sim.tick === 120) {
      sim.issueOrder('assault', 40, -8);
      sim.doctrine = 'aggressive';
    }
    if (sim.tick === 240) sim.issueOrder('retreat', 0, 0);
    if (expected.has(tick)) {
      const digest = createHash('sha256').update(JSON.stringify(sim.getGameplaySnapshot())).digest('hex');
      assert.equal(digest, expected.get(tick), 'V2 gameplay regression at tick ' + tick);
    }
  }
});

test('actual sim: unit and building states plus emitted events are renderer-free', () => {
  const { sim } = createSim();
  assert.ok(sim.units.every(u => !('vis' in u)));
  assert.ok(sim.sectors.every(s => !('_flagMesh' in s)));
  assert.ok(sim.buildings.every(b => !('root' in b)));
  commands(sim);
  const eventBatches = [];
  for (let i = 0; i < 100; i++) eventBatches.push(sim.update(FIXED_STEP_SECONDS));
  const events = eventBatches.flat();
  assert.ok(events.some(e => e.type === 'shot'));
  assert.ok(events.some(e => e.type === 'explosion'));
  assert.ok(events.some(e => e.type === 'feed'));
  assert.doesNotThrow(() => structuredClone(events));
  const shot = events.find(e => e.type === 'shot');
  assert.ok(Number.isFinite(shot.pose.x));
  if (sim.units.some(u => u.id === shot.pose.id)) {
    assert.notEqual(shot.pose, sim.units.find(u => u.id === shot.pose.id));
  }
});
