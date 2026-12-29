import * as THREE from 'three';
import { makeRandom } from './render-quality.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
function rgbaTexture(w,h,name,shade){
  const data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const c=shade((x+.5)/w,(y+.5)/h);
    for(let i=0;i<4;i++)data[(y*w+x)*4+i]=Math.round(255*clamp(c[i]));
  }
  const tex=new THREE.DataTexture(data,w,h,THREE.RGBAFormat);
  tex.name=name;tex.colorSpace=THREE.SRGBColorSpace;tex.magFilter=tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;
  return tex;
}

// Original authored RGBA billows and flame shapes; transparent borders prevent
// rectangular cards. Texture coordinates use the same bottom-up convention as THREE.
export function makeBattleEffectTextures(seed=2026){
  const rng=makeRandom(seed+430),grid=Array.from({length:64*64},()=>rng());
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y),u=x-ix,v=y-iy;
    const a=(i,j)=>grid[(i&63)+64*(j&63)];
    return mix(mix(a(ix,iy),a(ix+1,iy),smooth(0,1,u)),mix(a(ix,iy+1),a(ix+1,iy+1),smooth(0,1,u)),smooth(0,1,v));
  }
  const lobes=[[0,0,.49]];
  for(let i=0;i<8;i++){const a=i*Math.PI/4;lobes.push([Math.cos(a)*(.34+rng()*.16),Math.sin(a)*(.34+rng()*.14),.27+rng()*.12]);}
  const smoke=rgbaTexture(128,128,'V43 billowed smoke',(u,v)=>{
    const x=u*2-1,y=v*2-1;
    let d=0;for(const [a,b,r] of lobes)d=Math.max(d,Math.exp(-((x-a)**2+(y-b)**2)/(r*r)));
    const n=noise(u*13,v*13)*.65+noise(u*31,v*31)*.35;
    const edge=(1-smooth(.79,.98,Math.max(Math.abs(x),Math.abs(y))));
    const alpha=smooth(.12,.52,d+(n-.5)*.24)*edge*.92;
    const shade=clamp(.65+.22*n+.12*y-.10*d);
    return [shade,shade*.985,shade*.96,alpha];
  });
  const flame=rgbaTexture(96,128,'V43 flame tongues',(u,v)=>{
    const x=(u-.5)*2;let d=0;
    for(const [offset,height,width,phase] of [[-.27,.79,.38,1.3],[.08,.97,.43,0],[.35,.61,.29,3.8]]){
      const t=v/height;if(t>1)continue;
      const center=offset*(.65+t*.65)+Math.sin(t*7+phase)*t*.16;
      const taper=width*(1-.86*t)*(.88+.12*Math.sin(t*13+phase));
      d=Math.max(d,(1-Math.abs(x-center)/Math.max(.025,taper))*smooth(1,.75,t));
    }
    const n=noise(u*17,v*19);
    const a=smooth(.04,.31,d+(n-.5)*.09)*smooth(0,.045,v);
    const hot=smooth(.25,.78,d)*(1-.66*v);
    return [1,mix(.29,.98,hot),mix(.025,.69,hot*hot),a];
  });
  const flash=rgbaTexture(128,64,'V43 directional muzzle core',(u,v)=>{
    const y=Math.abs(v-.5)*2;
    const taper=.37*(1-u)**.75+.017;
    const waves=.75+.25*Math.sin(u*31+noise(u*11,v*8)*3);
    const tongue=1-y/(taper*waves);
    const streak=Math.max(0,1-Math.abs(y-.14*Math.sin(u*9))/(.065*(1-u)+.005))*.58;
    const d=Math.max(tongue,streak)*(1-smooth(.76,.995,u))*smooth(0,.02,u);
    const a=smooth(.01,.27,d),hot=smooth(.2,.8,d);
    return [1,mix(.39,1,hot),mix(.035,.87,hot),a];
  });
  return {smoke,flame,flash};
}

export function makeRuinFire(scene,tex,profile,origin,seed=2026){
  const rng=makeRandom(seed+431),n=profile==='mobile'?6:profile==='balanced'?9:12, f=profile==='mobile'?2:3;
  const base=origin.clone(),smoke=[],flames=[];
  for(let i=0;i<n;i++){
    const mat=new THREE.SpriteMaterial({map:tex.smoke,color:[0x45433e,0x57534c,0x393b3b][i%3],transparent:true,opacity:.45,depthWrite:false,fog:true});
    const sprite=new THREE.Sprite(mat);sprite.name='V43 ruin smoke';scene.add(sprite);
    smoke.push({sprite,phase:(i+.45)/n,drift:(rng()-.5)*1.1,spin:(rng()-.5)*.6});
  }
  for(let i=0;i<f;i++){
    const mat=new THREE.SpriteMaterial({map:tex.flame,color:0xffffff,transparent:true,opacity:.92,depthWrite:false,blending:THREE.NormalBlending});
    const sprite=new THREE.Sprite(mat);sprite.name='V43 ruin flame';scene.add(sprite);
    flames.push({sprite,phase:rng()*6,x:(i-(f-1)/2)*.49,z:(rng()-.5)*.5});
  }
  function update(seconds){
    for(const p of smoke){
      const t=(p.phase+seconds*.12)%1,s=.95+4.0*t;
      p.sprite.position.set(base.x+2.7*t*t+p.drift*t,base.y+1.25+12.6*t,base.z-1.6*t+p.drift*.3);
      p.sprite.scale.set(s,s*1.12,1);p.sprite.material.rotation=p.spin+t*.25;
      p.sprite.material.opacity=smooth(0,.09,t)*(1-smooth(.70,1,t))*(.60-.19*t);
    }
    for(const p of flames){
      const h=1.12+.32*Math.sin(seconds*11+p.phase)+.18*Math.cos(seconds*21+p.phase);
      p.sprite.position.set(base.x+p.x+.05*Math.sin(seconds*8+p.phase),base.y+.24+h/2,base.z+p.z);
      p.sprite.scale.set(h*.67,h,1);p.sprite.material.opacity=.86+.12*Math.sin(seconds*13+p.phase);
    }
  }
  update(0);return {smokeCount:n,flameCount:f,update};
}

// Two fixed slots, crossed local-X cards. Origin is the actual articulated
// muzzle transform passed by the existing presentation rig.
export function makeCannonFlashPool(scene,map){
  const slots=[],axis=new THREE.Vector3(1,0,0),geo=new THREE.PlaneGeometry(1,1);
  geo.translate(.5,0,0);
  for(let i=0;i<2;i++){
    const group=new THREE.Group(),mat=new THREE.MeshBasicMaterial({map,color:0xffffff,transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending});
    for(let j=0;j<2;j++){const m=new THREE.Mesh(geo,mat);m.rotation.x=j*Math.PI/2;group.add(m);}
    group.name='V43 cannon flash';group.visible=false;scene.add(group);slots.push({group,mat,age:1});
  }
  function trigger(pos,dir){
    const s=slots.find(v=>!v.group.visible)||slots.reduce((a,b)=>a.age>b.age?a:b);
    s.age=0;s.group.position.copy(pos);s.group.quaternion.setFromUnitVectors(axis,dir.clone().normalize());
    s.group.scale.set(1.8,1.15,1.15);s.mat.opacity=1;s.group.visible=true;
  }
  function update(dt){
    for(const s of slots)if(s.group.visible){
      s.age+=dt;const t=s.age/.135;
      if(t>=1){s.group.visible=false;continue;}
      s.group.scale.set(1.8+t*1.0,1.15+t*.7,1.15+t*.7);s.mat.opacity=(1-t)**.65;
    }
  }
  return {trigger,update,get activeCount(){return slots.filter(v=>v.group.visible).length;}};
}
