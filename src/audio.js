export class CombatAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.lastShot = 0;
  }

  toggle() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this.enabled = !this.enabled;
    return this.enabled;
  }

  _noiseBurst(dur, freq, q, vol, decay = 0.9) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decay);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(freq, now);
    flt.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt).connect(gain).connect(this.ctx.destination);
    src.start(now);
  }

  playShot(kind) {
    if (!this.enabled || !this.ctx) return;
    const t = performance.now();
    if (t - this.lastShot < 65) return;
    this.lastShot = t;
    if (kind === 'infantry') {
      this._noiseBurst(0.09, 1400, 1.4, 0.06, 2.2);
    } else if (kind === 'ifv' || kind === 'recon') {
      this._noiseBurst(0.14, 650, 1.0, 0.11, 1.8);
    } else {
      // Heavy 120mm / 155mm cannon boom
      this._noiseBurst(0.45, 160, 0.8, 0.24, 1.5);
    }
  }

  playExplosion(scale = 1.0) {
    if (!this.enabled || !this.ctx) return;
    this._noiseBurst(0.65 * scale, 110, 0.7, Math.min(0.32, 0.18 * scale), 1.4);
  }
}
