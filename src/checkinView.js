import { normalizeRoomCode } from './cloudStore.js';
import { SCENES, computeLiveRemaining, formatCountdown } from './scenes.js';

const TOKEN_STORAGE_KEY = 'sv_checkin_token_v1';
const SEAT_STORAGE_KEY = 'sv_checkin_seat_v1';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getOrCreateClientToken() {
  try {
    const existing = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) {
      return existing;
    }
  } catch {
    // Ignore storage restriction in private webviews.
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Fallback to in-memory token for this tab session.
  }
  return token;
}

function loadSavedSeat() {
  try {
    return String(window.localStorage.getItem(SEAT_STORAGE_KEY) ?? '').trim().slice(0, 32);
  } catch {
    return '';
  }
}

function saveSeat(seat) {
  try {
    if (seat) window.localStorage.setItem(SEAT_STORAGE_KEY, seat);
  } catch {
    // Ignore storage errors.
  }
}

export function mountCheckinView(root, rawRoomCode) {
  const roomCode = normalizeRoomCode(rawRoomCode);
  const clientToken = getOrCreateClientToken();
  document.body.classList.add('mobile-mode');
  document.title = roomCode ? `实验进度上报 · ${roomCode}` : '实验进度上报';

  let loading = true;
  let room = null;
  let myCheckin = null;
  let seatDraft = loadSavedSeat();
  let noteDraft = '';
  let saving = false;
  let errorMsg = '';
  let toastMsg = '';
  let pollInFlight = false;

  function showToast(msg) {
    toastMsg = msg;
    render();
    window.setTimeout(() => {
      if (toastMsg === msg) {
        toastMsg = '';
        render();
      }
    }, 2600);
  }

  function captureDraftInputs() {
    const seatInput = root.querySelector('input[name="seat"]');
    const noteInput = root.querySelector('input[name="note"]');
    if (seatInput) seatDraft = String(seatInput.value ?? '').trim().slice(0, 32);
    if (noteInput) noteDraft = String(noteInput.value ?? '').trim().slice(0, 120);
  }

  function isUserTyping() {
    const active = document.activeElement;
    return Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
  }

  function updateCountdownOnly() {
    const el = root.querySelector('[data-checkin-countdown]');
    if (!el || !room) return;
    el.textContent = formatCountdown(computeLiveRemaining(room));
  }

  async function fetchState(silent = false) {
    if (!roomCode || pollInFlight) return;
    pollInFlight = true;
    try {
      const qs = new URLSearchParams({ room: roomCode, token: clientToken });
      const resp = await fetch(`/api/checkin/state?${qs.toString()}`, {
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        if (!silent || !room) {
          errorMsg = data.error || '暂时无法连接到课堂房间，请稍后刷新重试。';
          if (resp.status === 404) room = null;
        }
      } else {
        room = data.room;
        myCheckin = data.checkin ?? null;
        if (!seatDraft && myCheckin?.seatLabel && myCheckin.seatLabel !== '学员') {
          seatDraft = myCheckin.seatLabel;
        }
        errorMsg = '';
      }
    } catch {
      if (!silent || !room) {
        errorMsg = '网络连接不稳定，请检查网络后点击刷新。';
      }
    } finally {
      loading = false;
      pollInFlight = false;
      if (!silent || !isUserTyping()) {
        captureDraftInputs();
        render();
      }
    }
  }

  async function submitStatus(status) {
    if (!room || !room.checkinEnabled || saving) return;
    captureDraftInputs();
    saveSeat(seatDraft);

    saving = true;
    errorMsg = '';
    render();
    try {
      const resp = await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: room.roomCode,
          clientToken,
          status,
          seatLabel: seatDraft || '学员',
          note: status === 'help' ? noteDraft : '',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        errorMsg = data.error || '上报失败，请稍后再试。';
        if (resp.status === 403 && room) {
          room = { ...room, checkinEnabled: false };
        }
      } else {
        if (data.room) room = data.room;
        myCheckin = data.checkin ?? null;
        if (status === 'done') noteDraft = '';
        showToast(status === 'done' ? '已上报：完成当前实验！' : '已通知讲师，请稍候协助');
      }
    } catch {
      errorMsg = '网络请求失败，请稍后重试。';
    } finally {
      saving = false;
      render();
    }
  }

  async function withdrawStatus() {
    if (!room || !myCheckin || saving) return;
    captureDraftInputs();
    saving = true;
    errorMsg = '';
    render();
    try {
      const qs = new URLSearchParams({ room: room.roomCode, token: clientToken });
      const resp = await fetch(`/api/checkin?${qs.toString()}`, {
        method: 'DELETE',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        errorMsg = data.error || '撤回失败，请稍后重试。';
      } else {
        myCheckin = null;
        showToast('已撤回上报状态');
      }
    } catch {
      errorMsg = '网络请求失败，请稍后重试。';
    } finally {
      saving = false;
      render();
    }
  }

  function render() {
    if (!roomCode) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <h1 class="mobile-title">未识别到课堂房间号</h1>
            <p class="mobile-muted">请扫描投影大屏上的二维码进入实验进度上报页面。</p>
            <a class="m-btn primary" href="/">返回首页</a>
          </div>
        </div>
      `;
      return;
    }

    if (loading && !room) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">课堂实验进度 · 房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">正在连接课堂房间...</h1>
            <p class="mobile-muted">无需登录，连接成功后即可一键上报实验进度。</p>
          </div>
        </div>
      `;
      return;
    }

    if (!room) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">暂未连接到课堂房间</h1>
            ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
            <button type="button" class="m-btn primary" data-action="refresh">重新连接</button>
          </div>
        </div>
      `;
      root.querySelector('[data-action="refresh"]')?.addEventListener('click', () => {
        loading = true;
        render();
        void fetchState(false);
      });
      return;
    }

    const sceneMeta = SCENES[room.sceneId] ?? SCENES.lab;
    const rem = computeLiveRemaining(room);
    const defaultSeat = seatDraft || (myCheckin?.seatLabel && myCheckin.seatLabel !== '学员' ? myCheckin.seatLabel : '');
    const defaultNote = noteDraft || myCheckin?.note || '';

    const statusBanner = !myCheckin
      ? ''
      : myCheckin.status === 'done'
        ? `<div class="m-status-banner emerald">✅ 您已标记「已完成本环节实验」</div>`
        : myCheckin.resolved
          ? `<div class="m-status-banner sky">✨ 讲师已标记您的协助请求为「已处理」</div>`
          : `<div class="m-status-banner amber">🙋 已通知讲师前来协助（${escapeHtml(
              myCheckin.seatLabel || '已上报',
            )}）</div>`;

    root.innerHTML = `
      <div class="mobile-shell">
        <header class="mobile-top">
          <div>
            <div class="mobile-kicker">免登录实验进度 · 房间 ${escapeHtml(room.roomCode)}</div>
            <div class="mobile-sub">扫码即用 · 仅本场讲师可见</div>
          </div>
          <button type="button" class="m-chip-btn" data-action="refresh">刷新状态</button>
        </header>

        ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
        ${toastMsg ? `<div class="m-toast">${escapeHtml(toastMsg)}</div>` : ''}

        <section class="mobile-card hero-mirror">
          <div class="mirror-top">
            <span class="m-badge">${escapeHtml(sceneMeta.badge)}</span>
            <span class="mono-num mirror-small-cd" data-checkin-countdown>${escapeHtml(formatCountdown(rem))}</span>
          </div>
          <div class="mirror-title">${escapeHtml(room.title)}</div>
          ${room.agenda ? `<p class="mobile-muted">${escapeHtml(room.agenda)}</p>` : ''}
          ${
            room.broadcastText
              ? `<div class="m-active-broadcast">📣 讲师广播：${escapeHtml(room.broadcastText)}</div>`
              : ''
          }
        </section>

        ${
          !room.checkinEnabled
            ? `
              <section class="mobile-card">
                <h2 class="m-sec-title">当前未开放进度上报</h2>
                <p class="mobile-muted">讲师暂未开启或已结束本轮实验打卡，请等待大屏提示。</p>
                <button type="button" class="m-btn" data-action="refresh">刷新查看是否开启</button>
              </section>
            `
            : `
              <section class="mobile-card">
                ${statusBanner}
                <div class="m-stack">
                  <label class="field">
                    <span>您的座位号或称呼（选填，方便讲师快速找到您）</span>
                    <input
                      type="text"
                      class="m-input"
                      name="seat"
                      maxlength="32"
                      placeholder="例如：第 2 排左 3 / 小林"
                      value="${escapeHtml(defaultSeat)}"
                    />
                  </label>
                  <label class="field">
                    <span>遇到的问题简述（求助时选填，最多 120 字）</span>
                    <input
                      type="text"
                      class="m-input"
                      name="note"
                      maxlength="120"
                      placeholder="例如：第 2 步依赖安装超时"
                      value="${escapeHtml(defaultNote)}"
                    />
                  </label>

                  <div class="m-grid-2">
                    <button
                      type="button"
                      class="m-action-card emerald ${myCheckin?.status === 'done' ? 'selected' : ''}"
                      data-action="mark-done"
                      ${saving ? 'disabled' : ''}
                    >
                      <span class="m-action-emoji">✅</span>
                      <strong>我已完成</strong>
                      <span class="mobile-muted">一键同步大屏进度</span>
                    </button>

                    <button
                      type="button"
                      class="m-action-card amber ${myCheckin?.status === 'help' && !myCheckin.resolved ? 'selected' : ''}"
                      data-action="mark-help"
                      ${saving ? 'disabled' : ''}
                    >
                      <span class="m-action-emoji">🙋</span>
                      <strong>需要协助</strong>
                      <span class="mobile-muted">呼叫讲师过来辅导</span>
                    </button>
                  </div>

                  ${
                    myCheckin
                      ? `<button type="button" class="m-btn" data-action="withdraw" ${
                          saving ? 'disabled' : ''
                        }>撤回我的上报状态</button>`
                      : ''
                  }
                </div>
              </section>
            `
        }
      </div>
    `;

    root.querySelectorAll('[data-action="refresh"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        captureDraftInputs();
        void fetchState(false);
      });
    });
    root.querySelector('[data-action="mark-done"]')?.addEventListener('click', () => void submitStatus('done'));
    root.querySelector('[data-action="mark-help"]')?.addEventListener('click', () => void submitStatus('help'));
    root.querySelector('[data-action="withdraw"]')?.addEventListener('click', () => void withdrawStatus());
  }

  render();
  void fetchState(false);

  const countdownTimer = window.setInterval(updateCountdownOnly, 500);
  const pollTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void fetchState(true);
    }
  }, 12_000);
  const onFocus = () => void fetchState(true);
  window.addEventListener('focus', onFocus);

  window.addEventListener('beforeunload', () => {
    window.clearInterval(countdownTimer);
    window.clearInterval(pollTimer);
    window.removeEventListener('focus', onFocus);
  });
}
