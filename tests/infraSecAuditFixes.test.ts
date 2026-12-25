import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory Storage helper for deterministic browser-like tests
class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.get(key) ?? null; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
}

const localStore = new MemoryStorage();
const sessionStore = new MemoryStorage();
vi.stubGlobal('localStorage', localStore);
vi.stubGlobal('sessionStorage', sessionStore);

import handler, {
  ALLOWED_MODELS,
  checkRateLimit,
  clampMaxTokens,
  isAllowedOrigin,
  resetRateLimiterForTests,
} from '../api/ai-tutor.js';
import { loadSettings, saveSettings } from '../src/services/aiTutorService';
import { exportBackup, importBackup, isSensitiveBackupKey } from '../src/services/backupService';
import { PersistentSaveQueue } from '../src/services/persistentSaveQueue';
import {
  clearProgressCache,
  getProgress,
  trackWorldMissionEvidence,
} from '../src/services/progressService';
import {
  getGoogleDriveAppsScriptTemplate,
  validateDirectUploadFile,
} from '../src/services/homeworkService';
import { fetchCustomSlides, parseMarkdownToSlides } from '../src/services/slideService';
import {
  getAdminSession,
  isVerifiedAdminAuthed,
  resetVerifiedAdminSessionForTests,
} from '../src/services/authAdmin';
import {
  fetchUnlockedUnits,
  isUnitLocked,
  loadUnlockedUnitsForScoring,
  subscribeUnlockedUnits,
} from '../src/services/unitLockService';
import {
  applyHostAnswerToRoom,
  clearActiveHostCode,
  createRoom,
  loadActiveHostCode,
  loadRoom,
  resetLiveQuizMemoryForTests,
  saveActiveHostCode,
  saveRoom,
  subscribeRoom,
  type LiveQuizRoom,
} from '../src/services/liveQuizService';
import { syncAllRostersWithOfficialDmc2569 } from '../src/services/rosterService';
import { clearSharedPcTransientData } from '../src/context/AuthContext';
import { subscribeVirtualRoomState } from '../src/services/virtualClassroomService';

const readRepoFile = (relPath: string) =>
  readFileSync(fileURLToPath(new URL(`../${relPath}`, import.meta.url)), 'utf8');

const createMockRes = () => {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader: (k: string, v: string) => { headers[k] = v; },
    status: (code: number) => {
      statusCode = code;
      return {
        json: (payload: unknown) => { body = payload; },
      };
    },
    get result() { return { statusCode, body, headers }; },
  };
  return res;
};

beforeEach(() => {
  localStore.clear();
  sessionStore.clear();
  clearProgressCache();
  resetVerifiedAdminSessionForTests();
  resetLiveQuizMemoryForTests();
  resetRateLimiterForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal('localStorage', localStore);
  vi.stubGlobal('sessionStorage', sessionStore);
});

describe('P0-3: AI Tutor proxy hardening & client key removal', () => {
  it('validates Origin/Host and blocks cross-origin or missing origin requests', () => {
    expect(isAllowedOrigin({ headers: { origin: 'https://school.example', host: 'school.example' } })).toBe(true);
    expect(isAllowedOrigin({ headers: { origin: 'http://localhost:5173', host: 'example.com' } })).toBe(true);
    expect(isAllowedOrigin({ headers: { origin: 'https://evil.attacker', host: 'school.example' } })).toBe(false);
    expect(isAllowedOrigin({ headers: { host: 'school.example' } })).toBe(false);
  });

  it('clamps max_tokens to strictly positive integers within cap', () => {
    expect(clampMaxTokens(-50, 4096)).toBe(1024);
    expect(clampMaxTokens(0, 4096)).toBe(1024);
    expect(clampMaxTokens('NaN', 4096)).toBe(1024);
    expect(clampMaxTokens(99999, 4096)).toBe(4096);
    expect(clampMaxTokens(512.9, 4096)).toBe(512);
    expect(ALLOWED_MODELS).toContain('claude-opus-4-7');
    expect(ALLOWED_MODELS).toContain('claude-opus-4-8');
  });

  it('enforces per-IP rate limiting and returns 429 with Retry-After', async () => {
    const now = Date.now();
    for (let i = 0; i < 15; i += 1) {
      expect(checkRateLimit('10.0.0.1', now + i).allowed).toBe(true);
    }
    const blocked = checkRateLimit('10.0.0.1', now + 20);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { origin: 'http://localhost:5173', host: 'localhost:5173', 'x-forwarded-for': '10.0.0.1' },
        body: { messages: [{ role: 'user', content: 'hi' }] },
      },
      res,
    );
    expect(res.result.statusCode).toBe(429);
    expect(Number(res.result.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('rejects cross-origin requests with 403 and handles non-JSON upstream errors safely', async () => {
    const res403 = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { origin: 'https://attacker.evil', host: 'krujames.vercel.app' },
        body: { messages: [{ role: 'user', content: 'hi' }] },
      },
      res403,
    );
    expect(res403.result.statusCode).toBe(403);

    const prevKey = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-server-key';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      text: async () => '<html>Bad Gateway</html>',
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const res502 = createMockRes();
      await handler(
        {
          method: 'POST',
          headers: { origin: 'http://localhost:5173', host: 'localhost:5173', 'x-forwarded-for': '10.0.0.2' },
          body: { model: 'claude-opus-4-7', max_tokens: -10, messages: [{ role: 'user', content: 'สวัสดี' }] },
        },
        res502,
      );
      expect(res502.result.statusCode).toBe(502);
      // Unauthenticated request requesting opus must be downgraded to Haiku and negative max_tokens clamped
      const sentPayload = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { model: string; max_tokens: number };
      expect(sentPayload.model).toBe('claude-haiku-4-5-20251001');
      expect(sentPayload.max_tokens).toBe(1024);
    } finally {
      if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prevKey;
    }
  });

  it('scrubs legacy client apiKey from localStorage and blocks external proxy URLs', () => {
    localStore.setItem('krujames_ai_settings', JSON.stringify({
      apiKey: 'sk-ant-leaked-secret',
      apiUrl: 'https://evil.example/steal',
      model: 'claude-opus-4-7',
      systemPrompt: 'custom prompt',
    }));

    const loaded = loadSettings();
    expect('apiKey' in loaded).toBe(false);
    expect(loaded.apiUrl).toBeUndefined();
    expect(loaded.model).toBe('claude-opus-4-7');
    expect(localStore.getItem('krujames_ai_settings')).not.toContain('sk-ant-leaked-secret');

    saveSettings({
      apiKey: 'sk-ant-should-never-store',
      apiUrl: '/api/ai-tutor',
      model: 'claude-sonnet-4-6',
      systemPrompt: 'safe prompt',
    } as Parameters<typeof saveSettings>[0]);
    const savedRaw = localStore.getItem('krujames_ai_settings') || '';
    expect(savedRaw).not.toContain('sk-ant-');
    expect(JSON.parse(savedRaw).apiUrl).toBe('/api/ai-tutor');
  });
});

describe('P0-4: Firestore/Storage rules, undefined stripping, Drive validation & unified config', () => {
  it('enables ignoreUndefinedProperties in firebase.ts and aligns unified_game_config under settings/', () => {
    const firebaseSrc = readRepoFile('src/services/firebase.ts');
    expect(firebaseSrc).toContain('ignoreUndefinedProperties: true');

    const unifiedSrc = readRepoFile('src/services/unifiedDatabaseService.ts');
    expect(unifiedSrc).toContain("const CLOUD_CONFIG_COLLECTION = 'settings'");
    expect(unifiedSrc).not.toContain("const CLOUD_CONFIG_COLLECTION = 'site_settings'");

    const storageRules = readRepoFile('storage.rules');
    expect(storageRules).toContain('match /homework_uploads/{classroom}/{assignmentId}/{fileName}');
    expect(storageRules).toContain('10 * 1024 * 1024');
  });

  it('omits undefined slideIndex from 3D world activities in progressService', async () => {
    await trackWorldMissionEvidence({
      studentId: 'ป.1_1_ทดสอบ',
      gradeId: 'P1',
      unitNo: 1,
      eventId: 'artifact-1',
      kind: 'artifact',
      detail: 'สร้างบ้าน 3 มิติ',
    });
    const progress = getProgress('ป.1_1_ทดสอบ');
    expect(progress.activities).toHaveLength(1);
    expect('index' in progress.activities[0]).toBe(false);
  });

  it('omits undefined keys in parseMarkdownToSlides and survives corrupt localStorage in fetchCustomSlides', async () => {
    const slides = parseMarkdownToSlides('# หัวข้อทดสอบ\nเนื้อหาสั้นๆ');
    expect(slides).toHaveLength(1);
    expect(Object.values(slides[0]).every((v) => v !== undefined)).toBe(true);

    localStore.setItem('custom_slides_p1_1', '{corrupt-json');
    const fetched = await fetchCustomSlides('p1', 1);
    expect(fetched).toBeNull();
  });

  it('validates direct homework uploads against dangerous extensions, MIME types, and >35MB size', () => {
    expect(validateDirectUploadFile('xss.html', 'text/html', 1024).valid).toBe(false);
    expect(validateDirectUploadFile('vector.svg', 'image/svg+xml', 1024).valid).toBe(false);
    expect(validateDirectUploadFile('malware.exe', 'application/octet-stream', 1024).valid).toBe(false);
    expect(validateDirectUploadFile('huge.png', 'image/png', 40 * 1024 * 1024).valid).toBe(false);
    expect(validateDirectUploadFile('project.sb3', 'application/octet-stream', 20 * 1024 * 1024).valid).toBe(true);
    expect(validateDirectUploadFile('work.png', 'image/png', 200_000).valid).toBe(true);
    expect(validateDirectUploadFile('report.pdf', 'application/pdf', 500_000).valid).toBe(true);

    const template = getGoogleDriveAppsScriptTemplate('https://drive.google.com/drive/folders/1234567890abcdef');
    expect(template).toContain('SHARED_SECRET');
    expect(template).toContain('ALLOWED_MIME_RE');
    expect(template).toContain('MAX_UPLOAD_BYTES');
  });
});

describe('P0-6: Shared-PC session cleanup & Backup secret exclusion', () => {
  it('clears progress cache, session access codes, and transient student/grade caches while preserving teacher outbox', async () => {
    await trackWorldMissionEvidence({
      studentId: 'ป.2_1_สมชาย',
      gradeId: 'p2',
      unitNo: 1,
      eventId: 'game-1',
      kind: 'game',
      detail: 'เกมทดสอบ',
    });
    sessionStore.setItem('current_student', JSON.stringify({ id: 'ป.2_1_สมชาย' }));
    sessionStore.setItem('krujames_access_granted_v1', '1');
    sessionStore.setItem('kj_world_access_room_p2', 'ok');
    localStore.setItem('krujames_grades_v1_ป.2_main', '[]');
    localStore.setItem('krujames_submissions_v1', '[]');
    localStore.setItem('krujames_chat_ป.2_1_สมชาย', '[]');
    localStore.setItem('krujames_teacher_grade_outbox_v1', '[{"key":"keep"}]');

    clearSharedPcTransientData();

    expect(getProgress('ป.2_1_สมชาย').activities).toHaveLength(0);
    expect(sessionStore.getItem('current_student')).toBeNull();
    expect(sessionStore.getItem('krujames_access_granted_v1')).toBeNull();
    expect(sessionStore.getItem('kj_world_access_room_p2')).toBeNull();
    expect(localStore.getItem('krujames_grades_v1_ป.2_main')).toBeNull();
    expect(localStore.getItem('krujames_submissions_v1')).toBeNull();
    expect(localStore.getItem('krujames_chat_ป.2_1_สมชาย')).toBeNull();
    // Outbox must stay intact (actor-isolated in PersistentSaveQueue)
    expect(localStore.getItem('krujames_teacher_grade_outbox_v1')).toBe('[{"key":"keep"}]');
  });

  it('excludes sensitive auth/AI/session keys from exportBackup and blocks arbitrary/sensitive keys in importBackup', () => {
    localStore.setItem('krujames_admin_session_v1', '{"uid":"secret"}');
    localStore.setItem('krujames_ai_settings', '{"apiKey":"sk-ant-123"}');
    localStore.setItem('krujames_gdrive_bridge_config_v1', '{"sharedSecret":"topsecret"}');
    localStore.setItem('current_student', '{"id":"s1"}');
    localStore.setItem('krujames_announcements_v1', '["hello"]');

    const exported = exportBackup();
    expect(exported.data['krujames_announcements_v1']).toBe('["hello"]');
    expect(exported.data['krujames_admin_session_v1']).toBeUndefined();
    expect(exported.data['krujames_ai_settings']).toBeUndefined();
    expect(exported.data['krujames_gdrive_bridge_config_v1']).toBeUndefined();
    expect(exported.data['current_student']).toBeUndefined();
    expect(isSensitiveBackupKey('krujames_admin_session_v1')).toBe(true);

    localStore.clear();
    const res = importBackup(JSON.stringify({
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      data: {
        krujames_announcements_v1: '["ok"]',
        krujames_admin_session_v1: '{"forged":true}',
        arbitrary_evil_key: 'pwned',
      },
    }));
    expect(res.imported).toBe(1);
    expect(res.errors.length).toBe(2);
    expect(localStore.getItem('krujames_announcements_v1')).toBe('["ok"]');
    expect(localStore.getItem('krujames_admin_session_v1')).toBeNull();
    expect(localStore.getItem('arbitrary_evil_key')).toBeNull();
  });
});

describe('P1-2: Live Quiz resilience, host-clock scoring, persistence & safe BroadcastChannel', () => {
  it('survives localStorage quota errors without crashing saveRoom/createRoom', async () => {
    const origSet = localStore.setItem.bind(localStore);
    localStore.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      const created = await createRoom({
        code: '654321',
        title: 'Quota Safe Room',
        hostId: 'teacher',
        questions: [{ q: '1+1?', options: ['1', '2', '3', '4'], answer: 1 }],
      });
      expect(created.code).toBe('654321');
      await expect(saveRoom(created)).resolves.toBeUndefined();
      expect(loadRoom('654321')?.title).toBe('Quota Safe Room');
    } finally {
      localStore.setItem = origSet;
    }
  });

  it('computes answer timing from host clock (ignoring tampered student clock)', () => {
    const room: LiveQuizRoom = {
      code: '111222',
      title: 'Clock test',
      hostId: 'teacher',
      state: 'question',
      currentQuestion: 0,
      questionStartedAt: 10_000,
      createdAt: 9_000,
      questions: [{ q: 'Q1', options: ['A', 'B'], answer: 1 }],
      players: {
        s1: { id: 's1', name: 'นักเรียน', emoji: '🧑‍🎓', score: 0, answers: {}, joinedAt: 9_500 },
      },
    };
    // Host clock is 5,000ms after questionStartedAt → score should be 1000 - 500 = 500
    const applied = applyHostAnswerToRoom(
      room,
      { studentId: 's1', questionIndex: 0, choice: 1 },
      15_000,
    );
    expect(applied).toBe(true);
    expect(room.players.s1.answers[0].time).toBe(5_000);
    expect(room.players.s1.score).toBe(500);
  });

  it('persists active host room code and works when BroadcastChannel is unavailable', () => {
    saveActiveHostCode('987654');
    expect(loadActiveHostCode()).toBe('987654');
    clearActiveHostCode();
    expect(loadActiveHostCode()).toBe('');

    vi.stubGlobal('BroadcastChannel', undefined);
    const seen: Array<LiveQuizRoom | null> = [];
    const unsub = subscribeRoom('987654', (r) => seen.push(r));
    expect(seen).toEqual([null]);
    expect(() => unsub()).not.toThrow();
  });
});

describe('P1-5: PersistentSaveQueue rollback, no head-of-line blocking, actor isolation & roster sync status', () => {
  it('rolls back failed storage write without poisoning already-persisted jobs', async () => {
    const data = new Map<string, string>();
    let failOnBig = false;
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failOnBig && v.includes('HUGE')) throw new Error('QuotaExceededError');
        data.set(k, v);
      },
    };
    const sent: string[] = [];
    const queue = new PersistentSaveQueue<string>(storage, 'q', async (payload) => {
      sent.push(payload);
    }, () => 'teacher:A');

    // Enqueue a failing job first while offline, then try adding an oversized job
    let failFirst = true;
    const queue2 = new PersistentSaveQueue<string>(storage, 'q2', async (payload) => {
      if (failFirst) throw new Error('offline');
      sent.push(payload);
    }, () => 'teacher:A');

    queue2.enqueue('k1', 'classA', 'SMALL');
    await queue2.retry();
    expect(queue2.status('classA')).toMatchObject({ state: 'error', pending: 1 });

    failOnBig = true;
    queue2.enqueue('k2', 'classB', 'HUGE_PAYLOAD');
    expect(queue2.status('classB').state).toBe('error');

    // Now network recovers while HUGE still exceeds quota: SMALL must still drain!
    failFirst = false;
    await queue2.retry();
    expect(sent).toContain('SMALL');
    expect(queue2.status('classA')).toMatchObject({ state: 'saved', pending: 0 });
    expect(queue2.status('classB').state).toBe('error');
    void queue;
  });

  it('does not head-of-line block classroom B when classroom A fails permanently', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    };
    const sent: string[] = [];
    const queue = new PersistentSaveQueue<string>(storage, 'q', async (payload) => {
      if (payload === 'BROKEN_A') throw new Error('Document exceeds 1MB');
      sent.push(payload);
    }, () => 'teacher:A');

    queue.enqueue('a', 'classA', 'BROKEN_A');
    queue.enqueue('b', 'classB', 'OK_B');
    await queue.retry();

    expect(sent).toEqual(['OK_B']);
    expect(queue.status('classA')).toMatchObject({ state: 'error', pending: 1 });
    expect(queue.status('classB')).toMatchObject({ state: 'saved', pending: 0 });
  });

  it('prevents queued jobs from replaying under a different actor', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    };
    let currentActor: string | null = 'teacher:A';
    let online = false;
    const sent: Array<{ payload: string; actor: string | null }> = [];
    const queue = new PersistentSaveQueue<string>(
      storage,
      'q',
      async (payload) => {
        if (!online) throw new Error('offline');
        sent.push({ payload, actor: currentActor });
      },
      () => currentActor,
    );

    queue.enqueue('a', 'classA', 'edit-by-A');
    await queue.retry();
    expect(sent).toHaveLength(0);

    // Teacher B logs in and comes online
    currentActor = 'teacher:B';
    online = true;
    queue.enqueue('b', 'classB', 'edit-by-B');
    await queue.retry();

    expect(sent).toEqual([{ payload: 'edit-by-B', actor: 'teacher:B' }]);
    expect(queue.status('classA').state).toBe('error');
    expect(queue.status('classA').error).toContain('บัญชีผู้ใช้คนก่อน');
    expect(queue.status('classB')).toMatchObject({ state: 'saved', pending: 0 });
  });

  it('returns explicit cloudSynced boolean from syncAllRostersWithOfficialDmc2569', async () => {
    const result = await syncAllRostersWithOfficialDmc2569();
    expect(typeof result.cloudSynced).toBe('boolean');
    expect(result.totalStudents).toBeGreaterThan(0);
  });
});

describe('P1-6 & P2-4: Anti-forgery admin lock guard, unitLock Firebase guard, BroadcastChannel & vercel.json', () => {
  it('rejects forged localStorage admin sessions and keeps unit locks enforced', () => {
    // Trivial forged session with far-future expiresAt
    localStore.setItem('krujames_admin_session_v1', JSON.stringify({ expiresAt: 9e15 }));
    expect(getAdminSession()).toBeNull();
    expect(isVerifiedAdminAuthed()).toBe(false);
    expect(isUnitLocked('p1', 2, {})).toBe(true);

    // Even a structurally well-formed forged Firebase session in localStorage must NOT unlock units without real verification
    const now = Date.now();
    localStore.setItem('krujames_admin_session_v1', JSON.stringify({
      user: 'Fake Admin',
      uid: 'spoofed-uid',
      role: 'admin',
      authSource: 'firebase',
      loginAt: now,
      expiresAt: now + 60_000,
    }));
    expect(isVerifiedAdminAuthed()).toBe(false);
    expect(isUnitLocked('p1', 2, {})).toBe(true);
  });

  it('validateAdminSession accepts active teacherProfiles without claims and rejects active===false even with claims', async () => {
    const signOutMock = vi.fn(async () => undefined);
    let mockClaims: Record<string, unknown> = {};
    let mockProfile: { exists: boolean; data: Record<string, unknown> } = {
      exists: true,
      data: { displayName: 'ครูสมศรี', role: 'teacher', active: true },
    };

    vi.resetModules();
    vi.doMock('firebase/auth', () => ({
      getAuth: () => ({
        authStateReady: async () => undefined,
        currentUser: {
          uid: 'teacher-uid-1',
          getIdTokenResult: async () => ({ claims: mockClaims }),
        },
      }),
      signOut: signOutMock,
    }));
    vi.doMock('firebase/firestore', () => ({
      doc: vi.fn(),
      getDoc: async () => ({
        exists: () => mockProfile.exists,
        data: () => mockProfile.data,
      }),
    }));
    vi.doMock('../src/services/firebase', () => ({ default: {}, db: {} }));

    try {
      const authAdminMod = await import('../src/services/authAdmin');
      const now = Date.now();
      localStore.setItem('krujames_admin_session_v1', JSON.stringify({
        user: 'ครูสมศรี',
        uid: 'teacher-uid-1',
        role: 'teacher',
        authSource: 'firebase',
        loginAt: now,
        expiresAt: now + 60_000,
      }));

      // 1. Active teacherProfiles without custom claims must pass (no redirect loop)
      const activeResult = await authAdminMod.validateAdminSession();
      expect(activeResult).not.toBeNull();
      expect(activeResult?.role).toBe('teacher');
      expect(authAdminMod.isVerifiedAdminAuthed()).toBe(true);

      // 2. Suspended teacher (active: false) must be rejected & signed out EVEN with admin claim
      mockClaims = { role: 'admin' };
      mockProfile = { exists: true, data: { displayName: 'ครูถูกระงับ', role: 'admin', active: false } };
      const suspendedResult = await authAdminMod.validateAdminSession();
      expect(suspendedResult).toBeNull();
      expect(authAdminMod.isVerifiedAdminAuthed()).toBe(false);
      expect(signOutMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('firebase/auth');
      vi.doUnmock('firebase/firestore');
      vi.doUnmock('../src/services/firebase');
      vi.resetModules();
    }
  });

  it('AuthProvider does not flash unverified admin from localStorage, notifies & updates after validateAdminSession, and deduplicates concurrent validations', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const getDocMock = vi.fn(async () => ({
      exists: () => true,
      data: () => ({ displayName: 'ครูเจมส์', role: 'admin', active: true }),
    }));
    let mockCurrentUser: { uid: string; getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }> } | null = null;

    vi.resetModules();
    vi.doMock('firebase/auth', () => ({
      getAuth: () => ({
        authStateReady: async () => undefined,
        currentUser: mockCurrentUser,
      }),
      signOut: vi.fn(async () => undefined),
    }));
    vi.doMock('firebase/firestore', () => ({
      doc: vi.fn(),
      getDoc: getDocMock,
      setDoc: vi.fn(),
      collection: vi.fn(),
      getDocs: vi.fn(),
      query: vi.fn(),
      where: vi.fn(),
      runTransaction: vi.fn(),
      serverTimestamp: vi.fn(),
    }));
    vi.doMock('../src/services/firebase', () => ({ default: {}, db: {} }));

    try {
      const authAdminMod = await import('../src/services/authAdmin');
      const authCtxMod = await import('../src/context/AuthContext');

      const Consumer = () => {
        const { user, loading } = authCtxMod.useAuth();
        return React.createElement(
          'div',
          null,
          JSON.stringify({
            accountType: user?.accountType ?? null,
            loading,
            isAdmin: authAdminMod.isAdminAuthed(),
          }),
        );
      };

      const now = Date.now();
      const candidate = JSON.stringify({
        user: 'ครูเจมส์',
        uid: 'real-teacher-uid',
        role: 'admin',
        authSource: 'firebase',
        loginAt: now,
        expiresAt: now + 60_000,
      });

      // Case A: Forged localStorage (no Firebase currentUser)
      localStore.setItem('krujames_admin_session_v1', candidate);
      const beforeVerifyHtml = renderToStaticMarkup(
        React.createElement(authCtxMod.AuthProvider, null, React.createElement(Consumer)),
      );
      expect(beforeVerifyHtml).toContain('&quot;accountType&quot;:null');
      expect(beforeVerifyHtml).toContain('&quot;loading&quot;:true');
      expect(beforeVerifyHtml).toContain('&quot;isAdmin&quot;:false');

      const rejected = await authAdminMod.validateAdminSession();
      expect(rejected).toBeNull();
      expect(localStore.getItem('krujames_admin_session_v1')).toBeNull();
      expect(authAdminMod.isAdminAuthed()).toBe(false);

      // Case B: Real teacher reload — concurrent validateAdminSession deduplicates and notifies subscribers
      localStore.setItem('krujames_admin_session_v1', candidate);
      mockCurrentUser = {
        uid: 'real-teacher-uid',
        getIdTokenResult: async () => ({ claims: {} }),
      };
      const listener = vi.fn();
      const unsub = authAdminMod.subscribeAdminAuthChange(listener);
      const [first, second] = await Promise.all([
        authAdminMod.validateAdminSession(),
        authAdminMod.validateAdminSession(),
      ]);
      unsub();

      expect(first?.role).toBe('admin');
      expect(second?.role).toBe('admin');
      expect(getDocMock).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(authAdminMod.isAdminAuthed()).toBe(true);

      const afterVerifyHtml = renderToStaticMarkup(
        React.createElement(authCtxMod.AuthProvider, null, React.createElement(Consumer)),
      );
      expect(afterVerifyHtml).toContain('&quot;accountType&quot;:&quot;admin&quot;');
      expect(afterVerifyHtml).toContain('&quot;loading&quot;:false');
      expect(afterVerifyHtml).toContain('&quot;isAdmin&quot;:true');

      // Source contract: AuthProvider subscribes to admin auth change & calls setUser on verified session
      const authCtxSrc = readRepoFile('src/context/AuthContext.tsx');
      expect(authCtxSrc).toContain('subscribeAdminAuthChange');
      expect(authCtxSrc).toContain('setUser(buildAdminUser(verified))');

      // Source contract: LiveQuizPlay records Pair Mode scores/evidence for [user, partner]
      const livePlaySrc = readRepoFile('src/pages/LiveQuizPlay.tsx');
      expect(livePlaySrc).toContain('const { user, partner } = useAuth()');
      expect(livePlaySrc).toContain('[user, partner]');
    } finally {
      vi.doUnmock('firebase/auth');
      vi.doUnmock('firebase/firestore');
      vi.doUnmock('../src/services/firebase');
      vi.resetModules();
    }
  });

  it('guards unitLockService when Firebase env is unset and virtualClassroomService without BroadcastChannel', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(fetchUnlockedUnits()).resolves.toEqual({});
    await expect(loadUnlockedUnitsForScoring()).resolves.toEqual({});
    const unsub = subscribeUnlockedUnits(() => undefined);
    unsub();
    expect(warnSpy).not.toHaveBeenCalled();

    vi.stubGlobal('BroadcastChannel', undefined);
    const unsubWorld = subscribeVirtualRoomState('room-p1', 'ป.1', () => undefined);
    expect(() => unsubWorld()).not.toThrow();
  });

  it('includes baseline HTTP security headers in vercel.json while preserving camera=(self) and SPA rewrite', () => {
    const vercelConfig = JSON.parse(readRepoFile('vercel.json')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };
    const rootHeaders = vercelConfig.headers?.find((h) => h.source === '/(.*)')?.headers || [];
    const headerMap = Object.fromEntries(rootHeaders.map((h) => [h.key, h.value]));
    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['Permissions-Policy']).toContain('camera=(self)');
    expect(headerMap['Strict-Transport-Security']).toContain('max-age=');
    expect(vercelConfig.rewrites?.[0]?.destination).toBe('/index.html');
  });
});
