# Iron Theater — Simulation Core V2 / Foundation patch

Project: `smallenterprises38/iron-theater-play-9c3d1e`
Requested baseline: `234254a56ff46df2066e4e98eb19ab0451547525` (reported by Project Manager).
Source used: the supplied 14-file `iron-theater-src-handover.zip`, not a live repository clone.
Archive SHA-256: `23098d42d79be4d470e9c5e2543320a4f84329bbf68ded46666ba63a4b125e05`.

## Integration — choose exactly one method

**Recommended: Git patch.** From the repository root, verify that your current copy
of the two integration files matches the supplied baseline (the graphics work can
have advanced independently). Do not reset the graphics team's branch.

```sh
git status --short
git rev-parse HEAD
sha256sum src/sim.js src/main.js
```

Expected hashes for the supplied archive:

```text
b13e119995070def7a99ed315b61e6de71ffb9e7ac79f596ba049c29533d8c93  src/sim.js
133305d71d80d32a96b73d132961c8a6f65c08079a89fe99c32fd35b4f418a98  src/main.js
```

On macOS, use `shasum -a 256` instead. If either file differs, STOP and reconcile
the changes manually; do not overwrite or force-apply. If the branch HEAD has
changed only in the demo, the two source hashes are the important check.
Extract the delivery ZIP **outside** the repository, then:

```sh
git apply --check /path/to/extracted/iron-theater-sim-core-v2.patch
git apply /path/to/extracted/iron-theater-sim-core-v2.patch
node --test tests/*.test.mjs
git status --short
git diff --stat
```

Use Node.js 22.7+ (22 LTS or 24 LTS recommended) for the automated tests; no npm
install is needed. The game itself still uses native browser ES modules through
its existing import map; Node is a development-only requirement.

**Alternative: source overlay.** If the baseline hashes match, copy the extracted
`src/main.js`, `src/sim.js`, `src/simulation/`, `tests/` and this document
into their matching locations in the repository. Do not separately apply the
Git patch. Run the same tests. Check the diff before committing.

The patch touches only the two agreed integration files plus new modules, tests
and this document. It does NOT contain or modify index.html, demo.html, demo/,
vendor/, assets/, terrain.js, buildings.js, units.js, ui.js, vfx.js or audio.js.

After browser acceptance, stage only these files and review the staged diff:

```sh
git add src/main.js src/sim.js src/simulation/ tests/ SIMULATION_CORE_V2.md
git diff --cached --stat
git diff --cached --check
git commit -m "Add fixed-step simulation foundation and deterministic game events"
```

No remote, branch or production deployment was modified by ChatGPT.

## What is delivered

| File | Contract |
|---|---|
| src/simulation/clock.js | `FixedStepClock.advance(elapsedSeconds, onStep)`, `stepTicks(count, onStep)`, pause, time/tick, dropped-time telemetry, quantized delay helper. |
| src/simulation/random.js | `SeededRandom.next()`, snapshot and restore of PRNG state; unsigned 32-bit seed. |
| src/simulation/events.js | `TickEventQueue.scheduleAt(tick, type, payload)`, `cancel(sequence)`, `drainThrough(tick, dispatch)`; stable FIFO for equal ticks. |
| src/simulation/spatial-grid.js | `SpatialGrid.rebuild(entities)`, upsert/remove/clear, exact circular queries returning ascending integer IDs. |
| src/sim.js | Fixed-step validation; separate gameplay/cosmetic RNG streams; tick-boundary command and doctrine events; simulation-time delayed events; indexed proximity queries; diagnostic snapshot. |
| src/main.js | Fixed 20 Hz simulation clock, render-rate-independent update loop, pause/resume and exact manual QA stepping. |
| tests/ | Dependency-free Node test suite, including integration with the actual simulation and terrain math using a tiny Three.js test double. |

### Timing

- The simulation advances by exactly 0.05 simulated seconds per tick (20 Hz).
- The browser retains its existing RAF camera and render loop; time accumulation
  is separate. Both simulation and VFX currently advance at fixed ticks.
- At most five simulation steps per rendered frame; max accepted frame delta
  0.25 s. Excess elapsed wall time is deliberately dropped; inspect
  `clock.droppedSeconds`. This prevents a catch-up spiral after a stall.
- Pause freezes automatic ticks and delayed simulation events. Player inputs
  submitted while paused queue for the next simulated tick. Resume does not
  try to simulate the elapsed wall time. Manual QA stepping intentionally
  advances simulated time even while paused.
- Commands and doctrine now apply at the next tick rather than immediately.
  Equal-tick events run in insertion order. Existing game cooldowns and
  gameplay values are preserved; delays are rounded up to tick boundaries.
- The QA hook's `stepSim(seconds, stepDt = 0.05)` pauses automatic advancement,
  accepts only nonnegative durations that are multiples of 0.05, and returns
  the number of ticks advanced. Call `setPaused(false)` to resume.
- Do not call `sim.update()` directly in a running browser; use the QA hook or
  the clock. Direct mutation of the exposed debug state is not replay-safe.

### Randomness and state

- Default game seed is `0x49524f4e`; use `index.html?seed=12345` to choose another.
  Invalid or empty query seeds fall back to the default. Seed zero is valid.
- Gameplay RNG is reused for every existing gameplay random decision.
  Cosmetic randomness inside sim.js uses a separate seed-derived stream;
  existing rendering/audio effects may still use independent Math.random().
- The same seed, world configuration, code, initial state and inputs at the
  same simulation ticks reproduce gameplay within the tested Node runtime.
  Clicking at the same *wall-clock* moment is not equivalent to identical
  tick inputs when frames are dropped. Bit-identical cross-browser behavior
  has not been verified.
- `getGameplaySnapshot()` is a plain-data diagnostic including gameplay RNG
  state, current units (with target IDs instead of object/Three.js references),
  sector state, building state, cooldowns and pending events.
  It is not a full save/restore format or a replay recorder. No UI/visual state
  or cosmetic RNG is included.

### Event / spatial index conventions

- Schedule events against future absolute integer ticks. Payloads should be
  plain data owned by the caller and treated as immutable after submission.
  Do not queue callbacks. The current small event queue uses sorted insertion.
- Spatial entities have finite x/z coordinates and unique safe-integer IDs.
  Rebuild once after per-tick spawns and queued commands; update moved units
  after the movement/separation code, and remove newly dead units immediately.
  The query returns the entity references, using the coordinates captured at
  the last upsert. In tests it matches the original ordered proximity scans.
- Target acquisition and sector counting use the grid. Unit separation,
  splash scans, building checks and existing navigation remain as before.
  The grid falls back to occupied records for a wide query. No claim is made
  that the full game now scales to 100 or 1,000 units; profile next.

## Automated acceptance and browser QA

Run `node --test tests/*.test.mjs` after applying. The tests simulate render
frame rates, pause/future events, random repeatability, index moves/deletes and
250 randomized grid-vs-brute queries over 1,000 points. Integration tests load
real patched sim.js and the real terrain.js height/river/bridge functions,
with mocked Three.js, effects, audio, visuals and building objects (not WebGL).

Browser acceptance remains for Project Manager because the handover excluded
the vendored renderer and assets. Serve the full repo as usual (not via file://)
and open index.html?seed=12345. Verify load, camera, HUD, unit animation, all
orders, doctrine, autonomous operation, and iOS/memory behavior.

In the browser console after the game is ready:

```js
const qa = window.__IRON_THEATER__;
qa.setPaused(true);
const before = qa.getGameplaySnapshot();
qa.stepSim(1);              // exactly 20 ticks; remains paused
const after = qa.getGameplaySnapshot();
console.assert(after.tick - before.tick === 20);
console.assert(qa.clock.tick === qa.sim.tick);
console.assert(qa.seed === 12345);
qa.setPaused(false);
```

For reproducibility, reload the page with the same seed twice. Pause at the
same initial game tick (or use browser automation to pause before the first
frame), perform the same input sequence at the same ticks, then compare the
JSON snapshots. Use `qa.sim.issueOrder(...)` and `qa.sim.doctrine = ...` while
paused when preparing game inputs; `stepSim` applies them on the next tick.
For the pause check, queue an existing delayed order, advance one tick to
schedule its follow-up events, leave the browser paused for several seconds,
then compare snapshots — no scheduled gameplay event should have advanced.

Profile with:
- `qa.clock.droppedSeconds` for overloaded frames.
- `qa.clock.tick` vs `qa.sim.tick` for clock agreement.
- `qa.renderer.info.render.calls` and `qa.renderer.info.render.triangles`
  for graphical load (independent of simulation).
- Actual frame duration, memory and long-session stability on target devices.

## Known limits / next milestone

This is an incremental foundation, not a pure headless simulation rewrite.
The existing BattlefieldSim still creates/manipulates visuals and invokes
audio/effects directly. Existing game mechanics, assets, reinforcement rules
and navigation are deliberately not redesigned. The visual pose updates now
occur at 20 Hz; depending on frame rate, movement may look less smooth.
Render interpolation and a clean state/event adapter are the next engineering
milestone; they require care with the existing visual factory.
The clock's limits favor responsive frames over strict real-time catch-up.
Cross-browser and WKWebView behavior, rendering quality, actual FPS, and full
asset integration need device QA. There is no full LOS system, new tactical AI,
save/load, or large-scale performance guarantee in this patch.
