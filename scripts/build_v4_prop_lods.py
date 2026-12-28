"""Reproduce the two CC0-derived demo LOD assets with Blender 4.x.
blender -b --python scripts/build_v4_prop_lods.py -- /path/to/checkout
Generated meshes retain the original textures, material assignments and UVs.
"""
import bpy
import sys
from pathlib import Path
root = Path(sys.argv[sys.argv.index("--") + 1])
for source,dest,ratio in [
    ("ph_barrier.glb","v4_barrier_lod.glb",.12),
    ("ph_rock_moss.glb","v4_rock_lod.glb",.18),
]:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(root/"demo/assets"/source))
    for obj in list(bpy.context.scene.objects):
        if obj.type!="MESH":continue
        bpy.context.view_layer.objects.active=obj
        modifier=obj.modifiers.new("V4 UV-preserving geometry reduction","DECIMATE")
        modifier.decimate_type="COLLAPSE"
        modifier.ratio=ratio
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.ops.export_scene.gltf(filepath=str(root/"demo/assets"/dest),export_format="GLB",
                              export_texcoords=True,export_normals=True,export_materials="EXPORT")
