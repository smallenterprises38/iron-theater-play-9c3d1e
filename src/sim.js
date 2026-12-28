// src/sim.js — Autonomous Living War Simulation, Unit Tactical AI, Bridge Pathing & Operational Theater AI
(function(G) {
  'use strict';

  function createSimulation(scene, world, effects, audio, onLog) {
    const T = G.Terrain;
    const U3D = G.Units3D;
    const units = [];
    let nextId = 1;
    let battleTime = 0;
    let doctrine = 'balanced'; // aggressive | balanced | defensive

    const stats = {
      blueKills: 0,
      redKills: 0,
      blueLogistics: 60,
      redLogistics: 60,
      shotsFired: 0,
      artillerySalvos: 0,
      ordersIssued: 0
    };

    // Active player Commander tactical orders
    const playerOrders = []; // { id, kind, x, z, radius, timer }

    function logEvent(msg) {
      if (onLog) onLog(msg);
    }

    function spawnUnit(faction, type, x, z) {
      const def = U3D.UNIT_DEFS[type];
      const clampedX = Math.max(-T.HALF_W + 10, Math.min(T.HALF_W - 10, x));
      const clampedZ = Math.max(-T.HALF_H + 10, Math.min(T.HALF_H - 10, z));
      const unit = {
        id: nextId++,
        faction,
        type,
        name: def.name,
        short: def.short,
        category: def.category,
        x: clampedX,
        z: clampedZ,
        heading: faction === 'blue' ? Math.PI / 2 : -Math.PI / 2,
        turretHeading: faction === 'blue' ? Math.PI / 2 : -Math.PI / 2,
        hp: def.hp,
        maxHp: def.hp,
        morale: 100,
        suppression: 0,
        ammo: 100,
        curSpeed: 0,
        reloadTimer: Math.random() * 0.8,
        recoil: 0,
        dustTimer: 0,
        kills: 0,
        state: 'ADVANCE', // PATROL | SCOUT | ADVANCE | ENGAGE | TAKE_COVER | FLANK | SUPPRESSED | RETREAT | REGROUP | ARTY_FIRE
        inCover: false,
        coverBonus: 0,
        target: null,
        moveGoal: null,
        waypoint: null,
        orderTag: null,
        orderTimer: 0,
        flankSide: Math.random() < 0.5 ? -1 : 1,
        aiTimer: Math.random() * 0.4,
        selected: false,
        dead: false
      };
      unit.vis = U3D.createUnitVisual(unit, scene);
      U3D.updateUnitVisual(unit, 0.016, 0);
      units.push(unit);
      return unit;
    }

    // Deploy initial living war across all 3 theater lanes (NO idle units — action starts immediately!)
    function deployInitialArmies() {
      // Blue Coalition initial theater deployment (22 formations)
      const blueSetup = [
        // Central Kestrel Town & Viaduct engagement
        ['infantry', -34, 2], ['infantry', -28, 12], ['at_team', -38, -6],
        ['mbt', -48, 5], ['ifv', -42, -3], ['recon', -18, 2],
        // Northern Pine Ridge -> Iron Bridge lane
        ['infantry', -78, -74], ['infantry', -44, -80], ['at_team', -62, -78],
        ['mbt', -58, -82], ['ifv', -72, -70], ['recon', -28, -82],
        // Southern Supply Depot -> East Crossing lane
        ['infantry', -78, 68], ['infantry', -46, 80], ['mbt', -60, 76],
        ['ifv', -74, 78], ['recon', -30, 82],
        // Rear Artillery & Reserves
        ['spg', -138, -28], ['spg', -136, 32],
        ['mbt', -126, 0], ['ifv', -118, -16], ['infantry', -112, 16]
      ];
      for (const s of blueSetup) spawnUnit('blue', s[0], s[1], s[2]);

      // Red Syndicate initial theater deployment (22 formations)
      const redSetup = [
        // Central Kestrel Viaduct East approach
        ['infantry', 18, 4], ['infantry', 34, 12], ['at_team', 38, -6],
        ['mbt', 44, 5], ['ifv', 36, -3], ['recon', 14, 3],
        // Northern Crossroads Alpha -> Iron Bridge lane
        ['infantry', 56, -58], ['infantry', 36, -80], ['at_team', 50, -76],
        ['mbt', 58, -74], ['ifv', 46, -68], ['recon', 26, -82],
        // Southern Hill 204 -> East Crossing lane
        ['infantry', 68, 72], ['infantry', 42, 82], ['mbt', 58, 78],
        ['ifv', 52, 68], ['recon', 26, 84],
        // Rear Artillery & Reserves
        ['spg', 138, -30], ['spg', 136, 34],
        ['mbt', 126, 0], ['ifv', 118, 18], ['infantry', 112, -16]
      ];
      for (const s of redSetup) spawnUnit('red', s[0], s[1], s[2]);
    }

    // Bridge-aware waypoint selector so units crossing the river always use one of the 3 bridges
    function computeBridgeWaypoint(ux, uz, gx, gz) {
      const rU = T.riverCenterX(uz);
      const rG = T.riverCenterX(gz);
      const sideU = ux < rU ? -1 : 1;
      const sideG = gx < rG ? -1 : 1;
      if (sideU === sideG) return { x: gx, z: gz };

      // Find nearest bridge to midpoint
      let best = T.BRIDGES[1];
      let bestScore = Infinity;
      for (let i = 0; i < T.BRIDGES.length; i++) {
        const b = T.BRIDGES[i];
        const d = Math.hypot(ux - b.x, uz - b.z) + Math.hypot(gx - b.x, gz - b.z);
        if (d < bestScore) { bestScore = d; best = b; }
      }
      // If we haven't reached bridge approach on our side yet, aim for bridge center
      if (Math.hypot(ux - best.x, uz - best.z) > 12) {
        return { x: best.x, z: best.z };
      }
      // Cross straight across the bridge exit
      return { x: best.x + sideG * 22, z: best.z };
    }

    // Find nearest cover spot for infantry near (x, z)
    function findNearestCover(x, z, maxDist) {
      let best = null, bestD = maxDist;
      for (let i = 0; i < world.coverSpots.length; i++) {
        const c = world.coverSpots[i];
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < bestD) { bestD = d; best = c; }
      }
      return best;
    }

    // Choose autonomous operational objective for a unit without a direct Commander order
    function pickOperationalObjective(u) {
      const isBlue = u.faction === 'blue';
      const objs = world.objectives;
      let best = null;
      let bestScore = -Infinity;

      for (let i = 0; i < objs.length; i++) {
        const o = objs[i];
        if (o.kind === 'hq' && o.owner === u.faction) continue;
        const d = Math.hypot(o.x - u.x, o.z - u.z);
        let score = -d * 0.45 + o.supply * 18;

        if (o.owner !== u.faction) {
          score += o.owner === 'neutral' ? 68 : 54;
          if (isBlue && doctrine === 'aggressive') score += 32;
          if (isBlue && doctrine === 'defensive') score -= 35;
        } else {
          if (o.contested) score += 85; // Rush to reinforce contested friendly objectives!
          else if (isBlue && doctrine === 'defensive') score += 45;
          else score += 10;
        }
        // Slight lane preference so units spread naturally across north, center, south
        score -= Math.abs(o.z - u.z) * 0.35;
        if (u.type === 'spg') {
          // Artillery prefers staying behind friendly frontline objectives
          if (o.owner === u.faction) score += 60;
          else score -= 90;
        }
        if (score > bestScore) { bestScore = score; best = o; }
      }
      if (!best) return { x: 0, z: 0 };
      const ang = (u.id * 2.39996) % (Math.PI * 2);
      const spread = u.type === 'spg' ? 24 : 11;
      return {
        x: best.x + Math.cos(ang) * spread + (u.type === 'spg' ? (isBlue ? -28 : 28) : 0),
        z: best.z + Math.sin(ang) * spread
      };
    }

    // Apply damage with armor penetration, directional frontal armor & cover mitigation
    function applyDamage(target, rawDmg, ap, attackerX, attackerZ, isSplash) {
      if (target.dead) return;
      const def = U3D.UNIT_DEFS[target.type];
      let dmg = rawDmg;

      // Armor calculation for vehicles
      if (def.armor > 0 && !isSplash) {
        // Check if hit from front arc (strongest armor on tanks!)
        const toAtk = Math.atan2(attackerX - target.x, attackerZ - target.z);
        let diff = Math.abs(toAtk - target.heading);
        while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
        const effArmor = diff < 0.7 ? def.armor * 1.15 : def.armor * 0.58; // Flanking hurts tanks!
        const penRatio = Math.max(0.18, Math.min(1.15, (ap + 0.15) / (effArmor + 0.2)));
        dmg *= penRatio;
      }

      // Cover & elevation defense for infantry
      if (target.category === 'infantry' && target.inCover) {
        dmg *= (1 - target.coverBonus * 0.65);
      }

      target.hp -= dmg;
      target.suppression = Math.min(100, target.suppression + dmg * (target.category === 'infantry' ? 1.1 : 0.4));
      target.morale = Math.max(0, target.morale - dmg * 0.48);

      if (target.hp <= 0) {
        target.hp = 0;
        target.dead = true;
        if (target.faction === 'blue') stats.redKills++;
        else stats.blueKills++;

        const ty = T.getWalkableHeight(target.x, target.z);
        if (target.category !== 'infantry') {
          effects.spawnExplosion(target.x, ty, target.z, target.type === 'mbt' ? 1.55 : 1.2);
          if (audio) audio.playExplosion(1.0);
          const wreckMesh = U3D.makeWreck(target);
          if (wreckMesh) effects.addWreck(wreckMesh, target.x, ty, target.z);
        } else {
          effects.spawnExplosion(target.x, ty, target.z, 0.55);
          scene.remove(target.vis.root);
        }
      }
    }

    // Fire weapon from attacker -> target or ground coordinates
    function fireWeapon(u, tx, tz, targetUnit) {
      const def = U3D.UNIT_DEFS[u.type];
      const uy = T.getWalkableHeight(u.x, u.z);
      const ty = T.getWalkableHeight(tx, tz);
      const muzzleY = uy + (u.category === 'infantry' ? 1.35 : 2.35);
      const dirX = Math.sin(u.turretHeading);
      const dirZ = Math.cos(u.turretHeading);
      const mx = u.x + dirX * (u.category === 'infantry' ? 1.1 : 3.4);
      const mz = u.z + dirZ * (u.category === 'infantry' ? 1.1 : 3.4);

      u.recoil = 1.0;
      stats.shotsFired++;

      if (u.vis && u.vis.soldiers) {
        for (const s of u.vis.soldiers) if (s.alive) s.recoil = 1.0;
      }

      const kind = u.type === 'spg' ? 'arty' :
                   u.type === 'mbt' ? 'tank' :
                   u.type === 'at_team' ? 'at' :
                   u.type === 'ifv' ? 'autocannon' : 'rifle';

      const scatter = kind === 'arty' ? 10.5 : (u.suppression > 50 ? 3.8 : 1.4);
      const aimX = tx + (Math.random() - 0.5) * scatter;
      const aimZ = tz + (Math.random() - 0.5) * scatter;

      effects.spawnMuzzleFlash(mx, muzzleY, mz, dirX, dirZ, kind === 'tank' || kind === 'arty' ? 1.3 : 0.6);
      if (audio) audio.playShot(kind);

      effects.spawnProjectile({
        kind,
        faction: u.faction,
        x: mx, y: muzzleY, z: mz,
        tx: aimX, ty: ty + 0.8, tz: aimZ,
        onImpact: (ix, iy, iz) => {
          if (kind === 'arty' || kind === 'tank' || kind === 'at') {
            effects.spawnExplosion(ix, iy, iz, kind === 'arty' ? 1.65 : kind === 'tank' ? 1.1 : 0.9);
            if (audio && kind === 'arty') audio.playExplosion(1.1);
            // Damage nearby buildings!
            const blastR = kind === 'arty' ? 14 : 6.5;
            for (let b = 0; b < world.buildings.length; b++) {
              const bld = world.buildings[b];
              if (Math.hypot(bld.x - ix, bld.z - iz) < bld.radius + blastR) {
                world.damageBuilding(bld, kind === 'arty' ? 58 : 34);
              }
            }
            // Splash damage for artillery
            if (kind === 'arty') {
              for (let j = 0; j < units.length; j++) {
                const other = units[j];
                if (other.dead) continue;
                const d = Math.hypot(other.x - ix, other.z - iz);
                if (d < 15) {
                  const falloff = 1 - d / 15;
                  applyDamage(other, def.dmg * falloff * 1.15, def.ap, u.x, u.z, true);
                  if (other.dead && other.faction !== u.faction) u.kills++;
                }
              }
              return;
            }
          }
          if (targetUnit && !targetUnit.dead) {
            const missDist = Math.hypot(targetUnit.x - ix, targetUnit.z - iz);
            if (missDist < 8.5) {
              applyDamage(targetUnit, def.dmg, def.ap, u.x, u.z, false);
              if (targetUnit.dead) u.kills++;
            }
          }
        }
      });
    }

    // Issue Player Commander Order (Assault, Defend, Recon, Arty Strike, Reserves, Retreat)
    function issueCommanderOrder(kind, wx, wz) {
      stats.ordersIssued++;
      if (audio) audio.playRadioClick();

      if (kind === 'arty') {
        stats.artillerySalvos++;
        effects.addOrderVisual('arty', wx, wz);
        let fired = 0;
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u.dead && u.faction === 'blue' && u.type === 'spg') {
            u.state = 'ARTY_FIRE';
            u.turretHeading = Math.atan2(wx - u.x, wz - u.z);
            // Fire a 3-round staggered barrage!
            for (let s = 0; s < 3; s++) {
              setTimeout(() => {
                if (!u.dead) fireWeapon(u, wx + (Math.random() - 0.5) * 14, wz + (Math.random() - 0.5) * 14, null);
              }, s * 420);
            }
            fired++;
          }
        }
        // Off-map heavy battery fallback if SPGs are busy/destroyed
        if (fired === 0) {
          for (let s = 0; s < 4; s++) {
            setTimeout(() => {
              const tx = wx + (Math.random() - 0.5) * 18;
              const tz = wz + (Math.random() - 0.5) * 18;
              effects.spawnProjectile({
                kind: 'arty', faction: 'blue',
                x: -195, y: 18, z: tz * 0.4,
                tx, ty: T.getWalkableHeight(tx, tz) + 0.5, tz,
                onImpact: (ix, iy, iz) => {
                  effects.spawnExplosion(ix, iy, iz, 1.7);
                  for (const bld of world.buildings) {
                    if (Math.hypot(bld.x - ix, bld.z - iz) < bld.radius + 14) world.damageBuilding(bld, 65);
                  }
                  for (const other of units) {
                    if (!other.dead && Math.hypot(other.x - ix, other.z - iz) < 16) {
                      applyDamage(other, 55, 0.8, -195, 0, true);
                    }
                  }
                }
              });
            }, s * 360);
          }
        }
        logEvent('Fire Mission: 155mm artillery salvo inbound on sector (' + Math.round(wx) + ', ' + Math.round(wz) + ')');
        return;
      }

      if (kind === 'reserves') {
        effects.addOrderVisual('assault', wx, wz, -168, 0);
        const squadTypes = ['mbt', 'ifv', 'infantry'];
        for (let i = 0; i < squadTypes.length; i++) {
          const nu = spawnUnit('blue', squadTypes[i], -168 + (Math.random() - 0.5) * 14, (i - 1) * 11);
          nu.moveGoal = { x: wx + (i - 1) * 9, z: wz + (Math.random() - 0.5) * 8 };
          nu.orderTag = 'assault';
          nu.orderTimer = 40;
          nu.state = 'ADVANCE';
        }
        logEvent('Reserves Committed: Armored Spearhead deploying from West HQ');
        return;
      }

      // Assign nearest available Blue formations to execute Assault / Defend / Recon / Retreat
      const candidates = units
        .filter(u => !u.dead && u.faction === 'blue' && u.type !== 'spg')
        .sort((a, b) => Math.hypot(a.x - wx, a.z - wz) - Math.hypot(b.x - wx, b.z - wz));

      const count = kind === 'recon' ? 3 : kind === 'retreat' ? 5 : 6;
      let assigned = 0;
      let avgX = 0, avgZ = 0;

      for (let i = 0; i < candidates.length && assigned < count; i++) {
        const u = candidates[i];
        if (kind === 'recon' && u.type !== 'recon' && u.type !== 'infantry' && assigned > 0) continue;
        const ang = (assigned / count) * Math.PI * 2;
        const r = kind === 'defend' ? 12 : 9;
        if (kind === 'retreat') {
          u.moveGoal = { x: Math.max(-165, u.x - 48), z: u.z * 0.7 };
          u.state = 'RETREAT';
          u.orderTag = 'retreat';
          u.orderTimer = 18;
        } else {
          u.moveGoal = { x: wx + Math.cos(ang) * r, z: wz + Math.sin(ang) * r };
          u.orderTag = kind;
          u.orderTimer = 36;
          u.state = kind === 'recon' ? 'SCOUT' : 'ADVANCE';
        }
        avgX += u.x; avgZ += u.z;
        assigned++;
      }

      if (assigned > 0) {
        effects.addOrderVisual(kind, wx, wz, avgX / assigned, avgZ / assigned);
        const label = kind === 'assault' ? 'Assault Order' : kind === 'defend' ? 'Defensive Line' : kind === 'recon' ? 'Recon Patrol' : 'Tactical Fallback';
        logEvent(label + ': ' + assigned + ' Blue formations responding');
      }
    }

    // Main simulation step
    function step(dt) {
      battleTime += dt;

      // Update Objective Capture & Logistics Generation
      let blueSupply = 2, redSupply = 2;
      for (let i = 0; i < world.objectives.length; i++) {
        const o = world.objectives[i];
        let bluePow = 0, redPow = 0;
        for (let j = 0; j < units.length; j++) {
          const u = units[j];
          if (u.dead) continue;
          if (Math.hypot(u.x - o.x, u.z - o.z) <= o.radius + 4) {
            const pow = U3D.UNIT_DEFS[u.type].capPower;
            if (u.faction === 'blue') bluePow += pow;
            else redPow += pow;
          }
        }
        o.contested = bluePow > 0 && redPow > 0;
        if (bluePow > redPow) {
          o.capture = Math.min(100, o.capture + (bluePow - redPow) * dt * 4.5);
        } else if (redPow > bluePow) {
          o.capture = Math.max(-100, o.capture - (redPow - bluePow) * dt * 4.5);
        }
        const prevOwner = o.owner;
        if (o.capture >= 65) o.owner = 'blue';
        else if (o.capture <= -65) o.owner = 'red';
        else if (Math.abs(o.capture) < 20) o.owner = 'neutral';

        if (prevOwner !== o.owner && o.owner !== 'neutral') {
          logEvent(o.name + ' captured by ' + (o.owner === 'blue' ? 'Blue Coalition' : 'Red Syndicate'));
        }
        if (o.owner === 'blue') blueSupply += o.supply;
        if (o.owner === 'red') redSupply += o.supply;
      }

      // Organic Continuous Reinforcement (NO artificial wave timers!)
      stats.blueLogistics += blueSupply * dt * 0.65;
      stats.redLogistics += redSupply * dt * 0.65;
      const blueCount = units.filter(u => !u.dead && u.faction === 'blue').length;
      const redCount = units.filter(u => !u.dead && u.faction === 'red').length;
      const pool = ['infantry', 'infantry', 'at_team', 'recon', 'ifv', 'mbt', 'spg'];

      if (blueCount < 25 && stats.blueLogistics >= 46) {
        const pick = pool[Math.floor(Math.random() * pool.length)];
        const cost = U3D.UNIT_DEFS[pick].cost;
        if (stats.blueLogistics >= cost) {
          stats.blueLogistics -= cost;
          spawnUnit('blue', pick, -168 + (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 44);
        }
      }
      if (redCount < 25 && stats.redLogistics >= 46) {
        const pick = pool[Math.floor(Math.random() * pool.length)];
        const cost = U3D.UNIT_DEFS[pick].cost;
        if (stats.redLogistics >= cost) {
          stats.redLogistics -= cost;
          spawnUnit('red', pick, 168 + (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 44);
        }
      }

      // Update Every Autonomous Formation
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.dead) continue;
        const def = U3D.UNIT_DEFS[u.type];

        // Passive recovery
        u.suppression = Math.max(0, u.suppression - dt * 11);
        if (u.state === 'REGROUP' || u.suppression < 15) {
          u.morale = Math.min(100, u.morale + dt * 4.5);
        }
        if (u.orderTimer > 0) {
          u.orderTimer -= dt;
          if (u.orderTimer <= 0) u.orderTag = null;
        }
        u.reloadTimer = Math.max(0, u.reloadTimer - dt);

        // Check cover status
        const inForest = world.isInForest(u.x, u.z);
        const nearCov = findNearestCover(u.x, u.z, 5.5);
        u.inCover = u.category === 'infantry' && (inForest || !!nearCov);
        u.coverBonus = nearCov ? nearCov.cover : (inForest ? 0.5 : 0);

        // Periodic Autonomous Tactical Decision
        u.aiTimer -= dt;
        if (u.aiTimer <= 0) {
          u.aiTimer = 0.32 + Math.random() * 0.25;

          // 1. Scan for best enemy target in vision/range (shared recon network!)
          let bestEnemy = null;
          let bestEnemyScore = -Infinity;
          const elevBonus = T.getWalkableHeight(u.x, u.z) > 8 ? 14 : 0;
          const effRange = def.range + elevBonus;

          for (let j = 0; j < units.length; j++) {
            const e = units[j];
            if (e.dead || e.faction === u.faction) continue;
            const d = Math.hypot(e.x - u.x, e.z - u.z);
            if (u.type === 'spg') {
              if (d < def.minRange || d > effRange) continue;
            } else {
              if (d > Math.max(def.vision + elevBonus, effRange + 12)) continue;
            }
            let sc = -d;
            if (u.type === 'at_team' && e.category === 'vehicle') sc += 60;
            if (u.type === 'mbt' && e.category === 'vehicle') sc += 30;
            if (e.inCover && e.category === 'infantry') sc -= 12;
            if (sc > bestEnemyScore) { bestEnemyScore = sc; bestEnemy = e; }
          }
          u.target = bestEnemy;

          // 2. State machine transitions
          if ((u.hp < u.maxHp * 0.28 || u.morale < 22) && u.state !== 'RETREAT') {
            u.state = 'RETREAT';
            const homeX = u.faction === 'blue' ? -156 : 156;
            u.moveGoal = { x: homeX, z: u.z * 0.65 };
          } else if (u.state === 'RETREAT') {
            const homeX = u.faction === 'blue' ? -156 : 156;
            if (Math.abs(u.x - homeX) < 34 || u.morale > 68) {
              u.state = 'REGROUP';
            }
          } else if (u.state === 'REGROUP') {
            u.hp = Math.min(u.maxHp, u.hp + 8);
            if (u.morale > 75 && u.hp > u.maxHp * 0.55) {
              u.state = 'ADVANCE';
              u.moveGoal = pickOperationalObjective(u);
            }
          } else if (u.suppression > 68 && u.category === 'infantry') {
            u.state = 'SUPPRESSED';
          } else if (u.type === 'spg') {
            if (u.target && Math.hypot(u.target.x - u.x, u.target.z - u.z) <= effRange) {
              u.state = 'ARTY_FIRE';
            } else {
              u.state = 'ADVANCE';
              if (!u.moveGoal) u.moveGoal = pickOperationalObjective(u);
            }
          } else if (u.target) {
            const dToE = Math.hypot(u.target.x - u.x, u.target.z - u.z);
            if (u.type === 'recon' && dToE < 26 && u.target.type === 'mbt') {
              // Recon cars pull back when outgunned by MBTs!
              u.state = 'RETREAT';
              u.moveGoal = { x: u.x - (u.target.x - u.x) * 1.1, z: u.z - (u.target.z - u.z) * 1.1 };
            } else if (dToE <= effRange) {
              // Infantry seeks nearby cover when engaging
              if (u.category === 'infantry' && !u.inCover) {
                const cov = findNearestCover(u.x, u.z, 22);
                if (cov) {
                  u.state = 'TAKE_COVER';
                  u.moveGoal = { x: cov.x, z: cov.z };
                } else {
                  u.state = 'ENGAGE';
                }
              } else if ((u.type === 'mbt' || u.type === 'ifv') && u.target.type === 'mbt' && dToE > 24 && Math.random() < 0.28) {
                // Tanks & IFVs maneuver laterally to flank!
                u.state = 'FLANK';
                const ang = Math.atan2(u.target.z - u.z, u.target.x - u.x) + u.flankSide * 0.95;
                u.moveGoal = { x: u.x + Math.cos(ang) * 20, z: u.z + Math.sin(ang) * 20 };
              } else {
                u.state = 'ENGAGE';
              }
            } else {
              u.state = u.orderTag === 'recon' ? 'SCOUT' : 'ADVANCE';
              if (!u.moveGoal) u.moveGoal = pickOperationalObjective(u);
            }
          } else {
            // No immediate enemy: execute Commander order or autonomous objective advance/patrol
            if (!u.moveGoal || Math.hypot(u.moveGoal.x - u.x, u.moveGoal.z - u.z) < 9) {
              u.moveGoal = pickOperationalObjective(u);
              u.state = u.type === 'recon' ? 'SCOUT' : 'ADVANCE';
            }
          }
        }

        // 3. Movement & Steering (Bridge-aware, water-avoiding, smooth turning)
        let wantMove = false;
        if (u.moveGoal && u.state !== 'SUPPRESSED' && u.state !== 'ARTY_FIRE' && u.state !== 'ENGAGE') {
          wantMove = true;
        } else if (u.moveGoal && u.state === 'ENGAGE' && u.orderTag === 'assault') {
          // Pressing assault forward while firing
          if (Math.hypot(u.moveGoal.x - u.x, u.moveGoal.z - u.z) > 14) wantMove = true;
        }

        if (wantMove && u.moveGoal) {
          const wp = computeBridgeWaypoint(u.x, u.z, u.moveGoal.x, u.moveGoal.z);
          const dx = wp.x - u.x, dz = wp.z - u.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 2.2) {
            const desiredYaw = Math.atan2(dx, dz);
            let diff = desiredYaw - u.heading;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const turnRate = u.category === 'infantry' ? 6.5 : 2.6;
            u.heading += Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));

            // Road speed bonus for vehicles
            const onRoad = T.roadDistance(u.x, u.z) < 6.5;
            const spdMult = (onRoad && u.category !== 'infantry') ? 1.28 : (u.state === 'RETREAT' ? 1.15 : 1.0);
            const targetSpd = def.speed * spdMult * (Math.abs(diff) > 1.2 ? 0.35 : 1.0);
            u.curSpeed += (targetSpd - u.curSpeed) * Math.min(1, dt * 4.5);

            const nx = u.x + Math.sin(u.heading) * u.curSpeed * dt;
            const nz = u.z + Math.cos(u.heading) * u.curSpeed * dt;
            if (!T.isWater(nx, nz) && Math.abs(nx) < T.HALF_W - 6 && Math.abs(nz) < T.HALF_H - 6) {
              u.x = nx;
              u.z = nz;
            } else {
              // Nudge along riverbank toward nearest bridge
              u.heading += 0.6 * dt;
            }

            // Kick up dust behind moving vehicles
            if (u.category !== 'infantry' && u.curSpeed > 4) {
              u.dustTimer -= dt;
              if (u.dustTimer <= 0) {
                u.dustTimer = 0.24;
                effects.spawnDust(u.x - Math.sin(u.heading) * 2.5, T.getWalkableHeight(u.x, u.z), u.z - Math.cos(u.heading) * 2.5);
              }
            }
          } else {
            u.curSpeed *= 0.8;
            if (u.state === 'TAKE_COVER') u.state = 'ENGAGE';
          }
        } else {
          u.curSpeed *= Math.max(0, 1 - dt * 6);
        }

        // Gentle unit separation so formations don't stack on top of each other
        for (let j = i + 1; j < units.length; j++) {
          const o = units[j];
          if (o.dead) continue;
          const dx = u.x - o.x, dz = u.z - o.z;
          const d = Math.hypot(dx, dz);
          const minSep = (u.category === 'infantry' && o.category === 'infantry') ? 5.2 : 7.0;
          if (d > 0.01 && d < minSep) {
            const push = (minSep - d) * 1.4 * dt;
            const px = (dx / d) * push, pz = (dz / d) * push;
            if (!T.isWater(u.x + px, u.z + pz)) { u.x += px; u.z += pz; }
            if (!T.isWater(o.x - px, o.z - pz)) { o.x -= px; o.z -= pz; }
          }
        }

        // 4. Turret Tracking & Firing
        if (u.target && !u.target.dead && u.state !== 'SUPPRESSED') {
          const d = Math.hypot(u.target.x - u.x, u.target.z - u.z);
          const desiredTurret = Math.atan2(u.target.x - u.x, u.target.z - u.z);
          let tDiff = desiredTurret - u.turretHeading;
          while (tDiff > Math.PI) tDiff -= Math.PI * 2;
          while (tDiff < -Math.PI) tDiff += Math.PI * 2;
          const tTurn = u.category === 'infantry' ? 8.0 : 3.2;
          u.turretHeading += Math.max(-tTurn * dt, Math.min(tTurn * dt, tDiff));

          const elevBonus = T.getWalkableHeight(u.x, u.z) > 8 ? 14 : 0;
          if (d <= def.range + elevBonus && (!def.minRange || d >= def.minRange) && Math.abs(tDiff) < 0.28 && u.reloadTimer <= 0) {
            u.reloadTimer = def.reload * (0.85 + Math.random() * 0.3);
            fireWeapon(u, u.target.x, u.target.z, u.target);
          }
        } else {
          // Align turret with hull when not engaging
          let tDiff = u.heading - u.turretHeading;
          while (tDiff > Math.PI) tDiff -= Math.PI * 2;
          while (tDiff < -Math.PI) tDiff += Math.PI * 2;
          u.turretHeading += tDiff * Math.min(1, dt * 3);
        }

        // Update 3D model animation
        U3D.updateUnitVisual(u, dt, battleTime);
      }

      // Prune dead units from active array
      for (let i = units.length - 1; i >= 0; i--) {
        if (units[i].dead) units.splice(i, 1);
      }
    }

    deployInitialArmies();

    return {
      units,
      stats,
      getBattleTime: () => battleTime,
      getDoctrine: () => doctrine,
      setDoctrine: (d) => { doctrine = d; logEvent('Theater Doctrine set to ' + d.toUpperCase()); },
      issueCommanderOrder,
      step
    };
  }

  G.Sim = { createSimulation };
})(window.IronTheater = window.IronTheater || {});
