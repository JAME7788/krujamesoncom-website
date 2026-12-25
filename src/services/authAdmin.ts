// Admin authentication — แยกจาก student login
//
// Legacy login is available only for explicit local development. Production must use Firebase Auth.
const ADMIN_USER = import.meta.env.VITE_ADMIN_USER?.trim() || '';
const ADMIN_PASS = import.meta.env.VITE_ADMIN_PASS || '';
const ALLOW_LEGACY_ADMIN_LOGIN = import.meta.env.DEV
  && import.meta.env.VITE_ALLOW_LEGACY_ADMIN_LOGIN === 'true'
  && Boolean(ADMIN_USER && ADMIN_PASS);
const SESSION_KEY = 'krujames_admin_session_v1';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 ชั่วโมง
const SESSION_CLOCK_SKEW_MS = 60 * 1000;

export type TeacherRole = 'admin' | 'teacher' | 'viewer';

export interface AdminSession {
  user: string;
  loginAt: number;
  expiresAt: number;
  uid?: string;
  email?: string;
  role?: TeacherRole;
  authSource?: 'firebase' | 'legacy' | 'qa';
}

// ในหน่วยความจำเท่านั้น — ตั้งค่าได้หลังยืนยันตัวตนกับ Firebase (หรือโหมด DEV ที่อนุญาต)
// เพื่อไม่ให้การแก้ localStorage['krujames_admin_session_v1'] ผ่าน DevTools ปลดล็อกบทเรียน/สิทธิ์ครูได้
let verifiedAdminSession: AdminSession | null = null;
let pendingValidation: Promise<AdminSession | null> | null = null;
const authChangeListeners = new Set<() => void>();

const notifyAdminAuthChange = () => {
  authChangeListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  });
};

export const subscribeAdminAuthChange = (listener: () => void): (() => void) => {
  authChangeListeners.add(listener);
  return () => {
    authChangeListeners.delete(listener);
  };
};

export const getVerifiedAdminSession = (): AdminSession | null => {
  if (verifiedAdminSession && Date.now() <= verifiedAdminSession.expiresAt) {
    return verifiedAdminSession;
  }
  return null;
};

const isQaBypassAllowed = (): boolean => {
  if (!import.meta.env.DEV || import.meta.env.VITE_QA_ADMIN_BYPASS !== 'true') return false;
  if (typeof window === 'undefined') return false;
  const qaRun = new URLSearchParams(window.location.search).get('qa');
  return Boolean(qaRun?.startsWith('run-'));
};

const isStructurallyValidSession = (value: unknown): value is AdminSession => {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<AdminSession>;
  if (typeof s.user !== 'string' || !s.user.trim()) return false;
  if (typeof s.loginAt !== 'number' || !Number.isFinite(s.loginAt)) return false;
  if (typeof s.expiresAt !== 'number' || !Number.isFinite(s.expiresAt)) return false;
  if (s.expiresAt <= s.loginAt) return false;
  // ป้องกันการปลอม expiresAt เป็นค่าอนาคตไกล (เช่น 9e15)
  if (s.expiresAt - s.loginAt > SESSION_TTL_MS + SESSION_CLOCK_SKEW_MS) return false;
  if (Date.now() > s.expiresAt) return false;
  if (s.authSource === 'firebase') return typeof s.uid === 'string' && s.uid.trim().length > 0;
  if (s.authSource === 'legacy') return ALLOW_LEGACY_ADMIN_LOGIN;
  if (s.authSource === 'qa') return isQaBypassAllowed();
  return false;
};

const clearStoredAdminSession = () => {
  const hadVerified = verifiedAdminSession !== null;
  verifiedAdminSession = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {
    console.error('Failed to remove admin session', e);
  }
  if (hadVerified) notifyAdminAuthChange();
};

export const adminLogin = (user: string, pass: string): boolean => {
  const normalizedUser = user.trim().toLowerCase();
  const allowedUsers = String(ADMIN_USER).split(',').map((u: string) => u.trim().toLowerCase()).filter(Boolean);
  const isMatchUser = allowedUsers.includes(normalizedUser);
  const isMatchPass = Boolean(ADMIN_PASS) && pass === ADMIN_PASS;
  if (ALLOW_LEGACY_ADMIN_LOGIN && isMatchUser && isMatchPass) {
    const session: AdminSession = {
      user,
      loginAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
      role: 'admin',
      authSource: 'legacy',
    };
    verifiedAdminSession = session;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {
      console.error('Failed to set admin session', e);
    }
    notifyAdminAuthChange();
    return true;
  }
  return false;
};

export const adminLogout = async (): Promise<void> => {
  clearStoredAdminSession();
  try {
    const [{ getAuth, signOut }, { default: app }] = await Promise.all([
      import('firebase/auth'),
      import('./firebase'),
    ]);
    const auth = getAuth(app);
    if (auth.currentUser) await signOut(auth);
  } catch {
    // ignore signOut failure when Firebase Auth is not initialized or offline
  }
};

const storeSession = (session: AdminSession) => {
  // ถ้า localStorage เต็มหรือถูกปิด (โหมดส่วนตัว) setItem จะ throw
  // เดิมไม่ดัก error จึงถูก catch ก้อนนอกของ firebaseTeacherLogin กลืนไป
  // แล้วคืน null ทำให้ครูที่กรอกรหัสถูกต้องเห็นข้อความว่า "รหัสผ่านไม่ถูกต้อง"
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (e) {
    console.error('Failed to store teacher session', e);
  }
};

export const firebaseTeacherLogin = async (
  identifier: string,
  password: string,
): Promise<AdminSession | null> => {
  const configuredEmail = import.meta.env.VITE_TEACHER_AUTH_EMAIL;
  const email = identifier.includes('@') ? identifier.trim() : configuredEmail;
  if (!email || !import.meta.env.VITE_FIREBASE_API_KEY) return null;

  try {
    const [
      { getAuth, signInWithEmailAndPassword, signOut },
      { doc, getDoc },
      { default: app, db },
    ] = await Promise.all([
      import('firebase/auth'),
      import('firebase/firestore'),
      import('./firebase'),
    ]);
    const auth = getAuth(app);
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const profileSnapshot = await getDoc(doc(db, 'teacherProfiles', credential.user.uid));
    const profile = profileSnapshot.exists()
      ? profileSnapshot.data() as { displayName?: string; role?: TeacherRole; active?: boolean }
      : {};
    const token = await credential.user.getIdTokenResult();
    const claimedRole = (
      token.claims.role === 'admin'
      || token.claims.role === 'teacher'
      || token.claims.role === 'viewer'
    ) ? token.claims.role as TeacherRole : undefined;
    if (profileSnapshot.exists() && profile.active === false) {
      await signOut(auth);
      throw new Error('บัญชีครูถูกระงับการใช้งาน');
    }
    const profileRole = profileSnapshot.exists() && profile.active === true && (
      profile.role === 'admin' || profile.role === 'teacher' || profile.role === 'viewer'
    ) ? profile.role : undefined;
    const resolvedRole = profileRole || claimedRole;
    if (!resolvedRole) {
      await signOut(auth);
      throw new Error('บัญชีนี้ยังไม่ได้รับสิทธิ์ครู');
    }
    const session: AdminSession = {
      user: profile.displayName || credential.user.displayName || credential.user.email || 'teacher',
      uid: credential.user.uid,
      email: credential.user.email || email,
      role: resolvedRole,
      authSource: 'firebase',
      loginAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    verifiedAdminSession = session;
    storeSession(session);
    notifyAdminAuthChange();
    return session;
  } catch (error) {
    console.warn('Firebase teacher login failed', error);
    return null;
  }
};

export const adminLoginSecure = async (
  identifier: string,
  password: string,
): Promise<AdminSession | null> => {
  const firebaseSession = await firebaseTeacherLogin(identifier, password);
  if (firebaseSession) return firebaseSession;
  return adminLogin(identifier, password) ? getAdminSession() : null;
};

export const getAdminSession = (): AdminSession | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isStructurallyValidSession(parsed)) {
      localStorage.removeItem(SESSION_KEY);
      verifiedAdminSession = null;
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

/**
 * ตรวจสิทธิ์ครูที่ผ่านการยืนยันตัวตนจริงในเซสชันนี้แล้วเท่านั้น (ไม่เชื่อ localStorage ที่อาจถูกปลอม)
 * ใช้สำหรับการปลดล็อกบทเรียน/ฟีเจอร์ฝั่ง client เพื่อกันนักเรียนแก้ localStorage เอง
 */
export const isVerifiedAdminAuthed = (): boolean => {
  if (verifiedAdminSession && Date.now() <= verifiedAdminSession.expiresAt) {
    return true;
  }
  const session = getAdminSession();
  if (session?.authSource === 'qa' && isQaBypassAllowed()) {
    verifiedAdminSession = session;
    return true;
  }
  return false;
};

/** สำหรับ unit tests เท่านั้น เพื่อล้างสถานะในหน่วยความจำระหว่างเคส */
export const resetVerifiedAdminSessionForTests = () => {
  verifiedAdminSession = null;
  pendingValidation = null;
};

export const isAdminAuthed = (): boolean => isVerifiedAdminAuthed();

/**
 * A localStorage value is only a UI cache. Production access is granted only
 * after Firebase restores the signed-in user and verifies either custom claims
 * or an active teacherProfiles/{uid} document (rejecting suspended active === false).
 */
export const validateAdminSession = async (): Promise<AdminSession | null> => {
  if (pendingValidation) return pendingValidation;

  const run = async (): Promise<AdminSession | null> => {
    const session = getAdminSession();
    if (!session) {
      const had = verifiedAdminSession !== null;
      verifiedAdminSession = null;
      if (had) notifyAdminAuthChange();
      return null;
    }
    if (session.authSource === 'qa' && isQaBypassAllowed()) {
      const changed = verifiedAdminSession?.uid !== session.uid || verifiedAdminSession?.loginAt !== session.loginAt;
      verifiedAdminSession = session;
      if (changed) notifyAdminAuthChange();
      return session;
    }
    if (session.authSource === 'legacy') {
      if (!ALLOW_LEGACY_ADMIN_LOGIN) {
        clearStoredAdminSession();
        return null;
      }
      const changed = verifiedAdminSession?.loginAt !== session.loginAt;
      verifiedAdminSession = session;
      if (changed) notifyAdminAuthChange();
      return session;
    }
    if (session.authSource !== 'firebase' || !session.uid) {
      clearStoredAdminSession();
      return null;
    }

    try {
      const [{ getAuth, signOut }, { doc, getDoc }, { default: app, db }] = await Promise.all([
        import('firebase/auth'),
        import('firebase/firestore'),
        import('./firebase'),
      ]);
      const auth = getAuth(app);
      await auth.authStateReady();
      if (!auth.currentUser || auth.currentUser.uid !== session.uid) {
        clearStoredAdminSession();
        return null;
      }

      const [token, profileSnapshot] = await Promise.all([
        auth.currentUser.getIdTokenResult(),
        getDoc(doc(db, 'teacherProfiles', auth.currentUser.uid)).catch(() => null),
      ]);

      const profileData = profileSnapshot?.exists?.()
        ? (profileSnapshot.data() as { displayName?: string; role?: TeacherRole; active?: boolean })
        : null;

      // หากบัญชีครูถูกระงับ (active === false) ต้องตัดสิทธิ์ทันทีแม้ยังมี custom claim ค้างอยู่
      if (profileData && profileData.active === false) {
        clearStoredAdminSession();
        await signOut(auth).catch(() => undefined);
        return null;
      }

      const claimedRole = (
        token.claims.role === 'admin'
        || token.claims.role === 'teacher'
        || token.claims.role === 'viewer'
      ) ? token.claims.role as TeacherRole : undefined;

      const profileRole = profileData && profileData.active === true && (
        profileData.role === 'admin'
        || profileData.role === 'teacher'
        || profileData.role === 'viewer'
      ) ? profileData.role : undefined;

      const resolvedRole = profileRole || claimedRole;
      if (!resolvedRole) {
        clearStoredAdminSession();
        return null;
      }

      const verified: AdminSession = {
        ...session,
        user: profileData?.displayName || session.user,
        role: resolvedRole,
      };
      verifiedAdminSession = verified;
      notifyAdminAuthChange();
      return verified;
    } catch {
      const had = verifiedAdminSession !== null;
      verifiedAdminSession = null;
      if (had) notifyAdminAuthChange();
      return null;
    }
  };

  pendingValidation = run().finally(() => {
    pendingValidation = null;
  });
  return pendingValidation;
};
