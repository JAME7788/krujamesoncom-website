/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect } from 'react';
import { db } from '../services/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { loadRoster } from '../services/rosterService';
import { recordExternalVisitor } from '../services/externalVisitorService';
import {
  ADMIN_USER_ID,
  getPortalAccountType,
  isScoreEligibleUser,
  type PortalUserIdentity,
} from '../services/userAccessService';
import { appAlert } from '../services/appDialogService';
import {
  adminLogout,
  getAdminSession,
  getVerifiedAdminSession,
  isVerifiedAdminAuthed,
  subscribeAdminAuthChange,
  validateAdminSession,
  type AdminSession,
} from '../services/authAdmin';
import { clearProgressCache } from '../services/progressService';

export interface Student extends PortalUserIdentity {
  accountType: 'student' | 'external' | 'admin';
  studentCode?: string;
  loginTime?: number;
}

interface AuthContextType {
  user: Student | null;
  partner: Student | null;          // เพื่อนร่วมเครื่อง (โหมดนั่งคู่)
  loading: boolean;
  loginAsStudent: (
    name: string,
    classroom: string,
    studentNumber: string,
    partner?: { name: string; classroom: string; studentNumber: string }
  ) => Promise<void>;
  loginAsExternalVisitor: (name: string) => Promise<void>;
  logout: () => void;
  clearStudentSession: () => void;
  /** คืน id ของทุกคนที่ active อยู่ตอนนี้ (1 หรือ 2) — ใช้บันทึกคะแนนให้ครบ */
  getActiveIds: () => string[];
  persistStudent: (s: Student) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * เลขที่ที่หายไปเคยหลุดเข้ามาเป็นสตริง "undefined" (จาก String(undefined) ซึ่ง TS ไม่เตือน)
 * ทำให้เกิดเอกสาร progress คนละใบ เช่น "ป.1_undefined_ชื่อ" — พบจริงในฐานข้อมูลหลายสิบใบ
 * ตัวจับคู่ใบเกรดเจอใบ exact ก่อนเสมอ กิจกรรมในใบ undefined จึงถูกทิ้งถาวร
 * จึงกันไม่ให้ค่าว่างกลายเป็นเลขที่ และใช้ 'na' ที่ชัดว่าไม่ใช่เลขที่แทน
 * (ชื่อยังอยู่ใน id ตัวจับคู่แบบชื่อจึงยังตามเจอได้)
 */
export const normalizeStudentNumber = (studentNumber: string): string => {
  const raw = String(studentNumber ?? '').trim();
  if (!raw || raw === 'undefined' || raw === 'null' || raw === 'NaN') return 'na';
  return raw;
};

// ชื่อไม่ซ้ำกับ buildStudentId ใน gradeService.ts ที่รับพารามิเตอร์คนละลำดับ
export const buildStudentLoginId = (name: string, classroom: string, studentNumber: string) =>
  `${classroom}_${normalizeStudentNumber(studentNumber)}_${name.replace(/\s/g, '')}`;

const buildId = buildStudentLoginId;

const STUDENT_KEY = 'current_student';
const PARTNER_KEY = 'current_partner';
const STUDENT_SESSION_MS = 45 * 60 * 1000;

const safeLocalGet = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeLocalSet = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota / private mode failures
  }
};

const safeLocalRemove = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
};

const getSessionItem = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return safeLocalGet(key);
  }
};

const setSessionItem = (key: string, value: string) => {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    safeLocalSet(key, value);
  }
};

const removeStudentSessionStorage = () => {
  try {
    sessionStorage.removeItem(STUDENT_KEY);
    sessionStorage.removeItem(PARTNER_KEY);
  } catch {
    // ignore
  }
  safeLocalRemove(STUDENT_KEY);
  safeLocalRemove(PARTNER_KEY);
};

const TRANSIENT_LOCAL_KEYS = [
  'krujames_submissions_v1',
  'kj_game_reflections_v1',
  'kj_exam_attempts_v1',
  'krujames_learning_evidence_v1',
  'krujames_exit_tickets_v1',
];

const TRANSIENT_LOCAL_PREFIXES = [
  'krujames_grades_v1_',
  'krujames_chat_',
];

/**
 * ล้างแคชข้อมูลผู้เรียน/ครูชั่วคราวบนคอมพิวเตอร์ห้องเรียนที่ใช้ร่วมกัน
 * (ไม่ลบคิวบันทึกออฟไลน์ outbox ของครู ซึ่งผูก actorId ไว้แยกต่างหากใน PersistentSaveQueue)
 */
export const clearSharedPcTransientData = () => {
  clearProgressCache();
  removeStudentSessionStorage();

  try {
    sessionStorage.removeItem('krujames_access_granted_v1');
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith('kj_world_access_')) {
        sessionKeysToRemove.push(key);
      }
    }
    sessionKeysToRemove.forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // ignore private mode / restricted sessionStorage
  }

  try {
    TRANSIENT_LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
    const localKeysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && TRANSIENT_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        localKeysToRemove.push(key);
      }
    }
    localKeysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore private mode / restricted localStorage
  }
};

const normalizeStoredUser = (value: Student): Student => ({
  ...value,
  accountType: getPortalAccountType(value),
});

const normalizeName = (name: string) => name.replace(/\s+/g, ' ').trim();

const findRosterStudent = (name: string, classroom: string, studentNumber: string) => {
  const normalizedName = normalizeName(name);
  const normalizedNumber = Number(normalizeStudentNumber(studentNumber));
  return loadRoster(classroom).find((student) => (
    normalizeName(student.name) === normalizedName
    && student.no === normalizedNumber
  ));
};

const buildAdminUser = (session: AdminSession): Student => ({
  id: ADMIN_USER_ID,
  name: session.user || 'คุณครู (Admin)',
  classroom: 'ป.1',
  studentNumber: '00',
  accountType: 'admin',
});

const readInitialStudentFromSession = (): Student | null => {
  const legacyStudent = safeLocalGet(STUDENT_KEY);
  if (legacyStudent) {
    safeLocalRemove(STUDENT_KEY);
    safeLocalRemove(PARTNER_KEY);
  }

  const savedStudent = getSessionItem(STUDENT_KEY);
  if (savedStudent) {
    try {
      const parsed = JSON.parse(savedStudent);
      if (parsed.loginTime && Date.now() - parsed.loginTime > STUDENT_SESSION_MS) {
        removeStudentSessionStorage();
        return null;
      }
      return normalizeStoredUser(parsed as Student);
    } catch (e) {
      console.error('Failed to parse current student', e);
    }
  }
  return null;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<Student | null>(() => {
    const student = readInitialStudentFromSession();
    if (student) return student;
    // ห้ามยก accountType: 'admin' จาก localStorage ที่ยังไม่ผ่านการยืนยันตัวตน
    // ให้คืน admin ทันทีเฉพาะกรณีผ่านการยืนยันแล้วในหน่วยความจำเท่านั้น
    const verified = getVerifiedAdminSession();
    return verified ? buildAdminUser(verified) : null;
  });

  const [partner, setPartner] = useState<Student | null>(() => {
    const savedPartner = getSessionItem(PARTNER_KEY);
    if (savedPartner) {
      try {
        const parsed = JSON.parse(savedPartner);
        if (parsed.loginTime && Date.now() - parsed.loginTime > STUDENT_SESSION_MS) {
          removeStudentSessionStorage();
          return null;
        }
        return normalizeStoredUser(parsed as Student);
      } catch (e) {
        console.error('Failed to parse partner', e);
      }
    }
    return null;
  });

  // หากมี candidate admin session ค้างใน localStorage หลังรีเฟรชหน้า ให้รอ Firebase ยืนยันก่อน
  // เพื่อไม่ให้ ProtectedRoute ดีดครูไป /login และไม่ให้ localStorage ปลอมแฟลชปุ่ม Admin
  const [loading, setLoading] = useState<boolean>(() => (
    !getSessionItem(STUDENT_KEY)
    && !isVerifiedAdminAuthed()
    && Boolean(getAdminSession())
  ));

  const persistStudent = async (s: Student) => {
    if (!isScoreEligibleUser(s)) return;
    try {
      const ref = doc(db, 'students', s.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...s, createdAt: new Date() });
      }
    } catch (e) {
      console.warn('Firebase persist student failed (ignored)', e);
    }
  };

  const loginAsStudent = async (
    name: string,
    classroom: string,
    studentNumber: string,
    partnerInfo?: { name: string; classroom: string; studentNumber: string }
  ) => {
    const rosterMain = findRosterStudent(name, classroom, studentNumber);
    if (!rosterMain) {
      throw new Error('ไม่พบข้อมูลในรายชื่อนักเรียน กรุณาแจ้งครูผู้สอน');
    }
    const rosterPartner = partnerInfo
      ? findRosterStudent(partnerInfo.name, partnerInfo.classroom, partnerInfo.studentNumber)
      : undefined;
    if (partnerInfo && !rosterPartner) {
      throw new Error('ไม่พบข้อมูลเพื่อนร่วมเครื่องในรายชื่อนักเรียน');
    }
    const main: Student = {
      id: buildId(rosterMain.name, classroom, String(rosterMain.no)),
      name: rosterMain.name,
      classroom,
      studentNumber: String(rosterMain.no),
      studentCode: rosterMain.studentCode,
      accountType: 'student',
      loginTime: Date.now(),
    };
    removeStudentSessionStorage();
    setSessionItem(STUDENT_KEY, JSON.stringify(main));
    setUser(main);
    persistStudent(main);
    // นับ login เป็นกิจกรรม → เช็คชื่อตามตารางเห็นเวลาเข้าเรียนจริง (ไม่ตีเป็นขาด/สาย)
    void import('../services/progressService').then(({ trackLogin }) => trackLogin(main.id));

    if (partnerInfo && rosterPartner) {
      const p: Student = {
        id: buildId(rosterPartner.name, partnerInfo.classroom, String(rosterPartner.no)),
        name: rosterPartner.name,
        classroom: partnerInfo.classroom,
        studentNumber: String(rosterPartner.no),
        studentCode: rosterPartner.studentCode,
        accountType: 'student',
        loginTime: Date.now(),
      };
      setSessionItem(PARTNER_KEY, JSON.stringify(p));
      setPartner(p);
      persistStudent(p);
      void import('../services/progressService').then(({ trackLogin }) => trackLogin(p.id));
    } else {
      try {
        sessionStorage.removeItem(PARTNER_KEY);
      } catch {
        // ignore
      }
      safeLocalRemove(PARTNER_KEY);
      setPartner(null);
    }
  };

  const loginAsExternalVisitor = async (name: string) => {
    const { userId, visitor } = await recordExternalVisitor(name);
    const externalUser: Student = {
      id: userId,
      name: visitor.displayName,
      classroom: 'ผู้ทดลองภายนอก',
      studentNumber: '-',
      accountType: 'external',
      loginTime: Date.now(),
    };
    removeStudentSessionStorage();
    setSessionItem(STUDENT_KEY, JSON.stringify(externalUser));
    setUser(externalUser);
    setPartner(null);
  };

  const clearStudentSession = () => {
    clearSharedPcTransientData();
    setUser(null);
    setPartner(null);
  };

  const logout = () => {
    clearSharedPcTransientData();
    setUser(null);
    setPartner(null);
    const signOutWithTimeout = Promise.race([
      adminLogout(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ]);
    void signOutWithTimeout.finally(() => {
      window.location.reload();
    });
  };

  // ยืนยันสิทธิ์ admin กับ Firebase เมื่อโหลด/รีเฟรชหน้า และซิงก์เมื่อมีการล็อกอิน/ล็อกเอาต์ครู
  // เมื่อ validateAdminSession() ผ่าน จะเรียก setUser(buildAdminUser(verified)) เพื่อ trigger re-render
  // ให้ทุกหน้า (Courses, Curriculum, UnitDetail, IsKnowledgeBlog, GameLearningJourney, HomeworkManager)
  // เห็น isAdminAuthed() === true ทันที
  useEffect(() => {
    let cancelled = false;
    const syncVerifiedAdmin = () => {
      if (cancelled) return;
      if (getSessionItem(STUDENT_KEY)) return;
      const verified = getVerifiedAdminSession();
      if (verified) {
        setUser(buildAdminUser(verified));
      } else {
        setUser((current) => (current?.accountType === 'admin' ? null : current));
      }
    };

    const unsubscribe = subscribeAdminAuthChange(syncVerifiedAdmin);

    if (!getSessionItem(STUDENT_KEY) && getAdminSession()) {
      void validateAdminSession()
        .then((verified) => {
          if (cancelled) return;
          if (verified && !getSessionItem(STUDENT_KEY)) {
            setUser(buildAdminUser(verified));
          } else if (!verified) {
            safeLocalRemove('krujames_admin_session_v1');
            setUser((current) => (current?.accountType === 'admin' ? null : current));
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user || user.accountType === 'admin') return;

    const checkSession = () => {
      const savedStudent = getSessionItem(STUDENT_KEY);
      if (savedStudent) {
        try {
          const parsed = JSON.parse(savedStudent);
          if (parsed.loginTime && Date.now() - parsed.loginTime > STUDENT_SESSION_MS) {
            appAlert('เซสชันการเรียนหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่');
            logout();
          }
        } catch (e) {
          console.error('Error checking student session expiration', e);
        }
      }
    };

    checkSession();
    const interval = setInterval(checkSession, 10000);
    return () => clearInterval(interval);
  }, [user]);

  const getActiveIds = (): string[] => {
    const ids: string[] = [];
    if (isScoreEligibleUser(user)) ids.push(user.id);
    if (isScoreEligibleUser(partner)) ids.push(partner.id);
    return ids;
  };

  return (
    <AuthContext.Provider value={{
      user,
      partner,
      loading,
      loginAsStudent,
      loginAsExternalVisitor,
      logout,
      clearStudentSession,
      getActiveIds,
      persistStudent,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
