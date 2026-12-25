// Live Quiz — room state is public, answer keys stay only on the teacher device.
// Students send immutable join/answer requests; the authenticated teacher batches & processes them.

import { db } from './firebase';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';

export interface LiveQuizQuestion {
  q: string;
  options: string[];
  /** Present only in the teacher's private copy. */
  answer?: number;
  timeLimit?: number;
  /** Present only in the teacher's private copy. */
  bankId?: string;
}

export interface LiveAnswer {
  choice: number;
  /** Hidden from students until reveal/finish. */
  correct?: boolean;
  time: number;
}

export interface LivePlayer {
  id: string;
  name: string;
  emoji: string;
  score: number;
  answers: Record<number, LiveAnswer>;
  joinedAt: number;
}

export interface LiveQuizRoom {
  code: string;
  title: string;
  hostId: string;
  questions: LiveQuizQuestion[];
  state: 'lobby' | 'question' | 'reveal' | 'finished';
  currentQuestion: number;
  startedAt?: number;
  questionStartedAt?: number;
  players: Record<string, LivePlayer>;
  createdAt: number;
  revealedAnswer?: number;
  targetGradeId?: string;
  targetUnitNo?: number;
}

export interface JoinRequest {
  code: string;
  studentId: string;
  name: string;
  emoji: string;
  requestedAt: number;
}

export interface AnswerRequest {
  code: string;
  studentId: string;
  questionIndex: number;
  choice: number;
  answeredAt: number;
}

const KEY = (code: string) => `krujames_live_quiz_${code}`;
const SECRET_KEY = (code: string) => `krujames_live_quiz_secret_${code}`;
const HOST_ACTIVE_CODE_KEY = 'krujames_live_quiz_host_code_v1';
const BATCH_FLUSH_MS = 200;
const BATCH_MAX_ITEMS = 40;

const fbAvailable = () => {
  try { return !!db && !!import.meta.env.VITE_FIREBASE_PROJECT_ID; } catch { return false; }
};

const cleanForFirestore = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const safeLocalGet = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

const safeLocalSet = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* private mode / quota fallback */ }
};

const safeLocalRemove = (key: string) => {
  try { localStorage.removeItem(key); } catch { /* optional */ }
};

const safeSessionGet = (key: string): string | null => {
  try { return sessionStorage.getItem(key); } catch { return null; }
};

const safeSessionSet = (key: string, value: string) => {
  try { sessionStorage.setItem(key, value); } catch { /* optional */ }
};

const safeSessionRemove = (key: string) => {
  try { sessionStorage.removeItem(key); } catch { /* optional */ }
};

// In-memory authoritative state for current tab (prevents storage quota crashes and stale onSnapshot overwrites)
const memoryRooms = new Map<string, LiveQuizRoom>();
const memorySecrets = new Map<string, Array<{ answer?: number; bankId?: string }>>();
const hostQueues = new Map<string, Promise<void>>();
const hostInFlightCount = new Map<string, number>();

export const saveActiveHostCode = (code: string) => {
  if (code) safeSessionSet(HOST_ACTIVE_CODE_KEY, code);
  else safeSessionRemove(HOST_ACTIVE_CODE_KEY);
};

export const loadActiveHostCode = (): string => safeSessionGet(HOST_ACTIVE_CODE_KEY) || '';

export const clearActiveHostCode = () => {
  safeSessionRemove(HOST_ACTIVE_CODE_KEY);
};

const storeHostSecret = (room: LiveQuizRoom) => {
  const secretList = room.questions.map((question) => ({
    answer: question.answer,
    bankId: question.bankId,
  }));
  memorySecrets.set(room.code, secretList);
  safeSessionSet(SECRET_KEY(room.code), JSON.stringify(secretList));
};

const readHostSecret = (code: string): Array<{ answer?: number; bankId?: string }> => {
  const fromMemory = memorySecrets.get(code);
  if (fromMemory) return fromMemory;
  try {
    const raw = safeSessionGet(SECRET_KEY(code));
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      memorySecrets.set(code, parsed);
      return parsed;
    }
    return [];
  } catch {
    return [];
  }
};

export const toPublicLiveQuizRoom = (room: LiveQuizRoom): LiveQuizRoom => {
  const revealResults = room.state === 'reveal' || room.state === 'finished';
  const { revealedAnswer, ...roomWithoutReveal } = room;
  const players = Object.fromEntries(Object.entries(room.players).map(([id, player]) => [id, {
    ...player,
    score: revealResults ? player.score : 0,
    answers: Object.fromEntries(Object.entries(player.answers).map(([index, answer]) => [index, {
      choice: answer.choice,
      time: answer.time,
      ...(revealResults ? { correct: Boolean(answer.correct) } : {}),
    }])),
  }]));

  return cleanForFirestore({
    ...roomWithoutReveal,
    questions: room.questions.map(({ answer: _answer, bankId: _bankId, ...question }) => question),
    players,
    ...(room.state === 'reveal' && Number.isInteger(revealedAnswer)
      ? { revealedAnswer }
      : {}),
  });
};

const hydrateHostRoom = (publicRoom: LiveQuizRoom): LiveQuizRoom => {
  const secrets = readHostSecret(publicRoom.code);
  const questions = publicRoom.questions.map((question, index) => ({
    ...question,
    answer: Number.isInteger(question.answer) ? question.answer : secrets[index]?.answer,
    bankId: question.bankId ?? secrets[index]?.bankId,
  }));
  const players = Object.fromEntries(Object.entries(publicRoom.players).map(([id, player]) => {
    let score = 0;
    const answers = Object.fromEntries(Object.entries(player.answers).map(([rawIndex, answer]) => {
      const index = Number(rawIndex);
      const expected = questions[index]?.answer;
      const correct = Number.isInteger(expected) ? answer.choice === expected : Boolean(answer.correct);
      if (correct) score += Math.max(100, 1000 - Math.floor(Math.max(0, answer.time) / 10));
      return [rawIndex, { ...answer, correct }];
    }));
    return [id, { ...player, answers, score }];
  }));
  return { ...publicRoom, questions, players };
};

/** คำนวณเวลาตอบและคะแนนฝั่งโฮสต์เท่านั้น (ไม่เชื่อนาฬิกาเครื่องนักเรียน) */
export const applyHostAnswerToRoom = (
  room: LiveQuizRoom,
  request: Pick<AnswerRequest, 'studentId' | 'questionIndex' | 'choice'>,
  hostNow = Date.now(),
): boolean => {
  const player = room.players[request.studentId];
  const question = room.questions[request.questionIndex];
  if (
    room.state !== 'question'
    || request.questionIndex !== room.currentQuestion
    || !player
    || !question
    || player.answers[request.questionIndex]
    || !Number.isInteger(request.choice)
    || request.choice < 0
    || request.choice >= question.options.length
    || !Number.isInteger(question.answer)
  ) {
    return false;
  }
  const time = Math.max(0, hostNow - (room.questionStartedAt || hostNow));
  const correct = request.choice === question.answer;
  player.answers[request.questionIndex] = { choice: request.choice, correct, time };
  if (correct) {
    player.score += Math.max(100, 1000 - Math.floor(time / 10));
  }
  return true;
};

export const applyHostJoinToRoom = (
  room: LiveQuizRoom,
  request: JoinRequest,
): boolean => {
  if (room.state !== 'lobby' || room.players[request.studentId]) return false;
  room.players[request.studentId] = {
    id: request.studentId,
    name: request.name,
    emoji: request.emoji || '🧑‍🎓',
    score: 0,
    answers: {},
    joinedAt: Date.now(),
  };
  return true;
};

export const generateRoomCode = (): string => Math.floor(100000 + Math.random() * 900000).toString();

export const createRoom = async (
  data: Omit<LiveQuizRoom, 'state' | 'currentQuestion' | 'players' | 'createdAt'>,
): Promise<LiveQuizRoom> => {
  if (data.questions.some((question) => !Number.isInteger(question.answer))) {
    throw new Error('ทุกคำถามต้องกำหนดคำตอบที่ถูกต้อง');
  }
  const room: LiveQuizRoom = {
    ...data,
    state: 'lobby',
    currentQuestion: 0,
    players: {},
    createdAt: Date.now(),
  };
  storeHostSecret(room);
  saveActiveHostCode(room.code);
  await saveRoom(room);
  return room;
};

export const loadRoom = (code: string): LiveQuizRoom | null => {
  const fromMemory = memoryRooms.get(code);
  if (fromMemory) return structuredClone(fromMemory);
  try {
    const raw = safeLocalGet(KEY(code));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveQuizRoom;
    memoryRooms.set(code, parsed);
    return structuredClone(parsed);
  } catch {
    return null;
  }
};

// Ref-counted safe BroadcastChannel pool — closes channels cleanly when unused and never throws in WebView
const channelPool = new Map<string, { channel: BroadcastChannel; refs: number }>();

const acquireChannel = (code: string): BroadcastChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  const existing = channelPool.get(code);
  if (existing) {
    existing.refs += 1;
    return existing.channel;
  }
  try {
    const channel = new BroadcastChannel(`live-quiz-${code}`);
    channelPool.set(code, { channel, refs: 1 });
    return channel;
  } catch {
    return null;
  }
};

const releaseChannel = (code: string) => {
  const entry = channelPool.get(code);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) {
    channelPool.delete(code);
    try {
      entry.channel.close();
    } catch {
      // ignore close errors
    }
  }
};

const broadcastChange = (code: string) => {
  const existing = channelPool.get(code);
  if (existing) {
    try {
      existing.channel.postMessage({ type: 'update', ts: Date.now() });
    } catch { /* optional */ }
    return;
  }
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const temp = new BroadcastChannel(`live-quiz-${code}`);
    temp.postMessage({ type: 'update', ts: Date.now() });
    temp.close();
  } catch { /* optional */ }
};

export const saveRoom = async (room: LiveQuizRoom): Promise<void> => {
  const publicRoom = toPublicLiveQuizRoom(room);
  memoryRooms.set(room.code, structuredClone(room));
  safeLocalSet(KEY(room.code), JSON.stringify(publicRoom));
  broadcastChange(room.code);
  if (!fbAvailable()) return;
  await setDoc(doc(db, 'liveQuizzes', room.code), publicRoom);
};

/** เรียงคิวการแก้สถานะห้องฝั่งโฮสต์ทีละงาน เพื่อกัน revealAnswer / nextQuestion แข่งกับ batch คำตอบ */
const enqueueHostMutation = (code: string, task: () => Promise<void>): Promise<void> => {
  const prev = hostQueues.get(code) ?? Promise.resolve();
  hostInFlightCount.set(code, (hostInFlightCount.get(code) || 0) + 1);
  const run = prev
    .catch(() => undefined)
    .then(task)
    .finally(() => {
      const remaining = Math.max(0, (hostInFlightCount.get(code) || 1) - 1);
      if (remaining === 0) hostInFlightCount.delete(code);
      else hostInFlightCount.set(code, remaining);
    });
  hostQueues.set(code, run);
  return run;
};

const getAuthoritativeHostRoom = async (code: string): Promise<LiveQuizRoom | null> => {
  const local = loadRoom(code);
  if (local) return hydrateHostRoom(local);
  if (!fbAvailable()) return null;
  const remote = await getDoc(doc(db, 'liveQuizzes', code));
  if (!remote.exists()) return null;
  const hydrated = hydrateHostRoom(remote.data() as LiveQuizRoom);
  memoryRooms.set(code, structuredClone(hydrated));
  safeLocalSet(KEY(code), JSON.stringify(toPublicLiveQuizRoom(hydrated)));
  return hydrated;
};

export const subscribeRoom = (
  code: string,
  cb: (room: LiveQuizRoom | null) => void,
  options: { host?: boolean; onError?: (error: unknown) => void } = {},
): (() => void) => {
  const present = (room: LiveQuizRoom | null) => cb(room && options.host ? hydrateHostRoom(room) : room);
  const channel = acquireChannel(code);
  const handler = () => present(loadRoom(code));
  channel?.addEventListener('message', handler);

  let unsubFb: (() => void) | null = null;
  if (fbAvailable()) {
    unsubFb = onSnapshot(
      doc(db, 'liveQuizzes', code),
      (snapshot) => {
        if (!snapshot.exists()) {
          memoryRooms.delete(code);
          present(null);
          return;
        }
        // เมื่อโฮสต์กำลังเขียน batch/เปลี่ยนข้อ อย่าให้ snapshot เก่าจากเซิร์ฟเวอร์ย้อนทับสถานะในหน่วยความจำ
        if (options.host && (hostInFlightCount.get(code) || 0) > 0) {
          return;
        }
        const publicRoom = snapshot.data() as LiveQuizRoom;
        const stored = options.host ? hydrateHostRoom(publicRoom) : publicRoom;
        memoryRooms.set(code, structuredClone(stored));
        safeLocalSet(KEY(code), JSON.stringify(publicRoom));
        present(stored);
      },
      (error) => {
        console.warn('Live Quiz room snapshot error', error);
        options.onError?.(error);
      },
    );
  }

  present(loadRoom(code));
  // ใช้ polling เฉพาะโหมดออฟไลน์ที่ไม่มี Firestore onSnapshot
  const interval = !fbAvailable() ? globalThis.setInterval(() => present(loadRoom(code)), 2000) : null;
  return () => {
    channel?.removeEventListener('message', handler);
    releaseChannel(code);
    unsubFb?.();
    if (interval !== null) globalThis.clearInterval(interval);
  };
};

export const joinRoom = async (
  code: string,
  player: Omit<LivePlayer, 'score' | 'answers' | 'joinedAt'>,
): Promise<boolean> => {
  if (fbAvailable()) {
    const roomSnapshot = await getDoc(doc(db, 'liveQuizzes', code));
    if (!roomSnapshot.exists() || roomSnapshot.data().state !== 'lobby') return false;
    const request: JoinRequest = {
      code,
      studentId: player.id,
      name: player.name,
      emoji: player.emoji,
      requestedAt: Date.now(),
    };
    await setDoc(doc(db, 'liveQuizJoinRequests', `${code}_${player.id}`), request);
    return true;
  }

  const room = loadRoom(code);
  if (!room || room.state !== 'lobby') return false;
  room.players[player.id] = { ...player, score: 0, answers: {}, joinedAt: Date.now() };
  await saveRoom(room);
  return true;
};

export const submitAnswer = async (
  code: string,
  playerId: string,
  choice: number,
): Promise<boolean> => {
  const room = loadRoom(code);
  if (!room || room.state !== 'question' || room.players[playerId]?.answers[room.currentQuestion]) return false;
  if (!Number.isInteger(choice) || choice < 0 || choice >= (room.questions[room.currentQuestion]?.options.length || 0)) return false;

  if (fbAvailable()) {
    const request: AnswerRequest = {
      code,
      studentId: playerId,
      questionIndex: room.currentQuestion,
      choice,
      answeredAt: Date.now(),
    };
    await setDoc(doc(db, 'liveQuizAnswerRequests', `${code}_${room.currentQuestion}_${playerId}`), request);
    return true;
  }

  const hydrated = hydrateHostRoom(room);
  if (!applyHostAnswerToRoom(hydrated, { studentId: playerId, questionIndex: hydrated.currentQuestion, choice })) {
    return false;
  }
  await saveRoom(hydrated);
  return true;
};

/**
 * ฝั่งโฮสต์รวมคำขอเข้าห้อง/คำตอบของเด็กหลายสิบคนเป็น micro-batch (200ms)
 * ลดการเขียนเอกสาร liveQuizzes/{code} จาก ~35–90 RPC เหลือเพียง 1–3 RPC ต่อข้อ
 * และคิดเวลาตอบจากนาฬิกาเครื่องครูเท่านั้น
 */
export const subscribeHostRequests = (
  code: string,
  onError?: (error: unknown) => void,
): (() => void) => {
  if (!fbAvailable()) return () => undefined;

  const pendingJoins = new Map<string, { ref: DocumentReference; data: JoinRequest }>();
  const pendingAnswers = new Map<string, { ref: DocumentReference; data: AnswerRequest }>();
  const processedDocPaths = new Set<string>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const flushBatch = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (stopped || (pendingJoins.size === 0 && pendingAnswers.size === 0)) return;

    const joinBatch = Array.from(pendingJoins.values());
    const answerBatch = Array.from(pendingAnswers.values());
    pendingJoins.clear();
    pendingAnswers.clear();

    void enqueueHostMutation(code, async () => {
      const room = await getAuthoritativeHostRoom(code);
      let changed = false;
      const hostNow = Date.now();

      if (room) {
        for (const item of joinBatch) {
          if (applyHostJoinToRoom(room, item.data)) changed = true;
        }
        for (const item of answerBatch) {
          if (applyHostAnswerToRoom(room, item.data, hostNow)) changed = true;
        }
        if (changed) {
          await saveRoom(room);
        }
      }

      const refsToDelete = [...joinBatch.map((i) => i.ref), ...answerBatch.map((i) => i.ref)];
      if (refsToDelete.length > 0) {
        try {
          const batch = writeBatch(db);
          refsToDelete.forEach((docReference) => batch.delete(docReference));
          await batch.commit();
        } catch (batchErr) {
          // fallback: best-effort cleanup if batch commit partially failed
          console.warn('Live Quiz request batch delete failed', batchErr);
          await Promise.allSettled(refsToDelete.map((docReference) => deleteDoc(docReference)));
        }
      }
    }).catch((err) => {
      console.warn('Live Quiz host batch mutation failed', err);
      onError?.(err);
    });
  };

  const scheduleFlush = () => {
    if (stopped) return;
    if (pendingJoins.size + pendingAnswers.size >= BATCH_MAX_ITEMS) {
      flushBatch();
      return;
    }
    if (flushTimer === null) {
      flushTimer = setTimeout(flushBatch, BATCH_FLUSH_MS);
    }
  };

  const joinQuery = query(collection(db, 'liveQuizJoinRequests'), where('code', '==', code));
  const answerQuery = query(collection(db, 'liveQuizAnswerRequests'), where('code', '==', code));

  const unsubscribeJoins = onSnapshot(
    joinQuery,
    (snapshot) => {
      snapshot.docChanges().filter((change) => change.type === 'added').forEach((change) => {
        const path = change.doc.ref.path;
        if (processedDocPaths.has(path)) return;
        processedDocPaths.add(path);
        pendingJoins.set(path, { ref: change.doc.ref, data: change.doc.data() as JoinRequest });
      });
      if (pendingJoins.size > 0) scheduleFlush();
    },
    (error) => {
      console.warn('Live Quiz join request listener failed', error);
      onError?.(error);
    },
  );

  const unsubscribeAnswers = onSnapshot(
    answerQuery,
    (snapshot) => {
      snapshot.docChanges().filter((change) => change.type === 'added').forEach((change) => {
        const path = change.doc.ref.path;
        if (processedDocPaths.has(path)) return;
        processedDocPaths.add(path);
        pendingAnswers.set(path, { ref: change.doc.ref, data: change.doc.data() as AnswerRequest });
      });
      if (pendingAnswers.size > 0) scheduleFlush();
    },
    (error) => {
      console.warn('Live Quiz answer request listener failed', error);
      onError?.(error);
    },
  );

  return () => {
    stopped = true;
    if (flushTimer !== null) clearTimeout(flushTimer);
    unsubscribeJoins();
    unsubscribeAnswers();
  };
};

export const startQuiz = async (code: string): Promise<void> => enqueueHostMutation(code, async () => {
  const room = await getAuthoritativeHostRoom(code);
  if (!room) return;
  room.state = 'question';
  room.currentQuestion = 0;
  room.startedAt = Date.now();
  room.questionStartedAt = Date.now();
  delete room.revealedAnswer;
  await saveRoom(room);
});

export const revealAnswer = async (code: string): Promise<void> => enqueueHostMutation(code, async () => {
  const room = await getAuthoritativeHostRoom(code);
  if (!room) return;
  const answer = room.questions[room.currentQuestion]?.answer;
  if (!Number.isInteger(answer)) throw new Error('ไม่พบเฉลยของคำถามนี้ในเครื่องครู');
  room.state = 'reveal';
  room.revealedAnswer = answer;
  await saveRoom(room);
});

export const nextQuestion = async (code: string): Promise<void> => enqueueHostMutation(code, async () => {
  const room = await getAuthoritativeHostRoom(code);
  if (!room) return;
  delete room.revealedAnswer;
  if (room.currentQuestion + 1 >= room.questions.length) {
    room.state = 'finished';
  } else {
    room.currentQuestion += 1;
    room.state = 'question';
    room.questionStartedAt = Date.now();
  }
  await saveRoom(room);
});

export const closeRoom = async (code: string): Promise<void> => {
  memoryRooms.delete(code);
  memorySecrets.delete(code);
  hostQueues.delete(code);
  hostInFlightCount.delete(code);
  safeLocalRemove(KEY(code));
  safeSessionRemove(SECRET_KEY(code));
  if (loadActiveHostCode() === code) clearActiveHostCode();
  if (fbAvailable()) {
    await deleteDoc(doc(db, 'liveQuizzes', code));
  }
};

export const resetLiveQuizMemoryForTests = () => {
  memoryRooms.clear();
  memorySecrets.clear();
  hostQueues.clear();
  hostInFlightCount.clear();
  for (const [, entry] of channelPool.entries()) {
    try { entry.channel.close(); } catch { /* ignore */ }
  }
  channelPool.clear();
};
