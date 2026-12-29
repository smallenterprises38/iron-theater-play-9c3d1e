import * as THREE from 'three';
import { makeRandom } from './render-quality.js';
import { terrainHeight } from './slice-layout.js';

// A seeded panoramic sky: clouds exist in angular space, not screen space.
export function makeBattleSky(profile='desktop',seed=2026){
  const width=profile==='desktop'?1024:profile==='balanced'?768:512,height=width/2;
  const rnd=makeRandom(seed+421),grid=new Float32Array(128*128);
  for(let i=0;i<grid.length;i++)grid[i]=rnd();
  const at=(x,y)=>grid[((y&127)*128)+(x&127)];
  const noise=(x,y)=>{
    const a=Math.floor(x),b=Math.floor(y);let u=x-a,v=y-b;
    u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (at(a,b)*(1-u)+at(a+1,b)*u)*(1-v)+(at(a,b+1)*(1-u)+at(a+1,b+1)*u)*v;
  };
  // Seamless 3D value-noise layers projected from sky direction; unlike the
  // old highly sheared 2D coordinates these retain rounded billow contours.
  function volume(x,y,z){
    const iy=Math.floor(y), f=y-iy, k=f*f*(3-2*f);
    const a=noise(x+iy*17.71,z+iy*31.37),b=noise(x+(iy+1)*17.71,z+(iy+1)*31.37);
    return a+(b-a)*k;
  }
  const clamp=x=>Math.max(0,Math.min(1,x)),sm=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
  const data=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++){
    const lat=(y+.5)/height*Math.PI-Math.PI/2,sy=Math.sin(lat),r=Math.cos(lat);
    for(let x=0;x<width;x++){
      const lon=(x+.5)/width*Math.PI*2-Math.PI,dx=Math.cos(lon)*r,dz=Math.sin(lon)*r;
      const t=sm(0,.72,sy);
      // Angular, horizontally stretched layered cloud deck. Vertical structure
      // intersects the actual 0-18 degree low-camera sky rather than fading
      // to uniform fog exactly at the horizon.
      const low=sm(-.055,.015,sy), band=1-sm(.20,.43,sy);
      // Multi-scale warped density produces defined scalloped cloud edges;
      // a horizontal cloud base with columns rising above it gives volume.
      const wx=volume(dx*5+13,sy*8+23,dz*5+31)-.5;
      const wz=volume(dx*5+71,sy*8+29,dz*5+14)-.5;
      const px=dx+.11*wx,pz=dz+.11*wz;
      const n0=volume(px*6+21,sy*9+13,pz*6+54);
      const n1=volume(px*14+17,sy*17+22,pz*14+42);
      const n2=volume(px*31+28,sy*35+39,pz*31+51);
      const n3=volume(px*71+9,sy*76+18,pz*71+35);
      const deck=.53*n0+.27*n1+.13*n2+.07*n3;
      const cloudBase=.045+.055*volume(dx*6+5,0,dz*6+49);
      const lowBank=sm(cloudBase-.06,cloudBase+.005,sy);
      const cloud=Math.max(sm(.49,.545,deck)*low,sm(.50,.555,deck+.035)*band*lowBank);
      const towardSun=volume((px-.035)*14+17,(sy+.036)*17+22,(pz+.035)*14+42);
      const relief=clamp(.50+(n1-towardSun)*1.25+(n2-.5)*.42);
      const heightLight=sm(cloudBase-.035,cloudBase+.19,sy);
      const shade=clamp(.13+.43*heightLight+.38*relief+.18*sm(.54,.75,deck));
      const rim=sm(.50,.57,deck)*(1-sm(.57,.67,deck))*.12*heightLight;
      const i=(y*width+x)*4;
      for(let c=0;c<3;c++){
        const sky=[113,142,159][c]*(1-t)+[76,116,146][c]*t;
        const cloudCol=[91,102,115][c]*(1-shade)+[235,234,222][c]*shade;
        data[i+c]=Math.max(0,Math.min(255,Math.round(sky*(1-cloud)+cloudCol*cloud+rim*70)));
      }
      data[i+3]=255;
    }
  }
  const tex=new THREE.DataTexture(data,width,height,THREE.RGBAFormat);
  tex.colorSpace=THREE.SRGBColorSpace;tex.mapping=THREE.EquirectangularReflectionMapping;
  tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;tex.name='Les Ormes procedural cloud panorama';
  return tex;
}

// Bounded ambient sprites, separate from the existing combat particle pool.
export function makeHorizonSmoke(scene,map,profile='desktop',seed=2026){
  const rng=makeRandom(seed+422), sites=[[9,-116],[55,-112],[126,-17]];
  const total=profile==='mobile'?16:profile==='balanced'?24:32,puffs=[];
  for(let i=0;i<sites.length;i++){
    const [x,z]=sites[i],per=Math.floor(total/3)+(i<total%3?1:0);
    for(let k=0;k<per;k++){
      const mat=new THREE.SpriteMaterial({map,color:i===1?0x34393c:0x272b2e,transparent:true,opacity:.2,depthWrite:false,fog:true});
      const sprite=new THREE.Sprite(mat);sprite.name='V43 horizon smoke';sprite.userData.effect='horizon-smoke';sprite.userData.column=i;scene.add(sprite);
      puffs.push({sprite,x,z,y:terrainHeight(x,z),phase:(k+.45)/per,offset:(rng()-.5)*2,spin:(rng()-.5)*.35,i});
    }
  }
  function update(seconds){
    for(const p of puffs){
      const t=(p.phase+seconds*.025)%1,s=7.5+13.0*t;
      p.sprite.position.set(p.x-8*t*t+p.offset,p.y+1.5+t*(36+p.i*2),p.z-t*8+p.offset);
      p.sprite.scale.set(s,s*1.65,1);
      p.sprite.material.rotation=p.spin+t*.22;
      p.sprite.material.opacity=smokeFade(t)*.31;
    }
  }
  function smokeFade(t){return Math.min(1,t*14)*Math.min(1,(1-t)*6);}
  update(0);return {count:puffs.length,columns:sites.length,update};
}
