// Assembly-only stub. This is intentionally NOT a WebGL renderer. All scene,
// material, geometry, animation and GLTF classes remain real r170 classes.
export * from '../vendor/three/three.module.min.js';
import { Vector2 } from '../vendor/three/three.module.min.js';
export class WebGLRenderer {
  constructor(){this.domElement={style:{},addEventListener(){},removeEventListener(){}};this.shadowMap={};
    this.extensions={has:()=>false};this.capabilities={maxTextureSize:8192,getMaxAnisotropy:()=>16};
    this.info={autoReset:true,render:{calls:0,triangles:0},memory:{textures:0},reset(){}};
    this.autoClear=true;this.width=1280;this.height=720;this.pr=1;
  }
  setPixelRatio(p){this.pr=p;}setSize(w,h){this.width=w;this.height=h;}
  getDrawingBufferSize(v=new Vector2()){return v.set(Math.floor(this.width*this.pr),Math.floor(this.height*this.pr));}
  render(){}
}
export class PMREMGenerator{
  constructor(){}fromEquirectangular(tex){return {texture:tex};}dispose(){}
}
