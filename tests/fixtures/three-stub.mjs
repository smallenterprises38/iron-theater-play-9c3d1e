// Test double for the small Three.js subset used when constructing BattlefieldPresentation.
// Real rendering, geometry, animations, WebGL and asset loading are NOT exercised.
class Node {
  constructor() {
    this.position = { set() {}, y: 0 };
    this.rotation = { y: 0 };
    this.children = [];
  }
  add(child) { this.children.push(child); }
}
export class Group extends Node {}
export class Mesh extends Node {}
export class CylinderGeometry {}
export class PlaneGeometry {}
export class MeshStandardMaterial {
  constructor() { this.color = { setHex() {} }; }
}
export const DoubleSide = 2;
export const MathUtils = { clamp: (x, min, max) => Math.min(max, Math.max(min, x)) };
