#!/usr/bin/env python3
"""Real-asset V4.8 slice regression screenshots & terrain shader smoke test.
Run in the FULL checkout, with vendor/ and assets/. Requires Python Playwright.
"""
import argparse
import functools
import http.server
import json
from pathlib import Path
import threading
import time

from playwright.sync_api import sync_playwright
from action_capture_checks import digest, pose_digest, validate_action_captures

PROFILES = {
    "desktop": (1280, 720, 2, 2400000, 4096, 86, True),
    "balanced": (1024, 768, 2, 1500000, 2048, 64, True),
    "mobile": (852, 393, 3, 800000, 1024, 42, False),
}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def observe(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" else None)
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url}") if r.status >= 400 and not r.url.endswith("/favicon.ico") else None)
    page.on("requestfailed", lambda r: errors.append(f"request: {r.url}: {r.failure}"))
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--profiles", nargs="+", choices=list(PROFILES), default=list(PROFILES))
    parser.add_argument("--browser-executable")
    parser.add_argument("--swiftshader", action="store_true", help="Force software WebGL (not a device benchmark)")
    parser.add_argument("--output", type=Path, default=Path("qa/v48-browser-output"))
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--quick", action="store_true", help="Only capture one view per profile")
    parser.add_argument("--shader-only", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    root = args.root.resolve()
    for part in ["vendor/three/three.module.min.js", "qa/terrain_shader_smoke.html"]:
        if not (root / part).is_file():
            raise SystemExit(f"Full checkout required: missing {part}")
    if not args.shader_only:
        for part in ["assets/textures/aerial_grass_rock_nor.jpg", "assets/textures/cobblestone_02_nor.jpg"]:
            if not (root / part).is_file():
                raise SystemExit(f"Full checkout required: missing {part}")
    handler = functools.partial(QuietHandler, directory=str(root))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as pw:
                flags = ["--enable-webgl", "--ignore-gpu-blocklist"]
                if args.swiftshader:
                    flags += ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
                kwargs = dict(headless=True, args=flags)
                if args.browser_executable:
                    kwargs["executable_path"] = args.browser_executable
                browser = pw.chromium.launch(**kwargs)
                try:
                    page = browser.new_page()
                    page.set_default_timeout(120000)
                    errors = observe(page)
                    page.goto(f"{url}/qa/terrain_shader_smoke.html", wait_until="domcontentloaded")
                    page.wait_for_function("() => !!window.__TERRAIN_SMOKE__")
                    shader = page.evaluate("() => window.__TERRAIN_SMOKE__")
                    print("Terrain shader:", json.dumps(shader), flush=True)
                    assert shader["ok"], shader
                    assert shader["three"] == "170", f"Expected vendored r170, got {shader['three']}"
                    assert not [e for e in errors if "favicon.ico" not in e], errors
                    page.screenshot(path=str(args.output / "terrain-shader.png"), timeout=120000)
                    page.close()
                    page = browser.new_page()
                    errors = observe(page)
                    page.goto(f"{url}/qa/v48_cutout_smoke.html", wait_until="domcontentloaded")
                    page.wait_for_function("() => !!window.__CUTOUT_SMOKE__")
                    cutout=page.evaluate("()=>window.__CUTOUT_SMOKE__")
                    assert cutout["ok"] and not errors, (cutout,errors)
                    print("Alpha-aware normal buffer:",json.dumps(cutout),flush=True)
                    page.close()
                    reports = {"shader": shader, "cutout_normal_buffer":cutout, "profiles": {}}
                    if not args.shader_only:
                        for name in args.profiles:
                            width, height, dpr, pixels, shadow, limit, arm = PROFILES[name]
                            page = browser.new_page(viewport={"width": width, "height": height},
                                                    device_scale_factor=dpr, has_touch=name == "mobile")
                            page.set_default_timeout(180000)
                            errors = observe(page)
                            start = time.monotonic()
                            page.goto(f"{url}/demo.html?quality={name}&seed={args.seed}&qa=1", wait_until="domcontentloaded", timeout=120000)
                            page.wait_for_function("() => window.__DEMO__?.ready === true", timeout=180000)
                            page.wait_for_selector("#loader.done", state="attached")
                            # Pause autonomous scene time so manual screenshot steps are reproducible.
                            page.evaluate("() => window.__DEMO__.setPaused(true)")
                            sightlines = {}
                            views = ["overview"] if args.quick else ["overview", "village", "tank", "squad", "combat", "combat-smoke", "damage"]
                            for view in views:
                                page.evaluate("""view => {
                                    const demo = window.__DEMO__;
                                    demo.setCamera(view);
                                    if (view === 'combat') { demo.setCamera('tank'); demo.triggerSalvo(); }
                                    if (view === 'combat-smoke') demo.setCamera('tank');
                                    if (view === 'damage') { demo.setCamera('village'); if (!demo.triggerDestruction() || demo.triggerDestruction()) throw Error('Damage state not idempotent'); }
                                    demo.stepAndRender(view === 'combat' ? 0.035 : view === 'combat-smoke' ? 0.27 : 0.12);
                                }""", view)
                                if view in ("tank", "squad"):
                                    sight = page.evaluate("""async () => {
                                      const {inspectSmokeSightlines}=await import('/qa/v44_visibility.mjs');
                                      const {scene,vfxScene,camera}=window.__DEMO__.getSceneForTest();
                                      return inspectSmokeSightlines(scene,vfxScene,camera);
                                    }""")
                                    sightlines[view]=sight
                                    assert len(sight["clearColumns"]) >= 1 and sight["ruinClear"] >= 1, sight
                                if view == "combat":
                                    assert page.evaluate("() => window.__DEMO__.getStats().cannonFlashActive") >= 1
                                if view == "combat-smoke":
                                    assert page.evaluate("() => window.__DEMO__.getStats().cannonFlashActive") == 0
                                page.screenshot(path=str(args.output / f"{name}-{view}.png"), timeout=180000)
                            stats = page.evaluate("() => window.__DEMO__.getStats()")
                            assert stats["profile"] == name, stats
                            assert stats["seed"] == args.seed, stats
                            assert stats["drawingWidth"] * stats["drawingHeight"] <= pixels * 1.002, stats
                            assert 0 < stats["shadowSize"] <= shadow, stats
                            assert stats["particleLimit"] == limit and stats["particles"] <= limit, stats
                            assert stats["packedArm"] == arm, stats
                            assert stats["buildings"] == 8 and stats["ruinedBuildings"] == (1 if args.quick else 2), stats
                            assert stats["turretParts"] == 9 and stats["handAttached"] == 4, stats
                            assert {"crouch", "low-cover", "brace", "moving"} == set(stats["poses"]), stats
                            assert 0 < stats["triangles"] < 1600000 and 0 < stats["treeTriangles"] < 250000, stats
                            assert stats["debris"] <= stats["debrisLimit"], stats
                            assert stats["artRevision"] == "4.8" and .40 <= stats["groundContactMax"] <= .601, stats
                            assert stats["hedgeCount"] >= 40 and stats["hedgeTriangles"] < 30000, stats
                            assert stats["grassTufts"] == {"desktop":8800,"balanced":5100,"mobile":2600}[name], stats
                            assert stats["horizonTreeCount"] == {"desktop":145,"balanced":100,"mobile":65}[name], stats
                            assert stats["horizonTreeTriangles"] < 20000, stats
                            assert stats["wallMeters"] > 60 and stats["fenceMeters"] > 100, stats
                            assert stats["yardProps"] >= 20 and stats["rubblePieces"] >= 150, stats
                            assert stats["cropTufts"] >= 400 and stats["dressingTriangles"] < 30000, stats
                            assert stats["skyWidth"] == {"desktop":1024,"balanced":768,"mobile":512}[name], stats
                            assert stats["distantSmokePuffs"] == {"desktop":32,"balanced":24,"mobile":16}[name], stats
                            assert stats["vehicleContactShadows"] == 6, stats
                            assert stats["openBurntBays"] >= (2 if args.quick else 4) and stats["burntInteriorPieces"] >= (40 if args.quick else 80), stats
                            assert stats["architectureStyles"] == 8 and stats["dormers"] == 3 and stats["porches"] == 2, stats
                            assert stats["quoins"] >= 100 and stats["lintels"] >= 60 and stats["shutters"] >= 40, stats
                            assert stats["distantSmokeColumns"] == 3, stats
                            assert stats["ruinSmokePuffs"] == {"desktop":12,"balanced":9,"mobile":6}[name], stats
                            assert stats["ruinFlameSprites"] == {"desktop":3,"balanced":3,"mobile":2}[name], stats
                            diagnostics = page.evaluate("() => window.__DEMO__.getVisualDiagnostics()")
                            assert len(diagnostics["poses"]) == 4, diagnostics
                            assert all(v > 0 for v in stats["treeSpecies"].values()), stats
                            assert stats["foliageAtlases"] == 4, stats
                            assert stats["infantryGearParts"] >= 4
                            motion = []
                            dust_max = [0,0]
                            captured_actions = {}
                            details = {}
                            ao_comparison = {}
                            if not args.quick:
                                page.evaluate("() => window.__DEMO__.setCamera('squad')")
                                for frame in range(26):
                                    sample = page.evaluate("""() => {window.__DEMO__.stepAndRender(.5); return window.__DEMO__.getVisualDiagnostics().poses;}""")
                                    motion.append(sample)
                                    transient = page.evaluate("() => [window.__DEMO__.getStats().maxTransientSize, window.__DEMO__.getStats().maxTransientLife]")
                                    dust_max = [max(a,b) for a,b in zip(dust_max,transient)]
                                assert {"watch","walk","rush"} <= {p[0]["state"] for p in motion}, motion
                                assert len({tuple(p[0]["position"]) for p in motion}) > 5
                                assert any(p["shots"] > 0 for frame in motion for p in frame)
                                assert all({"aim","fire","reload","rush","cover","walk"} <= {f[j]["action"] for f in motion} for j in range(4)), motion
                                assert all(max(f[j]["shots"] for f in motion)>0 for j in range(4)), motion
                                assert all(len(p["rigBones"])>=20 for p in motion[0]), motion
                                assert dust_max[0] <= 2.65 and dust_max[1] <= 1.5, dust_max
                                # Every labelled image is an independent seek+advance+
                                # render, on the same actor. Wait for compositing, then
                                # hash the full PNG AND the soldier-region pixels.
                                for action in ("aim", "fire", "reload", "walk", "rush", "cover"):
                                    info = page.evaluate("""async action => {
                                        const info = window.__DEMO__.captureSquadActionForTest(action, 0);
                                        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                                        return info;
                                    }""", action)
                                    file = args.output / f"{name}-squad-{action}.png"
                                    png = page.screenshot(path=str(file), timeout=180000)
                                    crop = page.screenshot(clip={"x": int(width*.20), "y": int(height*.56),
                                                                 "width": int(width*.64), "height": int(height*.30)}, timeout=180000)
                                    info.update(image_sha256=digest(png), squad_sha256=digest(crop),
                                                pose_sha256=pose_digest(info["pose"]))
                                    captured_actions[action] = info
                                validate_action_captures(captured_actions)
                                # Strong, measured poses across every actor. Separate
                                # unobscured camera angle for review of limbs and prop.
                                check = """async args => {
                                    const {assertV48Pose}=await import('/qa/v48_pose_checks.mjs');
                                    const d=window.__DEMO__;
                                    const info=d.captureSquadActionForTest(args.action,args.actor,args.options);
                                    assertV48Pose(info,d.getStats().bagHeight);
                                    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                                    return info;
                                }"""
                                for actor in range(4):
                                    for action in ("cover", "rush"):
                                        key = f"actor{actor}-{action}"
                                        info = page.evaluate(check, {"action":action,"actor":actor,"options":{"detail":True}})
                                        info["image_sha256"] = digest(page.screenshot(path=str(args.output / f"{name}-{key}.png"),timeout=180000))
                                        details[key] = info
                                for label, phase in (("seated",.11),("out",.50),("reseated",.89)):
                                    key=f"reload-{label}"
                                    info=page.evaluate(check, {"action":"reload","actor":0,"options":{"detail":True,"reloadPhase":phase}})
                                    info["image_sha256"]=digest(page.screenshot(path=str(args.output / f"{name}-{key}.png"),timeout=180000))
                                    details[key]=info
                                assert len({x["image_sha256"] for x in details.values()}) == len(details), "Repeated detail render"
                                # Same frozen camera/time, with and without GTAO. No
                                # visual comparison is inferred from hashes; reviewers
                                # examine tree borders and the open sky in both images.
                                if stats["ao"]:
                                    for view in ("tank","squad"):
                                        result=page.evaluate("""view=>{
                                          const d=window.__DEMO__;d.setCamera(view);d.stepAndRender(0);
                                          return d.setAOForTest(true);
                                        }""",view)
                                        assert result
                                        a=page.screenshot(path=str(args.output / f"{name}-{view}-ao-on.png"),timeout=180000)
                                        page.evaluate("()=>window.__DEMO__.setAOForTest(false)")
                                        b=page.screenshot(path=str(args.output / f"{name}-{view}-ao-off.png"),timeout=180000)
                                        page.evaluate("()=>window.__DEMO__.setAOForTest(true)")
                                        ao_comparison[view]=[digest(a),digest(b)]
                                        assert digest(a)!=digest(b), "AO toggle produced identical frame"
                                print(name, "distinct rendered action frames", {a: i["image_sha256"][:12] for a,i in captured_actions.items()}, flush=True)

                            assert stats["squadCount"] == 4 and stats["renderCalls"] > 0 and stats["renderTriangles"] > 0, stats
                            if name == "mobile":
                                assert not stats["ao"] and not stats["bloom"], stats
                            assert not [e for e in errors if "favicon.ico" not in e], errors
                            reports["profiles"][name] = {"elapsed_s": round(time.monotonic()-start, 2),
                                                         "stats": stats, "diagnostics": diagnostics, "sightlines": sightlines, "motion": motion, "action_captures": captured_actions, "detail_captures": details, "ao_comparison":ao_comparison, "dust_max": dust_max, "errors": errors}
                            print(name, json.dumps(stats), flush=True)
                            if stats["handAttached"] < stats["squadCount"]:
                                print(f"REVIEW: {name}: only {stats['handAttached']}/4 rifles matched a hand bone; inspect grip and muzzle placement.")
                            page.close()
                    (args.output / "report.json").write_text(json.dumps(reports, indent=2) + "\n")
                    print(f"Passed. Screenshots and stats: {args.output}")
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
