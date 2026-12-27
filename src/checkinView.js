import { onAuthStateChanged } from 'firebase/auth';
import {
  deleteCheckin,
  normalizeRoomCode,
  subscribeLiveRoom,
  subscribeMyCheckin,
  upsertTraineeCheckin,
} from './cloudStore.js';
import {
  auth,
  getStandaloneAuthUrl,
  isEmbeddedFrame,
  signInWithGoogle,
  signOutGoogle,
} from './firebase.js';
import { SCENES, computeLiveRemaining, formatCountdown } from './scenes.js';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function mountCheckinView(root, rawRoomCode) {
  const roomCode = normalizeRoomCode(rawRoomCode);
  document.body.classList.add('mobile-mode');
  document.title = roomCode ? `实验进度打卡 · ${roomCode}` : '实验进度打卡';

  let currentUser = null;
  let room = null;
  let myCheckin = null;
  let seatDraft = '';
  let noteDraft = '';
  let saving = false;
  let errorMsg = '';
  let toastMsg = '';
  let fallbackUrl = isEmbeddedFrame() ? getStandaloneAuthUrl() : '';
  let unsubRoom = null;
  let unsubMine = null;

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

  function cleanupSubs() {
    unsubRoom?.();
    unsubMine?.();
    unsubRoom = null;
    unsubMine = null;
  }

  function updateCountdownOnly() {
    const el = root.querySelector('[data-checkin-countdown]');
    if (!el || !room) return;
    el.textContent = formatCountdown(computeLiveRemaining(room));
  }

  async function submitStatus(status) {
    if (!currentUser || !room || !room.checkinEnabled) return;
    const seatInput = root.querySelector('input[name="seat"]');
    const noteInput = root.querySelector('input[name="note"]');
    seatDraft = String(seatInput?.value ?? seatDraft).trim().slice(0, 32);
    noteDraft = String(noteInput?.value ?? noteDraft).trim().slice(0, 120);

    saving = true;
    errorMsg = '';
    render();
    try {
      await upsertTraineeCheckin(room.roomCode, room.ownerId, currentUser.uid, {
        status,
        seatLabel: seatDraft || currentUser.displayName?.slice(0, 24) || '学员',
        note: status === 'help' ? noteDraft : '',
      });
      showToast(status === 'done' ? '已上报：完成当前实验！' : '已通知讲师，请稍候协助');
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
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
            <p class="mobile-muted">请扫描投影大屏右下角的二维码进入实验进度打卡页面。</p>
            <a class="m-btn primary" href="/">返回首页</a>
          </div>
        </div>
      `;
      return;
    }

    if (!currentUser) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">学员实验进度 · 房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">登录并上报实验进度</h1>
            <p class="mobile-muted">使用 Google 账号一键登录后，可随时点击「我已完成」或「需要协助」，仅本场讲师可见您的座位与求助信息。</p>
            ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
            <button type="button" class="m-btn primary" data-action="signin">使用 Google 账号登录</button>
            ${
              fallbackUrl
                ? `<a class="m-link-btn" href="${escapeHtml(fallbackUrl)}" target="_blank" rel="noopener noreferrer">↗ 在新浏览器窗口中打开登录</a>`
                : ''
            }
          </div>
        </div>
      `;
      root.querySelector('[data-action="signin"]')?.addEventListener('click', async () => {
        errorMsg = '';
        const res = await signInWithGoogle();
        if (res.needsStandaloneWindow) fallbackUrl = getStandaloneAuthUrl();
        if (res.errorMessage) errorMsg = res.errorMessage;
        render();
      });
      return;
    }

    if (!room) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">正在连接课堂房间...</h1>
            ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
            <button type="button" class="m-btn" data-action="signout">退出登录</button>
          </div>
        </div>
      `;
      root.querySelector('[data-action="signout"]')?.addEventListener('click', () => void signOutGoogle());
      return;
    }

    const sceneMeta = SCENES[room.sceneId] ?? SCENES.lab;
    const rem = computeLiveRemaining(room);
    const defaultSeat = seatDraft || myCheckin?.seatLabel || currentUser.displayName?.slice(0, 24) || '';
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
            <div class="mobile-kicker">课堂实验进度 · 房间 ${escapeHtml(room.roomCode)}</div>
            <div class="mobile-sub">${escapeHtml(currentUser.displayName || currentUser.email || '学员')}</div>
          </div>
          <button type="button" class="m-chip-btn" data-action="signout">退出</button>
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
                <p class="mobile-muted">讲师暂未开启本环节的实验进度打卡，请等待大屏提示。</p>
              </section>
            `
            : `
              <section class="mobile-card">
                ${statusBanner}
                <div class="m-stack">
                  <label class="field">
                    <span>您的座位号或称呼（方便讲师快速找到您）</span>
                    <input
                      type="text"
                      class="m-input"
                      name="seat"
                      maxlength="32"
                      placeholder="例如：第 2 排左 3 / Alex"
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
                      <span class="mobile-muted">上报进度给大屏</span>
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
                      ? `<button type="button" class="m-btn" data-action="withdraw">撤回我的上报状态</button>`
                      : ''
                  }
                </div>
              </section>
            `
        }
      </div>
    `;

    root.querySelector('[data-action="signout"]')?.addEventListener('click', () => void signOutGoogle());
    root.querySelector('[data-action="mark-done"]')?.addEventListener('click', () => void submitStatus('done'));
    root.querySelector('[data-action="mark-help"]')?.addEventListener('click', () => void submitStatus('help'));
    root.querySelector('[data-action="withdraw"]')?.addEventListener('click', async () => {
      if (!myCheckin) return;
      try {
        await deleteCheckin(myCheckin.id);
        showToast('已撤回上报状态');
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : String(err);
        render();
      }
    });
  }

  onAuthStateChanged(auth, (user) => {
    cleanupSubs();
    currentUser = user;
    room = null;
    myCheckin = null;
    errorMsg = '';

    if (!user || !roomCode) {
      render();
      return;
    }

    fallbackUrl = '';
    unsubRoom = subscribeLiveRoom(
      roomCode,
      (nextRoom) => {
        room = nextRoom;
        render();
      },
      (err) => {
        errorMsg = err;
        render();
      },
    );

    unsubMine = subscribeMyCheckin(
      roomCode,
      user.uid,
      (mine) => {
        myCheckin = mine;
        render();
      },
      (err) => {
        errorMsg = err;
        render();
      },
    );

    render();
  });

  const timer = window.setInterval(updateCountdownOnly, 500);
  window.addEventListener('beforeunload', () => {
    cleanupSubs();
    window.clearInterval(timer);
  });

  render();
}
