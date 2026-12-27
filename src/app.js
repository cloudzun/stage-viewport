import { onAuthStateChanged } from 'firebase/auth';
import { StageAudioEngine } from './audio.js';
import { StageCanvasEngine } from './canvasStage.js';
import { mountCheckinView } from './checkinView.js';
import {
  clearRoomCheckins,
  createCourseTemplate,
  deleteCourseTemplate,
  ensureTrainerRoom,
  resolveTraineeCheckin,
  rotateTrainerRoom,
  subscribeCourseTemplates,
  subscribeLiveRoom,
  subscribeRoomCheckinsForTrainer,
  updateLiveRoom,
} from './cloudStore.js';
import {
  auth,
  getStandaloneAuthUrl,
  isEmbeddedFrame,
  signInWithGoogle,
  signOutGoogle,
} from './firebase.js';
import { createQrSvgDataUrl } from './qr.js';
import { mountRemoteView } from './remoteView.js';
import {
  SAMPLE_WORKSHOP_TEMPLATE,
  SCENES,
  computeLiveRemaining,
  formatClockHM,
  formatClockHMS,
  formatCountdown,
} from './scenes.js';

const params = new URLSearchParams(window.location.search);
const urlMode = params.get('mode');
const urlRoom = params.get('room') ?? '';

if (urlMode === 'remote' || urlMode === 'checkin') {
  const stageShell = document.getElementById('stageShell');
  const mobileRoot = document.getElementById('mobileAppRoot');
  if (stageShell) stageShell.classList.add('hidden');
  if (mobileRoot) {
    mobileRoot.classList.remove('hidden');
    if (urlMode === 'remote') {
      mountRemoteView(mobileRoot, urlRoom);
    } else {
      mountCheckinView(mobileRoot, urlRoom);
    }
  }
} else {
  bootStageProjection();
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function bootStageProjection() {
  const canvas = document.getElementById('stageCanvas');
  const stageEngine = new StageCanvasEngine(canvas);
  const audioEngine = new StageAudioEngine();

  // DOM references
  const sceneBadgeText = document.getElementById('sceneBadgeText');
  const topClockText = document.getElementById('topClockText');
  const roomBadgePill = document.getElementById('roomBadgePill');
  const roomCodeLabel = document.getElementById('roomCodeLabel');

  const broadcastBanner = document.getElementById('broadcastBanner');
  const broadcastBannerText = document.getElementById('broadcastBannerText');
  const dismissBroadcastBtn = document.getElementById('dismissBroadcastBtn');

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

  const courseStepBar = document.getElementById('courseStepBar');
  const courseStepTitle = document.getElementById('courseStepTitle');
  const prevStepBtn = document.getElementById('prevStepBtn');
  const nextStepBtn = document.getElementById('nextStepBtn');

  const checkinCorner = document.getElementById('checkinCorner');
  const checkinQrImg = document.getElementById('checkinQrImg');
  const checkinDoneCount = document.getElementById('checkinDoneCount');
  const checkinHelpCount = document.getElementById('checkinHelpCount');

  const qrZoomModal = document.getElementById('qrZoomModal');
  const qrZoomCard = document.getElementById('qrZoomCard');
  const closeQrZoomBtn = document.getElementById('closeQrZoomBtn');
  const qrZoomSceneBadge = document.getElementById('qrZoomSceneBadge');
  const qrZoomStepBadge = document.getElementById('qrZoomStepBadge');
  const qrZoomLiveClock = document.getElementById('qrZoomLiveClock');
  const qrZoomBroadcast = document.getElementById('qrZoomBroadcast');
  const qrZoomBroadcastText = document.getElementById('qrZoomBroadcastText');
  const qrZoomTitle = document.getElementById('qrZoomTitle');
  const qrZoomSubtitle = document.getElementById('qrZoomSubtitle');
  const qrZoomCountdown = document.getElementById('qrZoomCountdown');
  const qrZoomProgressFill = document.getElementById('qrZoomProgressFill');
  const qrZoomResumeLabel = document.getElementById('qrZoomResumeLabel');
  const qrZoomResumeClock = document.getElementById('qrZoomResumeClock');
  const qrZoomTimerState = document.getElementById('qrZoomTimerState');
  const qrZoomAgendaBox = document.getElementById('qrZoomAgendaBox');
  const qrZoomAgenda = document.getElementById('qrZoomAgenda');
  const qrZoomToggleBtn = document.getElementById('qrZoomToggleBtn');
  const qrZoomAddFiveBtn = document.getElementById('qrZoomAddFiveBtn');
  const qrZoomEditBtn = document.getElementById('qrZoomEditBtn');
  const qrZoomCollapseBtn = document.getElementById('qrZoomCollapseBtn');
  const qrZoomImg = document.getElementById('qrZoomImg');
  const qrZoomRoomCode = document.getElementById('qrZoomRoomCode');
  const qrZoomDoneCount = document.getElementById('qrZoomDoneCount');
  const qrZoomHelpCount = document.getElementById('qrZoomHelpCount');

  const sceneButtons = Array.from(document.querySelectorAll('.scene-btn'));
  const togglePlayBtn = document.getElementById('togglePlayBtn');
  const addOneBtn = document.getElementById('addOneBtn');
  const addFiveBtn = document.getElementById('addFiveBtn');
  const resetBtn = document.getElementById('resetBtn');
  const intensitySlider = document.getElementById('intensitySlider');
  const intensityReadout = document.getElementById('intensityReadout');
  const audioBtn = document.getElementById('audioBtn');
  const editBtn = document.getElementById('editBtn');
  const studioBtn = document.getElementById('studioBtn');
  const fullscreenBtn = document.getElementById('fullscreenBtn');

  const editorPopover = document.getElementById('editorPopover');
  const closeEditorBtn = document.getElementById('closeEditorBtn');
  const durationPresets = Array.from(document.querySelectorAll('.preset-chip'));
  const editorForm = document.getElementById('editorForm');
  const customMinInput = document.getElementById('customMinInput');
  const customTitleInput = document.getElementById('customTitleInput');
  const customAgendaInput = document.getElementById('customAgendaInput');

  const studioDrawer = document.getElementById('studioDrawer');
  const closeStudioBtn = document.getElementById('closeStudioBtn');
  const studioTabBtns = Array.from(document.querySelectorAll('[data-studio-tab]'));
  const studioBody = document.getElementById('studioBody');

  // Local + cloud synced stage state
  const state = {
    sceneId: 'break',
    title: SCENES.break.title,
    agenda: SCENES.break.agenda,
    intensity: 0.55,
    totalSec: SCENES.break.defaultMinutes * 60,
    remainingSec: SCENES.break.defaultMinutes * 60,
    running: true,
    completed: false,
    lastTickMs: performance.now(),
    editorOpen: false,
    studioOpen: false,
    qrZoomOpen: false,
    studioTab: 'remote', // 'remote' | 'templates'

    // Cloud Trainer Studio state
    authReady: false,
    user: null,
    liveRoom: null,
    templates: [],
    checkins: [],
    activeTemplateId: '',
    activeStepIndex: -1,
    broadcastText: '',
    lastBroadcastSeq: 0,
    cloudBusy: false,
    cloudError: '',
    authFallbackUrl: isEmbeddedFrame() ? getStandaloneAuthUrl() : '',

    // New template draft
    creatingTemplate: false,
    draftName: '',
    draftSteps: [
      { sceneId: 'warmup', title: '课前暖场', minutes: 10, agenda: '欢迎签到并检查实验环境' },
      { sceneId: 'lab', title: '动手实验', minutes: 35, agenda: '按手册完成实验步骤' },
      { sceneId: 'break', title: '课间休息', minutes: 15, agenda: '休息片刻，准时继续' },
    ],
  };

  let unsubRoom = null;
  let unsubTemplates = null;
  let unsubCheckins = null;
  let lastCheckinQrUrl = '';

  function cleanupCloudSubs() {
    unsubRoom?.();
    unsubTemplates?.();
    unsubCheckins?.();
    unsubRoom = null;
    unsubTemplates = null;
    unsubCheckins = null;
  }

  function buildModeUrl(mode, roomCode) {
    const u = new URL(window.location.href);
    u.search = '';
    u.searchParams.set('mode', mode);
    u.searchParams.set('room', roomCode);
    return u.toString();
  }

  function updateIntensityLabel() {
    const pct = Math.round(state.intensity * 100);
    let tier = '柔和';
    if (pct === 0) tier = '静谧';
    else if (pct >= 75) tier = '沉浸';
    else if (pct >= 40) tier = '标准';
    intensityReadout.textContent = `${tier} ${pct}%`;
  }

  async function pushStateToCloud(extraPatch = {}) {
    if (!state.liveRoom || !state.user || state.liveRoom.ownerId !== state.user.uid) return;
    try {
      await updateLiveRoom(state.liveRoom.roomCode, {
        sceneId: state.sceneId,
        title: state.title,
        agenda: state.agenda,
        durationSec: Math.max(60, Math.round(state.totalSec)),
        remainingSecAtSync: Math.max(0, Math.round(state.remainingSec)),
        running: state.running,
        intensity: Math.round(state.intensity * 100),
        activeTemplateId: state.activeTemplateId,
        activeStepIndex: state.activeStepIndex,
        syncedAtMs: Date.now(),
        ...extraPatch,
      });
    } catch (err) {
      state.cloudError = err instanceof Error ? err.message : String(err);
      renderStudioDrawer();
    }
  }

  function applyRemoteRoomSnapshot(room) {
    if (!room) return;
    state.liveRoom = room;
    state.sceneId = room.sceneId;
    state.title = room.title;
    state.agenda = room.agenda;
    state.totalSec = room.durationSec;
    state.remainingSec = computeLiveRemaining(room);
    state.running = room.running && state.remainingSec > 0;
    state.completed = state.remainingSec <= 0;
    state.lastTickMs = performance.now();
    state.intensity = room.intensity / 100;
    state.activeTemplateId = room.activeTemplateId;
    state.activeStepIndex = room.activeStepIndex;

    if (room.broadcastSeq > state.lastBroadcastSeq) {
      state.lastBroadcastSeq = room.broadcastSeq;
      if (room.broadcastText) {
        audioEngine.playBroadcastPing();
      }
    }
    state.broadcastText = room.broadcastText;

    intensitySlider.value = String(room.intensity);
    updateIntensityLabel();
    stageEngine.setScene(state.sceneId);
    stageEngine.setIntensity(state.intensity);
    audioEngine.setScene(state.sceneId);
    audioEngine.setIntensity(state.intensity);

    syncUiFromState();
    renderStudioDrawer();
  }

  function getActiveTemplate() {
    if (!state.activeTemplateId) return null;
    return state.templates.find((t) => t.id === state.activeTemplateId) ?? null;
  }

  function syncUiFromState() {
    const cfg = SCENES[state.sceneId] ?? SCENES.break;
    document.body.dataset.scene = state.sceneId;

    sceneBadgeText.textContent = cfg.badge;
    phaseLabel.textContent = state.title || cfg.title;
    phaseSubtitle.textContent = cfg.subtitle;
    resumeLabel.textContent = cfg.resumeLabel;

    if (state.liveRoom) {
      roomBadgePill.classList.remove('hidden');
      roomCodeLabel.textContent = `遥控房间 ${state.liveRoom.roomCode}`;
    } else {
      roomBadgePill.classList.add('hidden');
    }

    if (state.broadcastText.trim()) {
      broadcastBanner.classList.remove('hidden');
      broadcastBannerText.textContent = state.broadcastText.trim();
    } else {
      broadcastBanner.classList.add('hidden');
    }

    const trimmedAgenda = state.agenda.trim();
    if (trimmedAgenda) {
      agendaBox.classList.remove('hidden');
      agendaText.textContent = trimmedAgenda;
    } else {
      agendaBox.classList.add('hidden');
    }

    const activeTpl = getActiveTemplate();
    if (activeTpl && state.activeStepIndex >= 0 && state.activeStepIndex < activeTpl.steps.length) {
      courseStepBar.classList.remove('hidden');
      courseStepTitle.textContent = `${activeTpl.name} · 第 ${state.activeStepIndex + 1} / ${activeTpl.steps.length} 环节`;
      prevStepBtn.disabled = state.activeStepIndex <= 0;
      nextStepBtn.disabled = state.activeStepIndex >= activeTpl.steps.length - 1;
    } else {
      courseStepBar.classList.add('hidden');
    }

    // Trainee Progress Corner Pill & Offline Projector Split-Stage Modal
    if (state.liveRoom && state.liveRoom.checkinEnabled) {
      checkinCorner.classList.remove('hidden');
      const checkinUrl = buildModeUrl('checkin', state.liveRoom.roomCode);
      if (checkinUrl !== lastCheckinQrUrl) {
        lastCheckinQrUrl = checkinUrl;
        const qrDataUrl = createQrSvgDataUrl(checkinUrl);
        checkinQrImg.src = qrDataUrl;
        if (qrZoomImg) qrZoomImg.src = qrDataUrl;
      }
      const done = state.checkins.filter((c) => c.status === 'done').length;
      const pendingHelp = state.checkins.filter((c) => c.status === 'help' && !c.resolved).length;
      checkinDoneCount.textContent = String(done);
      checkinHelpCount.textContent = String(pendingHelp);
      if (qrZoomRoomCode) qrZoomRoomCode.textContent = state.liveRoom.roomCode;
      if (qrZoomDoneCount) qrZoomDoneCount.textContent = String(done);
      if (qrZoomHelpCount) qrZoomHelpCount.textContent = String(pendingHelp);
      if (qrZoomSceneBadge) qrZoomSceneBadge.textContent = cfg.badge;
      if (qrZoomTitle) qrZoomTitle.textContent = state.title || cfg.title;
      if (qrZoomSubtitle) qrZoomSubtitle.textContent = cfg.subtitle;
      if (qrZoomResumeLabel) qrZoomResumeLabel.textContent = cfg.resumeLabel;
      if (qrZoomStepBadge) {
        if (activeTpl && state.activeStepIndex >= 0 && state.activeStepIndex < activeTpl.steps.length) {
          qrZoomStepBadge.classList.remove('hidden');
          qrZoomStepBadge.textContent = `${activeTpl.name} · ${state.activeStepIndex + 1}/${activeTpl.steps.length}`;
        } else {
          qrZoomStepBadge.classList.add('hidden');
        }
      }
      if (qrZoomBroadcast && qrZoomBroadcastText) {
        if (state.broadcastText.trim()) {
          qrZoomBroadcast.classList.remove('hidden');
          qrZoomBroadcastText.textContent = state.broadcastText.trim();
        } else {
          qrZoomBroadcast.classList.add('hidden');
        }
      }
      if (qrZoomAgendaBox && qrZoomAgenda) {
        if (trimmedAgenda) {
          qrZoomAgendaBox.classList.remove('hidden');
          qrZoomAgenda.textContent = trimmedAgenda;
        } else {
          qrZoomAgendaBox.classList.add('hidden');
        }
      }
      if (qrZoomToggleBtn) {
        qrZoomToggleBtn.textContent = state.completed ? '重新开始' : state.running ? '暂停' : '继续';
        qrZoomToggleBtn.classList.toggle('active', !state.running || state.completed);
      }
      if (qrZoomModal) qrZoomModal.classList.toggle('hidden', !state.qrZoomOpen);
    } else {
      state.qrZoomOpen = false;
      checkinCorner.classList.add('hidden');
      if (qrZoomModal) qrZoomModal.classList.add('hidden');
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

    studioBtn.classList.toggle('active', state.studioOpen);
    studioBtn.classList.toggle('synced', Boolean(state.liveRoom));
    studioBtn.textContent = state.liveRoom ? `讲师台 · ${state.liveRoom.roomCode}` : '讲师台';
    studioDrawer.classList.toggle('hidden', !state.studioOpen);

    for (const tb of studioTabBtns) {
      tb.classList.toggle('active', tb.dataset.studioTab === state.studioTab);
    }

    updateClockAndTimerDom();
  }

  function updateClockAndTimerDom() {
    const now = new Date();
    const hms = formatClockHMS(now);
    const cdText = formatCountdown(state.remainingSec);
    topClockText.textContent = hms;
    liveClockDisplay.textContent = hms;
    if (qrZoomLiveClock) qrZoomLiveClock.textContent = hms;

    countdownDisplay.textContent = cdText;
    if (qrZoomCountdown) qrZoomCountdown.textContent = cdText;

    const ratio = state.totalSec > 0 ? Math.max(0, Math.min(1, state.remainingSec / state.totalSec)) : 0;
    const widthPct = `${(ratio * 100).toFixed(2)}%`;
    progressFill.style.width = widthPct;
    if (qrZoomProgressFill) qrZoomProgressFill.style.width = widthPct;

    const endingSoon = !state.completed && state.remainingSec <= 120 && state.remainingSec > 0;
    timepieceCard.classList.toggle('ending-soon', endingSoon);
    timepieceCard.classList.toggle('time-up', state.completed);
    timepieceCard.classList.toggle('paused', !state.running && !state.completed);
    if (qrZoomCard) {
      qrZoomCard.classList.toggle('ending-soon', endingSoon);
      qrZoomCard.classList.toggle('time-up', state.completed);
      qrZoomCard.classList.toggle('paused', !state.running && !state.completed);
    }

    if (state.completed) {
      resumeClockDisplay.textContent = '已到点';
      timerStateDisplay.textContent = '请准备继续';
      if (qrZoomResumeClock) qrZoomResumeClock.textContent = '已到点';
      if (qrZoomTimerState) qrZoomTimerState.textContent = '请准备继续';
      document.title = `时间到 · ${state.title}`;
    } else {
      const endDate = new Date(now.getTime() + state.remainingSec * 1000);
      const endHM = formatClockHM(endDate);
      const statusText = state.running ? (endingSoon ? '即将结束' : '进行中') : '已暂停';
      resumeClockDisplay.textContent = endHM;
      timerStateDisplay.textContent = statusText;
      if (qrZoomResumeClock) qrZoomResumeClock.textContent = endHM;
      if (qrZoomTimerState) qrZoomTimerState.textContent = statusText;
      document.title = `${cdText} · ${state.title}`;
    }
  }

  function switchScene(nextSceneId, pushCloud = true) {
    const cfg = SCENES[nextSceneId];
    if (!cfg) return;
    state.sceneId = nextSceneId;
    state.title = cfg.title;
    state.agenda = cfg.agenda;
    state.totalSec = cfg.defaultMinutes * 60;
    state.remainingSec = state.totalSec;
    state.running = true;
    state.completed = false;
    state.activeTemplateId = '';
    state.activeStepIndex = -1;
    state.lastTickMs = performance.now();

    stageEngine.setScene(nextSceneId);
    audioEngine.setScene(nextSceneId);
    syncEditorInputs();
    syncUiFromState();
    if (pushCloud) void pushStateToCloud();
  }

  function loadTemplateStep(template, stepIndex) {
    if (!template || stepIndex < 0 || stepIndex >= template.steps.length) return;
    const step = template.steps[stepIndex];
    const cfg = SCENES[step.sceneId] ?? SCENES.lab;
    state.sceneId = cfg.id;
    state.title = step.title;
    state.agenda = step.agenda;
    state.totalSec = step.minutes * 60;
    state.remainingSec = state.totalSec;
    state.running = true;
    state.completed = false;
    state.activeTemplateId = template.id;
    state.activeStepIndex = stepIndex;
    state.lastTickMs = performance.now();

    stageEngine.setScene(state.sceneId);
    audioEngine.setScene(state.sceneId);
    syncEditorInputs();
    syncUiFromState();
    void pushStateToCloud();
  }

  function setTimerMinutes(minutes) {
    const clamped = Math.max(1, Math.min(180, Math.round(minutes)));
    state.totalSec = clamped * 60;
    state.remainingSec = state.totalSec;
    state.running = true;
    state.completed = false;
    state.lastTickMs = performance.now();
    syncUiFromState();
    void pushStateToCloud();
  }

  function extendTimer(addSeconds) {
    state.remainingSec = Math.min(10800, state.remainingSec + addSeconds);
    state.totalSec = Math.max(state.totalSec, state.remainingSec);
    if (state.completed) {
      state.completed = false;
      state.running = true;
    }
    state.lastTickMs = performance.now();
    syncUiFromState();
    void pushStateToCloud();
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
    void pushStateToCloud();
  }

  function resetTimer() {
    state.remainingSec = state.totalSec;
    state.completed = false;
    state.running = true;
    state.lastTickMs = performance.now();
    syncUiFromState();
    void pushStateToCloud();
  }

  function syncEditorInputs() {
    customMinInput.value = String(Math.max(1, Math.round(state.totalSec / 60)));
    customTitleInput.value = state.title;
    customAgendaInput.value = state.agenda;
    const activeMin = Math.round(state.totalSec / 60);
    for (const chip of durationPresets) {
      chip.classList.toggle('active', Number(chip.dataset.min) === activeMin);
    }
  }

  function setEditorOpen(open) {
    state.editorOpen = open;
    if (open) {
      state.studioOpen = false;
      syncEditorInputs();
      wakeHud();
    }
    syncUiFromState();
  }

  function setStudioOpen(open) {
    state.studioOpen = open;
    if (open) {
      state.editorOpen = false;
      wakeHud();
      renderStudioDrawer();
    }
    syncUiFromState();
  }

  async function ensureTrainerSignedIn() {
    if (auth.currentUser) return auth.currentUser;
    state.cloudBusy = true;
    state.cloudError = '';
    renderStudioDrawer();
    const res = await signInWithGoogle();
    state.cloudBusy = false;
    if (res.user) {
      state.authFallbackUrl = '';
      state.cloudError = '';
      renderStudioDrawer();
      return res.user;
    }
    if (res.needsStandaloneWindow) {
      state.authFallbackUrl = getStandaloneAuthUrl();
    }
    if (res.errorMessage) {
      state.cloudError = res.errorMessage;
    }
    renderStudioDrawer();
    return null;
  }

  async function activateLiveRoom() {
    const user = await ensureTrainerSignedIn();
    if (!user) return;
    state.cloudBusy = true;
    state.cloudError = '';
    renderStudioDrawer();
    try {
      const room = await ensureTrainerRoom(user.uid, {
        sceneId: state.sceneId,
        title: state.title,
        agenda: state.agenda,
        durationSec: state.totalSec,
        remainingSec: state.remainingSec,
        running: state.running,
        intensity: Math.round(state.intensity * 100),
      });
      attachRoomListeners(room.roomCode, user.uid);
    } catch (err) {
      state.cloudError = err instanceof Error ? err.message : String(err);
    } finally {
      state.cloudBusy = false;
      renderStudioDrawer();
      syncUiFromState();
    }
  }

  function attachRoomListeners(roomCode, trainerUid) {
    unsubRoom?.();
    unsubCheckins?.();
    unsubRoom = subscribeLiveRoom(
      roomCode,
      (room) => {
        if (room) applyRemoteRoomSnapshot(room);
      },
      (err) => {
        state.cloudError = err;
        renderStudioDrawer();
      },
    );
    unsubCheckins = subscribeRoomCheckinsForTrainer(
      roomCode,
      trainerUid,
      (list) => {
        state.checkins = list;
        syncUiFromState();
        renderStudioDrawer();
      },
      (err) => {
        state.cloudError = err;
        renderStudioDrawer();
      },
    );
  }

  function renderStudioDrawer() {
    if (!state.studioOpen) return;

    const alertHtml = state.cloudError
      ? `<div class="studio-alert" role="alert">${escapeHtml(state.cloudError)}</div>`
      : '';

    if (!state.user) {
      studioBody.innerHTML = `
        ${alertHtml}
        <p class="studio-desc">
          主大屏无需登录即可直接投屏使用。登录讲师 Google 账号后，可立即启用：
        </p>
        <ul class="studio-feature-list">
          <li>📱 <strong>手机实时遥控</strong>：巡场时扫码加时、暂停、切场景与推送大屏广播条</li>
          <li>📋 <strong>云端课程节拍模板</strong>：一键保存全天议程，按环节顺序平滑推进</li>
          <li>🙋 <strong>学员实验进度信号灯</strong>：大屏角落展示打卡二维码与实时完成/求助计数</li>
        </ul>
        <button type="button" class="apply-btn full-btn" data-st="signin" ${state.cloudBusy ? 'disabled' : ''}>
          ${state.cloudBusy ? '正在登录...' : '使用 Google 账号登录讲师台'}
        </button>
        ${
          state.authFallbackUrl
            ? `<a class="studio-fallback-link" href="${escapeHtml(
                state.authFallbackUrl,
              )}" target="_blank" rel="noopener noreferrer">↗ 在新浏览器窗口中打开登录</a>`
            : ''
        }
      `;
      studioBody.querySelector('[data-st="signin"]')?.addEventListener('click', () => void activateLiveRoom());
      return;
    }

    const accountHeader = `
      <div class="studio-account">
        <div class="studio-account-meta">
          <strong>${escapeHtml(state.user.displayName || '讲师账号')}</strong>
          <span>${escapeHtml(state.user.email || '')}</span>
        </div>
        <button type="button" class="mini-pill-btn" data-st="signout">退出</button>
      </div>
    `;

    if (state.studioTab === 'remote') {
      if (!state.liveRoom) {
        studioBody.innerHTML = `
          ${accountHeader}
          ${alertHtml}
          <p class="studio-desc">开启实时同步房间后，系统会生成专属房间号与手机遥控二维码，巡场时扫码即可实时操控当前大屏。</p>
          <button type="button" class="apply-btn full-btn" data-st="start-room" ${state.cloudBusy ? 'disabled' : ''}>
            ${state.cloudBusy ? '正在创建实时房间...' : '🚀 开启实时遥控房间'}
          </button>
        `;
      } else {
        const remoteUrl = buildModeUrl('remote', state.liveRoom.roomCode);
        const checkinUrl = buildModeUrl('checkin', state.liveRoom.roomCode);
        const remoteQr = createQrSvgDataUrl(remoteUrl);
        const doneCount = state.checkins.filter((c) => c.status === 'done').length;
        const pendingHelps = state.checkins.filter((c) => c.status === 'help' && !c.resolved);

        studioBody.innerHTML = `
          ${accountHeader}
          ${alertHtml}
          <div class="studio-qr-card">
            <img class="studio-qr-img" src="${remoteQr}" alt="手机遥控器二维码" />
            <div class="studio-qr-info">
              <div class="studio-room-tag">房间号 <span class="mono-num">${escapeHtml(
                state.liveRoom.roomCode,
              )}</span></div>
              <p class="studio-desc">讲师手机扫码即可遥控本大屏（加时、切场、广播、看求助）。</p>
              <div class="studio-btn-row">
                <button type="button" class="mini-pill-btn" data-st="copy-remote">复制遥控链接</button>
                <a class="mini-pill-btn" href="${escapeHtml(remoteUrl)}" target="_blank" rel="noopener noreferrer">新窗口打开</a>
                <button type="button" class="mini-pill-btn" data-st="rotate-room" ${state.cloudBusy ? 'disabled' : ''}>🔄 换新房间码</button>
              </div>
            </div>
          </div>

          <form class="studio-form" data-st="broadcast-form">
            <label class="field">
              <span>向大屏推送临时广播提示</span>
              <input
                type="text"
                name="broadcast"
                maxlength="140"
                placeholder="例如：还有 3 分钟，请各组推选代表准备发言"
                value="${escapeHtml(state.broadcastText)}"
              />
            </label>
            <div class="studio-btn-row">
              <button type="submit" class="apply-btn">📣 推送广播</button>
              ${
                state.broadcastText
                  ? `<button type="button" class="mini-pill-btn" data-st="clear-broadcast">清除广播</button>`
                  : ''
              }
            </div>
          </form>

          <div class="studio-section">
            <div class="studio-sec-head">
              <span>🙋 学员实验进度信号灯（免登录直扫）</span>
              <button type="button" class="mini-pill-btn ${
                state.liveRoom.checkinEnabled ? 'active' : ''
              }" data-st="toggle-checkin">
                ${state.liveRoom.checkinEnabled ? '已开启（大屏显示扫码）' : '点击开启'}
              </button>
            </div>
            <div class="studio-stats">
              <span class="st-pill emerald">✅ 已完成 ${doneCount}</span>
              <span class="st-pill amber">🙋 待协助 ${pendingHelps.length}</span>
              <button type="button" class="mini-pill-btn" data-st="copy-checkin">复制学员链接</button>
              ${
                state.liveRoom.checkinEnabled
                  ? `<button type="button" class="mini-pill-btn" data-st="zoom-checkin-qr">🔍 放大二维码</button>`
                  : ''
              }
            </div>
            ${
              pendingHelps.length > 0
                ? `
                  <div class="studio-help-list">
                    ${pendingHelps
                      .map(
                        (c) => `
                      <div class="studio-help-item">
                        <div>
                          <strong>${escapeHtml(c.seatLabel || '学员')}</strong>
                          <span>${escapeHtml(c.note || '需要协助')}</span>
                        </div>
                        <button type="button" class="mini-pill-btn active" data-st-resolve="${escapeHtml(
                          c.id,
                        )}">已协助</button>
                      </div>`,
                      )
                      .join('')}
                  </div>
                `
                : ''
            }
            ${
              state.checkins.length > 0
                ? `<button type="button" class="mini-pill-btn" data-st="clear-checkins">清空本轮打卡 (${state.checkins.length})</button>`
                : ''
            }
          </div>
        `;

        studioBody.querySelector('[data-st="copy-remote"]')?.addEventListener('click', (e) => {
          void navigator.clipboard?.writeText(remoteUrl);
          e.currentTarget.textContent = '已复制 ✓';
        });
        studioBody.querySelector('[data-st="copy-checkin"]')?.addEventListener('click', (e) => {
          void navigator.clipboard?.writeText(checkinUrl);
          e.currentTarget.textContent = '已复制 ✓';
        });
        studioBody.querySelector('[data-st="zoom-checkin-qr"]')?.addEventListener('click', () => {
          state.studioOpen = false;
          state.qrZoomOpen = true;
          syncUiFromState();
        });
        studioBody.querySelector('[data-st="rotate-room"]')?.addEventListener('click', async () => {
          if (!state.user || !state.liveRoom || state.cloudBusy) return;
          state.cloudBusy = true;
          state.cloudError = '';
          renderStudioDrawer();
          const prevCode = state.liveRoom.roomCode;
          const prevCheckins = state.checkins;
          unsubRoom?.();
          unsubRoom = null;
          unsubCheckins?.();
          unsubCheckins = null;
          try {
            const freshRoom = await rotateTrainerRoom(
              state.user.uid,
              prevCode,
              prevCheckins,
              {
                sceneId: state.sceneId,
                title: state.title,
                agenda: state.agenda,
                durationSec: state.totalSec,
                remainingSec: state.remainingSec,
                running: state.running,
                intensity: Math.round(state.intensity * 100),
                activeTemplateId: state.activeTemplateId,
                activeStepIndex: state.activeStepIndex,
              },
            );
            state.checkins = [];
            state.broadcastText = '';
            state.lastBroadcastSeq = 0;
            state.qrZoomOpen = false;
            state.cloudError = '';
            attachRoomListeners(freshRoom.roomCode, state.user.uid);
          } catch (err) {
            state.cloudError = err instanceof Error ? err.message : String(err);
            attachRoomListeners(prevCode, state.user.uid);
          } finally {
            state.cloudBusy = false;
            renderStudioDrawer();
            syncUiFromState();
          }
        });
        studioBody.querySelector('[data-st="broadcast-form"]')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const inp = e.currentTarget.querySelector('input[name="broadcast"]');
          const text = String(inp?.value ?? '').trim().slice(0, 140);
          state.broadcastText = text;
          void pushStateToCloud({
            broadcastText: text,
            broadcastSeq: (state.liveRoom?.broadcastSeq || 0) + 1,
          });
          syncUiFromState();
        });
        studioBody.querySelector('[data-st="clear-broadcast"]')?.addEventListener('click', () => {
          state.broadcastText = '';
          void pushStateToCloud({
            broadcastText: '',
            broadcastSeq: (state.liveRoom?.broadcastSeq || 0) + 1,
          });
          syncUiFromState();
        });
        studioBody.querySelector('[data-st="toggle-checkin"]')?.addEventListener('click', () => {
          void pushStateToCloud({ checkinEnabled: !state.liveRoom.checkinEnabled });
        });
        for (const btn of studioBody.querySelectorAll('[data-st-resolve]')) {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-resolve');
            if (id) void resolveTraineeCheckin(id, true);
          });
        }
        studioBody.querySelector('[data-st="clear-checkins"]')?.addEventListener('click', () => {
          void clearRoomCheckins(state.checkins);
        });
      }
    } else {
      // Tab 2: Course Templates
      const tplListHtml =
        state.templates.length === 0
          ? `<p class="studio-desc">暂无保存的课程模板。您可以一键导入示例实战营，或新建专属课程节拍。</p>`
          : `
            <div class="studio-tpl-list">
              ${state.templates
                .map(
                  (tpl) => `
                <div class="studio-tpl-item ${state.activeTemplateId === tpl.id ? 'active' : ''}">
                  <div class="studio-tpl-meta">
                    <strong>${escapeHtml(tpl.name)}</strong>
                    <span>${tpl.steps
                      .map((s) => `${s.title}(${s.minutes}m)`)
                      .slice(0, 4)
                      .join(' → ')}${tpl.steps.length > 4 ? ' …' : ''}</span>
                  </div>
                  <div class="studio-btn-row">
                    <button type="button" class="mini-pill-btn active" data-tpl-load="${escapeHtml(
                      tpl.id,
                    )}">载入</button>
                    <button type="button" class="mini-pill-btn" data-tpl-del="${escapeHtml(tpl.id)}">删</button>
                  </div>
                </div>`,
                )
                .join('')}
            </div>
          `;

      const builderHtml = state.creatingTemplate
        ? `
          <form class="studio-builder" data-st="tpl-form">
            <label class="field">
              <span>课程名称</span>
              <input type="text" name="tplName" maxlength="60" placeholder="例如：云原生实战营 Day 1" value="${escapeHtml(
                state.draftName,
              )}" required />
            </label>
            <div class="draft-steps">
              ${state.draftSteps
                .map(
                  (st, i) => `
                <div class="draft-step-row" data-draft-idx="${i}">
                  <select class="draft-scene">
                    <option value="warmup" ${st.sceneId === 'warmup' ? 'selected' : ''}>暖场</option>
                    <option value="lab" ${st.sceneId === 'lab' ? 'selected' : ''}>实验</option>
                    <option value="break" ${st.sceneId === 'break' ? 'selected' : ''}>课间</option>
                    <option value="discussion" ${st.sceneId === 'discussion' ? 'selected' : ''}>讨论</option>
                  </select>
                  <input type="text" class="draft-title" maxlength="36" value="${escapeHtml(
                    st.title,
                  )}" placeholder="环节标题" />
                  <input type="number" class="draft-min" min="1" max="180" value="${st.minutes}" />
                  <button type="button" class="mini-icon-btn" data-draft-rm="${i}" title="移除环节">✕</button>
                </div>`,
                )
                .join('')}
            </div>
            <div class="studio-btn-row">
              <button type="button" class="mini-pill-btn" data-st="draft-add">+ 添加环节</button>
              <button type="submit" class="apply-btn">保存课程模板</button>
              <button type="button" class="mini-pill-btn" data-st="draft-cancel">取消</button>
            </div>
          </form>
        `
        : `
          <div class="studio-btn-row">
            <button type="button" class="apply-btn" data-st="new-tpl">+ 新建课程模板</button>
            <button type="button" class="mini-pill-btn" data-st="import-sample">导入全天示例模板</button>
          </div>
        `;

      studioBody.innerHTML = `
        ${accountHeader}
        ${alertHtml}
        ${builderHtml}
        ${tplListHtml}
      `;

      studioBody.querySelector('[data-st="new-tpl"]')?.addEventListener('click', () => {
        state.creatingTemplate = true;
        renderStudioDrawer();
      });
      studioBody.querySelector('[data-st="draft-cancel"]')?.addEventListener('click', () => {
        state.creatingTemplate = false;
        renderStudioDrawer();
      });
      studioBody.querySelector('[data-st="import-sample"]')?.addEventListener('click', async () => {
        try {
          await createCourseTemplate(
            state.user.uid,
            SAMPLE_WORKSHOP_TEMPLATE.name,
            SAMPLE_WORKSHOP_TEMPLATE.steps,
          );
        } catch (err) {
          state.cloudError = err instanceof Error ? err.message : String(err);
          renderStudioDrawer();
        }
      });

      function syncDraftFromDom() {
        const nameEl = studioBody.querySelector('input[name="tplName"]');
        if (nameEl) state.draftName = nameEl.value;
        const rows = Array.from(studioBody.querySelectorAll('.draft-step-row'));
        state.draftSteps = rows.map((row, idx) => {
          const prev = state.draftSteps[idx] ?? {};
          const sceneId = row.querySelector('.draft-scene')?.value || 'lab';
          const title = row.querySelector('.draft-title')?.value || SCENES[sceneId].title;
          const minutes = Math.max(1, Math.min(180, Math.round(Number(row.querySelector('.draft-min')?.value) || 15)));
          return {
            sceneId,
            title,
            minutes,
            agenda: prev.agenda ?? SCENES[sceneId].agenda,
          };
        });
      }

      studioBody.querySelector('[data-st="draft-add"]')?.addEventListener('click', () => {
        syncDraftFromDom();
        if (state.draftSteps.length < 20) {
          state.draftSteps.push({
            sceneId: 'discussion',
            title: '小组讨论',
            minutes: 15,
            agenda: SCENES.discussion.agenda,
          });
        }
        renderStudioDrawer();
      });

      for (const rmBtn of studioBody.querySelectorAll('[data-draft-rm]')) {
        rmBtn.addEventListener('click', () => {
          syncDraftFromDom();
          const idx = Number(rmBtn.getAttribute('data-draft-rm'));
          if (state.draftSteps.length > 1) {
            state.draftSteps.splice(idx, 1);
            renderStudioDrawer();
          }
        });
      }

      studioBody.querySelector('[data-st="tpl-form"]')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        syncDraftFromDom();
        try {
          await createCourseTemplate(state.user.uid, state.draftName, state.draftSteps);
          state.creatingTemplate = false;
          state.draftName = '';
          renderStudioDrawer();
        } catch (err) {
          state.cloudError = err instanceof Error ? err.message : String(err);
          renderStudioDrawer();
        }
      });

      for (const loadBtn of studioBody.querySelectorAll('[data-tpl-load]')) {
        loadBtn.addEventListener('click', () => {
          const id = loadBtn.getAttribute('data-tpl-load');
          const tpl = state.templates.find((t) => t.id === id);
          if (tpl) {
            loadTemplateStep(tpl, 0);
            setStudioOpen(false);
          }
        });
      }

      for (const delBtn of studioBody.querySelectorAll('[data-tpl-del]')) {
        delBtn.addEventListener('click', async () => {
          const id = delBtn.getAttribute('data-tpl-del');
          if (!id) return;
          try {
            await deleteCourseTemplate(id);
          } catch (err) {
            state.cloudError = err instanceof Error ? err.message : String(err);
            renderStudioDrawer();
          }
        });
      }
    }

    studioBody.querySelector('[data-st="start-room"]')?.addEventListener('click', () => void activateLiveRoom());
    studioBody.querySelector('[data-st="signout"]')?.addEventListener('click', () => void signOutGoogle());
  }

  // Firebase Auth listener (strictly gates all Firestore subscriptions)
  onAuthStateChanged(auth, (user) => {
    cleanupCloudSubs();
    state.authReady = true;
    state.cloudError = '';
    state.user = user
      ? { uid: user.uid, displayName: user.displayName || user.email || '讲师', email: user.email }
      : null;

    if (!user) {
      state.liveRoom = null;
      state.templates = [];
      state.checkins = [];
      syncUiFromState();
      renderStudioDrawer();
      return;
    }

    state.authFallbackUrl = '';
    unsubTemplates = subscribeCourseTemplates(
      user.uid,
      (list) => {
        state.templates = list;
        syncUiFromState();
        renderStudioDrawer();
      },
      (err) => {
        state.cloudError = err;
        renderStudioDrawer();
      },
    );

    // Automatically re-attach trainer's LiveRoom if URL specifies ?room=XXXXXX or trainer already has one
    if (urlRoom) {
      attachRoomListeners(urlRoom, user.uid);
    } else {
      void ensureTrainerRoom(user.uid, {
        sceneId: state.sceneId,
        title: state.title,
        agenda: state.agenda,
        durationSec: state.totalSec,
        remainingSec: state.remainingSec,
        running: state.running,
        intensity: Math.round(state.intensity * 100),
      })
        .then((room) => {
          if (auth.currentUser?.uid === user.uid) {
            attachRoomListeners(room.roomCode, user.uid);
          }
        })
        .catch((err) => {
          state.cloudError = err instanceof Error ? err.message : String(err);
          renderStudioDrawer();
        });
    }

    syncUiFromState();
    renderStudioDrawer();
  });

  // Auto-hide HUD after 4.2s of mouse stillness
  let hudHideTimer = null;
  function wakeHud() {
    document.body.classList.remove('hud-hidden');
    if (hudHideTimer !== null) window.clearTimeout(hudHideTimer);
    if (state.editorOpen || state.studioOpen) return;
    hudHideTimer = window.setTimeout(() => {
      if (!state.editorOpen && !state.studioOpen) {
        document.body.classList.add('hud-hidden');
      }
    }, 4200);
  }

  // Main animation loop
  let lastFrameMs = performance.now();
  let clockAccum = 0;

  function renderFrame(nowMs) {
    const dtSec = Math.min(0.08, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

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

    stageEngine.render(nowMs / 1000, dtSec);
    window.requestAnimationFrame(renderFrame);
  }

  // Wire controls
  for (const btn of sceneButtons) {
    btn.addEventListener('click', () => {
      switchScene(btn.dataset.scene, true);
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

  prevStepBtn.addEventListener('click', () => {
    const tpl = getActiveTemplate();
    if (tpl && state.activeStepIndex > 0) loadTemplateStep(tpl, state.activeStepIndex - 1);
    wakeHud();
  });
  nextStepBtn.addEventListener('click', () => {
    const tpl = getActiveTemplate();
    if (tpl && state.activeStepIndex < tpl.steps.length - 1) loadTemplateStep(tpl, state.activeStepIndex + 1);
    wakeHud();
  });

  dismissBroadcastBtn.addEventListener('click', () => {
    state.broadcastText = '';
    void pushStateToCloud({
      broadcastText: '',
      broadcastSeq: (state.liveRoom?.broadcastSeq || 0) + 1,
    });
    syncUiFromState();
  });

  intensitySlider.addEventListener('input', () => {
    state.intensity = Number(intensitySlider.value) / 100;
    stageEngine.setIntensity(state.intensity);
    audioEngine.setIntensity(state.intensity);
    updateIntensityLabel();
    wakeHud();
  });
  intensitySlider.addEventListener('change', () => {
    void pushStateToCloud();
  });

  audioBtn.addEventListener('click', () => {
    audioEngine.toggle();
    syncUiFromState();
    wakeHud();
  });

  editBtn.addEventListener('click', () => setEditorOpen(!state.editorOpen));
  agendaBox.addEventListener('click', () => setEditorOpen(true));
  closeEditorBtn.addEventListener('click', () => setEditorOpen(false));

  studioBtn.addEventListener('click', () => setStudioOpen(!state.studioOpen));
  roomBadgePill.addEventListener('click', () => setStudioOpen(true));
  closeStudioBtn.addEventListener('click', () => setStudioOpen(false));

  for (const tb of studioTabBtns) {
    tb.addEventListener('click', () => {
      state.studioTab = tb.dataset.studioTab;
      syncUiFromState();
      renderStudioDrawer();
    });
  }

  for (const chip of durationPresets) {
    chip.addEventListener('click', () => {
      const mins = Number(chip.dataset.min);
      if (!Number.isFinite(mins)) return;
      customMinInput.value = String(mins);
      setTimerMinutes(mins);
      syncEditorInputs();
    });
  }

  editorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const mins = Math.max(1, Math.min(180, Math.round(Number(customMinInput.value) || 15)));
    state.title = customTitleInput.value.trim().slice(0, 36) || SCENES[state.sceneId].title;
    state.agenda = customAgendaInput.value.trim().slice(0, 200);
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

  checkinCorner.addEventListener('click', () => {
    if (!state.liveRoom?.checkinEnabled) return;
    state.editorOpen = false;
    state.studioOpen = false;
    state.qrZoomOpen = true;
    syncUiFromState();
    wakeHud();
  });

  checkinCorner.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      checkinCorner.click();
    }
  });

  closeQrZoomBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.qrZoomOpen = false;
    syncUiFromState();
  });

  qrZoomCollapseBtn?.addEventListener('click', () => {
    state.qrZoomOpen = false;
    syncUiFromState();
  });

  qrZoomToggleBtn?.addEventListener('click', () => {
    togglePlayPause();
    wakeHud();
  });

  qrZoomAddFiveBtn?.addEventListener('click', () => {
    extendTimer(300);
    wakeHud();
  });

  qrZoomEditBtn?.addEventListener('click', () => {
    state.qrZoomOpen = false;
    setEditorOpen(true);
  });

  qrZoomModal?.addEventListener('click', (e) => {
    if (e.target === qrZoomModal) {
      state.qrZoomOpen = false;
      syncUiFromState();
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    stageEngine.triggerPulse(e.clientX, e.clientY);
    audioEngine.playPulseTone();
    wakeHud();
  });

  window.addEventListener('pointermove', wakeHud, { passive: true });
  window.addEventListener('resize', () => stageEngine.resize());

  window.addEventListener('keydown', (e) => {
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      if (e.key === 'Escape') {
        setEditorOpen(false);
        setStudioOpen(false);
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
      wakeHud();
    } else if (e.key === '1') {
      switchScene('break', true);
      wakeHud();
    } else if (e.key === '2') {
      switchScene('lab', true);
      wakeHud();
    } else if (e.key === '3') {
      switchScene('discussion', true);
      wakeHud();
    } else if (e.key === '4') {
      switchScene('warmup', true);
      wakeHud();
    } else if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
      extendTimer(60);
      wakeHud();
    } else if (e.key === ']') {
      extendTimer(300);
      wakeHud();
    } else if (e.key === 'ArrowLeft') {
      const tpl = getActiveTemplate();
      if (tpl && state.activeStepIndex > 0) loadTemplateStep(tpl, state.activeStepIndex - 1);
      wakeHud();
    } else if (e.key === 'ArrowRight') {
      const tpl = getActiveTemplate();
      if (tpl && state.activeStepIndex < tpl.steps.length - 1) loadTemplateStep(tpl, state.activeStepIndex + 1);
      wakeHud();
    } else if (e.key === 'r' || e.key === 'R') {
      resetTimer();
      wakeHud();
    } else if (e.key === 'm' || e.key === 'M') {
      audioEngine.toggle();
      syncUiFromState();
      wakeHud();
    } else if (e.key === 'n' || e.key === 'N') {
      setEditorOpen(!state.editorOpen);
    } else if (e.key === 'c' || e.key === 'C') {
      setStudioOpen(!state.studioOpen);
    } else if (e.key === 'f' || e.key === 'F') {
      fullscreenBtn.click();
    } else if (e.key === 'Escape') {
      if (state.qrZoomOpen) {
        state.qrZoomOpen = false;
        syncUiFromState();
      }
      if (state.editorOpen) setEditorOpen(false);
      if (state.studioOpen) setStudioOpen(false);
    }
  });

  // Boot
  updateIntensityLabel();
  switchScene('break', false);
  wakeHud();
  window.requestAnimationFrame(renderFrame);
}
