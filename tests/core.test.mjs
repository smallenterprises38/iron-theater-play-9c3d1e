import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock, FIXED_STEP_SECONDS, delayTicks } from '../src/simulation/clock.js';
import { SeededRandom } from '../src/simulation/random.js';
import { TickEventQueue } from '../src/simulation/events.js';
import { SpatialGrid } from '../src/simulation/spatial-grid.js';

const noop = () => {};

test('clock: 30/60/120 FPS produce identical 20 Hz ticks', () => {
  for (const fps of [30, 60, 120]) {
    const clock = new FixedStepClock();
    let n = 0;
    for (let i = 0; i < fps * 5; i++) clock.advance(1 / fps, (dt, tick) => {
      assert.equal(dt, FIXED_STEP_SECONDS);
      assert.equal(tick, ++n);
    });
    assert.equal(clock.tick, 100);
    assert.equal(clock.time, 5);
    assert.ok(clock.alpha < 1e-8);
  }
});

test('clock: retains substep remainder across frames and pause', () => {
  const clock = new FixedStepClock();
  assert.equal(clock.advance(0.02, noop), 0);
  clock.setPaused(true);
  assert.equal(clock.advance(10, noop), 0);
  assert.equal(clock.tick, 0);
  assert.equal(clock.droppedSeconds, 0);
  clock.setPaused(false);
  assert.equal(clock.advance(0.03, noop), 1);
  assert.equal(clock.time, 0.05);
});

test('clock: manual stepping while paused preserves remainder', () => {
  const clock = new FixedStepClock();
  clock.advance(0.02, noop);
  clock.setPaused(true);
  clock.stepTicks(3, noop);
  assert.equal(clock.tick, 3);
  assert.ok(Math.abs(clock.accumulator - 0.02) < 1e-10);
  assert.equal(clock.advance(1, noop), 0);
  assert.equal(clock.stepTicks(0, noop), 0);
  clock.setPaused(false);
  assert.equal(clock.advance(0.03, noop), 1);
});

test('clock: bounded catch-up accounts for discarded wall time', () => {
  const clock = new FixedStepClock({ maxStepsPerFrame: 3 });
  assert.equal(clock.advance(10, noop), 3);
  assert.ok(Math.abs(clock.droppedSeconds - 9.85) < 1e-9);
  assert.ok(clock.alpha < 1e-8);
  assert.equal(clock.advance(0.05, noop), 1);
});

test('clock: rejects bad inputs and rounds delays up', () => {
  const clock = new FixedStepClock();
  assert.throws(() => clock.advance(-1, noop), RangeError);
  assert.throws(() => clock.advance(NaN, noop), RangeError);
  assert.throws(() => clock.stepTicks(0.5, noop), RangeError);
  assert.throws(() => new FixedStepClock({ stepSeconds: 0 }), RangeError);
  assert.equal(delayTicks(0), 1);
  assert.equal(delayTicks(0.45), 9);
  assert.equal(delayTicks(0.83), 17);
  assert.throws(() => delayTicks(-1), RangeError);
});

test('random: equal seeds, known sequence, distinct seeds', () => {
  const a = new SeededRandom(42), b = new SeededRandom(42), c = new SeededRandom(43);
  const values = Array.from({ length: 100 }, () => a.next());
  assert.equal(values[0], 0.6011037519201636);
  assert.deepEqual(values, Array.from({ length: 100 }, () => b.next()));
  assert.notDeepEqual(values, Array.from({ length: 100 }, () => c.next()));
  assert.ok(values.every(value => value >= 0 && value < 1));
});

test('random: snapshot/restore including seed zero', () => {
  const rng = new SeededRandom(0);
  rng.next();
  const saved = rng.snapshot();
  const future = Array.from({ length: 10 }, () => rng.next());
  rng.restore(saved);
  assert.deepEqual(future, Array.from({ length: 10 }, () => rng.next()));
  for (const invalid of [-1, 0x100000000, 1.5, NaN]) assert.throws(() => new SeededRandom(invalid), RangeError);
});

test('events: order by tick and stable FIFO; cancel; drain exactly once', () => {
  const queue = new TickEventQueue();
  queue.scheduleAt(5, 'later');
  queue.scheduleAt(2, 'first');
  const cancelled = queue.scheduleAt(2, 'cancelled');
  queue.scheduleAt(2, 'second');
  assert.equal(queue.cancel(cancelled), true);
  assert.equal(queue.cancel(cancelled), false);
  const seen = [];
  assert.equal(queue.drainThrough(1, e => seen.push(e.type)), 0);
  assert.equal(queue.drainThrough(2, e => seen.push(e.type)), 2);
  assert.equal(queue.drainThrough(2, e => seen.push(e.type)), 0);
  assert.equal(queue.drainThrough(5, e => seen.push(e.type)), 1);
  assert.deepEqual(seen, ['first', 'second', 'later']);
  assert.equal(queue.size, 0);
});

test('events: callback may schedule future, not processed tick', () => {
  const queue = new TickEventQueue();
  queue.scheduleAt(1, 'a', 123);
  queue.drainThrough(1, e => {
    assert.equal(e.payload, 123);
    assert.throws(() => queue.scheduleAt(1, 'bad'), RangeError);
    queue.scheduleAt(2, 'b');
  });
  assert.equal(queue.size, 1);
  queue.drainThrough(2, e => assert.equal(e.type, 'b'));
  assert.throws(() => queue.drainThrough(1, noop), RangeError);
});

test('events: clock pause freezes scheduled events', () => {
  const queue = new TickEventQueue(), clock = new FixedStepClock();
  queue.scheduleAt(2, 'due');
  const seen = [];
  const step = (_, tick) => queue.drainThrough(tick, e => seen.push(e.type));
  clock.advance(0.05, step);
  clock.setPaused(true);
  clock.advance(100, step);
  assert.deepEqual(seen, []);
  clock.setPaused(false);
  clock.advance(0.05, step);
  assert.deepEqual(seen, ['due']);
});

test('grid: inclusive radius, negative cells and stable ascending id', () => {
  const grid = new SpatialGrid(5);
  const points = [{ id: 8, x: -3, z: -4 }, { id: 1, x: 0, z: 0 }, { id: 4, x: 5, z: 1 }];
  grid.rebuild(points);
  assert.deepEqual(grid.queryRadius(0, 0, 5).map(e => e.id), [1, 8]);
  assert.deepEqual(grid.queryRadius(0, 0, 0).map(e => e.id), [1]);
  assert.equal(grid.size, 3);
  assert.deepEqual(grid.queryRadius(-100, 100, 3), []);
});

test('grid: upsert across and inside buckets, replace object, remove and clear', () => {
  const grid = new SpatialGrid(5);
  const point = { id: 5, x: 1, z: 1 };
  grid.upsert(point);
  point.x = 2;
  grid.upsert(point);
  assert.deepEqual(grid.queryRadius(1, 1, 0), []);
  const moved = { id: 5, x: -12, z: 1 };
  grid.upsert(moved);
  assert.equal(grid.size, 1);
  assert.deepEqual(grid.queryRadius(2, 1, 0), []);
  assert.equal(grid.queryRadius(-12, 1, 0)[0], moved);
  assert.equal(grid.remove(5), true);
  assert.equal(grid.remove(5), false);
  grid.upsert(point);
  grid.clear();
  assert.equal(grid.size, 0);
  assert.deepEqual(grid.queryRadius(0, 0, 100000), []);
});

test('grid: seeded randomized differential test against brute force, including moves', () => {
  const rng = new SeededRandom(7);
  const grid = new SpatialGrid(8);
  const points = Array.from({ length: 1000 }, (_, id) => ({
    id, x: (rng.next() - 0.5) * 500, z: (rng.next() - 0.5) * 500,
  }));
  grid.rebuild(points);
  for (let i = 0; i < 250; i++) {
    const point = points[Math.floor(rng.next() * points.length)];
    point.x += (rng.next() - 0.5) * 40;
    point.z += (rng.next() - 0.5) * 40;
    grid.upsert(point);
    const x = (rng.next() - 0.5) * 600, z = (rng.next() - 0.5) * 600, radius = rng.next() * 120;
    const expected = points.filter(p => Math.hypot(p.x - x, p.z - z) <= radius).map(p => p.id);
    assert.deepEqual(grid.queryRadius(x, z, radius).map(p => p.id), expected);
  }
  assert.equal(grid.queryRadius(0, 0, 100000).length, points.length);
});

test('grid: invalid inputs rejected', () => {
  assert.throws(() => new SpatialGrid(0), RangeError);
  const grid = new SpatialGrid();
  assert.throws(() => grid.upsert({ id: 1, x: NaN, z: 0 }), RangeError);
  assert.throws(() => grid.queryRadius(0, 0, -1), RangeError);
});
