import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './local-three-loader.mjs';
const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { MODEL_SLOTS, MODEL_SLOT_PRESETS, resolveModelSlots, prepareTankRig, advanceTankDrive, tankMuzzle } = await import('../demo/model-slots.js');
const { resolveInfantryBones, validateInfantryBones, chooseInfantryAction } = await import('../demo/infantry-motion.js');

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 4, height: 4, close() {} });

async function load(rel) {
  const b = await fs.readFile(path.join(root, rel));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}

test('model slot presets resolve legacy, test and test-lod1 without breaking MODEL_SLOTS', () => {
  assert.equal(MODEL_SLOTS.tank.mode, 'legacy');
  assert.equal(resolveModelSlots('legacy').tank.url, './demo/assets/abrams_m1a2.glb');
  assert.equal(resolveModelSlots('test').tank.mode, 'articulated');
  assert.equal(resolveModelSlots('test').tank.url, './assets/models/test/abrams_test.glb');
  assert.equal(resolveModelSlots('test-lod1').tank.url, './assets/models/test/abrams_test_lod1.glb');
  assert.equal(resolveModelSlots('test').infantry.embeddedWeapon, 'M4A1_Carbine');
  assert.throws(() => resolveModelSlots('nonexistent'), /Unknown model preset/);
});

for (const [label, rel] of [['abrams_test.glb', 'assets/models/test/abrams_test.glb'], ['abrams_test_lod1.glb', 'assets/models/test/abrams_test_lod1.glb']]) {
  test(`${label}: articulated rig, turret yaw, gun pitch, track UV scroll and road wheels`, async () => {
    const gltf = await load(rel);
    const rig = prepareTankRig(gltf.scene, MODEL_SLOT_PRESETS.test.tank);
    assert.equal(rig.mode, 'articulated');
    assert.equal(rig.parts, 5);
    assert.equal(rig.tracks.length, 2);
    assert.ok(rig.roadWheels.length >= 14, `expected >=14 wheels, got ${rig.roadWheels.length}`);
    assert.ok(rig.trackTextures.length >= 2, `expected >=2 cloned track textures, got ${rig.trackTextures.length}`);

    const m0 = tankMuzzle(rig);
    rig.turret.rotation.y += 0.45;
    const m1 = tankMuzzle(rig);
    assert.ok(m1.origin.distanceTo(m0.origin) > 1.0, 'turret yaw must move muzzle');

    rig.gun.rotation.x -= 0.15;
    const m2 = tankMuzzle(rig);
    assert.ok(m2.origin.y > m1.origin.y + 0.3, 'gun elevation must raise muzzle');

    const off0 = rig.trackTextures[0].offset.y;
    const w0 = rig.roadWheels[0].rotation.x;
    advanceTankDrive(rig, 2.0);
    assert.ok(rig.trackTextures[0].offset.y > off0 + 0.4, 'track UV offset must scroll');
    assert.ok(rig.roadWheels[0].rotation.x > w0 + 5.0, 'road wheel must rotate');
  });
}

test('soldier_test.glb: 22 Mixamo bones, embedded M4A1_Carbine, walk and run clips', async () => {
  const gltf = await load('assets/models/test/soldier_test.glb');
  const bones = resolveInfantryBones(gltf.scene);
  assert.ok(validateInfantryBones(bones) >= 18);
  assert.ok(Object.keys(bones).length >= 22);
  const carbine = gltf.scene.getObjectByName('M4A1_Carbine');
  assert.ok(carbine, 'M4A1_Carbine must exist in soldier_test.glb');
  assert.equal(carbine.parent, bones.RightHand, 'M4A1_Carbine must be parented to RightHand');
  const walk = chooseInfantryAction(gltf.animations, 'walk');
  const run = chooseInfantryAction(gltf.animations, 'run');
  assert.ok(walk.duration > 0 && run.duration > 0);
});
