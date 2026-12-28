import * as THREE from 'three';

// Shared soft projected contact shading. It supplements (never replaces)
// the real sun shadow; projected per-vertex onto the existing terrain height.
export function makeContactTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
    const a = Math.pow(Math.max(0, 1 - r * r), 2.4);
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.needsUpdate = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

export function createContactShadow(texture, opacity, radiusX, radiusZ, segments = 4) {
  const geometry = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const local = geometry.attributes.position.array.slice();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, color: 0x25231e, transparent: true, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }));
  mesh.frustumCulled = false; // vertices are projected in world coordinates
  mesh.renderOrder = -2; // render before smoke/tracers in the depth-tested FX pass
  return { mesh, local };
}

export function projectContactShadow(contact, x, z, yaw, heightAt) {
  const { mesh, local } = contact;
  const pos = mesh.geometry.attributes.position;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i < pos.count; i++) {
    const lx = local[i * 3], lz = local[i * 3 + 2];
    const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    pos.setXYZ(i, wx, heightAt(wx, wz) + 0.045, wz);
  }
  pos.needsUpdate = true;
}

// Body and two track/wheel contact patches follow the local road surface.
export function addVehicleContacts(scene,texture,x,z,yaw,rx,rz,heightAt,profile='desktop'){
  const c=Math.cos(yaw),s=Math.sin(yaw),strength=profile==='mobile'?.92:1;
  const specs=[[0,rx,rz,.52],[-rx*.62,rx*.36,rz*.88,.58],[rx*.62,rx*.36,rz*.88,.58]];
  return specs.map(([offset,w,l,opacity])=>{
    const contact=createContactShadow(texture,opacity*strength,w,l,6);
    projectContactShadow(contact,x+offset*c,z-offset*s,yaw,heightAt);
    scene.add(contact.mesh);return contact;
  });
}
