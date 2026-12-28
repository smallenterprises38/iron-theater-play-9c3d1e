// Simulation-time event queue. Data events, no browser timers or closures.
// Schedule in absolute integer ticks; FIFO when ticks are equal.
export class TickEventQueue {
  constructor() {
    this.processedThrough = 0;
    this.nextSequence = 1;
    this.pending = [];
  }

  scheduleAt(tick, type, payload = null) {
    if (!Number.isSafeInteger(tick) || tick <= this.processedThrough ||
        typeof type !== 'string' || !type) throw new RangeError('Invalid scheduled event');
    const event = { tick, sequence: this.nextSequence++, type, payload };
    // Small queues expected in V2. Sorted insertion keeps ordering explicit.
    let lo = 0, hi = this.pending.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.pending[mid].tick <= tick) lo = mid + 1;
      else hi = mid;
    }
    this.pending.splice(lo, 0, event);
    return event.sequence;
  }

  cancel(sequence) {
    const index = this.pending.findIndex(event => event.sequence === sequence);
    if (index < 0) return false;
    this.pending.splice(index, 1);
    return true;
  }

  drainThrough(tick, dispatch) {
    if (!Number.isSafeInteger(tick) || tick < this.processedThrough || typeof dispatch !== 'function') {
      throw new RangeError('Invalid event drain');
    }
    this.processedThrough = tick;
    let count = 0;
    while (this.pending.length && this.pending[0].tick <= tick) {
      const event = this.pending.shift();
      dispatch(event);
      count++;
    }
    return count;
  }

  get size() { return this.pending.length; }
}
