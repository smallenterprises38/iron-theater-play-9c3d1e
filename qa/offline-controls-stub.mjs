import {Vector3} from '../vendor/three/three.module.min.js';
export class OrbitControls{
  constructor(camera){this.camera=camera;this.target=new Vector3();}
  update(){this.camera.lookAt(this.target);this.camera.updateMatrixWorld(true);}
}
