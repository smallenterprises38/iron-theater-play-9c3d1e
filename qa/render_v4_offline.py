# Optional offline Blender render of exported V4 geometry.
# blender -b --python qa/render_v4_offline.py -- /absolute/path/to/scene.gltf
import bpy, math, sys
from mathutils import Vector
from pathlib import Path
src=Path(sys.argv[sys.argv.index('--')+1]);out=src.parent
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(src))
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=20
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
scene.view_settings.exposure=.35
world=bpy.data.worlds.new('European daylight');scene.world=world;world.use_nodes=True
bg=world.node_tree.nodes.get('Background')
bg.inputs[0].default_value=(.51,.64,.78,1);bg.inputs[1].default_value=.55
# Same scene geometry and same camera orientations; offline lighting is distinct
# from WebGL ACES/GTAO, so don't use for live-pipeline verification.
bpy.ops.object.light_add(type='SUN',location=(-38,-28,45));sun=bpy.context.object
sun.rotation_euler=(Vector((0,0,0))-sun.location).to_track_quat('-Z','Y').to_euler()
sun.data.energy=2.65;sun.data.color=(1,.92,.79);sun.data.angle=math.radians(4)
cam=next((x for x in scene.objects if x.type=='CAMERA'),None)
if not cam:raise RuntimeError('No camera from assembled scene')
scene.camera=cam
cam.data.lens=37
def to_blender(v):return Vector((v[0],-v[2],v[1]))
def shot(name,p,t,lens):
 cam.location=to_blender(p);cam.rotation_euler=(to_blender(t)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=lens
 scene.render.filepath=str(out/name);bpy.ops.render.render(write_still=True)
shot('iron-theater-v4-crossroads-offline.png',(-16,19,23),(2,1,-5),37)
shot('iron-theater-v4-overview-offline.png',(-39,43,45),(0,.8,-4),38)
