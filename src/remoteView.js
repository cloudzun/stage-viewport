import { onAuthStateChanged } from 'firebase/auth';
import {
  clearRoomCheckins,
  normalizeRoomCode,
  resolveTraineeCheckin,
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
import { SCENES, computeLiveRemaining, formatClockHM, formatCountdown } from './scenes.js';

const BROADCAST_PRESETS = [
  '还有 3 分钟，请各组开始整理发言要点',
  '遇到实验环境问题请随时举手或扫码求助',
  '课间休息即将结束，请大家回到座位',
];

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function mountRemoteView(root, rawRoomCode) {
  const roomCode = normalizeRoomCode(rawRoomCode);
  document.body.classList.add('mobile-mode');
  document.title = roomCode ? `讲师遥控器 · ${roomCode}` : '讲师遥控器';

  let currentUser = null;
  let room = null;
  let templates = [];
  let checkins = [];
  let errorMsg = '';
  let statusToast = '';
  let fallbackUrl = isEmbeddedFrame() ? getStandaloneAuthUrl() : '';
  let unsubRoom = null;
  let unsubTemplates = null;
  let unsubCheckins = null;
  let tickTimer = null;

  function showMsg(msg) {
    statusToast = msg;
    render();
    window.setTimeout(() => {
      if (statusToast === msg) {
        statusToast = '';
        render();
      }
    }, 2600);
  }

  function cleanupSubs() {
    unsubRoom?.();
    unsubTemplates?.();
    unsubCheckins?.();
    unsubRoom = null;
    unsubTemplates = null;
    unsubCheckins = null;
  }

  function getActiveTemplate() {
    if (!room || !room.activeTemplateId) return null;
    return templates.find((t) => t.id === room.activeTemplateId) ?? null;
  }

  async function applyRoomPatch(patch, toastText) {
    if (!room) return;
    try {
      await updateLiveRoom(room.roomCode, patch);
      if (toastText) showMsg(toastText);
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      render();
    }
  }

  async function jumpToStep(tpl, idx) {
    if (!tpl || idx < 0 || idx >= tpl.steps.length) return;
    const step = tpl.steps[idx];
    const sec = step.minutes * 60;
    await applyRoomPatch(
      {
        sceneId: step.sceneId,
        title: step.title,
        agenda: step.agenda,
        durationSec: sec,
        remainingSecAtSync: sec,
        running: true,
        activeTemplateId: tpl.id,
        activeStepIndex: idx,
        syncedAtMs: Date.now(),
      },
      `已切换至第 ${idx + 1}/${tpl.steps.length} 环节：${step.title}`,
    );
  }

  function updateLiveDigitsOnly() {
    const cdEl = root.querySelector('[data-remote-countdown]');
    const endEl = root.querySelector('[data-remote-end]');
    if (!cdEl || !room) return;
    const rem = computeLiveRemaining(room);
    cdEl.textContent = formatCountdown(rem);
    if (endEl) {
      endEl.textContent =
        rem <= 0 ? '已到点' : `预计 ${formatClockHM(new Date(Date.now() + rem * 1000))}`;
    }
  }

  function render() {
    if (!roomCode) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <h1 class="mobile-title">未指定房间号</h1>
            <p class="mobile-muted">请从大屏的「讲师台」扫描手机遥控二维码打开此页面。</p>
            <a class="m-btn primary" href="/">返回大屏视图</a>
          </div>
        </div>
      `;
      return;
    }

    if (!currentUser) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">讲师遥控端 · 房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">登录讲师账号连接大屏</h1>
            <p class="mobile-muted">请使用与投影大屏相同的 Google 账号登录，即可在巡场时实时暂停、加时、切换场景、推送广播与查看学员求助。</p>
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
            <h1 class="mobile-title">正在连接大屏房间...</h1>
            ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
            <p class="mobile-muted">若长时间未连接，请确认大屏已开启该房间，或点击下方返回。</p>
            <div class="m-row">
              <a class="m-btn" href="/">打开大屏</a>
              <button type="button" class="m-btn" data-action="signout">退出登录</button>
            </div>
          </div>
        </div>
      `;
      root.querySelector('[data-action="signout"]')?.addEventListener('click', () => void signOutGoogle());
      return;
    }

    if (room.ownerId !== currentUser.uid) {
      root.innerHTML = `
        <div class="mobile-shell">
          <div class="mobile-card">
            <div class="mobile-kicker">权限校验 · 房间 ${escapeHtml(roomCode)}</div>
            <h1 class="mobile-title">当前账号无此房间遥控权限</h1>
            <p class="mobile-muted">该课堂房间由其他讲师账号创建。请切换为创建此房间的 Google 账号重新登录。</p>
            <div class="m-row">
              <button type="button" class="m-btn primary" data-action="signout">切换账号</button>
              <a class="m-btn" href="/?mode=checkin&room=${encodeURIComponent(roomCode)}">前往学员打卡页</a>
            </div>
          </div>
        </div>
      `;
      root.querySelector('[data-action="signout"]')?.addEventListener('click', () => void signOutGoogle());
      return;
    }

    const rem = computeLiveRemaining(room);
    const activeTpl = getActiveTemplate();
    const doneCount = checkins.filter((c) => c.status === 'done').length;
    const pendingHelps = checkins.filter((c) => c.status === 'help' && !c.resolved);
    const resolvedHelps = checkins.filter((c) => c.status === 'help' && c.resolved).length;
    const sceneMeta = SCENES[room.sceneId] ?? SCENES.break;

    root.innerHTML = `
      <div class="mobile-shell">
        <header class="mobile-top">
          <div>
            <div class="mobile-kicker">讲师手机遥控器 · 房间 ${escapeHtml(room.roomCode)}</div>
            <div class="mobile-sub">${escapeHtml(currentUser.displayName || currentUser.email || '讲师')}</div>
          </div>
          <button type="button" class="m-chip-btn" data-action="signout">退出</button>
        </header>

        ${errorMsg ? `<div class="m-alert" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
        ${statusToast ? `<div class="m-toast">${escapeHtml(statusToast)}</div>` : ''}

        <!-- Live Mirror Card -->
        <section class="mobile-card hero-mirror">
          <div class="mirror-top">
            <span class="m-badge">${escapeHtml(sceneMeta.badge)}</span>
            <span class="mono-num mobile-muted" data-remote-end>${
              rem <= 0 ? '已到点' : `预计 ${formatClockHM(new Date(Date.now() + rem * 1000))}`
            }</span>
          </div>
          <div class="mirror-title">${escapeHtml(room.title)}</div>
          <div class="mirror-countdown mono-num" data-remote-countdown>${escapeHtml(formatCountdown(rem))}</div>

          <div class="m-grid-2">
            <button type="button" class="m-btn primary" data-action="toggle-play">${
              rem <= 0 ? '重新开始' : room.running ? '⏸ 暂停倒计时' : '▶ 继续倒计时'
            }</button>
            <button type="button" class="m-btn" data-action="reset">↺ 重置本环节</button>
          </div>
          <div class="m-grid-3">
            <button type="button" class="m-btn" data-action="add-60">+1 分钟</button>
            <button type="button" class="m-btn" data-action="add-300">+5 分钟</button>
            <button type="button" class="m-btn" data-action="add-600">+10 分钟</button>
          </div>
        </section>

        <!-- Scene Switcher -->
        <section class="mobile-card">
          <div class="m-sec-title">一键切换大屏场景</div>
          <div class="m-grid-2">
            ${Object.values(SCENES)
              .map(
                (s) => `
              <button type="button" class="m-btn ${room.sceneId === s.id ? 'active' : ''}" data-scene="${s.id}">
                ${escapeHtml(s.title)} (${s.defaultMinutes}m)
              </button>`,
              )
              .join('')}
          </div>
        </section>

        <!-- Live Broadcast -->
        <section class="mobile-card">
          <div class="m-sec-title">
            <span>大屏实时广播条</span>
            ${
              room.broadcastText
                ? `<button type="button" class="m-chip-btn" data-action="clear-broadcast">清除当前广播</button>`
                : ''
            }
          </div>
          ${
            room.broadcastText
              ? `<div class="m-active-broadcast">正在展示：${escapeHtml(room.broadcastText)}</div>`
              : ''
          }
          <form class="m-stack" data-form="broadcast">
            <input
              type="text"
              class="m-input"
              name="broadcast"
              maxlength="140"
              placeholder="输入临时提醒，立即浮现于大屏上方..."
              value="${escapeHtml(room.broadcastText)}"
            />
            <div class="m-chips-wrap">
              ${BROADCAST_PRESETS.map(
                (text, idx) =>
                  `<button type="button" class="m-chip-btn" data-bpreset="${idx}">${escapeHtml(text)}</button>`,
              ).join('')}
            </div>
            <button type="submit" class="m-btn primary">📣 推送广播到大屏</button>
          </form>
        </section>

        <!-- Course Template Stepper -->
        <section class="mobile-card">
          <div class="m-sec-title">课程节拍模板 (${templates.length})</div>
          ${
            templates.length === 0
              ? `<p class="mobile-muted">暂未保存课程模板，可在大屏「讲师台 → 课程模板」中创建或一键导入示例课程。</p>`
              : `
                ${
                  activeTpl
                    ? `
                      <div class="m-step-bar">
                        <div class="m-step-meta">
                          <strong>${escapeHtml(activeTpl.name)}</strong>
                          <span>第 ${Math.max(1, room.activeStepIndex + 1)} / ${activeTpl.steps.length} 环节</span>
                        </div>
                        <div class="m-grid-2">
                          <button type="button" class="m-btn" data-action="prev-step" ${
                            room.activeStepIndex <= 0 ? 'disabled' : ''
                          }>◀ 上一环节</button>
                          <button type="button" class="m-btn primary" data-action="next-step" ${
                            room.activeStepIndex >= activeTpl.steps.length - 1 ? 'disabled' : ''
                          }>下一环节 ▶</button>
                        </div>
                      </div>
                    `
                    : ''
                }
                <div class="m-tpl-list">
                  ${templates
                    .map(
                      (tpl) => `
                    <button type="button" class="m-tpl-item ${
                      room.activeTemplateId === tpl.id ? 'active' : ''
                    }" data-load-tpl="${escapeHtml(tpl.id)}">
                      <span>${escapeHtml(tpl.name)}</span>
                      <span class="mobile-muted">${tpl.steps.length} 个环节</span>
                    </button>`,
                    )
                    .join('')}
                </div>
              `
          }
        </section>

        <!-- Trainee Lab Progress Queue -->
        <section class="mobile-card">
          <div class="m-sec-title">
            <span>学员实验进度信号灯</span>
            <button type="button" class="m-chip-btn ${room.checkinEnabled ? 'active' : ''}" data-action="toggle-checkin">
              ${room.checkinEnabled ? '已开启扫码' : '已关闭扫码'}
            </button>
          </div>
          <div class="m-stats-row">
            <span class="m-stat emerald">✅ 已完成 ${doneCount}</span>
            <span class="m-stat amber">🙋 待协助 ${pendingHelps.length}</span>
            <span class="m-stat muted">已处理 ${resolvedHelps}</span>
          </div>
          ${
            pendingHelps.length > 0
              ? `
                <div class="m-help-list">
                  ${pendingHelps
                    .map(
                      (c) => `
                    <div class="m-help-item">
                      <div class="m-help-meta">
                        <strong>🙋 ${escapeHtml(c.seatLabel || '未填座位')}</strong>
                        <span>${escapeHtml(c.note || '请求讲师过来协助')}</span>
                      </div>
                      <button type="button" class="m-chip-btn active" data-resolve="${escapeHtml(c.id)}">已协助</button>
                    </div>`,
                    )
                    .join('')}
                </div>
              `
              : `<p class="mobile-muted">${
                  room.checkinEnabled ? '当前暂无学员举手求助。' : '开启后大屏右下角将显示学员打卡二维码。'
                }</p>`
          }
          ${
            checkins.length > 0
              ? `<button type="button" class="m-btn" data-action="clear-checkins">清空本轮打卡记录 (${checkins.length})</button>`
              : ''
          }
        </section>
      </div>
    `;

    root.querySelector('[data-action="signout"]')?.addEventListener('click', () => void signOutGoogle());

    root.querySelector('[data-action="toggle-play"]')?.addEventListener('click', () => {
      const curRem = computeLiveRemaining(room);
      if (curRem <= 0) {
        void applyRoomPatch(
          { remainingSecAtSync: room.durationSec, running: true, syncedAtMs: Date.now() },
          '已重新开始倒计时',
        );
      } else {
        void applyRoomPatch(
          { remainingSecAtSync: Math.round(curRem), running: !room.running, syncedAtMs: Date.now() },
          room.running ? '已暂停大屏倒计时' : '已继续大屏倒计时',
        );
      }
    });

    root.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      void applyRoomPatch(
        { remainingSecAtSync: room.durationSec, running: true, syncedAtMs: Date.now() },
        '已重置当前环节',
      );
    });

    for (const [sel, delta, label] of [
      ['[data-action="add-60"]', 60, '+1 分钟'],
      ['[data-action="add-300"]', 300, '+5 分钟'],
      ['[data-action="add-600"]', 600, '+10 分钟'],
    ]) {
      root.querySelector(sel)?.addEventListener('click', () => {
        const curRem = computeLiveRemaining(room);
        const nextRem = Math.min(10800, Math.round(curRem + delta));
        const nextDur = Math.max(room.durationSec, nextRem);
        void applyRoomPatch(
          { durationSec: nextDur, remainingSecAtSync: nextRem, running: true, syncedAtMs: Date.now() },
          `已为大屏延长 ${label}`,
        );
      });
    }

    for (const btn of root.querySelectorAll('[data-scene]')) {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-scene');
        const cfg = SCENES[sid];
        if (!cfg) return;
        const sec = cfg.defaultMinutes * 60;
        void applyRoomPatch(
          {
            sceneId: sid,
            title: cfg.title,
            agenda: cfg.agenda,
            durationSec: sec,
            remainingSecAtSync: sec,
            running: true,
            activeTemplateId: '',
            activeStepIndex: -1,
            syncedAtMs: Date.now(),
          },
          `已切换至：${cfg.title}`,
        );
      });
    }

    const bForm = root.querySelector('[data-form="broadcast"]');
    const bInput = bForm?.querySelector('input[name="broadcast"]');
    for (const presetBtn of root.querySelectorAll('[data-bpreset]')) {
      presetBtn.addEventListener('click', () => {
        const idx = Number(presetBtn.getAttribute('data-bpreset'));
        if (bInput && BROADCAST_PRESETS[idx]) {
          bInput.value = BROADCAST_PRESETS[idx];
        }
      });
    }
    bForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = String(bInput?.value ?? '').trim().slice(0, 140);
      void applyRoomPatch(
        { broadcastText: text, broadcastSeq: (room.broadcastSeq || 0) + 1 },
        text ? '广播已推送到大屏' : '已清除广播',
      );
    });

    root.querySelector('[data-action="clear-broadcast"]')?.addEventListener('click', () => {
      void applyRoomPatch({ broadcastText: '', broadcastSeq: (room.broadcastSeq || 0) + 1 }, '已清除大屏广播');
    });

    root.querySelector('[data-action="prev-step"]')?.addEventListener('click', () => {
      if (activeTpl && room.activeStepIndex > 0) {
        void jumpToStep(activeTpl, room.activeStepIndex - 1);
      }
    });

    root.querySelector('[data-action="next-step"]')?.addEventListener('click', () => {
      if (activeTpl && room.activeStepIndex < activeTpl.steps.length - 1) {
        void jumpToStep(activeTpl, room.activeStepIndex + 1);
      }
    });

    for (const tplBtn of root.querySelectorAll('[data-load-tpl]')) {
      tplBtn.addEventListener('click', () => {
        const id = tplBtn.getAttribute('data-load-tpl');
        const found = templates.find((t) => t.id === id);
        if (found) void jumpToStep(found, 0);
      });
    }

    root.querySelector('[data-action="toggle-checkin"]')?.addEventListener('click', () => {
      void applyRoomPatch(
        { checkinEnabled: !room.checkinEnabled },
        !room.checkinEnabled ? '已开启大屏学员进度扫码' : '已关闭学员进度扫码',
      );
    });

    for (const resBtn of root.querySelectorAll('[data-resolve]')) {
      resBtn.addEventListener('click', async () => {
        const id = resBtn.getAttribute('data-resolve');
        if (!id) return;
        try {
          await resolveTraineeCheckin(id, true);
          showMsg('已标记协助完成');
        } catch (err) {
          errorMsg = err instanceof Error ? err.message : String(err);
          render();
        }
      });
    }

    root.querySelector('[data-action="clear-checkins"]')?.addEventListener('click', async () => {
      try {
        await clearRoomCheckins(checkins);
        showMsg('已清空本轮学员打卡记录');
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
    templates = [];
    checkins = [];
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
        if (nextRoom && nextRoom.ownerId === user.uid && !unsubCheckins) {
          unsubCheckins = subscribeRoomCheckinsForTrainer(
            roomCode,
            user.uid,
            (list) => {
              checkins = list;
              render();
            },
            (err) => {
              errorMsg = err;
              render();
            },
          );
        }
        render();
      },
      (err) => {
        const msg = String(err ?? '');
        errorMsg =
          msg.includes('permission') || msg.includes('PERMISSION_DENIED')
            ? '未找到该房间，或当前登录账号不是该房间的创建讲师（如大屏已刷新房间码，请重新扫码）。'
            : msg;
        render();
      },
    );

    unsubTemplates = subscribeCourseTemplates(
      user.uid,
      (list) => {
        templates = list;
        render();
      },
      (err) => {
        errorMsg = err;
        render();
      },
    );

    render();
  });

  tickTimer = window.setInterval(updateLiveDigitsOnly, 500);
  window.addEventListener('beforeunload', () => {
    cleanupSubs();
    if (tickTimer !== null) window.clearInterval(tickTimer);
  });

  render();
}
