import { StageAudioEngine } from './audio.js';

const SCENES = {
  break: {
    id: 'break',
    badge: '课间休息 · 咖啡露台',
    title: '课间休息',
    subtitle: 'COFFEE BREAK',
    resumeLabel: '预计恢复',
    defaultMinutes: 15,
    agenda: '请稍作休息、补充咖啡，倒计时结束前回到座位准备下一环节',
    imageUrl: '/assets/break.webp',
    accentRgb: [255, 159, 67],
    secondaryRgb: [255, 224, 178],
  },
  lab: {
    id: 'lab',
    badge: '动手实验 · 暮色工坊',
    title: '动手实验',
    subtitle: 'HANDS-ON LAB',
    resumeLabel: '实验截止',
    defaultMinutes: 30,
    agenda: '请按实验手册完成部署与验证，如需协助请随时举手示意讲师',
    imageUrl: '/assets/lab.webp',
    accentRgb: [92, 225, 230],
    secondaryRgb: [255, 196, 128],
  },
  discussion: {
    id: 'discussion',
    badge: '小组讨论 · 庭院沙龙',
    title: '小组讨论',
    subtitle: 'GROUP WORKSHOP',
    resumeLabel: '讨论结束',
    defaultMinutes: 15,
    agenda: '请各小组围绕议题展开讨论，并推选一位代表准备 3 分钟要点分享',
    imageUrl: '/assets/discussion.webp',
    accentRgb: [246, 196, 106],
    secondaryRgb: [167, 243, 208],
  },
  warmup: {
    id: 'warmup',
    badge: '课前暖场 · 晨光云厅',
    title: '即将开课',
    subtitle: 'SESSION WARMUP',
    resumeLabel: '预计开课',
    defaultMinutes: 10,
    agenda: '欢迎参加本次实战培训，请提前连接网络、打开实验终端做好准备',
    imageUrl: '/assets/warmup.webp',
    accentRgb: [245, 166, 135],
    secondaryRgb: [255, 226, 210],
  },
};

const STORAGE_KEY = 'stage_viewport_custom_v1';

// DOM references
const canvas = document.getElementById('stageCanvas');
const ctx = canvas.getContext('2d');
const statusDot = document.getElementById('statusDot');
const sceneBadgeText = document.getElementById('sceneBadgeText');
const topClockText = document.getElementById('topClockText');
const timepieceCard = document.getElementById('timepieceCard');
const phaseLabel = document.getElementById('phaseLabel');
const phaseSubtitle = document.getElementById('phaseSubtitle');
const countdownDisplay = document.getElementById('countdownDisplay');
const progressFill = document.getElementById('progressFill');
const liveClockDisplay = document.getElementById('liveClockDisplay');
const resumeLabel = document.getElementById('resumeLabel');
const resumeClockDisplay = document.getElementById('resumeClockDisplay');
const timerStateDisplay = document.getElementById('timerStateDisplay');
const agendaBox = document.getElementById('agendaBox');
const agendaText = document.getElementById('agendaText');

const sceneButtons = Array.from(document.querySelectorAll('.scene-btn'));
const togglePlayBtn = document.getElementById('togglePlayBtn');
const addOneBtn = document.getElementById('addOneBtn');
const addFiveBtn = document.getElementById('addFiveBtn');
const resetBtn = document.getElementById('resetBtn');
const intensitySlider = document.getElementById('intensitySlider');
const intensityReadout = document.getElementById('intensityReadout');
const audioBtn = document.getElementById('audioBtn');
const editBtn = document.getElementById('editBtn');
const fullscreenBtn = document.getElementById('fullscreenBtn');

const editorPopover = document.getElementById('editorPopover');
const closeEditorBtn = document.getElementById('closeEditorBtn');
const durationPresets = Array.from(document.querySelectorAll('.preset-chip'));
const editorForm = document.getElementById('editorForm');
const customMinInput = document.getElementById('customMinInput');
const customTitleInput = document.getElementById('customTitleInput');
const customAgendaInput = document.getElementById('customAgendaInput');

const audioEngine = new StageAudioEngine();

// Per-scene overrides stored cleanly in browser localStorage for trainer convenience
function loadSceneOverrides() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveSceneOverrides(overrides) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

const sceneOverrides = loadSceneOverrides();

function getSceneConfig(sceneId) {
  const base = SCENES[sceneId] ?? SCENES.break;
  const ov = sceneOverrides[sceneId] ?? {};
  return {
    ...base,
    title: typeof ov.title === 'string' && ov.title.trim() ? ov.title.trim() : base.title,
    agenda: typeof ov.agenda === 'string' ? ov.agenda : base.agenda,
    minutes:
      typeof ov.minutes === 'number' && Number.isFinite(ov.minutes) && ov.minutes >= 1 && ov.minutes <= 180
        ? Math.round(ov.minutes)
        : base.defaultMinutes,
  };
}

// Application state
const state = {
  sceneId: 'break',
  prevSceneId: null,
  transitionProgress: 1,
  intensity: 0.55,
  totalSec: 15 * 60,
  remainingSec: 15 * 60,
  running: true,
  completed: false,
  lastTickMs: performance.now(),
  editorOpen: false,
  pulses: [],
};

// Preload all 4 WebP scene images
const sceneImages = {};
for (const [id, cfg] of Object.entries(SCENES)) {
  const img = new Image();
  img.decoding = 'async';
  img.src = cfg.imageUrl;
  sceneImages[id] = img;
}

// Procedural atmospheric particle pools
const motes = Array.from({ length: 62 }, () => ({
  x: Math.random(),
  y: Math.random(),
  r: 0.9 + Math.random() * 2.4,
  vx: (Math.random() - 0.5) * 0.012,
  vy: -0.004 - Math.random() * 0.014,
  phase: Math.random() * Math.PI * 2,
  alpha: 0.16 + Math.random() * 0.44,
}));

const steamPuffs = Array.from({ length: 24 }, (_, idx) => ({
  x: 0.155 + (idx % 6) * 0.018 + (Math.random() - 0.5) * 0.01,
  y: 0.45 + Math.random() * 0.22,
  baseX: 0.155 + (idx % 6) * 0.018,
  r: 14 + Math.random() * 26,
  vy: 0.024 + Math.random() * 0.02,
  phase: Math.random() * Math.PI * 2,
  life: Math.random(),
}));

const rainStreaks = Array.from({ length: 68 }, () => ({
  x: Math.random(),
  y: Math.random(),
  len: 14 + Math.random() * 26,
  speed: 0.35 + Math.random() * 0.45,
  alpha: 0.06 + Math.random() * 0.14,
}));

const cityBokeh = Array.from({ length: 34 }, () => ({
  x: 0.03 + Math.random() * 0.94,
  y: 0.44 + Math.random() * 0.17,
  r: 1.5 + Math.random() * 3.2,
  phase: Math.random() * Math.PI * 2,
  speed: 0.8 + Math.random() * 1.6,
  warm: Math.random() > 0.35,
}));

// Formatting helpers
function pad2(n) {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

function formatCountdown(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const rem = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(rem)}`;
  }
  return `${pad2(mins)}:${pad2(rem)}`;
}

function formatClockHMS(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatClockHM(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function updateIntensityLabel() {
  const pct = Math.round(state.intensity * 100);
  let tier = '柔和';
  if (pct === 0) tier = '静谧';
  else if (pct >= 75) tier = '沉浸';
  else if (pct >= 40) tier = '标准';
  intensityReadout.textContent = `${tier} ${pct}%`;
}

function syncUiFromState() {
  const cfg = getSceneConfig(state.sceneId);
  document.body.dataset.scene = state.sceneId;

  sceneBadgeText.textContent = cfg.badge;
  phaseLabel.textContent = cfg.title;
  phaseSubtitle.textContent = cfg.subtitle;
  resumeLabel.textContent = cfg.resumeLabel;

  const trimmedAgenda = cfg.agenda.trim();
  if (trimmedAgenda) {
    agendaBox.classList.remove('hidden');
    agendaText.textContent = trimmedAgenda;
  } else {
    agendaBox.classList.add('hidden');
  }

  for (const btn of sceneButtons) {
    const active = btn.dataset.scene === state.sceneId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }

  togglePlayBtn.textContent = state.completed ? '重新开始' : state.running ? '暂停' : '继续';
  togglePlayBtn.classList.toggle('active', !state.running || state.completed);

  audioBtn.textContent = audioEngine.enabled ? '音效已开' : '开启音效';
  audioBtn.classList.toggle('active', audioEngine.enabled);

  editBtn.classList.toggle('active', state.editorOpen);
  editorPopover.classList.toggle('hidden', !state.editorOpen);

  updateClockAndTimerDom();
}

function updateClockAndTimerDom() {
  const now = new Date();
  const hms = formatClockHMS(now);
  topClockText.textContent = hms;
  liveClockDisplay.textContent = hms;

  countdownDisplay.textContent = formatCountdown(state.remainingSec);

  const ratio = state.totalSec > 0 ? Math.max(0, Math.min(1, state.remainingSec / state.totalSec)) : 0;
  progressFill.style.width = `${(ratio * 100).toFixed(2)}%`;

  const endingSoon = !state.completed && state.remainingSec <= 120 && state.remainingSec > 0;
  timepieceCard.classList.toggle('ending-soon', endingSoon);
  timepieceCard.classList.toggle('time-up', state.completed);
  timepieceCard.classList.toggle('paused', !state.running && !state.completed);

  if (state.completed) {
    resumeClockDisplay.textContent = '已到点';
    timerStateDisplay.textContent = '请准备继续';
    document.title = `时间到 · ${getSceneConfig(state.sceneId).title}`;
  } else {
    const endDate = new Date(now.getTime() + state.remainingSec * 1000);
    resumeClockDisplay.textContent = formatClockHM(endDate);
    timerStateDisplay.textContent = state.running ? (endingSoon ? '即将结束' : '进行中') : '已暂停';
    document.title = `${formatCountdown(state.remainingSec)} · ${getSceneConfig(state.sceneId).title}`;
  }
}

function switchScene(nextSceneId) {
  if (!SCENES[nextSceneId]) return;
  if (nextSceneId !== state.sceneId) {
    state.prevSceneId = state.sceneId;
    state.sceneId = nextSceneId;
    state.transitionProgress = 0;
  }
  const cfg = getSceneConfig(nextSceneId);
  state.totalSec = cfg.minutes * 60;
  state.remainingSec = state.totalSec;
  state.running = true;
  state.completed = false;
  state.lastTickMs = performance.now();

  audioEngine.setScene(nextSceneId);
  syncEditorInputs();
  syncUiFromState();
}

function setTimerMinutes(minutes) {
  const clamped = Math.max(1, Math.min(180, Math.round(minutes)));
  state.totalSec = clamped * 60;
  state.remainingSec = state.totalSec;
  state.running = true;
  state.completed = false;
  state.lastTickMs = performance.now();
  syncUiFromState();
}

function extendTimer(addSeconds) {
  state.remainingSec += addSeconds;
  state.totalSec = Math.max(state.totalSec, state.remainingSec);
  if (state.completed) {
    state.completed = false;
    state.running = true;
  }
  state.lastTickMs = performance.now();
  syncUiFromState();
}

function togglePlayPause() {
  if (state.completed) {
    state.remainingSec = state.totalSec;
    state.completed = false;
    state.running = true;
  } else {
    state.running = !state.running;
  }
  state.lastTickMs = performance.now();
  syncUiFromState();
}

function resetTimer() {
  state.remainingSec = state.totalSec;
  state.completed = false;
  state.running = true;
  state.lastTickMs = performance.now();
  syncUiFromState();
}

function syncEditorInputs() {
  const cfg = getSceneConfig(state.sceneId);
  customMinInput.value = String(Math.max(1, Math.round(state.totalSec / 60)));
  customTitleInput.value = cfg.title;
  customAgendaInput.value = cfg.agenda;

  const activeMin = Math.round(state.totalSec / 60);
  for (const chip of durationPresets) {
    chip.classList.toggle('active', Number(chip.dataset.min) === activeMin);
  }
}

function setEditorOpen(open) {
  state.editorOpen = open;
  if (open) {
    syncEditorInputs();
    wakeHud();
  }
  syncUiFromState();
}

// Auto-hiding HUD after 4s of mouse inactivity
let hudHideTimer = null;
function wakeHud() {
  document.body.classList.remove('hud-hidden');
  if (hudHideTimer !== null) {
    window.clearTimeout(hudHideTimer);
  }
  if (state.editorOpen) return;
  hudHideTimer = window.setTimeout(() => {
    if (!state.editorOpen) {
      document.body.classList.add('hud-hidden');
    }
  }, 4200);
}

// Canvas resize & cover-fit drawing
let viewW = window.innerWidth;
let viewH = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

function resizeCanvas() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawCoverImage(img, alpha, breathScale) {
  if (!img || !img.complete || img.naturalWidth === 0) return;
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const viewRatio = viewW / viewH;
  let drawW = viewW;
  let drawH = viewH;
  if (viewRatio > imgRatio) {
    drawW = viewW * breathScale;
    drawH = drawW / imgRatio;
  } else {
    drawH = viewH * breathScale;
    drawW = drawH * imgRatio;
  }
  const dx = (viewW - drawW) / 2;
  const dy = (viewH - drawH) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

function drawSceneAtmosphere(sceneId, tSec, dtSec, intensity) {
  const motion = 0.25 + intensity * 1.35;
  const cfg = SCENES[sceneId] ?? SCENES.break;
  const [r, g, b] = cfg.accentRgb;
  const [sr, sg, sb] = cfg.secondaryRgb;

  if (sceneId === 'break') {
    // 1. Diagonal golden afternoon sunbeams from right floor-to-ceiling windows
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sway = Math.sin(tSec * 0.28) * 28 * intensity;
    const beamGrad = ctx.createLinearGradient(viewW * 0.96, viewH * 0.1, viewW * 0.28 + sway, viewH * 0.95);
    beamGrad.addColorStop(0, `rgba(255, 210, 140, ${(0.08 + intensity * 0.14).toFixed(3)})`);
    beamGrad.addColorStop(0.55, `rgba(255, 178, 92, ${(0.03 + intensity * 0.06).toFixed(3)})`);
    beamGrad.addColorStop(1, 'rgba(255, 159, 67, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(viewW * 0.62, 0);
    ctx.lineTo(viewW, 0);
    ctx.lineTo(viewW * 0.72 + sway, viewH);
    ctx.lineTo(viewW * 0.18 + sway, viewH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 2. Delicate rising espresso steam above left brass coffee bar
    if (intensity > 0.04) {
      ctx.save();
      for (const puff of steamPuffs) {
        puff.life += dtSec * (0.14 + intensity * 0.24);
        if (puff.life >= 1) {
          puff.life = 0;
        }
        const px = (puff.baseX + Math.sin(tSec * 0.9 + puff.phase) * 0.012) * viewW;
        const py = (0.64 - puff.life * 0.24) * viewH;
        const rad = puff.r * (0.65 + puff.life * 1.15);
        const fade = Math.sin(puff.life * Math.PI) * (0.045 + intensity * 0.065);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
        grad.addColorStop(0, `rgba(255, 240, 224, ${fade.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255, 240, 224, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (sceneId === 'lab') {
    // 1. Warm tungsten breathing glow from left brass architect desk lamp
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const lampBreath = 0.88 + Math.sin(tSec * 1.15) * 0.12 * intensity;
    const lx = viewW * 0.19;
    const ly = viewH * 0.56;
    const lampR = Math.max(viewW, viewH) * 0.28;
    const lampGrad = ctx.createRadialGradient(lx, ly, 4, lx, ly, lampR);
    lampGrad.addColorStop(0, `rgba(255, 206, 132, ${(0.16 * lampBreath).toFixed(3)})`);
    lampGrad.addColorStop(0.45, `rgba(255, 166, 84, ${(0.065 * lampBreath).toFixed(3)})`);
    lampGrad.addColorStop(1, 'rgba(255, 166, 84, 0)');
    ctx.fillStyle = lampGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // 2. Subtle twilight city bokeh twinkle outside panoramic windows
    for (const bk of cityBokeh) {
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(tSec * bk.speed + bk.phase));
      const a = pulse * (0.1 + intensity * 0.24);
      const bx = bk.x * viewW;
      const by = bk.y * viewH;
      ctx.fillStyle = bk.warm
        ? `rgba(255, 212, 152, ${a.toFixed(3)})`
        : `rgba(125, 228, 242, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, bk.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. Soft twilight rain streaks across studio glass when intensity > 0.2
    if (intensity > 0.2) {
      const rainStrength = (intensity - 0.2) / 0.8;
      ctx.save();
      ctx.lineWidth = 1;
      for (const drop of rainStreaks) {
        drop.y += dtSec * drop.speed * (0.45 + rainStrength * 0.9);
        drop.x -= dtSec * 0.03 * rainStrength;
        if (drop.y > 0.72) {
          drop.y = 0.18 + Math.random() * 0.1;
          drop.x = Math.random();
        }
        if (drop.x < 0) drop.x = 1;
        const x0 = drop.x * viewW;
        const y0 = drop.y * viewH;
        ctx.strokeStyle = `rgba(182, 232, 246, ${(drop.alpha * rainStrength).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 - 2.5, y0 + drop.len);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (sceneId === 'discussion') {
    // 1. Swaying warm courtyard daylight shafts from right mullioned windows
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sway = Math.sin(tSec * 0.42) * 34 * intensity;
    const shaft = ctx.createLinearGradient(viewW * 0.98, viewH * 0.2, viewW * 0.42 + sway, viewH * 0.9);
    shaft.addColorStop(0, `rgba(255, 238, 198, ${(0.08 + intensity * 0.13).toFixed(3)})`);
    shaft.addColorStop(0.6, `rgba(246, 196, 106, ${(0.03 + intensity * 0.055).toFixed(3)})`);
    shaft.addColorStop(1, 'rgba(246, 196, 106, 0)');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(viewW * 0.72, 0);
    ctx.lineTo(viewW, 0);
    ctx.lineTo(viewW, viewH);
    ctx.lineTo(viewW * 0.34 + sway, viewH);
    ctx.closePath();
    ctx.fill();

    // 2. Warm pendant halo breathing near upper center ceiling
    const px = viewW * 0.5;
    const py = viewH * 0.38;
    const pGlow = 0.85 + Math.sin(tSec * 0.9) * 0.15;
    const pGrad = ctx.createRadialGradient(px, py, 2, px, py, viewW * 0.18);
    pGrad.addColorStop(0, `rgba(255, 212, 138, ${(0.12 * pGlow).toFixed(3)})`);
    pGrad.addColorStop(1, 'rgba(255, 212, 138, 0)');
    ctx.fillStyle = pGrad;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
  } else if (sceneId === 'warmup') {
    // 1. Rose-gold sunrise horizon shimmer & drifting cloud veil behind panoramic glass
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const drift = Math.sin(tSec * 0.22) * viewW * 0.04 * intensity;
    const horizonGrad = ctx.createRadialGradient(
      viewW * 0.45 + drift,
      viewH * 0.58,
      20,
      viewW * 0.48 + drift,
      viewH * 0.56,
      viewW * 0.46,
    );
    horizonGrad.addColorStop(0, `rgba(255, 206, 174, ${(0.09 + intensity * 0.13).toFixed(3)})`);
    horizonGrad.addColorStop(0.55, `rgba(245, 166, 135, ${(0.03 + intensity * 0.05).toFixed(3)})`);
    horizonGrad.addColorStop(1, 'rgba(245, 166, 135, 0)');
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
  }

  // Shared floating architectural light motes
  if (intensity > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const m of motes) {
      m.x += m.vx * dtSec * motion;
      m.y += m.vy * dtSec * motion;
      if (m.y < -0.02) {
        m.y = 1.02;
        m.x = Math.random();
      }
      if (m.x < -0.02) m.x = 1.02;
      if (m.x > 1.02) m.x = -0.02;

      const twinkle = 0.55 + 0.45 * Math.sin(tSec * 1.4 + m.phase);
      const alpha = m.alpha * twinkle * (0.2 + intensity * 0.85);
      const mx = m.x * viewW;
      const my = m.y * viewH;

      const grad = ctx.createRadialGradient(mx, my, 0, mx, my, m.r * 3.2);
      grad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(mx, my, m.r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Click/tap luminous pulse ripples
  if (state.pulses.length > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = state.pulses.length - 1; i >= 0; i -= 1) {
      const p = state.pulses[i];
      p.age += dtSec;
      const prog = p.age / p.duration;
      if (prog >= 1) {
        state.pulses.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - prog, 3);
      const rad = 18 + ease * Math.min(viewW, viewH) * 0.42;
      const alpha = (1 - prog) * 0.36;
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.2 * (1 - prog) + 0.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.stroke();

      const glowGrad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 0.55);
      glowGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(alpha * 0.42).toFixed(3)})`);
      glowGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle architectural edge vignette for effortless projector contrast
  const vig = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.48,
    Math.min(viewW, viewH) * 0.22,
    viewW * 0.5,
    viewH * 0.5,
    Math.max(viewW, viewH) * 0.78,
  );
  vig.addColorStop(0, 'rgba(9, 10, 15, 0.08)');
  vig.addColorStop(0.7, 'rgba(9, 10, 15, 0.24)');
  vig.addColorStop(1, 'rgba(9, 10, 15, 0.56)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, viewH);
}

// Main loop
let lastFrameMs = performance.now();
let clockAccum = 0;

function renderFrame(nowMs) {
  const dtSec = Math.min(0.08, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;
  const tSec = nowMs / 1000;

  // Accurate wall-clock countdown update
  if (state.running && !state.completed) {
    const elapsedSec = (nowMs - state.lastTickMs) / 1000;
    state.lastTickMs = nowMs;
    state.remainingSec = Math.max(0, state.remainingSec - elapsedSec);
    if (state.remainingSec <= 0) {
      state.remainingSec = 0;
      state.running = false;
      state.completed = true;
      audioEngine.playCompletionChime();
      wakeHud();
      syncUiFromState();
    }
  } else {
    state.lastTickMs = nowMs;
  }

  clockAccum += dtSec;
  if (clockAccum >= 0.25) {
    clockAccum = 0;
    updateClockAndTimerDom();
  }

  // Scene crossfade progress
  if (state.transitionProgress < 1) {
    state.transitionProgress = Math.min(1, state.transitionProgress + dtSec * 1.25);
    if (state.transitionProgress >= 1) {
      state.prevSceneId = null;
    }
  }

  // Clear and draw photorealistic WebP scene(s) with subtle breathing scale
  ctx.fillStyle = '#090a0f';
  ctx.fillRect(0, 0, viewW, viewH);

  const breath = 1.018 + Math.sin(tSec * 0.16) * 0.008 * (0.3 + state.intensity * 0.7);
  if (state.prevSceneId && state.transitionProgress < 1) {
    drawCoverImage(sceneImages[state.prevSceneId], 1, breath);
    drawCoverImage(sceneImages[state.sceneId], state.transitionProgress, breath);
  } else {
    drawCoverImage(sceneImages[state.sceneId], 1, breath);
  }

  drawSceneAtmosphere(state.sceneId, tSec, dtSec, state.intensity);

  window.requestAnimationFrame(renderFrame);
}

// Event Listeners
for (const btn of sceneButtons) {
  btn.addEventListener('click', () => {
    switchScene(btn.dataset.scene);
    wakeHud();
  });
}

togglePlayBtn.addEventListener('click', () => {
  togglePlayPause();
  wakeHud();
});

countdownDisplay.addEventListener('click', () => {
  togglePlayPause();
  wakeHud();
});

addOneBtn.addEventListener('click', () => {
  extendTimer(60);
  wakeHud();
});

addFiveBtn.addEventListener('click', () => {
  extendTimer(300);
  wakeHud();
});

resetBtn.addEventListener('click', () => {
  resetTimer();
  wakeHud();
});

intensitySlider.addEventListener('input', () => {
  state.intensity = Number(intensitySlider.value) / 100;
  audioEngine.setIntensity(state.intensity);
  updateIntensityLabel();
  wakeHud();
});

audioBtn.addEventListener('click', () => {
  audioEngine.toggle();
  syncUiFromState();
  wakeHud();
});

editBtn.addEventListener('click', () => {
  setEditorOpen(!state.editorOpen);
});

agendaBox.addEventListener('click', () => {
  setEditorOpen(true);
});

closeEditorBtn.addEventListener('click', () => {
  setEditorOpen(false);
});

for (const chip of durationPresets) {
  chip.addEventListener('click', () => {
    const mins = Number(chip.dataset.min);
    if (!Number.isFinite(mins)) return;
    customMinInput.value = String(mins);
    sceneOverrides[state.sceneId] = {
      ...(sceneOverrides[state.sceneId] ?? {}),
      minutes: mins,
    };
    saveSceneOverrides(sceneOverrides);
    setTimerMinutes(mins);
    syncEditorInputs();
  });
}

editorForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const mins = Math.max(1, Math.min(180, Math.round(Number(customMinInput.value) || 15)));
  const title = customTitleInput.value.trim().slice(0, 24);
  const agenda = customAgendaInput.value.trim().slice(0, 160);

  sceneOverrides[state.sceneId] = {
    minutes: mins,
    title: title || SCENES[state.sceneId].title,
    agenda,
  };
  saveSceneOverrides(sceneOverrides);
  setTimerMinutes(mins);
  setEditorOpen(false);
});

fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    void document.exitFullscreen?.().catch(() => {});
  }
  wakeHud();
});

document.addEventListener('fullscreenchange', () => {
  fullscreenBtn.classList.toggle('active', Boolean(document.fullscreenElement));
});

canvas.addEventListener('pointerdown', (e) => {
  state.pulses.push({
    x: e.clientX,
    y: e.clientY,
    age: 0,
    duration: 1.5,
  });
  audioEngine.playPulseTone();
  wakeHud();
});

window.addEventListener('pointermove', wakeHud, { passive: true });
window.addEventListener('resize', resizeCanvas);

window.addEventListener('keydown', (e) => {
  const target = e.target;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    if (e.key === 'Escape') {
      setEditorOpen(false);
    }
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
    wakeHud();
    return;
  }
  if (e.key === '1') {
    switchScene('break');
    wakeHud();
    return;
  }
  if (e.key === '2') {
    switchScene('lab');
    wakeHud();
    return;
  }
  if (e.key === '3') {
    switchScene('discussion');
    wakeHud();
    return;
  }
  if (e.key === '4') {
    switchScene('warmup');
    wakeHud();
    return;
  }
  if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
    extendTimer(60);
    wakeHud();
    return;
  }
  if (e.key === ']') {
    extendTimer(300);
    wakeHud();
    return;
  }
  if (e.key === 'r' || e.key === 'R') {
    resetTimer();
    wakeHud();
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    audioEngine.toggle();
    syncUiFromState();
    wakeHud();
    return;
  }
  if (e.key === 'n' || e.key === 'N') {
    setEditorOpen(!state.editorOpen);
    return;
  }
  if (e.key === 'f' || e.key === 'F') {
    fullscreenBtn.click();
    return;
  }
  if (e.key === 'Escape' && state.editorOpen) {
    setEditorOpen(false);
  }
});

// Boot
resizeCanvas();
updateIntensityLabel();
switchScene('break');
wakeHud();
window.requestAnimationFrame(renderFrame);
