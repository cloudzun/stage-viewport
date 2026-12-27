import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.js';
import { SCENES, VALID_SCENE_IDS } from './scenes.js';

const ROOMS_COL = 'liveRooms';
const TEMPLATES_COL = 'courseTemplates';
const CHECKINS_COL = 'roomCheckins';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function toMillis(val) {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && typeof val.toMillis === 'function') {
    return val.toMillis();
  }
  return Date.now();
}

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function generateRoomCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return out;
}

function clampInt(val, min, max, fallback) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeStep(step) {
  const sceneId = VALID_SCENE_IDS.has(step?.sceneId) ? step.sceneId : 'lab';
  const base = SCENES[sceneId];
  const title = String(step?.title ?? base.title).trim().slice(0, 36) || base.title;
  const minutes = clampInt(step?.minutes, 1, 180, base.defaultMinutes);
  const agenda = String(step?.agenda ?? '').trim().slice(0, 200);
  return { sceneId, title, minutes, agenda };
}

function normalizeRoomDoc(id, data) {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    roomCode: String(data.roomCode ?? id),
    sceneId: VALID_SCENE_IDS.has(data.sceneId) ? data.sceneId : 'break',
    title: String(data.title ?? SCENES.break.title),
    agenda: String(data.agenda ?? ''),
    durationSec: clampInt(data.durationSec, 60, 10800, 900),
    remainingSecAtSync: clampInt(data.remainingSecAtSync, 0, 10800, 900),
    running: Boolean(data.running),
    intensity: clampInt(data.intensity, 0, 100, 55),
    broadcastText: String(data.broadcastText ?? ''),
    broadcastSeq: clampInt(data.broadcastSeq, 0, 1000000, 0),
    checkinEnabled: Boolean(data.checkinEnabled),
    activeTemplateId: String(data.activeTemplateId ?? ''),
    activeStepIndex: clampInt(data.activeStepIndex, -1, 19, -1),
    syncedAtMs: Number.isFinite(data.syncedAtMs) ? data.syncedAtMs : Date.now(),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Find the signed-in trainer's existing LiveRoom or create a fresh one.
 */
export async function ensureTrainerRoom(uid, initialStage) {
  const listPath = ROOMS_COL;
  try {
    const q = query(collection(db, ROOMS_COL), where('ownerId', '==', uid), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const existing = snap.docs[0];
      return normalizeRoomDoc(existing.id, existing.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, listPath);
  }

  const roomCode = generateRoomCode();
  const roomPath = `${ROOMS_COL}/${roomCode}`;
  const sceneId = VALID_SCENE_IDS.has(initialStage?.sceneId) ? initialStage.sceneId : 'break';
  const base = SCENES[sceneId];
  const durationSec = clampInt(initialStage?.durationSec, 60, 10800, base.defaultMinutes * 60);
  const remainingSecAtSync = clampInt(initialStage?.remainingSec, 0, durationSec, durationSec);

  const docData = {
    ownerId: uid,
    roomCode,
    sceneId,
    title: String(initialStage?.title ?? base.title).trim().slice(0, 36) || base.title,
    agenda: String(initialStage?.agenda ?? base.agenda).trim().slice(0, 200),
    durationSec,
    remainingSecAtSync,
    running: Boolean(initialStage?.running ?? true),
    intensity: clampInt(initialStage?.intensity, 0, 100, 55),
    broadcastText: '',
    broadcastSeq: 0,
    checkinEnabled: false,
    activeTemplateId: '',
    activeStepIndex: -1,
    syncedAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, ROOMS_COL, roomCode), docData);
    return normalizeRoomDoc(roomCode, { ...docData, updatedAt: Timestamp.now() });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, roomPath);
  }
}

export function subscribeLiveRoom(roomId, onRoom, onError) {
  const code = normalizeRoomCode(roomId);
  const path = `${ROOMS_COL}/${code}`;
  return onSnapshot(
    doc(db, ROOMS_COL, code),
    (snap) => {
      if (!snap.exists()) {
        onRoom(null);
        return;
      }
      onRoom(normalizeRoomDoc(snap.id, snap.data()));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    },
  );
}

export async function updateLiveRoom(roomId, patch) {
  const code = normalizeRoomCode(roomId);
  const path = `${ROOMS_COL}/${code}`;
  const clean = { updatedAt: serverTimestamp() };

  if (patch.sceneId !== undefined && VALID_SCENE_IDS.has(patch.sceneId)) {
    clean.sceneId = patch.sceneId;
  }
  if (patch.title !== undefined) {
    clean.title = String(patch.title).trim().slice(0, 36) || '课堂环节';
  }
  if (patch.agenda !== undefined) {
    clean.agenda = String(patch.agenda).trim().slice(0, 200);
  }
  if (patch.durationSec !== undefined) {
    clean.durationSec = clampInt(patch.durationSec, 60, 10800, 900);
  }
  if (patch.remainingSecAtSync !== undefined) {
    clean.remainingSecAtSync = clampInt(patch.remainingSecAtSync, 0, 10800, 0);
  }
  if (patch.running !== undefined) {
    clean.running = Boolean(patch.running);
  }
  if (patch.intensity !== undefined) {
    clean.intensity = clampInt(patch.intensity, 0, 100, 55);
  }
  if (patch.broadcastText !== undefined) {
    clean.broadcastText = String(patch.broadcastText).trim().slice(0, 140);
  }
  if (patch.broadcastSeq !== undefined) {
    clean.broadcastSeq = clampInt(patch.broadcastSeq, 0, 1000000, 0);
  }
  if (patch.checkinEnabled !== undefined) {
    clean.checkinEnabled = Boolean(patch.checkinEnabled);
  }
  if (patch.activeTemplateId !== undefined) {
    clean.activeTemplateId = String(patch.activeTemplateId).trim().slice(0, 128);
  }
  if (patch.activeStepIndex !== undefined) {
    clean.activeStepIndex = clampInt(patch.activeStepIndex, -1, 19, -1);
  }
  if (patch.syncedAtMs !== undefined) {
    clean.syncedAtMs = Math.round(Number(patch.syncedAtMs)) || Date.now();
  }

  try {
    await updateDoc(doc(db, ROOMS_COL, code), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeCourseTemplates(uid, onTemplates, onError) {
  const q = query(collection(db, TEMPLATES_COL), where('ownerId', '==', uid), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? '未命名课程'),
          steps: Array.isArray(data.steps) ? data.steps.map(sanitizeStep) : [],
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onTemplates(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, TEMPLATES_COL);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    },
  );
}

export async function createCourseTemplate(uid, name, steps) {
  const cleanName = String(name ?? '').trim().slice(0, 60) || '我的课程模板';
  const cleanSteps = Array.isArray(steps) ? steps.slice(0, 20).map(sanitizeStep) : [];
  if (cleanSteps.length === 0) {
    throw new Error('课程模板至少需要包含 1 个环节。');
  }
  try {
    const ref = await addDoc(collection(db, TEMPLATES_COL), {
      ownerId: uid,
      name: cleanName,
      steps: cleanSteps,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, TEMPLATES_COL);
  }
}

export async function deleteCourseTemplate(templateId) {
  const path = `${TEMPLATES_COL}/${templateId}`;
  try {
    await deleteDoc(doc(db, TEMPLATES_COL, templateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeRoomCheckinsForTrainer(roomId, trainerUid, onCheckins, onError) {
  const code = normalizeRoomCode(roomId);
  const q = query(
    collection(db, CHECKINS_COL),
    where('roomId', '==', code),
    where('roomOwnerId', '==', trainerUid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? ''),
          roomId: String(data.roomId ?? code),
          roomOwnerId: String(data.roomOwnerId ?? trainerUid),
          status: data.status === 'help' ? 'help' : 'done',
          seatLabel: String(data.seatLabel ?? ''),
          note: String(data.note ?? ''),
          resolved: Boolean(data.resolved),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onCheckins(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, CHECKINS_COL);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    },
  );
}

export function subscribeMyCheckin(roomId, traineeUid, onMine, onError) {
  const code = normalizeRoomCode(roomId);
  const docId = `${code}_${traineeUid}`;
  const path = `${CHECKINS_COL}/${docId}`;
  return onSnapshot(
    doc(db, CHECKINS_COL, docId),
    (snap) => {
      if (!snap.exists()) {
        onMine(null);
        return;
      }
      const data = snap.data();
      onMine({
        id: snap.id,
        ownerId: String(data.ownerId ?? traineeUid),
        roomId: String(data.roomId ?? code),
        roomOwnerId: String(data.roomOwnerId ?? ''),
        status: data.status === 'help' ? 'help' : 'done',
        seatLabel: String(data.seatLabel ?? ''),
        note: String(data.note ?? ''),
        resolved: Boolean(data.resolved),
        updatedAtMs: toMillis(data.updatedAt),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    },
  );
}

export async function upsertTraineeCheckin(roomId, roomOwnerId, traineeUid, payload) {
  const code = normalizeRoomCode(roomId);
  const docId = `${code}_${traineeUid}`;
  const path = `${CHECKINS_COL}/${docId}`;
  const status = payload.status === 'help' ? 'help' : 'done';
  const seatLabel = String(payload.seatLabel ?? '').trim().slice(0, 32);
  const note = String(payload.note ?? '').trim().slice(0, 120);

  let op = OperationType.CREATE;
  try {
    const ref = doc(db, CHECKINS_COL, docId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      op = OperationType.UPDATE;
      await updateDoc(ref, {
        status,
        seatLabel,
        note,
        resolved: false,
        updatedAt: serverTimestamp(),
      });
    } else {
      op = OperationType.CREATE;
      await setDoc(ref, {
        ownerId: traineeUid,
        roomId: code,
        roomOwnerId,
        status,
        seatLabel,
        note,
        resolved: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, op, path);
  }
}

export async function resolveTraineeCheckin(checkinId, resolved) {
  const path = `${CHECKINS_COL}/${checkinId}`;
  try {
    await updateDoc(doc(db, CHECKINS_COL, checkinId), {
      resolved: Boolean(resolved),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCheckin(checkinId) {
  const path = `${CHECKINS_COL}/${checkinId}`;
  try {
    await deleteDoc(doc(db, CHECKINS_COL, checkinId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearRoomCheckins(checkins) {
  await Promise.all(checkins.map((c) => deleteCheckin(c.id)));
}
