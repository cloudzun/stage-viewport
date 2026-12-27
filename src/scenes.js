export const SCENES = {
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
    agenda: '请按实验手册完成部署与验证，如需协助请随时举手或扫码通知讲师',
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

export const VALID_SCENE_IDS = new Set(['break', 'lab', 'discussion', 'warmup']);

export const SAMPLE_WORKSHOP_TEMPLATE = {
  name: '全天技术实战营（示例模板）',
  steps: [
    {
      sceneId: 'warmup',
      title: '课前签到与环境检查',
      minutes: 10,
      agenda: '请提前连接教室 Wi-Fi，确认终端工具与演示账号可正常登录',
    },
    {
      sceneId: 'lab',
      title: '实验一 · 基础架构搭建',
      minutes: 35,
      agenda: '1. 初始化工作区  2. 启动本地服务并验证健康检查  3. 完成后请扫码打卡',
    },
    {
      sceneId: 'break',
      title: '上午茶歇',
      minutes: 15,
      agenda: '请起身放松、补充茶水与咖啡，准时回到座位进入下一主题',
    },
    {
      sceneId: 'discussion',
      title: '架构方案小组讨论',
      minutes: 20,
      agenda: '围绕高可用与成本边界展开小组讨论，每组推选 1 位代表做 3 分钟总结',
    },
    {
      sceneId: 'lab',
      title: '实验二 · 生产发布与压测',
      minutes: 40,
      agenda: '完成线上发布、日志排查与回归验证，遇到阻塞可随时点击“需要协助”',
    },
  ],
};

export function pad2(n) {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

export function formatCountdown(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const rem = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(rem)}`;
  }
  return `${pad2(mins)}:${pad2(rem)}`;
}

export function formatClockHMS(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatClockHM(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function computeLiveRemaining(room, nowMs = Date.now()) {
  if (!room) return 0;
  const base = Number.isFinite(room.remainingSecAtSync) ? Math.max(0, room.remainingSecAtSync) : 0;
  if (!room.running) return base;
  const syncedAt = Number.isFinite(room.syncedAtMs) ? room.syncedAtMs : nowMs;
  const elapsed = Math.max(0, (nowMs - syncedAt) / 1000);
  return Math.max(0, base - elapsed);
}
