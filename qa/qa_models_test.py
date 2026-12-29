#!/usr/bin/env python3
"""Real-Chromium QA for Iron Theater test 3D models (abrams_test.glb, soldier_test.glb, abrams_test_lod1.glb)."""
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
    parser.add_argument("--models", default="test-v2", choices=["test", "test-lod1", "test-v2", "test-v2-lod1", "legacy"])
    parser.add_argument("--browser-executable", default="/usr/bin/google-chrome")
    parser.add_argument("--swiftshader", action="store_true")
    parser.add_argument("--output", type=Path, default=Path("qa/models-test-v2-browser-output"))
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    root = args.root.resolve()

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
                    reports = {"models": args.models, "profiles": {}}
                    for name in args.profiles:
                        width, height, dpr, pixels, shadow, limit, arm = PROFILES[name]
                        page = browser.new_page(viewport={"width": width, "height": height},
                                                device_scale_factor=dpr, has_touch=name == "mobile")
                        page.set_default_timeout(240000)
                        errors = observe(page)
                        t0 = time.monotonic()
                        page.goto(f"{url}/demo.html?quality={name}&seed={args.seed}&qa=1&models={args.models}",
                                  wait_until="domcontentloaded", timeout=180000)
                        page.wait_for_function("() => window.__DEMO__?.ready === true", timeout=240000)
                        page.wait_for_selector("#loader.done", state="attached")
                        ready_elapsed_s = round(time.monotonic() - t0, 2)
                        page.evaluate("() => window.__DEMO__.setPaused(true)")

                        # Capture standard views
                        if name == "desktop":
                            views = ["overview", "village", "tank", "squad", "combat", "combat-smoke", "damage"]
                        else:
                            views = ["overview", "tank", "squad"]

                        sightlines = {}
                        for view in views:
                            page.evaluate("""view => {
                                const demo = window.__DEMO__;
                                demo.setCamera(view);
                                if (view === 'combat') { demo.setCamera('tank'); demo.triggerSalvo(); }
                                if (view === 'combat-smoke') demo.setCamera('tank');
                                if (view === 'damage') { demo.setCamera('village'); if (!demo.triggerDestruction() || demo.triggerDestruction()) throw Error('Damage state not idempotent'); }
                                demo.stepAndRender(view === 'combat' ? 0.035 : view === 'combat-smoke' ? 0.27 : 0.12);
                            }""", view)
                            if name == "desktop" and view in ("tank", "squad"):
                                sight = page.evaluate("""async () => {
                                  const {inspectSmokeSightlines}=await import('/qa/v44_visibility.mjs');
                                  const {scene,vfxScene,camera}=window.__DEMO__.getSceneForTest();
                                  return inspectSmokeSightlines(scene,vfxScene,camera);
                                }""")
                                sightlines[view] = sight
                                assert len(sight["clearColumns"]) >= 1 and sight["ruinClear"] >= 1, sight
                            if view == "combat":
                                assert page.evaluate("() => window.__DEMO__.getStats().cannonFlashActive") >= 1
                            if view == "combat-smoke":
                                assert page.evaluate("() => window.__DEMO__.getStats().cannonFlashActive") == 0
                            page.screenshot(path=str(args.output / f"{name}-{view}.png"), timeout=240000)

                        stats = page.evaluate("() => window.__DEMO__.getStats()")
                        assert stats["profile"] == name, stats
                        assert stats["seed"] == args.seed, stats
                        assert stats["drawingWidth"] * stats["drawingHeight"] <= pixels * 1.002, stats
                        assert 0 < stats["shadowSize"] <= shadow, stats
                        assert stats["particleLimit"] == limit and stats["particles"] <= limit, stats
                        assert stats["packedArm"] == arm, stats
                        assert stats["squadCount"] == 4 and stats["handAttached"] == 4, stats
                        if args.models.startswith("test"):
                            assert stats["turretParts"] == 5 and stats["embeddedWeaponCount"] == 4, stats
                        else:
                            assert stats["turretParts"] == 9, stats

                        functional = {}
                        captured_actions = {}
                        motion_summary = {}

                        if name == "desktop":
                            # Close-up hero shots for strict visual inspection
                            # Tank close-up: tank sits at (-5.0, y, 0.65), rotY=1.30
                            page.evaluate("""() => {
                                const d = window.__DEMO__;
                                d.setCameraPoseForTest([-0.2, 2.35, 5.1], [-4.8, 1.35, 0.7], 38);
                            }""")
                            page.screenshot(path=str(args.output / "desktop-tank-closeup.png"), timeout=240000)

                            # Soldier close-up: pointman / squad around (1.5..5.0, y, 3.5..4.8)
                            page.evaluate("""() => {
                                const d = window.__DEMO__;
                                d.setCameraPoseForTest([2.1, 1.55, 1.55], [3.4, 1.05, 4.0], 36);
                            }""")
                            page.screenshot(path=str(args.output / "desktop-squad-closeup.png"), timeout=240000)

                            # Kneeling/cover close-up focused on legs, shins and boots of kneeling rifleman (actor 1 at ~3.55, 3.55) + prone soldier (actor 2 at ~4.95, 4.85)
                            page.evaluate("""() => {
                                const d = window.__DEMO__;
                                d.setCameraPoseForTest([2.35, 0.72, 2.35], [3.65, 0.42, 3.65], 34);
                            }""")
                            page.screenshot(path=str(args.output / "desktop-kneel-boots-closeup.png"), timeout=240000)

                            # Functional tank verification: turret yaw, gun pitch, track UV scroll, road wheels
                            tank_before = page.evaluate("() => window.__DEMO__.getTankRigDiagnostics()")
                            page.evaluate("() => { window.__DEMO__.setTankDriveForTest(2.5); window.__DEMO__.stepAndRender(1.0); window.__DEMO__.stepAndRender(1.0); }")
                            tank_after = page.evaluate("() => window.__DEMO__.getTankRigDiagnostics()")
                            page.evaluate("() => window.__DEMO__.setTankDriveForTest(0)")
                            functional["tank_before"] = tank_before
                            functional["tank_after"] = tank_after
                            assert abs(tank_after["turretYaw"] - tank_before["turretYaw"]) > 0.01, (tank_before, tank_after)
                            if args.models.startswith("test"):
                                assert abs(tank_after["gunPitch"] - tank_before["gunPitch"]) > 0.005, (tank_before, tank_after)
                                assert tank_after["trackOffset"] > tank_before["trackOffset"] + 0.5, (tank_before, tank_after)
                                assert tank_after["wheelAngle"] > tank_before["wheelAngle"] + 5.0, (tank_before, tank_after)
                                assert tank_after["roadWheelCount"] >= 14, tank_after
                                assert tank_after["trackTextureCount"] >= 2, tank_after

                            # Fix Nyquist aliasing on 0.38 s rush window: step 0.35 s x 36 = 12.6 s (> full 12 s cycle)
                            page.evaluate("() => window.__DEMO__.setCamera('squad')")
                            motion = []
                            for _ in range(36):
                                sample = page.evaluate("""() => { window.__DEMO__.stepAndRender(0.35); return window.__DEMO__.getVisualDiagnostics().poses; }""")
                                motion.append(sample)
                            actions_per_actor = [sorted({f[j]["action"] for f in motion}) for j in range(4)]
                            shots_per_actor = [max(f[j]["shots"] for f in motion) for j in range(4)]
                            motion_summary = {
                                "window_steps": 36,
                                "step_dt": 0.35,
                                "actions_per_actor": actions_per_actor,
                                "shots_per_actor": shots_per_actor,
                                "actor0_unique_positions": len({tuple(round(x, 3) for x in f[0]["position"]) for f in motion}),
                            }
                            assert all({"aim", "fire", "reload", "rush", "cover", "walk"} <= set(a) for a in actions_per_actor), motion_summary
                            assert all(s > 0 for s in shots_per_actor), motion_summary

                            # Six independent soldier action captures + validation
                            for action in ("aim", "fire", "reload", "walk", "rush", "cover"):
                                info = page.evaluate("""async action => {
                                    const info = window.__DEMO__.captureSquadActionForTest(action, 0);
                                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                                    return info;
                                }""", action)
                                file = args.output / f"{name}-squad-{action}.png"
                                png = page.screenshot(path=str(file), timeout=240000)
                                crop = page.screenshot(clip={"x": int(width * .20), "y": int(height * .56),
                                                             "width": int(width * .64), "height": int(height * .30)}, timeout=240000)
                                info.update(image_sha256=digest(png), squad_sha256=digest(crop),
                                            pose_sha256=pose_digest(info["pose"]))
                                captured_actions[action] = info
                            validate_action_captures(captured_actions)
                            print("desktop distinct action frames:", {a: i["image_sha256"][:12] for a, i in captured_actions.items()}, flush=True)

                        assert not [e for e in errors if "favicon.ico" not in e], errors
                        reports["profiles"][name] = {
                            "ready_elapsed_s": ready_elapsed_s,
                            "total_elapsed_s": round(time.monotonic() - t0, 2),
                            "stats": stats,
                            "sightlines": sightlines,
                            "functional": functional,
                            "motion_summary": motion_summary,
                            "action_captures": {a: {k: v for k, v in info.items() if k != "pose"} for a, info in captured_actions.items()},
                            "errors": errors,
                        }
                        print(f"{name} PASS: ready={ready_elapsed_s}s tankLoad={stats.get('tankLoadMs')}ms infLoad={stats.get('infantryLoadMs')}ms tris={stats['triangles']} calls={stats['renderCalls']}", flush=True)
                        page.close()

                    # Quick LOD1 desktop load-time + tris check
                    if args.models in ("test", "test-v2"):
                        lod1_preset = "test-v2-lod1" if args.models == "test-v2" else "test-lod1"
                        width, height, dpr = 1280, 720, 2
                        page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=dpr)
                        page.set_default_timeout(240000)
                        errors = observe(page)
                        t0 = time.monotonic()
                        page.goto(f"{url}/demo.html?quality=desktop&seed={args.seed}&qa=1&models={lod1_preset}",
                                  wait_until="domcontentloaded", timeout=180000)
                        page.wait_for_function("() => window.__DEMO__?.ready === true", timeout=240000)
                        lod1_ready_s = round(time.monotonic() - t0, 2)
                        page.evaluate("() => window.__DEMO__.setPaused(true)")
                        page.evaluate("() => { window.__DEMO__.setCamera('tank'); window.__DEMO__.stepAndRender(0.12); }")
                        lod1_stats = page.evaluate("() => window.__DEMO__.getStats()")
                        assert not [e for e in errors if "favicon.ico" not in e], errors
                        reports["lod1_desktop"] = {"ready_elapsed_s": lod1_ready_s, "stats": lod1_stats, "errors": errors}
                        print(f"lod1 desktop PASS: ready={lod1_ready_s}s tankLoad={lod1_stats.get('tankLoadMs')}ms tris={lod1_stats['triangles']} calls={lod1_stats['renderCalls']}", flush=True)
                        page.close()

                    (args.output / "report.json").write_text(json.dumps(reports, indent=2) + "\n")
                    print(f"ALL PASSED. Report: {args.output / 'report.json'}", flush=True)
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
