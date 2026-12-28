# Optional offline Blender render of exported V4.2 geometry.
# blender -b --python qa/render_v42_offline.py -- /absolute/path/to/scene.gltf
import bpy, math, sys
from mathutils import Vector
from pathlib import Path
src=Path(sys.argv[sys.argv.index('--')+1]);out=src.parent
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(src))
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=24
scene.cycles.use_adaptive_sampling=True
scene.cycles.use_denoising=False
scene.cycles.max_bounces=5
scene.render.resolution_x=1024
scene.render.resolution_y=640
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=False
scene.render.threads_mode='FIXED'
scene.render.threads=8
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=.52
world=bpy.data.worlds.new('European daylight');scene.world=world;world.use_nodes=True
bg=world.node_tree.nodes.get('Background')
bg.inputs[0].default_value=(.51,.64,.78,1);bg.inputs[1].default_value=.58
# Camera-only sky from the actual runtime panorama; diffuse illumination
# remains distinct from runtime HDRI for this offline inspection.
if (out/'sky-preview.png').exists():
 nodes=world.node_tree.nodes;links=world.node_tree.links
 env=nodes.new('ShaderNodeTexEnvironment');env.image=bpy.data.images.load(str(out/'sky-preview.png'))
 sky=nodes.new('ShaderNodeBackground');links.new(env.outputs['Color'],sky.inputs[0]);sky.inputs[1].default_value=.9
 path=nodes.new('ShaderNodeLightPath');mix=nodes.new('ShaderNodeMixShader')
 links.new(path.outputs['Is Camera Ray'],mix.inputs[0]);links.new(bg.outputs[0],mix.inputs[1]);links.new(sky.outputs[0],mix.inputs[2])
 links.new(mix.outputs[0],nodes.get('World Output').inputs[0])
# Same scene geometry and same camera orientations; offline lighting is distinct
# from WebGL ACES/GTAO, so don't use for live-pipeline verification.
bpy.ops.object.light_add(type='SUN',location=(-43,-27,36));sun=bpy.context.object
sun.rotation_euler=(Vector((0,0,0))-sun.location).to_track_quat('-Z','Y').to_euler()
sun.data.energy=2.75;sun.data.color=(1,.90,.72);sun.data.angle=math.radians(4)
# Preview-only analogous procedural plaster variation. This is not a port of
# the GPU weather shader; it provides an honest geometry/material approximation.
for mat in bpy.data.materials:
 if not mat.name.startswith('it-v41-weather-plaster') or not mat.use_nodes:continue
 nodes=mat.node_tree.nodes;links=mat.node_tree.links
 bsdf=next((n for n in nodes if n.type=='BSDF_PRINCIPLED'),None)
 if not bsdf:continue
 base=bsdf.inputs['Base Color'];old=base.links[0].from_socket if base.is_linked else None
 noise=nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=5.0;noise.inputs['Detail'].default_value=4.5;noise.inputs['Roughness'].default_value=.75
 coord=nodes.new('ShaderNodeTexCoord');links.new(coord.outputs['Object'],noise.inputs['Vector'])
 ramp=nodes.new('ShaderNodeValToRGB');ramp.color_ramp.elements[0].position=.15;ramp.color_ramp.elements[0].color=(.42,.34,.25,1);ramp.color_ramp.elements[1].position=.88;ramp.color_ramp.elements[1].color=(.96,.94,.88,1)
 links.new(noise.outputs['Fac'],ramp.inputs['Fac'])
 mult=nodes.new('ShaderNodeMixRGB');mult.blend_type='MULTIPLY';mult.inputs[0].default_value=.75
 if old: links.new(old,mult.inputs[1])
 else: mult.inputs[1].default_value=base.default_value
 links.new(ramp.outputs['Color'],mult.inputs[2]);links.new(mult.outputs['Color'],base)
 bump=nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.22;bump.inputs['Distance'].default_value=.035;links.new(noise.outputs['Fac'],bump.inputs['Height'])
 if bsdf.inputs['Normal'].is_linked:links.new(bsdf.inputs['Normal'].links[0].from_socket,bump.inputs['Normal'])
 links.new(bump.outputs['Normal'],bsdf.inputs['Normal'])
cam=next((x for x in scene.objects if x.type=='CAMERA'),None)
if not cam:raise RuntimeError('No camera from assembled scene')
scene.camera=cam
cam.rotation_mode='XYZ'
cam.data.lens=37
def to_blender(v):return Vector((v[0],-v[2],v[1]))
def shot(name,p,t,lens):
 cam.location=to_blender(p);cam.rotation_euler=(to_blender(t)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=lens
 scene.render.filepath=str(out/name);bpy.ops.render.render(write_still=True)
shot('iron-theater-v42-crossroads-offline.png',(-16,19,23),(2,1,-5),37)
shot('iron-theater-v42-overview-offline.png',(-39,43,45),(0,.8,-4),38)

shot('iron-theater-v42-horizon-offline.png',(3.4,2.6,8.5),(2.2,2.0,-16),32)
