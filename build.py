#!/usr/bin/env python3
"""Compile Iron Theater 3D modular sources + local Three.js into a single self-contained index.html."""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
three_js = (ROOT / "vendor" / "three.min.js").read_text(encoding="utf-8")
style_css = (ROOT / "src" / "style.css").read_text(encoding="utf-8")

js_order = [
    "src/terrain3d.js",
    "src/world3d.js",
    "src/units3d.js",
    "src/effects3d.js",
    "src/audio.js",
    "src/sim.js",
    "src/ui.js",
    "src/main.js",
]
app_js = "\n\n".join((ROOT / p).read_text(encoding="utf-8") for p in js_order)

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Iron Theater — 3D Autonomous Warfare Simulator</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23232824'/%3E%3Crect x='6' y='6' width='20' height='20' rx='3' fill='%23d4953a'/%3E%3C/svg%3E" />
  <style>
{style_css}
  </style>
</head>
<body>
  <div id="viewport"></div>

  <!-- Top Command Bar -->
  <div id="top-hud">
    <div class="hud-panel" id="title-block">
      <span class="brand-dot"></span>
      <span class="brand-name">IRON THEATER</span>
      <div id="territory-wrap">
        <span class="score-blue" id="score-blue">3</span>
        <div id="frontline-bar">
          <div id="bar-blue" style="width:33%"></div>
          <div id="bar-red" style="width:33%"></div>
        </div>
        <span class="score-red" id="score-red">3</span>
      </div>
      <span id="clock-label">00:00</span>
    </div>

    <div class="hud-panel">
      <button class="mini-btn speed-btn" data-speed="0">❚❚</button>
      <button class="mini-btn speed-btn active" data-speed="1">1x</button>
      <button class="mini-btn speed-btn" data-speed="2">2x</button>
      <button class="mini-btn speed-btn" data-speed="4">4x</button>
      <button class="mini-btn" id="btn-doctrine" title="Theater Doctrine">BAL</button>
      <button class="mini-btn" id="btn-audio" title="Battlefield Audio">SFX</button>
    </div>
  </div>

  <!-- Right-Side Camera Controls -->
  <div id="cam-rail">
    <button class="cam-btn" id="cam-in" title="Zoom In">+</button>
    <button class="cam-btn" id="cam-out" title="Zoom Out">−</button>
    <button class="cam-btn" id="cam-overview" title="Theater Overview">WIDE</button>
    <button class="cam-btn" id="cam-town" title="Kestrel Town & Bridge">TOWN</button>
    <button class="cam-btn" id="cam-rot-l" title="Orbit Left">⟲</button>
    <button class="cam-btn" id="cam-rot-r" title="Orbit Right">⟳</button>
  </div>

  <!-- Unit / Objective Inspector -->
  <div id="inspector">
    <div class="insp-head">
      <span class="insp-title" id="insp-title">Formation</span>
      <button class="insp-close" id="insp-close">✕</button>
    </div>
    <div id="insp-body"></div>
  </div>

  <!-- Live Radio Ticker -->
  <div id="radio-feed"><span class="tag">COMMS</span><span id="radio-text">Theater active — Blue Coalition & Red Syndicate engaged across valley</span></div>

  <!-- Bottom Commander Order Bar -->
  <div id="bottom-hud">
    <div id="order-bar">
      <button class="order-btn active" data-order="inspect">INSPECT</button>
      <button class="order-btn" data-order="assault">ASSAULT</button>
      <button class="order-btn" data-order="defend">DEFEND</button>
      <button class="order-btn" data-order="recon">RECON</button>
      <button class="order-btn arty" data-order="arty">ARTY</button>
      <button class="order-btn" data-order="reserves">RESERVES</button>
      <button class="order-btn" data-order="retreat">RETREAT</button>
    </div>
  </div>

  <script>
{three_js}
  </script>
  <script>
{app_js}
  </script>
</body>
</html>
"""

out = ROOT / "index.html"
out.write_text(html, encoding="utf-8")
print(f"Built {out} ({len(html):,} bytes)")
