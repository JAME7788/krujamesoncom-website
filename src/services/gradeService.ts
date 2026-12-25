import { requireTeacherGradeAccess } from './teacherGradeAccess';
import { PersistentSaveQueue } from './persistentSaveQueue';
import { getGradingPolicy, GRADING_POLICY_VERSION } from './gradingPolicy';
import { loadGradebookWorkflow } from './gradebookWorkflowService';
import {
  getActiveGradingPeriod,
  gradingPeriodKey,
  isLegacyDefaultPeriod,
  type GradingPeriod,
} from './gradingPeriodService';
export { getGradingPolicy } from './gradingPolicy';
// ระบบเก็บคะแนน K/P/A ต่อตัวชี้วัด — เลียนแบบไฟล์ Excel "คมด.เก็บคะแนนV.2 2568"
//
// โครงสร้าง:
//   - แต่ละห้อง (ป.1, ป.2, ...) มีตัวชี้วัด ว 4.2 ป.1/1, ป.1/2, ... (สำหรับ cs)
//                                   ว 4.1 ม.1/1, ม.1/2, ...     (สำหรับ dt)
//   - ต่อตัวชี้วัดเก็บ K(คะแนน 0-15), P(พอใช้/ปานกลาง/ดี), A(boolean)
//   - คำนวณคะแนนรวม + เกรด อัตโนมัติ

import { db } from './firebase';
import { doc, setDoc, getDoc, runTransaction } from 'firebase/firestore';
import { allClassrooms2569 } from '../data/students2569';
import { writeAuditLog } from './auditLogService';
import {
  applyPostLessonAssessmentsToGradeRows,
  subjectFromClassroom,
  type PostLessonAssessmentLike,
  type PostLessonGradeEvidence,
  type PostLessonSessionLike,
} from './postLessonGradeSync';

const cleanForFirestore = <T,>(value: T): T => (
  JSON.parse(JSON.stringify(value)) as T
);

export type Skill = 'พอใช้' | 'ปานกลาง' | 'ดี';
export type PracticeLevel = 'ดีมาก' | 'ดี' | 'ปานกลาง' | 'พอใช้' | 'ปรับปรุง' | 'ไม่ผ่าน';
export const PRACTICE_MAX_SCORE = 30;
export const PRACTICE_PASS_SCORE = 12;
export const ATTITUDE_MAX_SCORE = 10;

export const getPracticeLevel = (score: number): PracticeLevel => {
  if (score >= 24) return 'ดีมาก';
  if (score >= 18) return 'ดี';
  if (score >= 12) return 'พอใช้';
  return 'ปรับปรุง';
};

const skillFromPracticeScore = (score: number): Skill => {
  if (score >= 24) return 'ดี';
  if (score >= 18) return 'ปานกลาง';
  return 'พอใช้';
};
export const ACADEMIC_YEAR = '2569';
export const getCurrentAcademicYear = () => getActiveGradingPeriod().academicYear;
export const getCurrentTerm = () => getActiveGradingPeriod().term;
export const COURSE_TEACHER_NAME = 'นายอนันตชัย เพ็ชรรี่';

export interface IndicatorScore {
  k: number;        // คะแนนความรู้ 0-15 (จากการทำควิซ ครูแก้ได้)
  maxK: number;     // คะแนนเต็ม (default 15)
  webK?: number;    // คะแนนอัตโนมัติจากควิซ/กิจกรรมในเว็บ
  manualK?: number; // คะแนนที่คำนวณจากการบ้าน/งานเพิ่มเติม
  teacherK?: number;// คะแนน K ที่ครูใส่ตรง
  teacherKUpdatedAt?: number; // เก็บไว้แม้ล้าง teacherK เพื่อไม่ให้สำเนาเก่าคืนคะแนน
  pScore?: number;        // คะแนนปฏิบัติรวมที่ใช้จริง 0-30
  webPScore?: number;     // คะแนนปฏิบัติอัตโนมัติจากการใช้เว็บ
  manualPScore?: number;  // คะแนนปฏิบัติจากการบ้าน/งานเพิ่มเติม
  teacherPScore?: number; // ผลรวมรูบริกที่ครูประเมิน
  practiceCriteria?: number[]; // รูบริก 10 รายการ รายการละ 0-3
  practiceLevel?: PracticeLevel;
  practicePassed?: boolean;
  p: Skill;         // ทักษะ
  a: boolean;       // จิตพิสัย/คุณลักษณะ
  webAScore?: number;     // A อัตโนมัติจากการเข้าเรียน ความสม่ำเสมอ และความพยายาม
  aScore?: number;        // คะแนน A ที่ใช้จริง 0-10
  teacherA?: boolean;     // ครูกำหนดผล A โดยตรง
  aEvidence?: {
    inClassDays: number;
    activeDays: number;
    practiceCount: number;
    quizAttempts: number;
    completedUnits: number;
  };
  postLessonEvidence?: PostLessonGradeEvidence;
  pAssessed?: boolean;
  aAssessed?: boolean;
  note?: string;    // บันทึกเพิ่ม
  updatedAt: number;
}

export interface StudentGrade {
  studentCode: string;       // รหัสประจำตัว
  classroom: string;         // 'ป.1'
  studentNo: number;         // ลำดับในห้อง
  name: string;
  emoji: string;
  indicators: Record<string, IndicatorScore>;  // key = indicator id เช่น 'cs_p1_1'
  midtermExam?: number;      // คะแนนสอบกลางภาค (ถ้ามี)
  finalExam?: number;        // คะแนนสอบปลายภาค (เต็ม 30)
  midtermExamUpdatedAt?: number;
  finalExamUpdatedAt?: number;
  finalExamMax?: number; // Legacy scores were entered out of 30. Preserve their original scale.
  gradingPolicyVersion?: string;
  comment?: string;
  updatedAt: number;
}

/** คะแนนเต็มของสอบ */
export const examMaxScores = (classroom: string): { midterm: number; final: number } => {
  const policy = getGradingPolicy(classroom);
  return { midterm: policy.MIDTERM, final: policy.FINAL };
};

/** Read legacy /30 scores on the approved scale without rewriting raw stored marks. */
export const getFinalExamScore = (grade: StudentGrade, classroom: string): number | undefined => {
  if (grade.finalExam === undefined || !Number.isFinite(grade.finalExam)) return undefined;
  const maximum = getGradingPolicy(classroom).FINAL;
  const sourceMaximum = grade.finalExamMax && grade.finalExamMax > 0 ? grade.finalExamMax : 30;
  return Math.round(Math.max(0, Math.min(maximum, grade.finalExam / sourceMaximum * maximum)) * 100) / 100;
};

export const getGradingPeriodLabel = (classroom: string): string => {
  const period = getActiveGradingPeriod();
  if (classroom.startsWith('ป.')) return `ภาคเรียนที่ ${period.term} ปีการศึกษา ${period.academicYear} (ประถม: เทอมละ 50 คะแนน รอรวมสองเทอมเพื่อตัดเกรดทั้งปี)`;
  if (classroom.startsWith('ม.')) return `ภาคเรียนที่ ${period.term} ปีการศึกษา ${period.academicYear} (มัธยม: 1 เทอม 1 เกรด)`;
  return `ปีการศึกษา ${period.academicYear}`;
};

export const getExamPolicyLabel = (classroom: string): string => {
  const exam = examMaxScores(classroom);
  if (classroom.startsWith('ป.')) {
    return `ประถม: คะแนนเก็บ 35 + ปลายภาค ${exam.final} = 50 คะแนนต่อเทอม`;
  }
  if (classroom.startsWith('ม.')) {
    return `มัธยม: คะแนนเก็บ 55 + กลางภาค ${exam.midterm} + ปลายภาค ${exam.final} คะแนน (รวม 100 คะแนน)`;
  }
  return '';
};

const KEY_PREFIX = 'krujames_grades_v1_';
const legacyStorageKey = (classroom: string, subject: Subject = 'main') => {
  // สำหรับ ม.X แยก storage key ตามวิชา
  if (classroom.startsWith('ม.') && subject !== 'main') {
    return `${KEY_PREFIX}${classroom}_${subject}`;
  }
  return `${KEY_PREFIX}${classroom}`;
};
const storageKey = (classroom: string, subject: Subject = 'main') => (
  `${KEY_PREFIX}${gradingPeriodKey()}_${classroom}_${subject}`
);

// ---------- Indicators per classroom ----------

export interface IndicatorDef {
  id: string;
  code: string;       // 'ว 4.2 ป.1/1'
  title: string;      // ชื่อตัวชี้วัด
  maxScore: number;   // คะแนนเต็ม
}

// ตัวชี้วัด ว 4.2 (วิทยาการคำนวณ) ป.1-ป.6
const csIndicators: Record<string, IndicatorDef[]> = {
  'ป.1': [
    { id: 'cs_p1_1', code: 'ว 4.2 ป.1/1', title: 'แก้ปัญหาอย่างง่ายโดยใช้การลองผิดลองถูก การเปรียบเทียบ', maxScore: 15 },
    { id: 'cs_p1_2', code: 'ว 4.2 ป.1/2', title: 'แสดงลำดับขั้นตอนการทำงานหรือการแก้ปัญหาอย่างง่าย โดยใช้ภาพ สัญลักษณ์ หรือข้อความ', maxScore: 15 },
    { id: 'cs_p1_3', code: 'ว 4.2 ป.1/3', title: 'เขียนโปรแกรมอย่างง่ายโดยใช้ซอฟต์แวร์หรือสื่อ', maxScore: 15 },
    { id: 'cs_p1_4', code: 'ว 4.2 ป.1/4', title: 'ใช้เทคโนโลยีในการสร้าง จัดเก็บ เรียกใช้ข้อมูลตามวัตถุประสงค์', maxScore: 15 },
    { id: 'cs_p1_5', code: 'ว 4.2 ป.1/5', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย ปฏิบัติตามข้อตกลงในการใช้งาน', maxScore: 15 },
  ],
  'ป.2': [
    { id: 'cs_p2_1', code: 'ว 4.2 ป.2/1', title: 'แสดงลำดับขั้นตอนการทำงานหรือการแก้ปัญหาอย่างง่าย โดยใช้ภาพ สัญลักษณ์ หรือข้อความ', maxScore: 15 },
    { id: 'cs_p2_2', code: 'ว 4.2 ป.2/2', title: 'เขียนโปรแกรมอย่างง่าย โดยใช้ซอฟต์แวร์หรือสื่อ และตรวจหาข้อผิดพลาดของโปรแกรม', maxScore: 15 },
    { id: 'cs_p2_3', code: 'ว 4.2 ป.2/3', title: 'ใช้เทคโนโลยีในการสร้าง จัดหมวดหมู่ ค้นหา จัดเก็บ เรียกใช้ข้อมูล', maxScore: 15 },
    { id: 'cs_p2_4', code: 'ว 4.2 ป.2/4', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย ปฏิบัติตามข้อตกลงในการใช้งาน', maxScore: 15 },
  ],
  'ป.3': [
    { id: 'cs_p3_1', code: 'ว 4.2 ป.3/1', title: 'แสดงอัลกอริทึมในการทำงานหรือการแก้ปัญหาอย่างง่าย โดยใช้ภาพ สัญลักษณ์ หรือข้อความ', maxScore: 15 },
    { id: 'cs_p3_2', code: 'ว 4.2 ป.3/2', title: 'เขียนโปรแกรมอย่างง่าย โดยใช้ซอฟต์แวร์หรือสื่อ และตรวจหาข้อผิดพลาดของโปรแกรม', maxScore: 15 },
    { id: 'cs_p3_3', code: 'ว 4.2 ป.3/3', title: 'ใช้อินเทอร์เน็ตค้นหาความรู้', maxScore: 15 },
    { id: 'cs_p3_4', code: 'ว 4.2 ป.3/4', title: 'รวบรวม ประมวลผล และนำเสนอข้อมูลโดยใช้ซอฟต์แวร์ตามวัตถุประสงค์', maxScore: 15 },
    { id: 'cs_p3_5', code: 'ว 4.2 ป.3/5', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย ปฏิบัติตามข้อตกลงในการใช้งาน', maxScore: 15 },
  ],
  'ป.4': [
    { id: 'cs_p4_1', code: 'ว 4.2 ป.4/1', title: 'ใช้เหตุผลเชิงตรรกะในการแก้ปัญหา การอธิบายการทำงาน การคาดการณ์ผลลัพธ์ จากปัญหาอย่างง่าย', maxScore: 15 },
    { id: 'cs_p4_2', code: 'ว 4.2 ป.4/2', title: 'ออกแบบและเขียนโปรแกรมอย่างง่าย โดยใช้ซอฟต์แวร์หรือสื่อ และตรวจหาข้อผิดพลาดและแก้ไข', maxScore: 15 },
    { id: 'cs_p4_3', code: 'ว 4.2 ป.4/3', title: 'ใช้อินเทอร์เน็ตค้นหาความรู้และประเมินความน่าเชื่อถือของข้อมูล', maxScore: 15 },
    { id: 'cs_p4_4', code: 'ว 4.2 ป.4/4', title: 'รวบรวม ประเมิน นำเสนอข้อมูลและสารสนเทศ โดยใช้ซอฟต์แวร์ที่หลากหลาย เพื่อแก้ปัญหาในชีวิตประจำวัน', maxScore: 15 },
    { id: 'cs_p4_5', code: 'ว 4.2 ป.4/5', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย เข้าใจสิทธิและหน้าที่ของตน เคารพในสิทธิของผู้อื่น แจ้งผู้เกี่ยวข้องเมื่อพบข้อมูลหรือบุคคลที่ไม่เหมาะสม', maxScore: 15 },
  ],
  'ป.5': [
    { id: 'cs_p5_1', code: 'ว 4.2 ป.5/1', title: 'ใช้เหตุผลเชิงตรรกะในการแก้ปัญหา การอธิบายการทำงาน การคาดการณ์ผลลัพธ์ จากปัญหาอย่างง่าย', maxScore: 15 },
    { id: 'cs_p5_2', code: 'ว 4.2 ป.5/2', title: 'ออกแบบและเขียนโปรแกรมที่มีการใช้เหตุผลเชิงตรรกะอย่างง่าย ตรวจหาข้อผิดพลาดและแก้ไข', maxScore: 15 },
    { id: 'cs_p5_3', code: 'ว 4.2 ป.5/3', title: 'ใช้อินเทอร์เน็ตค้นหาข้อมูล ติดต่อสื่อสารและทำงานร่วมกัน ประเมินความน่าเชื่อถือของข้อมูล', maxScore: 15 },
    { id: 'cs_p5_4', code: 'ว 4.2 ป.5/4', title: 'รวบรวม ประเมิน นำเสนอข้อมูลและสารสนเทศตามวัตถุประสงค์ โดยใช้ซอฟต์แวร์หรือบริการบนอินเทอร์เน็ตที่หลากหลาย เพื่อแก้ปัญหาในชีวิตประจำวัน', maxScore: 15 },
    { id: 'cs_p5_5', code: 'ว 4.2 ป.5/5', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย มีมารยาท เข้าใจสิทธิและหน้าที่ของตน เคารพในสิทธิของผู้อื่น แจ้งผู้เกี่ยวข้องเมื่อพบข้อมูลหรือบุคคลที่ไม่เหมาะสม', maxScore: 15 },
  ],
  'ป.6': [
    { id: 'cs_p6_1', code: 'ว 4.2 ป.6/1', title: 'ใช้เหตุผลเชิงตรรกะในการอธิบายและออกแบบวิธีการแก้ปัญหาที่พบในชีวิตประจำวัน', maxScore: 15 },
    { id: 'cs_p6_2', code: 'ว 4.2 ป.6/2', title: 'ออกแบบและเขียนโปรแกรมอย่างง่าย เพื่อแก้ปัญหาในชีวิตประจำวัน ตรวจหาข้อผิดพลาดและแก้ไข', maxScore: 15 },
    { id: 'cs_p6_3', code: 'ว 4.2 ป.6/3', title: 'ใช้อินเทอร์เน็ตในการค้นหาข้อมูลอย่างมีประสิทธิภาพ', maxScore: 15 },
    { id: 'cs_p6_4', code: 'ว 4.2 ป.6/4', title: 'ใช้เทคโนโลยีสารสนเทศทำงานร่วมกันอย่างปลอดภัย เข้าใจสิทธิและหน้าที่ของตน เคารพในสิทธิของผู้อื่น แจ้งผู้เกี่ยวข้องเมื่อพบข้อมูลหรือบุคคลที่ไม่เหมาะสม', maxScore: 15 },
  ],
};

// ====== ม.1-3 แยก 2 วิชา ======
// วิชา "วิทยาการคำนวณ" (ว 4.2) — 4 ตัวชี้วัดต่อชั้น
const csIndicatorsM: Record<string, IndicatorDef[]> = {
  'ม.1': [
    { id: 'cs_m1_1', code: 'ว 4.2 ม.1/1', title: 'ออกแบบอัลกอริทึมที่ใช้แนวคิดเชิงนามธรรมเพื่อแก้ปัญหา', maxScore: 15 },
    { id: 'cs_m1_2', code: 'ว 4.2 ม.1/2', title: 'ออกแบบและเขียนโปรแกรมอย่างง่ายเพื่อแก้ปัญหาทางคณิตศาสตร์/วิทยาศาสตร์', maxScore: 15 },
    { id: 'cs_m1_3', code: 'ว 4.2 ม.1/3', title: 'รวบรวมข้อมูลปฐมภูมิ ประมวลผล ประเมินผล นำเสนอข้อมูลและสารสนเทศ', maxScore: 15 },
    { id: 'cs_m1_4', code: 'ว 4.2 ม.1/4', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย ใช้สื่อ/แหล่งข้อมูลตามข้อกำหนด', maxScore: 15 },
  ],
  'ม.2': [
    { id: 'cs_m2_1', code: 'ว 4.2 ม.2/1', title: 'ออกแบบอัลกอริทึมที่ใช้แนวคิดเชิงคำนวณในการแก้ปัญหา', maxScore: 15 },
    { id: 'cs_m2_2', code: 'ว 4.2 ม.2/2', title: 'ออกแบบและเขียนโปรแกรมที่ใช้ตรรกะและฟังก์ชันในการแก้ปัญหา', maxScore: 15 },
    { id: 'cs_m2_3', code: 'ว 4.2 ม.2/3', title: 'อภิปรายองค์ประกอบและหลักการทำงานของระบบคอมพิวเตอร์ + Cloud', maxScore: 15 },
    { id: 'cs_m2_4', code: 'ว 4.2 ม.2/4', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย มีจริยธรรม วิเคราะห์สื่อ', maxScore: 15 },
  ],
  'ม.3': [
    { id: 'cs_m3_1', code: 'ว 4.2 ม.3/1', title: 'พัฒนาแอปพลิเคชันที่มีการบูรณาการกับวิชาอื่นเพื่อแก้ปัญหาในชีวิตจริง', maxScore: 15 },
    { id: 'cs_m3_2', code: 'ว 4.2 ม.3/2', title: 'รวบรวมข้อมูล ประมวลผล ประเมินผล นำเสนอข้อมูลและสารสนเทศ', maxScore: 15 },
    { id: 'cs_m3_3', code: 'ว 4.2 ม.3/3', title: 'ประเมินความน่าเชื่อถือของข้อมูล วิเคราะห์สื่อและผลกระทบ', maxScore: 15 },
    { id: 'cs_m3_4', code: 'ว 4.2 ม.3/4', title: 'ใช้เทคโนโลยีสารสนเทศอย่างปลอดภัย รับผิดชอบต่อสังคม ปฏิบัติตามกฎหมาย', maxScore: 15 },
  ],
};

// วิชา "ออกแบบและเทคโนโลยี" (ว 4.1) — 5 ตัวชี้วัดต่อชั้น
const dtIndicatorsOnly: Record<string, IndicatorDef[]> = {
  'ม.1': [
    { id: 'dt_m1_1', code: 'ว 4.1 ม.1/1', title: 'อธิบายแนวคิดหลักของเทคโนโลยีในชีวิตประจำวันและวิเคราะห์การเปลี่ยนแปลง', maxScore: 15 },
    { id: 'dt_m1_2', code: 'ว 4.1 ม.1/2', title: 'ระบุปัญหาหรือความต้องการในชีวิตประจำวัน รวบรวมและวิเคราะห์ข้อมูล', maxScore: 15 },
    { id: 'dt_m1_3', code: 'ว 4.1 ม.1/3', title: 'ออกแบบวิธีการแก้ปัญหา โดยวิเคราะห์เปรียบเทียบและตัดสินใจเลือกข้อมูลที่จำเป็น', maxScore: 15 },
    { id: 'dt_m1_4', code: 'ว 4.1 ม.1/4', title: 'วางแผนและดำเนินการแก้ปัญหา ใช้ความรู้และทักษะ สร้างชิ้นงาน', maxScore: 15 },
    { id: 'dt_m1_5', code: 'ว 4.1 ม.1/5', title: 'ทดสอบ ประเมินผล และระบุข้อบกพร่องที่เกิดขึ้น พร้อมทั้งหาแนวทางการปรับปรุง', maxScore: 15 },
  ],
  'ม.2': [
    { id: 'dt_m2_1', code: 'ว 4.1 ม.2/1', title: 'คาดการณ์แนวโน้มเทคโนโลยี และวิเคราะห์ผลกระทบของเทคโนโลยีต่อชีวิต', maxScore: 15 },
    { id: 'dt_m2_2', code: 'ว 4.1 ม.2/2', title: 'ระบุปัญหาหรือความต้องการในชุมชน รวบรวมข้อมูล วิเคราะห์ และนำเสนอแนวทาง', maxScore: 15 },
    { id: 'dt_m2_3', code: 'ว 4.1 ม.2/3', title: 'ออกแบบวิธีการแก้ปัญหา โดยวิเคราะห์เปรียบเทียบและตัดสินใจเลือกข้อมูล', maxScore: 15 },
    { id: 'dt_m2_4', code: 'ว 4.1 ม.2/4', title: 'วางแผน ดำเนินการแก้ปัญหา ใช้ความรู้/ทักษะ สร้างชิ้นงานหรือพัฒนาวิธีการ', maxScore: 15 },
    { id: 'dt_m2_5', code: 'ว 4.1 ม.2/5', title: 'ทดสอบ ประเมินผล อธิบายปัญหาที่เกิดขึ้น พร้อมแนวทางการปรับปรุงแก้ไข', maxScore: 15 },
  ],
  'ม.3': [
    { id: 'dt_m3_1', code: 'ว 4.1 ม.3/1', title: 'วิเคราะห์สาเหตุหรือปัจจัยที่ส่งผลต่อการเปลี่ยนแปลงเทคโนโลยี และผลกระทบต่อสังคม/สิ่งแวดล้อม', maxScore: 15 },
    { id: 'dt_m3_2', code: 'ว 4.1 ม.3/2', title: 'ระบุปัญหาหรือความต้องการในชุมชนหรือท้องถิ่นเพื่อพัฒนางานอาชีพ', maxScore: 15 },
    { id: 'dt_m3_3', code: 'ว 4.1 ม.3/3', title: 'ออกแบบวิธีการแก้ปัญหา โดยวิเคราะห์เปรียบเทียบ และตัดสินใจเลือก', maxScore: 15 },
    { id: 'dt_m3_4', code: 'ว 4.1 ม.3/4', title: 'วางแผนขั้นตอนการทำงาน และดำเนินการแก้ปัญหา', maxScore: 15 },
    { id: 'dt_m3_5', code: 'ว 4.1 ม.3/5', title: 'ทดสอบ ประเมินผล วิเคราะห์ และให้เหตุผลของปัญหาหรือข้อบกพร่อง พร้อมแนวทางการพัฒนา', maxScore: 15 },
  ],
};

// วิชา "ทักษะอาชีพ 1–2 (สอนแบบ IS: การศึกษาค้นคว้าด้วยตนเอง 5 ขั้นตอน ด้านนวัตกรรมการเกษตร)" — 5 ผลการเรียนรู้ต่อชั้น
const isIndicatorsM: Record<string, IndicatorDef[]> = {
  'ม.1': [
    { id: 'is_m1_1', code: 'IS ม.1/1', title: 'ขั้นที่ 1 การตั้งประเด็นคำถาม/สมมติฐาน (สำรวจปัญหาเกษตรในชุมชนและตั้งโจทย์นวัตกรรมการเกษตรอินทรีย์)', maxScore: 15 },
    { id: 'is_m1_2', code: 'IS ม.1/2', title: 'ขั้นที่ 2 การสืบค้นและรวบรวมข้อมูล (ศึกษาเทคโนโลยีเพาะปลูกยุคใหม่ ปัจจัยพืช และคำนวณต้นทุนเกษตร)', maxScore: 15 },
    { id: 'is_m1_3', code: 'IS ม.1/3', title: 'ขั้นที่ 3 การสรุปองค์ความรู้และฝึกปฏิบัติ (สร้างชุดนวัตกรรมเกษตรประหยัดน้ำ/ชีวภาพ และทดลองปลูกจริง)', maxScore: 15 },
    { id: 'is_m1_4', code: 'IS ม.1/4', title: 'ขั้นที่ 4 การสื่อสารและการนำเสนออย่างมีประสิทธิภาพ (ออกแบบแบรนด์เกษตรอินทรีย์ ฉลากเขียว Canva และนำเสนอ)', maxScore: 15 },
    { id: 'is_m1_5', code: 'IS ม.1/5', title: 'ขั้นที่ 5 การบริการสังคมและจิตสาธารณะ (จำหน่ายผลผลิตเกษตรในตลาดนัดอาชีพและแบ่งปันความรู้สู่ชุมชน)', maxScore: 15 },
  ],
  'ม.2': [
    { id: 'is_m2_1', code: 'IS ม.2/1', title: 'ขั้นที่ 1 การตั้งประเด็นคำถาม/สมมติฐาน (วิเคราะห์ปัญหาเกษตรกรและตั้งโจทย์ Smart Farm / แปรรูปเพิ่มมูลค่า)', maxScore: 15 },
    { id: 'is_m2_2', code: 'IS ม.2/2', title: 'ขั้นที่ 2 การสืบค้นและรวบรวมข้อมูล (ศึกษาเซนเซอร์เกษตรอัจฉริยะ สำรวจตลาด และคำนวณจุดคุ้มทุน)', maxScore: 15 },
    { id: 'is_m2_3', code: 'IS ม.2/3', title: 'ขั้นที่ 3 การสรุปองค์ความรู้และฝึกปฏิบัติ (สร้างต้นแบบ Smart Farm / แปรรูปผลผลิตเกษตร และควบคุมคุณภาพ QC)', maxScore: 15 },
    { id: 'is_m2_4', code: 'IS ม.2/4', title: 'ขั้นที่ 4 การสื่อสารและการนำเสนออย่างมีประสิทธิภาพ (การตลาดเกษตรดิจิทัล 4Ps ฉลาก QR ย้อนรอย และรายงาน IS)', maxScore: 15 },
    { id: 'is_m2_5', code: 'IS ม.2/5', title: 'ขั้นที่ 5 การบริการสังคมและจิตสาธารณะ (บริหารบูธเกษตรนวัตกรรมในตลาดนัดอาชีพและถ่ายทอดเทคโนโลยีสู่ชุมชน)', maxScore: 15 },
  ],
};

export type Subject = 'cs' | 'dt' | 'is' | 'main';

export interface SubjectInfo {
  id: Subject;
  title: string;
  code: string;
  emoji: string;
}

/** วิชาที่มีในห้องเรียนนั้น */
export const getSubjectsForClassroom = (classroom: string): SubjectInfo[] => {
  if (classroom.startsWith('ป.')) {
    return [{ id: 'main', title: 'เทคโนโลยี', code: 'ว 4.2', emoji: '💻' }];
  }
  if (classroom.startsWith('ม.')) {
    return [
      { id: 'cs', title: 'วิทยาการคำนวณ', code: 'ว 4.2', emoji: '💻' },
      { id: 'dt', title: 'ออกแบบและเทคโนโลยี', code: 'ว 4.1', emoji: '🛠️' },
      ...(classroom === 'ม.1'
        ? [{ id: 'is' as const, title: 'ทักษะอาชีพ 1 (IS)', code: 'ง 21201', emoji: '💼' }]
        : classroom === 'ม.2'
          ? [{ id: 'is' as const, title: 'ทักษะอาชีพ 2 (IS)', code: 'ง 22201', emoji: '💼' }]
          : []),
    ];
  }
  return [];
};

export const getIndicators = (classroom: string, subject: Subject = 'main'): IndicatorDef[] => {
  if (classroom.startsWith('ป.')) {
    return csIndicators[classroom] || [];
  }
  if (classroom.startsWith('ม.')) {
    if (subject === 'dt') return dtIndicatorsOnly[classroom] || [];
    if (subject === 'is') return isIndicatorsM[classroom] || [];
    return csIndicatorsM[classroom] || [];
  }
  return [];
};

// ---------- Default values ----------

export const emptyIndicatorScore = (maxK = 15): IndicatorScore => ({
  k: 0,
  maxK,
  p: 'พอใช้',
  a: false,
  pAssessed: false,
  aAssessed: false,
  updatedAt: Date.now(),
});

/** สร้างแถวคะแนนเฉพาะนักเรียนที่กำลังใช้งาน หากเครื่องนี้ยังไม่มีกระดาษเกรด */
export const ensureStudentGrade = (
  classroom: string,
  student: {
    studentCode: string;
    studentNo: number;
    name: string;
    emoji?: string;
  },
  subject: Subject = 'main',
): StudentGrade => {
  const grades = loadGrades(classroom, subject);
  const existing = grades.find((grade) => (
    grade.studentCode === student.studentCode
  ));
  if (existing) {
    existing.studentNo = student.studentNo;
    existing.name = student.name;
    existing.emoji = student.emoji || existing.emoji || '👤';
    cacheGradesLocally(classroom, grades, subject);
    return existing;
  }

  const indicators: Record<string, IndicatorScore> = {};
  getIndicators(classroom, subject).forEach((indicator) => {
    indicators[indicator.id] = emptyIndicatorScore(indicator.maxScore);
  });
  const created: StudentGrade = {
    studentCode: student.studentCode,
    classroom,
    studentNo: student.studentNo,
    name: student.name,
    emoji: student.emoji || '👤',
    indicators,
    updatedAt: Date.now(),
  };
  grades.push(created);
  cacheGradesLocally(classroom, grades, subject);
  return created;
};

// ---------- CRUD ----------

export const loadGrades = (classroom: string, subject: Subject = 'main'): StudentGrade[] => {
  try {
    const raw = localStorage.getItem(storageKey(classroom, subject))
      ?? (isLegacyDefaultPeriod() ? localStorage.getItem(legacyStorageKey(classroom, subject)) : null);
    if (!raw) return [];
    const grades = JSON.parse(raw) as StudentGrade[];
    const parsedGrades: StudentGrade[] = grades.map((grade) => ({
      ...grade,
      indicators: Object.fromEntries(
        Object.entries(grade.indicators || {}).map(([id, score]) => {
          const hasNewAssessmentFlags =
            score.pAssessed !== undefined || score.aAssessed !== undefined;
          const transformed: IndicatorScore = {
            ...score,
            p: hasNewAssessmentFlags ? score.p : 'พอใช้',
            pAssessed: score.pAssessed ?? false,
            aAssessed: score.aAssessed ?? false,
            a: hasNewAssessmentFlags ? score.a : false,
          };
          return [id, transformed];
        })
      ),
    }));

    if (parsedGrades.length === 0) {
      return [];
    }

    // Reconcile with official roster so newly added students (e.g. #10, #11 in ป.1) are never omitted
    const officialStudents = loadRoster(classroom);
    if (!officialStudents || officialStudents.length === 0) {
      return parsedGrades;
    }

    const indicatorsDef = getIndicators(classroom, subject);
    const officialByCode = new Map(officialStudents.map((s) => [s.studentCode, s]));
    const legacyCodeMap: Record<string, string> = {
      '3231': '2421',
      '2435': '3202',
    };
    const transferredOutCodes = new Set(['2933', '2909']);

    // Update names and student numbers of official students if matched (including legacy code migration)
    const existingList: StudentGrade[] = parsedGrades
      .map((g) => {
        const canonicalCode = legacyCodeMap[g.studentCode] || g.studentCode;
        const official = officialByCode.get(canonicalCode);
        if (official) {
          return {
            ...g,
            studentCode: canonicalCode,
            name: official.name,
            studentNo: official.no,
            emoji: official.emoji || g.emoji || '👤',
          };
        }
        return g;
      })
      .filter((g) => !transferredOutCodes.has(g.studentCode) || officialByCode.has(g.studentCode));

    officialStudents.forEach((info) => {
      const exists = existingList.some(
        (g) => g.studentCode === info.studentCode
      );
      if (!exists) {
        const indicators: Record<string, IndicatorScore> = {};
        indicatorsDef.forEach((ind) => {
          indicators[ind.id] = emptyIndicatorScore(ind.maxScore);
        });
        existingList.push({
          studentCode: info.studentCode,
          classroom,
          studentNo: info.no,
          name: info.name,
          emoji: info.emoji || '👤',
          indicators,
          updatedAt: Date.now(),
        });
      }
    });

    existingList.sort((a, b) => (a.studentNo || 0) - (b.studentNo || 0));
    return existingList;
  } catch {
    return [];
  }
};

/** เก็บ cache ของกระดาษเกรดในเครื่อง โดยไม่เขียนกลับ Firebase */
export const cacheGradesLocally = (classroom: string, grades: StudentGrade[], subject: Subject = 'main') => {
  try {
    localStorage.setItem(storageKey(classroom, subject), JSON.stringify(grades));
  } catch (e) {
    console.warn('cacheGradesLocally failed', e);
  }
};

export const saveGrades = (classroom: string, grades: StudentGrade[], subject: Subject = 'main') => {
  cacheGradesLocally(classroom, grades, subject);
  void syncClassroomToFirebase(classroom, grades, subject);
};

export const updateStudentScore = (
  classroom: string,
  studentCode: string,
  indicatorId: string,
  patch: Partial<IndicatorScore>,
  subject: Subject = 'main'
) => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((g) => g.studentCode === studentCode);
  if (!student) return;
  const cur = student.indicators[indicatorId] || emptyIndicatorScore();
  const next: IndicatorScore = {
    ...cur,
    ...patch,
    pAssessed: patch.p !== undefined ? true : cur.pAssessed,
    aAssessed: patch.a !== undefined ? true : cur.aAssessed,
    updatedAt: Date.now(),
  };
  if (patch.k !== undefined) {
    next.teacherKUpdatedAt = Math.max(Date.now(), (cur.teacherKUpdatedAt || 0) + 1);
    if (patch.k === null || Number.isNaN(patch.k)) {
      delete next.teacherK;
      next.k = Math.min(next.maxK || 15, (Number(next.webK) || 0) + (Number(next.manualK) || 0));
    } else {
      next.teacherK = Math.max(0, Math.min(next.maxK || 15, patch.k));
      next.k = next.teacherK;
    }
  }
  if (patch.p !== undefined) {
    const teacherPScore = patch.p === 'ดี' ? 30 : patch.p === 'ปานกลาง' ? 20 : 15;
    next.teacherPScore = teacherPScore;
    next.pScore = teacherPScore;
    next.p = patch.p;
    next.practiceLevel = getPracticeLevel(next.pScore);
    next.practicePassed = next.pScore >= PRACTICE_PASS_SCORE;
  }
  if (patch.a !== undefined) {
    next.teacherA = patch.a;
    next.a = patch.a;
    next.aScore = patch.a ? ATTITUDE_MAX_SCORE : 0;
  }
  student.indicators[indicatorId] = next;
  student.updatedAt = Date.now();
  cacheGradesLocally(classroom, grades, subject);
  void patchStudentGradeInFirebase(classroom, student, subject, {
    indicatorId,
    indicatorScore: student.indicators[indicatorId],
  });
  void writeAuditLog({
    action: 'score',
    entityType: 'indicatorScore',
    entityId: `${classroom}_${subject}_${studentCode}_${indicatorId}`,
    classroom,
    subject,
    summary: `แก้คะแนน ${student.name} ตัวชี้วัด ${indicatorId}`,
    before: cur,
    after: next,
  });
};

/** ตั้งหรือล้างคะแนน K ที่ครูกรอกเอง โดยยังรักษาคะแนนจากเว็บและภาระงานไว้ */
export const updateTeacherKnowledgeScore = (
  classroom: string,
  studentCode: string,
  indicatorId: string,
  score: number | null,
  subject: Subject = 'main',
) => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((grade) => grade.studentCode === studentCode);
  if (!student) return;
  const indicator = getIndicators(classroom, subject).find((item) => item.id === indicatorId);
  const current = student.indicators[indicatorId] || emptyIndicatorScore(indicator?.maxScore || 15);
  const maxK = indicator?.maxScore || current.maxK || 15;
  const next: IndicatorScore = {
    ...current,
    maxK,
    updatedAt: Date.now(),
    teacherKUpdatedAt: Math.max(Date.now(), (current.teacherKUpdatedAt || 0) + 1),
  };
  if (score === null || Number.isNaN(score)) {
    delete next.teacherK;
    next.k = Math.min(maxK, (Number(next.webK) || 0) + (Number(next.manualK) || 0));
  } else {
    next.teacherK = Math.max(0, Math.min(maxK, score));
    next.k = next.teacherK;
  }
  student.indicators[indicatorId] = next;
  student.updatedAt = Date.now();
  cacheGradesLocally(classroom, grades, subject);
  void patchStudentGradeInFirebase(classroom, student, subject, {
    indicatorId,
    indicatorScore: next,
  });
  void writeAuditLog({
    action: 'score',
    entityType: 'knowledgeScore',
    entityId: `${classroom}_${subject}_${studentCode}_${indicatorId}`,
    classroom,
    subject,
    summary: `แก้ K ของ ${student.name} ตัวชี้วัด ${indicatorId}`,
    before: current,
    after: next,
  });
};

export const updatePracticeCriteriaScores = (
  classroom: string,
  studentCode: string,
  indicatorId: string,
  criteria: number[],
  subject: Subject = 'main',
) => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((grade) => grade.studentCode === studentCode);
  if (!student) return;
  const indicator = getIndicators(classroom, subject).find((item) => item.id === indicatorId);
  const current = student.indicators[indicatorId] || emptyIndicatorScore(indicator?.maxScore || 15);
  const normalized = Array.from({ length: 10 }, (_, index) => (
    Math.max(0, Math.min(3, Number(criteria[index]) || 0))
  ));
  const teacherPScore = normalized.reduce((sum, score) => sum + score, 0);
  const pScore = teacherPScore;
  const next: IndicatorScore = {
    ...current,
    practiceCriteria: normalized,
    teacherPScore,
    pScore,
    p: skillFromPracticeScore(pScore),
    practiceLevel: getPracticeLevel(pScore),
    practicePassed: pScore >= PRACTICE_PASS_SCORE,
    pAssessed: true,
    updatedAt: Date.now(),
  };
  student.indicators[indicatorId] = next;
  student.updatedAt = Date.now();
  cacheGradesLocally(classroom, grades, subject);
  void patchStudentGradeInFirebase(classroom, student, subject, {
    indicatorId,
    indicatorScore: next,
  });
  void writeAuditLog({
    action: 'score',
    entityType: 'practiceScore',
    entityId: `${classroom}_${subject}_${studentCode}_${indicatorId}`,
    classroom,
    subject,
    summary: `แก้ P ของ ${student.name} ตัวชี้วัด ${indicatorId}`,
    before: current,
    after: next,
  });
};

export const updateFinalExam = (
  classroom: string,
  studentCode: string,
  score: number | null | undefined,
  subject: Subject = 'main'
) => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((g) => g.studentCode === studentCode);
  if (!student) return;
  const previousScore = student.finalExam;
  student.finalExamMax = examMaxScores(classroom).final;
  student.gradingPolicyVersion = GRADING_POLICY_VERSION;
  student.finalExamUpdatedAt = Math.max(Date.now(), (student.finalExamUpdatedAt || 0) + 1);
  if (score === null || score === undefined || Number.isNaN(score)) {
    delete student.finalExam;
  } else {
    student.finalExam = Math.max(0, Math.min(examMaxScores(classroom).final, score));
  }
  student.updatedAt = Date.now();
  cacheGradesLocally(classroom, grades, subject);
  void patchStudentGradeInFirebase(classroom, student, subject, { finalExam: student.finalExam ?? null });
  void writeAuditLog({
    action: 'score',
    entityType: 'finalExam',
    entityId: `${classroom}_${subject}_${studentCode}`,
    classroom,
    subject,
    summary: `แก้คะแนนปลายภาคของ ${student.name}`,
    before: previousScore,
    after: student.finalExam ?? null,
  });
};

/** อัปเดตคะแนนสอบกลางภาค */
export const updateMidtermExam = (
  classroom: string,
  studentCode: string,
  score: number | null | undefined,
  subject: Subject = 'main'
) => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((g) => g.studentCode === studentCode);
  if (!student) return;
  const previousScore = student.midtermExam;
  student.gradingPolicyVersion = GRADING_POLICY_VERSION;
  student.midtermExamUpdatedAt = Math.max(Date.now(), (student.midtermExamUpdatedAt || 0) + 1);
  if (score === null || score === undefined || Number.isNaN(score)) {
    delete student.midtermExam;
  } else {
    student.midtermExam = Math.max(0, Math.min(examMaxScores(classroom).midterm, score));
  }
  student.updatedAt = Date.now();
  cacheGradesLocally(classroom, grades, subject);
  void patchStudentGradeInFirebase(classroom, student, subject, { midtermExam: student.midtermExam ?? null });
  void writeAuditLog({
    action: 'score',
    entityType: 'midtermExam',
    entityId: `${classroom}_${subject}_${studentCode}`,
    classroom,
    subject,
    summary: `แก้คะแนนกลางภาคของ ${student.name}`,
    before: previousScore,
    after: student.midtermExam ?? null,
  });
};

// ---------- Manual/outside-web assessments ----------

export type AssessmentCategory = 'k' | 'p';

export interface ManualAssessment {
  id: string;
  title: string;
  indicatorId: string;
  category: AssessmentCategory;
  maxScore: number;
  source: 'outside-web';
  groupId?: string;
  resourceUrl?: string;
  lessonPlanId?: string;
  createdAt: number;
}

export type ManualAssessmentScores = Record<string, Record<string, number>>;

const ASSESSMENT_PREFIX = 'krujames_manual_assessments_v1_';
const ASSESSMENT_SCORE_PREFIX = 'krujames_manual_assessment_scores_v1_';

const legacyAssessmentKey = (classroom: string, subject: Subject = 'main') =>
  `${ASSESSMENT_PREFIX}${classroom}_${subject}`;
const legacyAssessmentScoreKey = (classroom: string, subject: Subject = 'main') =>
  `${ASSESSMENT_SCORE_PREFIX}${classroom}_${subject}`;

const assessmentKey = (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
) => `${ASSESSMENT_PREFIX}${gradingPeriodKey(period)}_${classroom}_${subject}`;

const assessmentScoreKey = (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
) => `${ASSESSMENT_SCORE_PREFIX}${gradingPeriodKey(period)}_${classroom}_${subject}`;

const legacyGradeDocumentId = (classroom: string, subject: Subject = 'main') => (
  subject === 'main' ? classroom : `${classroom}_${subject}`
);

const gradeDocumentId = (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
) => (
  `${gradingPeriodKey(period)}_${classroom}_${subject}`
);

/** เก็บโครงสร้างใบงานนอกเว็บและคะแนนดิบไว้ในเอกสารเดียวกับกระดาษเกรด */
const syncManualAssessmentData = async (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
) => {
  try {
    if (!db || !import.meta.env.VITE_FIREBASE_PROJECT_ID) return;
    await setDoc(doc(db, 'grades', gradeDocumentId(classroom, subject, period)), cleanForFirestore({
      classroom,
      subject,
      academicYear: period.academicYear,
      term: period.term,
      manualAssessments: loadManualAssessments(classroom, subject, period),
      manualAssessmentScores: loadManualAssessmentScores(classroom, subject, period),
      manualUpdatedAt: Date.now(),
    }), { merge: true });
  } catch (error) {
    console.warn('manual assessment Firebase sync failed', error);
  }
};

let manualAssessmentSyncQueue: Promise<void> = Promise.resolve();
const queueManualAssessmentSync = (
  classroom: string,
  subject: Subject,
  period: GradingPeriod = getActiveGradingPeriod(),
) => {
  const capturedPeriod: GradingPeriod = { ...period };
  manualAssessmentSyncQueue = manualAssessmentSyncQueue
    .then(() => syncManualAssessmentData(classroom, subject, capturedPeriod));
};

const makeAssessmentId = () =>
  `ma_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const clampManualScore = (score: number, maxScore: number) =>
  Math.max(0, Math.min(maxScore, Number.isFinite(score) ? score : 0));

export const loadManualAssessments = (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
): ManualAssessment[] => {
  try {
    const raw = localStorage.getItem(assessmentKey(classroom, subject, period))
      ?? (isLegacyDefaultPeriod(period) ? localStorage.getItem(legacyAssessmentKey(classroom, subject)) : null);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const saveManualAssessments = (
  classroom: string,
  assessments: ManualAssessment[],
  subject: Subject = 'main'
) => {
  const period = getActiveGradingPeriod();
  try {
    localStorage.setItem(assessmentKey(classroom, subject, period), JSON.stringify(assessments));
  } catch (error) {
    console.warn('saveManualAssessments failed', error);
  }
  queueManualAssessmentSync(classroom, subject, period);
};

export const loadManualAssessmentScores = (
  classroom: string,
  subject: Subject = 'main',
  period: GradingPeriod = getActiveGradingPeriod(),
): ManualAssessmentScores => {
  try {
    const raw = localStorage.getItem(assessmentScoreKey(classroom, subject, period))
      ?? (isLegacyDefaultPeriod(period) ? localStorage.getItem(legacyAssessmentScoreKey(classroom, subject)) : null);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

export const saveManualAssessmentScores = (
  classroom: string,
  scores: ManualAssessmentScores,
  subject: Subject = 'main'
) => {
  const period = getActiveGradingPeriod();
  try {
    localStorage.setItem(assessmentScoreKey(classroom, subject, period), JSON.stringify(scores));
  } catch (error) {
    console.warn('saveManualAssessmentScores failed', error);
  }
  queueManualAssessmentSync(classroom, subject, period);
};

export const createManualAssessment = (
  classroom: string,
  subject: Subject,
  data: Omit<ManualAssessment, 'id' | 'source' | 'createdAt'>
): ManualAssessment => {
  const assessments = loadManualAssessments(classroom, subject);
  const assessment: ManualAssessment = {
    ...data,
    title: data.title.trim(),
    maxScore: Math.max(1, data.maxScore || 1),
    source: 'outside-web',
    id: makeAssessmentId(),
    createdAt: Date.now(),
  };
  saveManualAssessments(classroom, [...assessments, assessment], subject);
  return assessment;
};

export const updateManualAssessment = (
  classroom: string,
  subject: Subject,
  assessmentId: string,
  patch: Partial<Pick<ManualAssessment, 'title' | 'maxScore' | 'resourceUrl' | 'lessonPlanId'>>,
): ManualAssessment | null => {
  const assessments = loadManualAssessments(classroom, subject);
  const index = assessments.findIndex((assessment) => assessment.id === assessmentId);
  if (index < 0) return null;
  const current = assessments[index];
  const updated: ManualAssessment = {
    ...current,
    title: patch.title === undefined ? current.title : (patch.title.trim() || current.title),
    maxScore: patch.maxScore === undefined ? current.maxScore : Math.max(1, patch.maxScore || 1),
    resourceUrl: patch.resourceUrl === undefined ? current.resourceUrl : patch.resourceUrl.trim(),
    lessonPlanId: patch.lessonPlanId === undefined ? current.lessonPlanId : patch.lessonPlanId,
  };
  assessments[index] = updated;
  saveManualAssessments(classroom, assessments, subject);

  if (updated.maxScore !== current.maxScore) {
    const scores = loadManualAssessmentScores(classroom, subject);
    Object.keys(scores[assessmentId] || {}).forEach((studentCode) => {
      scores[assessmentId][studentCode] = clampManualScore(scores[assessmentId][studentCode], updated.maxScore);
    });
    saveManualAssessmentScores(classroom, scores, subject);
  }
  return updated;
};

export const deleteManualAssessment = (
  classroom: string,
  subject: Subject,
  assessmentId: string
) => {
  const assessments = loadManualAssessments(classroom, subject).filter((a) => a.id !== assessmentId);
  const scores = loadManualAssessmentScores(classroom, subject);
  delete scores[assessmentId];
  saveManualAssessments(classroom, assessments, subject);
  saveManualAssessmentScores(classroom, scores, subject);
};

export const updateManualAssessmentScore = (
  classroom: string,
  subject: Subject,
  assessmentId: string,
  studentCode: string,
  score: number | null
) => {
  const assessment = loadManualAssessments(classroom, subject).find((a) => a.id === assessmentId);
  if (!assessment) return;

  const scores = loadManualAssessmentScores(classroom, subject);
  scores[assessmentId] = scores[assessmentId] || {};
  if (score === null || Number.isNaN(score)) {
    delete scores[assessmentId][studentCode];
  } else {
    scores[assessmentId][studentCode] = clampManualScore(score, assessment.maxScore);
  }
  saveManualAssessmentScores(classroom, scores, subject);
};

export const applyManualAssessmentsToGrades = (
  classroom: string,
  subject: Subject = 'main'
): { studentsUpdated: number; indicatorsUpdated: number; assessmentsUsed: number } => {
  const assessments = loadManualAssessments(classroom, subject);
  const scores = loadManualAssessmentScores(classroom, subject);
  const grades = loadGrades(classroom, subject);
  const indicators = getIndicators(classroom, subject);
  if (grades.length === 0) {
    return { studentsUpdated: 0, indicatorsUpdated: 0, assessmentsUsed: assessments.length };
  }

  const byIndicator = new Map<string, ManualAssessment[]>();
  assessments.forEach((assessment) => {
    byIndicator.set(assessment.indicatorId, [
      ...(byIndicator.get(assessment.indicatorId) || []),
      assessment,
    ]);
  });

  let studentsUpdated = 0;
  let indicatorsUpdated = 0;

  grades.forEach((student) => {
    let changedForStudent = false;

    indicators.forEach((indicator) => {
      const related = byIndicator.get(indicator.id) || [];
      const current = student.indicators[indicator.id] || emptyIndicatorScore(indicator.maxScore);
      if (related.length === 0) {
        if ((current.manualK || 0) !== 0 || (current.manualPScore || 0) !== 0) {
          const next = { ...current, manualK: 0, manualPScore: 0, updatedAt: Date.now() };
          next.k = next.teacherK !== undefined ? next.teacherK : (next.webK || 0);
          next.pScore = next.teacherPScore !== undefined ? next.teacherPScore : (next.webPScore || 0);
          next.p = skillFromPracticeScore(next.pScore);
          next.practiceLevel = getPracticeLevel(next.pScore);
          next.practicePassed = next.pScore >= PRACTICE_PASS_SCORE;
          student.indicators[indicator.id] = next;
          indicatorsUpdated += 1;
          changedForStudent = true;
        }
        return;
      }

      let next: IndicatorScore = { ...current, maxK: indicator.maxScore };
      let changedForIndicator = false;

      (['k', 'p'] as AssessmentCategory[]).forEach((category) => {
        const categoryAssessments = related.filter((a) => a.category === category);
        let earned = 0;
        let max = 0;

        categoryAssessments.forEach((assessment) => {
          const raw = scores[assessment.id]?.[student.studentCode];
          if (raw === undefined || raw === null) return;
          earned += clampManualScore(raw, assessment.maxScore);
          max += assessment.maxScore;
        });

        if (max <= 0) {
          if (category === 'k' && (next.manualK || 0) !== 0) {
            next = {
              ...next,
              manualK: 0,
              k: next.teacherK !== undefined ? next.teacherK : (next.webK || 0),
            };
            changedForIndicator = true;
          }
          if (category === 'p' && (next.manualPScore || 0) !== 0) {
            const pScore = next.teacherPScore !== undefined ? next.teacherPScore : (next.webPScore || 0);
            next = {
              ...next,
              manualPScore: 0,
              pScore,
              p: skillFromPracticeScore(pScore),
              practiceLevel: getPracticeLevel(pScore),
              practicePassed: pScore >= PRACTICE_PASS_SCORE,
              pAssessed: pScore > 0 || next.teacherPScore !== undefined || Boolean(next.webPScore),
            };
            changedForIndicator = true;
          }
          return;
        }
        if (category === 'k') {
          const earnedRatio = Math.min(1, earned / max);
          const newK = Math.round(earnedRatio * indicator.maxScore * 10) / 10;
          const legacyTeacherK = next.teacherKUpdatedAt === undefined
            && next.webK === undefined
            && next.manualK === undefined
            && next.teacherK === undefined
            && next.k > 0
            ? next.k
            : undefined;
          const teacherK = next.teacherK !== undefined ? next.teacherK : legacyTeacherK;
          next = {
            ...next,
            teacherK,
            manualK: newK,
            k: teacherK !== undefined
              ? teacherK
              : Math.min(indicator.maxScore, (next.webK || 0) + newK),
            maxK: indicator.maxScore,
          };
        } else {
          const earnedRatio = Math.min(1, earned / max);
          const manualPScore = Math.round(earnedRatio * PRACTICE_MAX_SCORE * 10) / 10;
          const legacyPScore = next.webPScore === undefined
            && next.manualPScore === undefined
            && next.teacherPScore === undefined
            && next.pAssessed
            ? (next.p === 'ดี' ? 30 : next.p === 'ปานกลาง' ? 20 : 15)
            : undefined;
          const teacherPScore = next.teacherPScore !== undefined ? next.teacherPScore : legacyPScore;
          const pScore = teacherPScore !== undefined
            ? teacherPScore
            : Math.min(PRACTICE_MAX_SCORE, (next.webPScore || 0) + manualPScore);
          next = {
            ...next,
            teacherPScore,
            manualPScore,
            pScore,
            p: skillFromPracticeScore(pScore),
            practiceLevel: getPracticeLevel(pScore),
            practicePassed: pScore >= PRACTICE_PASS_SCORE,
            pAssessed: true,
          };
        }
        changedForIndicator = true;
      });

      if (changedForIndicator) {
        const titles = related.map((a) => `${a.category.toUpperCase()}: ${a.title}`).join(', ');
        student.indicators[indicator.id] = {
          ...next,
          note: `คำนวณจากงาน/ใบงานนอกเว็บ: ${titles}`,
          updatedAt: Date.now(),
        };
        indicatorsUpdated += 1;
        changedForStudent = true;
      }
    });

    if (changedForStudent) {
      student.updatedAt = Date.now();
      studentsUpdated += 1;
    }
  });

  if (studentsUpdated > 0) {
    cacheGradesLocally(classroom, grades, subject);
    if (firebaseAvailable()) void mergeClassroomGradesToFirebase(classroom, grades, subject, 'manual')
      .catch((error) => console.warn('manual grade upsert failed', error));
  }
  return { studentsUpdated, indicatorsUpdated, assessmentsUsed: assessments.length };
};

export const applyPostLessonAssessmentToGrades = (
  assessment: PostLessonAssessmentLike,
  session?: PostLessonSessionLike | null,
  options: { includeDrafts?: boolean } = {},
): ReturnType<typeof applyPostLessonAssessmentsToGradeRows>['summary'] & { subject: Subject; locked?: boolean } => {
  const subject = (session?.subject || subjectFromClassroom(assessment.classroom)) as Subject;
  if (loadGradebookWorkflow(assessment.classroom, subject).state === 'finalized') {
    return {
      assessmentsRead: 1,
      assessmentsUsed: 0,
      skippedDrafts: 0,
      skippedArchived: 0,
      skippedNonPostLesson: 0,
      skippedWithoutSession: 0,
      skippedWithoutIndicators: 0,
      studentsUpdated: 0,
      indicatorsUpdated: 0,
      entriesUsed: 0,
      subject,
      locked: true,
    };
  }
  const grades = loadGrades(assessment.classroom, subject);
  const result = applyPostLessonAssessmentsToGradeRows({
    grades,
    indicators: getIndicators(assessment.classroom, subject),
    sessions: session ? [session] : [],
    assessments: [assessment],
    options,
  });

  if (result.summary.studentsUpdated > 0) {
    cacheGradesLocally(assessment.classroom, result.grades as StudentGrade[], subject);
    if (firebaseAvailable()) void mergeClassroomGradesToFirebase(assessment.classroom, result.grades as StudentGrade[], subject)
      .catch((error) => console.warn('post-lesson grade upsert failed', error));
  }
  return { ...result.summary, subject };
};

// ---------- Initialization (จาก roster 2569) ----------

import { loadRoster } from './rosterService';

/** สร้างหรืออัปเดตรายการคะแนนทั้งห้อง จากรายชื่อปัจจุบัน */
/**
 * Seed P + A เริ่มต้นสำหรับ "บท 1" (unit 1) ของทุกห้อง/ทุกวิชา
 * - P = ปานกลาง (ค่ามาตรฐานเริ่มต้น)
 * - A = true (ผ่าน)
 * จะไม่แก้ค่าที่ครูตั้งเองมาแล้ว (เช็คว่า P/A เคยถูกเซ็ตหรือไม่)
 */
export const seedUnit1ScoresForAllClasses = (
  defaultP: Skill = 'ปานกลาง',
  defaultA: boolean = true
): { classroom: string; subject: Subject; students: number; indicators: number }[] => {
  const result: { classroom: string; subject: Subject; students: number; indicators: number }[] = [];

  allClassrooms2569.forEach((classroom) => {
    const subjects = getSubjectsForClassroom(classroom);
    const primaryGradeIds = new Set(classroomToGradeIds(classroom));
    subjects.forEach((subj) => {
      // initClassroom จะสร้างข้อมูลจาก roster ถ้ายังไม่มี
      let grades = loadGrades(classroom, subj.id);
      if (grades.length === 0) {
        grades = initClassroom(classroom, subj.id);
      }
      const indicators = getIndicators(classroom, subj.id);
      // หา indicator ที่อยู่ใน unit 1 ของ "วิชาหลัก" (ไม่นับ AI bonus ที่อาจมี unitNo=1)
      const unit1Indicators = indicators.filter((ind) => {
        const units = findUnitsForIndicator(ind.id);
        return units.some((u) => u.unitNo === 1 && primaryGradeIds.has(u.gradeId));
      });
      if (unit1Indicators.length === 0) return;

      grades.forEach((g) => {
        unit1Indicators.forEach((ind) => {
          const existing = g.indicators[ind.id] || emptyIndicatorScore(ind.maxScore);
          // ต้องตั้ง pAssessed/aAssessed = true ด้วย ไม่งั้น computeBreakdown จะคิด P/A เป็น 0
          g.indicators[ind.id] = {
            ...existing,
            p: defaultP,
            a: defaultA,
            pAssessed: true,
            aAssessed: true,
            updatedAt: Date.now(),
          };
        });
        g.updatedAt = Date.now();
      });
      cacheGradesLocally(classroom, grades, subj.id);
      if (firebaseAvailable()) void mergeClassroomGradesToFirebase(classroom, grades, subj.id)
        .catch((error) => console.warn('seed grade upsert failed', error));
      result.push({
        classroom,
        subject: subj.id,
        students: grades.length,
        indicators: unit1Indicators.length,
      });
    });
  });

  return result;
};

export const initClassroom = (
  classroom: string,
  subject: Subject = 'main',
  options: { syncCloud?: boolean } = {},
): StudentGrade[] => {
  const roster = loadRoster(classroom);
  const existing = loadGrades(classroom, subject);
  const existingMap = new Map(existing.map((s) => [s.studentCode, s]));
  const indicators = getIndicators(classroom, subject);

  const result: StudentGrade[] = roster.map((s) => {
    const prev = existingMap.get(s.studentCode);
    if (prev) {
      return { ...prev, name: s.name, emoji: s.emoji, studentNo: s.no };
    }
    const indicatorScores: Record<string, IndicatorScore> = {};
    indicators.forEach((ind) => {
      indicatorScores[ind.id] = emptyIndicatorScore(ind.maxScore);
    });
    return {
      studentCode: s.studentCode,
      classroom,
      studentNo: s.no,
      name: s.name,
      emoji: s.emoji,
      indicators: indicatorScores,
      updatedAt: Date.now(),
    };
  });
  if (options.syncCloud === false) {
    cacheGradesLocally(classroom, result, subject);
  } else {
    saveGrades(classroom, result, subject);
  }
  return result;
};

/**
 * ข้อมูลคะแนนตั้งต้นของ ป.1 จากฐานข้อมูลจริงบนระบบ Vercel Production
 * ตรงตามผลการเรียนจริงของนักเรียนทั้ง 11 คน (เลขที่ 1-11)
 */
export const getProductionBaselineGradesP1 = (): StudentGrade[] => {
  const roster = loadRoster('ป.1');
  const indicators = getIndicators('ป.1', 'main');
  const ind1 = indicators[0]?.id || 'ind-1';
  const ind2 = indicators[1]?.id || 'ind-2';
  const ind3 = indicators[2]?.id || 'ind-3';
  const ind4 = indicators[3]?.id || 'ind-4';
  const ind5 = indicators[4]?.id || 'ind-5';

  const realP1Data: Record<number, {
    ind1: { k: number; p: PracticeLevel; pScore: number; a: boolean; aScore: number };
    ind2: { k: number; p: PracticeLevel; pScore: number; a: boolean; aScore: number };
    ind3: { k: number; p: PracticeLevel; pScore: number; a: boolean; aScore: number };
    ind4: { k: number; p: PracticeLevel; pScore: number; a: boolean; aScore: number };
    ind5: { k: number; p: PracticeLevel; pScore: number; a: boolean; aScore: number };
  }> = {
    1: {
      ind1: { k: 15, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind2: { k: 12, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    2: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 12, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    3: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 5 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    4: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    5: {
      ind1: { k: 15, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    6: {
      ind1: { k: 15, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    7: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    8: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 12, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    9: {
      ind1: { k: 15, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 12, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    10: {
      ind1: { k: 12, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind2: { k: 8, p: 'ดี', pScore: 20, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
    11: {
      ind1: { k: 15, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind2: { k: 12, p: 'ดีมาก', pScore: 30, a: true, aScore: 10 },
      ind3: { k: 0, p: 'ปรับปรุง', pScore: 0, a: true, aScore: 6 },
      ind4: { k: 15, p: 'ดีมาก', pScore: 30, a: false, aScore: 0 },
      ind5: { k: 0, p: 'ปรับปรุง', pScore: 0, a: false, aScore: 0 },
    },
  };

  return roster.map((s) => {
    const data = realP1Data[s.no];
    const indScores: Record<string, IndicatorScore> = {};

    [
      { id: ind1, val: data?.ind1 },
      { id: ind2, val: data?.ind2 },
      { id: ind3, val: data?.ind3 },
      { id: ind4, val: data?.ind4 },
      { id: ind5, val: data?.ind5 },
    ].forEach((item, idx) => {
      const indDef = indicators[idx];
      const maxK = indDef?.maxScore || 15;
      if (item.val) {
        indScores[item.id] = {
          k: item.val.k,
          maxK,
          webK: item.val.k,
          teacherK: item.val.k,
          pScore: item.val.pScore,
          webPScore: item.val.pScore,
          practiceLevel: item.val.p,
          practicePassed: item.val.pScore >= 12,
          p: item.val.p === 'ดีมาก' ? 'ดี' : item.val.p === 'ดี' ? 'ปานกลาง' : 'พอใช้',
          pAssessed: item.val.pScore > 0,
          a: item.val.a,
          aScore: item.val.aScore,
          webAScore: item.val.aScore,
          aAssessed: item.val.aScore > 0,
          aEvidence: {
            inClassDays: item.val.aScore >= 10 ? 8 : 4,
            activeDays: 6,
            practiceCount: 4,
            quizAttempts: 2,
            completedUnits: 1,
          },
          updatedAt: Date.now(),
        };
      } else {
        indScores[item.id] = emptyIndicatorScore(maxK);
      }
    });

    return {
      studentCode: s.studentCode,
      classroom: 'ป.1',
      studentNo: s.no,
      name: s.name,
      emoji: s.emoji || '👤',
      indicators: indScores,
      finalExam: undefined,
      midtermExam: undefined,
      updatedAt: Date.now(),
    };
  });
};

export const restoreRealP1Grades = (): StudentGrade[] => {
  const result = getProductionBaselineGradesP1();
  saveGrades('ป.1', result, 'main');
  return result;
};

// ---------- Calculations (เกรด/คะแนนรวม) ----------

// ===== โครงสร้างคะแนนมาตรฐานไทย — แบ่งตามตัวชี้วัด =====
// คะแนนรวม 100 = คะแนนเก็บ 70 + สอบ 30
// คะแนนเก็บ 70 หารเท่าๆ กันให้ทุกตัวชี้วัด (เช่น 5 ตัวชี้วัด = 14 คะแนน/ตัว)
// ในแต่ละตัวชี้วัดแบ่งเป็น K (60%) + P (25%) + A (15%)
export const SCORE_WEIGHT = {
  COLLECTED: 70,     // คะแนนเก็บรวม
  EXAM: 30,          // คะแนนสอบ
  TOTAL: 100,
  // สัดส่วนใน "ตัวชี้วัดแต่ละตัว"
  K_RATIO: 0.60,     // K = 60% ของน้ำหนักตัวชี้วัด
  P_RATIO: 0.25,     // P = 25%
  A_RATIO: 0.15,     // A = 15%
};

const P_POINTS: Record<Skill, number> = { 'พอใช้': 1, 'ปานกลาง': 2, 'ดี': 3 };

/** คะแนนของตัวชี้วัดเดี่ยว */
export interface IndicatorContribution {
  indicatorId: string;
  code: string;
  weight: number;     // คะแนนเต็มของตัวชี้วัดนี้ (เช่น 14)
  kMax: number;       // คะแนนเต็ม K = weight × 60%
  pMax: number;       // คะแนนเต็ม P = weight × 25%
  aMax: number;       // คะแนนเต็ม A = weight × 15%
  k: number;          // คะแนน K ที่ได้
  p: number;          // คะแนน P ที่ได้
  a: number;          // คะแนน A ที่ได้
  total: number;      // K + P + A ของตัวชี้วัดนี้
}

/** คำนวณคะแนนแยกตามตัวชี้วัด — รวม 100 เต็ม */
export interface ScoreBreakdown {
  contributions: IndicatorContribution[]; // แยกตามตัวชี้วัด
  k: number;          // K รวม (จากทุกตัวชี้วัด)
  p: number;          // P รวม
  a: number;          // A รวม
  collected: number;  // คะแนนเก็บรวม (จาก 70)
  midterm: number;
  final: number;
  exam: number;       // คะแนนสอบรวม (จาก 30)
  total: number;      // รวมทั้งหมด (จาก 100)
}

const roundScore = (n: number) => Math.round(n * 100) / 100;

export const computeBreakdown = (
  g: StudentGrade,
  classroom: string,
  subject: Subject = 'main'
): ScoreBreakdown => {
  const indicators = getIndicators(classroom, subject);
  const SCORE_WEIGHT = getGradingPolicy(classroom);
  const exam = examMaxScores(classroom);

  if (indicators.length === 0) {
    return { contributions: [], k: 0, p: 0, a: 0, collected: 0, midterm: 0, final: 0, exam: 0, total: 0 };
  }

  // คะแนนต่อตัวชี้วัด = 70 / จำนวนตัวชี้วัด
  const weightPer = SCORE_WEIGHT.COLLECTED / indicators.length;
  const kMaxPer = weightPer * SCORE_WEIGHT.K_RATIO;
  const pMaxPer = weightPer * SCORE_WEIGHT.P_RATIO;
  const aMaxPer = weightPer * SCORE_WEIGHT.A_RATIO;

  const contributions: IndicatorContribution[] = indicators.map((ind) => {
    const s = g.indicators[ind.id] || emptyIndicatorScore(ind.maxScore);
    // K: สัดส่วนคะแนน K × kMaxPer
    const kRatio = ind.maxScore > 0 ? Math.min(1, s.k / ind.maxScore) : 0;
    const kVal = kRatio * kMaxPer;
    // P/A ยังไม่คิดคะแนนจนกว่าจะมีการประเมินจริงจากครูหรือจากระบบ
    const pRatio = s.pAssessed && s.practicePassed !== false ? P_POINTS[s.p] / 3 : 0;
    const pVal = pRatio * pMaxPer;
    const aVal = (s.aAssessed && s.a ? 1 : 0) * aMaxPer;

    return {
      indicatorId: ind.id,
      code: ind.code,
      weight: weightPer,
      kMax: kMaxPer,
      pMax: pMaxPer,
      aMax: aMaxPer,
      k: kVal,
      p: pVal,
      a: aVal,
      total: kVal + pVal + aVal,
    };
  });

  const totalK = contributions.reduce((s, c) => s + c.k, 0);
  const totalP = contributions.reduce((s, c) => s + c.p, 0);
  const totalA = contributions.reduce((s, c) => s + c.a, 0);
  const collected = totalK + totalP + totalA;

  const midterm = Math.max(0, Math.min(Number.isFinite(g.midtermExam) ? Number(g.midtermExam) : 0, exam.midterm));
  const final = getFinalExamScore(g, classroom) ?? 0;
  const examTotal = midterm + final;

  return {
    contributions,
    k: roundScore(totalK),
    p: roundScore(totalP),
    a: roundScore(totalA),
    collected: roundScore(collected),
    midterm,
    final,
    exam: examTotal,
    total: roundScore(collected + examTotal),
  };
};

export const computeTotal = (
  g: StudentGrade,
  classroom?: string,
  subject: Subject = 'main'
): number => {
  if (!classroom) {
    // legacy fallback (ไม่ส่ง classroom): รวม K + สอบ
    return (
      Object.values(g.indicators).reduce((sum, s) => sum + (s.k || 0), 0)
      + (g.midtermExam || 0) + (g.finalExam || 0)
    );
  }
  return computeBreakdown(g, classroom, subject).total;
};

/** คะแนนเต็ม = 100 เสมอ (มาตรฐานไทย) */
export const computeMaxTotal = (classroom?: string): number => {
  return classroom ? getGradingPolicy(classroom).TOTAL : SCORE_WEIGHT.TOTAL;
};

/** เกรดตามเกณฑ์ไทย: 80=4, 75=3.5, 70=3, 65=2.5, 60=2, 55=1.5, 50=1, <50=0 */
export const computeGrade = (g: StudentGrade, classroom: string, subject: Subject = 'main'): string => {
  const total = computeTotal(g, classroom, subject);
  if (getGradingPolicy(classroom).annualGrade) return 'รอผลทั้งปี';
  if (!Number.isFinite(g.midtermExam) || !Number.isFinite(g.finalExam) || getIndicators(classroom, subject).some(ind => {
    const score = g.indicators[ind.id];
    return !score || !score.pAssessed || !score.aAssessed || !(score.k > 0 || score.teacherK !== undefined || score.webK !== undefined || score.manualK !== undefined);
  })) return 'คะแนนยังไม่ครบ';
  const pct = total / getGradingPolicy(classroom).TOTAL * 100;
  if (pct >= 80) return '4';
  if (pct >= 75) return '3.5';
  if (pct >= 70) return '3';
  if (pct >= 65) return '2.5';
  if (pct >= 60) return '2';
  if (pct >= 55) return '1.5';
  if (pct >= 50) return '1';
  return '0';
};

// ---------- Firebase sync (best-effort) ----------

const firebaseAvailable = (): boolean => {
  try { return !!db && !!import.meta.env.VITE_FIREBASE_PROJECT_ID; } catch { return false; }
};

const syncClassroomToFirebase = async (
  classroom: string, grades: StudentGrade[], subject: Subject = 'main'
) => {
  if (!firebaseAvailable()) return;
  try {
    const period = getActiveGradingPeriod();
    const docId = gradeDocumentId(classroom, subject);
    const ref = doc(db, 'grades', docId);
    await setDoc(
      ref,
      cleanForFirestore({ classroom, subject, academicYear: period.academicYear, term: period.term, students: grades, updatedAt: Date.now() }),
      { merge: true },
    );
  } catch (e) {
    console.debug('grade sync skipped', e);
  }
};

export const fetchClassroomFromFirebase = async (
  classroom: string, subject: Subject = 'main'
): Promise<StudentGrade[] | null> => {
  if (!firebaseAvailable()) {
    return null;
  }
  try {
    const period = getActiveGradingPeriod();
    const docId = gradeDocumentId(classroom, subject, period);
    let snap = await getDoc(doc(db, 'grades', docId));
    if (!snap.exists() && isLegacyDefaultPeriod(period)) {
      snap = await getDoc(doc(db, 'grades', legacyGradeDocumentId(classroom, subject)));
    }
    if (snap.exists()) {
      const data = snap.data() as {
        students?: StudentGrade[];
        manualAssessments?: ManualAssessment[];
        manualAssessmentScores?: ManualAssessmentScores;
      } | undefined;
      if (data?.manualAssessments) {
        try {
          localStorage.setItem(
            assessmentKey(classroom, subject, period),
            JSON.stringify(data.manualAssessments),
          );
        } catch (storageErr) {
          console.warn('cache manualAssessments failed', storageErr);
        }
      }
      if (data?.manualAssessmentScores) {
        try {
          localStorage.setItem(
            assessmentScoreKey(classroom, subject, period),
            JSON.stringify(data.manualAssessmentScores),
          );
        } catch (storageErr) {
          console.warn('cache manualAssessmentScores failed', storageErr);
        }
      }

      const remoteStudents = data?.students;
      if (!remoteStudents) return null;

      // Reconcile with official roster 2569 so newly added students are never omitted
      const officialStudents = loadRoster(classroom);
      if (!officialStudents || officialStudents.length === 0) {
        return remoteStudents;
      }

      const indicatorsDef = getIndicators(classroom, subject);
      const officialByCode = new Map(officialStudents.map((s) => [s.studentCode, s]));

      const mergedList: StudentGrade[] = remoteStudents.map((r) => {
        const official = officialByCode.get(r.studentCode);
        if (official) {
          return {
            ...r,
            name: official.name,
            studentNo: official.no,
            emoji: official.emoji || r.emoji || '👤',
          };
        }
        return r;
      });

      officialStudents.forEach((info) => {
        const exists = mergedList.some(
          (r) => r.studentCode === info.studentCode
        );
        if (!exists) {
          const indicators: Record<string, IndicatorScore> = {};
          indicatorsDef.forEach((ind) => {
            indicators[ind.id] = emptyIndicatorScore(ind.maxScore);
          });
          mergedList.push({
            studentCode: info.studentCode,
            classroom,
            studentNo: info.no,
            name: info.name,
            emoji: info.emoji || '👤',
            indicators,
            updatedAt: Date.now(),
          });
        }
      });

      mergedList.sort((a, b) => (a.studentNo || 0) - (b.studentNo || 0));
      return mergedList;
    }
  } catch (e) {
    console.debug('grade fetch failed', e);
  }
  return null;
};

const skillRank: Record<Skill, number> = { 'พอใช้': 1, 'ปานกลาง': 2, 'ดี': 3 };

/** Explicit field edits, including clears, survive activity syncs and JSON serialization. */
const pickTeacherEdit = <T,>(
  remoteValue: T | undefined, remoteRevision: number | undefined,
  incomingValue: T | undefined, incomingRevision: number | undefined,
  legacyValue: T | undefined,
): T | undefined => {
  if (remoteRevision === undefined && incomingRevision === undefined) return legacyValue;
  return (incomingRevision ?? -1) >= (remoteRevision ?? -1) ? incomingValue : remoteValue;
};

/**
 * รวมข้อมูลระดับนักเรียน (คะแนนสอบและหมายเหตุ)
 *
 * เดิมเขียนว่า remote?.midtermExam ?? incoming.midtermExam ซึ่งแปลว่า
 * "ถ้าเคยมีค่าอยู่แล้วให้ใช้ค่าเดิมเสมอ" ครูจึงแก้คะแนนสอบที่กรอกไปแล้วไม่ได้เลย
 * ตอนนี้ยึดค่าที่ใหม่กว่า แต่ยังกันไม่ให้การ sync ที่ไม่ได้ส่งคะแนนสอบมาไปล้างของเดิม
 */
export const mergeStudentGradeForTest = (
  remote: StudentGrade | undefined,
  incoming: StudentGrade,
): StudentGrade => {
  if (!remote) return { ...incoming };
  const incomingIsNewer = (incoming.updatedAt || 0) >= (remote.updatedAt || 0);
  const pick = <T,>(a: T | undefined, b: T | undefined): T | undefined => {
    const [newer, older] = incomingIsNewer ? [a, b] : [b, a];
    return newer !== undefined ? newer : older;
  };
  return {
    ...remote,
    ...incoming,
    midtermExam: pickTeacherEdit(remote.midtermExam, remote.midtermExamUpdatedAt, incoming.midtermExam, incoming.midtermExamUpdatedAt, pick(incoming.midtermExam, remote.midtermExam)),
    finalExam: pickTeacherEdit(remote.finalExam, remote.finalExamUpdatedAt, incoming.finalExam, incoming.finalExamUpdatedAt, pick(incoming.finalExam, remote.finalExam)),
    midtermExamUpdatedAt: Math.max(remote.midtermExamUpdatedAt ?? 0, incoming.midtermExamUpdatedAt ?? 0) || undefined,
    finalExamUpdatedAt: Math.max(remote.finalExamUpdatedAt ?? 0, incoming.finalExamUpdatedAt ?? 0) || undefined,
    finalExamMax: pickTeacherEdit(remote.finalExamMax, remote.finalExamUpdatedAt, incoming.finalExamMax, incoming.finalExamUpdatedAt, pick(incoming.finalExam !== undefined ? incoming.finalExamMax ?? 30 : undefined, remote.finalExam !== undefined ? remote.finalExamMax ?? 30 : undefined)),
    comment: pick(incoming.comment, remote.comment),
    indicators: incoming.indicators,
    updatedAt: Math.max(remote.updatedAt || 0, incoming.updatedAt || 0),
  };
};

/** รวมข้อมูลนักเรียนจาก Firebase เข้ากับข้อมูลในเครื่อง โดยรักษาคะแนนที่ครูกรอกล่าสุดไว้ */
export const mergeRemoteWithLocalGrades = (
  remote: StudentGrade[],
  local: StudentGrade[],
): StudentGrade[] => {
  if (!local || local.length === 0) return remote;
  if (!remote || remote.length === 0) return local;
  const localByCode = new Map(local.map((s) => [s.studentCode, s]));
  const merged = remote.map((remoteStudent) => {
    const localStudent = localByCode.get(remoteStudent.studentCode);
    if (!localStudent) return remoteStudent;
    const mergedIndicators: Record<string, IndicatorScore> = {
      ...(remoteStudent.indicators || {}),
    };
    Object.entries(localStudent.indicators || {}).forEach(([indId, localScore]) => {
      mergedIndicators[indId] = mergeIndicatorForStudent(
        mergedIndicators[indId],
        localScore,
      );
    });
    return mergeStudentGradeForTest(remoteStudent, {
      ...localStudent,
      indicators: mergedIndicators,
    });
  });
  const remoteCodes = new Set(remote.map((student) => student.studentCode));
  return [...merged, ...local.filter((student) => !remoteCodes.has(student.studentCode))]
    .sort((a, b) => a.studentNo - b.studentNo);
};

/**
 * รวมคะแนนของตัวชี้วัดเดียวระหว่างค่าที่อยู่บน Firebase กับค่าที่กำลังจะเขียน
 *
 * เดิมใช้ Math.max กับ "ทุกช่อง" ทำให้คะแนนขึ้นได้อย่างเดียว ลดไม่ได้
 * ครูที่แก้ K จาก 15 เป็น 12 จะโดนระบบเอา 15 กลับมาทุกครั้งที่ sync
 * (อาการที่ครูเจอคือ "ขึ้นเลขค้าง 15" และ "กด F5 แล้วข้อมูลหาย")
 *
 * แยกการปฏิบัติเป็นสองกลุ่ม:
 *   - ช่องที่ครูกรอกเอง (teacherK, teacherPScore, teacherA, manualK, manualPScore)
 *     ยึดค่าที่ใหม่กว่าตาม updatedAt ครูจึงลดหรือลบคะแนนได้
 *   - ช่องที่ระบบคิดจากกิจกรรมนักเรียน (webK, webPScore, webAScore)
 *     ยังใช้ค่าที่มากที่สุด เพราะเป็น "ผลงานที่ดีที่สุดที่เคยทำได้"
 */
const mergeIndicatorForStudent = (
  remote: IndicatorScore | undefined,
  incoming: IndicatorScore,
): IndicatorScore => {
  if (!remote) return incoming;
  // ค่าที่ครูกรอกเองยึด "อันที่ใหม่กว่า" เพื่อให้ลดหรือลบคะแนนได้จริง
  const incomingIsNewer = (incoming.updatedAt || 0) >= (remote.updatedAt || 0);
  const newer = incomingIsNewer ? incoming : remote;
  const older = incomingIsNewer ? remote : incoming;
  const byRecency = <T,>(get: (s: IndicatorScore) => T | undefined): T | undefined => (
    get(newer) !== undefined ? get(newer) : get(older)
  );

  const p = skillRank[incoming.p] >= skillRank[remote.p] ? incoming.p : remote.p;
  // คะแนนอัตโนมัติจากกิจกรรมนักเรียนยังใช้ค่าที่ดีที่สุด เพราะเป็นผลงานที่เคยทำได้จริง
  const webPScore = Math.max(remote.webPScore || 0, incoming.webPScore || 0);
  const manualPScore = byRecency((s) => s.manualPScore) || 0;
  const teacherPScore = byRecency((s) => s.teacherPScore);
  const pScore = teacherPScore !== undefined
    ? teacherPScore
    : Math.min(PRACTICE_MAX_SCORE, webPScore + manualPScore);
  const webK = Math.max(remote.webK || 0, incoming.webK || 0);
  const manualK = byRecency((s) => s.manualK) || 0;
  const teacherK = pickTeacherEdit(remote.teacherK, remote.teacherKUpdatedAt, incoming.teacherK, incoming.teacherKUpdatedAt, byRecency((s) => s.teacherK));
  const maxK = Math.max(remote.maxK || 0, incoming.maxK || 0, 15);
  const teacherA = byRecency((s) => s.teacherA);
  const webAScore = Math.max(remote.webAScore || 0, incoming.webAScore || 0);
  const aScore = teacherA === undefined
    ? webAScore
    : teacherA ? ATTITUDE_MAX_SCORE : 0;
  return {
    ...remote,
    ...incoming,
    k: teacherK !== undefined ? teacherK : Math.min(maxK, webK + manualK),
    webK,
    manualK,
    teacherK,
    teacherKUpdatedAt: Math.max(remote.teacherKUpdatedAt ?? 0, incoming.teacherKUpdatedAt ?? 0) || undefined,
    maxK,
    webPScore,
    manualPScore,
    teacherPScore,
    pScore,
    practiceCriteria: incoming.practiceCriteria || remote.practiceCriteria,
    practiceLevel: getPracticeLevel(pScore),
    practicePassed: pScore > 0 ? pScore >= PRACTICE_PASS_SCORE : (remote.practicePassed ?? incoming.practicePassed),
    p: pScore > 0 ? skillFromPracticeScore(pScore) : p,
    teacherA,
    webAScore,
    aScore,
    aEvidence: incoming.aEvidence || remote.aEvidence,
    a: teacherA ?? (aScore >= 6),
    pAssessed: Boolean(remote.pAssessed || incoming.pAssessed),
    aAssessed: Boolean(remote.aAssessed || incoming.aAssessed),
    updatedAt: Math.max(remote.updatedAt || 0, incoming.updatedAt || 0),
  };
};

/** export ไว้ให้เทสต์เรียก — เป็นตรรกะที่เคยทำให้คะแนนครูหาย จึงต้องมีเทสต์คุมถาวร */
export const mergeIndicatorForTest = mergeIndicatorForStudent;

const mergeManualIndicatorForStudent = (
  remote: IndicatorScore | undefined,
  incoming: IndicatorScore,
): IndicatorScore => {
  if (!remote) return incoming;
  const incomingIsNewer = (incoming.updatedAt || 0) >= (remote.updatedAt || 0);
  const newer = incomingIsNewer ? incoming : remote;
  const older = incomingIsNewer ? remote : incoming;
  const byRecency = <T,>(get: (s: IndicatorScore) => T | undefined): T | undefined => (
    get(newer) !== undefined ? get(newer) : get(older)
  );
  const maxK = Math.max(remote.maxK || 0, incoming.maxK || 0, 15);
  const webK = Math.max(remote.webK || 0, incoming.webK || 0);
  const manualK = incoming.manualK ?? remote.manualK ?? 0;
  const teacherK = pickTeacherEdit(
    remote.teacherK,
    remote.teacherKUpdatedAt,
    incoming.teacherK,
    incoming.teacherKUpdatedAt,
    byRecency((s) => s.teacherK),
  );
  const webPScore = Math.max(remote.webPScore || 0, incoming.webPScore || 0);
  const manualPScore = incoming.manualPScore ?? remote.manualPScore ?? 0;
  const teacherPScore = byRecency((s) => s.teacherPScore);
  const pScore = teacherPScore !== undefined
    ? teacherPScore
    : Math.min(PRACTICE_MAX_SCORE, webPScore + manualPScore);
  const teacherA = byRecency((s) => s.teacherA);
  const webAScore = Math.max(remote.webAScore || 0, incoming.webAScore || 0);
  const aScore = teacherA === undefined
    ? webAScore
    : teacherA ? ATTITUDE_MAX_SCORE : 0;
  return {
    ...remote,
    ...incoming,
    k: teacherK !== undefined ? teacherK : Math.min(maxK, webK + manualK),
    webK,
    manualK,
    teacherK,
    teacherKUpdatedAt: Math.max(remote.teacherKUpdatedAt ?? 0, incoming.teacherKUpdatedAt ?? 0) || undefined,
    maxK,
    webPScore,
    manualPScore,
    teacherPScore,
    pScore,
    practiceCriteria: incoming.practiceCriteria || remote.practiceCriteria,
    p: skillFromPracticeScore(pScore),
    practiceLevel: getPracticeLevel(pScore),
    practicePassed: pScore >= PRACTICE_PASS_SCORE,
    pAssessed: Boolean(remote.pAssessed || incoming.pAssessed),
    teacherA,
    webAScore,
    aScore,
    aEvidence: incoming.aEvidence || remote.aEvidence,
    a: teacherA ?? (aScore >= 6),
    aAssessed: Boolean(remote.aAssessed || incoming.aAssessed),
    note: incoming.note ?? remote.note,
    updatedAt: Math.max(remote.updatedAt || 0, incoming.updatedAt || 0, Date.now()),
  };
};

export const mergeManualIndicatorForTest = mergeManualIndicatorForStudent;

type ClassroomMergeSource = 'progress' | 'manual';

const mergeClassroomGradesToFirebase = async (
  classroom: string,
  incomingGrades: StudentGrade[],
  subject: Subject = 'main',
  source: ClassroomMergeSource = 'progress',
  period: GradingPeriod = getActiveGradingPeriod(),
): Promise<void> => {
  if (!firebaseAvailable()) throw new Error('Firebase is not configured');
  const ref = doc(db, 'grades', gradeDocumentId(classroom, subject, period));

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    const remoteGrades = snap.exists()
      ? [...((snap.data().students as StudentGrade[] | undefined) || [])]
      : [];

    incomingGrades.forEach((incoming) => {
      let index = remoteGrades.findIndex((student) => (
        student.studentCode === incoming.studentCode
      ));
      const remote = index >= 0 ? remoteGrades[index] : undefined;
      const indicators: Record<string, IndicatorScore> = { ...(remote?.indicators || {}) };
      Object.entries(incoming.indicators || {}).forEach(([indicatorId, score]) => {
        indicators[indicatorId] = source === 'manual'
          ? mergeManualIndicatorForStudent(indicators[indicatorId], score)
          : mergeIndicatorForStudent(indicators[indicatorId], score);
      });
      const merged: StudentGrade = {
        ...mergeStudentGradeForTest(remote, { ...incoming, indicators }),
        updatedAt: Date.now(),
      };
      if (index < 0) {
        index = remoteGrades.length;
        remoteGrades.push(merged);
      } else {
        remoteGrades[index] = merged;
      }
    });

    transaction.set(ref, cleanForFirestore({
      classroom,
      subject,
      academicYear: period.academicYear,
      term: period.term,
      students: remoteGrades,
      updatedAt: Date.now(),
    }), { merge: true });
  });
};

type TeacherGradePatch = {
  indicatorId?: string;
  indicatorScore?: IndicatorScore;
  midtermExam?: number | null;
  finalExam?: number | null;
};

type QueuedTeacherPatch = { classroom: string; student: StudentGrade; subject: Subject; period: GradingPeriod; patch: TeacherGradePatch };
let teacherSaveQueue: PersistentSaveQueue<QueuedTeacherPatch> | undefined;
let teacherQueueStorage: Storage | undefined;
const getTeacherSaveQueue = () => {
  if (!teacherSaveQueue || teacherQueueStorage !== localStorage) {
    teacherQueueStorage = localStorage;
    teacherSaveQueue = new PersistentSaveQueue(localStorage, 'krujames_teacher_grade_outbox_v1',
      ({ classroom, student, subject, period, patch }) => sendTeacherGradePatch(classroom, student, subject, period, patch));
  }
  return teacherSaveQueue;
};
export const getGradeSaveStatus = (classroom: string, subject: Subject) => getTeacherSaveQueue().status(`${gradingPeriodKey()}_${classroom}_${subject}`);
export const subscribeGradeSaveStatus = (listener: () => void) => getTeacherSaveQueue().subscribe(listener);
export const retryGradeSaves = () => getTeacherSaveQueue().retry();
const patchStudentGradeInFirebase = (classroom: string, student: StudentGrade, subject: Subject, patch: TeacherGradePatch) => {
  const period = getActiveGradingPeriod();
  const scope = `${gradingPeriodKey(period)}_${classroom}_${subject}`;
  const field = patch.indicatorId ?? (patch.finalExam !== undefined ? 'finalExam' : 'midtermExam');
  getTeacherSaveQueue().enqueue(`${scope}_${student.studentCode}_${field}`, scope, { classroom, student, subject, period, patch });
};

/** ครูแก้เฉพาะช่องด้วย transaction โดยไม่ส่งสำเนาคะแนนทั้งห้องไปทับข้อมูลล่าสุด */
const sendTeacherGradePatch = async (
  classroom: string,
  fallbackStudent: StudentGrade,
  subject: Subject,
  period: GradingPeriod,
  patch: TeacherGradePatch,
): Promise<void> => {
  if (!firebaseAvailable()) throw new Error('ยังไม่ได้เชื่อมต่อ Firebase คะแนนเก็บอยู่ในเครื่อง');
  await requireTeacherGradeAccess();
  const ref = doc(db, 'grades', gradeDocumentId(classroom, subject, period));
  await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      const students = snap.exists()
        ? [...((snap.data().students as StudentGrade[] | undefined) || [])]
        : [];
      let index = students.findIndex((student) => student.studentCode === fallbackStudent.studentCode);
      const current = index >= 0 ? students[index] : fallbackStudent;
      const next: StudentGrade = {
        ...current,
        updatedAt: Date.now(),
        indicators: { ...(current.indicators || {}) },
      };
      if (patch.indicatorId && patch.indicatorScore) {
        next.indicators[patch.indicatorId] = mergeIndicatorForStudent(current.indicators?.[patch.indicatorId], patch.indicatorScore);
      }
      if (patch.midtermExam !== undefined && (fallbackStudent.midtermExamUpdatedAt ?? 0) >= (current.midtermExamUpdatedAt ?? 0)) {
        next.midtermExamUpdatedAt = fallbackStudent.midtermExamUpdatedAt;
        next.gradingPolicyVersion = GRADING_POLICY_VERSION;
        if (patch.midtermExam === null) {
          delete next.midtermExam;
        } else {
          next.midtermExam = patch.midtermExam;
        }
      }
      if (patch.finalExam !== undefined && (fallbackStudent.finalExamUpdatedAt ?? 0) >= (current.finalExamUpdatedAt ?? 0)) {
        next.finalExamUpdatedAt = fallbackStudent.finalExamUpdatedAt;
        next.finalExamMax = fallbackStudent.finalExamMax;
        next.gradingPolicyVersion = GRADING_POLICY_VERSION;
        if (patch.finalExam === null) {
          delete next.finalExam;
        } else {
          next.finalExam = patch.finalExam;
        }
      }
      if (index < 0) {
        index = students.length;
        students.push(next);
      } else {
        students[index] = next;
      }
      transaction.set(
        ref,
        cleanForFirestore({ classroom, subject, academicYear: period.academicYear, term: period.term, students, updatedAt: Date.now() }),
        { merge: true },
      );
    });
};

/**
 * เขียนคะแนนเฉพาะนักเรียนคนเดียวด้วย transaction
 * ป้องกันเครื่องนักเรียนส่งสำเนาเก่าของทั้งห้องไปทับคะแนนเพื่อน
 */
export const upsertStudentGradeToFirebase = async (
  classroom: string,
  incoming: StudentGrade,
  subject: Subject = 'main',
): Promise<void> => {
  if (!firebaseAvailable()) throw new Error('Firebase is not configured');
  const period = getActiveGradingPeriod();
  const docId = gradeDocumentId(classroom, subject, period);
  const ref = doc(db, 'grades', docId);

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    const current = snap.exists()
      ? (snap.data().students as StudentGrade[] | undefined) || []
      : [];
    const index = current.findIndex((student) => (
      student.studentCode === incoming.studentCode
    ));
    const remote = index >= 0 ? current[index] : undefined;
    const mergedIndicators: Record<string, IndicatorScore> = { ...(remote?.indicators || {}) };
    Object.entries(incoming.indicators || {}).forEach(([indicatorId, score]) => {
      const previous = mergedIndicators[indicatorId];
      // This endpoint is used by student progress, not teacher edits. A newer
      // activity timestamp must never revive stale teacher-entered values.
      const studentScore = previous ? {
        ...score,
        teacherKUpdatedAt: previous.teacherKUpdatedAt,
        teacherK: previous.teacherK ?? (
          previous.teacherKUpdatedAt === undefined
          && previous.webK === undefined
          && previous.manualK === undefined
          && previous.k > 0
            ? previous.k
            : undefined
        ),
        teacherPScore: previous.teacherPScore ?? (previous.webPScore === undefined && previous.manualPScore === undefined && previous.pAssessed
          ? previous.p === 'ดี' ? 30 : previous.p === 'ปานกลาง' ? 20 : 15
          : undefined),
        teacherA: previous.teacherA ?? (previous.webAScore === undefined && previous.aAssessed ? previous.a : undefined),
        manualK: previous.manualK,
        manualPScore: previous.manualPScore,
        practiceCriteria: previous.practiceCriteria,
        postLessonEvidence: previous.postLessonEvidence,
        note: previous.note,
      } : score;
      mergedIndicators[indicatorId] = mergeIndicatorForStudent(previous, studentScore);
    });
    const merged = mergeStudentGradeForTest(remote, {
      ...incoming,
      indicators: mergedIndicators,
      ...(remote ? { midtermExam: remote.midtermExam, finalExam: remote.finalExam, finalExamMax: remote.finalExamMax, midtermExamUpdatedAt: remote.midtermExamUpdatedAt, finalExamUpdatedAt: remote.finalExamUpdatedAt, comment: remote.comment } : {}),
    });
    const students = [...current];
    if (index >= 0) students[index] = merged;
    else students.push(merged);
    transaction.set(ref, cleanForFirestore({
      classroom,
      subject,
      academicYear: period.academicYear,
      term: period.term,
      students,
      updatedAt: Date.now(),
    }), { merge: true });
  });
};

// ---------- Sync K from progress (เชื่อมกับ quiz score อัตโนมัติ) ----------

import { grades as curriculumGrades } from '../data/curriculum';
import { loadSchedule, isInClassTime } from '../data/schedule';
import type { StudentProgressData, ActivityLog } from './progressService';
import { getAllCachedProgress, fetchAllProgressFromFirebase } from './progressService';

/**
 * Map ห้อง (classroom) → gradeId ใน curriculum
 * ห้อง 'ป.1' มี gradeId 'p1' (วิทยาการคำนวณ) — บางห้องอาจมีหลาย gradeId เช่น ม.1 มี 'm1-cs' และ 'm1-design'
 */
export const classroomToGradeIds = (classroom: string): string[] => {
  const map: Record<string, string[]> = {
    'ป.1': ['p1'], 'ป.2': ['p2'], 'ป.3': ['p3'],
    'ป.4': ['p4'], 'ป.5': ['p5'], 'ป.6': ['p6'],
    'ม.1': ['m1-cs', 'm1-design'],
    'ม.2': ['m2-cs', 'm2-design'],
    'ม.3': ['m3-cs', 'm3-design'],
  };
  return map[classroom] || [];
};

/**
 * แปลง indicator id เช่น 'cs_p1_3' → { gradeIds: ['p1'], indicatorIndex: 2 }
 *                          'dt_m1_2' → { gradeIds: ['m1-design'], indicatorIndex: 1 }
 *                          'cs_m1_1' → { gradeIds: ['m1-cs'], indicatorIndex: 0 }
 */
const parseIndicatorId = (id: string): { gradeIds: string[]; indicatorIndex: number } | null => {
  // pattern: {cs|dt}_{p1-p6|m1-m3}_{n}
  const m = id.match(/^(cs|dt)_(p[1-6]|m[1-3])_(\d+)$/);
  if (!m) return null;
  const [, type, level, idxStr] = m;
  const indicatorIndex = parseInt(idxStr) - 1;
  // primary
  if (level.startsWith('p')) {
    return { gradeIds: [level], indicatorIndex };
  }
  // mathayom: cs → m{n}-cs, dt → m{n}-design
  if (level.startsWith('m')) {
    const suffix = type === 'dt' ? 'design' : 'cs';
    return { gradeIds: [`${level}-${suffix}`], indicatorIndex };
  }
  return null;
};

/**
 * Bonus mapping: คอร์ส AI ให้คะแนน K/P เพิ่มเติมกับตัวชี้วัด ว 4.2 ที่เกี่ยวข้อง
 * (เพราะ AI เป็นเนื้อหาเสริมที่ครอบคลุมตัวชี้วัดหลายข้อ)
 *
 * รูปแบบ: indicator id → [{ gradeId, unitNo } ของ AI course ที่ส่งผล]
 */
const aiBonusForIndicator: Record<string, { gradeId: string; unitNo: number }[]> = {
  // ====== ว 4.2 ป.1-3 (เด็กเล็ก) ======
  // AI-2 (เรียนรู้จากข้อมูล) → cs_p1_3, cs_p2_2, cs_p3_2 (programming)
  'cs_p1_3': [{ gradeId: 'ai-p1-3', unitNo: 2 }],
  'cs_p2_2': [{ gradeId: 'ai-p1-3', unitNo: 2 }],
  'cs_p3_2': [{ gradeId: 'ai-p1-3', unitNo: 2 }],
  // AI-1, AI-3 (รู้จัก AI, ใช้ปลอดภัย) → ตัวชี้วัดเรื่องเทคโนโลยี + ปลอดภัย
  'cs_p1_4': [{ gradeId: 'ai-p1-3', unitNo: 1 }],
  'cs_p1_5': [{ gradeId: 'ai-p1-3', unitNo: 1 }, { gradeId: 'ai-p1-3', unitNo: 3 }],
  'cs_p2_3': [{ gradeId: 'ai-p1-3', unitNo: 1 }],
  'cs_p2_4': [{ gradeId: 'ai-p1-3', unitNo: 3 }],
  'cs_p3_3': [{ gradeId: 'ai-p1-3', unitNo: 1 }],
  'cs_p3_4': [{ gradeId: 'ai-p1-3', unitNo: 2 }],
  'cs_p3_5': [{ gradeId: 'ai-p1-3', unitNo: 3 }],

  // ====== ว 4.2 ป.4-6 (ฉลาดยังไง) ======
  // AI-1 (ML) → ข้อมูล, AI-2 (สร้างโมเดล) → programming
  'cs_p4_2': [{ gradeId: 'ai-p4-6', unitNo: 2 }],
  'cs_p4_3': [{ gradeId: 'ai-p4-6', unitNo: 1 }],
  'cs_p4_4': [{ gradeId: 'ai-p4-6', unitNo: 1 }],
  'cs_p4_5': [{ gradeId: 'ai-p4-6', unitNo: 3 }, { gradeId: 'ai-p4-6', unitNo: 4 }],
  'cs_p5_2': [{ gradeId: 'ai-p4-6', unitNo: 2 }],
  'cs_p5_3': [{ gradeId: 'ai-p4-6', unitNo: 1 }],
  'cs_p5_4': [{ gradeId: 'ai-p4-6', unitNo: 1 }],
  'cs_p5_5': [{ gradeId: 'ai-p4-6', unitNo: 3 }, { gradeId: 'ai-p4-6', unitNo: 4 }],
  'cs_p6_2': [{ gradeId: 'ai-p4-6', unitNo: 2 }],
  'cs_p6_3': [{ gradeId: 'ai-p4-6', unitNo: 3 }, { gradeId: 'ai-p4-6', unitNo: 4 }],
  'cs_p6_4': [{ gradeId: 'ai-p4-6', unitNo: 1 }],

  // ====== ว 4.2/4.1 ม.1-3 (ขั้นปฏิบัติ) ======
  'cs_m1_1': [{ gradeId: 'ai-m1-3', unitNo: 1 }],
  'cs_m1_2': [{ gradeId: 'ai-m1-3', unitNo: 2 }, { gradeId: 'ai-m1-3', unitNo: 3 }, { gradeId: 'ai-m1-3', unitNo: 5 }],
  'cs_m2_1': [{ gradeId: 'ai-m1-3', unitNo: 1 }],
  'cs_m2_2': [{ gradeId: 'ai-m1-3', unitNo: 2 }, { gradeId: 'ai-m1-3', unitNo: 3 }, { gradeId: 'ai-m1-3', unitNo: 5 }],
  'cs_m3_1': [{ gradeId: 'ai-m1-3', unitNo: 5 }],
  'cs_m3_2': [{ gradeId: 'ai-m1-3', unitNo: 4 }],
  // ออกแบบเทคโนโลยี — AI ethics
  'dt_m1_1': [{ gradeId: 'ai-m1-3', unitNo: 4 }],
  'dt_m2_1': [{ gradeId: 'ai-m1-3', unitNo: 4 }],
  'dt_m3_1': [{ gradeId: 'ai-m1-3', unitNo: 4 }],
};

/**
 * Find ทุก unit ใน curriculum ที่มี indicator นี้ (ใช้ indicators: number[] ใน unit)
 * + รวม AI bonus units ที่ map ไว้ด้วย
 */
const findUnitsForIndicator = (id: string): { gradeId: string; unitNo: number }[] => {
  const parsed = parseIndicatorId(id);
  if (!parsed) return [];
  const result: { gradeId: string; unitNo: number }[] = [];
  parsed.gradeIds.forEach((gid) => {
    const grade = curriculumGrades.find((g) => g.id === gid);
    if (!grade?.units) return;
    grade.units.forEach((u: { no: number; indicators?: number[] }) => {
      const inds: number[] = u.indicators || [];
      if (inds.includes(parsed.indicatorIndex)) {
        result.push({ gradeId: gid, unitNo: u.no });
      }
    });
  });
  // รวม AI bonus units
  const aiBonus = aiBonusForIndicator[id] || [];
  aiBonus.forEach((b) => {
    if (!result.some((r) => r.gradeId === b.gradeId && r.unitNo === b.unitNo)) {
      result.push(b);
    }
  });
  return result;
};

/** ดึง progress data จาก in-memory cache ของ progressService (Firebase-only mode) */
const loadProgressData = (studentId: string): StudentProgressData | null => {
  try {
    // ใช้ getAllCachedProgress + find เพื่อหลีกเลี่ยง circular import จาก getProgress
    const all = getAllCachedProgress();
    const found = all.find((p) => p.studentId === studentId);
    return found || null;
  } catch {
    return null;
  }
};

/**
 * สร้าง studentId ที่ใช้ใน progressService
 * ต้อง match กับ format ใน AuthContext.loginAsStudent: `${classroom}_${studentNumber}_${nameNoSpace}`
 */
const buildStudentId = (classroom: string, studentNo: number, name: string): string => {
  return `${classroom}_${studentNo}_${name.replace(/\s/g, '')}`;
};

/** Legacy progress IDs have no permanent code. Accept exact identity only; unmatched rows remain for review. */
const findProgressForStudent = (
  classroom: string,
  studentNo: number,
  name: string
): { progress: StudentProgressData; matchedKey: string; matchType: 'exact' | 'number' | 'name' } | null => {
  const exactId = buildStudentId(classroom, studentNo, name);
  const exactProg = loadProgressData(exactId);
  if (exactProg) return { progress: exactProg, matchedKey: exactId, matchType: 'exact' };
  // A number or partial name alone can assign another student's work.
  return null;
};

/** สำหรับ diagnostic: นับจำนวน progress ใน cache แยกตามห้อง */
export const diagnoseProgress = (
  classroom: string
): { totalKeys: number; classroomKeys: string[] } => {
  const all = getAllCachedProgress().map((p) => p.studentId).filter(Boolean);
  const inClass = all.filter((k) => k.startsWith(classroom + '_'));
  return { totalKeys: all.length, classroomKeys: inClass };
};

/** ดึง progress ทุกคนจาก Firebase ลง cache — wrapper ของ progressService.fetchAllProgressFromFirebase */
export const hydrateProgressFromFirebase = async (
  _classroom: string
): Promise<{ available: boolean; downloaded: number; error?: string }> => {
  void _classroom;
  if (!firebaseAvailable()) {
    return { available: false, downloaded: 0, error: 'Firebase is not configured' };
  }
  try {
    const all = await fetchAllProgressFromFirebase();
    return { available: true, downloaded: all.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.warn('fetch progress from firebase failed', e);
    return { available: true, downloaded: 0, error };
  }
};

/**
 * Sync K, P, A จาก progress data → grade
 * - K: คำนวณจาก best quiz score ของทุก unit ที่ map กับตัวชี้วัดนี้ (เฉลี่ย %)
 * - P: คำนวณจาก completion (ดู slides + media): ดี ≥80%, ปานกลาง 50-79%, พอใช้ <50%
 * - A: true ถ้านักเรียนเข้าระบบและทำกิจกรรมครบ ≥3 อย่างในหน่วยใดหน่วยหนึ่ง
 */
export const syncFromProgress = (
  classroom: string,
  studentCode: string,
  studentId?: string,
  subject: Subject = 'main',
  persistScope: 'classroom' | 'local' = 'classroom',
): { changed: number; matchType?: string } => {
  const grades = loadGrades(classroom, subject);
  const student = grades.find((g) => g.studentCode === studentCode);
  if (!student) return { changed: 0 };

  // ลอง exact id ที่ส่งมาก่อน
  let prog: StudentProgressData | null = null;
  let matchType: string | undefined;
  if (studentId) {
    prog = loadProgressData(studentId);
    if (prog) matchType = 'exact';
  }
  // รับเฉพาะข้อมูลที่ตรงทั้งห้อง เลขที่ และชื่อ สำหรับ progress รุ่นเก่า
  if (!prog) {
    const found = findProgressForStudent(classroom, student.studentNo, student.name);
    if (found) {
      prog = found.progress;
      matchType = found.matchType;
    }
  }
  if (!prog) return { changed: 0 };

  const indicators = getIndicators(classroom, subject);
  const schedule = loadSchedule();
  const allActivities: ActivityLog[] = prog.activities || [];
  let changed = 0;

  indicators.forEach((ind) => {
    const linkedUnits = findUnitsForIndicator(ind.id);
    if (linkedUnits.length === 0) return;

    const linkedUnitKeys = new Set(
      linkedUnits.map(({ gradeId, unitNo }) => `${gradeId}_${unitNo}`)
    );

    // ============ K = ความรู้ ============
    // คำนวณจากคะแนนควิซเฉลี่ย × maxScore ของทุก unit ที่ link กับตัวชี้วัดนี้
    let totalQuizScore = 0;
    let totalQuizMax = 0;
    let totalWorldKnowledgeScore = 0;
    let totalWorldKnowledgeMax = 0;

    // ============ P = ทักษะที่เกี่ยวกับตัวชี้วัด ============
    // หลักฐานในคาบได้ 100% นอกคาบได้ 40% และแต่ละกิจกรรมนับครั้งเดียว
    const SLIDE_P_MAX = 12;
    let slideSkillPoints = 0;
    let otherSkillPoints = 0;
    let practiceCount = 0;
    let quizAttempts = 0;
    let completedUnits = 0;

    let unitsWithData = 0;

    linkedUnits.forEach(({ gradeId, unitNo }) => {
      const key = `${gradeId}_${unitNo}`;
      const u = prog.units?.[key];
      if (!u) return;
      unitsWithData += 1;

      // K: best quiz score
      if (u.bestQuizMax > 0) {
        totalQuizScore += u.bestQuizScore;
        totalQuizMax += u.bestQuizMax;
      }
      if ((u.worldKnowledgeMax || 0) > 0) {
        totalWorldKnowledgeScore += u.worldKnowledgeCorrect || 0;
        totalWorldKnowledgeMax += Math.max(2, u.worldKnowledgeMax || 0);
      }

      const evidence = u.scoreEvidence || [];
      // item.inClass ถูกคำนวณไว้ตอนบันทึก ถ้าตารางสอนตอนนั้นผิดวัน ค่าที่ค้างไว้ก็ผิดตาม
      // จึงคิดใหม่จาก timestamp เทียบตารางปัจจุบันเสมอ — แก้ตารางแล้วคะแนนกลับมาเองโดยไม่ต้องแก้ข้อมูลเด็ก
      evidence.forEach((item) => {
        const inClass = item.timestamp
          ? isInClassTime(item.timestamp, classroom, schedule)
          : item.inClass;
        const pts = item.basePoints * (inClass ? 1 : 0.4);
        if (item.type === 'slide') slideSkillPoints += pts;
        else otherSkillPoints += pts;
      });

      // ข้อมูลรุ่นเก่าไม่มี scoreEvidence: เทียบ log กิจกรรมของหน่วยนี้กับตารางสอน
      // เดิมเหมา ×0.4 ให้ทุกรายการ ทำให้งานที่ทำ "ในคาบ" ถูกหักคะแนน 60% ทั้งที่มาเรียนจริง
      const evidenceCounts = evidence.reduce<Record<string, number>>((counts, item) => {
        counts[item.type] = (counts[item.type] || 0) + 1;
        return counts;
      }, {});
      const legacyCounts = {
        practice: Math.max(0, (u.practiceCompleted?.length || 0) - (evidenceCounts.practice || 0)),
        fun: Math.max(0, (u.funClicked?.length || 0) - (evidenceCounts.fun || 0)),
        video: Math.max(0, (u.videosClicked?.length || 0) - (evidenceCounts.video || 0)),
        slide: Math.max(0, (u.slidesViewed?.length || 0) - (evidenceCounts.slide || 0)),
        article: Math.max(0, (u.articlesClicked?.length || 0) - (evidenceCounts.article || 0)),
      };
      // ไม่รู้ว่ารายการเก่ารายการไหนทำตอนไหน จึงใช้ "สัดส่วนงานในคาบของหน่วยนี้" ถัวเฉลี่ย
      // ทำทั้งหมดในคาบ → ×1.0, ทำนอกคาบล้วน → ×0.4 (เท่าเดิม), ปนกัน → ตามสัดส่วนจริง
      const unitActivities = allActivities.filter(
        (act) => `${act.gradeId}_${act.unitNo}` === key,
      );
      const inClassActivities = unitActivities.filter(
        (act) => isInClassTime(act.timestamp, classroom, schedule),
      ).length;
      const inClassRatio = unitActivities.length > 0
        ? inClassActivities / unitActivities.length
        : 0;
      const legacyMultiplier = inClassRatio + (1 - inClassRatio) * 0.4;
      slideSkillPoints += legacyCounts.slide * legacyMultiplier;
      otherSkillPoints += (
        legacyCounts.practice * 5
        + legacyCounts.fun * 3
        + legacyCounts.video * 2
        + legacyCounts.article
      ) * legacyMultiplier;
      practiceCount += u.practiceCompleted?.length || 0;
      quizAttempts += u.quizAttempts || 0;
      if ((u.completionPct || 0) >= 60) completedUnits += 1;
    });

    if (unitsWithData === 0) return;

    // K: ระดับความรู้ — ใช้ max(K เดิม, K จาก quiz) ป้องกัน sync ทับคะแนนที่ครูตั้งเอง
    // หรือคะแนน Manual Assessment (homework) ที่ apply ไว้ก่อน
    const quizK =
      totalQuizMax > 0
        ? Math.round((totalQuizScore / totalQuizMax) * ind.maxScore)
        : 0;
    // คำถามสั้นในห้อง 3D เป็นหลักฐาน K แบบ formative และมีน้ำหนักสูงสุด 50%
    // เพื่อไม่ให้ตอบเพียงข้อเดียวแล้วได้คะแนนความรู้เต็มตัวชี้วัด
    const worldK =
      totalWorldKnowledgeMax > 0
        ? Math.min(
          Math.round(ind.maxScore * 0.5),
          Math.round((totalWorldKnowledgeScore / totalWorldKnowledgeMax) * ind.maxScore),
        )
        : 0;
    const currentScore = student.indicators[ind.id] || emptyIndicatorScore(ind.maxScore);
    const webK = Math.max(quizK, worldK, currentScore.webK || 0);
    const legacyTeacherK = currentScore.teacherKUpdatedAt === undefined
      && currentScore.webK === undefined
      && currentScore.manualK === undefined
      && currentScore.teacherK === undefined
      && currentScore.k > 0
      ? currentScore.k
      : undefined;
    const teacherK = currentScore.teacherK !== undefined ? currentScore.teacherK : legacyTeacherK;
    const k = teacherK !== undefined
      ? teacherK
      : Math.min(ind.maxScore, webK + (currentScore.manualK || 0));

    // P: คะแนนปฏิบัติจากการใช้เว็บ รวมสูงสุด 30 คะแนน
    const skillPoints = Math.min(SLIDE_P_MAX, slideSkillPoints) + otherSkillPoints;
    const webPScore = Math.min(PRACTICE_MAX_SCORE, Math.round(skillPoints * 10) / 10);
    const legacyTeacherPScore = currentScore.webPScore === undefined
      && currentScore.manualPScore === undefined
      && currentScore.teacherPScore === undefined
      && currentScore.pAssessed
      ? (currentScore.p === 'ดี' ? 30 : currentScore.p === 'ปานกลาง' ? 20 : 15)
      : undefined;
    const teacherPScore = currentScore.teacherPScore !== undefined ? currentScore.teacherPScore : legacyTeacherPScore;
    const pScore = teacherPScore !== undefined
      ? teacherPScore
      : Math.min(PRACTICE_MAX_SCORE, webPScore + (currentScore.manualPScore || 0));
    const p = skillFromPracticeScore(pScore);

    // ============ A = จิตพิสัย ============
    // เกณฑ์: เข้าเรียนในเวลาเรียน (ตาราง) ≥ 2 วันที่ต่างกัน
    // ใช้ u.inClassDays (persistent ต่อ unit) เป็นแหล่งหลัก — ทนต่อ activity buffer truncation
    // fallback เป็น activities log (ถ้า progress data รุ่นเก่ายังไม่มี inClassDays)
    const inClassDays = new Set<string>();
    linkedUnits.forEach(({ gradeId, unitNo }) => {
      const u = prog.units?.[`${gradeId}_${unitNo}`];
      u?.inClassDays?.forEach((d) => inClassDays.add(d));
    });
    if (inClassDays.size === 0) {
      // legacy fallback — สแกน activities array (อาจถูกตัดถ้าใช้นานๆ)
      allActivities.forEach((act: ActivityLog) => {
        const actKey = `${act.gradeId}_${act.unitNo}`;
        if (!linkedUnitKeys.has(actKey)) return;
        if (!isInClassTime(act.timestamp, classroom, schedule)) return;
        const d = new Date(act.timestamp);
        const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        inClassDays.add(dayKey);
      });
    }

    (prog.inClassDays || []).forEach((day) => inClassDays.add(day));
    const activeDays = new Set<string>();
    allActivities.forEach((act: ActivityLog) => {
      const d = new Date(act.timestamp);
      activeDays.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    });
    const webAScore = Math.min(
      ATTITUDE_MAX_SCORE,
      Math.min(5, inClassDays.size * 2.5)
      + Math.min(2, activeDays.size)
      + Math.min(2, practiceCount)
      + Math.min(1, quizAttempts)
      + Math.min(1, completedUnits),
    );
    const a = currentScore.teacherA ?? (webAScore >= 6);
    const aScore = currentScore.teacherA === undefined
      ? webAScore
      : currentScore.teacherA ? ATTITUDE_MAX_SCORE : 0;
    const aEvidence = {
      inClassDays: inClassDays.size,
      activeDays: activeDays.size,
      practiceCount,
      quizAttempts,
      completedUnits,
    };
    const scoreChanged = (
      currentScore.k !== k
      || currentScore.webK !== webK
      || currentScore.teacherK !== teacherK
      || currentScore.maxK !== ind.maxScore
      || currentScore.p !== p
      || currentScore.webPScore !== webPScore
      || currentScore.teacherPScore !== teacherPScore
      || currentScore.pScore !== pScore
      || currentScore.practiceLevel !== getPracticeLevel(pScore)
      || currentScore.practicePassed !== (pScore >= PRACTICE_PASS_SCORE)
      || currentScore.a !== a
      || currentScore.webAScore !== webAScore
      || currentScore.aScore !== aScore
      || currentScore.pAssessed !== true
      || currentScore.aAssessed !== true
      || JSON.stringify(currentScore.aEvidence || {}) !== JSON.stringify(aEvidence)
    );
    if (!scoreChanged) return;

    student.indicators[ind.id] = {
      ...currentScore,
      k,
      webK,
      teacherK,
      maxK: ind.maxScore,
      p,
      webPScore,
      teacherPScore,
      pScore,
      practiceLevel: getPracticeLevel(pScore),
      practicePassed: pScore >= PRACTICE_PASS_SCORE,
      a,
      webAScore,
      aScore,
      aEvidence,
      pAssessed: true,
      aAssessed: true,
      updatedAt: Date.now(),
    };
    changed += 1;
  });

  if (changed > 0) {
    student.updatedAt = Date.now();
    if (persistScope === 'local') cacheGradesLocally(classroom, grades, subject);
    else {
      cacheGradesLocally(classroom, grades, subject);
      void upsertStudentGradeToFirebase(classroom, student, subject)
        .catch((error) => console.warn('progress grade upsert failed', error));
    }
  }
  return { changed, matchType };
};

/** sync ทุกคนในห้อง — คืน diagnostic info */
export const syncAllFromProgress = (classroom: string, subject: Subject = 'main'): {
  studentsUpdated: number;
  indicatorsUpdated: number;
  notFound: { no: number; name: string }[];
  matchedByExact: number;
  matchedByNumber: number;
  matchedByName: number;
} => {
  const grades = loadGrades(classroom, subject);
  let studentsUpdated = 0;
  let indicatorsUpdated = 0;
  let matchedByExact = 0;
  let matchedByNumber = 0;
  let matchedByName = 0;
  const notFound: { no: number; name: string }[] = [];

  grades.forEach((g) => {
    const r = syncFromProgress(classroom, g.studentCode, undefined, subject, 'local');
    if (r.changed > 0) {
      studentsUpdated += 1;
      indicatorsUpdated += r.changed;
      if (r.matchType === 'exact') matchedByExact += 1;
      else if (r.matchType === 'number') matchedByNumber += 1;
      else if (r.matchType === 'name') matchedByName += 1;
    } else {
      notFound.push({ no: g.studentNo, name: g.name });
    }
  });
  return { studentsUpdated, indicatorsUpdated, notFound, matchedByExact, matchedByNumber, matchedByName };
};

export const syncAllFromProgressAsync = async (
  classroom: string,
  subject: Subject = 'main'
): Promise<{
  studentsUpdated: number;
  indicatorsUpdated: number;
  notFound: { no: number; name: string }[];
  matchedByExact: number;
  matchedByNumber: number;
  matchedByName: number;
  firebaseProgressAvailable: boolean;
  firebaseProgressDownloaded: number;
  firebaseProgressError?: string;
  firebaseGradeSaved?: boolean;
  firebaseGradeError?: string;
}> => {
  const remote = await hydrateProgressFromFirebase(classroom);
  const result = syncAllFromProgress(classroom, subject);
  let firebaseGradeSaved: boolean | undefined;
  let firebaseGradeError: string | undefined;
  if (remote.available && result.studentsUpdated > 0) {
    try {
      await mergeClassroomGradesToFirebase(
        classroom,
        loadGrades(classroom, subject),
        subject,
        'progress',
      );
      firebaseGradeSaved = true;
    } catch (error) {
      firebaseGradeSaved = false;
      firebaseGradeError = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    ...result,
    firebaseProgressAvailable: remote.available,
    firebaseProgressDownloaded: remote.downloaded,
    firebaseProgressError: remote.error,
    firebaseGradeSaved,
    firebaseGradeError,
  };
};

/** ดึง mapping ของ indicator → units (สำหรับแสดงในหน้าครู/นักเรียน) */
export const getLinkedUnitsForSubject = (classroom: string, subject: Subject = 'main') => {
  const indicators = getIndicators(classroom, subject);
  return indicators.map((ind) => ({
    indicator: ind,
    units: findUnitsForIndicator(ind.id),
  }));
};

/** legacy — สำหรับ ป.X */
export const getLinkedUnits = (classroom: string, subject: Subject = 'main') => {
  return getLinkedUnitsForSubject(classroom, subject);
};

// ---------- Export ----------

export const exportToCSV = (classroom: string, subject: Subject = 'main'): string => {
  const grades = loadGrades(classroom, subject);
  const indicators = getIndicators(classroom, subject);
  const SCORE_WEIGHT = getGradingPolicy(classroom);
  const exam = examMaxScores(classroom);
  let csv = 'เลขที่,รหัสนักเรียน,ชื่อ-สกุล';
  indicators.forEach((ind) => {
    csv += `,${ind.code} (K),${ind.code} (P),${ind.code} (A)`;
  });
  csv += `,คะแนนเก็บ K (${SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.K_RATIO}),คะแนน P (${SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.P_RATIO}),คะแนน A (${SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.A_RATIO}),รวมเก็บ (${SCORE_WEIGHT.COLLECTED})`;
  if (exam.midterm > 0) csv += `,สอบกลางภาค (${exam.midterm})`;
  csv += `,สอบปลายภาค (${exam.final}),รวมสอบ (${SCORE_WEIGHT.EXAM}),คะแนนรวม (${SCORE_WEIGHT.TOTAL}),เกรด\n`;

  grades.forEach((g) => {
    csv += `${g.studentNo},${g.studentCode},${g.name}`;
    indicators.forEach((ind) => {
      const s = g.indicators[ind.id] || emptyIndicatorScore();
      csv += `,${s.k},${s.p},${s.a ? '1' : '0'}`;
    });
    const b = computeBreakdown(g, classroom, subject);
    csv += `,${b.k},${b.p},${b.a},${b.collected}`;
    if (exam.midterm > 0) csv += `,${g.midtermExam ?? ''}`;
    csv += `,${getFinalExamScore(g, classroom) ?? ''},${b.exam},${b.total},${computeGrade(g, classroom, subject)}\n`;
  });
  return csv;
};

export const downloadCSV = (classroom: string, subject: Subject = 'main') => {
  const csv = exportToCSV(classroom, subject);
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const subjLabel = subject === 'cs' ? '_วิทยาการคำนวณ' : subject === 'dt' ? '_ออกแบบ' : subject === 'is' ? '_ทักษะอาชีพ_IS' : '';
  a.download = `เก็บคะแนน_${classroom}${subjLabel}_2569.csv`;
  a.click();
  URL.revokeObjectURL(url);
};
