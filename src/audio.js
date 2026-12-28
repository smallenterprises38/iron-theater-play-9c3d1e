// src/audio.js — Procedural Web Audio Battlefield Ambience & Radio Clicks
(function(G) {
  'use strict';

  function createAudio() {
    let ctx = null;
    let enabled = false;
    let lastShot = 0;

    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ctx;
    }

    function playNoise(dur, freq, q, gainVal) {
      if (!enabled) return;
      const c = ensure();
      if (!c) return;
      const now = c.currentTime;
      const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.35));
      const src = c.createBufferSource();
      src.buffer = buf;
      const filt = c.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(freq, now);
      filt.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filt); filt.connect(g); g.connect(c.destination);
      src.start(now);
    }

    function playShot(kind) {
      if (!enabled) return;
      const t = performance.now();
      if (t - lastShot < 85) return;
      lastShot = t;
      if (kind === 'tank' || kind === 'arty') playNoise(0.32, 260, 1.5, 0.16);
      else if (kind === 'autocannon') playNoise(0.1, 680, 1.2, 0.08);
      else playNoise(0.06, 1300, 1.0, 0.04);
    }

    function playExplosion(scale) {
      if (!enabled) return;
      playNoise(0.55 * (scale || 1), 170, 1.2, 0.22);
    }

    function playRadioClick() {
      if (!enabled) return;
      const c = ensure();
      if (!c) return;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980, c.currentTime);
      osc.frequency.exponentialRampToValueAtTime(620, c.currentTime + 0.06);
      g.gain.setValueAtTime(0.09, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.07);
      osc.connect(g); g.connect(c.destination);
      osc.start(); osc.stop(c.currentTime + 0.08);
    }

    return {
      isEnabled: () => enabled,
      toggle: () => { enabled = !enabled; if (enabled) ensure(); return enabled; },
      playShot, playExplosion, playRadioClick
    };
  }

  G.Audio = { createAudio };
})(window.IronTheater = window.IronTheater || {});
