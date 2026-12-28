#!/usr/bin/env python3
"""Playwright QA & visual verification for Iron Theater v2.0 (Real PBR + GLB 3D)."""
import http.server
import pathlib
import socketserver
import threading
import time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path("/workspace/games/iron-theater")
QA_DIR = ROOT / "qa"
QA_DIR.mkdir(parents=True, exist_ok=True)

def serve_dir(directory):
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*a, **k) if False else super().__init__(*args, directory=str(directory), **kwargs)
        def log_message(self, format, *args):
            pass
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port

def main():
    httpd, port = serve_dir(ROOT)
    url = f"http://127.0.0.1:{port}/index.html"
    console_errors = []
    failed_requests = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path="/usr/bin/google-chrome",
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )

        # --- DESKTOP 1280x720 ---
        ctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        page.on("response", lambda r: failed_requests.append(f"{r.status} {r.url}") if r.status >= 400 else None)

        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => window.__IRON_THEATER__ && window.__IRON_THEATER__.ready === true", timeout=45000)
        # Pause continuous software RAF while we step & capture deterministic high-res frames
        page.evaluate("() => window.__IRON_THEATER__.setPaused(true)")
        time.sleep(0.3)

        # Step simulation 4.0s so units are maneuvering and fighting!
        page.evaluate("() => window.__IRON_THEATER__.stepSim(4.0, 0.05)")

        # 1. Soldier Close-Up — unobstructed view of Allied rifle squad in tactical combat pose!
        sol_pos = page.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            const squad = it.sim.units.filter(u => !u.dead && u.kind === 'infantry' && u.faction === 'ally');
            // Pick a soldier farthest from any vehicle so nothing blocks camera!
            const vehs = it.sim.units.filter(u => !u.dead && u.kind !== 'infantry');
            let best = squad[0], bestMinD = -1;
            for (const s of squad) {
                let md = 999;
                for (const v of vehs) md = Math.min(md, Math.hypot(v.x - s.x, v.z - s.z));
                if (md > bestMinD) { bestMinD = md; best = s; }
            }
            if (!best) return null;
            it.setCamera(best.x, best.z, 7.2, 0.55, 0.34);
            return { x: best.x, z: best.z, clearDist: Math.round(bestMinD) };
        }""")
        page.screenshot(path=str(QA_DIR / "v2_soldier_closeup.png"))
        print("1. v2_soldier_closeup.png:", sol_pos)

        # 2. Tank & Bridge Close-Up — MBT crossing Central Stone Viaduct cleanly with live muzzle flash & smoke!
        tank_pos = page.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            const t = it.sim.units.find(u => !u.dead && u.kind === 'mbt' && u.faction === 'ally');
            if (!t) return null;
            // Place tank squarely on Central Viaduct deck facing East for hero showcase
            t.x = -5.0; t.z = 0.0; t.yaw = Math.PI * 0.5; t.turretYaw = Math.PI * 0.46;
            it.sim.visualFactory.updateUnitVisual(t, 0.2);
            const mp = it.sim.visualFactory.getMuzzleWorldPos(t);
            it.vfx.spawnMuzzleFlash(mp.x, mp.y, mp.z, 1, 0, 1.25);
            it.vfx.spawnTracer(mp.x, mp.y, mp.z, mp.x + 18, mp.y - 0.3, mp.z + 1.5, true, true);
            it.vfx.spawnExplosion(12, 2.3, 1.5, 1.15, true);
            it.vfx.update(0.05);
            it.setCamera(-3.0, 0.0, 17.5, 0.62, 0.38);
            return { x: t.x, z: t.z };
        }""")
        page.screenshot(path=str(QA_DIR / "v2_tank_bridge_closeup.png"))
        print("2. v2_tank_bridge_closeup.png:", tank_pos)

        # 3. Village Destruction Close-Up — Intact church, damaged Town Hall with soft blast scorch, ruined corner house with 3D rubble & smoke!
        page.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            const b1 = it.village.buildings.find(b => b.id === 'b01');
            const b2 = it.village.buildings.find(b => b.id === 'b02');
            if (b1) b1.damage(120, it.vfx);
            if (b2) b2.damage(300, it.vfx);
            it.vfx.spawnSmoke(-22, 3.6, 11, 1.3, 0x35322e);
            it.vfx.update(0.18);
            it.setCamera(-26, 0, 36, 0.48, 0.56);
        }""")
        page.screenshot(path=str(QA_DIR / "v2_village_destruction.png"))
        print("3. v2_village_destruction.png captured")

        # 4. Mid-Altitude Tactical Combat (Company of Heroes 3 style!)
        page.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            it.sim.detonateShell(6, -3, 60, 6, 1.25);
            it.vfx.update(0.14);
            it.setCamera(-3, -2, 58, 0.40, 0.65);
        }""")
        page.screenshot(path=str(QA_DIR / "v2_tactical_combat.png"))
        print("4. v2_tactical_combat.png captured")

        # 5. Wide Theater Overview (WARNO style!)
        page.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            it.setCamera(0, -10, 126, 0.28, 0.78);
        }""")
        page.screenshot(path=str(QA_DIR / "v2_theater_overview.png"))
        print("5. v2_theater_overview.png captured")

        ctx.close()

        # --- MOBILE PORTRAIT 390x844 ---
        mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        mpage = mctx.new_page()
        mpage.on("console", lambda m: console_errors.append("MOB: " + m.text) if m.type == "error" else None)
        mpage.on("pageerror", lambda e: console_errors.append("MOB: " + str(e)))
        mpage.goto(url, wait_until="domcontentloaded", timeout=30000)
        mpage.wait_for_function("() => window.__IRON_THEATER__ && window.__IRON_THEATER__.ready === true", timeout=45000)
        mpage.evaluate("""() => {
            const it = window.__IRON_THEATER__;
            it.setPaused(true);
            it.stepSim(3.0, 0.05);
            it.sim.detonateShell(2, -1, 60, 6, 1.15);
            it.vfx.update(0.12);
            it.setCamera(-4, -2, 72, 0.38, 0.72);
        }""")
        mpage.screenshot(path=str(QA_DIR / "v2_theater_mobile.png"))
        print("6. v2_theater_mobile.png captured")

        hud_check = mpage.evaluate("""() => {
            const btns = Array.from(document.querySelectorAll('#cmd-dock button'));
            const bad = btns.filter(b => {
                const r = b.getBoundingClientRect();
                return r.left < 0 || r.right > window.innerWidth + 1 || r.width < 20;
            }).map(b => b.textContent.trim());
            return { total: btns.length, clipped: bad };
        }""")
        print("Mobile HUD check:", hud_check)

        mctx.close()
        browser.close()

    httpd.shutdown()
    print(f"CONSOLE ERRORS: {len(console_errors)}")
    for e in console_errors[:10]:
        print("  ERR:", e)
    print(f"FAILED REQUESTS: {len(failed_requests)}")
    for r in failed_requests[:10]:
        print("  4XX/5XX:", r)

if __name__ == "__main__":
    main()
