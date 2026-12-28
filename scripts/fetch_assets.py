#!/usr/bin/env python3
import json, os, pathlib, subprocess, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = pathlib.Path("/workspace/games/iron-theater")
ASSETS = ROOT / "assets"
TEX_DIR = ASSETS / "textures"
MOD_DIR = ASSETS / "models"
HDRI_DIR = ASSETS / "hdri"
TMP_DIR = ROOT / ".tmp_assets"
for d in (TEX_DIR, MOD_DIR, HDRI_DIR, TMP_DIR):
    d.mkdir(parents=True, exist_ok=True)

MANIFEST = json.loads("{\"hdri\":{\"id\":\"autumn_crossing\",\"url\":\"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/autumn_crossing_1k.hdr\"},\"textures\":{\"aerial_grass_rock\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_grass_rock/aerial_grass_rock_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_grass_rock/aerial_grass_rock_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_grass_rock/aerial_grass_rock_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_grass_rock/aerial_grass_rock_arm_1k.jpg\"},\"brown_mud_leaves_01\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud_leaves_01/brown_mud_leaves_01_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud_leaves_01/brown_mud_leaves_01_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud_leaves_01/brown_mud_leaves_01_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud_leaves_01/brown_mud_leaves_01_arm_1k.jpg\"},\"brown_mud\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud/brown_mud_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud/brown_mud_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud/brown_mud_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud/brown_mud_arm_1k.jpg\"},\"aerial_rocks_02\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_rocks_02/aerial_rocks_02_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_rocks_02/aerial_rocks_02_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_rocks_02/aerial_rocks_02_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_rocks_02/aerial_rocks_02_arm_1k.jpg\"},\"cobblestone_02\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_arm_1k.jpg\"},\"brick_wall_001\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_diffuse_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_arm_1k.jpg\"},\"beige_wall_001\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/beige_wall_001/beige_wall_001_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/beige_wall_001/beige_wall_001_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/beige_wall_001/beige_wall_001_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/beige_wall_001/beige_wall_001_arm_1k.jpg\"},\"clay_roof_tiles_02\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clay_roof_tiles_02/clay_roof_tiles_02_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clay_roof_tiles_02/clay_roof_tiles_02_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clay_roof_tiles_02/clay_roof_tiles_02_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clay_roof_tiles_02/clay_roof_tiles_02_arm_1k.jpg\"},\"grey_roof_tiles_02\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grey_roof_tiles_02/grey_roof_tiles_02_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grey_roof_tiles_02/grey_roof_tiles_02_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grey_roof_tiles_02/grey_roof_tiles_02_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grey_roof_tiles_02/grey_roof_tiles_02_arm_1k.jpg\"},\"castle_wall_slates\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/castle_wall_slates/castle_wall_slates_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/castle_wall_slates/castle_wall_slates_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/castle_wall_slates/castle_wall_slates_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/castle_wall_slates/castle_wall_slates_arm_1k.jpg\"},\"green_metal_rust\":{\"diff\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/green_metal_rust/green_metal_rust_diff_1k.jpg\",\"nor\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/green_metal_rust/green_metal_rust_nor_gl_1k.jpg\",\"rough\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/green_metal_rust/green_metal_rust_rough_1k.jpg\",\"arm\":\"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/green_metal_rust/green_metal_rust_arm_1k.jpg\"}},\"models\":{\"fir_tree_01\":{\"gltf\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/fir_tree_01/fir_tree_01_1k.gltf\",\"include\":{\"textures/fir_tree_01_bark_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_bark_nor_gl_1k.jpg\",\"textures/fir_tree_01_bark_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_bark_diff_1k.jpg\",\"textures/fir_tree_01_bark_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_bark_arm_1k.jpg\",\"textures/fir_tree_01_trunk_a_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_a_nor_gl_1k.jpg\",\"textures/fir_tree_01_trunk_a_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_a_diff_1k.jpg\",\"textures/fir_tree_01_trunk_a_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_a_arm_1k.jpg\",\"textures/fir_tree_01_twig_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_twig_nor_gl_1k.jpg\",\"textures/fir_tree_01_twig_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_twig_diff_1k.jpg\",\"textures/fir_tree_01_twig_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_twig_arm_1k.jpg\",\"textures/fir_tree_01_trunk_b_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_b_nor_gl_1k.jpg\",\"textures/fir_tree_01_trunk_b_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_b_diff_1k.jpg\",\"textures/fir_tree_01_trunk_b_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fir_tree_01/fir_tree_01_trunk_b_arm_1k.jpg\",\"fir_tree_01.bin\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/fir_tree_01/fir_tree_01.bin\"}},\"pine_tree_01\":{\"gltf\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/pine_tree_01/pine_tree_01_1k.gltf\",\"include\":{\"textures/pine_tree_01_bark_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_bark_nor_gl_1k.jpg\",\"textures/pine_tree_01_bark_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_bark_diff_1k.jpg\",\"textures/pine_tree_01_bark_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_bark_arm_1k.jpg\",\"textures/pine_tree_01_trunk_a_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_a_nor_gl_1k.jpg\",\"textures/pine_tree_01_trunk_a_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_a_diff_1k.jpg\",\"textures/pine_tree_01_trunk_a_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_a_arm_1k.jpg\",\"textures/pine_tree_01_twig_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_twig_nor_gl_1k.jpg\",\"textures/pine_tree_01_twig_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_twig_diff_1k.jpg\",\"textures/pine_tree_01_twig_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_twig_arm_1k.jpg\",\"textures/pine_tree_01_trunk_b_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_b_nor_gl_1k.jpg\",\"textures/pine_tree_01_trunk_b_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_b_diff_1k.jpg\",\"textures/pine_tree_01_trunk_b_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/pine_tree_01/pine_tree_01_trunk_b_arm_1k.jpg\",\"pine_tree_01.bin\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/pine_tree_01/pine_tree_01.bin\"}},\"shrub_01\":{\"gltf\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/shrub_01/shrub_01_1k.gltf\",\"include\":{\"textures/shrub_01_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/shrub_01/shrub_01_nor_gl_1k.jpg\",\"shrub_01.bin\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/4k/shrub_01/shrub_01.bin\",\"textures/shrub_01_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/shrub_01/shrub_01_arm_1k.jpg\",\"textures/shrub_01_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/shrub_01/shrub_01_diff_1k.jpg\"}},\"boulder_01\":{\"gltf\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/boulder_01/boulder_01_1k.gltf\",\"include\":{\"textures/boulder_01_arm_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/boulder_01/boulder_01_arm_1k.jpg\",\"textures/boulder_01_diff_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/boulder_01/boulder_01_diff_1k.jpg\",\"boulder_01.bin\":\"https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/boulder_01/boulder_01.bin\",\"textures/boulder_01_nor_gl_1k.jpg\":\"https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/boulder_01/boulder_01_nor_gl_1k.jpg\"}}}}")

def dl(url, dest):
    dest = pathlib.Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 100:
        return str(dest)
    req = urllib.request.Request(url, headers={"User-Agent": "IronTheaterAssetPipeline/2.0"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
        f.write(r.read())
    return str(dest)

tasks = []
# 1. HDRI
hdri_url = MANIFEST["hdri"]["url"]
tasks.append((hdri_url, HDRI_DIR / "environment.hdr"))

# 2. Textures (download 1k jpg, then optimize to 512px/1024px jpg)
for tid, urls in MANIFEST["textures"].items():
    for kind in ("diff", "nor", "arm"):
        u = urls.get(kind)
        if u:
            tasks.append((u, TMP_DIR / "tex" / f"{tid}_{kind}.jpg"))

# 3. Poly Haven 3D models (gltf + includes)
for mid, info in MANIFEST["models"].items():
    mdir = TMP_DIR / "models" / mid
    gurl = info["gltf"]
    tasks.append((gurl, mdir / pathlib.Path(gurl).name))
    for rel, u in info["include"].items():
        tasks.append((u, mdir / rel))

print(f"Downloading {len(tasks)} Poly Haven files in parallel...")
with ThreadPoolExecutor(max_workers=10) as ex:
    futs = [ex.submit(dl, u, d) for u, d in tasks]
    for f in futs:
        f.result()
print("Downloads complete!")

# Optimize textures: 512x512 for arm/nor, 512x512 or 1024x1024 for diff (sharp & fast on mobile)
for tid, urls in MANIFEST["textures"].items():
    for kind in ("diff", "nor", "arm"):
        src = TMP_DIR / "tex" / f"{tid}_{kind}.jpg"
        if not src.exists():
            continue
        dst = TEX_DIR / f"{tid}_{kind}.jpg"
        im = Image.open(src).convert("RGB")
        size = 1024 if (kind == "diff" and tid in ("aerial_grass_rock", "brick_wall_001", "cobblestone_02")) else 512
        if im.width > size:
            im = im.resize((size, size), Image.Resampling.LANCZOS)
        im.save(dst, "JPEG", quality=82, optimize=True)

# Pack Poly Haven GLTFs into optimized GLBs via gltf-transform
for mid, info in MANIFEST["models"].items():
    mdir = TMP_DIR / "models" / mid
    gfile = mdir / pathlib.Path(info["gltf"]).name
    out_glb = MOD_DIR / f"{mid}.glb"
    cmd = ["gltf-transform", "resize", str(gfile), str(out_glb), "--width", "512", "--height", "512"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"WARN {mid}: {r.stderr[:200]}")
    else:
        # Also convert embedded textures to webp or jpeg? Keep jpeg/png resized to 512 for max Safari compatibility
        print(f"Packed {out_glb.name}: {out_glb.stat().st_size // 1024} KB")

# Optimize soldier_raw.glb and ground_vehicle_raw.glb
for src_name, dst_name, sz in [
    ("soldier_raw.glb", "soldier.glb", 512),
    ("ground_vehicle_raw.glb", "recon_mrap.glb", 1024),
]:
    src = MOD_DIR / src_name
    dst = MOD_DIR / dst_name
    if src.exists():
        r = subprocess.run(["gltf-transform", "resize", str(src), str(dst), "--width", str(sz), "--height", str(sz)], capture_output=True, text=True)
        print(f"Optimized {dst_name}: {dst.stat().st_size // 1024} KB (rc={r.returncode})")
        src.unlink(missing_ok=True)

print("ALL POLY HAVEN & BASE MODELS READY!")
