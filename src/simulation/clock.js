// Fixed-step game clock. Rendering is intentionally outside this class.
export const FIXED_STEP_SECONDS = 1 / 20;
const EPS = 1e-10;

export class FixedStepClock {
  constructor({ stepSeconds = FIXED_STEP_SECONDS, maxStepsPerFrame = 5, maxFrameSeconds = 0.25 } = {}) {
    if (!Number.isFinite(stepSeconds) || stepSeconds <= 0 ||
        !Number.isSafeInteger(maxStepsPerFrame) || maxStepsPerFrame < 1 ||
        !Number.isFinite(maxFrameSeconds) || maxFrameSeconds < stepSeconds) {
      throw new RangeError('Invalid fixed-step clock configuration');
    }
    this.stepSeconds = stepSeconds;
    this.maxStepsPerFrame = maxStepsPerFrame;
    this.maxFrameSeconds = maxFrameSeconds;
    this.tick = 0;
    this.accumulator = 0;
    this.droppedSeconds = 0;
    this.paused = false;
  }

  get time() { return this.tick * this.stepSeconds; }
  get alpha() { return this.accumulator / this.stepSeconds; }

  setPaused(paused) { this.paused = Boolean(paused); }

  // Exact manual stepping, including during pause. Does not consume frame remainder.
  stepTicks(count, onStep) {
    if (!Number.isSafeInteger(count) || count < 0 || count > Number.MAX_SAFE_INTEGER - this.tick ||
        typeof onStep !== 'function') throw new RangeError('Invalid manual step');
    for (let i = 0; i < count; i++) {
      this.tick++;
      onStep(this.stepSeconds, this.tick);
    }
    return count;
  }

  // Returns number of completed ticks; drops excess real time to bound catch-up.
  advance(elapsedSeconds, onStep) {
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0 || typeof onStep !== 'function') {
      throw new RangeError('Invalid frame advance');
    }
    if (this.paused) return 0;
    const accepted = Math.min(elapsedSeconds, this.maxFrameSeconds);
    this.droppedSeconds += elapsedSeconds - accepted;
    this.accumulator += accepted;
    const available = Math.floor(this.accumulator / this.stepSeconds + EPS);
    const count = Math.min(available, this.maxStepsPerFrame);
    this.droppedSeconds += (available - count) * this.stepSeconds;
    this.accumulator = Math.max(0, this.accumulator - available * this.stepSeconds);
    return this.stepTicks(count, onStep);
  }
}

// Quantize positive delays upward: a scheduled event never executes early.
export function delayTicks(seconds, stepSeconds = FIXED_STEP_SECONDS) {
  if (!Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(stepSeconds) || stepSeconds <= 0) {
    throw new RangeError('Invalid event delay');
  }
  const ticks = Math.max(1, Math.ceil(seconds / stepSeconds - EPS));
  if (!Number.isSafeInteger(ticks)) throw new RangeError('Event delay is too large');
  return ticks;
}
