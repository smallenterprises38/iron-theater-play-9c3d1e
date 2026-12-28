#!/usr/bin/env python3
import time, threading, http.server, socketserver
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path("/workspace/games/iron-theater")
QA = ROOT / "qa"
QA.mkdir(parents=True, exist_ok=True)

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def log_message(self, format, *args):
        pass

httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
port = httpd.server_address[1]
t = threading.Thread(target=httpd.serve_forever, daemon=True)
t.start()

errors = []
failed_reqs = []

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
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("console", lambda m: errors.append(f"[console.{m.type}] {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.on("response", lambda r: failed_reqs.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    t0 = time.time()
    page.goto(f"http://127.0.0.1:{port}/demo.html", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("() => window.__DEMO__ && window.__DEMO__.ready === true", timeout=90000)
    load_sec = time.time() - t0
    print(f"Loaded in {load_sec:.2f}s")

    # Wait for loader fade & initial frames + first combat burst
    page.wait_for_timeout(2500)
    stats = page.evaluate("() => window.__DEMO__.getStats()")
    print("Render stats:", stats)

    # 1. Bird's-Eye Overview (with active smoke/combat)
    page.evaluate("() => { window.__DEMO__.setCamera('overview'); window.__DEMO__.spawnExplosionNow(); }")
    page.wait_for_timeout(700)
    page.screenshot(path=str(QA / "demo_overview.png"))
    print("Captured demo_overview.png")

    # 2. Tank Close-Up (trigger salvo right before capture so we see muzzle blast + full Abrams detail)
    page.evaluate("() => { window.__DEMO__.setCamera('tank'); }")
    page.wait_for_timeout(400)
    page.evaluate("() => { window.__DEMO__.triggerSalvo(); }")
    page.wait_for_timeout(120)
    page.screenshot(path=str(QA / "demo_tank_closeup.png"))
    print("Captured demo_tank_closeup.png")

    # 3. Squad Close-Up
    page.evaluate("() => { window.__DEMO__.setCamera('squad'); }")
    page.wait_for_timeout(600)
    page.screenshot(path=str(QA / "demo_squad_closeup.png"))
    print("Captured demo_squad_closeup.png")

    # 4. Combat VFX Action Shot (impact explosion + billowing dark smoke + debris)
    page.evaluate("() => { window.__DEMO__.setCamera('combat'); window.__DEMO__.spawnExplosionNow(); }")
    page.wait_for_timeout(420)
    page.screenshot(path=str(QA / "demo_combat_vfx.png"))
    print("Captured demo_combat_vfx.png")

    browser.close()

httpd.shutdown()
print(f"Console errors: {len(errors)}")
for e in errors[:10]: print(" ", e)
print(f"Failed requests: {len(failed_reqs)}")
for f in failed_reqs[:10]: print(" ", f)
