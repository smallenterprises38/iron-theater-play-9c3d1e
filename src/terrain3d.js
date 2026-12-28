// src/terrain3d.js — Sculpted 3D Terrain Heightmap, River, Roads, Bridges & Procedural Satellite Texture
(function(G) {
  'use strict';

  const WORLD_W = 420;
  const WORLD_H = 280;
  const HALF_W = WORLD_W / 2;
  const HALF_H = WORLD_H / 2;
  const WATER_Y = -1.6;

  // Deterministic pseudo-noise helpers
  function hash2(ix, iz) {
    let n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }
  function smoothNoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz);
    const b = hash2(ix + 1, iz);
    const c = hash2(ix, iz + 1);
    const d = hash2(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }
  function fbm(x, z, octaves) {
    let v = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < (octaves || 4); i++) {
      v += amp * smoothNoise(x * freq, z * freq);
      freq *= 2.03;
      amp *= 0.5;
    }
    return v;
  }

  // Winding river centerline X as a function of Z
  function riverCenterX(z) {
    return Math.sin(z * 0.021) * 26 + Math.cos(z * 0.0115 + 0.5) * 12 + 4;
  }
  function riverHalfWidth(z) {
    return 10.5 + Math.sin(z * 0.035) * 2.2;
  }

  // 3 Bridges spanning the river
  const BRIDGES = [
    { id: 'iron_bridge', name: 'Iron Bridge', z: -82, x: riverCenterX(-82), width: 11, length: 30, style: 'truss' },
    { id: 'kestrel_viaduct', name: 'Kestrel Viaduct', z: 4, x: riverCenterX(4), width: 11, length: 30, style: 'stone' },
    { id: 'east_crossing', name: 'East Crossing', z: 84, x: riverCenterX(84), width: 11, length: 30, style: 'girder' }
  ];

  // Key road polylines (for texture rendering & vehicle speed bonus)
  const ROADS = [
    // Main East-West Highway through Kestrel Town & Kestrel Viaduct
    [[-188, 0], [-140, 2], [-88, 5], [-38, 6], [-18, 4], [BRIDGES[1].x - 16, 4], [BRIDGES[1].x + 16, 4], [64, 4], [122, 2], [188, 0]],
    // Northern Highway via Pine Ridge -> Iron Bridge -> Crossroads Alpha -> East HQ
    [[-172, 0], [-136, -54], [-88, -76], [BRIDGES[0].x - 16, -82], [BRIDGES[0].x + 16, -82], [64, -56], [126, -34], [172, 0]],
    // Southern Supply Road via Supply Depot -> East Crossing -> Hill 204 -> East HQ
    [[-172, 0], [-136, 48], [-92, 68], [BRIDGES[2].x - 16, 84], [BRIDGES[2].x + 16, 84], [72, 74], [130, 44], [172, 0]],
    // West North-South connector
    [[-88, -76], [-86, 5], [-92, 68]],
    // East North-South connector
    [[64, -56], [64, 4], [72, 74]]
  ];

  function distToSegment(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
    let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }

  function roadDistance(x, z) {
    let best = 999;
    for (let r = 0; r < ROADS.length; r++) {
      const pts = ROADS[r];
      for (let i = 0; i < pts.length - 1; i++) {
        const d = distToSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        if (d < best) best = d;
      }
    }
    return best;
  }

  // Named elevation landmarks (hills/ridges)
  const HILLS = [
    { x: -88, z: -76, rx: 46, rz: 32, h: 12.2 }, // Pine Ridge
    { x: 72, z: 74, rx: 44, rz: 34, h: 13.5 },   // Hill 204
    { x: -150, z: -102, rx: 52, rz: 36, h: 13.0 },
    { x: 145, z: -98, rx: 55, rz: 38, h: 12.8 },
    { x: -150, z: 105, rx: 50, rz: 34, h: 11.5 },
    { x: 152, z: 106, rx: 54, rz: 36, h: 12.0 },
    { x: 56, z: -20, rx: 32, rz: 24, h: 5.5 },
    { x: -58, z: 42, rx: 34, rz: 26, h: 5.2 }
  ];

  // Raw ground height (including river trench)
  function getGroundHeight(x, z) {
    // Base gentle rolling hills
    let h = 1.6 + (fbm(x * 0.014 + 4.1, z * 0.014 + 2.7, 4) - 0.45) * 6.8;
    h += (fbm(x * 0.045 - 1.3, z * 0.045 + 5.2, 2) - 0.5) * 1.4;

    // Authored tactical ridges
    for (let i = 0; i < HILLS.length; i++) {
      const hl = HILLS[i];
      const dx = (x - hl.x) / hl.rx;
      const dz = (z - hl.z) / hl.rz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 2.5) {
        h += hl.h * Math.exp(-d2 * 1.45);
      }
    }

    // Flatten HQ pads & Kestrel Town slightly for clean building placement
    const flatZones = [
      { x: -172, z: 0, r: 28, target: 2.8 },
      { x: 172, z: 0, r: 28, target: 2.8 },
      { x: -24, z: 4, r: 24, target: 2.4 },
      { x: -92, z: 68, r: 20, target: 3.0 },
      { x: 64, z: -56, r: 18, target: 3.6 }
    ];
    for (let i = 0; i < flatZones.length; i++) {
      const fz = flatZones[i];
      const d = Math.hypot(x - fz.x, z - fz.z);
      if (d < fz.r * 1.6) {
        const w = Math.max(0, 1 - d / (fz.r * 1.6));
        const s = w * w * (3 - 2 * w) * 0.72;
        h = h * (1 - s) + fz.target * s;
      }
    }

    // Carve winding river valley
    const rcx = riverCenterX(z);
    const rhw = riverHalfWidth(z);
    const dr = Math.abs(x - rcx);
    if (dr < rhw * 2.5) {
      const t = dr / (rhw * 2.5);
      const bankFade = t * t * (3 - 2 * t);
      const bedDepth = -4.6;
      if (dr < rhw) {
        const inner = dr / rhw;
        h = bedDepth + inner * inner * 2.4;
      } else {
        const bT = (dr - rhw) / (rhw * 1.5);
        const s = bT * bT * (3 - 2 * bT);
        h = (-2.2) * (1 - s) + h * s;
      }
    }

    return h;
  }

  // Bridge deck height check — units on bridges ride smoothly across!
  function getBridgeAt(x, z) {
    for (let i = 0; i < BRIDGES.length; i++) {
      const b = BRIDGES[i];
      if (Math.abs(z - b.z) <= b.width * 0.58 && Math.abs(x - b.x) <= b.length * 0.55) {
        return b;
      }
    }
    return null;
  }

  function getWalkableHeight(x, z) {
    const b = getBridgeAt(x, z);
    if (b) {
      const deckY = 1.65;
      return Math.max(getGroundHeight(x, z), deckY);
    }
    return getGroundHeight(x, z);
  }

  function isWater(x, z) {
    if (getBridgeAt(x, z)) return false;
    return getGroundHeight(x, z) < WATER_Y + 0.15;
  }

  function getNormal(x, z) {
    const eps = 1.2;
    const hL = getWalkableHeight(x - eps, z);
    const hR = getWalkableHeight(x + eps, z);
    const hD = getWalkableHeight(x, z - eps);
    const hU = getWalkableHeight(x, z + eps);
    const v = new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
    return v;
  }

  // Bake high-craft satellite/tactical terrain canvas texture (ZERO cyan/teal!)
  function createTerrainTexture() {
    const W = 1536, H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(W, H);
    const data = img.data;

    for (let py = 0; py < H; py++) {
      const wz = ((py / (H - 1)) - 0.5) * WORLD_H;
      const rcx = riverCenterX(wz);
      const rhw = riverHalfWidth(wz);
      for (let px = 0; px < W; px++) {
        const wx = ((px / (W - 1)) - 0.5) * WORLD_W;
        const h = getGroundHeight(wx, wz);
        const n1 = fbm(wx * 0.04, wz * 0.04, 3);
        const n2 = smoothNoise(wx * 0.22, wz * 0.22);
        const n3 = hash2(px, py) * 0.06;

        // Base realistic European olive-meadow palette (rich contrast, zero washed-out pale green)
        let r = 68 + n1 * 32 + (n2 - 0.5) * 22;
        let g = 82 + n1 * 30 + (n2 - 0.5) * 20;
        let b = 48 + n1 * 18 + (n2 - 0.5) * 14;

        // Patchy dry grass / arable field variation
        const fieldPatch = smoothNoise(wx * 0.018 + 9, wz * 0.018 - 4);
        if (fieldPatch > 0.58) {
          const f = Math.min(1, (fieldPatch - 0.58) * 3.0);
          r = r * (1 - f * 0.4) + 126 * (f * 0.4);
          g = g * (1 - f * 0.4) + 118 * (f * 0.4);
          b = b * (1 - f * 0.4) + 78 * (f * 0.4);
        }

        // Highland rocky scrub on ridges (h > 8.5)
        if (h > 7.5) {
          const rockT = Math.min(1, (h - 7.5) / 8.0);
          const rockM = rockT * (0.65 + n2 * 0.35);
          r = r * (1 - rockM) + 112 * rockM;
          g = g * (1 - rockM) + 106 * rockM;
          b = b * (1 - rockM) + 92 * rockM;
        }

        // Steep slope rocky soil exposure
        const hR = getGroundHeight(wx + 1.8, wz);
        const hU = getGroundHeight(wx, wz + 1.8);
        const slope = Math.hypot(hR - h, hU - h) / 1.8;
        if (slope > 0.28) {
          const sT = Math.min(1, (slope - 0.28) * 2.2);
          r = r * (1 - sT * 0.55) + 96 * (sT * 0.55);
          g = g * (1 - sT * 0.55) + 88 * (sT * 0.55);
          b = b * (1 - sT * 0.55) + 74 * (sT * 0.55);
        }

        // Subtle topographic contour rings every 3.5m for tactical readability
        const contourMod = Math.abs(((h + 10) % 3.5) - 1.75);
        if (h > 0.5 && contourMod < 0.08) {
          r *= 0.90; g *= 0.90; b *= 0.90;
        }

        // Muddy / gravelly riverbanks & dark riverbed
        const dr = Math.abs(wx - rcx);
        if (dr < rhw * 1.45) {
          const bankT = Math.max(0, 1 - dr / (rhw * 1.45));
          r = r * (1 - bankT) + 76 * bankT;
          g = g * (1 - bankT) + 70 * bankT;
          b = b * (1 - bankT) + 56 * bankT;
        }
        if (h < WATER_Y + 0.1) {
          r = 40; g = 46; b = 48;
        }

        // Micro grain
        r = Math.max(0, Math.min(255, r + (n3 - 0.03) * 180));
        g = Math.max(0, Math.min(255, g + (n3 - 0.03) * 180));
        b = Math.max(0, Math.min(255, b + (n3 - 0.03) * 180));

        const idx = (py * W + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw paved highways & dirt supply roads onto the terrain canvas
    function wxToPx(wx) { return ((wx / WORLD_W) + 0.5) * W; }
    function wzToPy(wz) { return ((wz / WORLD_H) + 0.5) * H; }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Gravel shoulders
    for (let r = 0; r < ROADS.length; r++) {
      const pts = ROADS[r];
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = wxToPx(pts[i][0]), py = wzToPy(pts[i][1]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(104, 96, 80, 0.85)';
      ctx.lineWidth = r < 3 ? 22 : 16;
      ctx.stroke();

      // Asphalt surface
      ctx.strokeStyle = r < 3 ? '#565552' : '#7a6f5d';
      ctx.lineWidth = r < 3 ? 15 : 10;
      ctx.stroke();

      // Subtle dashed centerline on main paved roads
      if (r < 3) {
        ctx.save();
        ctx.setLineDash([10, 12]);
        ctx.strokeStyle = 'rgba(182, 172, 146, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Concrete / cobblestone pads at HQ bases, Kestrel Town, Supply Depot
    const pads = [
      { x: -172, z: 0, w: 42, h: 32, col: '#69665e' },
      { x: 172, z: 0, w: 42, h: 32, col: '#69665e' },
      { x: -24, z: 4, w: 36, h: 30, col: '#7b7468' },
      { x: -92, z: 68, w: 28, h: 22, col: '#6e6a62' }
    ];
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      ctx.fillStyle = p.col;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(wxToPx(p.x - p.w / 2), wzToPy(p.z - p.h / 2), (p.w / WORLD_W) * W, (p.h / WORLD_H) * H);
      ctx.globalAlpha = 1;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return { tex, canvas, ctx, W, H, wxToPx, wzToPy };
  }

  // Build 3D terrain mesh, animated river surface, sky dome & 3D bridges
  function buildTerrainScene(scene) {
    const segX = 168, segZ = 112;
    const geo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getGroundHeight(x, z));
    }
    geo.computeVertexNormals();

    const terrainTexObj = createTerrainTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: terrainTexObj.tex,
      roughness: 0.92,
      metalness: 0.03
    });
    const terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    terrainMesh.name = 'terrain';
    scene.add(terrainMesh);

    // River water plane (muted dark slate-olive water, ZERO cyan/teal!)
    const wCan = document.createElement('canvas');
    wCan.width = 256; wCan.height = 256;
    const wCtx = wCan.getContext('2d');
    wCtx.fillStyle = '#333e47';
    wCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 420; i++) {
      const rx = hash2(i, 1) * 256;
      const ry = hash2(i, 2) * 256;
      wCtx.fillStyle = i % 2 === 0 ? 'rgba(84,96,106,0.22)' : 'rgba(34,42,48,0.25)';
      wCtx.fillRect(rx, ry, 18 + hash2(i, 3) * 24, 2.5);
    }
    const waterTex = new THREE.CanvasTexture(wCan);
    waterTex.wrapS = THREE.RepeatWrapping;
    waterTex.wrapT = THREE.RepeatWrapping;
    waterTex.repeat.set(6, 18);

    const waterGeo = new THREE.PlaneGeometry(110, WORLD_H + 10, 8, 24);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterTex,
      color: 0x3b4852,
      roughness: 0.32,
      metalness: 0.18,
      transparent: true,
      opacity: 0.88
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(4, WATER_Y, 0);
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);

    // Build 3 detailed 3D bridges
    const bridgeGroup = new THREE.Group();
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x827e75, roughness: 0.88 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x4b4a47, roughness: 0.9 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x484d52, roughness: 0.52, metalness: 0.58 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8b8173, roughness: 0.92 });

    for (let i = 0; i < BRIDGES.length; i++) {
      const b = BRIDGES[i];
      const bg = new THREE.Group();
      bg.position.set(b.x, 1.5, b.z);

      // Deck & road surface
      const deck = new THREE.Mesh(new THREE.BoxGeometry(b.length, 0.85, b.width), concreteMat);
      deck.position.y = -0.25;
      deck.castShadow = true; deck.receiveShadow = true;
      bg.add(deck);

      const roadSurf = new THREE.Mesh(new THREE.BoxGeometry(b.length + 0.4, 0.12, b.width - 1.6), asphaltMat);
      roadSurf.position.y = 0.2;
      roadSurf.receiveShadow = true;
      bg.add(roadSurf);

      // Support piers down into riverbed
      for (let px = -b.length * 0.38; px <= b.length * 0.39; px += b.length * 0.38) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.2, b.width - 1.2), b.style === 'stone' ? stoneMat : concreteMat);
        pier.position.set(px, -3.9, 0);
        pier.castShadow = true; pier.receiveShadow = true;
        bg.add(pier);
      }

      // Guardrails / Truss superstructure
      for (let side of [-1, 1]) {
        const zOff = side * (b.width * 0.5 - 0.35);
        if (b.style === 'truss') {
          // Steel truss bridge beams & diagonals
          const topBeam = new THREE.Mesh(new THREE.BoxGeometry(b.length - 4, 0.5, 0.5), steelMat);
          topBeam.position.set(0, 4.2, zOff);
          topBeam.castShadow = true;
          bg.add(topBeam);
          for (let sx = -b.length * 0.42; sx <= b.length * 0.43; sx += 5.2) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.3, 0.45), steelMat);
            post.position.set(sx, 2.1, zOff);
            post.castShadow = true;
            bg.add(post);
          }
          // Overhead cross braces
          if (side === -1) {
            for (let sx = -b.length * 0.35; sx <= b.length * 0.36; sx += 7.0) {
              const cross = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, b.width - 0.8), steelMat);
              cross.position.set(sx, 4.2, 0);
              bg.add(cross);
            }
          }
        } else if (b.style === 'stone') {
          const parapet = new THREE.Mesh(new THREE.BoxGeometry(b.length, 1.35, 0.85), stoneMat);
          parapet.position.set(0, 0.85, zOff);
          parapet.castShadow = true;
          bg.add(parapet);
          // Stone parapet pilasters & decorative masonry posts
          for (let sx = -b.length * 0.45; sx <= b.length * 0.46; sx += 6.75) {
            const pilaster = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.85, 1.15), concreteMat);
            pilaster.position.set(sx, 0.98, zOff);
            pilaster.castShadow = true;
            bg.add(pilaster);
          }
          // Under-deck stone arch ribs
          if (side === -1) {
            for (let ax = -b.length * 0.22; ax <= b.length * 0.23; ax += b.length * 0.44) {
              const arch = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.75, 6, 12, Math.PI), stoneMat);
              arch.position.set(ax, -3.5, 0);
              arch.scale.set(1.2, 0.82, 1);
              bg.add(arch);
            }
          }
        } else {
          const girder = new THREE.Mesh(new THREE.BoxGeometry(b.length, 1.5, 0.55), steelMat);
          girder.position.set(0, 0.85, zOff);
          girder.castShadow = true;
          bg.add(girder);
        }
      }
      bridgeGroup.add(bg);
    }
    scene.add(bridgeGroup);

    // Stamp scorch crater directly onto terrain canvas texture
    function stampCrater(wx, wz, radius) {
      const cx = terrainTexObj.wxToPx(wx);
      const cy = terrainTexObj.wzToPy(wz);
      const rPx = Math.max(3, (radius / WORLD_W) * terrainTexObj.W);
      const g = terrainTexObj.ctx.createRadialGradient(cx, cy, rPx * 0.15, cx, cy, rPx);
      g.addColorStop(0, 'rgba(26, 23, 20, 0.82)');
      g.addColorStop(0.55, 'rgba(54, 47, 38, 0.58)');
      g.addColorStop(1, 'rgba(54, 47, 38, 0)');
      terrainTexObj.ctx.fillStyle = g;
      terrainTexObj.ctx.beginPath();
      terrainTexObj.ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      terrainTexObj.ctx.fill();
      terrainTexObj.tex.needsUpdate = true;
    }

    return {
      terrainMesh,
      waterMesh,
      waterTex,
      stampCrater
    };
  }

  G.Terrain = {
    WORLD_W, WORLD_H, HALF_W, HALF_H, WATER_Y,
    BRIDGES, ROADS,
    riverCenterX, riverHalfWidth,
    getGroundHeight, getWalkableHeight, getBridgeAt, isWater, getNormal,
    roadDistance, buildTerrainScene, hash2
  };
})(window.IronTheater = window.IronTheater || {});
