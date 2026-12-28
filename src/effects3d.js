// src/effects3d.js — 3D Tracers, Arcing Artillery Shells, Volumetric Explosions, Smoke Plumes, Wrecks & Order Arrows
(function(G) {
  'use strict';

  function createEffects(scene, terrainApi) {
    const projectiles = [];
    const particles = [];
    const wrecks = [];
    const orderVisuals = [];

    // Shared geometries & materials (ZERO cyan/teal, ZERO blinding glow!)
    const tracerGeo = new THREE.BoxGeometry(0.18, 0.18, 2.4);
    const shellGeo = new THREE.CylinderGeometry(0.16, 0.16, 1.3, 6);
    shellGeo.rotateX(Math.PI / 2);
    const puffGeo = new THREE.SphereGeometry(1.0, 7, 5);
    const sparkGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);

    const blueTracerMat = new THREE.MeshBasicMaterial({ color: 0xf0c975 }); // Warm brass-gold
    const redTracerMat = new THREE.MeshBasicMaterial({ color: 0xeb6a38 });  // Fiery orange-red
    const shellMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xe86c25, transparent: true, opacity: 0.9 });
    const fireCoreMat = new THREE.MeshBasicMaterial({ color: 0xf2b046, transparent: true, opacity: 0.92 });
    const smokeMat = new THREE.MeshStandardMaterial({ color: 0x2b2927, roughness: 1.0, transparent: true, opacity: 0.46 });
    const dustMat = new THREE.MeshStandardMaterial({ color: 0x8f826c, roughness: 1.0, transparent: true, opacity: 0.52 });
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xf5c869, transparent: true, opacity: 0.88 });

    function spawnParticle(x, y, z, vx, vy, vz, scale0, scaleGrow, life, mat, gravity) {
      if (particles.length > 360) return;
      const m = new THREE.Mesh(puffGeo, mat.clone());
      m.position.set(x, y, z);
      m.scale.setScalar(scale0);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      scene.add(m);
      particles.push({
        mesh: m, vx, vy, vz, scale: scale0, scaleGrow,
        life, maxLife: life, gravity: gravity || 0
      });
    }

    // Muzzle flash + gunsmoke puff
    function spawnMuzzleFlash(x, y, z, dirX, dirZ, size) {
      spawnParticle(x + dirX * 0.6, y, z + dirZ * 0.6, dirX * 2, 0.5, dirZ * 2, size * 0.65, 2.2, 0.11, flashMat, 0);
      spawnParticle(x + dirX * 0.9, y + 0.15, z + dirZ * 0.9, dirX * 2.5, 1.4, dirZ * 2.5, size * 0.45, 2.8, 0.65, dustMat, 0);
    }

    // Dust puff from moving tanks/vehicles
    function spawnDust(x, y, z) {
      if (particles.length > 300) return;
      spawnParticle(
        x + (Math.random() - 0.5) * 1.6, y + 0.4, z + (Math.random() - 0.5) * 1.6,
        (Math.random() - 0.5) * 1.2, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2,
        0.55, 1.6, 1.15, dustMat, 0
      );
    }

    // Volumetric multi-puff 3D explosion + terrain crater stamp
    function spawnExplosion(x, y, z, power) {
      const p = power || 1.0;
      if (terrainApi && p >= 0.9) {
        terrainApi.stampCrater(x, z, 2.4 + p * 2.4);
      }
      // Bright warm core + fiery puffs
      spawnParticle(x, y + 0.8, z, 0, 2.2, 0, 0.9 * p, 5.5 * p, 0.28, fireCoreMat, 0);
      const fireCount = Math.min(6, Math.round(3 * p));
      for (let i = 0; i < fireCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (1.5 + Math.random() * 3.5) * p;
        spawnParticle(x, y + 0.7, z, Math.cos(a) * spd, 2.4 + Math.random() * 3.2 * p, Math.sin(a) * spd, 0.7 * p, 3.6 * p, 0.42 + Math.random() * 0.2, fireMat, -1.5);
      }
      // Billowing dark smoke plume (crisp, realistic scale — never blots out buildings)
      const smokeCount = Math.min(7, Math.round(3 + 2.5 * p));
      for (let i = 0; i < smokeCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (0.7 + Math.random() * 2.0) * p;
        spawnParticle(
          x + (Math.random() - 0.5) * 1.2, y + 0.8, z + (Math.random() - 0.5) * 1.2,
          Math.cos(a) * spd, 2.6 + Math.random() * 2.8 * p, Math.sin(a) * spd,
          0.55 * p, 0.85 * p, 1.5 + Math.random() * 1.1, smokeMat, 0.25
        );
      }
      // Flying dark debris chunks
      const debCount = Math.min(7, Math.round(3 * p));
      for (let i = 0; i < debCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (4 + Math.random() * 8) * p;
        const m = new THREE.Mesh(sparkGeo, smokeMat);
        m.position.set(x, y + 0.9, z);
        scene.add(m);
        particles.push({
          mesh: m, vx: Math.cos(a) * spd, vy: 7 + Math.random() * 9 * p, vz: Math.sin(a) * spd,
          scale: 0.9, scaleGrow: 0, life: 1.05, maxLife: 1.05, gravity: -18
        });
      }
    }

    // Fire a direct-fire tracer or arcing artillery shell
    function spawnProjectile(opts) {
      const isArty = opts.kind === 'arty';
      const isTank = opts.kind === 'tank' || opts.kind === 'at';
      const mesh = new THREE.Mesh(
        isArty || isTank ? shellGeo : tracerGeo,
        isArty ? shellMat : (opts.faction === 'blue' ? blueTracerMat : redTracerMat)
      );
      if (isTank) mesh.scale.set(1.2, 1.2, 1.7);
      mesh.position.set(opts.x, opts.y, opts.z);
      scene.add(mesh);

      const dx = opts.tx - opts.x;
      const dz = opts.tz - opts.z;
      const dist = Math.max(1, Math.hypot(dx, dz));
      const speed = isArty ? 68 : isTank ? 128 : 155;
      const flightTime = dist / speed;
      const gravity = isArty ? 34 : 0;
      const vy0 = isArty ? ((opts.ty - opts.y) / flightTime + 0.5 * gravity * flightTime) : ((opts.ty - opts.y) / flightTime);

      projectiles.push({
        mesh,
        kind: opts.kind,
        faction: opts.faction,
        x: opts.x, y: opts.y, z: opts.z,
        vx: dx / flightTime, vy: vy0, vz: dz / flightTime,
        gravity,
        t: 0,
        flightTime,
        smokeTimer: 0,
        onImpact: opts.onImpact
      });
    }

    // Register a smoking burning 3D vehicle wreck
    function addWreck(mesh, x, y, z) {
      wrecks.push({ mesh, x, y, z, life: 42, smokeTimer: 0 });
      if (wrecks.length > 26) {
        const old = wrecks.shift();
        scene.remove(old.mesh);
      }
    }

    // Add 3D tactical Commander Order visual (ground ring + directional brass arrow)
    function addOrderVisual(kind, x, z, fromX, fromZ) {
      const T = G.Terrain;
      const y = T.getWalkableHeight(x, z) + 0.35;
      const grp = new THREE.Group();
      const col = kind === 'arty' ? 0xd95f38 :
                  kind === 'defend' ? 0x4b7eb3 :
                  kind === 'retreat' ? 0xb89a5a : 0xd4953a;

      const ringGeo = new THREE.RingGeometry(4.2, 5.4, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(x, y, z);
      grp.add(ring);

      // Inner pulsing cross/chevron
      const innerGeo = new THREE.RingGeometry(1.4, 2.1, 20);
      innerGeo.rotateX(-Math.PI / 2);
      const inner = new THREE.Mesh(innerGeo, ringMat.clone());
      inner.position.set(x, y + 0.05, z);
      grp.add(inner);

      // Optional 3D directional arrow shaft from source to target
      if (typeof fromX === 'number' && Math.hypot(x - fromX, z - fromZ) > 12) {
        const dx = x - fromX, dz = z - fromZ;
        const dist = Math.hypot(dx, dz);
        const midX = (x + fromX) * 0.5, midZ = (z + fromZ) * 0.5;
        const midY = Math.max(y, T.getWalkableHeight(midX, midZ)) + 2.2;
        const shaft = new THREE.Mesh(
          new THREE.BoxGeometry(0.75, 0.16, dist - 7),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.65, depthWrite: false })
        );
        shaft.position.set(midX, midY, midZ);
        shaft.rotation.y = Math.atan2(dx, dz);
        grp.add(shaft);
      }

      scene.add(grp);
      orderVisuals.push({ grp, ring, inner, life: 14, maxLife: 14 });
    }

    function update(dt, time) {
      // Update projectiles
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        pr.t += dt;
        const prevX = pr.x, prevY = pr.y, prevZ = pr.z;
        pr.vy -= pr.gravity * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        pr.mesh.position.set(pr.x, pr.y, pr.z);
        pr.mesh.lookAt(pr.x + (pr.x - prevX), pr.y + (pr.y - prevY), pr.z + (pr.z - prevZ));

        // Smoke ribbon behind arcing artillery & AT rockets
        if (pr.kind === 'arty' || pr.kind === 'at') {
          pr.smokeTimer -= dt;
          if (pr.smokeTimer <= 0) {
            pr.smokeTimer = pr.kind === 'arty' ? 0.045 : 0.025;
            spawnParticle(pr.x, pr.y, pr.z, 0, 0.4, 0, 0.35, 1.1, 0.55, dustMat, 0);
          }
        }

        if (pr.t >= pr.flightTime) {
          scene.remove(pr.mesh);
          projectiles.splice(i, 1);
          if (pr.onImpact) pr.onImpact(pr.x, pr.y, pr.z);
        }
      }

      // Update particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          scene.remove(pt.mesh);
          pt.mesh.material.dispose();
          particles.splice(i, 1);
          continue;
        }
        pt.vy += pt.gravity * dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y += pt.vy * dt;
        pt.mesh.position.z += pt.vz * dt;
        pt.scale += pt.scaleGrow * dt;
        pt.mesh.scale.setScalar(Math.max(0.05, pt.scale));
        const ratio = pt.life / pt.maxLife;
        if (pt.mesh.material.transparent) {
          pt.mesh.material.opacity = ratio * 0.54;
        }
      }

      // Update smoking/burning wrecks
      for (let i = wrecks.length - 1; i >= 0; i--) {
        const w = wrecks[i];
        w.life -= dt;
        w.smokeTimer -= dt;
        if (w.smokeTimer <= 0 && w.life > 4) {
          w.smokeTimer = 0.36 + Math.random() * 0.25;
          spawnParticle(
            w.x + (Math.random() - 0.5) * 0.9, w.y + 1.4, w.z + (Math.random() - 0.5) * 0.9,
            0.6 + Math.random() * 0.6, 2.1 + Math.random() * 0.9, (Math.random() - 0.5) * 0.6,
            0.48, 0.62, 1.9, smokeMat, 0.15
          );
          if (Math.random() < 0.45) {
            spawnParticle(w.x, w.y + 1.2, w.z, 0, 1.8, 0, 0.55, 0.8, 0.35, fireMat, 0);
          }
        }
        if (w.life <= 0) {
          scene.remove(w.mesh);
          wrecks.splice(i, 1);
        }
      }

      // Update Commander order visuals
      for (let i = orderVisuals.length - 1; i >= 0; i--) {
        const ov = orderVisuals[i];
        ov.life -= dt;
        const pulse = 1 + Math.sin(time * 5) * 0.08;
        ov.inner.scale.setScalar(pulse);
        if (ov.life < 2) {
          ov.ring.material.opacity = (ov.life / 2) * 0.85;
        }
        if (ov.life <= 0) {
          scene.remove(ov.grp);
          orderVisuals.splice(i, 1);
        }
      }
    }

    return {
      spawnMuzzleFlash,
      spawnDust,
      spawnExplosion,
      spawnProjectile,
      addWreck,
      addOrderVisual,
      update
    };
  }

  G.Effects = { createEffects };
})(window.IronTheater = window.IronTheater || {});
