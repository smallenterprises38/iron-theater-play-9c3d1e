#!/usr/bin/env python3
"""Playwright headless Chromium QA capture for Iron Theater P0 150x150m Vertical Slice."""
import functools, http.server, json, pathlib, socketserver, threading, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path("/workspace/games/iron-theater")
OUT = ROOT / "qa"

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

def main():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    errors = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist", "--no-sandbox",
            ])
            try:
                page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
                page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
                page.on("requestfailed", lambda r: errors.append(f"netfail: {r.url} ({r.failure})"))

                t0 = time.monotonic()
                url = f"http://127.0.0.1:{port}/demo.html?quality=desktop&seed=20260417"
                page.goto(url, wait_until="domcontentloaded", timeout=120000)
                page.wait_for_function("() => window.__DEMO__ && window.__DEMO__.ready", timeout=180000)
                page.evaluate("() => window.__DEMO__.setPaused(true)")
                print(f"Booted in {time.monotonic() - t0:.2f}s", flush=True)

                shots = [
                    ("overview", "v3_overview.png", False),
                    ("village",  "v3_mid_tactical.png", False),
                    ("tank",     "v3_tank_closeup.png", True),
                    ("squad",    "v3_squad_closeup.png", False),
                ]
                for cam, fname, fire_salvo in shots:
                    page.evaluate("""([cam, fire]) => {
                        window.__DEMO__.setCamera(cam);
                        if (fire) window.__DEMO__.triggerSalvo();
                        window.__DEMO__.stepAndRender(fire ? 0.04 : 0.06);
                    }""", [cam, fire_salvo])
                    out_path = OUT / fname
                    page.screenshot(path=str(out_path), timeout=180000)
                    print(f"Captured {out_path}", flush=True)

                stats = page.evaluate("() => window.__DEMO__.getStats()")
                print("STATS:", json.dumps(stats), flush=True)
                real_errors = [e for e in errors if "favicon.ico" not in e]
                print("ERRORS:", len(real_errors), real_errors, flush=True)
                assert not real_errors, f"Browser errors: {real_errors}"
                assert stats["handAttached"] == 4, f"Expected 4 handAttached, got {stats['handAttached']}"
            finally:
                browser.close()
    finally:
        server.shutdown()

if __name__ == "__main__":
    main()
