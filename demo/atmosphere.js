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
  const clamp=x=>Math.max(0,Math.min(1,x)),sm=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
  const data=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++){
    const lat=(y+.5)/height*Math.PI-Math.PI/2,sy=Math.sin(lat),r=Math.cos(lat);
    for(let x=0;x<width;x++){
      const lon=(x+.5)/width*Math.PI*2-Math.PI,dx=Math.cos(lon)*r,dz=Math.sin(lon)*r;
      const t=sm(0,.84,sy), cloudFade=sm(-.035,.035,sy);
      const qx=dx/(Math.max(0,sy)+.24)*3.2+32,qz=dz/(Math.max(0,sy)+.24)*3.2+51;
      const n=noise(qx,qz)*.56+noise(qx*2.15+11,qz*2.15)*.27+noise(qx*4.7,qz*4.7+9)*.12+noise(qx*9.5+2,qz*9.5)*.05;
      const bank=noise(dx*8.6+22,dz*8.6+19)*.62+noise(dx*19+15,dz*19+48)*.26+noise(dx*42,dz*42)*.12;
      const horizon=(1-sm(.08,.27,sy))*sm(-.045,.012,sy);
      const cloud=Math.max(sm(.37,.64,n)*cloudFade,sm(.27,.67,bank)*horizon);
      const billow=n*(1-horizon)+bank*horizon;
      const highlight=sm(.39,.73,billow),sundir=clamp(dx*-.69+sy*.58+dz*.43),glow=Math.pow(sundir,9)*.17;
      const i=(y*width+x)*4;
      for(let c=0;c<3;c++){
        const sky=[170,183,187][c]*(1-t)+[95,133,158][c]*t;
        const shade=[98,113,126][c]*(1-highlight)+[229,229,218][c]*highlight;
        data[i+c]=Math.min(255,Math.round(sky*(1-cloud)+shade*cloud+glow*[69,51,25][c]));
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
  const rng=makeRandom(seed+422), sites=[[-15,-87],[39,-102],[95,-27]];
  const total=profile==='mobile'?16:profile==='balanced'?24:32,puffs=[];
  for(let i=0;i<sites.length;i++){
    const [x,z]=sites[i],per=Math.floor(total/3)+(i<total%3?1:0);
    for(let k=0;k<per;k++){
      const mat=new THREE.SpriteMaterial({map,color:i===1?0x656764:0x505456,transparent:true,opacity:.2,depthWrite:false,fog:true});
      const sprite=new THREE.Sprite(mat);sprite.name='V43 horizon smoke';scene.add(sprite);
      puffs.push({sprite,x,z,y:terrainHeight(x,z),phase:(k+.45)/per,offset:(rng()-.5)*2,spin:(rng()-.5)*.35,i});
    }
  }
  function update(seconds){
    for(const p of puffs){
      const t=(p.phase+seconds*.028)%1,s=3.0+8.8*t;
      p.sprite.position.set(p.x+t*t*12+p.offset,p.y+2+t*(33+p.i*3),p.z-t*5+p.offset);
      p.sprite.scale.set(s,s*1.36,1);
      p.sprite.material.rotation=p.spin+t*.22;
      p.sprite.material.opacity=smokeFade(t)*.32;
    }
  }
  function smokeFade(t){return Math.min(1,t*9)*Math.min(1,(1-t)*4);}
  update(0);return {count:puffs.length,columns:sites.length,update};
}
