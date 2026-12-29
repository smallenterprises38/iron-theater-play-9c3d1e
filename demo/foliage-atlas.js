import * as THREE from 'three';
import {makeRandom} from './render-quality.js';

// Original deterministic botanical cutouts. Each card is a spray of individual
// leaves/needles with open space, veins and varied pigment, not a painted blob.
export function makeFoliageAtlas(species,seed=2026){
  const n=256, data=new Uint8Array(n*n*4), rnd=makeRandom(seed+species*137);
  // Pigment values are sRGB, not linear irradiance. Keep the brighter poplar
  // distinct, but all four atlases within subdued late-summer European greens.
  const palettes=[[65,80,43],[77,91,53],[47,65,46],[62,76,39]];
  const base=palettes[species];
  for(let i=0;i<data.length;i+=4){data.set([...base,0],i);}
  function leaf(cx,cy,l,w,angle,tone,shape){
    const c=Math.cos(angle),s=Math.sin(angle),r=Math.ceil(l+w+2);
    for(let y=Math.max(0,Math.floor(cy-r));y<Math.min(n,cy+r);y++){
      for(let x=Math.max(0,Math.floor(cx-r));x<Math.min(n,cx+r);x++){
        const dx=x-cx,dy=y-cy,u=(dx*c+dy*s)/l,v=(-dx*s+dy*c)/w;
        const width=shape===1?Math.max(0,1-Math.abs(u)*.93):Math.sqrt(Math.max(0,1-u*u));
        const serration=shape===2?0:.055*Math.sin(u*29);
        const d=Math.min((1-Math.abs(u))*l,(width+serration-Math.abs(v))*w);
        const a=Math.max(0,Math.min(1,d+.6));if(a===0)continue;
        const i=(y*n+x)*4;
        const vein=Math.exp(-Math.abs(v)*24)*.16+Math.exp(-Math.abs(Math.sin(u*13+Math.abs(v)*5))*10)*.055;
        const light=tone*(.88+.12*u+.13*v+vein+.055*Math.sin(x*2.7+y*1.9));
        if(a*255>=data[i+3]){for(let k=0;k<3;k++)data[i+k]=Math.min(255,base[k]*light*(k===0?1+.13*(tone-.95):k===2?1+.08*(tone-.95):1));data[i+3]=Math.round(a*255);}
      }
    }
  }
  if(species===2){
    // Needle sprays angled off a tapered stem, with ragged feathered outlines.
    for(let branch=0;branch<7;branch++){
      const side=branch%2?1:-1,y=45+branch*21,x=125, len=78-branch*6;
      for(let j=0;j<20;j++){
        const t=j/20,px=x+side*t*len,py=y+t*27;
        for(const sign of [-1,1])leaf(px,py,12*(1-t*.58)+rnd()*4,1.3+rnd()*.8,side*.35+sign*1.05,.78+rnd()*.65,2);
      }
    }
    for(let j=0;j<22;j++)leaf(125,35+j*8,12,1.5,Math.PI/2+(j%2?-.68:.68),.85+rnd()*.4,2);
  }else{
    const count=species===3?8:6;
    for(let k=0;k<count;k++){
      const a=.27+k/(count-1)*2.60, length=82+rnd()*16;
      for(let j=0;j<7;j++){
        const t=.14+j*.13, px=128+Math.cos(a)*length*t,py=56+Math.sin(a)*length*t*1.55;
        const l=(species===3?9:species===1?15:19)*(1-.26*t)*(.8+rnd()*.35);
        const w=l*(species===1?.60:.49);
        for(const side of [-1,1]){
          const aa=a+side*(.66+rnd()*.46);
          leaf(px+Math.cos(aa)*l*.66,py+Math.sin(aa)*l*.66,l,w,aa,.80+rnd()*.63,species===1?1:0);
        }
      }
      leaf(128+Math.cos(a)*length,56+Math.sin(a)*length*1.55,13,7,a,1.20,species===1?1:0);
    }
  }
  const tex=new THREE.DataTexture(data,n,n,THREE.RGBAFormat);
  tex.colorSpace=THREE.SRGBColorSpace;tex.generateMipmaps=true;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter;
  tex.name=['oak-leaf-sprays','poplar-leaf-sprays','fir-needle-sprays','hedgerow-leaf-sprays'][species];tex.needsUpdate=true;return tex;
}
