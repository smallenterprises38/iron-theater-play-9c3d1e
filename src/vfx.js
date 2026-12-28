import * as THREE from 'three';
import { getHeight } from './terrain.js';

export class VFXManager {
  constructor(scene, texLoader) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'VFX';
    scene.add(this.group);

    this.texSmoke  = texLoader.load('./assets/textures/vfx_smoke.png');
    this.texFire   = texLoader.load('./assets/textures/vfx_fire.png');
    this.texFlash  = texLoader.load('./assets/textures/vfx_flash.png');
    this.texCrater = texLoader.load('./assets/textures/vfx_crater.png');
    this.texSmoke.colorSpace = THREE.SRGBColorSpace;
    this.texFire.colorSpace = THREE.SRGBColorSpace;
    this.texFlash.colorSpace = THREE.SRGBColorSpace;
    this.texCrater.colorSpace = THREE.SRGBColorSpace;

    // Generate crisp dark debris chunk & hot ember spark textures once
    this.texDebris = this._makeDebrisTex();
    this.texEmber  = this._makeEmberTex();

    this.particles = [];
    this.tracers = [];
    this.craters = [];
    this.lights = [];

    // Pool of 6 reusable dynamic warm combat point lights
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffa448, 0, 26, 1.7);
      l.visible = false;
      this.group.add(l);
      this.lights.push({ light: l, life: 0, maxLife: 0.25, peak: 10 });
    }
    this._lightIdx = 0;
  }

  _makeDebrisTex() {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1e1a16';
    ctx.beginPath();
    ctx.moveTo(8, 5);
    ctx.lineTo(24, 7);
    ctx.lineTo(27, 19);
    ctx.lineTo(18, 27);
    ctx.lineTo(6, 22);
    ctx.closePath();
    ctx.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _makeEmberTex() {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 14);
    g.addColorStop(0, 'rgba(255, 245, 200, 1.0)');
    g.addColorStop(0.35, 'rgba(255, 150, 45, 0.92)');
    g.addColorStop(1, 'rgba(255, 80, 10, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _flashLight(x, y, z, peak = 12, dist = 26, dur = 0.26, color = 0xffa448) {
    const slot = this.lights[this._lightIdx % this.lights.length];
    this._lightIdx++;
    slot.light.color.setHex(color);
    slot.light.position.set(x, y, z);
    slot.light.distance = dist;
    slot.light.intensity = peak;
    slot.light.visible = true;
    slot.peak = peak;
    slot.life = dur;
    slot.maxLife = dur;
  }

  _spawnSprite(tex, x, y, z, opts = {}) {
    if (this.particles.length > 360) {
      const old = this.particles.shift();
      this.group.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: opts.color ?? 0xffffff,
      transparent: true,
      opacity: opts.opacity ?? 0.9,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    const s0 = opts.size ?? 1.5;
    sp.scale.set(s0, s0, 1);
    mat.rotation = Math.random() * Math.PI * 2;
    this.group.add(sp);
    this.particles.push({
      sprite: sp,
      vx: opts.vx ?? 0,
      vy: opts.vy ?? 1.5,
      vz: opts.vz ?? 0,
      drag: opts.drag ?? 0.96,
      gravity: opts.gravity ?? 0,
      grow: opts.grow ?? 1.8,
      rotSpeed: opts.rotSpeed ?? (Math.random() - 0.5) * 1.4,
      life: opts.life ?? 1.2,
      maxLife: opts.life ?? 1.2,
      baseOpacity: opts.opacity ?? 0.9,
      size: s0,
      floorY: opts.floorY ?? -99,
    });
  }

  spawnMuzzleFlash(x, y, z, dirX, dirZ, scale = 1.0) {
    this._spawnSprite(this.texFlash, x, y, z, {
      size: 1.15 * scale,
      grow: 3.2 * scale,
      life: 0.085,
      opacity: 0.95,
      additive: true,
      vx: dirX * 2, vy: 0.15, vz: dirZ * 2,
    });
    // Crisp dark-grey propellant smoke puff
    this._spawnSprite(this.texSmoke, x + dirX * 0.45, y + 0.1, z + dirZ * 0.45, {
      color: 0x6e6a62,
      size: 0.85 * scale,
      grow: 2.0 * scale,
      life: 1.1 + Math.random() * 0.45,
      opacity: 0.52,
      vx: dirX * (2.6 * scale) + (Math.random() - 0.5),
      vy: 0.8 + Math.random() * 0.5,
      vz: dirZ * (2.6 * scale) + (Math.random() - 0.5),
    });
    if (scale >= 0.85) {
      this._flashLight(x, y + 0.5, z, 9 * scale, 18 * scale, 0.12, 0xffb85c);
    }
  }

  spawnTracer(x0, y0, z0, x1, y1, z1, isAlly = true, heavy = false) {
    const pts = [new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const col = isAlly ? (heavy ? 0xffd27a : 0xf0c26b) : (heavy ? 0xff7a4d : 0xd96846);
    const mat = new THREE.LineBasicMaterial({
      color: col,
      transparent: true,
      opacity: heavy ? 0.92 : 0.72,
    });
    const line = new THREE.Line(geo, mat);
    this.group.add(line);
    this.tracers.push({ line, life: heavy ? 0.16 : 0.11, maxLife: heavy ? 0.16 : 0.11 });
  }

  spawnSmoke(x, y, z, scale = 1.0, color = 0x242220) {
    this._spawnSprite(this.texSmoke, x + (Math.random() - 0.5) * 0.6 * scale, y, z + (Math.random() - 0.5) * 0.6 * scale, {
      color,
      size: 1.5 * scale,
      grow: 1.45 * scale,
      life: 3.4 + Math.random() * 1.8,
      opacity: 0.56,
      vx: 0.45 + (Math.random() - 0.5) * 0.35,
      vy: 1.5 + Math.random() * 0.9,
      vz: 0.2 + (Math.random() - 0.5) * 0.35,
      drag: 0.985,
    });
  }

  spawnWreckFire(x, y, z, scale = 1.0) {
    this._spawnSprite(this.texFire, x + (Math.random() - 0.5) * 0.45, y + 0.25, z + (Math.random() - 0.5) * 0.45, {
      color: 0xff9a3c,
      size: 1.15 * scale,
      grow: 0.45 * scale,
      life: 0.38 + Math.random() * 0.22,
      opacity: 0.82,
      additive: true,
      vy: 1.3 + Math.random() * 0.5,
    });
    this.spawnSmoke(x, y + 0.85, z, 1.2 * scale, 0x1b1a18);
  }

  spawnExplosion(x, y, z, scale = 1.0, leaveCrater = true) {
    const gy = getHeight(x, z);

    // 1. Brief sharp hot flash core + compact incandescent flame heart (NO giant soft yellow ball!)
    this._spawnSprite(this.texFlash, x, y + 0.55 * scale, z, {
      color: 0xfff0cc,
      size: 1.5 * scale,
      grow: 5.0 * scale,
      life: 0.14,
      opacity: 0.96,
      additive: true,
      vy: 0.6 * scale,
    });
    for (let i = 0; i < 2; i++) {
      this._spawnSprite(this.texFire, x + (Math.random() - 0.5) * 0.65 * scale, y + 0.35 + i * 0.4 * scale, z + (Math.random() - 0.5) * 0.65 * scale, {
        color: i === 0 ? 0xffa838 : 0xe86420,
        size: (1.25 + i * 0.35) * scale,
        grow: 2.1 * scale,
        life: 0.24 + i * 0.08,
        opacity: 0.86,
        additive: true,
        vx: (Math.random() - 0.5) * 1.4,
        vy: (1.6 + i * 1.1) * scale,
        vz: (Math.random() - 0.5) * 1.4,
      });
    }
    // Strong dynamic warm point light illuminating nearby walls, tanks & street
    this._flashLight(x, y + 2.0 * scale, z, 14.0 * scale, 28 * scale, 0.30, 0xff9a38);

    // 2. Expanding dark billowing charcoal & earth-dust smoke column (lingers 4-6 seconds!)
    const nSmoke = scale > 1.2 ? 12 : 9;
    for (let i = 0; i < nSmoke; i++) {
      const ang = (i / nSmoke) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const isBaseDust = i < 4;
      const spd = (isBaseDust ? 2.4 + Math.random() * 2.2 : 0.6 + Math.random() * 1.5) * scale;
      const col = isBaseDust ? 0x564c3e : (i % 2 === 0 ? 0x1e1c1a : 0x2f2d2a);
      this._spawnSprite(this.texSmoke, x + Math.cos(ang) * 0.45 * scale, y + (isBaseDust ? 0.25 : 0.7 + (i % 4) * 0.45) * scale, z + Math.sin(ang) * 0.45 * scale, {
        color: col,
        size: (1.45 + Math.random() * 0.95) * scale,
        grow: (1.15 + Math.random() * 0.75) * scale,
        life: (isBaseDust ? 3.2 : 4.4) + Math.random() * 1.8,
        opacity: isBaseDust ? 0.62 : 0.74,
        vx: Math.cos(ang) * spd + 0.35,
        vy: (isBaseDust ? 1.1 + Math.random() * 0.9 : 2.8 + Math.random() * 2.2) * scale,
        vz: Math.sin(ang) * spd + 0.12,
        drag: 0.945,
        rotSpeed: (Math.random() - 0.5) * 1.1,
      });
    }

    // 3. Fast dark dirt/debris chunks arcing outward with gravity
    const nDebris = scale > 1.2 ? 12 : 8;
    for (let i = 0; i < nDebris; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.8 + Math.random() * 5.2) * scale;
      this._spawnSprite(this.texDebris, x + Math.cos(ang) * 0.3, y + 0.4, z + Math.sin(ang) * 0.3, {
        color: i % 3 === 0 ? 0x3b332b : 0x1e1b18,
        size: (0.14 + Math.random() * 0.15) * scale,
        grow: 0,
        life: 0.75 + Math.random() * 0.55,
        opacity: 0.95,
        vx: Math.cos(ang) * spd,
        vy: (4.8 + Math.random() * 4.5) * scale,
        vz: Math.sin(ang) * spd,
        drag: 0.985,
        gravity: 13.5,
        rotSpeed: (Math.random() - 0.5) * 9.0,
        floorY: gy + 0.08,
      });
    }

    // 4. Warm glowing ember sparks arcing outward
    const nEmbers = scale > 1.2 ? 10 : 6;
    for (let i = 0; i < nEmbers; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (3.5 + Math.random() * 6.0) * scale;
      this._spawnSprite(this.texEmber, x, y + 0.5, z, {
        color: 0xffb44c,
        size: (0.14 + Math.random() * 0.12) * scale,
        grow: -0.12,
        life: 0.55 + Math.random() * 0.45,
        opacity: 0.98,
        additive: true,
        vx: Math.cos(ang) * spd,
        vy: (4.2 + Math.random() * 4.8) * scale,
        vz: Math.sin(ang) * spd,
        drag: 0.98,
        gravity: 10.5,
        floorY: gy + 0.08,
      });
    }

    // 5. Persistent dark scorch crater decal stamped onto terrain/road
    if (leaveCrater && scale >= 0.85) {
      this.spawnCrater(x, z, 2.9 * scale);
    }
  }

  spawnCrater(x, z, diameter = 3.2) {
    if (this.craters.length > 56) {
      const old = this.craters.shift();
      this.group.remove(old);
      old.geometry.dispose();
    }
    const geo = new THREE.PlaneGeometry(diameter, diameter, 3, 3);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const wx = x + pos.getX(i);
      const wz = z + pos.getZ(i);
      pos.setY(i, getHeight(wx, wz) + 0.08);
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.texCrater,
      color: 0x2a2520,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 0, z);
    this.group.add(m);
    this.craters.push(m);
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vx *= p.drag;
      p.vy = p.vy * p.drag - p.gravity * dt;
      p.vz *= p.drag;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      if (p.sprite.position.y < p.floorY) {
        p.sprite.position.y = p.floorY;
        p.vy = 0;
        p.vx *= 0.4;
        p.vz *= 0.4;
      }
      p.size = Math.max(0.05, p.size + p.grow * dt);
      p.sprite.scale.set(p.size, p.size, 1);
      p.sprite.material.rotation += p.rotSpeed * dt;
      const t = p.life / p.maxLife;
      p.sprite.material.opacity = p.baseOpacity * (t < 0.28 ? t / 0.28 : Math.min(1, t * 1.15));
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.line.material.opacity = (tr.life / tr.maxLife) * 0.85;
      }
    }

    for (const slot of this.lights) {
      if (slot.life > 0) {
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.light.visible = false;
          slot.light.intensity = 0;
        } else {
          slot.light.intensity = slot.peak * (slot.life / slot.maxLife);
        }
      }
    }
  }
}
