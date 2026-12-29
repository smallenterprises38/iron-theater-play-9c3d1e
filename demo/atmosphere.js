import {sampleSmokePlume} from './smoke-plume.js';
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
  // Large coherent cumulus silhouettes, with a mostly shared condensation
  // level and overlapping rising lobes. They sit in panorama directions,
  // independent of the four cameras. Fine density noise erodes their edges.
  const cloudRng=makeRandom(seed+420),sectorCount=13,sectorWidth=2*Math.PI/sectorCount;
  const cloudGroups=Array.from({length:sectorCount},(_,i)=>{
    const base=.020+cloudRng()*.061, scale=.65+cloudRng()*.84;
    const center=-Math.PI+(i+.5)*sectorWidth+(cloudRng()-.5)*.22;
    const count=3+Math.floor(cloudRng()*4),middle=(count-1)/2;
    const lobes=Array.from({length:count},(_,k)=>{
      const x=(k-middle)*.071*scale+(cloudRng()-.5)*.040;
      const h=(.071+.063*cloudRng()+.065*(1-Math.abs(k-middle)/middle))*scale;
      return {x,y:base+h*.72,w:(.075+.044*cloudRng())*scale,h};
    });
    return {base,center,lobes,enabled:cloudRng()>.19};
  });
  const cumulus=(lon,sy,n2,n3)=>{
    if(sy<-.01||sy>.56)return [0,0];
    const sector=Math.floor((lon+Math.PI)/sectorWidth),edgeNoise=(n2-.5)*.25+(n3-.5)*.11;
    let remaining=1,lightSum=0,weightSum=0;
    for(let n=-1;n<=1;n++){
      const group=cloudGroups[(sector+n+sectorCount)%sectorCount];if(!group.enabled)continue;
      let dx=lon-group.center;dx-=Math.round(dx/(2*Math.PI))*2*Math.PI;
      let density=-8;
      for(const lobe of group.lobes){
        const x=(dx-lobe.x)/lobe.w,y=(sy-lobe.y)/lobe.h;
        density=Math.max(density,1-x*x-y*y);
      }
      const c=sm(-.04,.135,density+edgeNoise)*sm(group.base-.022,group.base+.008,sy);
      remaining*=1-c;lightSum+=c*sm(group.base+.005,group.base+.22,sy);weightSum+=c;
    }
    return [1-remaining,weightSum>0?lightSum/weightSum:0];
  };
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
      const n4=volume(px*113+27,sy*119+41,pz*113+91);
      const deck=.44*n0+.27*n1+.17*n2+.085*n3+.035*n4;
      const cloudBase=.025+.046*volume(dx*6+5,0,dz*6+49);
      const lowBank=sm(cloudBase-.06,cloudBase+.005,sy);
      const billow=sm(.475,.545,deck);
      const bank=sm(.50,.555,deck+.018)*band*lowBank;
      const wisps=Math.max(billow*low,bank);
      const [cumulusAlpha,cumulusHeight]=cumulus(lon,sy,n2,n3);
      const deckAlpha=wisps*(.66+.34*sm(.18,.36,sy));
      const cloud=1-(1-deckAlpha)*(1-cumulusAlpha);
      // Directional depth: shadow from a larger cloud mass as well as local
      // scallops, with a warmer rim on the sun-facing side.
      const largeSun=volume((px-.076)*6+21,(sy+.068)*9+13,(pz+.076)*6+54);
      const towardSun=volume((px-.035)*14+17,(sy+.036)*17+22,(pz+.035)*14+42);
      const relief=clamp(.45+(n0-largeSun)*1.15+(n1-towardSun)*.95+(n2-.5)*.50+(n3-.5)*.14);
      const heightLight=sm(cloudBase-.035,cloudBase+.19,sy);
      const wShade=clamp(.08+.27*heightLight+.59*relief+.15*sm(.54,.75,deck));
      const cShade=clamp(.12+.46*cumulusHeight+.39*relief+.12*sm(.45,.72,n2));
      const shade=wShade+(cShade-wShade)*cumulusAlpha;
      const rim=sm(.50,.57,deck)*(1-sm(.57,.67,deck))*.12*heightLight;
      const i=(y*width+x)*4;
      for(let c=0;c<3;c++){
        const sky=[126,149,162][c]*(1-t)+[77,112,137][c]*t;
        const cloudCol=[86,99,112][c]*(1-shade)+[239,237,229][c]*shade;
        data[i+c]=Math.max(0,Math.min(255,Math.round(sky*(1-cloud)+cloudCol*cloud+rim*48)));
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
      const t=(p.phase+seconds*.025)%1,a=sampleSmokePlume(t,p.offset,'horizon');
      p.sprite.position.set(p.x+a.x,p.y+a.y+t*(p.i*2-2),p.z+a.z);
      p.sprite.scale.set(a.width,a.width*a.aspect,1);
      p.sprite.material.rotation=p.spin*.38;
      p.sprite.material.opacity=a.opacity;
    }
  }
  update(0);return {count:puffs.length,columns:sites.length,update};
}
