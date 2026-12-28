// src/ui.js — Commander HUD, Order Modes, Speed/Doctrine Controls & Unit Inspector
(function(G) {
  'use strict';

  function createUI(callbacks) {
    let activeOrder = 'inspect';
    let simSpeed = 1;
    let inspectedUnit = null;
    let inspectedObj = null;

    const elBlueScore = document.getElementById('score-blue');
    const elRedScore = document.getElementById('score-red');
    const elBarBlue = document.getElementById('bar-blue');
    const elBarRed = document.getElementById('bar-red');
    const elClock = document.getElementById('clock-label');
    const elRadioText = document.getElementById('radio-text');
    const elInspector = document.getElementById('inspector');
    const elInspTitle = document.getElementById('insp-title');
    const elInspBody = document.getElementById('insp-body');
    const elDocBtn = document.getElementById('btn-doctrine');
    const elAudioBtn = document.getElementById('btn-audio');

    const orderBtns = document.querySelectorAll('.order-btn');
    const speedBtns = document.querySelectorAll('.speed-btn');

    function setOrderMode(mode) {
      activeOrder = mode;
      orderBtns.forEach(b => b.classList.toggle('active', b.dataset.order === mode));
      if (callbacks.onOrderMode) callbacks.onOrderMode(mode);
    }

    orderBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setOrderMode(btn.dataset.order);
      });
    });

    speedBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        simSpeed = Number(btn.dataset.speed);
        speedBtns.forEach(b => b.classList.toggle('active', Number(b.dataset.speed) === simSpeed));
        if (callbacks.onSpeed) callbacks.onSpeed(simSpeed);
      });
    });

    const doctrines = ['balanced', 'aggressive', 'defensive'];
    const docLabels = { balanced: 'BAL', aggressive: 'AGGRO', defensive: 'DEF' };
    let docIdx = 0;
    elDocBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      docIdx = (docIdx + 1) % doctrines.length;
      const d = doctrines[docIdx];
      elDocBtn.textContent = docLabels[d];
      if (callbacks.onDoctrine) callbacks.onDoctrine(d);
    });

    elAudioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (callbacks.onToggleAudio) {
        const on = callbacks.onToggleAudio();
        elAudioBtn.classList.toggle('active', on);
        elAudioBtn.textContent = on ? 'SFX ON' : 'SFX';
      }
    });

    document.getElementById('insp-close').addEventListener('click', (e) => {
      e.stopPropagation();
      clearInspection();
    });

    // Camera rail buttons
    document.getElementById('cam-in').addEventListener('click', () => callbacks.onCamAction('zoomIn'));
    document.getElementById('cam-out').addEventListener('click', () => callbacks.onCamAction('zoomOut'));
    document.getElementById('cam-overview').addEventListener('click', () => callbacks.onCamAction('overview'));
    document.getElementById('cam-town').addEventListener('click', () => callbacks.onCamAction('town'));
    document.getElementById('cam-rot-l').addEventListener('click', () => callbacks.onCamAction('rotL'));
    document.getElementById('cam-rot-r').addEventListener('click', () => callbacks.onCamAction('rotR'));

    function clearInspection() {
      if (inspectedUnit) inspectedUnit.selected = false;
      inspectedUnit = null;
      inspectedObj = null;
      elInspector.classList.remove('visible');
    }

    function inspectUnit(u) {
      clearInspection();
      inspectedUnit = u;
      u.selected = true;
      elInspector.classList.add('visible');
      renderInspector();
    }

    function inspectObjective(o) {
      clearInspection();
      inspectedObj = o;
      elInspector.classList.add('visible');
      renderInspector();
    }

    function renderInspector() {
      if (inspectedUnit) {
        if (inspectedUnit.dead) { clearInspection(); return; }
        const u = inspectedUnit;
        const pct = Math.max(0, Math.round((u.hp / u.maxHp) * 100));
        const fac = u.faction === 'blue' ? 'Blue Coalition' : 'Red Syndicate';
        const col = u.faction === 'blue' ? '#4670a6' : '#c2483e';
        elInspTitle.textContent = u.name + ' (' + fac + ')';
        elInspBody.innerHTML =
          '<div class="insp-row"><span>AI Status</span><span class="insp-state">' + u.state.replace('_', ' ') + '</span></div>' +
          '<div class="insp-row"><span>Cover</span><span>' + (u.inCover ? 'In Cover (' + Math.round(u.coverBonus * 100) + '%)' : 'Open Ground') + '</span></div>' +
          '<div class="insp-row"><span>Morale / Kills</span><span>' + Math.round(u.morale) + '% · ' + u.kills + ' K</span></div>' +
          '<div class="insp-hp-bg"><div class="insp-hp-fill" style="width:' + pct + '%;background:' + col + '"></div></div>';
      } else if (inspectedObj) {
        const o = inspectedObj;
        elInspTitle.textContent = o.name;
        const ownerTxt = o.owner === 'blue' ? 'Blue Coalition' : o.owner === 'red' ? 'Red Syndicate' : 'Contested / Neutral';
        elInspBody.innerHTML =
          '<div class="insp-row"><span>Control</span><span class="insp-state">' + ownerTxt + '</span></div>' +
          '<div class="insp-row"><span>Logistics Value</span><span>+' + o.supply + ' Supply/s</span></div>' +
          '<div class="insp-row"><span>Status</span><span>' + (o.contested ? 'ACTIVE COMBAT' : 'Sector Hold') + '</span></div>';
      }
    }

    function updateHUD(world, sim) {
      let blueObj = 0, redObj = 0;
      for (const o of world.objectives) {
        if (o.owner === 'blue') blueObj++;
        else if (o.owner === 'red') redObj++;
      }
      const total = world.objectives.length;
      elBlueScore.textContent = blueObj;
      elRedScore.textContent = redObj;
      elBarBlue.style.width = ((blueObj / total) * 100) + '%';
      elBarRed.style.width = ((redObj / total) * 100) + '%';

      const t = Math.floor(sim.getBattleTime());
      const mm = String(Math.floor(t / 60)).padStart(2, '0');
      const ss = String(t % 60).padStart(2, '0');
      elClock.textContent = mm + ':' + ss;

      if (inspectedUnit || inspectedObj) renderInspector();
    }

    function setRadioMessage(msg) {
      elRadioText.textContent = msg;
    }

    return {
      getOrderMode: () => activeOrder,
      setOrderMode,
      getSpeed: () => simSpeed,
      inspectUnit,
      inspectObjective,
      clearInspection,
      updateHUD,
      setRadioMessage
    };
  }

  G.UI = { createUI };
})(window.IronTheater = window.IronTheater || {});
