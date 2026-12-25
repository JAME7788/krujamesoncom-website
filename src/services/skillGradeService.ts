// ระบบเก็บคะแนนวิชา "ทักษะอาชีพ" — แยกจาก ว 4.2 / ว 4.1
// ครูเพิ่มคอลัมน์ K ได้ (ใบงาน/กิจกรรม) แต่ละช่องมี maxScore ของตัวเอง
// P (ทักษะ) เก็บเป็น พอใช้/ปานกลาง/ดี เหมือนระบบหลัก
// ทุกอย่างเก็บใน Firestore collection 'grades' (docId = 'skill_<classroom>')

import { db } from './firebase';
import { doc, getDoc, runTransaction } from 'firebase/firestore';
import type { Skill } from './gradeService';
import {
  getActiveGradingPeriod,
  gradingPeriodKey,
  isLegacyDefaultPeriod,
  type GradingPeriod,
} from './gradingPeriodService';

/** คอลัมน์คะแนน K — ครูตั้งชื่อและคะแนนเต็มเอง */
export interface SkillAssignment {
  id: string;
  title: string;       // เช่น "ใบงานที่ 1: Logo"
  maxScore: number;    // คะแนนเต็มของช่องนี้
  createdAt: number;
}

export interface SkillScore {
  studentCode: string;
  studentNo: number;
  name: string;
  emoji: string;
  /** คะแนน K แต่ละช่อง — key = assignment.id, value = คะแนนที่ได้ (0..assignment.maxScore) */
  scores: Record<string, number>;
  p: Skill;
  pAssessed: boolean;
  note?: string;
  updatedAt: number;
}

export interface SkillGradeData {
  classroom: string;
  assignments: SkillAssignment[];
  students: SkillScore[];
  updatedAt: number;
}

const fbAvailable = (): boolean => {
  try { return !!db && !!import.meta.env.VITE_FIREBASE_PROJECT_ID; } catch { return false; }
};

const uid = () => `a_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const legacyStorageKey = (classroom: string) => `krujames_skill_grades_${classroom}`;
const storageKey = (classroom: string, period: GradingPeriod = getActiveGradingPeriod()) => (
  `krujames_skill_grades_${gradingPeriodKey(period)}_${classroom}`
);
const skillDocId = (classroom: string, period: GradingPeriod = getActiveGradingPeriod()) => (
  `skill_${gradingPeriodKey(period)}_${classroom}`
);

/** แม่แบบคะแนนมาตรฐาน 5 ขั้นตอนของการศึกษาค้นคว้าด้วยตนเอง (IS) ด้านนวัตกรรมการเกษตร สำหรับวิชาทักษะอาชีพ 1 (ม.1) และทักษะอาชีพ 2 (ม.2) */
export const getDefaultIsSkillAssignments = (classroom: string): SkillAssignment[] => {
  const now = Date.now();
  if (classroom === 'ม.2') {
    return [
      { id: 'is_step_1', title: 'IS ขั้นที่ 1: ตั้งประเด็น/สมมติฐาน Smart Farm & แปรรูปเกษตร', maxScore: 15, createdAt: now },
      { id: 'is_step_2', title: 'IS ขั้นที่ 2: สืบค้นเทคโนโลยีเกษตรอัจฉริยะและคำนวณจุดคุ้มทุน', maxScore: 15, createdAt: now },
      { id: 'is_step_3', title: 'IS ขั้นที่ 3: สร้างต้นแบบนวัตกรรมเกษตร/แปรรูปและ QC', maxScore: 25, createdAt: now },
      { id: 'is_step_4', title: 'IS ขั้นที่ 4: การตลาดเกษตรดิจิทัล 4Ps & ฉลาก QR Code', maxScore: 20, createdAt: now },
      { id: 'is_step_5', title: 'IS ขั้นที่ 5: ตลาดนัดอาชีพเกษตรนวัตกรรมและบริการสังคม', maxScore: 25, createdAt: now },
    ];
  }
  if (classroom === 'ม.1') {
    return [
      { id: 'is_step_1', title: 'IS ขั้นที่ 1: ตั้งประเด็นคำถาม/สำรวจปัญหาเกษตรในชุมชน', maxScore: 15, createdAt: now },
      { id: 'is_step_2', title: 'IS ขั้นที่ 2: สืบค้นความรู้เกษตรอินทรีย์และคำนวณต้นทุน', maxScore: 15, createdAt: now },
      { id: 'is_step_3', title: 'IS ขั้นที่ 3: สร้างชุดนวัตกรรมเพาะปลูก/น้ำหมักชีวภาพ', maxScore: 25, createdAt: now },
      { id: 'is_step_4', title: 'IS ขั้นที่ 4: สื่อสารนำเสนอแบรนด์เกษตรปลอดสาร (Canva)', maxScore: 20, createdAt: now },
      { id: 'is_step_5', title: 'IS ขั้นที่ 5: ออกบูธตลาดนัดอาชีพเกษตรและจิตสาธารณะ', maxScore: 25, createdAt: now },
    ];
  }
  return [];
};

const empty = (classroom: string): SkillGradeData => ({
  classroom,
  assignments: getDefaultIsSkillAssignments(classroom),
  students: [],
  updatedAt: Date.now(),
});

/** แปลง schema เก่า (k: number) → schema ใหม่ (scores: Record<string, number>) */
const migrateLegacy = (raw: unknown, classroom: string): SkillGradeData => {
  if (!raw || typeof raw !== 'object') return empty(classroom);
  const r = raw as Record<string, unknown>;
  // schema ใหม่ครบแล้ว
  if (Array.isArray(r.assignments) && Array.isArray(r.students)) {
    const parsed = r as unknown as SkillGradeData;
    if (parsed.assignments.length === 0) {
      const defaults = getDefaultIsSkillAssignments(classroom);
      if (defaults.length > 0) {
        return { ...parsed, assignments: defaults };
      }
    }
    return parsed;
  }
  // schema เก่า — เป็น SkillScore[] ที่มี k: number ตรงๆ
  if (Array.isArray(r)) {
    const legacyAssignment: SkillAssignment = {
      id: 'legacy_k', title: 'คะแนน K (เก่า)', maxScore: 100, createdAt: Date.now(),
    };
    const students: SkillScore[] = (r as Array<Record<string, unknown>>).map((s) => ({
      studentCode: String(s.studentCode || ''),
      studentNo: Number(s.studentNo || 0),
      name: String(s.name || ''),
      emoji: String(s.emoji || '👤'),
      scores: { legacy_k: Number(s.k || 0) },
      p: (s.p as Skill) || 'พอใช้',
      pAssessed: !!s.pAssessed,
      note: s.note as string | undefined,
      updatedAt: Number(s.updatedAt || Date.now()),
    }));
    return { classroom, assignments: [legacyAssignment], students, updatedAt: Date.now() };
  }
  return empty(classroom);
};

export const loadSkillGradeData = (
  classroom: string,
  period: GradingPeriod = getActiveGradingPeriod(),
): SkillGradeData => {
  try {
    const raw = localStorage.getItem(storageKey(classroom, period))
      ?? (isLegacyDefaultPeriod(period) ? localStorage.getItem(legacyStorageKey(classroom)) : null);
    if (!raw) return empty(classroom);
    return migrateLegacy(JSON.parse(raw), classroom);
  } catch {
    return empty(classroom);
  }
};

const syncToFirebase = async (
  data: SkillGradeData,
  period: GradingPeriod = getActiveGradingPeriod(),
) => {
  if (!fbAvailable()) return;
  try {
    const ref = doc(db, 'grades', skillDocId(data.classroom, period));
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      let mergedStudents = data.students;
      if (snap.exists()) {
        const remote = migrateLegacy(snap.data(), data.classroom);
        const localByCode = new Map(data.students.map((s) => [s.studentCode, s]));
        const remoteByCode = new Map(remote.students.map((s) => [s.studentCode, s]));
        const codes = new Set([...remoteByCode.keys(), ...localByCode.keys()]);
        mergedStudents = Array.from(codes).map((code) => {
          const r = remoteByCode.get(code);
          const l = localByCode.get(code);
          if (!r) return l!;
          if (!l) return r;
          return (l.updatedAt || 0) >= (r.updatedAt || 0) ? l : r;
        }).sort((a, b) => a.studentNo - b.studentNo);
      }
      tx.set(ref, JSON.parse(JSON.stringify({
        classroom: data.classroom,
        subject: 'skill',
        kind: 'skill-only',
        academicYear: period.academicYear,
        term: period.term,
        assignments: data.assignments,
        students: mergedStudents,
        updatedAt: Date.now(),
      })), { merge: true });
    });
  } catch (e) {
    console.debug('skill grade sync skipped', e);
  }
};

export const saveSkillGradeData = (
  data: SkillGradeData,
  period: GradingPeriod = getActiveGradingPeriod(),
) => {
  try {
    const next = { ...data, updatedAt: Date.now() };
    localStorage.setItem(storageKey(data.classroom, period), JSON.stringify(next));
    void syncToFirebase(next, period);
  } catch (e) {
    console.warn('saveSkillGradeData failed', e);
  }
};

export const fetchSkillGradeDataFromFirebase = async (
  classroom: string,
  period: GradingPeriod = getActiveGradingPeriod(),
): Promise<SkillGradeData | null> => {
  if (!fbAvailable()) return null;
  try {
    const snap = await getDoc(doc(db, 'grades', skillDocId(classroom, period)));
    if (snap.exists()) return migrateLegacy(snap.data(), classroom);
    if (isLegacyDefaultPeriod(period)) {
      const legacyRef = doc(db, 'grades', `skill_${classroom}`);
      const legacySnap = await getDoc(legacyRef);
      if (legacySnap.exists()) return migrateLegacy(legacySnap.data(), classroom);
      const older = await getDoc(doc(db, 'skillGrades', classroom));
      if (older.exists()) return migrateLegacy(older.data(), classroom);
    }
  } catch (e) {
    console.debug('skill grade fetch failed', e);
  }
  return null;
};

// ---------- Assignment CRUD ----------
export const addSkillAssignment = (
  classroom: string,
  title: string,
  maxScore: number,
): SkillAssignment => {
  const data = loadSkillGradeData(classroom);
  const a: SkillAssignment = {
    id: uid(),
    title: title.trim() || 'ช่องคะแนนใหม่',
    maxScore: Math.max(1, Math.floor(maxScore || 10)),
    createdAt: Date.now(),
  };
  data.assignments.push(a);
  saveSkillGradeData(data);
  return a;
};

export const renameSkillAssignment = (
  classroom: string, assignmentId: string, patch: Partial<Pick<SkillAssignment, 'title' | 'maxScore'>>,
) => {
  const data = loadSkillGradeData(classroom);
  const idx = data.assignments.findIndex((a) => a.id === assignmentId);
  if (idx === -1) return;
  data.assignments[idx] = {
    ...data.assignments[idx],
    ...patch,
    title: patch.title !== undefined ? patch.title.trim() || data.assignments[idx].title : data.assignments[idx].title,
    maxScore: patch.maxScore !== undefined ? Math.max(1, Math.floor(patch.maxScore)) : data.assignments[idx].maxScore,
  };
  saveSkillGradeData(data);
};

export const deleteSkillAssignment = (classroom: string, assignmentId: string) => {
  const data = loadSkillGradeData(classroom);
  data.assignments = data.assignments.filter((a) => a.id !== assignmentId);
  // ลบช่อง score ของทุกนักเรียนด้วย
  data.students.forEach((s) => { delete s.scores[assignmentId]; });
  saveSkillGradeData(data);
};

/** โหลด/เติมช่องคะแนนแม่แบบ IS 5 ขั้นตอน โดยไม่ล้างคะแนนเดิม */
export const applyIsSkillTemplate = (classroom: string): SkillGradeData => {
  const data = loadSkillGradeData(classroom);
  const defaults = getDefaultIsSkillAssignments(classroom);
  const existingIds = new Set(data.assignments.map((a) => a.id));
  defaults.forEach((def) => {
    if (!existingIds.has(def.id)) {
      data.assignments.push(def);
    }
  });
  saveSkillGradeData(data);
  return data;
};

// ---------- Student score CRUD ----------
export const updateSkillStudentScore = (
  classroom: string,
  studentCode: string,
  assignmentId: string,
  score: number,
) => {
  const data = loadSkillGradeData(classroom);
  const a = data.assignments.find((x) => x.id === assignmentId);
  if (!a) return;
  const s = data.students.find((x) => x.studentCode === studentCode);
  if (!s) return;
  const clamped = Math.max(0, Math.min(a.maxScore, score));
  s.scores[assignmentId] = clamped;
  s.updatedAt = Date.now();
  saveSkillGradeData(data);
};

export const updateSkillStudentP = (
  classroom: string,
  studentCode: string,
  p: Skill,
) => {
  const data = loadSkillGradeData(classroom);
  const s = data.students.find((x) => x.studentCode === studentCode);
  if (!s) return;
  s.p = p;
  s.pAssessed = true;
  s.updatedAt = Date.now();
  saveSkillGradeData(data);
};

/** สร้าง row นักเรียนจาก roster (ไม่ทับ assignment/คะแนนที่กรอกแล้ว) */
export const resetSkillStudentsFromRoster = (
  classroom: string,
  roster: { studentCode: string; no: number; name: string; emoji: string }[],
): SkillGradeData => {
  const data = loadSkillGradeData(classroom);
  const existingMap = new Map(data.students.map((s) => [s.studentCode, s]));
  data.students = roster.map((r) => {
    const prev = existingMap.get(r.studentCode);
    if (prev) return { ...prev, studentNo: r.no, name: r.name, emoji: r.emoji };
    return {
      studentCode: r.studentCode, studentNo: r.no, name: r.name, emoji: r.emoji,
      scores: {}, p: 'พอใช้', pAssessed: false, updatedAt: Date.now(),
    };
  });
  saveSkillGradeData(data);
  return data;
};

/** คะแนน K รวมของนักเรียน — แสดง earned/total ของทุกช่อง */
export const totalSkillK = (student: SkillScore, assignments: SkillAssignment[]): { earned: number; total: number } => {
  let earned = 0;
  let total = 0;
  assignments.forEach((a) => {
    earned += student.scores[a.id] || 0;
    total += a.maxScore;
  });
  return { earned, total };
};
