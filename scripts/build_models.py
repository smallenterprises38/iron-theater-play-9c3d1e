#!/usr/bin/env python3
"""
Build high-detail, realistic, UV-mapped PBR military vehicle, weapon, tree,
and VFX sprite assets for Iron Theater v2.0.
Uses real Poly Haven photographic PBR textures + trimesh/numpy geometry.
All models oriented facing +Z, grounded at Y=0, real-world meter scale.
"""
import math
import pathlib
import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter

ROOT = pathlib.Path("/workspace/games/iron-theater")
MOD_DIR = ROOT / "assets" / "models"
TEX_DIR = ROOT / "assets" / "textures"
MOD_DIR.mkdir(parents=True, exist_ok=True)
TEX_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Helpers: triplanar/box UV mapping + PBR material creation
# ---------------------------------------------------------------------------
def box_uv(mesh: trimesh.Trimesh, scale: float = 0.35) -> trimesh.Trimesh:
    """Assign clean box-projected UVs based on face normals so PBR textures wrap cleanly."""
    # Unweld slightly per-face or compute per-vertex normals for smooth/box UVs
    verts = mesh.vertices
    norms = mesh.vertex_normals
    ax = np.abs(norms)
    uv = np.zeros((len(verts), 2), dtype=np.float32)
    # X-dominant
    mx = (ax[:, 0] >= ax[:, 1]) & (ax[:, 0] >= ax[:, 2])
    uv[mx, 0] = verts[mx, 2] * scale
    uv[mx, 1] = verts[mx, 1] * scale
    # Y-dominant
    my = (~mx) & (ax[:, 1] >= ax[:, 2])
    uv[my, 0] = verts[my, 0] * scale
    uv[my, 1] = verts[my, 2] * scale
    # Z-dominant
    mz = (~mx) & (~my)
    uv[mz, 0] = verts[mz, 0] * scale
    uv[mz, 1] = verts[mz, 1] * scale
    mesh.visual = trimesh.visual.TextureVisuals(uv=uv)
    return mesh

def make_prism(profile_yz, width_x, x_offset=0.0):
    """Extrude a 2D (y, z) polygon along X centered at x_offset."""
    from shapely.geometry import Polygon
    poly = Polygon([(z, y) for (y, z) in profile_yz])
    m = trimesh.creation.extrude_polygon(poly, width_x)
    # extrude_polygon puts polygon in XY and extrudes along +Z from 0..width_x.
    # Map: old X (our z) -> Z, old Y (our y) -> Y, old Z (extrude) -> X centered
    v = m.vertices.copy()
    new_v = np.column_stack([v[:, 2] - width_x * 0.5 + x_offset, v[:, 1], v[:, 0]])
    m.vertices = new_v
    m.fix_normals()
    return m

def make_prism_no_shapely(profile_yz, width_x, x_offset=0.0):
    """Pure numpy convex/fan extrusion of a 2D (y, z) CCW polygon along X (no shapely needed)."""
    pts = np.asarray(profile_yz, dtype=np.float64)
    n = len(pts)
    x0 = x_offset - width_x * 0.5
    x1 = x_offset + width_x * 0.5
    # Center point for caps
    cy, cz = pts.mean(axis=0)
    verts = []
    # Side ring 0 (x0): 0..n-1, ring 1 (x1): n..2n-1, cap0 center: 2n, cap1 center: 2n+1
    for y, z in pts:
        verts.append([x0, y, z])
    for y, z in pts:
        verts.append([x1, y, z])
    verts.append([x0, cy, cz])
    verts.append([x1, cy, cz])
    faces = []
    c0, c1 = 2 * n, 2 * n + 1
    for i in range(n):
        j = (i + 1) % n
        # Side quad
        faces.append([i, j, n + j])
        faces.append([i, n + j, n + i])
        # Caps
        faces.append([c0, j, i])
        faces.append([c1, n + i, n + j])
    m = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=True)
    m.fix_normals()
    return m

def box(sx, sy, sz, pos=(0, 0, 0), rot=(0, 0, 0)):
    m = trimesh.creation.box(extents=[sx, sy, sz])
    if any(rot):
        T = trimesh.transformations.euler_matrix(rot[0], rot[1], rot[2])
        m.apply_transform(T)
    m.apply_translation(pos)
    return m

def cyl(r, h, sections=16, pos=(0, 0, 0), axis='y'):
    m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
    if axis == 'x':
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
    elif axis == 'z':
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    elif axis == 'y':
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        # trimesh cylinder is along Z by default
        m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    m.apply_translation(pos)
    return m

def cyl_z(r, h, sections=16, pos=(0, 0, 0), tilt_x=0.0):
    m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
    if tilt_x:
        m.apply_transform(trimesh.transformations.rotation_matrix(tilt_x, [1, 0, 0]))
    m.apply_translation(pos)
    return m

def cyl_x(r, h, sections=18, pos=(0, 0, 0)):
    m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
    m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
    m.apply_translation(pos)
    return m

def cyl_y(r, h, sections=18, pos=(0, 0, 0)):
    m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
    m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    m.apply_translation(pos)
    return m

# ---------------------------------------------------------------------------
# Load / synthesize realistic weathered PBR textures for vehicles
# ---------------------------------------------------------------------------
def build_vehicle_textures():
    """Build weathered olive armor PBR albedo + normal + roughness from Poly Haven green_metal_rust."""
    src_diff = Image.open(TEX_DIR / "green_metal_rust_diff.jpg").convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
    src_nor = Image.open(TEX_DIR / "green_metal_rust_nor.jpg").convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
    src_arm = Image.open(TEX_DIR / "green_metal_rust_arm.jpg").convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)

    # Neutral weathered military steel/paint base (so Three.js material.color can tint NATO olive vs Russet/Charcoal cleanly!)
    arr = np.asarray(src_diff, dtype=np.float32) / 255.0
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    # Keep subtle rust/dirt grit while lifting midtones to neutral ~0.72 so tinting works cleanly
    neutral = np.stack([
        np.clip(lum * 0.72 + arr[:, :, 0] * 0.28 + 0.18, 0.28, 0.92),
        np.clip(lum * 0.74 + arr[:, :, 1] * 0.26 + 0.18, 0.28, 0.92),
        np.clip(lum * 0.76 + arr[:, :, 2] * 0.24 + 0.16, 0.26, 0.90),
    ], axis=-1)
    # Add subtle welded armor panel seams & rivets
    armor_img = Image.fromarray((neutral * 255).astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(armor_img)
    for y in (128, 256, 384):
        draw.line([(0, y), (511, y)], fill=(95, 95, 90), width=2)
    for x in (128, 256, 384):
        draw.line([(x, 0), (x, 511)], fill=(100, 100, 95), width=2)
    armor_img = armor_img.filter(ImageFilter.GaussianBlur(radius=0.4))

    # Track pad texture (dark rubber/steel links with mud)
    trk = np.full((256, 256, 3), 46, dtype=np.uint8)
    trk_img = Image.fromarray(trk, "RGB")
    td = ImageDraw.Draw(trk_img)
    rng = np.random.default_rng(42)
    for y in range(0, 256, 16):
        td.rectangle([0, y + 2, 255, y + 12], fill=(66, 62, 56))
        td.rectangle([20, y + 4, 112, y + 10], fill=(42, 40, 38))
        td.rectangle([144, y + 4, 236, y + 10], fill=(42, 40, 38))
        td.line([(0, y), (255, y)], fill=(25, 24, 22), width=2)
    noise = rng.integers(-12, 13, (256, 256, 3))
    trk_arr = np.clip(np.asarray(trk_img, dtype=np.int16) + noise, 15, 130).astype(np.uint8)
    trk_img = Image.fromarray(trk_arr, "RGB")

    # Dark gunmetal / stowage texture
    gun_arr = np.clip(neutral * 0.42 * 255, 24, 115).astype(np.uint8)
    gun_img = Image.fromarray(gun_arr, "RGB")

    return armor_img, src_nor, src_arm, trk_img, gun_img

ARMOR_DIFF, ARMOR_NOR, ARMOR_ARM, TRACK_DIFF, GUN_DIFF = build_vehicle_textures()

def make_pbr_mat(name, base_img, metallic=0.22, roughness=0.72, normal_img=None, mr_img=None, base_color=None):
    kw = dict(name=name, metallicFactor=metallic, roughnessFactor=roughness)
    if base_img is not None:
        kw["baseColorTexture"] = base_img
    if base_color is not None:
        kw["baseColorFactor"] = base_color
    if normal_img is not None:
        kw["normalTexture"] = normal_img
    if mr_img is not None:
        kw["metallicRoughnessTexture"] = mr_img
    return trimesh.visual.material.PBRMaterial(**kw)

MAT_ARMOR = make_pbr_mat("ArmorMat", ARMOR_DIFF, metallic=0.25, roughness=0.68, normal_img=ARMOR_NOR)
MAT_TRACK = make_pbr_mat("TrackMat", TRACK_DIFF, metallic=0.30, roughness=0.86)
MAT_GUNMETAL = make_pbr_mat("GunmetalMat", GUN_DIFF, metallic=0.58, roughness=0.48, normal_img=ARMOR_NOR)
MAT_RUBBER = make_pbr_mat("RubberMat", None, metallic=0.05, roughness=0.92, base_color=[40, 39, 37, 255])
MAT_OPTICS = make_pbr_mat("OpticsMat", None, metallic=0.85, roughness=0.14, base_color=[52, 64, 58, 255])
MAT_STOWAGE = make_pbr_mat("StowageMat", None, metallic=0.08, roughness=0.88, base_color=[110, 98, 76, 255])

def export_parts(parts_by_mat, out_path):
    """Merge meshes per material, assign box UVs, and export a clean GLB."""
    scene = trimesh.Scene()
    for idx, (mat_name, mat, meshes, uv_scale) in enumerate(parts_by_mat):
        if not meshes:
            continue
        merged = trimesh.util.concatenate(meshes)
        merged = box_uv(merged, scale=uv_scale)
        merged.visual.material = mat
        scene.add_geometry(merged, node_name=mat_name, geom_name=mat_name)
    scene.export(str(out_path))
    print(f"Exported {out_path.name}: {out_path.stat().st_size // 1024} KB, tris={sum(len(g.faces) for g in scene.geometry.values())}")

def add_tracked_running_gear(armor_m, track_m, rubber_m, gun_m, *,
                             half_x=1.42, track_w=0.62, num_wheels=7,
                             z_front=2.55, z_rear=-2.55, wheel_r=0.35, y_wheel=0.39):
    """Build realistic left+right road wheels (hubs + rubber tires), sprockets, idlers, return rollers, and track belt."""
    for side in (-1, 1):
        cx = side * half_x
        # Continuous track loop: bottom run, top run, front & rear angled runs
        track_len = z_front - z_rear
        track_m.append(box(track_w, 0.08, track_len + 0.25, (cx, 0.04, 0.0)))
        track_m.append(box(track_w, 0.08, track_len + 0.95, (cx, y_wheel + wheel_r + 0.34, 0.05)))
        # Front angled track climb to idler
        track_m.append(box(track_w, 0.08, 0.95, (cx, 0.42, z_front + 0.38), rot=(-0.68, 0, 0)))
        # Rear angled track climb to drive sprocket
        track_m.append(box(track_w, 0.08, 0.88, (cx, 0.42, z_rear - 0.34), rot=(0.72, 0, 0)))
        # Inner track guide wall (prevents seeing through gap)
        track_m.append(box(0.14, 0.62, track_len + 0.4, (cx - side * 0.24, 0.46, 0.0)))

        # Road wheels (dual-rim steel wheel + black rubber tire + hubcap)
        zs = np.linspace(z_rear + 0.15, z_front - 0.15, num_wheels)
        for z in zs:
            rubber_m.append(cyl_x(wheel_r, track_w * 0.84, 16, (cx, y_wheel, z)))
            armor_m.append(cyl_x(wheel_r * 0.72, track_w * 0.88, 14, (cx, y_wheel, z)))
            gun_m.append(cyl_x(wheel_r * 0.26, track_w * 0.96, 10, (cx, y_wheel, z)))
            # Torsion bar suspension arm
            gun_m.append(box(0.18, 0.11, 0.26, (cx - side * 0.28, y_wheel + 0.14, z - 0.1)))

        # Front idler wheel (elevated)
        rubber_m.append(cyl_x(wheel_r * 0.86, track_w * 0.86, 16, (cx, y_wheel + 0.38, z_front + 0.66)))
        armor_m.append(cyl_x(wheel_r * 0.58, track_w * 0.92, 12, (cx, y_wheel + 0.38, z_front + 0.66)))

        # Rear toothed drive sprocket (elevated)
        gun_m.append(cyl_x(wheel_r * 0.90, track_w * 0.90, 14, (cx, y_wheel + 0.38, z_rear - 0.60)))
        armor_m.append(cyl_x(wheel_r * 0.55, track_w * 0.98, 10, (cx, y_wheel + 0.38, z_rear - 0.60)))

        # Return rollers
        for rz in np.linspace(z_rear + 0.6, z_front - 0.6, 3):
            gun_m.append(cyl_x(0.13, track_w * 0.72, 10, (cx, y_wheel + wheel_r + 0.22, rz)))

# ---------------------------------------------------------------------------
# 1. MAIN BATTLE TANK (Leopard 2A6 / M1A2 hybrid)
# ---------------------------------------------------------------------------
def build_mbt():
    armor, track, rubber, gun, optics, stow = [], [], [], [], [], []
    add_tracked_running_gear(armor, track, rubber, gun, half_x=1.42, track_w=0.64, num_wheels=7, z_front=2.55, z_rear=-2.55, wheel_r=0.35, y_wheel=0.39)

    # Main sloped composite hull (profile in Y, Z)
    hull_profile = [
        (0.46, -3.55), (0.46, 2.75), (0.96, 3.62), (1.36, 2.55),
        (1.42, -1.65), (1.48, -3.45), (0.92, -3.65)
    ]
    armor.append(make_prism_no_shapely(hull_profile, 2.28))

    # Upper fenders & mudguards
    for side in (-1, 1):
        cx = side * 1.44
        armor.append(box(0.68, 0.10, 7.05, (cx, 1.18, 0.05)))
        # Angled front mudguard
        armor.append(box(0.66, 0.08, 0.62, (cx, 1.02, 3.65), rot=(0.45, 0, 0)))
        # Heavy composite side armor skirts (8 segmented panels with slight gaps!)
        for k in range(8):
            pz = -2.85 + k * 0.84
            h_skirt = 0.62 if k >= 5 else 0.48
            armor.append(box(0.11, h_skirt, 0.79, (side * 1.81, 1.18 - h_skirt * 0.5, pz)))
            # Front 3 panels get ERA reactive armor blocks
            if k >= 5:
                armor.append(box(0.08, 0.36, 0.32, (side * 1.89, 0.94, pz - 0.18)))
                armor.append(box(0.08, 0.36, 0.32, (side * 1.89, 0.94, pz + 0.18)))
        # Front headlight & brush guard
        gun.append(box(0.22, 0.16, 0.22, (side * 1.38, 1.30, 3.35)))
        optics.append(box(0.16, 0.10, 0.04, (side * 1.38, 1.30, 3.47)))
        # Tow shackles front & rear
        gun.append(box(0.12, 0.14, 0.26, (side * 0.78, 0.86, 3.62)))
        gun.append(box(0.12, 0.14, 0.22, (side * 0.78, 0.88, -3.65)))

    # Driver hatch & 3 periscopes on front glacis
    armor.append(box(0.68, 0.09, 0.56, (0.48, 1.42, 2.15)))
    for px in (0.28, 0.48, 0.68):
        optics.append(box(0.12, 0.08, 0.12, (px, 1.46, 2.46)))

    # Rear engine deck louvered radiator grilles & exhausts
    for gx in (-0.56, 0.56):
        gun.append(box(0.92, 0.07, 1.35, (gx, 1.49, -2.42)))
        for gz in np.linspace(-3.0, -1.85, 8):
            armor.append(box(0.86, 0.09, 0.05, (gx, 1.50, gz)))
    gun.append(box(1.75, 0.34, 0.18, (0, 1.18, -3.60)))
    # Rear stowage fuel/toolbox
    stow.append(box(0.54, 0.34, 0.65, (-1.38, 1.40, -2.95)))
    stow.append(box(0.54, 0.34, 0.65, (1.38, 1.40, -2.95)))

    # Turret ring collar
    gun.append(cyl_y(1.08, 0.14, 24, (0, 1.46, 0.25)))

    export_parts([
        ("Armor", MAT_ARMOR, armor, 0.32),
        ("Track", MAT_TRACK, track, 0.75),
        ("Rubber", MAT_RUBBER, rubber, 0.5),
        ("Gunmetal", MAT_GUNMETAL, gun, 0.45),
        ("Optics", MAT_OPTICS, optics, 1.0),
        ("Stowage", MAT_STOWAGE, stow, 0.5),
    ], MOD_DIR / "mbt_hull.glb")

    # --- MBT TURRET (centered at pivot 0, 1.48, 0.25 -> shift so pivot is 0,0,0 in local space!) ---
    ta, tg, to, ts = [], [], [], []
    # Main turret body (sloped Leopard 2A6 / M1A2 silhouette)
    turret_prof = [
        (0.0, -2.25), (0.0, 1.55), (0.48, 2.15), (0.84, 1.35),
        (0.88, -1.95), (0.42, -2.35)
    ]
    ta.append(make_prism_no_shapely(turret_prof, 2.38))
    # Composite wedge cheek armor (left & right angled arrowheads)
    for side in (-1, 1):
        ta.append(box(0.86, 0.66, 1.25, (side * 0.84, 0.42, 1.58), rot=(0, -side * 0.34, 0)))
        ta.append(box(0.28, 0.64, 2.65, (side * 1.28, 0.44, -0.35), rot=(0, 0, -side * 0.18)))
        # 4-tube smoke grenade discharger pods on turret cheeks
        for s_i in range(4):
            tg.append(cyl_z(0.048, 0.28, 8, (side * 1.36, 0.54 + (s_i % 2) * 0.10, 0.78 + s_i * 0.08), tilt_x=-0.42))
        # Side bustle stowage racks
        tg.append(box(0.26, 0.42, 1.65, (side * 1.42, 0.48, -1.35)))
        ts.append(box(0.20, 0.30, 0.52, (side * 1.42, 0.48, -1.15)))
        ts.append(box(0.20, 0.32, 0.56, (side * 1.42, 0.48, -1.78)))

    # Rear bustle ammo rack + tarp roll + whip antennas
    tg.append(box(2.15, 0.46, 0.68, (0, 0.54, -2.42)))
    ts.append(cyl_x(0.18, 1.85, 12, (0, 0.62, -2.45)))
    tg.append(cyl_y(0.018, 2.1, 6, (-1.05, 1.85, -1.85)))
    tg.append(cyl_y(0.018, 1.75, 6, (1.05, 1.68, -1.85)))

    # Armored gun mantlet + 120mm L/55 smoothbore main gun
    ta.append(box(0.76, 0.56, 0.78, (0, 0.46, 1.98)))
    tg.append(cyl_z(0.115, 1.85, 16, (0, 0.48, 2.95)))     # Breech/thermal sleeve rear
    tg.append(cyl_z(0.165, 0.72, 16, (0, 0.48, 4.05)))     # Bore evacuator (fume extractor)
    tg.append(cyl_z(0.088, 2.65, 16, (0, 0.48, 5.55)))     # Forward smoothbore barrel
    tg.append(cyl_z(0.105, 0.24, 14, (0, 0.48, 6.82)))     # Muzzle collar + MRS sensor
    tg.append(box(0.04, 0.14, 0.06, (0, 0.60, 6.82)))      # Muzzle reference sensor

    # Commander panoramic CITV thermal sight + cupola + hatch
    ta.append(cyl_y(0.42, 0.16, 16, (0.58, 0.94, -0.32)))
    to.append(cyl_y(0.18, 0.28, 12, (0.72, 1.02, 0.48)))
    ta.append(cyl_y(0.22, 0.08, 12, (0.72, 1.18, 0.48)))
    # Gunner primary thermal sight doghouse
    ta.append(box(0.42, 0.34, 0.52, (-0.64, 0.96, 0.92)))
    to.append(box(0.32, 0.22, 0.06, (-0.64, 0.96, 1.19)))
    # Loader hatch + pintle-mounted .50 cal HMG
    ta.append(cyl_y(0.36, 0.12, 14, (-0.56, 0.92, -0.45)))
    tg.append(cyl_y(0.04, 0.34, 8, (-0.42, 1.06, -0.10)))
    tg.append(box(0.14, 0.16, 0.58, (-0.42, 1.24, 0.08)))
    tg.append(cyl_z(0.028, 0.72, 8, (-0.42, 1.26, 0.65)))
    ts.append(box(0.18, 0.16, 0.22, (-0.28, 1.20, 0.02)))  # Ammo box

    export_parts([
        ("Armor", MAT_ARMOR, ta, 0.35),
        ("Gunmetal", MAT_GUNMETAL, tg, 0.5),
        ("Optics", MAT_OPTICS, to, 1.0),
        ("Stowage", MAT_STOWAGE, ts, 0.5),
    ], MOD_DIR / "mbt_turret.glb")

# ---------------------------------------------------------------------------
# 2. INFANTRY FIGHTING VEHICLE (M2 Bradley / CV90)
# ---------------------------------------------------------------------------
def build_ifv():
    armor, track, rubber, gun, optics, stow = [], [], [], [], [], []
    add_tracked_running_gear(armor, track, rubber, gun, half_x=1.24, track_w=0.52, num_wheels=6, z_front=2.12, z_rear=-2.15, wheel_r=0.31, y_wheel=0.35)

    hull_prof = [
        (0.42, -2.95), (0.42, 2.28), (0.98, 3.05), (1.42, 2.12),
        (1.68, 0.78), (1.72, -2.88), (0.85, -3.02)
    ]
    armor.append(make_prism_no_shapely(hull_prof, 2.12))

    for side in (-1, 1):
        cx = side * 1.26
        armor.append(box(0.56, 0.09, 5.85, (cx, 1.08, 0.0)))
        for k in range(6):
            pz = -2.2 + k * 0.88
            armor.append(box(0.10, 0.50, 0.84, (side * 1.58, 0.86, pz)))
            if k >= 2:
                armor.append(box(0.08, 0.32, 0.36, (side * 1.65, 1.32, pz)))
        gun.append(box(0.20, 0.14, 0.20, (side * 1.18, 1.20, 2.72)))
        optics.append(box(0.14, 0.09, 0.04, (side * 1.18, 1.20, 2.83)))

    # Driver cupola + periscopes + rear infantry ramp door
    armor.append(box(0.64, 0.22, 0.62, (-0.54, 1.56, 1.48)))
    optics.append(box(0.48, 0.12, 0.08, (-0.54, 1.58, 1.81)))
    gun.append(box(1.56, 1.08, 0.12, (0, 1.08, -2.98)))
    stow.append(box(0.42, 0.36, 0.88, (1.16, 1.86, -1.95)))
    gun.append(cyl_y(0.84, 0.12, 20, (0, 1.72, -0.05)))

    export_parts([
        ("Armor", MAT_ARMOR, armor, 0.35),
        ("Track", MAT_TRACK, track, 0.75),
        ("Rubber", MAT_RUBBER, rubber, 0.5),
        ("Gunmetal", MAT_GUNMETAL, gun, 0.45),
        ("Optics", MAT_OPTICS, optics, 1.0),
        ("Stowage", MAT_STOWAGE, stow, 0.5),
    ], MOD_DIR / "ifv_hull.glb")

    # IFV Turret
    ta, tg, to, ts = [], [], [], []
    t_prof = [(0.0, -1.25), (0.0, 1.05), (0.55, 1.25), (0.76, 0.68), (0.76, -1.18)]
    ta.append(make_prism_no_shapely(t_prof, 1.66))
    # 30mm Bushmaster autocannon
    ta.append(box(0.48, 0.42, 0.58, (0, 0.38, 1.25)))
    tg.append(cyl_z(0.068, 2.55, 12, (0, 0.40, 2.52)))
    tg.append(cyl_z(0.092, 0.24, 10, (0, 0.40, 3.82)))
    # Side-mounted twin ATGM TOW launcher pod (signature Bradley/IFV silhouette!)
    ta.append(box(0.44, 0.48, 1.48, (-1.08, 0.48, 0.02)))
    tg.append(cyl_z(0.11, 1.54, 12, (-1.08, 0.58, 0.04)))
    tg.append(cyl_z(0.11, 1.54, 12, (-1.08, 0.36, 0.04)))
    # Commander sight & hatches + smoke launchers + antennas
    ta.append(cyl_y(0.32, 0.14, 14, (0.36, 0.82, -0.25)))
    to.append(box(0.36, 0.26, 0.34, (-0.36, 0.86, 0.45)))
    for side in (-1, 1):
        for k in range(3):
            tg.append(cyl_z(0.042, 0.24, 8, (side * 0.92, 0.48, 0.65 + k * 0.09), tilt_x=-0.45))
    tg.append(cyl_y(0.016, 1.9, 6, (0.68, 1.65, -0.95)))
    ts.append(box(1.38, 0.36, 0.44, (0, 0.44, -1.42)))

    export_parts([
        ("Armor", MAT_ARMOR, ta, 0.35),
        ("Gunmetal", MAT_GUNMETAL, tg, 0.5),
        ("Optics", MAT_OPTICS, to, 1.0),
        ("Stowage", MAT_STOWAGE, ts, 0.5),
    ], MOD_DIR / "ifv_turret.glb")

# ---------------------------------------------------------------------------
# 3. SELF-PROPELLED ARTILLERY (M109A6 Paladin / PzH 2000)
# ---------------------------------------------------------------------------
def build_spg():
    armor, track, rubber, gun, optics, stow = [], [], [], [], [], []
    add_tracked_running_gear(armor, track, rubber, gun, half_x=1.42, track_w=0.58, num_wheels=7, z_front=2.62, z_rear=-2.62, wheel_r=0.34, y_wheel=0.38)

    hull_prof = [
        (0.45, -3.55), (0.45, 2.75), (1.02, 3.55), (1.46, 2.45),
        (1.52, -3.48), (0.85, -3.62)
    ]
    armor.append(make_prism_no_shapely(hull_prof, 2.38))
    for side in (-1, 1):
        armor.append(box(0.62, 0.10, 6.85, (side * 1.44, 1.15, 0.0)))
        armor.append(box(0.09, 0.42, 6.45, (side * 1.78, 0.96, 0.0)))
        # Heavy rear hydraulic recoil spades!
        gun.append(box(0.56, 0.72, 0.24, (side * 0.98, 0.58, -3.72), rot=(0.25, 0, 0)))
    # Front barrel travel lock
    gun.append(box(0.14, 0.68, 0.16, (0, 1.76, 2.85)))
    gun.append(cyl_y(1.12, 0.14, 22, (0, 1.54, -0.85)))

    export_parts([
        ("Armor", MAT_ARMOR, armor, 0.32),
        ("Track", MAT_TRACK, track, 0.75),
        ("Rubber", MAT_RUBBER, rubber, 0.5),
        ("Gunmetal", MAT_GUNMETAL, gun, 0.45),
        ("Optics", MAT_OPTICS, optics, 1.0),
        ("Stowage", MAT_STOWAGE, stow, 0.5),
    ], MOD_DIR / "spg_hull.glb")

    # Large rear-mounted enclosed 155mm howitzer turret
    ta, tg, to, ts = [], [], [], []
    t_prof = [(0.0, -2.15), (0.0, 1.58), (1.18, 1.45), (1.38, 0.65), (1.38, -2.05)]
    ta.append(make_prism_no_shapely(t_prof, 2.52))
    # Massive 155mm howitzer barrel + recoil recuperators + slotted muzzle brake
    ta.append(box(0.92, 0.78, 0.95, (0, 0.68, 1.65)))
    tg.append(cyl_z(0.18, 1.55, 16, (0, 0.68, 2.55), tilt_x=-0.16))
    tg.append(cyl_z(0.115, 4.45, 16, (0, 1.04, 4.95), tilt_x=-0.16))
    tg.append(box(0.38, 0.32, 0.64, (0, 1.42, 7.22), rot=(-0.16, 0, 0)))  # Heavy muzzle brake
    ta.append(cyl_y(0.40, 0.16, 14, (0.68, 1.44, -0.35)))
    to.append(box(0.34, 0.24, 0.30, (-0.65, 1.46, 0.65)))
    ts.append(box(2.15, 0.52, 0.58, (0, 0.68, -2.35)))
    tg.append(cyl_y(0.018, 2.0, 6, (-1.05, 2.30, -1.65)))

    export_parts([
        ("Armor", MAT_ARMOR, ta, 0.35),
        ("Gunmetal", MAT_GUNMETAL, tg, 0.5),
        ("Optics", MAT_OPTICS, to, 1.0),
        ("Stowage", MAT_STOWAGE, ts, 0.5),
    ], MOD_DIR / "spg_turret.glb")

# ---------------------------------------------------------------------------
# 4. ASSAULT RIFLE (M4/HK416 to attach to Soldier.glb right hand bone)
# ---------------------------------------------------------------------------
def build_rifle():
    gun, rubber = [], []
    # Receiver + handguard + barrel + flash hider + ACOG optic + curved magazine + stock + grip
    gun.append(box(0.055, 0.095, 0.28, (0, 0.02, 0.05)))       # Receiver
    gun.append(box(0.050, 0.070, 0.26, (0, 0.03, 0.32)))       # Rail handguard
    gun.append(cyl_z(0.016, 0.36, 10, (0, 0.035, 0.56)))       # Barrel
    gun.append(cyl_z(0.022, 0.06, 8, (0, 0.035, 0.74)))        # Flash hider
    gun.append(cyl_z(0.024, 0.14, 10, (0, 0.095, 0.08)))       # ACOG optic
    gun.append(box(0.036, 0.17, 0.065, (0, -0.09, 0.12), rot=(0.24, 0, 0)))  # Magazine
    rubber.append(box(0.042, 0.12, 0.048, (0, -0.06, -0.04), rot=(-0.32, 0, 0)))  # Pistol grip
    rubber.append(box(0.046, 0.125, 0.24, (0, 0.00, -0.20)))   # Collapsible stock
    export_parts([
        ("Gunmetal", MAT_GUNMETAL, gun, 2.0),
        ("Rubber", MAT_RUBBER, rubber, 2.0),
    ], MOD_DIR / "rifle.glb")

# ---------------------------------------------------------------------------
# 5. REALISTIC BRANCHING 3D TREES WITH PHOTOGRAPHIC ALPHA-TESTED FOLIAGE CARDS
# ---------------------------------------------------------------------------
def generate_foliage_texture(kind: str) -> Image.Image:
    """Create crisp 512x512 RGBA photographic-style pine needle spray or oak leaf branch card."""
    W = 512
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(101 if kind == "pine" else 202)

    if kind == "pine":
        # Central woody twig + radiating rich dark European spruce/pine needle sprays
        draw.line([(W // 2, W - 20), (W // 2, 42)], fill=(62, 46, 32, 255), width=8)
        for b in range(14):
            y = int(W - 45 - b * 29)
            spread = int(175 * (1.0 - b / 17.0) + 35)
            for side in (-1, 1):
                ex = W // 2 + side * spread + int(rng.integers(-18, 18))
                ey = y - int(rng.integers(24, 58))
                draw.line([(W // 2, y), (ex, ey)], fill=(58, 44, 30, 255), width=4)
                # Dense overlapping needle clusters along branchlet
                steps = 28
                for s in range(steps):
                    t = s / max(1, steps - 1)
                    bx = W // 2 + (ex - W // 2) * t
                    by = y + (ey - y) * t
                    for _ in range(7):
                        ang = math.atan2(ey - y, ex - W // 2) + rng.uniform(-1.15, 1.15)
                        nlen = rng.uniform(18, 38)
                        nx = bx + math.cos(ang) * nlen
                        ny = by + math.sin(ang) * nlen
                        shade = rng.uniform(0.68, 1.18) * (0.72 + 0.35 * (1.0 - y / W))
                        r = int(np.clip(42 * shade, 20, 88))
                        g = int(np.clip(74 * shade, 36, 128))
                        bl = int(np.clip(40 * shade, 18, 72))
                        draw.line([(bx, by), (nx, ny)], fill=(r, g, bl, 255), width=int(rng.integers(2, 5)))
    else:
        # European oak / broadleaf branch with realistic serrated-cluster leaf silhouettes
        draw.line([(W // 2, W - 24), (W // 2, 70)], fill=(66, 52, 38, 255), width=9)
        branches = [
            ((W // 2, 390), (140, 250)), ((W // 2, 390), (372, 245)),
            ((W // 2, 290), (120, 155)), ((W // 2, 290), (390, 150)),
            ((W // 2, 195), (185, 85)),  ((W // 2, 195), (330, 88)),
            ((W // 2, 130), (W // 2, 52)),
        ]
        for (x0, y0), (x1, y1) in branches:
            draw.line([(x0, y0), (x1, y1)], fill=(64, 50, 36, 255), width=5)
        # 260 organic overlapping oak leaves in muted European late-summer/early-autumn olive-green
        for _ in range(280):
            (x0, y0), (x1, y1) = branches[int(rng.integers(0, len(branches)))]
            t = rng.uniform(0.15, 1.05)
            cx = x0 + (x1 - x0) * t + rng.normal(0, 42)
            cy = y0 + (y1 - y0) * t + rng.normal(0, 38)
            if cx < 34 or cx > W - 34 or cy < 28 or cy > W - 48:
                continue
            rx = rng.uniform(14, 28)
            ry = rng.uniform(9, 17)
            ang = rng.uniform(0, math.pi * 2)
            pts = []
            for k in range(8):
                a = k * (2 * math.pi / 8)
                lobe = 1.0 + 0.18 * math.sin(a * 4)
                lx = math.cos(a) * rx * lobe
                ly = math.sin(a) * ry * lobe
                px = cx + lx * math.cos(ang) - ly * math.sin(ang)
                py = cy + lx * math.sin(ang) + ly * math.cos(ang)
                pts.append((px, py))
            shade = rng.uniform(0.65, 1.22) * (0.78 + 0.28 * (1.0 - cy / W))
            warm = rng.uniform(0.0, 1.0)
            r = int(np.clip((64 + 28 * warm) * shade, 30, 140))
            g = int(np.clip((92 + 12 * (1 - warm)) * shade, 45, 152))
            bl = int(np.clip(42 * shade, 20, 76))
            draw.polygon(pts, fill=(r, g, bl, 255))

    return img

def tapered_branch(p0, p1, r0, r1, segs=7):
    """Create a tapered cylindrical branch segment from p0 to p1 with UVs."""
    p0 = np.asarray(p0, dtype=np.float64)
    p1 = np.asarray(p1, dtype=np.float64)
    v = p1 - p0
    L = np.linalg.norm(v)
    if L < 1e-4:
        return None
    d = v / L
    up = np.array([0.0, 0.0, 1.0]) if abs(d[1]) > 0.9 else np.array([0.0, 1.0, 0.0])
    u = np.cross(d, up); u /= np.linalg.norm(u)
    w = np.cross(d, u)
    verts, faces, uvs = [], [], []
    for ring_i, (pt, rad, vcoord) in enumerate([(p0, r0, 0.0), (p1, r1, L * 0.5)]):
        for s in range(segs + 1):
            a = 2 * math.pi * s / segs
            n = math.cos(a) * u + math.sin(a) * w
            verts.append(pt + n * rad)
            uvs.append([s / segs, vcoord])
    stride = segs + 1
    for s in range(segs):
        a, b = s, s + 1
        c, d_i = stride + s, stride + s + 1
        faces.append([a, b, d_i])
        faces.append([a, d_i, c])
    m = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=False)
    m.visual = trimesh.visual.TextureVisuals(uv=np.array(uvs, dtype=np.float32))
    return m

def foliage_card(center, width, height, yaw, pitch, bend=0.22):
    """Create a gently curved 2x2 quad foliage card so it never looks like a flat plane."""
    # 3x3 grid of vertices with subtle downward arch
    verts, uvs, faces = [], [], []
    for iy, ty in enumerate([0.0, 0.5, 1.0]):
        for ix, tx in enumerate([0.0, 0.5, 1.0]):
            lx = (tx - 0.5) * width
            lz = ty * height
            ly = -bend * ((tx - 0.5) ** 2 * 4.0 + (ty - 0.4) ** 2) * width * 0.35
            verts.append([lx, ly, lz])
            uvs.append([tx, 1.0 - ty])
    for iy in range(2):
        for ix in range(2):
            a = iy * 3 + ix
            b = a + 1
            c = a + 3
            d = a + 4
            faces.append([a, b, d])
            faces.append([a, d, c])
            # Double-sided for clean alpha-tested foliage from all bird's-eye angles
            faces.append([a, d, b])
            faces.append([a, c, d])
    m = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=False)
    T = trimesh.transformations.euler_matrix(pitch, yaw, 0.0, "sxyz")
    m.apply_transform(T)
    m.apply_translation(center)
    m.visual = trimesh.visual.TextureVisuals(uv=np.array(uvs, dtype=np.float32))
    return m

def build_trees():
    bark_diff = Image.open(TEX_DIR / "bark_diff.jpg").convert("RGB")
    bark_nor = Image.open(TEX_DIR / "bark_nor.jpg").convert("RGB")
    mat_bark = make_pbr_mat("BarkMat", bark_diff, metallic=0.0, roughness=0.92, normal_img=bark_nor)

    # --- PINE / SPRUCE TREE (~12.5m tall) ---
    pine_tex = generate_foliage_texture("pine")
    mat_pine = trimesh.visual.material.PBRMaterial(
        name="PineFoliageMat", baseColorTexture=pine_tex,
        metallicFactor=0.0, roughnessFactor=0.86,
        alphaMode="MASK", alphaCutoff=0.38, doubleSided=True
    )
    rng = np.random.default_rng(77)
    trunks, cards = [], []
    # Multi-segment slightly curved trunk
    pts = [(0, 0, 0), (0.06, 3.2, -0.04), (-0.04, 6.8, 0.05), (0.02, 10.2, -0.02), (0, 12.6, 0)]
    rads = [0.34, 0.25, 0.17, 0.09, 0.03]
    for i in range(len(pts) - 1):
        trunks.append(tapered_branch(pts[i], pts[i + 1], rads[i], rads[i + 1], segs=8))
    # Root flares
    for k in range(5):
        a = k * (2 * math.pi / 5) + 0.2
        trunks.append(tapered_branch((0, 0.7, 0), (math.cos(a) * 0.72, -0.08, math.sin(a) * 0.72), 0.18, 0.07, 6))
    # Layered whorls of radiating spruce branches + photographic needle spray cards
    tiers = 11
    for t in range(tiers):
        frac = t / (tiers - 1)
        y = 2.4 + frac * 9.5
        n_b = int(7 - frac * 3)
        b_len = (3.4 * (1.0 - frac * 0.76)) + rng.uniform(-0.2, 0.25)
        for k in range(n_b):
            yaw = (k / n_b) * 2 * math.pi + t * 0.75 + rng.uniform(-0.22, 0.22)
            pitch = 0.22 - frac * 0.42 + rng.uniform(-0.10, 0.10)
            end = [math.sin(yaw) * b_len * 0.7, y - math.sin(pitch) * b_len * 0.5, math.cos(yaw) * b_len * 0.7]
            trunks.append(tapered_branch((0, y, 0), end, 0.07 * (1 - frac * 0.5), 0.02, 5))
            # 2 crossed foliage cards per branch for rich 3D volume from bird's-eye view
            cards.append(foliage_card((0, y, 0), b_len * 0.92, b_len * 1.08, yaw, pitch, bend=0.28))
            cards.append(foliage_card((math.sin(yaw) * b_len * 0.25, y + 0.18, math.cos(yaw) * b_len * 0.25),
                                      b_len * 0.78, b_len * 0.88, yaw + 0.28, pitch - 0.18, bend=0.22))
    # Top crown spire cards
    for k in range(4):
        cards.append(foliage_card((0, 11.4, 0), 1.35, 1.85, k * math.pi * 0.5, -0.55, bend=0.15))

    sc_pine = trimesh.Scene()
    m_tr = trimesh.util.concatenate([m for m in trunks if m is not None])
    m_tr.visual.material = mat_bark
    m_cd = trimesh.util.concatenate(cards)
    m_cd.visual.material = mat_pine
    sc_pine.add_geometry(m_tr, node_name="Trunk", geom_name="Trunk")
    sc_pine.add_geometry(m_cd, node_name="Foliage", geom_name="Foliage")
    sc_pine.export(str(MOD_DIR / "pine_tree.glb"))
    print(f"Exported pine_tree.glb: {(MOD_DIR / 'pine_tree.glb').stat().st_size // 1024} KB, tris={len(m_tr.faces)+len(m_cd.faces)}")

    # --- EUROPEAN BROADLEAF OAK TREE (~11m tall, wide organic crown) ---
    oak_tex = generate_foliage_texture("oak")
    mat_oak = trimesh.visual.material.PBRMaterial(
        name="OakFoliageMat", baseColorTexture=oak_tex,
        metallicFactor=0.0, roughnessFactor=0.84,
        alphaMode="MASK", alphaCutoff=0.38, doubleSided=True
    )
    rng = np.random.default_rng(88)
    otrunks, ocards = [], []
    # Stout gnarled trunk splitting into 5 major spreading limbs
    otrunks.append(tapered_branch((0, 0, 0), (0.12, 2.2, -0.08), 0.44, 0.34, 8))
    otrunks.append(tapered_branch((0.12, 2.2, -0.08), (0.04, 4.1, 0.06), 0.34, 0.26, 8))
    for k in range(5):
        a = k * (2 * math.pi / 5) + 0.3
        otrunks.append(tapered_branch((0, 0.85, 0), (math.cos(a) * 0.88, -0.08, math.sin(a) * 0.88), 0.22, 0.08, 6))
    limb_tips = []
    for k in range(6):
        yaw = k * (2 * math.pi / 6) + rng.uniform(-0.25, 0.25)
        spread = rng.uniform(2.6, 3.8)
        mid = [math.sin(yaw) * spread * 0.55, rng.uniform(5.2, 6.4), math.cos(yaw) * spread * 0.55]
        tip = [math.sin(yaw) * spread, rng.uniform(6.6, 8.6), math.cos(yaw) * spread]
        otrunks.append(tapered_branch((0.04, 3.8, 0.06), mid, 0.20, 0.12, 6))
        otrunks.append(tapered_branch(mid, tip, 0.12, 0.05, 5))
        limb_tips.append((mid, yaw))
        limb_tips.append((tip, yaw))
    # Central upper crown limb
    otrunks.append(tapered_branch((0.04, 4.0, 0.06), (0.15, 7.6, -0.10), 0.18, 0.07, 6))
    limb_tips.append(([0.15, 7.6, -0.10], 0.0))
    limb_tips.append(([0.0, 8.8, 0.0], 1.2))

    # Rich overlapping clusters of oak branch cards around every limb & upper crown
    for center, base_yaw in limb_tips:
        for c_i in range(5):
            yaw = base_yaw + c_i * 1.26 + rng.uniform(-0.3, 0.3)
            pitch = rng.uniform(-0.65, 0.38)
            off = [center[0] + rng.uniform(-0.85, 0.85), center[1] + rng.uniform(-0.55, 0.95), center[2] + rng.uniform(-0.85, 0.85)]
            ocards.append(foliage_card(off, rng.uniform(2.3, 3.4), rng.uniform(2.2, 3.2), yaw, pitch, bend=0.35))

    sc_oak = trimesh.Scene()
    m_otr = trimesh.util.concatenate([m for m in otrunks if m is not None])
    m_otr.visual.material = mat_bark
    m_ocd = trimesh.util.concatenate(ocards)
    m_ocd.visual.material = mat_oak
    sc_oak.add_geometry(m_otr, node_name="Trunk", geom_name="Trunk")
    sc_oak.add_geometry(m_ocd, node_name="Foliage", geom_name="Foliage")
    sc_oak.export(str(MOD_DIR / "oak_tree.glb"))
    print(f"Exported oak_tree.glb: {(MOD_DIR / 'oak_tree.glb').stat().st_size // 1024} KB, tris={len(m_otr.faces)+len(m_ocd.faces)}")

# ---------------------------------------------------------------------------
# 6. HIGH-RES SOFT PHOTOGRAPHIC-NOISE VFX SPRITES & GRASS TUFT CARD
# ---------------------------------------------------------------------------
def fbm_2d(size, octaves=5, seed=1):
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    for o in range(octaves):
        grid = max(2, 4 * (2 ** o))
        low = rng.random((grid, grid), dtype=np.float32)
        im = Image.fromarray((low * 255).astype(np.uint8), "L").resize((size, size), Image.Resampling.BICUBIC)
        out += (np.asarray(im, dtype=np.float32) / 255.0) * amp
        amp *= 0.5
    return out / (out.max() + 1e-6)

def build_vfx_sprites():
    S = 256
    y, x = np.mgrid[0:S, 0:S]
    dx = (x - S / 2) / (S / 2)
    dy = (y - S / 2) / (S / 2)
    r = np.sqrt(dx * dx + dy * dy)

    # 1) Soft volumetric billowing smoke puff (white/grey alpha sprite so tintable to dark charcoal or dust!)
    n1 = fbm_2d(S, 5, seed=11)
    radial = np.clip(1.0 - r * 1.05, 0.0, 1.0) ** 1.45
    alpha = np.clip(radial * (0.55 + 0.85 * n1) * 1.35, 0.0, 1.0)
    # Self-shadowed billowing luminance (lit top-left, shadowed bottom-right)
    lit = np.clip(0.68 - dx * 0.18 - dy * 0.24 + (n1 - 0.5) * 0.35, 0.22, 1.0)
    smoke = np.stack([lit * 255, lit * 252, lit * 246, alpha * 255], axis=-1).astype(np.uint8)
    Image.fromarray(smoke, "RGBA").save(TEX_DIR / "vfx_smoke.png", optimize=True)

    # 2) Realistic explosion fireball sprite (hot amber/orange core -> dark soot edge, NO cyan/neon)
    n2 = fbm_2d(S, 5, seed=22)
    rad2 = np.clip(1.0 - r * 1.08, 0.0, 1.0) ** 1.25
    heat = np.clip(rad2 * (0.45 + 0.95 * n2) * 1.45, 0.0, 1.0)
    fr = np.clip(heat * 2.2, 0, 1) * 255
    fg = np.clip((heat - 0.18) * 1.55, 0, 1) * 230
    fb = np.clip((heat - 0.55) * 1.8, 0, 1) * 155
    fa = np.clip(heat * 1.4, 0, 1) * 255
    fire = np.stack([fr, fg, fb, fa], axis=-1).astype(np.uint8)
    Image.fromarray(fire, "RGBA").save(TEX_DIR / "vfx_fire.png", optimize=True)

    # 3) Muzzle flash star/cone sprite (warm amber-white)
    ang = np.arctan2(dy, dx)
    spikes = 0.65 + 0.35 * np.abs(np.cos(ang * 3.0)) * np.abs(np.sin(ang * 2.0 + 0.4))
    fl = np.clip((1.0 - r * 1.15) ** 1.8 * spikes * 1.7, 0.0, 1.0)
    flash = np.stack([np.clip(fl * 1.4, 0, 1) * 255, np.clip(fl * 1.15, 0, 1) * 225, np.clip(fl * 0.75, 0, 1) * 145, fl * 255], axis=-1).astype(np.uint8)
    Image.fromarray(flash, "RGBA").save(TEX_DIR / "vfx_flash.png", optimize=True)

    # 4) Artillery shell crater / scorch decal
    n3 = fbm_2d(S, 5, seed=33)
    rim = np.exp(-((r - 0.56) ** 2) / 0.035) * (0.6 + 0.6 * n3)
    pit = np.clip(1.0 - r / 0.58, 0.0, 1.0) ** 1.4
    cr_alpha = np.clip((pit * 0.92 + rim * 0.72) * np.clip(1.0 - (r - 0.72) * 3.5, 0, 1), 0, 1)
    # Dark charred center, muddy brown-grey churned earth rim
    cr_r = np.clip((1.0 - pit * 0.78) * 78 + rim * 42, 14, 130)
    cr_g = np.clip((1.0 - pit * 0.80) * 66 + rim * 34, 12, 112)
    cr_b = np.clip((1.0 - pit * 0.82) * 52 + rim * 24, 10, 92)
    crater = np.stack([cr_r, cr_g, cr_b, cr_alpha * 255], axis=-1).astype(np.uint8)
    Image.fromarray(crater, "RGBA").save(TEX_DIR / "vfx_crater.png", optimize=True)

    # 5) Realistic wild European meadow grass tuft alpha card (for dense instanced ground vegetation!)
    G = 256
    gimg = Image.new("RGBA", (G, G), (0, 0, 0, 0))
    gd = ImageDraw.Draw(gimg)
    rng = np.random.default_rng(55)
    for _ in range(95):
        bx = rng.uniform(18, G - 18)
        h = rng.uniform(80, 225)
        lean = rng.uniform(-42, 42)
        w = rng.uniform(3.0, 6.5)
        shade = rng.uniform(0.65, 1.18)
        dry = rng.uniform(0.0, 0.45)
        col_base = (int(56 * shade), int(76 * shade), int(38 * shade), 255)
        col_tip = (int((88 + 55 * dry) * shade), int((112 + 25 * dry) * shade), int(50 * shade), 255)
        mid_x = bx + lean * 0.45
        mid_y = G - h * 0.55
        tip_x = bx + lean
        tip_y = G - h
        gd.polygon([(bx - w, G), (bx + w, G), (mid_x + w * 0.5, mid_y), (mid_x - w * 0.5, mid_y)], fill=col_base)
        gd.polygon([(mid_x - w * 0.5, mid_y), (mid_x + w * 0.5, mid_y), (tip_x, tip_y)], fill=col_tip)
    gimg.save(TEX_DIR / "vfx_grass_card.png", optimize=True)
    print("Generated all 5 VFX & grass alpha textures!")

if __name__ == "__main__":
    build_mbt()
    build_ifv()
    build_spg()
    build_rifle()
    build_trees()
    build_vfx_sprites()
    print("ALL HIGH-DETAIL GLB MODELS & VFX SPRITES BUILT!")
