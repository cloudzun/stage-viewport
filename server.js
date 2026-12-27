import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const INDEX_HTML = path.join(PUBLIC_DIR, 'index.html');
const CONFIG_PATH = path.join(__dirname, 'firebase-applet-config.json');

const PORT = Number.parseInt(process.env.PORT ?? '8080', 10) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const ROOM_CODE_RE = /^[A-Z0-9]{4,12}$/;
const CLIENT_TOKEN_RE = /^[a-f0-9]{16,64}$/;
const MAX_CHECKINS_PER_ROOM = 200;
const MAX_JSON_BODY_BYTES = 4096;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function loadFirebaseConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      projectId: String(parsed.projectId ?? '').trim(),
      databaseId: String(parsed.firestoreDatabaseId ?? '(default)').trim(),
    };
  } catch {
    return { projectId: '', databaseId: '(default)' };
  }
}

const FIREBASE_CFG = loadFirebaseConfig();
const FIRESTORE_DOC_BASE = FIREBASE_CFG.projectId
  ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CFG.projectId,
    )}/databases/${encodeURIComponent(FIREBASE_CFG.databaseId)}/documents`
  : '';

// --- In-memory Metadata Token Cache (Cloud Run runtime service account) ---

let cachedToken = '';
let cachedTokenExpiresAt = 0;

async function getAccessToken() {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const resp = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: controller.signal,
      },
    );
    if (!resp.ok) {
      throw new Error(`Metadata token request failed (${resp.status})`);
    }
    const data = await resp.json();
    cachedToken = String(data.access_token ?? '');
    const expiresInSec = Number(data.expires_in) || 300;
    cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
    if (!cachedToken) {
      throw new Error('Metadata server returned empty access token');
    }
    return cachedToken;
  } finally {
    clearTimeout(timer);
  }
}

// --- Minimal Firestore REST v1 Helpers ---

function decodeField(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number.parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return Date.parse(val.timestampValue) || Date.now();
  if ('nullValue' in val) return null;
  return undefined;
}

function decodeDocument(docJson) {
  const fields = docJson?.fields ?? {};
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeField(v);
  }
  return out;
}

function strVal(v) {
  return { stringValue: String(v ?? '') };
}

function boolVal(v) {
  return { booleanValue: Boolean(v) };
}

function tsVal(iso) {
  return { timestampValue: iso };
}

async function firestoreGetDoc(collectionName, docId) {
  if (!FIRESTORE_DOC_BASE) {
    throw new Error('Firestore configuration is unavailable');
  }
  const token = await getAccessToken();
  const url = `${FIRESTORE_DOC_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new Error(`Firestore GET ${collectionName} failed (${resp.status})`);
  }
  const json = await resp.json();
  return {
    id: docId,
    raw: json,
    data: decodeDocument(json),
  };
}

async function firestorePatchDoc(collectionName, docId, fields) {
  if (!FIRESTORE_DOC_BASE) {
    throw new Error('Firestore configuration is unavailable');
  }
  const token = await getAccessToken();
  const url = `${FIRESTORE_DOC_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!resp.ok) {
    throw new Error(`Firestore PATCH ${collectionName} failed (${resp.status})`);
  }
  return resp.json();
}

async function firestoreDeleteDoc(collectionName, docId) {
  if (!FIRESTORE_DOC_BASE) {
    throw new Error('Firestore configuration is unavailable');
  }
  const token = await getAccessToken();
  const url = `${FIRESTORE_DOC_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (resp.status === 404) return;
  if (!resp.ok) {
    throw new Error(`Firestore DELETE ${collectionName} failed (${resp.status})`);
  }
}

async function firestoreCountRoomCheckins(roomCode) {
  if (!FIRESTORE_DOC_BASE) return 0;
  const token = await getAccessToken();
  const url = `${FIRESTORE_DOC_BASE}:runQuery`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'roomCheckins' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'roomId' },
            op: 'EQUAL',
            value: { stringValue: roomCode },
          },
        },
        select: { fields: [{ fieldPath: '__name__' }] },
        limit: MAX_CHECKINS_PER_ROOM + 1,
      },
    }),
  });
  if (!resp.ok) {
    throw new Error(`Firestore count query failed (${resp.status})`);
  }
  const rows = await resp.json();
  if (!Array.isArray(rows)) return 0;
  return rows.filter((r) => Boolean(r?.document)).length;
}

// --- Sliding-Window Rate Limiter (Anti-Spam) ---

const rateBuckets = new Map();

function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  if (rateBuckets.size > 2000) {
    for (const [k, entry] of rateBuckets.entries()) {
      if (now >= entry.resetAt) rateBuckets.delete(k);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress ?? 'unknown').slice(0, 64);
}

function deriveAnonOwnerId(roomCode, clientToken) {
  const hash = crypto
    .createHash('sha256')
    .update(`${roomCode}:${clientToken}`)
    .digest('hex')
    .slice(0, 24);
  return `anon_${hash}`;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function formatPublicRoom(roomCode, data) {
  return {
    roomCode,
    sceneId: String(data.sceneId ?? 'lab'),
    title: String(data.title ?? '动手实验'),
    agenda: String(data.agenda ?? ''),
    durationSec: Number(data.durationSec) || 900,
    remainingSecAtSync: Number(data.remainingSecAtSync) || 0,
    running: Boolean(data.running),
    broadcastText: String(data.broadcastText ?? ''),
    checkinEnabled: Boolean(data.checkinEnabled),
    syncedAtMs: Number(data.syncedAtMs) || Date.now(),
  };
}

function formatPublicCheckin(data) {
  if (!data) return null;
  return {
    status: data.status === 'help' ? 'help' : 'done',
    seatLabel: String(data.seatLabel ?? ''),
    note: String(data.note ?? ''),
    resolved: Boolean(data.resolved),
    updatedAtMs: Number(data.updatedAt) || Date.now(),
  };
}

async function handleCheckinApi(req, res, url) {
  const method = req.method ?? 'GET';
  const ip = getClientIp(req);

  if (url.pathname === '/api/checkin/state' && method === 'GET') {
    if (!checkRateLimit(`read:${ip}`, 90, 60_000)) {
      sendJson(res, 429, { ok: false, error: '请求过于频繁，请稍后再试。' });
      return;
    }
    const roomCode = String(url.searchParams.get('room') ?? '').trim().toUpperCase();
    const clientToken = String(url.searchParams.get('token') ?? '').trim().toLowerCase();
    if (!ROOM_CODE_RE.test(roomCode)) {
      sendJson(res, 400, { ok: false, error: '房间号格式无效，请重新扫码。' });
      return;
    }

    try {
      const roomDoc = await firestoreGetDoc('liveRooms', roomCode);
      if (!roomDoc) {
        sendJson(res, 404, { ok: false, error: '未找到该课堂房间，可能讲师已更新房间码。' });
        return;
      }

      let myCheckin = null;
      if (CLIENT_TOKEN_RE.test(clientToken)) {
        const ownerId = deriveAnonOwnerId(roomCode, clientToken);
        const checkinDoc = await firestoreGetDoc('roomCheckins', `${roomCode}_${ownerId}`);
        if (checkinDoc && checkinDoc.data.roomOwnerId === roomDoc.data.ownerId) {
          myCheckin = formatPublicCheckin(checkinDoc.data);
        }
      }

      sendJson(res, 200, {
        ok: true,
        room: formatPublicRoom(roomCode, roomDoc.data),
        checkin: myCheckin,
      });
    } catch (err) {
      console.error('GET /api/checkin/state failed:', err);
      sendJson(res, 503, { ok: false, error: '课堂同步服务暂不可用，请稍后重试。' });
    }
    return;
  }

  if (url.pathname === '/api/checkin' && method === 'POST') {
    if (!checkRateLimit(`write:${ip}`, 25, 60_000)) {
      sendJson(res, 429, { ok: false, error: '操作太频繁，请稍候片刻再提交。' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: '提交内容格式错误。' });
      return;
    }

    const roomCode = String(body.roomCode ?? '').trim().toUpperCase();
    const clientToken = String(body.clientToken ?? '').trim().toLowerCase();
    const status = body.status === 'help' ? 'help' : body.status === 'done' ? 'done' : '';
    const seatLabel = String(body.seatLabel ?? '').trim().slice(0, 32);
    const note = status === 'help' ? String(body.note ?? '').trim().slice(0, 120) : '';

    if (!ROOM_CODE_RE.test(roomCode)) {
      sendJson(res, 400, { ok: false, error: '房间号无效，请重新扫码。' });
      return;
    }
    if (!CLIENT_TOKEN_RE.test(clientToken)) {
      sendJson(res, 400, { ok: false, error: '设备会话标识无效，请刷新页面重试。' });
      return;
    }
    if (!status) {
      sendJson(res, 400, { ok: false, error: '请选择「已完成」或「需要协助」。' });
      return;
    }
    if (!checkRateLimit(`tok:${clientToken}`, 12, 60_000)) {
      sendJson(res, 429, { ok: false, error: '切换状态过快，请几秒后再试。' });
      return;
    }

    try {
      const roomDoc = await firestoreGetDoc('liveRooms', roomCode);
      if (!roomDoc) {
        sendJson(res, 404, { ok: false, error: '未找到该课堂房间，请重新扫码最新二维码。' });
        return;
      }
      if (!roomDoc.data.checkinEnabled) {
        sendJson(res, 403, { ok: false, error: '讲师暂未开启或已结束本轮实验打卡。' });
        return;
      }

      const ownerId = deriveAnonOwnerId(roomCode, clientToken);
      const docId = `${roomCode}_${ownerId}`;
      const existing = await firestoreGetDoc('roomCheckins', docId);
      const isSameOwnerRecord =
        existing && String(existing.data.roomOwnerId ?? '') === String(roomDoc.data.ownerId ?? '');

      if (!isSameOwnerRecord) {
        const currentCount = await firestoreCountRoomCheckins(roomCode);
        if (currentCount >= MAX_CHECKINS_PER_ROOM) {
          sendJson(res, 429, { ok: false, error: '当前房间打卡人数已达上限。' });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const createdAtIso =
        isSameOwnerRecord && existing.raw?.fields?.createdAt?.timestampValue
          ? existing.raw.fields.createdAt.timestampValue
          : nowIso;

      const fields = {
        ownerId: strVal(ownerId),
        roomId: strVal(roomCode),
        roomOwnerId: strVal(roomDoc.data.ownerId),
        status: strVal(status),
        seatLabel: strVal(seatLabel || '学员'),
        note: strVal(note),
        resolved: boolVal(false),
        createdAt: tsVal(createdAtIso),
        updatedAt: tsVal(nowIso),
      };

      await firestorePatchDoc('roomCheckins', docId, fields);

      sendJson(res, 200, {
        ok: true,
        room: formatPublicRoom(roomCode, roomDoc.data),
        checkin: {
          status,
          seatLabel: seatLabel || '学员',
          note,
          resolved: false,
          updatedAtMs: Date.parse(nowIso),
        },
      });
    } catch (err) {
      console.error('POST /api/checkin failed:', err);
      sendJson(res, 503, { ok: false, error: '上报失败，请检查网络后重试。' });
    }
    return;
  }

  if (url.pathname === '/api/checkin' && method === 'DELETE') {
    if (!checkRateLimit(`write:${ip}`, 25, 60_000)) {
      sendJson(res, 429, { ok: false, error: '操作太频繁，请稍候再试。' });
      return;
    }
    const roomCode = String(url.searchParams.get('room') ?? '').trim().toUpperCase();
    const clientToken = String(url.searchParams.get('token') ?? '').trim().toLowerCase();
    if (!ROOM_CODE_RE.test(roomCode) || !CLIENT_TOKEN_RE.test(clientToken)) {
      sendJson(res, 400, { ok: false, error: '参数无效。' });
      return;
    }

    try {
      const ownerId = deriveAnonOwnerId(roomCode, clientToken);
      await firestoreDeleteDoc('roomCheckins', `${roomCode}_${ownerId}`);
      sendJson(res, 200, { ok: true });
    } catch (err) {
      console.error('DELETE /api/checkin failed:', err);
      sendJson(res, 503, { ok: false, error: '撤回失败，请稍后重试。' });
    }
    return;
  }

  sendJson(res, 405, { ok: false, error: 'Method not allowed' });
}

function serveFile(res, filePath, cacheControl, headOnly) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(stat.size),
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    if (headOnly) {
      res.end();
    } else {
      fs.createReadStream(filePath).pipe(res);
    }
    return true;
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  const host = req.headers.host || `localhost:${PORT}`;
  const url = new URL(req.url ?? '/', `http://${host}`);

  if (url.pathname === '/api/healthz') {
    sendJson(res, 200, { ok: true, app: 'stage-viewport' });
    return;
  }

  if (url.pathname === '/api/checkin' || url.pathname === '/api/checkin/state') {
    void handleCheckinApi(req, res, url);
    return;
  }

  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    sendJson(res, 400, { error: 'Invalid path' });
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relativePath);
  const insidePublic = resolved === PUBLIC_DIR || resolved.startsWith(`${PUBLIC_DIR}${path.sep}`);

  if (insidePublic) {
    const isAsset = relativePath.startsWith('assets/');
    const cacheControl = isAsset
      ? 'public, max-age=604800, immutable'
      : relativePath === 'index.html'
        ? 'no-cache'
        : 'public, max-age=300';
    if (serveFile(res, resolved, cacheControl, method === 'HEAD')) {
      return;
    }
  }

  if (serveFile(res, INDEX_HTML, 'no-cache', method === 'HEAD')) {
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`Stage Viewport listening on http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
