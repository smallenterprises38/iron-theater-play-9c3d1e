#!/usr/bin/env python3
"""Gameplay realism v1: load index.html in headless Chromium, run the skirmish, capture screenshots and console errors."""
import functools, http.server, json, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "qa" / "gameplay-realism-v1"
OUT.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

def snapshot_summary(page):
    return page.evaluate("""() => {
      const s = window.__IRON_THEATER__.getGameplaySnapshot();
      const alive = s.units.filter(u => !u.dead);
      const byKind = {};
      for (const u of alive) byKind[u.kind] = (byKind[u.kind] || 0) + 1;
      return { tick: s.tick, time: s.time, units: s.units.length, alive: alive.length, byKind,
               damaged: s.units.filter(u => u.hp < u.maxHp).length,
               ranges: Object.fromEntries(alive.map(u => [u.kind, u.range])) };
    }""")

def main():
    handler = functools.partial(Quiet, directory=str(ROOT))
    report = {"pages": {}}
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True,
                args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            for name, path, w, h in [("desktop", "/index.html?seed=2026", 1280, 720), ("mobile", "/index.html?seed=2026", 852, 393)]:
                errors = []
                page = browser.new_page(viewport={"width": w, "height": h})
                page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
                page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" else None)
                page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url}") if r.status >= 400 and not r.url.endswith("favicon.ico") else None)
                page.on("requestfailed", lambda r: errors.append(f"requestfailed: {r.url} {r.failure}"))
                page.goto(base + path, wait_until="load")
                page.wait_for_function("window.__IRON_THEATER__ && window.__IRON_THEATER__.ready", timeout=120000)
                page.wait_for_timeout(3000)
                start = snapshot_summary(page)
                page.screenshot(path=str(OUT / f"{name}-start.png"))
                # Let the skirmish run in real time, then step deterministically to 90 s of sim time.
                page.wait_for_timeout(15000)
                mid = snapshot_summary(page)
                page.screenshot(path=str(OUT / f"{name}-skirmish-live.png"))
                page.evaluate("window.__IRON_THEATER__.stepSim(60)")
                page.wait_for_timeout(500)
                end = snapshot_summary(page)
                page.screenshot(path=str(OUT / f"{name}-after-60s-step.png"))
                if name == "desktop":
                    page.evaluate("window.__IRON_THEATER__.sim.issueOrder('arty', -2, -5)")
                    page.evaluate("window.__IRON_THEATER__.stepSim(3)")
                    page.wait_for_timeout(300)
                    page.screenshot(path=str(OUT / "desktop-fire-mission.png"))
                    page.evaluate("window.__IRON_THEATER__.stepSim(60)")
                    late = snapshot_summary(page)
                    page.screenshot(path=str(OUT / "desktop-late-battle.png"))
                else:
                    late = None
                report["pages"][name] = {"start": start, "afterLive": mid, "afterStep": end, "late": late, "errors": errors}
                page.close()
            browser.close()
    report["totalErrors"] = sum(len(v["errors"]) for v in report["pages"].values())
    (OUT / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))

if __name__ == "__main__":
    main()
