import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FixedStepClock, FIXED_STEP_SECONDS } from '../src/simulation/clock.js';
import { PresentationTimeline, lerpAngle } from '../src/presentation/timeline.js';
import { BattlefieldSim } from '../src/sim.js';

const makeUnit = (id = 1, x = 0, yaw = 0) => ({
  id, kind: 'infantry', faction: 'ally', x, z: 0, yaw, turretYaw: yaw,
  vx: 10, vz: 0, dead: false, inCombat: false,
});
const makeState = () => ({
  tick: 0, units: [makeUnit()], sectors: [{ id: 's1', x: 0, z: 0, owner: 'ally' }],
  buildings: [{ id: 'b1', state: 'intact' }],
});
const capture = (timeline, state, events = []) => {
  state.tick++;
  timeline.capture(state, events);
};

test('interpolation: midpoint and wraparound for hull and turret', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  state.units[0].yaw = Math.PI * 179 / 180;
  // Initial captured state is zero: create another timeline with the desired angle.
  const history = new PresentationTimeline(state);
  state.units[0].x = 10;
  state.units[0].z = -4;
  state.units[0].yaw = -Math.PI * 179 / 180;
  state.units[0].turretYaw = 0.8;
  capture(history, state);
  const frame = history.present(0.5);
  assert.equal(frame.units[0].x, 5);
  assert.equal(frame.units[0].z, -2);
  assert.ok(Math.abs(frame.units[0].yaw - Math.PI) < 1e-10);
  assert.ok(Math.abs(frame.units[0].turretYaw - 0.4) < 1e-10);
  assert.equal(frame.time, 0.025);
  assert.equal(frame.delta, 0.025);
  assert.equal(lerpAngle(2, 4, 1), 4);
  assert.equal(timeline.present(0).units[0].x, 0);
});

test('interpolation: snapshots are copies and never mutate simulation units', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  state.units[0].x = 4;
  capture(timeline, state);
  state.units[0].x = 999;
  const frame = timeline.present(0.5);
  assert.equal(frame.units[0].x, 2);
  frame.units[0].x = -999;
  assert.equal(state.units[0].x, 999);
  assert.equal(timeline.present(0.75).units[0].x, 3);
});

test('interpolation: discrete state, spawn, death, removal and building transitions', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  state.units[0].dead = true;
  state.units.push(makeUnit(2, 20));
  state.sectors[0].owner = 'enemy';
  state.buildings[0].state = 'damaged';
  capture(timeline, state, [{ type: 'feed', message: 'transition' }]);
  const mid = timeline.present(0.5);
  assert.deepEqual(mid.units.map(u => [u.id, u.dead]), [[1, false]]);
  assert.equal(mid.sectors[0].owner, 'ally');
  assert.equal(mid.buildings[0].state, 'intact');
  assert.equal(mid.batches.length, 0);
  state.units.shift(); // Remove the previous unit on the following simulation tick.
  capture(timeline, state);
  const next = timeline.present(0);
  assert.deepEqual(next.units.map(u => [u.id, u.dead]), [[1, true], [2, false]]);
  assert.equal(next.sectors[0].owner, 'enemy');
  assert.equal(next.buildings[0].state, 'damaged');
  assert.equal(next.batches[0].events[0].message, 'transition');
  assert.deepEqual(timeline.present(1).units.map(u => u.id), [2]);
});

test('interpolation: events delivered exactly once, including empty fixed ticks', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  capture(timeline, state, [{ type: 'first' }]);
  assert.equal(timeline.present(0.25).batches.length, 0);
  capture(timeline, state, []);
  capture(timeline, state, [{ type: 'third' }]);
  const frame = timeline.present(0.5);
  assert.deepEqual(frame.batches.map(b => b.tick), [1, 2]);
  assert.equal(frame.batches[0].events[0].type, 'first');
  assert.equal(frame.batches[1].events.length, 0);
  assert.equal(timeline.present(0.75).batches.length, 0);
  assert.deepEqual(timeline.present(1).batches.map(b => b.tick), [3]);
  assert.equal(timeline.present(1).batches.length, 0);
});

test('interpolation: manual snap, pause and subsequent resume cannot rewind', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  state.units[0].x = 2; capture(timeline, state);
  assert.equal(timeline.present(0.25).units[0].x, 0.5);
  // Snap for exact manual QA, then preserve the pose until a new fixed tick.
  const snapped = timeline.present(1, { snap: true });
  assert.equal(snapped.units[0].x, 2);
  const idle = timeline.present(0.4);
  assert.equal(idle.units[0].x, 2);
  assert.equal(idle.delta, 0);
  assert.equal(idle.batches.length, 0);
  state.units[0].x = 4; capture(timeline, state);
  const resumed = timeline.present(0.5);
  assert.equal(resumed.units[0].x, 3);
  assert.ok(resumed.time > snapped.time);
  assert.throws(() => timeline.present(0.25), RangeError);
});

test('interpolation: frame rates preserve monotonic smooth motion, exact events and game snapshots', () => {
  const outcomes = [];
  for (const fps of [30, 60, 120]) {
    const sim = new BattlefieldSim({ seed: 88 });
    const clock = new FixedStepClock();
    const timeline = new PresentationTimeline(sim);
    const allEvents = [];
    let lastTime = 0;
    sim.issueOrder('assault', -35, 18);
    for (let frame = 0; frame < fps * 5; frame++) {
      clock.advance(1 / fps, dt => timeline.capture(sim, sim.update(dt)));
      const sample = timeline.present(clock.alpha);
      assert.ok(sample.time >= lastTime);
      assert.ok(sample.time <= sim.time + 1e-10);
      assert.ok(sim.time - sample.time <= FIXED_STEP_SECONDS + 1e-8);
      lastTime = sample.time;
      allEvents.push(...sample.batches.flatMap(b => b.events));
    }
    const final = timeline.present(1, { snap: true });
    allEvents.push(...final.batches.flatMap(b => b.events));
    assert.equal(final.tick, sim.tick);
    assert.equal(timeline.pending.length, 0);
    outcomes.push({ snapshot: sim.getGameplaySnapshot(), allEvents });
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.deepEqual(outcomes[0], outcomes[2]);
});

test('interpolation: invalid capture and alpha rejected', () => {
  const state = makeState(), timeline = new PresentationTimeline(state);
  assert.throws(() => timeline.present(NaN), RangeError);
  assert.throws(() => timeline.capture(state, []), RangeError);
  state.tick = 2;
  assert.throws(() => timeline.capture(state, []), RangeError);
});

// Test the production presentation adapter with a minimal Three.js test double.
// The simulation and timeline tests above load directly, with no mocks.
const root = await mkdtemp(join(tmpdir(), 'iron-presentation-test-'));
after(() => rm(root, { recursive: true, force: true }));
await mkdir(join(root, 'src'));
await mkdir(join(root, 'node_modules', 'three'), { recursive: true });
await writeFile(join(root, 'package.json'), '{"type":"module"}');
await writeFile(join(root, 'node_modules', 'three', 'package.json'), '{"type":"module","exports":"./index.mjs"}');
for (const dir of ['simulation', 'presentation']) {
  await cp(fileURLToPath(new URL('../src/' + dir, import.meta.url)), join(root, 'src', dir), { recursive: true });
}
await copyFile(fileURLToPath(new URL('./fixtures/three-stub.mjs', import.meta.url)), join(root, 'node_modules', 'three', 'index.mjs'));
const { BattlefieldPresentation } = await import(pathToFileURL(join(root, 'src/presentation/battlefield-presentation.js')).href);

test('adapter: creation, sampled transforms, selection, effect playback and cleanup exactly once', () => {
  const state = makeState(), calls = [];
  const node = () => ({ visible: false });
  const building = { intact: node(), dmgOverlay: node(), ruined: node() };
  const factory = {
    createUnitVisual: u => {
      calls.push(['create', u.id]);
      return { ring: node(), recoil: 0 };
    },
    updateUnitVisual: (u, dt) => calls.push(['pose', u.id, u.x, dt, u.vis.ring.visible]),
    removeUnitVisual: u => calls.push(['remove', u.id]),
    getMuzzleWorldPosAtPose: pose => {
      calls.push(['muzzleOrigin', pose.x]);
      return { x: pose.x, y: 1, z: pose.z };
    },
  };
  const effects = {
    spawnMuzzleFlash: (...args) => calls.push(['flash', ...args]),
    spawnTracer: (...args) => calls.push(['tracer', ...args]),
    spawnExplosion: (...args) => calls.push(['explosion', ...args]),
    spawnSmoke: (...args) => calls.push(['smoke', ...args]),
    spawnWreckFire: (...args) => calls.push(['wreckFire', ...args]),
    update: dt => calls.push(['vfxStep', dt]),
  };
  const adapter = new BattlefieldPresentation({
    sim: state, scene: { add() {} }, visualFactory: factory,
    buildingVisuals: new Map([['b1', building]]), vfx: effects,
    audio: { playShot: kind => calls.push(['shotSound', kind]), playExplosion: scale => calls.push(['boomSound', scale]) },
    onFeed: (message, faction) => calls.push(['feed', message, faction]),
  });
  assert.equal(adapter.units.size, 1);
  assert.equal(building.intact.visible, true);
  assert.equal(state.units[0].vis, undefined);
  const shot = { type: 'shot', pose: { ...state.units[0], x: 5 }, target: { x: 7, y: 1, z: 0 },
    dirX: 0, dirZ: 1, scale: 0.5, ally: true, heavy: false };
  state.units[0].x = 10;
  state.tick++;
  state.buildings[0].state = 'ruined';
  adapter.capture(state, [shot, { type: 'feed', message: 'hello', faction: 'ally' }]);
  adapter.present(0.5, 1);
  assert.equal(adapter.getUnitPose(1).x, 5);
  assert.equal(adapter.units.get(1).renderUnit.vis.ring.visible, true);
  assert.equal(calls.filter(c => c[0] === 'create').length, 1);
  assert.equal(calls.filter(c => c[0] === 'flash').length, 0);
  assert.equal(building.ruined.visible, false);

  state.units = [];
  state.tick++;
  adapter.capture(state, []);
  adapter.present(0, 1);
  assert.equal(building.ruined.visible, true);
  assert.equal(building.intact.visible, false);
  assert.deepEqual(calls.filter(c => c[0] === 'muzzleOrigin'), [['muzzleOrigin', 5]]);
  assert.equal(calls.filter(c => c[0] === 'flash').length, 1);
  assert.equal(calls.filter(c => c[0] === 'feed').length, 1);
  assert.equal(calls.filter(c => c[0] === 'vfxStep').length, 1);
  adapter.present(0.5, 1);
  assert.equal(calls.filter(c => c[0] === 'flash').length, 1);
  assert.equal(adapter.units.size, 1);
  adapter.present(1, null, { snap: true });
  assert.equal(adapter.units.size, 0);
  assert.equal(adapter.getUnitPose(1), null);
  assert.equal(calls.filter(c => c[0] === 'remove').length, 1);
  assert.equal(calls.filter(c => c[0] === 'vfxStep').length, 2);
});
