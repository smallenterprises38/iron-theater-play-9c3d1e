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

    this.particles = [];
    this.tracers = [];
    this.craters = [];
    this.lights = [];

    // Pool of 4 reusable dynamic warm combat point lights (muzzle flash & explosion illumination)
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffa448, 0, 22, 1.8);
      l.visible = false;
      this.group.add(l);
      this.lights.push({ light: l, life: 0, maxLife: 0.2, peak: 8 });
    }
    this._lightIdx = 0;
  }

  _flashLight(x, y, z, peak = 10, dist = 24, dur = 0.22, color = 0xffa448) {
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
    if (this.particles.length > 260) {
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
      rotSpeed: (Math.random() - 0.5) * 1.4,
      life: opts.life ?? 1.2,
      maxLife: opts.life ?? 1.2,
      baseOpacity: opts.opacity ?? 0.9,
      size: s0,
    });
  }

  spawnMuzzleFlash(x, y, z, dirX, dirZ, scale = 1.0) {
    this._spawnSprite(this.texFlash, x, y, z, {
      size: 1.2 * scale,
      grow: 3.5 * scale,
      life: 0.09,
      opacity: 0.95,
      additive: true,
      vx: dirX * 2, vy: 0.2, vz: dirZ * 2,
    });
    // Gunpowder smoke puff
    this._spawnSprite(this.texSmoke, x + dirX * 0.4, y + 0.1, z + dirZ * 0.4, {
      color: 0x9c9689,
      size: 0.85 * scale,
      grow: 2.2 * scale,
      life: 0.75 + Math.random() * 0.35,
      opacity: 0.48,
      vx: dirX * (2.5 * scale) + (Math.random() - 0.5),
      vy: 0.9 + Math.random() * 0.6,
      vz: dirZ * (2.5 * scale) + (Math.random() - 0.5),
    });
    if (scale >= 0.85) {
      this._flashLight(x, y + 0.5, z, 8 * scale, 18 * scale, 0.11, 0xffb85c);
    }
  }

  spawnTracer(x0, y0, z0, x1, y1, z1, isAlly = true, heavy = false) {
    const pts = [new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    // Warm amber-gold for Ally, muted crimson-orange for Enemy (ZERO cyan/teal!)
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

  spawnSmoke(x, y, z, scale = 1.0, color = 0x2a2825) {
    this._spawnSprite(this.texSmoke, x + (Math.random() - 0.5) * 0.6 * scale, y, z + (Math.random() - 0.5) * 0.6 * scale, {
      color,
      size: 1.6 * scale,
      grow: 1.9 * scale,
      life: 2.2 + Math.random() * 1.4,
      opacity: 0.44,
      vx: 0.55 + (Math.random() - 0.5) * 0.4,
      vy: 1.6 + Math.random() * 1.1,
      vz: 0.25 + (Math.random() - 0.5) * 0.4,
      drag: 0.985,
    });
  }

  spawnWreckFire(x, y, z, scale = 1.0) {
    this._spawnSprite(this.texFire, x + (Math.random() - 0.5) * 0.5, y + 0.3, z + (Math.random() - 0.5) * 0.5, {
      size: 1.4 * scale,
      grow: 0.6 * scale,
      life: 0.45 + Math.random() * 0.25,
      opacity: 0.85,
      additive: true,
      vy: 1.4 + Math.random() * 0.6,
    });
    this.spawnSmoke(x, y + 0.9, z, 1.15 * scale, 0x1e1d1b);
  }

  spawnExplosion(x, y, z, scale = 1.0, leaveCrater = true) {
    // 1. Bright warm amber/orange fireball core (2-3 layered sprites)
    for (let i = 0; i < 3; i++) {
      this._spawnSprite(this.texFire, x + (Math.random() - 0.5) * 0.9 * scale, y + 0.4 + i * 0.45 * scale, z + (Math.random() - 0.5) * 0.9 * scale, {
        size: (2.2 + i * 0.6) * scale,
        grow: 4.2 * scale,
        life: 0.36 + i * 0.08,
        opacity: 0.92,
        additive: true,
        vx: (Math.random() - 0.5) * 1.5,
        vy: (2.2 + i * 1.2) * scale,
        vz: (Math.random() - 0.5) * 1.5,
      });
    }
    // 2. Billowing dark charcoal & earth-dust smoke column
    const nSmoke = scale > 1.3 ? 8 : 5;
    for (let i = 0; i < nSmoke; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.0 + Math.random() * 2.8) * scale;
      const isDust = i % 2 === 0;
      this._spawnSprite(this.texSmoke, x + Math.cos(ang) * 0.5 * scale, y + 0.4, z + Math.sin(ang) * 0.5 * scale, {
        color: isDust ? 0x7b6d5a : 0x35322e,
        size: (2.0 + Math.random() * 1.2) * scale,
        grow: (2.8 + Math.random() * 1.6) * scale,
        life: 1.8 + Math.random() * 1.4,
        opacity: isDust ? 0.46 : 0.50,
        vx: Math.cos(ang) * spd + 0.4,
        vy: (isDust ? 1.5 : 3.2 + Math.random() * 2.2) * scale,
        vz: Math.sin(ang) * spd,
        drag: 0.95,
      });
    }
    // 3. Dynamic warm explosion illumination on nearby walls & terrain
    this._flashLight(x, y + 1.8 * scale, z, 7.5 * scale, 24 * scale, 0.28, 0xff9840);

    // 4. Persistent battle crater decal
    if (leaveCrater && scale >= 0.9) {
      this.spawnCrater(x, z, 2.8 * scale);
    }
  }

  spawnCrater(x, z, diameter = 3.2) {
    if (this.craters.length > 48) {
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
      transparent: true,
      opacity: 0.85,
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
      p.size += p.grow * dt;
      p.sprite.scale.set(p.size, p.size, 1);
      p.sprite.material.rotation += p.rotSpeed * dt;
      const t = p.life / p.maxLife;
      p.sprite.material.opacity = p.baseOpacity * (t < 0.25 ? t / 0.25 : Math.min(1, t * 1.2));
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
