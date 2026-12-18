(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const screens = Array.from(document.querySelectorAll('.screen'));
  const loadingScreen = $('loading-screen');
  const hud = $('hud');
  const soundButton = $('sound-button');
  const pauseButton = $('pause-button');
  const shieldIndicator = $('shield-indicator');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    mode: 'menu',
    level: 1,
    elapsed: 0,
    wave: 1,
    waveDuration: 16,
    waveCount: 3,
    score: 0,
    bestScore: 0,
    health: 100,
    combo: 0,
    bestCombo: 0,
    comboTimer: 0,
    shieldAngle: -Math.PI / 2,
    shieldOn: false,
    energy: 100,
    spawnTimer: 1.6,
    hazards: [],
    particles: [],
    stars: [],
    impactFlash: 0,
    stationPulse: 0,
    time: 0,
    selectedLevel: 1,
    muted: false,
    audio: null,
    ambient: null,
    toastTimeout: null,
    lastFrame: 0,
    hasDrawn: false,
    dpr: 1,
    width: 0,
    height: 0,
    backgroundGradient: null,
    nebulaGradient: null,
    menuSunGradient: null,
    pointer: { x: 0, y: 0, active: false },
    keyboardAimKeys: new Set(),
    menuDrift: 0
  };

  const config = {
    1: { waves: 3, waveDuration: 16, spawnBase: 2.55, spawnFloor: 1.35, speed: 63, damage: 34, initialSpawn: 1.8 },
    2: { waves: 4, waveDuration: 17, spawnBase: 1.65, spawnFloor: 0.72, speed: 91, damage: 34, initialSpawn: 1.1 },
    3: { waves: 5, waveDuration: 16, spawnBase: 1.55, spawnFloor: .95, speed: 86, damage: 34, initialSpawn: 1.25 }
  };
  const missionNames = { 1: 'SHIELD TRAINING', 2: 'SOLAR STORM', 3: 'ECLIPSE PROTOCOL' };
  const aimKeyDirections = {
    ArrowLeft: [-1, 0],
    KeyA: [-1, 0],
    ArrowRight: [1, 0],
    KeyD: [1, 0],
    ArrowUp: [0, -1],
    KeyW: [0, -1],
    ArrowDown: [0, 1],
    KeyS: [0, 1]
  };
  const bestScoreKey = 'solar-shield-best-score';

  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const formatScore = (score) => String(score).padStart(6, '0');
  const wrapAngle = (angle) => {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  };
  function readBestScore() {
    try {
      const saved = window.localStorage.getItem(bestScoreKey);
      if (saved === null) return 0;
      const score = Number(saved);
      if (Number.isSafeInteger(score) && score >= 0) return score;
      console.warn('Ignoring invalid saved Solar Shield score.');
      return 0;
    } catch (error) {
      console.error('Unable to load the saved Solar Shield score.', error);
      return 0;
    }
  }

  state.bestScore = readBestScore();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = rect.width;
    state.height = rect.height;
    canvas.width = Math.round(rect.width * state.dpr);
    canvas.height = Math.round(rect.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    state.backgroundGradient = ctx.createRadialGradient(
      rect.width * .54, rect.height * .49, 5,
      rect.width * .54, rect.height * .49, Math.max(rect.width, rect.height) * .68
    );
    state.backgroundGradient.addColorStop(0, '#111d35');
    state.backgroundGradient.addColorStop(.42, '#0a1225');
    state.backgroundGradient.addColorStop(1, '#060a15');
    state.nebulaGradient = ctx.createRadialGradient(
      rect.width * .77, rect.height * .47, 0,
      rect.width * .77, rect.height * .47, Math.min(rect.width, rect.height) * .5
    );
    state.nebulaGradient.addColorStop(0, 'rgba(58, 103, 180, .09)');
    state.nebulaGradient.addColorStop(1, 'rgba(25, 45, 93, 0)');
    state.menuSunGradient = ctx.createRadialGradient(
      rect.width * .91, rect.height * .18, 0,
      rect.width * .91, rect.height * .18, Math.min(rect.width, rect.height) * .23
    );
    state.menuSunGradient.addColorStop(0, 'rgba(255, 137, 82, .13)');
    state.menuSunGradient.addColorStop(1, 'rgba(255, 112, 67, 0)');
    state.stars = Array.from({ length: Math.round(rect.width * rect.height / 5600) }, () => ({
      x: Math.random() * rect.width,
      y: Math.random() * rect.height,
      r: rand(.35, 1.4),
      alpha: rand(.16, .8),
      phase: rand(0, Math.PI * 2),
      speed: rand(.3, 1.1)
    }));
    state.pointer.x = rect.width / 2;
    state.pointer.y = rect.height / 2;
  }

  function getCenter() {
    return { x: state.width * .5, y: state.height * .53 };
  }

  function stationRadius() {
    return clamp(Math.min(state.width, state.height) * .052, 24, 42);
  }

  function showScreen(id) {
    screens.forEach((screen) => screen.classList.toggle('active', screen.id === id));
    if (id === 'menu-screen') $('start-button').focus();
    else if (id === 'level-screen') document.querySelector('.level-option.selected').focus();
    else if (id === 'how-screen') document.querySelector('#how-screen .back-button').focus();
  }

  function updateHud() {
    const cfg = config[state.level];
    const remain = Math.max(0, cfg.waves * cfg.waveDuration - state.elapsed);
    $('hud-level').textContent = `LEVEL 0${state.level}`;
    $('hud-level-name').textContent = missionNames[state.level];
    $('hud-score').textContent = formatScore(state.score);
    $('hud-combo').textContent = `COMBO ×${Math.max(1, state.combo)}`;
    $('hud-health').textContent = `${Math.ceil(state.health)}%`;
    $('health-fill').style.width = `${state.health}%`;
    $('health-fill').style.background = state.health < 36
      ? 'linear-gradient(90deg, #ff635f, #ff9a66)'
      : 'linear-gradient(90deg, #44c7be, #79ecb1)';
    $('hud-wave').textContent = `${String(state.wave).padStart(2, '0')} / ${String(cfg.waves).padStart(2, '0')}`;
    $('hud-timer').textContent = `${String(Math.floor(remain / 60)).padStart(2, '0')}:${String(Math.floor(remain % 60)).padStart(2, '0')}`;
    $('hud-objective').textContent = ['HOLD THE LINE', 'STORM SURGE', 'ECLIPSE FRONT'][state.level - 1];
    $('shield-label').textContent = state.shieldOn ? `SHIELD ON · ${Math.ceil(state.energy)}%` : `SHIELD OFF · ${Math.ceil(state.energy)}%`;
    shieldIndicator.classList.toggle('on', state.shieldOn);
  }

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(state.toastTimeout);
    state.toastTimeout = setTimeout(() => el.classList.remove('show'), 1200);
  }

  function updateBestScoreDisplay() {
    const formatted = formatScore(state.bestScore);
    $('menu-best-score').textContent = formatted;
    $('result-best-score').textContent = formatted;
  }

  function recordBestScore() {
    if (state.score <= state.bestScore) return;
    state.bestScore = state.score;
    updateBestScoreDisplay();
    try {
      window.localStorage.setItem(bestScoreKey, String(state.bestScore));
    } catch (error) {
      console.error('Unable to save the Solar Shield score.', error);
      toast('BEST SCORE COULD NOT BE SAVED');
    }
  }

  function ensureAudio() {
    if (state.muted) return null;
    if (!state.audio) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      state.audio = new AudioContext();
      const master = state.audio.createGain();
      master.gain.value = .25;
      master.connect(state.audio.destination);
      state.audio.master = master;
    }
    if (state.audio.state === 'suspended') state.audio.resume();
    if (!state.ambient) {
      const ctxAudio = state.audio;
      const osc = ctxAudio.createOscillator();
      const filter = ctxAudio.createBiquadFilter();
      const gain = ctxAudio.createGain();
      osc.type = 'sine';
      osc.frequency.value = 48;
      filter.type = 'lowpass';
      filter.frequency.value = 115;
      gain.gain.value = .045;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctxAudio.master);
      osc.start();
      state.ambient = { osc, gain };
    }
    return state.audio;
  }

  function sound(type) {
    const audio = ensureAudio();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const settings = {
      activate: [420, 720, .14, 'sine'],
      block: [720, 260, .22, 'triangle'],
      damage: [155, 55, .34, 'sawtooth'],
      wave: [360, 560, .34, 'sine'],
      victory: [440, 880, .7, 'sine'],
      defeat: [240, 65, .6, 'triangle']
    }[type];
    if (!settings) return;
    osc.type = settings[3];
    osc.frequency.setValueAtTime(settings[0], now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(35, settings[1]), now + settings[2]);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(type === 'damage' ? .24 : .13, now + .015);
    gain.gain.exponentialRampToValueAtTime(.0001, now + settings[2]);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(now);
    osc.stop(now + settings[2] + .02);
  }

  function toggleSound() {
    state.muted = !state.muted;
    soundButton.textContent = state.muted ? '♩' : '♫';
    soundButton.setAttribute('aria-pressed', String(!state.muted));
    if (state.audio) {
      state.audio.master.gain.setTargetAtTime(state.muted ? 0 : .25, state.audio.currentTime, .08);
      if (state.muted && state.ambient) state.ambient.gain.gain.setTargetAtTime(0, state.audio.currentTime, .08);
      if (!state.muted && state.ambient) state.ambient.gain.gain.setTargetAtTime(.045, state.audio.currentTime, .08);
    }
    if (!state.muted) ensureAudio();
  }

  function setMode(mode) {
    state.mode = mode;
    const playing = mode === 'playing';
    hud.hidden = !playing;
    pauseButton.hidden = !playing;
    $('tutorial-hint').hidden = !(playing && state.level === 1 && state.elapsed < 8);
    if (mode === 'paused') showScreen('pause-screen');
    else if (mode === 'victory' || mode === 'defeat') {
      showScreen('result-screen');
      $('result-restart').focus();
    }
    else if (mode === 'menu') {
      showScreen('menu-screen');
      $('tutorial-hint').hidden = true;
    } else {
      screens.forEach((screen) => screen.classList.remove('active'));
    }
  }

  function beginGame(level) {
    ensureAudio();
    clearKeyboardAim();
    state.level = level;
    state.selectedLevel = level;
    state.elapsed = 0;
    state.wave = 1;
    state.score = 0;
    state.health = 100;
    state.combo = 0;
    state.bestCombo = 0;
    state.comboTimer = 0;
    state.energy = 100;
    state.shieldOn = false;
    state.shieldAngle = -Math.PI / 2;
    state.spawnTimer = config[level].initialSpawn;
    state.hazards.length = 0;
    state.particles.length = 0;
    state.impactFlash = 0;
    state.stationPulse = 0;
    state.waveDuration = config[level].waveDuration;
    state.waveCount = config[level].waves;
    pauseButton.textContent = 'Ⅱ';
    updateHud();
    setMode('playing');
  }

  function togglePause() {
    if (state.mode === 'playing') {
      clearKeyboardAim();
      updatePauseSummary();
      setMode('paused');
      pauseButton.hidden = true;
      $('resume-button').focus();
    } else if (state.mode === 'paused') {
      setMode('playing');
      pauseButton.hidden = false;
      pauseButton.focus();
      state.lastFrame = performance.now();
    }
  }

  function updatePauseSummary() {
    const cfg = config[state.level];
    $('pause-level').textContent = `LEVEL 0${state.level}`;
    $('pause-wave').textContent = `${String(state.wave).padStart(2, '0')} / ${String(cfg.waves).padStart(2, '0')}`;
    $('pause-health').textContent = `${Math.ceil(state.health)}%`;
    $('pause-score').textContent = formatScore(state.score);
  }

  function finishGame(won) {
    state.shieldOn = false;
    state.mode = won ? 'victory' : 'defeat';
    state.impactFlash = won ? 0 : .35;
    $('result-kicker').textContent = won ? 'MISSION REPORT / COMPLETE' : 'MISSION REPORT / LOST';
    $('result-title').innerHTML = won ? 'Orbit <em>secured.</em>' : 'Signal <em>lost.</em>';
    $('result-copy').textContent = won
      ? 'The outpost is still standing. The stars are yours tonight.'
      : 'The solar front breached the station. Helios-9 has gone dark.';
    $('result-score').textContent = formatScore(state.score);
    $('result-best-score').textContent = formatScore(state.bestScore);
    $('result-combo').textContent = `×${String(state.bestCombo).padStart(2, '0')}`;
    $('next-level').hidden = !(won && state.level < 3);
    if (won && state.level < 3) {
      $('next-level').querySelector('span').textContent = `PROCEED TO ${missionNames[state.level + 1]}`;
    }
    sound(won ? 'victory' : 'defeat');
    setMode(won ? 'victory' : 'defeat');
  }

  function spawnHazard(angle, speedScale, kind) {
    const c = getCenter();
    const outer = Math.hypot(state.width, state.height) * .55 + 35;
    const x = c.x + Math.cos(angle) * outer;
    const y = c.y + Math.sin(angle) * outer;
    const speed = config[state.level].speed * speedScale;
    const drift = kind === 'seeker'
      ? rand(-.025, .025)
      : state.level >= 2
        ? rand(state.level === 3 ? -.3 : -.22, state.level === 3 ? .3 : .22)
        : rand(-.045, .045);
    state.hazards.push({
      x, y, angle, speed, drift, kind,
      radius: kind === 'heavy' ? 8 : kind === 'seeker' ? 6.5 : rand(5, 7),
      turnRate: kind === 'seeker' ? .36 : 0,
      trail: [],
      wobble: rand(0, Math.PI * 2),
      passedShield: false,
      splitAt: kind === 'splitter' ? stationRadius() + 185 : 0,
      hasSplit: false
    });
  }

  function spawnWave() {
    const c = getCenter();
    const angle = rand(0, Math.PI * 2);
    const cfg = config[state.level];
    const progress = clamp((state.wave - 1) / (cfg.waves - 1 || 1), 0, 1);
    const speedRamp = state.level === 1 ? .34 : state.level === 2 ? .57 : .48;
    const speedScale = rand(.9, 1.13) + progress * speedRamp;
    const roll = Math.random();
    const kind = state.level === 3
      ? roll < .12 ? 'heavy' : roll < .38 ? 'splitter' : roll < .54 ? 'seeker' : 'flare'
      : state.level === 2 && roll < .18 ? 'heavy' : 'flare';
    spawnHazard(angle, speedScale, kind);
    if (state.level >= 2 && (state.wave > 1 || Math.random() < .28) && Math.random() < (state.level === 3 ? .55 : .57)) {
      const separation = rand(.42, 1.25) * (Math.random() < .5 ? -1 : 1);
      let extraKind;
      if (state.level === 3) {
        const extraRoll = Math.random();
        extraKind = extraRoll < .25 ? 'splitter' : extraRoll < .43 ? 'seeker' : extraRoll < .58 ? 'heavy' : 'flare';
      } else {
        extraKind = Math.random() < .25 ? 'heavy' : 'flare';
      }
      spawnHazard(wrapAngle(angle + separation), speedScale * rand(.88, 1.12), extraKind);
    }
    if (state.level === 1 && state.wave === 3 && Math.random() < .22) {
      spawnHazard(wrapAngle(angle + rand(1.3, 2.5) * (Math.random() < .5 ? -1 : 1)), speedScale * .92, 'flare');
    }
    if (state.level === 3 && state.wave >= 3 && Math.random() < .12) {
      spawnHazard(wrapAngle(angle + rand(1.4, 2.5) * (Math.random() < .5 ? -1 : 1)), speedScale * .94, 'flare');
    }
    const spawnRate = cfg.spawnBase - progress * (cfg.spawnBase - cfg.spawnFloor);
    state.spawnTimer = rand(spawnRate * .77, spawnRate * 1.22);
    if (state.level === 2) state.spawnTimer *= rand(.78, 1.12);
    if (state.level === 3) state.spawnTimer *= rand(.88, 1.15);
  }

  function addBurst(x, y, color, count, force) {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(force * .24, force);
      state.particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: rand(.22, .65), max: .65, size: rand(1, 3.2), color
      });
    }
  }

  function resolveBlock(index, hazard) {
    state.hazards.splice(index, 1);
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.comboTimer = 4;
    const multiplier = Math.min(8, 1 + Math.floor((state.combo - 1) / 3));
    state.score += 100 * multiplier + (hazard.kind === 'heavy' ? 50 : 0);
    recordBestScore();
    state.energy = Math.max(0, state.energy - (hazard.kind === 'heavy' ? 10 : 7));
    state.stationPulse = .38;
    addBurst(hazard.x, hazard.y, '#81eaff', 19, 110);
    sound('block');
    if (state.combo === 3 || state.combo === 6 || state.combo === 9) toast(`COMBO ×${multiplier}`);
    updateHud();
  }

  function resolveHit(index, hazard) {
    state.hazards.splice(index, 1);
    state.health = Math.max(0, state.health - config[state.level].damage);
    state.combo = 0;
    state.comboTimer = 0;
    state.impactFlash = .42;
    state.stationPulse = .45;
    addBurst(hazard.x, hazard.y, '#ff704f', 28, 145);
    sound('damage');
    toast('STATION IMPACT');
    updateHud();
    if (state.health <= 0) finishGame(false);
  }

  function updateGame(dt) {
    state.elapsed += dt;
    const cfg = config[state.level];
    const currentWave = Math.min(cfg.waves, Math.floor(state.elapsed / cfg.waveDuration) + 1);
    if (currentWave > state.wave) {
      state.wave = currentWave;
      sound('wave');
      toast(`WAVE ${String(state.wave).padStart(2, '0')} INBOUND`);
    }
    const totalTime = cfg.waves * cfg.waveDuration;
    if (state.elapsed < totalTime) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) spawnWave();
    }

    state.energy = clamp(state.energy + (state.shieldOn ? -24 : 15) * dt, 0, 100);
    if (state.energy <= 0 && state.shieldOn) {
      state.shieldOn = false;
      toast('SHIELD OVERLOAD');
    }
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 0;
    }

    const c = getCenter();
    const shieldRadius = stationRadius() + 42;
    const halfArc = .62;
    for (let i = state.hazards.length - 1; i >= 0; i--) {
      const h = state.hazards[i];
      h.wobble += dt * (state.level === 1 ? 1.2 : state.level === 2 ? 3.2 : 4.1);
      const wobble = state.level === 3 ? .17 : state.level === 2 ? .11 : 0;
      let steering = 0;
      if (h.turnRate) {
        const openAngle = state.shieldAngle + Math.PI;
        const targetX = c.x + Math.cos(openAngle) * shieldRadius;
        const targetY = c.y + Math.sin(openAngle) * shieldRadius;
        const targetHeading = Math.atan2(targetY - h.y, targetX - h.x);
        const currentHeading = wrapAngle(h.angle + Math.PI);
        steering = clamp(wrapAngle(targetHeading - currentHeading), -1, 1) * h.turnRate;
      }
      h.angle = wrapAngle(h.angle + (h.drift + steering) * dt + Math.sin(h.wobble) * wobble * dt);
      h.x += Math.cos(h.angle + Math.PI) * h.speed * dt;
      h.y += Math.sin(h.angle + Math.PI) * h.speed * dt;
      h.trail.push({ x: h.x, y: h.y, life: .24 });
      if (h.trail.length > 7) h.trail.shift();
      h.trail.forEach((p) => { p.life -= dt; });
      const dx = c.x - h.x;
      const dy = c.y - h.y;
      const distance = Math.hypot(dx, dy);
      if (h.kind === 'splitter' && !h.hasSplit && distance <= h.splitAt) {
        state.hazards.splice(i, 1);
        addBurst(h.x, h.y, '#c39bff', 12, 72);
        for (const branch of [-1, 1]) {
          state.hazards.push({
            x: h.x,
            y: h.y,
            angle: wrapAngle(h.angle + branch * .3),
            speed: h.speed * 1.08,
            drift: h.drift + branch * .035,
            kind: 'fragment',
            radius: 5,
            trail: [],
            wobble: h.wobble,
            passedShield: false,
            splitAt: 0,
            hasSplit: true
          });
        }
        continue;
      }
      const hazardAngle = Math.atan2(h.y - c.y, h.x - c.x);
      const aligned = Math.abs(wrapAngle(hazardAngle - state.shieldAngle)) <= halfArc;
      if (!h.passedShield && distance <= shieldRadius && distance > stationRadius() + 5) {
        h.passedShield = true;
        if (state.shieldOn && state.energy > 0 && aligned) {
          resolveBlock(i, h);
          continue;
        }
      }
      if (distance <= stationRadius() + h.radius * .65) {
        resolveHit(i, h);
        if (state.mode !== 'playing') break;
      }
    }

    if (state.elapsed >= totalTime && state.hazards.length === 0 && state.mode === 'playing') finishGame(true);
    updateHud();
  }

  function update(dt) {
    state.time += dt;
    state.menuDrift += dt * .12;
    state.impactFlash = Math.max(0, state.impactFlash - dt);
    state.stationPulse = Math.max(0, state.stationPulse - dt);
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(.07, dt);
      p.vy *= Math.pow(.07, dt);
      if (p.life <= 0) state.particles.splice(i, 1);
    }
    if (state.mode === 'playing') updateGame(dt);
  }

  function drawBackground() {
    const { width: w, height: h } = state;
    ctx.fillStyle = state.backgroundGradient;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = state.nebulaGradient;
    ctx.fillRect(0, 0, w, h);

    state.stars.forEach((star) => {
      const twinkle = .6 + Math.sin(state.time * star.speed + star.phase) * .4;
      ctx.globalAlpha = star.alpha * twinkle;
      ctx.fillStyle = '#d7e8ff';
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
      if (star.r > 1.1) {
        ctx.globalAlpha *= .3;
        ctx.fillRect(star.x - 3, star.y - .35, 6, .7);
        ctx.fillRect(star.x - .35, star.y - 3, .7, 6);
      }
    });
    ctx.globalAlpha = 1;

    const c = getCenter();
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 146, 204, .09)';
    ctx.setLineDash([2, 8]);
    [stationRadius() + 76, stationRadius() + 128, stationRadius() + 202].forEach((radius) => {
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawStation() {
    const c = getCenter();
    const r = stationRadius();
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(state.time * .04);

    ctx.shadowColor = '#438bff';
    ctx.shadowBlur = 22;
    ctx.strokeStyle = 'rgba(95, 173, 255, .62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r + 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = 'rgba(139, 195, 255, .42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, -.35, Math.PI * .72);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, Math.PI * .95, Math.PI * 1.72);
    ctx.stroke();

    ctx.fillStyle = '#142746';
    ctx.strokeStyle = '#86bfff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const rr = i % 2 ? r * .79 : r * 1.02;
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a7dcff';
    ctx.shadowColor = '#67c9ff';
    ctx.shadowBlur = 14 + state.stationPulse * 28;
    ctx.beginPath();
    ctx.arc(0, 0, r * .37 + state.stationPulse * 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#effaff';
    ctx.beginPath();
    ctx.arc(0, 0, r * .12, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = '#4c729e';
      ctx.fillRect(r * .74, -2, r * .37, 4);
      ctx.fillStyle = '#93bfe8';
      ctx.fillRect(r * .98, -4, 3, 8);
      ctx.restore();
    }
    ctx.restore();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(171, 198, 232, .62)';
    ctx.font = "8px 'DM Mono', monospace";
    ctx.letterSpacing = '2px';
    ctx.fillText('HELIOS-9', c.x, c.y + r + 31);
    ctx.restore();
  }

  function drawShield() {
    if (state.mode !== 'playing' && state.mode !== 'paused') return;
    const c = getCenter();
    const r = stationRadius() + 42;
    const half = .62;
    const start = state.shieldAngle - half;
    const end = state.shieldAngle + half;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(67, 157, 255, .12)';
    ctx.lineWidth = 19;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, start, end);
    ctx.stroke();
    ctx.strokeStyle = state.shieldOn ? 'rgba(98, 221, 255, .88)' : 'rgba(88, 158, 238, .36)';
    ctx.lineWidth = state.shieldOn ? 9 : 5;
    ctx.shadowColor = state.shieldOn ? '#48caff' : '#468ef5';
    ctx.shadowBlur = state.shieldOn ? 24 : 10;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, start, end);
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (state.shieldOn) {
      const energyArc = start + (end - start) * state.energy / 100;
      ctx.strokeStyle = 'rgba(222, 251, 255, .9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, start, energyArc);
      ctx.stroke();
    }
    ctx.fillStyle = state.shieldOn ? '#bff8ff' : 'rgba(126, 181, 244, .62)';
    [start, end].forEach((angle) => {
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(angle) * r, c.y + Math.sin(angle) * r, state.shieldOn ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawHazards() {
    state.hazards.forEach((h) => {
      const palette = h.kind === 'splitter' || h.kind === 'fragment'
        ? { trail: '#b878ff', center: 'rgba(190, 133, 255, .98)', mid: 'rgba(149, 83, 255, .82)', edge: 'rgba(99, 54, 190, 0)', core: '#dab9ff', shadow: '#a65cff' }
        : h.kind === 'seeker'
          ? { trail: '#ffe079', center: 'rgba(255, 226, 112, .98)', mid: 'rgba(255, 161, 68, .82)', edge: 'rgba(171, 93, 30, 0)', core: '#ffe979', shadow: '#ffd34f' }
          : h.kind === 'heavy'
          ? { trail: '#ff4c35', center: 'rgba(255, 58, 41, .96)', mid: 'rgba(255, 92, 48, .82)', edge: 'rgba(255, 56, 35, 0)', core: '#ff422c', shadow: '#ff5a37' }
          : { trail: '#ff9662', center: 'rgba(255, 174, 98, .97)', mid: 'rgba(255, 92, 48, .82)', edge: 'rgba(255, 56, 35, 0)', core: '#ffb36b', shadow: '#ff5a37' };
      h.trail.forEach((p) => {
        ctx.globalAlpha = clamp(p.life / .24, 0, 1) * .27;
        ctx.fillStyle = palette.trail;
        ctx.beginPath();
        ctx.arc(p.x, p.y, h.radius * .6, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      const glow = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.radius * 3);
      glow.addColorStop(0, palette.center);
      glow.addColorStop(.35, palette.mid);
      glow.addColorStop(1, palette.edge);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.core;
      ctx.shadowColor = palette.shadow;
      ctx.shadowBlur = 13;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff3d3';
      ctx.beginPath();
      ctx.arc(h.x - h.radius * .22, h.y - h.radius * .22, h.radius * .34, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawParticles() {
    state.particles.forEach((p) => {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  function drawMenuDecoration() {
    if (state.mode !== 'menu') return;
    const c = { x: state.width * .75, y: state.height * .55 };
    const r = clamp(Math.min(state.width, state.height) * .065, 28, 55);
    ctx.save();
    ctx.globalAlpha = .28;
    ctx.strokeStyle = 'rgba(82, 166, 255, .4)';
    ctx.setLineDash([3, 9]);
    [r + 36, r + 75, r + 126].forEach((rr) => {
      ctx.beginPath();
      ctx.arc(c.x, c.y + Math.sin(state.menuDrift) * 3, rr, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.translate(c.x, c.y + Math.sin(state.menuDrift) * 3);
    ctx.rotate(-.16);
    ctx.strokeStyle = 'rgba(113, 197, 255, .45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#102547';
    ctx.strokeStyle = 'rgba(118, 190, 255, .7)';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const rr = i % 2 ? r * .76 : r;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(104, 210, 255, .75)';
    ctx.beginPath();
    ctx.arc(0, 0, r * .26, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = state.menuSunGradient;
    ctx.fillRect(state.width * .65, 0, state.width * .45, state.height * .48);
  }

  function draw() {
    drawBackground();
    if (state.mode === 'menu') {
      drawMenuDecoration();
    } else {
      drawShield();
      drawHazards();
      drawStation();
      drawParticles();
      if (state.impactFlash > 0) {
        ctx.fillStyle = `rgba(255, 67, 54, ${state.impactFlash * .25})`;
        ctx.fillRect(0, 0, state.width, state.height);
      }
      if (state.mode === 'playing' && state.level === 1 && state.elapsed < 8) {
        const c = getCenter();
        ctx.save();
        ctx.setLineDash([2, 6]);
        ctx.strokeStyle = 'rgba(101, 218, 255, .08)';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(state.pointer.x || c.x + 120, state.pointer.y || c.y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function frame(timestamp) {
    const dt = state.lastFrame ? Math.min((timestamp - state.lastFrame) / 1000, .05) : 0;
    state.lastFrame = timestamp;
    if (!reducedMotion || state.mode === 'playing') update(dt);
    draw();
    if (!state.hasDrawn) {
      state.hasDrawn = true;
      window.setTimeout(() => loadingScreen.classList.add('is-hidden'), 350);
    }
    requestAnimationFrame(frame);
  }

  function updateKeyboardAim() {
    let x = 0;
    let y = 0;
    state.keyboardAimKeys.forEach((code) => {
      const direction = aimKeyDirections[code];
      x += direction[0];
      y += direction[1];
    });
    if (x || y) state.shieldAngle = Math.atan2(y, x);
  }

  function clearKeyboardAim() {
    state.keyboardAimKeys.clear();
  }

  function updateAim(event) {
    clearKeyboardAim();
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    state.pointer.x = x;
    state.pointer.y = y;
    state.pointer.active = true;
    const c = getCenter();
    if (Math.hypot(x - c.x, y - c.y) > 16) state.shieldAngle = Math.atan2(y - c.y, x - c.x);
  }

  function activateShield() {
    if (state.mode !== 'playing') return;
    if (!state.shieldOn && state.energy < 7) {
      toast('SHIELD RECHARGING');
      return;
    }
    state.shieldOn = !state.shieldOn;
    if (state.shieldOn) sound('activate');
    updateHud();
  }

  canvas.addEventListener('pointermove', (event) => {
    if (state.mode === 'playing') updateAim(event);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'playing') return;
    event.preventDefault();
    updateAim(event);
    activateShield();
  });
  canvas.addEventListener('pointerleave', () => { state.pointer.active = false; });

  document.querySelector('.brand').addEventListener('click', (event) => {
    event.preventDefault();
    state.shieldOn = false;
    clearKeyboardAim();
    setMode('menu');
  });

  $('start-button').addEventListener('click', () => {
    ensureAudio();
    $('launch-button').innerHTML = '<span>DEPLOY TO ORBIT</span><b>↗</b>';
    $('next-level').hidden = true;
    state.selectedLevel = 1;
    document.querySelectorAll('.level-option').forEach((el) => {
      const selected = el.dataset.level === '1';
      el.classList.toggle('selected', selected);
      el.setAttribute('aria-pressed', String(selected));
    });
    showScreen('level-screen');
  });
  $('how-button').addEventListener('click', () => showScreen('how-screen'));
  $('manual-start').addEventListener('click', () => beginGame(1));
  $('launch-button').addEventListener('click', () => beginGame(state.selectedLevel));
  document.querySelectorAll('.level-option').forEach((option) => {
    option.addEventListener('click', () => {
      state.selectedLevel = Number(option.dataset.level);
      document.querySelectorAll('.level-option').forEach((el) => {
        const selected = el === option;
        el.classList.toggle('selected', selected);
        el.setAttribute('aria-pressed', String(selected));
      });
    });
  });
  document.querySelectorAll('[data-screen]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.screen === 'menu-screen') {
        state.shieldOn = false;
        setMode('menu');
      } else showScreen(button.dataset.screen);
    });
  });
  pauseButton.addEventListener('click', togglePause);
  $('resume-button').addEventListener('click', togglePause);
  $('pause-restart').addEventListener('click', () => beginGame(state.level));
  $('result-restart').addEventListener('click', () => beginGame(state.level));
  $('next-level').addEventListener('click', () => beginGame(state.level + 1));
  soundButton.addEventListener('click', toggleSound);

  window.addEventListener('keydown', (event) => {
    const activatingButtonWithSpace = event.code === 'Space' && event.target instanceof HTMLButtonElement;
    if (aimKeyDirections[event.code] && state.mode === 'playing') {
      event.preventDefault();
      state.keyboardAimKeys.add(event.code);
      updateKeyboardAim();
    } else if (event.code === 'KeyE' && state.mode === 'playing') {
      event.preventDefault();
      if (!event.repeat) activateShield();
    } else if (
      event.code === 'Escape'
      && (state.mode === 'victory' || state.mode === 'defeat'
        || $('level-screen').classList.contains('active')
        || $('how-screen').classList.contains('active'))
    ) {
      event.preventDefault();
      state.shieldOn = false;
      setMode('menu');
    } else if ((event.code === 'Space' && !activatingButtonWithSpace) || event.code === 'Escape' || event.code === 'KeyP') {
      if (state.mode === 'playing' || state.mode === 'paused') {
        event.preventDefault();
        if (!event.repeat) togglePause();
      }
    } else if (event.key.toLowerCase() === 'r') {
      if (state.mode === 'playing' || state.mode === 'paused' || state.mode === 'victory' || state.mode === 'defeat') beginGame(state.level);
    }
  });
  window.addEventListener('keyup', (event) => {
    if (state.keyboardAimKeys.delete(event.code) && state.mode === 'playing') updateKeyboardAim();
  });
  function pauseOnFocusLoss() {
    clearKeyboardAim();
    if (state.mode === 'playing') togglePause();
  }
  window.addEventListener('blur', pauseOnFocusLoss);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseOnFocusLoss();
  });
  window.addEventListener('resize', resize);
  resize();
  updateHud();
  updateBestScoreDisplay();
  requestAnimationFrame(frame);
})();
