import { registerHooks } from 'node:module';
const root = new URL('../', import.meta.url);
registerHooks({resolve(specifier, context, nextResolve) {
  if(process.env.IRON_OFFLINE_ASSEMBLY==='1'&&context.parentURL?.endsWith('/demo/demo.js')&&specifier==='three')return {url:new URL('qa/offline-renderer-stub.mjs',root).href,shortCircuit:true};
  if(process.env.IRON_OFFLINE_ASSEMBLY==='1'&&specifier==='three/addons/controls/OrbitControls.js')return {url:new URL('qa/offline-controls-stub.mjs',root).href,shortCircuit:true};
  if(specifier==='three') return {url:new URL('vendor/three/three.module.min.js',root).href,shortCircuit:true};
  if(specifier.startsWith('three/addons/')) return {url:new URL('vendor/three/'+specifier.slice(13),root).href,shortCircuit:true};
  return nextResolve(specifier,context);
}});
