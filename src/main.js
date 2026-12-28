// src/main.js — Three.js 3D Engine, Lighting, Dynamic Shadows, Touch/Mouse Camera & Main Loop
(function(G) {
  'use strict';

  window.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('viewport');
    const T = G.Terrain;

    // WebGL Renderer with PCFSoftShadowMap & crisp tone mapping
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // Scene with warm overcast tactical daylight haze (ZERO cyan/teal!)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ca5a0);
    scene.fog = new THREE.FogExp2(0x9ca5a0, 0.00145);

    // Perspective Camera (elevated angled 3D bird's-eye)
    const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 1.5, 960);

    // Warm Daylight Tactical Sun + Soft Shadows + Hemisphere Bounce
    const hemi = new THREE.HemisphereLight(0xd2d7dc, 0x4c4639, 0.72);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.38);
    sun.position.set(110, 145, 78);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 480;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    scene.add(sun.target);

    const fill = new THREE.DirectionalLight(0xbab19f, 0.28);
    fill.position.set(-120, 65, -90);
    scene.add(fill);

    // Build 3D Terrain, River, Bridges, Towns, Forests, Objectives, Effects, Audio & Simulation
    const terrainApi = T.buildTerrainScene(scene);
    const world = G.World.createWorld(scene);
    const effects = G.Effects.createEffects(scene, terrainApi);
    const audio = G.Audio.createAudio();

    let simSpeed = 1;
    let ui = null;

    const sim = G.Sim.createSimulation(scene, world, effects, audio, (msg) => {
      if (ui) ui.setRadioMessage(msg);
    });

    // Camera state (starts with a dramatic mid-wide elevated view over Kestrel Town & the river valley)
    const cam = {
      tx: -12, tz: 4,
      targetTx: -12, targetTz: 4,
      dist: 128, targetDist: 128,
      yaw: 0.08, targetYaw: 0.08
    };

    function clampCam() {
      cam.targetTx = Math.max(-T.HALF_W + 25, Math.min(T.HALF_W - 25, cam.targetTx));
      cam.targetTz = Math.max(-T.HALF_H + 20, Math.min(T.HALF_H - 20, cam.targetTz));
      cam.targetDist = Math.max(30, Math.min(295, cam.targetDist));
    }

    function updateCamera(dt) {
      const lerp = Math.min(1, dt * 8.5);
      cam.tx += (cam.targetTx - cam.tx) * lerp;
      cam.tz += (cam.targetTz - cam.tz) * lerp;
      cam.dist += (cam.targetDist - cam.dist) * lerp;
      cam.yaw += (cam.targetYaw - cam.yaw) * lerp;

      // Dynamic pitch: lower dramatic 38° close-up, higher 54° theater overview
      const tZoom = (cam.dist - 30) / (295 - 30);
      const pitch = 0.66 + tZoom * 0.28; // radians (~38 deg to ~54 deg)
      const groundY = T.getWalkableHeight(cam.tx, cam.tz);

      const horiz = Math.cos(pitch) * cam.dist;
      const vert = Math.sin(pitch) * cam.dist;
      camera.position.set(
        cam.tx + Math.sin(cam.yaw) * horiz,
        groundY + vert,
        cam.tz + Math.cos(cam.yaw) * horiz
      );
      camera.lookAt(cam.tx, groundY + 1.5, cam.tz);

      // Keep sun shadow frustum centered on camera target & scaled to zoom for razor-sharp shadows!
      const frust = Math.max(48, Math.min(215, cam.dist * 0.9));
      sun.target.position.set(cam.tx, 0, cam.tz);
      sun.position.set(cam.tx + 115, 155, cam.tz + 82);
      sun.shadow.camera.left = -frust;
      sun.shadow.camera.right = frust;
      sun.shadow.camera.top = frust;
      sun.shadow.camera.bottom = -frust;
      sun.shadow.camera.updateProjectionMatrix();
    }

    // Wire up Commander UI
    ui = G.UI.createUI({
      onSpeed: (s) => { simSpeed = s; },
      onDoctrine: (d) => { sim.setDoctrine(d); },
      onToggleAudio: () => audio.toggle(),
      onCamAction: (act) => {
        if (act === 'zoomIn') cam.targetDist -= 36;
        else if (act === 'zoomOut') cam.targetDist += 42;
        else if (act === 'overview') { cam.targetTx = 0; cam.targetTz = 0; cam.targetDist = 268; cam.targetYaw = 0; }
        else if (act === 'town') { cam.targetTx = -10; cam.targetTz = 5; cam.targetDist = 66; cam.targetYaw = 0.24; }
        else if (act === 'rotL') cam.targetYaw -= 0.35;
        else if (act === 'rotR') cam.targetYaw += 0.35;
        clampCam();
      }
    });

    // Raycaster for tapping 3D ground, units, and objectives
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();

    function handleMapTap(clientX, clientY) {
      pointerNDC.x = (clientX / window.innerWidth) * 2 - 1;
      pointerNDC.y = -(clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      const hits = raycaster.intersectObject(terrainApi.terrainMesh);
      if (!hits.length) return;
      const pt = hits[0].point;
      const mode = ui.getOrderMode();

      if (mode === 'inspect') {
        // Check nearest unit within click tolerance
        let bestU = null, bestD = 12;
        for (const u of sim.units) {
          const d = Math.hypot(u.x - pt.x, u.z - pt.z);
          if (d < bestD) { bestD = d; bestU = u; }
        }
        if (bestU) { ui.inspectUnit(bestU); return; }

        // Check nearest objective
        let bestO = null, bestOD = 22;
        for (const o of world.objectives) {
          const d = Math.hypot(o.x - pt.x, o.z - pt.z);
          if (d < bestOD) { bestOD = d; bestO = o; }
        }
        if (bestO) { ui.inspectObjective(bestO); return; }
        ui.clearInspection();
      } else {
        sim.issueCommanderOrder(mode, pt.x, pt.z);
        // Reset back to inspect after single-shot Arty or Reserves
        if (mode === 'arty' || mode === 'reserves') ui.setOrderMode('inspect');
      }
    }

    // Unified Mouse & Multi-Touch Camera Controls (Pan, Pinch-Zoom, Right-Drag Orbit, Tap)
    const pointers = new Map();
    let dragStart = null;
    let dragged = false;
    let prevPinchDist = null;
    let prevMid = null;

    container.addEventListener('pointerdown', (e) => {
      container.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY };
        dragged = false;
      }
      prevPinchDist = null;
      prevMid = null;
    });

    container.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: prev.btn });

      if (pointers.size === 1) {
        if (dragStart && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 7) {
          dragged = true;
        }
        if (dragged) {
          if (prev.btn === 2) {
            cam.targetYaw -= dx * 0.006;
          } else {
            const panScale = cam.dist * 0.0017;
            const cosY = Math.cos(cam.yaw), sinY = Math.sin(cam.yaw);
            cam.targetTx -= (dx * cosY + dy * sinY) * panScale;
            cam.targetTz -= (-dx * sinY + dy * cosY) * panScale;
            clampCam();
          }
        }
      } else if (pointers.size === 2) {
        dragged = true;
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        if (prevPinchDist !== null) {
          cam.targetDist *= prevPinchDist / Math.max(10, dist);
          clampCam();
        }
        if (prevMid !== null) {
          const mdx = mid.x - prevMid.x, mdy = mid.y - prevMid.y;
          const panScale = cam.dist * 0.0016;
          cam.targetTx -= (mdx * Math.cos(cam.yaw) + mdy * Math.sin(cam.yaw)) * panScale;
          cam.targetTz -= (-mdx * Math.sin(cam.yaw) + mdy * Math.cos(cam.yaw)) * panScale;
          clampCam();
        }
        prevPinchDist = dist;
        prevMid = mid;
      }
    });

    container.addEventListener('pointerup', (e) => {
      const wasSingle = pointers.size === 1;
      pointers.delete(e.pointerId);
      if (wasSingle && !dragged && e.button === 0) {
        handleMapTap(e.clientX, e.clientY);
      }
      prevPinchDist = null;
      prevMid = null;
    });
    container.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); });
    container.addEventListener('contextmenu', (e) => e.preventDefault());

    container.addEventListener('wheel', (e) => {
      e.preventDefault();
      cam.targetDist += e.deltaY * 0.16;
      clampCam();
    }, { passive: false });

    // Keyboard shortcuts (WASD pan, Q/E orbit)
    const keys = {};
    window.addEventListener('keydown', (e) => { keys[e.key.toLowerCase()] = true; });
    window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Expose inspection & QA control hook
    window.IRON_THEATER = {
      setCamera: (x, z, dist, yaw) => {
        cam.tx = cam.targetTx = x;
        cam.tz = cam.targetTz = z;
        cam.dist = cam.targetDist = dist;
        if (typeof yaw === 'number') cam.yaw = cam.targetYaw = yaw;
        updateCamera(1);
        renderer.render(scene, camera);
      },
      issueOrder: (kind, x, z) => {
        sim.issueCommanderOrder(kind, x, z);
      },
      selectUnitByFaction: (fac) => {
        const u = sim.units.find(x => x.faction === fac);
        if (u) ui.inspectUnit(u);
      },
      stepSim: (seconds) => {
        const steps = Math.ceil(seconds / 0.05);
        for (let i = 0; i < steps; i++) {
          sim.step(0.05);
          effects.update(0.05, sim.getBattleTime());
          world.updateWorld(0.05, sim.getBattleTime());
        }
        ui.updateHUD(world, sim);
        renderer.render(scene, camera);
      },
      getState: () => ({
        battleTime: sim.getBattleTime(),
        unitCount: sim.units.length,
        blueUnits: sim.units.filter(u => u.faction === 'blue').length,
        redUnits: sim.units.filter(u => u.faction === 'red').length,
        objectives: world.objectives.map(o => ({ id: o.id, name: o.name, owner: o.owner, contested: o.contested })),
        buildingsTotal: world.buildings.length,
        buildingsDamaged: world.buildings.filter(b => b.state !== 'intact').length,
        trees: world.treeCount,
        stats: sim.stats
      })
    };

    // Main Render & Simulation Loop
    let lastTime = performance.now();
    let hudTimer = 0;

    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Keyboard camera pan
      const kSpd = cam.dist * 0.75 * rawDt;
      if (keys['w'] || keys['arrowup']) { cam.targetTx -= Math.sin(cam.yaw) * kSpd; cam.targetTz -= Math.cos(cam.yaw) * kSpd; clampCam(); }
      if (keys['s'] || keys['arrowdown']) { cam.targetTx += Math.sin(cam.yaw) * kSpd; cam.targetTz += Math.cos(cam.yaw) * kSpd; clampCam(); }
      if (keys['a'] || keys['arrowleft']) { cam.targetTx -= Math.cos(cam.yaw) * kSpd; cam.targetTz += Math.sin(cam.yaw) * kSpd; clampCam(); }
      if (keys['d'] || keys['arrowright']) { cam.targetTx += Math.cos(cam.yaw) * kSpd; cam.targetTz -= Math.sin(cam.yaw) * kSpd; clampCam(); }
      if (keys['q']) cam.targetYaw -= 1.2 * rawDt;
      if (keys['e']) cam.targetYaw += 1.2 * rawDt;

      // Animate river water flow gently
      terrainApi.waterTex.offset.y -= rawDt * 0.08;

      if (simSpeed > 0) {
        const subSteps = simSpeed >= 4 ? 2 : 1;
        const simDt = (rawDt * simSpeed) / subSteps;
        for (let s = 0; s < subSteps; s++) {
          sim.step(simDt);
          effects.update(simDt, sim.getBattleTime());
        }
        world.updateWorld(rawDt * simSpeed, sim.getBattleTime());
      }

      updateCamera(rawDt);

      hudTimer -= rawDt;
      if (hudTimer <= 0) {
        hudTimer = 0.25;
        ui.updateHUD(world, sim);
      }

      renderer.render(scene, camera);
    }

    updateCamera(1);
    ui.updateHUD(world, sim);
    requestAnimationFrame(animate);
  });
})(window.IronTheater = window.IronTheater || {});
