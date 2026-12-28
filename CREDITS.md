# Iron Theater v2.0 — Asset Credits & Licenses

All external assets bundled in `./assets/` and `./vendor/` are verified open-license (CC0 / MIT / Apache-2.0):

- **Three.js r170** (`vendor/three/`) — MIT License, Three.js Authors.
- **Poly Haven HDRI & PBR Textures** (`assets/hdri/environment.hdr`, `assets/textures/*.jpg`) — CC0 1.0 Public Domain (Poly Haven: `autumn_crossing`, `aerial_grass_rock`, `brown_mud_leaves_01`, `brown_mud`, `aerial_rocks_02`, `cobblestone_02`, `brick_wall_001`, `beige_wall_001`, `clay_roof_tiles_02`, `grey_roof_tiles_02`, `castle_wall_slates`, `green_metal_rust`, `fir_tree_01` bark).
- **Poly Haven 3D Vegetation & Rocks** (`assets/models/shrub_01.glb`, `assets/models/boulder_01.glb`) — CC0 1.0 Public Domain (Poly Haven).
- **Rigged Human Soldier** (`assets/models/soldier.glb`) — Three.js Examples `Soldier.glb` (Mixamo / Three.js MIT example asset).
- **Cougar MRAP Armored Vehicle** (`assets/models/recon_mrap.glb`) — CesiumJS SampleData `GroundVehicle.glb` (Apache-2.0 License, CesiumGS).
- **Original Iron Theater v2.0 High-Detail PBR Models & VFX Sprites** (`mbt_hull/turret.glb`, `ifv_hull/turret.glb`, `spg_hull/turret.glb`, `rifle.glb`, `pine_tree.glb`, `oak_tree.glb`, `vfx_*.png`) — Created for Iron Theater v2.0 using Poly Haven CC0 PBR materials.

## 3D Graphical Foundation Demo (`demo.html` & `demo/assets/`)

- **Abrams M1A2 SEPv3 Main Battle Tank** (`demo/assets/abrams_m1a2.glb`, 255,884 tris) — This work is based on "Abrams M1A2 SEPv3" (https://sketchfab.com/3d-models/abrams-m1a2-sepv3-eb6f5560198740269507e9948376414c) by dannzjs (https://sketchfab.com/dannzjs) licensed under **CC-BY-4.0** (http://creativecommons.org/licenses/by/4.0/).
- **Poly Haven Photogrammetry 3D Models** (`demo/assets/ph_*.glb`) — **CC0 1.0 Public Domain** (Poly Haven: `modular_urban_apartments_facade`, `modular_factory_facade`, `modular_fort_01`, `searsia_lucida`, `dead_tree_trunk`, `tree_stump_01`, `dry_branches_medium_01`, `fern_02`, `grass_medium_01`, `rock_moss_set_01`, `concrete_road_barrier`, `old_military_crate`, `ammo_box`, `Barrel_01`, `metal_jerrycan_green`, `bolt_action_rifle_7_62`).
- **Three.js r170 Post-Processing & Controls** (`vendor/three/controls/`, `vendor/three/postprocessing/`, `vendor/three/shaders/`, `vendor/three/math/`) — **MIT License**, Three.js Authors.

## V4 — Les Ormes original battlefield slice

- **Original village layout, building geometry, damaged geometry, vegetation meshes and scene presentation** — created specifically for Iron Theater V4 using the supplied project assets and textures. No existing game levels, artwork, or interface assets were copied.
- **Optimized concrete barrier and mossy rock derivatives** (`demo/assets/v4_barrier_lod.glb`, `demo/assets/v4_rock_lod.glb`) — decimated from the supplied Poly Haven CC0 `ph_barrier.glb` and `ph_rock_moss.glb`, with original texture mappings retained. See `scripts/build_v4_prop_lods.py` for the derivative generation.
- The Abrams remains the CC-BY-4.0 asset credited above; V4 adjusts its material presentation and rig at runtime. Original GLBs and textures are retained.
- Existing soldier, carbine, vehicle and other asset attributions remain the responsibility of the supplied project's existing asset inventory. V4 introduces no new third-party sources; verify redistribution rights for the complete original inventory before release.

## V4.1 — Surface and woodland refinement

Original shader weathering, terrain contacts, grass geometry, curved trunk meshes and hedgerow placement reuse the supplied asset inventory; no new third-party assets or licenses. The original source meshes/maps remain unchanged.
