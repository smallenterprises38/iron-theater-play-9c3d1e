import * as THREE from 'three';
import { getHeight } from '../simulation/terrain-math.js';
import { FIXED_STEP_SECONDS } from '../simulation/clock.js';
import { PresentationTimeline } from './timeline.js';

// The only owner of render-side unit handles, sector flags and visual events.
export class BattlefieldPresentation {
  constructor({ sim, scene, visualFactory, buildingVisuals, vfx, audio, onFeed = () => {} }) {
    this.timeline = new PresentationTimeline(sim);
    this.visualFactory = visualFactory;
    this.buildingVisuals = buildingVisuals;
    this.vfx = vfx;
    this.audio = audio;
    this.onFeed = onFeed;
    this.units = new Map();
    this.flags = new Map();
    this.flagGroup = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3833, roughness: 0.7, metalness: 0.5 });
    for (const s of sim.sectors) {
      const g = new THREE.Group();
      g.position.set(s.x, getHeight(s.x, s.z), s.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), poleMat);
      pole.position.y = 3.1;
      pole.castShadow = true;
      g.add(pole);
      const mat = new THREE.MeshStandardMaterial({ color: 0x8e8772, roughness: 0.85, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.15), mat);
      mesh.position.set(1.05, 5.4, 0);
      mesh.castShadow = true;
      g.add(mesh);
      this.flags.set(s.id, { mat, mesh, owner: null });
      this.flagGroup.add(g);
    }
    scene.add(this.flagGroup);
    this.present(1, sim.selectedUnit?.id, { snap: true });
  }

  capture(sim, events) { this.timeline.capture(sim, events); }

  // Debug/picking only; callers get a copy, not a mutable render handle.
  getUnitPose(id) {
    const record = this.units.get(id);
    return record ? { ...record.pose } : null;
  }

  _applyEvent(event, tick) {
    switch (event.type) {
      case 'shot': {
        const { pose, target } = event;
        const origin = this.visualFactory.getMuzzleWorldPosAtPose(pose);
        this.vfx.spawnMuzzleFlash(origin.x, origin.y, origin.z, event.dirX, event.dirZ, event.scale);
        this.vfx.spawnTracer(origin.x, origin.y, origin.z, target.x, target.y, target.z, event.ally, event.heavy);
        this.audio.playShot(pose.kind);
        const record = this.units.get(pose.id);
        if (record) record.lastShotTime = tick * FIXED_STEP_SECONDS;
        break;
      }
      case 'explosion':
        this.vfx.spawnExplosion(event.x, event.y, event.z, event.scale, event.crater);
        if (event.sound !== undefined) this.audio.playExplosion(event.sound);
        break;
      case 'smoke':
        this.vfx.spawnSmoke(event.x, event.y, event.z, event.scale, event.color);
        break;
      case 'wreckFire':
        this.vfx.spawnWreckFire(event.x, event.y, event.z, event.scale);
        break;
      case 'feed':
        this.onFeed(event.message, event.faction);
        break;
      default:
        console.warn('Unknown presentation event', event.type);
    }
  }

  present(alpha, selectedId, options) {
    const frame = this.timeline.present(alpha, options);
    const visibleIds = new Set(frame.units.map(p => p.id));
    for (const [id, record] of this.units) {
      if (!visibleIds.has(id)) {
        this.visualFactory.removeUnitVisual(record.renderUnit);
        this.units.delete(id);
      }
    }
    for (const pose of frame.units) {
      let record = this.units.get(pose.id);
      if (!record) {
        const renderUnit = { ...pose, vis: null };
        renderUnit.vis = this.visualFactory.createUnitVisual(renderUnit);
        record = { pose, renderUnit, lastShotTime: -Infinity };
        this.units.set(pose.id, record);
      }
      record.pose = pose;
      // This copy belongs only to the renderer, not to BattlefieldSim.
      Object.assign(record.renderUnit, pose);
    }

    // Events are delivered once, in fixed-tick order, on the presentation clock.
    // Keep existing particle integration at 20 Hz (its drag is per tick).
    for (const batch of frame.batches) {
      for (const event of batch.events) this._applyEvent(event, batch.tick);
      this.vfx.update(FIXED_STEP_SECONDS);
    }

    for (const record of this.units.values()) {
      const u = record.renderUnit;
      u.vis.recoil = Math.max(0, 1 - (frame.time - record.lastShotTime) * 3.8);
      u.vis.ring.visible = !u.dead && u.id === selectedId;
      this.visualFactory.updateUnitVisual(u, Math.min(0.25, frame.delta));
    }
    for (const sector of frame.sectors) {
      const flag = this.flags.get(sector.id);
      if (flag.owner !== sector.owner) {
        flag.owner = sector.owner;
        flag.mat.color.setHex(sector.owner === 'ally' ? 0x4f7396 : sector.owner === 'enemy' ? 0x9e4939 : 0x8e8772);
      }
      flag.mesh.rotation.y = Math.sin(frame.time * 2.6 + sector.x) * 0.22;
    }
    for (const building of frame.buildings) {
      const v = this.buildingVisuals.get(building.id);
      if (!v || v.state === building.state) continue;
      v.state = building.state;
      v.intact.visible = building.state !== 'ruined';
      v.dmgOverlay.visible = building.state === 'damaged';
      v.ruined.visible = building.state === 'ruined';
    }
    return frame.time;
  }
}
