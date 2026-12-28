export class HUDController {
  constructor(sim, audio, cameraCtrl, getUnitPose = null) {
    this.sim = sim;
    this.audio = audio;
    this.cameraCtrl = cameraCtrl;
    this.getUnitPose = getUnitPose;
    this.armedOrder = 'inspect';

    this.elClock = document.getElementById('hud-clock');
    this.elAlly = document.getElementById('hud-ally-count');
    this.elEnemy = document.getElementById('hud-enemy-count');
    this.elSectors = document.getElementById('sector-strip');
    this.elBanner = document.getElementById('order-banner');
    this.elBannerText = document.getElementById('order-banner-text');
    this.elFeed = document.getElementById('combat-feed');
    this.elInsp = document.getElementById('inspector-card');
    this.elInspTitle = document.getElementById('insp-title');
    this.elInspFac = document.getElementById('insp-faction');
    this.elInspMeta = document.getElementById('insp-meta');
    this.elInspHp = document.getElementById('insp-hp-fill');

    this._buildSectorChips();
    this._bindControls();
  }

  _buildSectorChips() {
    this.sectorEls = [];
    this.elSectors.innerHTML = '';
    for (const s of this.sim.sectors) {
      const btn = document.createElement('button');
      btn.className = 'sec-chip ' + s.owner;
      btn.innerHTML = '<span class="sdot"></span><span>' + s.name + '</span>';
      btn.addEventListener('click', () => {
        this.cameraCtrl.focusOn(s.x, s.z, 46);
      });
      this.elSectors.appendChild(btn);
      this.sectorEls.push({ sector: s, el: btn });
    }
  }

  _bindControls() {
    this.cmdBtns = Array.from(document.querySelectorAll('.cmd-btn'));
    for (const btn of this.cmdBtns) {
      btn.addEventListener('click', () => this.selectOrder(btn.dataset.order));
    }

    const docBtns = Array.from(document.querySelectorAll('.doc-btn'));
    for (const btn of docBtns) {
      btn.addEventListener('click', () => {
        docBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.sim.doctrine = btn.dataset.doc;
        this.pushFeed('Doctrine switched to ' + btn.textContent + '.', 'ally');
      });
    }

    document.getElementById('btn-cancel-order').addEventListener('click', () => this.selectOrder('inspect'));

    const btnAudio = document.getElementById('btn-audio');
    btnAudio.addEventListener('click', () => {
      const on = this.audio.toggle();
      btnAudio.classList.toggle('on', on);
      btnAudio.textContent = on ? 'SFX ON' : 'SFX';
    });

    // Keyboard shortcuts 1-7 & ESC
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.selectOrder('inspect');
      const map = { '1': 'inspect', '2': 'assault', '3': 'defend', '4': 'recon', '5': 'arty', '6': 'reserves', '7': 'retreat' };
      if (map[e.key]) this.selectOrder(map[e.key]);
    });
  }

  selectOrder(order) {
    if (order === 'reserves' || order === 'retreat') {
      this.sim.issueOrder(order, 0, 0);
      this.selectOrder('inspect');
      return;
    }
    this.armedOrder = order;
    for (const b of this.cmdBtns) {
      b.classList.toggle('active', b.dataset.order === order);
    }
    if (order === 'inspect') {
      this.elBanner.classList.add('hidden');
    } else {
      const hints = {
        assault: 'ASSAULT: Tap battlefield to launch coordinated push',
        defend:  'DEFEND: Tap position to dig in & hold line',
        recon:   'RECON: Tap sector for forward scouting',
        arty:    '155mm ARTILLERY: Tap target zone for fire mission',
      };
      this.elBannerText.textContent = hints[order] || 'Tap battlefield';
      this.elBanner.classList.remove('hidden');
    }
  }

  handleWorldClick(wx, wz) {
    if (this.armedOrder !== 'inspect') {
      this.sim.issueOrder(this.armedOrder, wx, wz);
      this.selectOrder('inspect');
      return;
    }
    // Select nearest living unit within 7m
    let best = null, bestD = 7.0;
    for (const u of this.sim.units) {
      if (u.dead) continue;
      const pose = this.getUnitPose ? this.getUnitPose(u.id) : u;
      if (!pose || pose.dead) continue;
      const d = Math.hypot(pose.x - wx, pose.z - wz);
      if (d < bestD) { bestD = d; best = u; }
    }
    this.sim.selectedUnit = best;
    this._updateInspector();
  }

  pushFeed(text, faction = '') {
    const item = document.createElement('div');
    item.className = 'feed-item ' + faction;
    item.textContent = text;
    this.elFeed.appendChild(item);
    while (this.elFeed.children.length > 4) {
      this.elFeed.removeChild(this.elFeed.firstChild);
    }
    setTimeout(() => { if (item.parentNode) item.remove(); }, 7500);
  }

  _updateInspector() {
    const u = this.sim.selectedUnit;
    if (!u || u.dead) {
      this.elInsp.classList.add('hidden');
      return;
    }
    this.elInsp.classList.remove('hidden');
    this.elInspTitle.textContent = u.name.toUpperCase();
    this.elInspFac.textContent = u.faction === 'ally' ? 'ALLIED' : 'OPPOSING';
    this.elInspFac.className = 'insp-tag ' + u.faction;
    const status = u.inCombat ? 'Engaging hostile' : (Math.hypot(u.vx, u.vz) > 0.5 ? 'Maneuvering' : 'Holding position');
    this.elInspMeta.textContent = status + ' • HP ' + Math.ceil(u.hp) + '/' + u.maxHp;
    this.elInspHp.style.width = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100)) + '%';
  }

  update() {
    const mins = Math.floor(this.sim.time / 60);
    const secs = Math.floor(this.sim.time % 60);
    this.elClock.textContent = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');

    let a = 0, e = 0;
    for (const u of this.sim.units) {
      if (u.dead) continue;
      if (u.faction === 'ally') a++; else e++;
    }
    this.elAlly.textContent = String(a);
    this.elEnemy.textContent = String(e);

    for (const item of this.sectorEls) {
      item.el.className = 'sec-chip ' + (item.sector.owner === 'neutral' ? 'contested' : item.sector.owner);
    }

    // Cooldown visual state
    for (const b of this.cmdBtns) {
      if (b.dataset.order === 'arty') b.classList.toggle('cooldown', this.sim.artyCooldown > 0);
      if (b.dataset.order === 'reserves') b.classList.toggle('cooldown', this.sim.reservesCooldown > 0);
    }

    this._updateInspector();
  }
}
