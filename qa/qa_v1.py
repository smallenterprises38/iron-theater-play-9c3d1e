#!/usr/bin/env python3
"""Playwright QA & visual verification for Iron Theater v1.0 (3D WebGL / Three.js)."""
import http.server
import pathlib
import socketserver
import threading
import time
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
QA_DIR = ROOT / "qa"

def serve_dir(directory):
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)
        def log_message(self, format, *args):
            pass
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port

def count_cyan_teal_pixels(img_path):
    """Strict check: flag any vivid cyan/teal pixels (G > 135, B > 145, R < 95, and B+G significantly > 2*R)."""
    im = Image.open(img_path).convert("RGB")
    px = im.load()
    w, h = im.size
    cyan = 0
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            if g > 135 and b > 145 and r < 95 and (g - r) > 45 and (b - r) > 55:
                cyan += 1
    return cyan

def check_clipped_buttons(page):
    return page.evaluate("""() => {
        const vw = window.innerWidth, vh = window.innerHeight;
        const clipped = [];
        document.querySelectorAll('button').forEach(btn => {
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
                clipped.push({ text: btn.textContent.trim(), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], vw, vh });
            }
        });
        return clipped;
    }""")

def main():
    httpd, port = serve_dir(ROOT)
    url = f"http://127.0.0.1:{port}/index.html"
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist"
            ]
        )

        # 1. Landscape Theater Overview + Town & Bridge Close-Up
        page = browser.new_page(viewport={"width": 960, "height": 540})
        page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
        page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))

        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_function("() => !!window.IRON_THEATER", timeout=20000)

        # Let autonomous war unfold for 6.5 simulated seconds
        page.evaluate("() => window.IRON_THEATER.stepSim(6.5)")
        state1 = page.evaluate("() => window.IRON_THEATER.getState()")
        print("State after 6.5s war:", state1)
        assert state1["unitCount"] >= 30, f"Expected active armies, got {state1['unitCount']}"
        assert state1["stats"]["shotsFired"] > 10, f"Expected active combat shots, got {state1['stats']['shotsFired']}"

        # Check HUD buttons in 844x390 landscape
        page.set_viewport_size({"width": 844, "height": 390})
        time.sleep(0.25)
        clipped_land = check_clipped_buttons(page)
        print("Clipped buttons (844x390 landscape):", clipped_land)

        # Shot 1: Wide 3D Theater Overview (full battlefield valley)
        page.set_viewport_size({"width": 1024, "height": 600})
        page.evaluate("() => window.IRON_THEATER.setCamera(0, 0, 265, 0.04)")
        time.sleep(0.35)
        shot_theater = QA_DIR / "v1_theater_zoom_out.png"
        page.screenshot(path=str(shot_theater))

        # Shot 2: Super crisp 3D close-up of Kestrel Town, Stone Bridge, River, Trees & Fighting Tanks/Soldiers!
        page.evaluate("() => { window.IRON_THEATER.issueOrder('assault', -8, 4); window.IRON_THEATER.stepSim(2.5); window.IRON_THEATER.setCamera(-14, 5, 62, 0.38); }")
        time.sleep(0.35)
        shot_town = QA_DIR / "v1_tactical_zoom_in.png"
        page.screenshot(path=str(shot_town))

        # Shot 3: Ultra close-up on articulated 3D soldiers & MBT tank in combat
        page.evaluate("() => { window.IRON_THEATER.setCamera(-26, 6, 34, 0.45); }")
        time.sleep(0.3)
        shot_close = QA_DIR / "v1_soldier_closeup.png"
        page.screenshot(path=str(shot_close))

        # 2. Mobile Portrait (390x844) Commander Orders & Artillery Strike
        page.set_viewport_size({"width": 390, "height": 844})
        time.sleep(0.25)
        clipped_port = check_clipped_buttons(page)
        print("Clipped buttons (390x844 portrait):", clipped_port)

        page.evaluate("""() => {
            window.IRON_THEATER.issueOrder('assault', 12, 4);
            window.IRON_THEATER.issueOrder('arty', 24, 6);
            window.IRON_THEATER.selectUnitByFaction('blue');
            window.IRON_THEATER.stepSim(1.8);
            window.IRON_THEATER.setCamera(-4, 6, 98, 0.22);
        }""")
        time.sleep(0.35)
        shot_orders = QA_DIR / "v1_commander_orders.png"
        page.screenshot(path=str(shot_orders))

        state2 = page.evaluate("() => window.IRON_THEATER.getState()")
        print("Final state:", state2)

        browser.close()
    httpd.shutdown()

    # Check cyan/teal pixels across all screenshots
    for sp in [shot_theater, shot_town, shot_close, shot_orders]:
        c = count_cyan_teal_pixels(sp)
        print(f"Cyan/teal pixels in {sp.name}: {c}")
        assert c == 0, f"Found {c} cyan/teal pixels in {sp.name}!"

    assert len(errors) == 0, f"Browser errors found: {errors}"
    assert len(clipped_land) == 0, f"Clipped landscape buttons: {clipped_land}"
    assert len(clipped_port) == 0, f"Clipped portrait buttons: {clipped_port}"
    print("ALL QA ASSERTIONS PASSED!")

if __name__ == "__main__":
    main()
