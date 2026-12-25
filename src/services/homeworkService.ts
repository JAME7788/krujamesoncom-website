// ระบบการบ้านกลาง: localStorage เป็น cache และ Firebase เป็นแหล่งข้อมูลจริงร่วมกันทุกเครื่อง
import { collection, deleteDoc, doc, getDocs, query, setDoc, updateDoc, deleteField, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from './firebase';
import { getAdminSession, isVerifiedAdminAuthed, validateAdminSession } from './authAdmin';
import {
  createManualAssessment,
  updateManualAssessmentScore,
  applyManualAssessmentsToGrades,
  loadGrades,
  computeTotal,
  deleteManualAssessment,
  loadManualAssessments,
  loadManualAssessmentScores,
  getSubjectsForClassroom,
  getIndicators,
} from './gradeService';
import type { Subject, AssessmentCategory } from './gradeService';
import { loadRoster } from './rosterService';
import { recordLearningEvidence } from './learningEvidenceService';
import { writeAuditLog } from './auditLogService';
import { IS_CAREER_CURRICULUM } from '../data/isCareerCurriculum';
import {
  gradeInteractiveWorksheet,
  parseWorksheetSubmission,
  scaleWorksheetScoresToAssignment,
  getWorksheetMaxScores,
} from '../utils/interactiveWorksheetEngine';
import type {
  InteractiveWorksheetSpec,
  WorksheetGradingResult,
} from '../utils/interactiveWorksheetEngine';
import type { InteractiveWorksheetTemplate } from '../data/interactiveWorksheetTemplates';

export type AssignmentDifficulty = 'foundation' | 'standard' | 'advanced';
export type AssignmentTargetType = 'all' | 'ability_tier' | 'specific_students';
export type AbilityTier = 'intervention' | 'developing' | 'proficient' | 'advanced';
export type SubmissionMethod =
  | 'screenshot_file'
  | 'canvas_drawing'
  | 'workstation'
  | 'written_answer'
  | 'external_link'
  | 'interactive_worksheet';

export interface Assignment {
  id: string;
  title: string;
  description: string;
  classroom: string;
  dueDate: string;
  maxScore: number;
  /** ลิงก์ใบงาน/คำสั่งงาน เช่น Canva, Google Docs หรือเว็บไซต์อื่น */
  resourceUrl?: string;
  knowledgeMaxScore?: number;
  practiceMaxScore?: number;
  attachmentUrl?: string;
  acceptedFormats?: string[];
  createdAt: number;
  createdBy: string;
  subject?: Subject;
  indicatorId?: string;
  category?: AssessmentCategory;
  linkedAssessmentId?: string;
  linkedKnowledgeAssessmentId?: string;
  linkedPracticeAssessmentId?: string;
  lessonPlanId?: string;

  // --- Personalized Assignment Extensions ---
  /** ระดับความยาก: foundation (พื้นฐาน/มีคำใบ้), standard (มาตรฐาน), advanced (ท้าทาย/ต่อยอด) */
  difficulty?: AssignmentDifficulty;
  /** กลุ่มเป้าหมาย: all (ทุกคน), ability_tier (ตามระดับศักยภาพ), specific_students (เจาะจงรายคน) */
  targetType?: AssignmentTargetType;
  /** ระดับความสามารถเป้าหมายเมื่อ targetType === 'ability_tier' */
  targetTier?: AbilityTier;
  /** รายชื่อ studentId หรือ studentCode ที่ได้รับมอบหมายเมื่อ targetType === 'specific_students' */
  targetStudentIds?: string[];
  /** คำใบ้และแนวทางช่วยเหลือทีละขั้นตอน (Scaffolding Hints) */
  hints?: string[];
  /** เหตุผลที่ระบบหรือครูแนะนำภารกิจนี้ */
  recommendedReason?: string;
  /** คะแนนพิเศษ Bonus XP สำหรับภารกิจท้าทาย */
  bonusPoints?: number;
  /** Alternatives share one assessment and count as one task. */
  personalizedPackId?: string;
  /** ระบุว่าเป็นงานโครงงานกระบวนการคิดเชิงออกแบบ (Design Thinking: ว 4.1) หรือไม่ */
  isDesignThinking?: boolean;
  /** ซ่อนเป็นแบบร่าง (ยังไม่เปิดสั่งนักเรียนจริง) — งาน system-seed-2569 จะถือเป็นแบบร่างจนกว่าครูจะกดเปิดสั่ง */
  isDraft?: boolean;
  /** ชุดโจทย์ใบงานโต้ตอบออนไลน์ (ปรนัย / ถามต่อ / ลากบล็อก / จัดหมวดหมู่ / เติมคำ) ที่นักเรียนตอบในเว็บและตรวจคะแนนอัตโนมัติได้ทันที */
  interactiveWorksheet?: InteractiveWorksheetSpec;
}

export interface DesignThinkingSteps {
  /** 1. ขั้น Define & Empathize: ปัญหาที่ต้องการแก้ และกลุ่มเป้าหมาย */
  define?: string;
  /** 2. ขั้น Ideate: แนวคิดสร้างสรรค์และทางเลือกในการแก้ปัญหา */
  ideate?: string;
  /** 3. ขั้น Prototype: ลิงก์ชิ้นงานต้นแบบ (Canva, Scratch, Code, หรือไฟล์) */
  prototypeUrl?: string;
  /** 4. ขั้น Test: ผลการทดสอบจากเพื่อน/ครู และจุดที่ควรนำไปปรับปรุง */
  testFeedback?: string;
}

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  classroom: string;
  studentNo: number;
  contentUrl?: string;
  /** ข้อมูลไฟล์หรือภาพแคปหน้าจอที่บีบอัดแล้ว (Data URL ≤ 700 KB) สำหรับส่งงานจากคอมโรงเรียนโดยไม่ต้องใช้ Gmail */
  contentData?: string;
  /** ชื่อไฟล์ที่แนบจากเครื่องคอมพิวเตอร์โรงเรียน เช่น งานแมวเดิน.sb3, ภาพหน้าจอ.webp */
  attachmentFileName?: string;
  /** ชนิดของไฟล์ (MIME type) */
  attachmentMimeType?: string;
  /** หมายเลขเครื่องคอมพิวเตอร์ในห้องปฏิบัติการ (เช่น เครื่องที่ 05) */
  workstationNo?: string;
  /** ช่องทางที่ใช้ส่งงาน */
  submissionMethod?: SubmissionMethod;
  comment?: string;
  submittedAt: number;
  score?: number;
  kScore?: number;
  pScore?: number;
  feedback?: string;
  reviewedAt?: number;
  /** ข้อมูลโครงงาน Design Thinking 4 ขั้น (ถ้ามี) */
  designThinkingSteps?: DesignThinkingSteps;
}

const ASS_KEY = 'krujames_assignments_v1';
const SUB_KEY = 'krujames_submissions_v1';
const GDRIVE_CONFIG_KEY = 'krujames_gdrive_bridge_v1';
const GDRIVE_CONFIG_DOC_ID = '__gdrive_bridge_config__';
const ASS_COLLECTION = 'homeworkAssignments';
const SUB_COLLECTION = 'homeworkSubmissions';
const MAX_FIRESTORE_CONTENT_DATA_LEN = 120_000; // จำกัดขนาดรูปย่อสำรองไม่เกิน ~90 KB เพื่อไม่ให้เปลืองความจำฐานข้อมูล
const MAX_INTERACTIVE_WORKSHEET_PAYLOAD_LEN = 32_000; // JSON คำตอบใบงานโต้ตอบ (ข้อความล้วน ~1-4 KB)
const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/** ตรวจสอบว่าเป็นข้อมูลคำตอบใบงานโต้ตอบออนไลน์ (JSON ข้อความขนาดเล็ก ไม่ใช่ไฟล์ภาพไบนารี) */
export const isInteractiveWorksheetPayload = (
  submission: Pick<Submission, 'submissionMethod' | 'contentData'>,
): boolean => {
  if (submission.submissionMethod !== 'interactive_worksheet') return false;
  if (!submission.contentData || typeof submission.contentData !== 'string') return false;
  if (submission.contentData.length > MAX_INTERACTIVE_WORKSHEET_PAYLOAD_LEN) return false;
  if (/^data:/i.test(submission.contentData.trim())) return false;
  return Boolean(parseWorksheetSubmission(submission.contentData));
};

export interface GoogleDriveBridgeConfig {
  /** URL ของ Google Apps Script Web App ของครูสำหรับรับไฟล์นักเรียนเข้า Google Drive ครูโดยตรง (ไม่ต้องใช้ Gmail นักเรียน) */
  scriptWebAppUrl: string;
  /** ลิงก์โฟลเดอร์ Google Drive กลางของครู (สำหรับเปิดดูไฟล์ทั้งหมด หรือให้นักเรียนเปิดดู) */
  sharedFolderUrl: string;
  /** ลบข้อมูลไบนารีออกจากฐานข้อมูลเว็บทันทีเมื่อได้ลิงก์ Google Drive แล้ว (เก็บเฉพาะลิงก์ ประหยัดความจำ 100%) */
  storeLinkOnly: boolean;
  /** รหัสลับร่วม (optional) สำหรับยืนยันกับ Apps Script — ไม่ถูกซิงก์ขึ้นเอกสารสาธารณะบน Firestore */
  sharedSecret?: string;
  updatedAt?: number;
}

const DEFAULT_GDRIVE_CONFIG: GoogleDriveBridgeConfig = {
  scriptWebAppUrl: import.meta.env.VITE_GOOGLE_DRIVE_SCRIPT_URL || '',
  sharedFolderUrl: import.meta.env.VITE_GOOGLE_DRIVE_FOLDER_URL || '',
  storeLinkOnly: true,
  sharedSecret: import.meta.env.VITE_GOOGLE_DRIVE_SHARED_SECRET || '',
};

const MAX_DRIVE_UPLOAD_BYTES = 35 * 1024 * 1024;
const ALLOWED_UPLOAD_MIME_PATTERNS = [
  /^image\/(png|jpeg|jpg|webp|gif|bmp)$/i,
  /^application\/pdf$/i,
  /^text\/(plain|csv)$/i,
  /^application\/(zip|x-zip-compressed)$/i,
  /^application\/msword$/i,
  /^application\/vnd\.openxmlformats-officedocument\./i,
  /^application\/vnd\.ms-/i,
];
const BLOCKED_UPLOAD_EXTENSIONS = /\.(html?|xhtml|svg|js|mjs|cjs|ts|exe|msi|bat|cmd|sh|ps1|vbs|scr|com|pif|jar|php|py|rb)$/i;

export const validateDirectUploadFile = (
  fileName: string,
  mimeType: string,
  sizeBytes: number,
  maxBytes = MAX_DRIVE_UPLOAD_BYTES,
): { valid: boolean; reason?: string } => {
  const cleanName = String(fileName || '').trim();
  if (BLOCKED_UPLOAD_EXTENSIONS.test(cleanName)) {
    return { valid: false, reason: 'ไม่อนุญาตให้อัปโหลดไฟล์สคริปต์หรือโปรแกรมสั่งการ (เช่น .html, .svg, .js, .exe)' };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, reason: 'ไฟล์ว่างเปล่าหรือไม่ถูกต้อง' };
  }
  if (sizeBytes > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { valid: false, reason: `ไฟล์มีขนาดใหญ่เกิน ${maxMb} MB กรุณาย่อขนาดไฟล์ก่อนส่งครับ` };
  }
  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const mimeAllowed = !normalizedMime
    || normalizedMime === 'application/octet-stream'
    || ALLOWED_UPLOAD_MIME_PATTERNS.some((pattern) => pattern.test(normalizedMime));
  if (!mimeAllowed) {
    return { valid: false, reason: `ชนิดไฟล์ (${normalizedMime}) ไม่รองรับ กรุณาแนบเป็นรูปภาพ, PDF หรือไฟล์เอกสารทั่วไป` };
  }
  return { valid: true };
};

const firebaseAvailable = () => {
  try { return !!db && !!import.meta.env.VITE_FIREBASE_PROJECT_ID; } catch { return false; }
};

const cache = <T>(key: string, value: T) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // กรณี localStorage เต็ม ให้ตัด contentData ออกจากสำเนาในเครื่องโดยอัตโนมัติ (เก็บเฉพาะลิงก์)
    if (key === SUB_KEY && Array.isArray(value)) {
      try {
        const slim = (value as Submission[]).map((s) => (isInteractiveWorksheetPayload(s) ? s : { ...s, contentData: undefined }));
        localStorage.setItem(key, JSON.stringify(slim));
        return;
      } catch {
        // ignore
      }
    }
    console.warn(`cache ${key} failed`, error);
  }
};

const loadCache = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
};

const cleanForFirestore = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const loadGoogleDriveBridgeConfig = (): GoogleDriveBridgeConfig => {
  const saved = loadCache<Partial<GoogleDriveBridgeConfig>>(GDRIVE_CONFIG_KEY, {});
  return {
    scriptWebAppUrl: saved.scriptWebAppUrl ?? DEFAULT_GDRIVE_CONFIG.scriptWebAppUrl,
    sharedFolderUrl: saved.sharedFolderUrl ?? DEFAULT_GDRIVE_CONFIG.sharedFolderUrl,
    storeLinkOnly: saved.storeLinkOnly ?? true,
    sharedSecret: saved.sharedSecret ?? DEFAULT_GDRIVE_CONFIG.sharedSecret,
    updatedAt: saved.updatedAt,
  };
};

export const saveGoogleDriveBridgeConfig = async (
  config: Partial<GoogleDriveBridgeConfig>,
): Promise<GoogleDriveBridgeConfig> => {
  const current = loadGoogleDriveBridgeConfig();
  const next: GoogleDriveBridgeConfig = {
    scriptWebAppUrl: normalizeHomeworkUrl(config.scriptWebAppUrl ?? current.scriptWebAppUrl),
    sharedFolderUrl: normalizeHomeworkUrl(config.sharedFolderUrl ?? current.sharedFolderUrl),
    storeLinkOnly: config.storeLinkOnly ?? current.storeLinkOnly,
    sharedSecret: (config.sharedSecret ?? current.sharedSecret ?? '').trim() || undefined,
    updatedAt: Date.now(),
  };
  cache(GDRIVE_CONFIG_KEY, next);

  if (firebaseAvailable()) {
    try {
      // บันทึกเฉพาะ config สาธารณะ (ไม่เก็บ sharedSecret ลงเอกสารสาธารณะบน Firestore)
      const publicConfig = {
        scriptWebAppUrl: next.scriptWebAppUrl,
        sharedFolderUrl: next.sharedFolderUrl,
        storeLinkOnly: next.storeLinkOnly,
        updatedAt: next.updatedAt,
      };
      await setDoc(doc(db, ASS_COLLECTION, GDRIVE_CONFIG_DOC_ID), {
        id: GDRIVE_CONFIG_DOC_ID,
        title: '__GDRIVE_BRIDGE_CONFIG__',
        description: JSON.stringify(publicConfig),
        classroom: 'all',
        dueDate: '2099-12-31',
        maxScore: 0,
        createdBy: 'teacher',
        targetType: 'all',
        createdAt: next.updatedAt,
      });
    } catch (err) {
      console.warn('saveGoogleDriveBridgeConfig remote sync failed:', err);
    }
  }
  return next;
};

export const loadAssignments = (): Assignment[] =>
  loadCache<Assignment[]>(ASS_KEY, []).filter((a) => a.id !== GDRIVE_CONFIG_DOC_ID);
export const loadSubmissions = (): Submission[] => loadCache(SUB_KEY, []);

const saveAssignmentRemote = async (assignment: Assignment) => {
  if (!firebaseAvailable()) return;
  await setDoc(doc(db, ASS_COLLECTION, assignment.id), cleanForFirestore(assignment));
};

const isExternalCloudUrl = (url?: string): boolean => {
  if (!url) return false;
  return /^https?:\/\//i.test(url) && !/^https?:\/\/krujames\.school\.local\//i.test(url);
};

const saveSubmissionRemote = async (submission: Submission) => {
  if (!firebaseAvailable()) return;
  const remote = { ...submission };
  // นโยบายความจำระดับองค์กร (Zero-Bloat Firestore Policy):
  // Cloud Firestore เก็บเฉพาะข้อมูลขนาดเบา (< 1 KB ต่อชิ้น) เช่น รหัสนักเรียน คะแนน ข้อเสนอแนะ และลิงก์ Google Drive
  // ห้ามบันทึกไฟล์ไบนารี/ภาพ base64 ลงใน Cloud Firestore โดยเด็ดขาด 100%!
  // ยกเว้นคำตอบใบงานโต้ตอบออนไลน์ (JSON ข้อความล้วน ~1-4 KB) เพื่อให้เครื่องครูตรวจและตัดคะแนนเข้า ปพ.5 อัตโนมัติได้
  if (!isInteractiveWorksheetPayload(submission)) {
    delete remote.contentData;
  }
  await setDoc(doc(db, SUB_COLLECTION, submission.id), cleanForFirestore(remote));
};

/** ดึงรายการงานกลาง และซิงก์ค่าตั้งค่า Google Drive Bridge จากครูไปยังเครื่องนักเรียนอัตโนมัติ */
export const fetchAssignmentsFromFirebase = async (): Promise<Assignment[]> => {
  if (!firebaseAvailable()) return loadAssignments();
  try {
    const snap = await getDocs(collection(db, ASS_COLLECTION));
    const allDocs = snap.docs.map((item) => item.data() as Assignment);
    const configDoc = allDocs.find((item) => item.id === GDRIVE_CONFIG_DOC_ID);
    if (configDoc?.description) {
      try {
        const parsed = JSON.parse(configDoc.description) as Partial<GoogleDriveBridgeConfig>;
        if (parsed && typeof parsed === 'object') {
          cache(GDRIVE_CONFIG_KEY, {
            ...loadGoogleDriveBridgeConfig(),
            ...parsed,
          });
        }
      } catch {
        // ignore invalid config JSON
      }
    }
    const remote = allDocs.filter((item) => item.id !== GDRIVE_CONFIG_DOC_ID);
    if (remote.length > 0) {
      const sorted = remote.sort((a, b) => b.createdAt - a.createdAt);
      cache(ASS_KEY, sorted);
      return sorted;
    }
    const local = loadAssignments();
    if (local.length > 0) {
      if (!isVerifiedAdminAuthed() && getAdminSession()) {
        await validateAdminSession();
      }
      if (isVerifiedAdminAuthed()) {
        await Promise.all(local.map(saveAssignmentRemote));
      }
    }
    return local;
  } catch (error) {
    console.warn('fetch assignments failed, using local cache', error);
    return loadAssignments();
  }
};

const getActiveSessionStudentIds = (): string[] => {
  const ids: string[] = [];
  try {
    if (typeof sessionStorage === 'undefined') return ids;
    for (const key of ['current_student', 'current_partner']) {
      const raw = sessionStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { id?: string; accountType?: string };
      if (parsed?.id && parsed.accountType === 'student') {
        ids.push(parsed.id);
      }
    }
  } catch {
    // ignore storage errors
  }
  return Array.from(new Set(ids));
};

export interface FetchSubmissionsOptions {
  studentId?: string;
  classroom?: string;
}

/**
 * ดึงงานที่ส่งจาก Firebase แบบจำกัดขอบเขต (scoped query)
 * - หากส่ง studentId หรือมี session นักเรียนอยู่ (ไม่ใช่ครู) จะ query เฉพาะ where('studentId', ...)
 *   เพื่อลดการอ่านทั้งโรงเรียนหลายหมื่นครั้งและกันข้อมูลรั่วข้ามคนบนเครื่องคอมพ์ร่วม
 * - หากเป็นครูจะดึงตาม classroom หรือทั้งหมดตาม options
 */
export const fetchSubmissionsFromFirebase = async (
  options?: FetchSubmissionsOptions,
): Promise<Submission[]> => {
  if (!firebaseAvailable()) {
    const local = loadSubmissions();
    if (options?.studentId) return local.filter((s) => s.studentId === options.studentId);
    if (options?.classroom) return local.filter((s) => s.classroom === options.classroom);
    return local;
  }

  // หากเพิ่งรีเฟรชหน้าและมี candidate admin session ค้างอยู่ ให้รอ Firebase ยืนยันก่อนตัดสินสิทธิ์ครู
  if (!isVerifiedAdminAuthed() && getAdminSession()) {
    await validateAdminSession();
  }
  const isTeacher = isVerifiedAdminAuthed();
  const activeStudentIds = !isTeacher && !options?.studentId && !options?.classroom
    ? getActiveSessionStudentIds()
    : [];

  try {
    const subCol = collection(db, SUB_COLLECTION);
    let q;
    let isScopedToStudent = false;
    if (options?.studentId) {
      q = query(subCol, where('studentId', '==', options.studentId));
      isScopedToStudent = true;
    } else if (options?.classroom) {
      q = query(subCol, where('classroom', '==', options.classroom));
    } else if (activeStudentIds.length === 1) {
      q = query(subCol, where('studentId', '==', activeStudentIds[0]));
      isScopedToStudent = true;
    } else if (activeStudentIds.length > 1) {
      q = query(subCol, where('studentId', 'in', activeStudentIds.slice(0, 10)));
      isScopedToStudent = true;
    } else {
      q = subCol;
    }

    const snap = await getDocs(q);
    const remote = snap.docs.map((item) => {
      const data = item.data() as Submission;
      if (data.contentData && !isInteractiveWorksheetPayload(data)) {
        delete data.contentData;
        // อนุญาตให้เฉพาะครูทำความสะอาดฟิลด์ไบนารีค้างบนคลาวด์ ไม่ให้นักเรียนยิง updateDoc ใส่เอกสารคนอื่น
        if (isTeacher) {
          void updateDoc(item.ref, { contentData: deleteField() }).catch((err) => {
            console.warn('cleanup legacy binary submission field failed', err);
          });
        }
      }
      return data;
    });

    if (remote.length > 0) {
      const sorted = remote.sort((a, b) => b.submittedAt - a.submittedAt);
      if (isScopedToStudent) {
        // เก็บเฉพาะงานของนักเรียนคนปัจจุบันลง cache เพื่อกันข้อมูลคนอื่นค้างบนเครื่องร่วม
        cache(SUB_KEY, sorted);
      } else if (options?.classroom) {
        const otherClasses = loadSubmissions().filter((s) => s.classroom !== options.classroom);
        cache(SUB_KEY, [...sorted, ...otherClasses].sort((a, b) => b.submittedAt - a.submittedAt));
      } else {
        cache(SUB_KEY, sorted);
      }
      return sorted;
    }

    const local = loadSubmissions();
    if (!isScopedToStudent && isTeacher && local.length > 0 && !options?.classroom) {
      await Promise.all(local.map(saveSubmissionRemote));
    }
    if (options?.studentId) return local.filter((s) => s.studentId === options.studentId);
    if (activeStudentIds.length > 0) {
      const idSet = new Set(activeStudentIds);
      return local.filter((s) => idSet.has(s.studentId));
    }
    if (options?.classroom) return local.filter((s) => s.classroom === options.classroom);
    return local;
  } catch (error) {
    console.warn('fetch submissions failed, using local cache', error);
    const local = loadSubmissions();
    if (options?.studentId) return local.filter((s) => s.studentId === options.studentId);
    if (options?.classroom) return local.filter((s) => s.classroom === options.classroom);
    return local;
  }
};

export const createAssignment = async (
  data: Omit<Assignment, 'id' | 'createdAt'>,
): Promise<Assignment> => {
  if (data.targetType === 'specific_students' && !data.targetStudentIds?.length) throw new Error('กรุณาเลือกนักเรียนอย่างน้อย 1 คน');
  const assignment: Assignment = { ...data, id: uid(), createdAt: Date.now() };

  if (!assignment.linkedKnowledgeAssessmentId && !assignment.linkedPracticeAssessmentId && assignment.classroom && assignment.subject && assignment.indicatorId && assignment.category) {
    const groupId = assignment.id;
    const kMax = Math.max(0, assignment.knowledgeMaxScore || 0);
    const pMax = Math.max(0, assignment.practiceMaxScore || 0);
    if (kMax > 0) {
      assignment.linkedKnowledgeAssessmentId = createManualAssessment(
        assignment.classroom,
        assignment.subject,
        {
          title: assignment.title,
          indicatorId: assignment.indicatorId,
          category: 'k',
          maxScore: kMax,
          groupId,
          resourceUrl: assignment.resourceUrl,
          lessonPlanId: assignment.lessonPlanId,
        },
      ).id;
    }
    if (pMax > 0) {
      assignment.linkedPracticeAssessmentId = createManualAssessment(
        assignment.classroom,
        assignment.subject,
        {
          title: assignment.title,
          indicatorId: assignment.indicatorId,
          category: 'p',
          maxScore: pMax,
          groupId,
          resourceUrl: assignment.resourceUrl,
          lessonPlanId: assignment.lessonPlanId,
        },
      ).id;
    }
    // รองรับรายการรูปแบบเดิมที่เลือกหมวดเดียว
    if (kMax === 0 && pMax === 0) {
      const assessment = createManualAssessment(assignment.classroom, assignment.subject, {
        title: assignment.title,
        indicatorId: assignment.indicatorId,
        category: assignment.category,
        maxScore: assignment.maxScore,
        groupId,
        resourceUrl: assignment.resourceUrl,
        lessonPlanId: assignment.lessonPlanId,
      });
      assignment.linkedAssessmentId = assessment.id;
    }
  }

  const list = [assignment, ...loadAssignments()];
  cache(ASS_KEY, list);
  try {
    await saveAssignmentRemote(assignment);
    await writeAuditLog({
      action: 'create',
      entityType: 'assignment',
      entityId: assignment.id,
      classroom: assignment.classroom,
      subject: assignment.subject,
      summary: `สร้างงาน ${assignment.title}`,
      after: assignment,
    });
    return assignment;
  } catch (error) {
    cache(ASS_KEY, list.filter((item) => item.id !== assignment.id));
    throw error;
  }
};

export const deleteAssignment = async (id: string): Promise<void> => {
  const list = loadAssignments();
  const target = list.find((assignment) => assignment.id === id);
  if (firebaseAvailable()) await deleteDoc(doc(db, ASS_COLLECTION, id));
  cache(ASS_KEY, list.filter((assignment) => assignment.id !== id));
  if (target?.classroom && target.subject) {
    [
      target.linkedAssessmentId,
      target.linkedKnowledgeAssessmentId,
      target.linkedPracticeAssessmentId,
    ].filter((assessmentId): assessmentId is string => Boolean(assessmentId) && !list.some(a => a.id !== id && [a.linkedAssessmentId, a.linkedKnowledgeAssessmentId, a.linkedPracticeAssessmentId].includes(assessmentId)))
      .forEach((assessmentId) => {
        deleteManualAssessment(target.classroom, target.subject!, assessmentId);
      });
    await writeAuditLog({
      action: 'delete',
      entityType: 'assignment',
      entityId: target.id,
      classroom: target.classroom,
      subject: target.subject,
      summary: `ลบงาน ${target.title}`,
      before: target,
    });
  }
};

export const updateAssignment = async (id: string, patch: Partial<Assignment>): Promise<Assignment | null> => {
  const list = loadAssignments();
  const index = list.findIndex((assignment) => assignment.id === id);
  if (index === -1) return null;
  const before = { ...list[index] };
  const updated = { ...before, ...patch };
  await saveAssignmentRemote(updated);
  list[index] = updated;
  cache(ASS_KEY, list);
  await writeAuditLog({
    action: 'update',
    entityType: 'assignment',
    entityId: updated.id,
    classroom: updated.classroom,
    subject: updated.subject,
    summary: `แก้ไขงาน ${updated.title}`,
    before,
    after: updated,
  });
  return updated;
};

/**
 * คำนวณระดับความพร้อมของผู้เรียน (Ability Tier) จากผลการเรียนในห้องเรียน
 */
export const calculateStudentAbilityTier = (classroom: string, studentIdentifier?: string | number): AbilityTier => {
  if (!classroom || !studentIdentifier) return 'proficient';
  try {
    const grades = loadGrades(classroom);
    const identifierStr = String(studentIdentifier);
    const student = grades.find((g) =>
      g.studentCode === identifierStr ||
      g.studentNo === Number(studentIdentifier) ||
      (typeof studentIdentifier === 'string' && (studentIdentifier.includes(g.name.replace(/\s/g, '')) || identifierStr === `${classroom}_${g.studentNo}_${g.name.replace(/\s/g, '')}`))
    );
    if (student) {
      const pct = computeTotal(student, classroom);
      if (typeof pct === 'number' && !Number.isNaN(pct)) {
        if (pct >= 80) return 'advanced';
        if (pct >= 65) return 'proficient';
        if (pct >= 45) return 'developing';
        return 'intervention';
      }
    }
  } catch (e) {
    console.warn('calculateStudentAbilityTier failed', e);
  }
  return 'proficient';
};

/**
 * แนะนำระดับความยากที่เหมาะสมกับผู้เรียน
 */
export const getRecommendedDifficulty = (tier: AbilityTier): AssignmentDifficulty => {
  if (tier === 'advanced') return 'advanced';
  if (tier === 'intervention' || tier === 'developing') return 'foundation';
  return 'standard';
};

/**
 * ดึงรายการงานสำหรับนักเรียนคนหนึ่งๆ โดยคำนึงถึงการมอบหมายงานเฉพาะบุคคล
 */
/**
 * ตรวจว่างานชิ้นนี้เปิดสั่งให้นักเรียนเห็นจริงหรือไม่
 * - งานที่ตั้ง isDraft: true จะซ่อนจากฝั่งนักเรียน
 * - งานตัวอย่างที่ระบบ seed ไว้ (createdBy === 'system-seed-2569') จะซ่อนเป็นแบบร่างจนกว่าครูจะกดเปิดสั่งงาน (isDraft: false)
 */
export const isAssignmentPublishedForStudents = (assignment: Assignment): boolean => {
  if (assignment.isDraft === true) return false;
  if (assignment.createdBy === 'system-seed-2569' && assignment.isDraft !== false) return false;
  return true;
};

/**
 * สร้างข้อความสรุปรายชื่อนักเรียนที่ยังไม่ส่งงาน (ค้างงาน) พร้อมคัดลอกส่งแชทกลุ่ม LINE / Messenger
 */
export const formatMissingStudentsMessage = (assignment: Assignment): string => {
  const classroom = assignment.classroom || 'ทุกห้อง';
  const roster = assignment.classroom ? loadRoster(assignment.classroom) : [];
  const subs = getSubmissionsByAssignment(assignment.id);
  const submittedNos = new Set(subs.map((s) => Number(s.studentNo)).filter(Number.isFinite));
  const submittedNames = new Set(subs.map((s) => s.studentName.replace(/\s+/g, '')));
  const missing = roster.filter((student) => (
    !submittedNos.has(student.no) && !submittedNames.has(student.name.replace(/\s+/g, ''))
  ));
  const header = `📌 แจ้งเตือนงานค้าง — ${classroom}\n📝 ${assignment.title}${assignment.dueDate ? ` (กำหนดส่ง ${assignment.dueDate})` : ''}`;
  if (roster.length === 0) {
    return `${header}\nส่งแล้ว ${subs.length} คน`;
  }
  if (missing.length === 0) {
    return `${header}\n🎉 ส่งครบทุกคนแล้ว (${subs.length}/${roster.length} คน)`;
  }
  const lines = missing.map((s) => `• เลขที่ ${s.no} ${s.name}`);
  return `${header}\nส่งแล้ว ${roster.length - missing.length}/${roster.length} คน | ยังไม่ส่ง ${missing.length} คน:\n${lines.join('\n')}\n\n🔗 ส่งงานได้ที่เว็บห้องเรียนครูเจมส์ครับ`;
};

export const getAssignmentsForStudent = (
  classroom: string,
  studentId?: string,
  studentNo?: number,
): Assignment[] => {
  const all = loadAssignments().filter(
    (assignment) => isAssignmentPublishedForStudents(assignment) && (!assignment.classroom || assignment.classroom === classroom)
  );
  if (!studentId && studentNo === undefined) {
    return all.filter(a => !a.targetType || a.targetType === 'all');
  }
  const studentCode = loadRoster(classroom).find(s => studentId === s.studentCode || studentId === `${classroom}_${s.no}_${s.name.replace(/\s/g, '')}`)?.studentCode;

  const studentTier = calculateStudentAbilityTier(classroom, studentId || studentNo);

  return all.filter((assignment) => {
    // 1. ถ้าระบุตัวนักเรียนเฉพาะเจาะจง (Specific Students)
    if (assignment.targetType === 'specific_students') {
      const targets = assignment.targetStudentIds || [];
      if (targets.length === 0) return false;
      return targets.some((target) => {
        const t = String(target).trim();
        if (!t) return false;
        if (studentNo !== undefined && (t === String(studentNo) || t === `no_${studentNo}` || t === `#${studentNo}`)) {
          return true;
        }
        if (studentId) {
          if (t === studentId || t === studentCode) return true;
          const parts = studentId.split('_');
          const noPart = parts[1];
          const namePart = parts.slice(2).join('_');
          if (noPart && (t === noPart || t === `no_${noPart}`)) return true;
          if (namePart && t === namePart) return true;
        }
        return false;
      });
    }

    // 2. ถ้ามอบหมายตามกลุ่มความสามารถ (Ability Tier)
    if (assignment.targetType === 'ability_tier' && assignment.targetTier) {
      return assignment.targetTier === studentTier;
    }

    // 3. ทั่วไป: ทุกคนเห็นได้
    return true;
  });
};

/**
 * ตัวช่วยสร้างชุดงาน 3 ระดับ (Differentiated 3-Tier Assignment Pack) อัตโนมัติในคลิกเดียว
 */
export const generate3TierAssignments = async (options: {
  classroom: string;
  subject: Subject;
  indicatorId: string;
  topic: string;
  dueDate: string;
  lessonPlanId?: string;
  category?: AssessmentCategory;
  knowledgeMaxScore?: number;
  practiceMaxScore?: number;
  resourceUrl?: string;
}): Promise<Assignment[]> => {
  const kMax = options.knowledgeMaxScore ?? 5;
  const pMax = options.practiceMaxScore ?? 5;
  const cat = options.category ?? 'k';

  // 1. ระดับพื้นฐาน (Foundation Tier) - มีคำใบ้ช่วยฝึกทีละขั้น
  const foundationDraft: Omit<Assignment, 'id' | 'createdAt'> = {
    title: `[ระดับพื้นฐาน] ${options.topic}`,
    description: `ฝึกความรู้และทักษะพื้นฐานเรื่อง "${options.topic}" เน้นทำความเข้าใจแนวคิดหลัก ทำตามตัวอย่างและศึกษาคำใบ้ช่วยคิดทีละขั้นตอน`,
    classroom: options.classroom,
    subject: options.subject,
    indicatorId: options.indicatorId,
    lessonPlanId: options.lessonPlanId,
    category: cat,
    dueDate: options.dueDate,
    maxScore: kMax + pMax,
    knowledgeMaxScore: kMax,
    practiceMaxScore: pMax,
    resourceUrl: options.resourceUrl,
    difficulty: 'foundation',
    targetType: 'all',
    targetTier: 'developing',
    recommendedReason: 'เหมาะสำหรับผู้ที่ต้องการทบทวนและปูพื้นฐานความเข้าใจ มีคำใบ้ช่วยทีละขั้น',
    hints: [
      'ขั้นตอนที่ 1: ทบทวนคำศัพท์และตัวอย่างจากสไลด์บทเรียนในระบบ',
      'ขั้นตอนที่ 2: เริ่มต้นทดลองจากโจทย์ข้อที่ง่ายที่สุดตามตัวอย่างก่อน',
      'ขั้นตอนที่ 3: ตรวจสอบความถูกต้องของคำตอบก่อนกดยืนยันส่งงาน',
    ],
    createdBy: 'teacher',
  };

  // 2. ระดับมาตรฐาน (Standard Tier) - ตรงตามตัวชี้วัดหลักสูตร
  const standardDraft: Omit<Assignment, 'id' | 'createdAt'> = {
    title: `[ระดับมาตรฐาน] ${options.topic}`,
    description: `ภารกิจฝึกปฏิบัติและประยุกต์ใช้ความรู้เรื่อง "${options.topic}" เพื่อแก้ปัญหาตามเกณฑ์ตัวชี้วัดมาตรฐานของหลักสูตร`,
    classroom: options.classroom,
    subject: options.subject,
    indicatorId: options.indicatorId,
    lessonPlanId: options.lessonPlanId,
    category: cat,
    dueDate: options.dueDate,
    maxScore: kMax + pMax,
    knowledgeMaxScore: kMax,
    practiceMaxScore: pMax,
    resourceUrl: options.resourceUrl,
    difficulty: 'standard',
    targetType: 'all',
    targetTier: 'proficient',
    recommendedReason: 'ภารกิจระดับมาตรฐานตามเกณฑ์ตัวชี้วัด สพฐ.',
    hints: [
      'แนะนำให้วางแผนลำดับขั้นตอนก่อนลงมือปฏิบัติ และทดสอบด้วยตนเองอย่างน้อย 1 ครั้ง',
    ],
    createdBy: 'teacher',
  };

  // 3. ระดับท้าทายต่อยอด (Advanced Tier) - แก้ปัญหาเชิงลึก & Bonus XP
  const advancedDraft: Omit<Assignment, 'id' | 'createdAt'> = {
    title: `[ระดับท้าทาย] ${options.topic} (ต่อยอดสร้างสรรค์)`,
    description: `ภารกิจท้าทายความคิดสร้างสรรค์เรื่อง "${options.topic}" แก้ปัญหาในชีวิตจริง ออกแบบแนวคิดใหม่ หรือสร้างนวัตกรรม พร้อมรับ Bonus XP เพิ่มเติม`,
    classroom: options.classroom,
    subject: options.subject,
    indicatorId: options.indicatorId,
    lessonPlanId: options.lessonPlanId,
    category: cat,
    dueDate: options.dueDate,
    maxScore: kMax + pMax,
    knowledgeMaxScore: kMax,
    practiceMaxScore: pMax,
    resourceUrl: options.resourceUrl,
    difficulty: 'advanced',
    targetType: 'all',
    targetTier: 'advanced',
    bonusPoints: 2,
    recommendedReason: 'เหมาะสำหรับผู้ที่มีทักษะคล่องแคล่วและต้องการความท้าทายระดับสูง พร้อมรับ Bonus XP',
    hints: [
      'ลองคิดค้นฟังก์ชันหรือเพิ่มลูกเล่นพิเศษที่แตกต่างจากตัวอย่างในบทเรียน',
      'เขียนสรุปแนวคิดการออกแบบ (Design Rationale) แนบมาพร้อมผลงาน',
    ],
    createdBy: 'teacher',
  };

  if (options.classroom === 'ป.1' && /ลำดับ|ขั้นตอน/.test(options.topic)) {
    foundationDraft.description = 'เรียงขั้นตอนแปรงฟัน 3 ขั้นให้ถูกต้อง: แปรงฟัน / บ้วนปาก / บีบยาสีฟัน เขียนเป็น 1 → 2 → 3 แล้วบอกว่าเหตุใดต้องเริ่มขั้นตอนนั้น';
    foundationDraft.hints = ['เริ่มด้วยเตรียมแปรงและบีบยาสีฟัน', 'ลองทำท่าประกอบทีละขั้น ก่อนเรียงคำตอบ'];
    standardDraft.description = 'เขียนขั้นตอนเตรียมตัวมาโรงเรียน 5 ขั้น เรียงตั้งแต่ตื่นนอนจนพร้อมออกจากบ้าน แล้วอธิบายว่าถ้าสลับสองขั้นจะเกิดอะไรขึ้น';
    advancedDraft.description = 'ตรวจลำดับนี้: ใส่รองเท้า → ใส่ถุงเท้า → เดินออกจากบ้าน แก้ให้ถูกต้อง อธิบายเหตุผล แล้วสร้างลำดับกิจวัตรของตนเองอีก 5 ขั้น';
    for (const draft of [foundationDraft, standardDraft, advancedDraft]) draft.description += '\nเกณฑ์ร่วม: K 5 คะแนน อธิบายเหตุผลของลำดับได้ / P 5 คะแนน เรียงขั้นตอนและตรวจแก้ได้';
  }
  const packId = uid();
  for (const draft of [foundationDraft, standardDraft, advancedDraft]) {
    draft.personalizedPackId = packId;
    draft.bonusPoints = undefined;
    draft.description = draft.description.replace(' พร้อมรับ Bonus XP เพิ่มเติม', '');
    draft.recommendedReason = 'งานในชุดเดียวกัน เลือกทำหนึ่งทางเลือก ใช้เกณฑ์คะแนนเดียวกัน และใช้คำใบ้ได้โดยไม่หักคะแนน';
  }
  const a1 = await createAssignment(foundationDraft);
  for (const draft of [standardDraft, advancedDraft]) {
    draft.linkedKnowledgeAssessmentId = a1.linkedKnowledgeAssessmentId;
    draft.linkedPracticeAssessmentId = a1.linkedPracticeAssessmentId;
  }
  const a2 = await createAssignment(standardDraft);
  const a3 = await createAssignment(advancedDraft);

  return [a1, a2, a3];
};

/** Recommend from the most recent reviewed work for this skill, never total grades. */
export const recommendAssignment = (assignment: Assignment, studentId: string): { difficulty: AssignmentDifficulty; reason: string } => {
  const related = new Set(loadAssignments().filter(a => a.classroom === assignment.classroom && a.subject === assignment.subject && a.indicatorId === assignment.indicatorId).map(a => a.id));
  const previous = loadSubmissions().filter(s => s.studentId === studentId && related.has(s.assignmentId) && s.reviewedAt && Number.isFinite(s.score)).sort((a,b) => (b.reviewedAt || 0) - (a.reviewedAt || 0))[0];
  const task = previous && loadAssignments().find(a => a.id === previous.assignmentId);
  if (!task || task.maxScore <= 0) return { difficulty: 'standard', reason: 'ยังไม่มีผลประเมินทักษะนี้ เริ่มฝึกด้วยตนเองหรือเลือกตัวช่วยได้' };
  const ratio = previous.score! / task.maxScore;
  return { difficulty: ratio >= .8 ? 'advanced' : ratio >= .5 ? 'standard' : 'foundation', reason: `แนะนำจากงานล่าสุดในตัวชี้วัดนี้ (${previous.score}/${task.maxScore}) เปลี่ยนทางเลือกได้` };
};

/** จัดรูปแบบ URL ให้อยู่ในรูปสมบูรณ์ ป้องกัน browser เปิดเป็น relative link */
export const normalizeHomeworkUrl = (url?: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

/** ตรวจสอบความถูกต้องของ URL ลิงก์ผลงาน (ต้องเป็น http/https, มี hostname โดเมนที่ถูกต้อง เช่น canva.com, scratch.mit.edu) */
export const isValidSubmissionUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const normalized = normalizeHomeworkUrl(trimmed);
  try {
    const parsed = new URL(normalized);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const hostname = parsed.hostname.toLowerCase();
    // ป้องกัน localhost หรือคำโดดๆ เช่น asdasd, test
    if (!hostname.includes('.') || hostname === 'localhost') return false;
    const parts = hostname.split('.');
    if (parts.length < 2) return false;
    const tld = parts[parts.length - 1];
    // TLD ต้องเป็นตัวอักษรอย่างน้อย 2 ตัว และส่วนประกอบชื่อโดเมนไม่ว่างเปล่า
    if (!tld || tld.length < 2 || !/^[a-z]{2,}$/i.test(tld)) return false;
    if (parts.some((p) => p.length === 0)) return false;
    return true;
  } catch {
    return false;
  }
};

/** สร้างลิงก์ระบบส่งงานภายในโรงเรียนอัตโนมัติ (สำหรับนักเรียนที่ไม่มี Gmail / ไม่ใช้โทรศัพท์) */
export const buildDirectSubmissionPortalUrl = (
  assignmentId: string,
  studentId: string,
  fileName = 'student-work',
  mode: 'direct-file' | 'workstation' = 'direct-file',
): string => {
  const safeAssign = encodeURIComponent(assignmentId || 'task');
  const safeStudent = encodeURIComponent(studentId || 'student');
  const safeName = encodeURIComponent(fileName.replace(/\s+/g, '-').slice(0, 80) || 'work');
  return `https://krujames.school.local/${mode}/${safeAssign}/${safeStudent}/${safeName}`;
};

export const isDirectPortalSubmissionUrl = (url?: string): boolean => {
  if (!url) return false;
  return /^https?:\/\/krujames\.school\.local\/(direct-file|workstation)\//i.test(url.trim());
};

const readBlobAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ได้'));
    reader.readAsDataURL(blob);
  });

const compressImageFileToDataUrl = async (file: Blob, maxDim = 680, quality = 0.52): Promise<{ dataUrl: string; mimeType: string }> => {
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/png' };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width || 640;
        let height = img.naturalHeight || img.height || 480;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/png' });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        let compressed = canvas.toDataURL('image/webp', quality);
        let outMime = 'image/webp';
        if (!compressed.startsWith('data:image/webp') || compressed.length > 95_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.48);
          outMime = 'image/jpeg';
        }
        if (compressed.length > 110_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.36);
          outMime = 'image/jpeg';
        }
        resolve({ dataUrl: compressed, mimeType: outMime });
      } catch {
        resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/png' });
      }
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/png' });
    img.src = rawDataUrl;
  });
};

/**
 * สร้างโค้ด Google Apps Script สำเร็จรูปสำหรับให้คุณครูวางใน script.google.com
 * เพื่อให้เด็กส่งไฟล์เข้า Google Drive ของครูได้โดยตรง (ใช้พื้นที่ Google Drive ฟรี 15 GB ของครู ไม่เปลืองความจำเว็บ และเด็กไม่ต้องมี Gmail!)
 */
export const getGoogleDriveAppsScriptTemplate = (sharedFolderUrl = ''): string => {
  const folderPathMatch = sharedFolderUrl.match(/\/folders\/([a-zA-Z0-9_-]{8,})/);
  const tokenMatch = sharedFolderUrl.match(/[-\w]{25,}/);
  const defaultFolderId = folderPathMatch ? folderPathMatch[1] : tokenMatch ? tokenMatch[0] : '';
  return `// ============================================================================
// ☁️ ระบบรับไฟล์งานนักเรียนเข้า Google Drive ของครูเจมส์โดยตรง (KruJames Drive Bridge)
// เด็กไม่ต้องล็อกอิน Gmail • ไม่ต้องใช้โทรศัพท์ • ไม่เปลืองความจำฐานข้อมูลเว็บไซต์ (เก็บเฉพาะลิงก์!)
// ============================================================================
// วิธีติดตั้ง (ทำครั้งเดียวใช้ได้ตลอดปี):
// 1. เข้าเว็บ https://script.google.com ด้วยบัญชี Gmail ของคุณครู -> กด "โปรเจกต์ใหม่ (New project)"
// 2. ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดนี้ลงไป -> กดปุ่มรูปแผ่นดิสก์ (บันทึก)
// 3. กดปุ่มสีน้ำเงินมุมขวาบน "การทำให้ใช้งานได้ (Deploy)" -> "การทำให้ใช้งานได้รายการใหม่ (New deployment)"
// 4. กดรูปเฟือง -> เลือก "เว็บแอป (Web app)"
//    - ดำเนินการในฐานะ (Execute as): เลือก "ฉัน (Me)"
//    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): เลือก "ทุกคน (Anyone)"  <-- สำคัญมาก เพื่อให้เด็กส่งได้โดยไม่ต้องล็อกอิน Gmail
// 5. กด "การทำให้ใช้งานได้ (Deploy)" -> กดอนุญาตสิทธิ์ (Authorize access) -> คัดลอก "URL ของเว็บแอป" มาวางในหน้าเว็บครูเจมส์!

const ROOT_FOLDER_ID = "${defaultFolderId}"; // หากว่างไว้ ระบบจะสร้างโฟลเดอร์ชื่อ "งานนักเรียน_KruJamesOnCom" ใน Google Drive ให้อัตโนมัติ
const SHARED_SECRET = ""; // (แนะนำ) ใส่รหัสลับร่วมให้ตรงกับตั้งค่าเว็บครู เช่น "kmd-2569-secret" เพื่อกันคนนอกอัปโหลด
const MAX_UPLOAD_BYTES = 35 * 1024 * 1024; // จำกัดขนาดไม่เกิน 35 MB ต่อไฟล์
const ALLOWED_MIME_RE = /^(image\\/(png|jpeg|jpg|webp|gif|bmp)|application\\/pdf|text\\/(plain|csv)|application\\/(zip|x-zip-compressed)|application\\/msword|application\\/vnd\\.openxmlformats-officedocument\\.|application\\/vnd\\.ms-)/i;
const BLOCKED_EXT_RE = /\\.(html?|xhtml|svg|js|mjs|exe|msi|bat|cmd|sh|ps1|vbs|scr|php)$/i;

function sanitizeName(name, fallback) {
  return String(name || fallback).replace(/[\\\\/:*?"<>|]+/g, "_").trim().slice(0, 120) || fallback;
}

function getOrCreateSubFolder(parent, name) {
  const safeName = sanitizeName(name, "ทั่วไป");
  const iter = parent.getFoldersByName(safeName);
  if (iter.hasNext()) return iter.next();
  return parent.createFolder(safeName);
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    if (SHARED_SECRET && String(payload.secret || "") !== SHARED_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: "unauthorized"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const fileName = sanitizeName(payload.fileName, "work.png");
    const mimeType = String(payload.mimeType || "application/octet-stream").split(";")[0].trim();
    if (BLOCKED_EXT_RE.test(fileName) || !ALLOWED_MIME_RE.test(mimeType)) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: "unsupported_file_type"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const base64Data = String(payload.base64Data || "").replace(/^data:[^;]+;base64,/, "");
    const decoded = Utilities.base64Decode(base64Data);
    if (!decoded || decoded.length === 0 || decoded.length > MAX_UPLOAD_BYTES) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: "file_size_out_of_bounds"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    let rootFolder;
    if (ROOT_FOLDER_ID && ROOT_FOLDER_ID.length > 10) {
      rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
    } else {
      const iter = DriveApp.getFoldersByName("งานนักเรียน_KruJamesOnCom");
      rootFolder = iter.hasNext() ? iter.next() : DriveApp.createFolder("งานนักเรียน_KruJamesOnCom");
    }

    const classFolder = getOrCreateSubFolder(rootFolder, payload.classroom || "รวมชั้นเรียน");
    const taskFolder = getOrCreateSubFolder(classFolder, payload.assignmentTitle || "ใบงาน");

    const blob = Utilities.newBlob(decoded, mimeType, fileName);
    const file = taskFolder.createFile(blob);
    try {
      // เปิดสิทธิ์ดูผ่านลิงก์เฉพาะเมื่อไม่ได้ตั้งโหมด private ภายในองค์กร
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {
      // กรณีบัญชีองค์กรจำกัดสิทธิ์สาธารณะ ลิงก์ยังเปิดได้โดยครูเจ้าของไดรฟ์
    }

    const fileId = file.getId();
    const fileUrl = "https://drive.google.com/file/d/" + fileId + "/view?usp=sharing";

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      fileId: fileId,
      fileUrl: fileUrl,
      fileName: file.getName()
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}`;
};

/**
 * อัปโหลดไฟล์ของนักเรียนพุ่งตรงเข้า Google Drive ของคุณครูผ่าน Apps Script Web App
 * คืนค่าลิงก์ https://drive.google.com/file/d/.../view เมื่อสำเร็จ (ไม่ต้องเก็บไฟล์ในเว็บเลย!)
 */
export const uploadFileToTeacherGoogleDrive = async (
  file: Blob,
  meta: {
    fileName: string;
    mimeType: string;
    classroom: string;
    assignmentTitle?: string;
    studentNo?: number;
    studentName?: string;
    studentId: string;
  },
): Promise<string | null> => {
  const config = loadGoogleDriveBridgeConfig();
  const scriptUrl = config.scriptWebAppUrl?.trim();
  if (!scriptUrl || !/^https:\/\/script\.google\.com\/macros\/s\//i.test(scriptUrl)) {
    return null;
  }

  const validation = validateDirectUploadFile(meta.fileName, meta.mimeType, file.size, MAX_DRIVE_UPLOAD_BYTES);
  if (!validation.valid) {
    throw new Error(validation.reason || 'ไฟล์ไม่ผ่านการตรวจสอบความปลอดภัย');
  }

  const dataUrl = await readBlobAsDataUrl(file);
  const base64Data = dataUrl.replace(/^data:[^;]+;base64,/, '');
  const prefixNo = meta.studentNo ? `เลขที่${String(meta.studentNo).padStart(2, '0')}_` : '';
  const prefixName = meta.studentName ? `${meta.studentName.replace(/\s+/g, '_')}_` : '';
  const cleanFileName = `${prefixNo}${prefixName}${meta.fileName}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'text/plain;charset=utf-8' };
    const sharedSecret = config.sharedSecret?.trim();
    const res = await fetch(scriptUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fileName: cleanFileName,
        mimeType: meta.mimeType,
        classroom: meta.classroom,
        assignmentTitle: meta.assignmentTitle || 'ใบงาน',
        studentId: meta.studentId,
        base64Data,
        ...(sharedSecret ? { secret: sharedSecret } : {}),
      }),
      signal: controller.signal,
    });
    const json = (await res.json()) as { ok?: boolean; fileUrl?: string; error?: string };
    if (json?.ok && json.fileUrl && /^https:\/\/drive\.google\.com\//i.test(json.fileUrl)) {
      return json.fileUrl;
    }
    return null;
  } catch (err) {
    console.warn('Google Drive Bridge upload failed, falling back:', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** คำนวณขนาดความจำที่ใช้เก็บไฟล์สำรองในระบบ เพื่อแสดงให้ครูเห็นและกดล้างความจำได้ */
export const getSubmissionStorageUsageSummary = (): {
  totalSubmissions: number;
  cloudLinkCount: number;
  embeddedBinaryCount: number;
  embeddedBinaryKB: number;
  driveLinkedCount: number;
  inlineFallbackCount: number;
  inlineBytesApprox: number;
  inlineKB: number;
} => {
  const subs = loadSubmissions();
  let driveLinkedCount = 0;
  let inlineFallbackCount = 0;
  let inlineBytesApprox = 0;
  for (const s of subs) {
    if (s.contentUrl && isExternalCloudUrl(s.contentUrl)) {
      driveLinkedCount += 1;
    }
    if (s.contentData && s.contentData.length > 0 && !isInteractiveWorksheetPayload(s)) {
      inlineFallbackCount += 1;
      inlineBytesApprox += s.contentData.length;
    }
  }
  const inlineKB = Math.round((inlineBytesApprox / 1024) * 10) / 10;
  return {
    totalSubmissions: subs.length,
    cloudLinkCount: driveLinkedCount,
    embeddedBinaryCount: inlineFallbackCount,
    embeddedBinaryKB: inlineKB,
    driveLinkedCount,
    inlineFallbackCount,
    inlineBytesApprox,
    inlineKB,
  };
};

/** ล้างข้อมูลไบนารีสำรอง (contentData) ออกจากความจำเว็บ โดยคงคะแนนและลิงก์งานไว้ครบ 100% */
export const purgeSubmissionBinaryCache = async (
  onlyReviewed = false,
): Promise<{ purgedCount: number; freedKB: number }> => {
  const subs = loadSubmissions();
  let purgedCount = 0;
  let freedBytes = 0;
  const updated = subs.map((s) => {
    if (!s.contentData || isInteractiveWorksheetPayload(s)) return s;
    if (onlyReviewed && !s.reviewedAt && !isExternalCloudUrl(s.contentUrl)) return s;
    purgedCount += 1;
    freedBytes += s.contentData.length;
    const cleaned: Submission = { ...s };
    delete cleaned.contentData;
    return cleaned;
  });
  cache(SUB_KEY, updated);
  if (firebaseAvailable() && purgedCount > 0) {
    await Promise.all(
      updated
        .filter((_, idx) => subs[idx]?.contentData && !updated[idx]?.contentData)
        .map((s) => saveSubmissionRemote(s)),
    );
  }
  return {
    purgedCount,
    freedKB: Math.round((freedBytes / 1024) * 10) / 10,
  };
};

/**
 * แปลงไฟล์ภาพแคปหน้าจอ / ไฟล์โปรเจกต์จากคอมพิวเตอร์โรงเรียนให้พร้อมส่งทันทีโดยไม่ต้องใช้ Gmail ของนักเรียน:
 * 1) หากครูตั้งค่า Google Drive Bridge ไว้ -> อัปโหลดเข้า Google Drive ของครูโดยตรง ได้ลิงก์ https://drive.google.com/... และไม่เก็บไฟล์ในเว็บเลย (ใช้ความจำเว็บ 0 KB!)
 * 2) หากเปิด Firebase Storage ไว้ -> อัปโหลดขึ้น Cloud Storage และเก็บเฉพาะลิงก์ (ใช้ความจำฐานข้อมูล 0 KB!)
 * 3) กรณีสำรอง (ยังไม่ผูก Google Drive) -> บีบอัดภาพขนาดจิ๋วประหยัดความจำพิเศษ (Ultra-Light ~15-25 KB)
 */
export const prepareDirectStudentSubmissionFile = async (
  file: File | Blob,
  options: {
    studentId: string;
    studentName?: string;
    studentNo?: number;
    classroom: string;
    assignmentId: string;
    assignmentTitle?: string;
    fileName?: string;
  },
): Promise<{
  contentData: string;
  contentUrl: string;
  attachmentFileName: string;
  attachmentMimeType: string;
  uploadedToDrive: boolean;
}> => {
  const originalName =
    options.fileName ||
    (file instanceof File && file.name ? file.name : `screenshot-${Date.now()}.png`);
  const mimeType = file.type || 'application/octet-stream';
  const fileCheck = validateDirectUploadFile(originalName, mimeType, file.size, MAX_DRIVE_UPLOAD_BYTES);
  if (!fileCheck.valid) {
    throw new Error(fileCheck.reason || 'ไฟล์ไม่ผ่านการตรวจสอบความปลอดภัย');
  }
  const isImage = mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(originalName);
  const gdriveConfig = loadGoogleDriveBridgeConfig();

  // 1. ลองอัปโหลดเข้า Google Drive กลางของคุณครูก่อนเป็นอันดับแรก (รองรับไฟล์ใหญ่ถึง 15 MB และไม่เปลืองความจำเว็บเลย!)
  if (gdriveConfig.scriptWebAppUrl) {
    const uploadBlob = isImage
      ? await (async () => {
          const c = await compressImageFileToDataUrl(file, 1280, 0.8);
          const res = await fetch(c.dataUrl);
          return await res.blob();
        })()
      : file;

    const driveUrl = await uploadFileToTeacherGoogleDrive(uploadBlob, {
      fileName: originalName,
      mimeType: isImage ? 'image/jpeg' : mimeType,
      classroom: options.classroom,
      assignmentTitle: options.assignmentTitle,
      studentNo: options.studentNo,
      studentName: options.studentName,
      studentId: options.studentId,
    });

    if (driveUrl) {
      return {
        contentData: '', // ไม่เก็บไฟล์ลงฐานข้อมูลเว็บเลย ประหยัดความจำ 100%!
        contentUrl: driveUrl,
        attachmentFileName: originalName,
        attachmentMimeType: mimeType,
        uploadedToDrive: true,
      };
    }
  }

  // 2. ลองอัปโหลดขึ้น Firebase Storage (หากสำเร็จ จะได้ลิงก์ Cloud และไม่เก็บไฟล์ลง Firestore!)
  try {
    const safePath = `homework_uploads/${encodeURIComponent(options.classroom || 'class')}/${encodeURIComponent(options.assignmentId)}/${encodeURIComponent(options.studentId)}_${Date.now()}_${originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const storageRef = ref(storage, safePath);
    const uploadPromise = (async () => {
      await uploadBytes(storageRef, file, { contentType: mimeType });
      return await getDownloadURL(storageRef);
    })();
    const timeoutPromise = new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error('storage-timeout')), 2500),
    );
    const remoteUrl = await Promise.race([uploadPromise, timeoutPromise]);
    if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
      return {
        contentData: '', // ได้ลิงก์ Cloud แล้ว ไม่ต้องเก็บ base64 ในฐานข้อมูล!
        contentUrl: remoteUrl,
        attachmentFileName: originalName,
        attachmentMimeType: mimeType,
        uploadedToDrive: true,
      };
    }
  } catch {
    // ไปยังโหมดประหยัดความจำสำรอง
  }

  // 3. โหมดสำรอง (กรณีครูยังไม่ได้ผูก Google Drive Bridge): บีบอัดภาพขนาดประหยัดความจำสูงสุด (~15-25 KB)
  let contentData = '';
  let finalMimeType = mimeType;

  if (isImage) {
    const compressed = await compressImageFileToDataUrl(file, 640, 0.5);
    contentData = compressed.dataUrl;
    finalMimeType = compressed.mimeType;
  } else {
    if (file.size > 90 * 1024) {
      throw new Error(
        `ขณะนี้คุณครูยังไม่ได้เชื่อมโฟลเดอร์ Google Drive กลาง จึงแนบไฟล์ตรงได้เฉพาะไฟล์เล็กไม่เกิน 90 KB หรือใช้ปุ่ม "📸 แคปหน้าจอโปรแกรม (ประหยัดความจำ)" แทนครับ`,
      );
    }
    contentData = await readBlobAsDataUrl(file);
  }

  if (contentData.length > MAX_FIRESTORE_CONTENT_DATA_LEN) {
    throw new Error('ขนาดข้อมูลเกินขีดจำกัดประหยัดความจำ กรุณาใช้ปุ่มแคปหน้าจอแทนครับ');
  }

  const contentUrl = buildDirectSubmissionPortalUrl(
    options.assignmentId,
    options.studentId,
    originalName,
    'direct-file',
  );

  return {
    contentData,
    contentUrl,
    attachmentFileName: originalName,
    attachmentMimeType: finalMimeType,
    uploadedToDrive: false,
  };
};

/** ตรวจสอบความสมบูรณ์ของเนื้อหางานก่อนส่ง (รองรับโหมดไร้ Gmail: แคปหน้าจอ, แนบไฟล์, วาดผังงาน, ระบุเครื่องคอมฯ) */
export const validateSubmissionContent = (data: {
  contentUrl?: string;
  contentData?: string;
  workstationNo?: string;
  submissionMethod?: SubmissionMethod;
  comment?: string;
  isDesignThinking?: boolean;
  /** ซ่อนเป็นแบบร่าง (ยังไม่เปิดสั่งนักเรียนจริง) — งาน system-seed-2569 จะถือเป็นแบบร่างจนกว่าครูจะกดเปิดสั่ง */
  isDraft?: boolean;
  dtDefine?: string;
  dtIdeate?: string;
  dtPrototypeUrl?: string;
}): { valid: boolean; error?: string } => {
  const url = data.contentUrl?.trim();
  const comment = data.comment?.trim();
  const hasDirectFile = Boolean(data.contentData && data.contentData.trim().length > 20);
  const hasWorkstation = Boolean(data.workstationNo && data.workstationNo.trim().length >= 1);

  if (data.isDesignThinking) {
    const define = data.dtDefine?.trim() || '';
    const ideate = data.dtIdeate?.trim() || '';
    const proto = data.dtPrototypeUrl?.trim() || '';
    if (define.length < 10) {
      return { valid: false, error: 'กรุณาระบุปัญหาและกลุ่มผู้ใช้ในขั้นที่ 1 อย่างน้อย 10 ตัวอักษร' };
    }
    if (ideate.length < 10) {
      return { valid: false, error: 'กรุณาระบุแนวทางแก้ปัญหาในขั้นที่ 2 อย่างน้อย 10 ตัวอักษร' };
    }
    if (proto && !isValidSubmissionUrl(proto)) {
      return { valid: false, error: 'ลิงก์ต้นแบบ (Prototype) ในขั้นที่ 3 ไม่ถูกต้อง กรุณาใส่ URL เว็บไซต์จริง เช่น Canva หรือ Scratch' };
    }
    return { valid: true };
  }

  if (data.submissionMethod === 'interactive_worksheet') {
    if (!parseWorksheetSubmission(data.contentData)) {
      return {
        valid: false,
        error: '❌ ข้อมูลคำตอบใบงานโต้ตอบไม่สมบูรณ์ กรุณาตอบแบบฝึกหัดแล้วกดส่งอีกครั้งครับ',
      };
    }
    return { valid: true };
  }

  // ถ้ามีการกรอกลิงก์มา ต้องตรวจความถูกต้องของโดเมนก่อนเสมอ
  if (url && !isValidSubmissionUrl(url)) {
    return {
      valid: false,
      error: '❌ ลิงก์ผลงานไม่ถูกต้อง: กรุณาใส่ URL เว็บไซต์จริง (เช่น https://www.canva.com/... หรือ https://scratch.mit.edu/...) หรือเปลี่ยนไปใช้โหมด "📸 แคปจอ/แนบไฟล์ (ไม่ต้องใช้ Gmail)" แทนครับ',
    };
  }

  // ตรวจจับข้อความพิมพ์เล่น / สแปมคีย์บอร์ด
  const isSpamText = (text: string) => {
    const clean = text.trim().toLowerCase();
    if (/(.)\1{4,}/.test(clean)) return true; // พิมพ์ตัวเดิมซ้ำ 5 ครั้งขึ้นไป เช่น aaaaa
    if (/^(asd|asdf|qwe|qwer|zxc|zxcv|123)+$/i.test(clean)) return true; // แป้นเหย้า/ตัวเลขซ้ำ
    const unique = new Set(clean.replace(/\s/g, '').split(''));
    if (clean.length >= 6 && unique.size <= 2) return true;
    return false;
  };

  if (comment && isSpamText(comment)) {
    return {
      valid: false,
      error: '❌ ข้อความไม่ถูกต้อง: กรุณาพิมพ์คำตอบหรืออธิบายงานจริง ไม่พิมพ์ตัวอักษรซ้ำหรือพิมพ์เล่นครับ',
    };
  }

  // กรณีแนบภาพแคปหน้าจอ / ไฟล์จากคอมฯ / กระดานวาดภาพ -> ผ่านทันทีโดยไม่ต้องมี Gmail หรือลิงก์ภายนอก!
  if (hasDirectFile) {
    return { valid: true };
  }

  // กรณีส่งงานหน้าเครื่องคอมพิวเตอร์ห้องเรียน (ระบุหมายเลขเครื่อง PC)
  if (hasWorkstation) {
    if (!comment || comment.length < 3) {
      return {
        valid: false,
        error: '❌ กรุณาพิมพ์ชื่อไฟล์ที่บันทึกไว้ หรือสรุปสั้นๆ ว่าทำอะไรเสร็จที่เครื่องคอมพิวเตอร์นี้ครับ (อย่างน้อย 3 ตัวอักษร)',
      };
    }
    return { valid: true };
  }

  // กรณีไม่มีลิงก์ ส่งเฉพาะข้อความตอบคำถาม
  if (!url) {
    if (!comment || comment.length < 10) {
      return {
        valid: false,
        error: '❌ ข้อความสั้นเกินไป: กรุณาพิมพ์คำตอบอย่างน้อย 10 ตัวอักษร หรือใช้ปุ่ม "📸 แคปหน้าจอโปรแกรมส่งทันที" ด้านบนครับ',
      };
    }
  }

  if (!url && !comment) {
    return {
      valid: false,
      error: '❌ กรุณาแคปหน้าจอ/แนบไฟล์ หรือเลือกเครื่องคอมพิวเตอร์ หรือพิมพ์คำตอบก่อนส่งงานครับ',
    };
  }

  return { valid: true };
};

export const submitWork = async (
  data: Omit<Submission, 'id' | 'submittedAt'>,
): Promise<Submission> => {
  const assignment = loadAssignments().find(a => a.id === data.assignmentId);
  if (!assignment || !getAssignmentsForStudent(data.classroom, data.studentId, data.studentNo).some(a => a.id === assignment.id)) throw new Error('งานนี้ไม่ได้มอบหมายให้นักเรียนคนนี้');
  const alternatives = new Set(loadAssignments().filter(a => a.id === assignment.id || (assignment.personalizedPackId && a.personalizedPackId === assignment.personalizedPackId)).map(a => a.id));
  const previous = loadSubmissions().find(s => alternatives.has(s.assignmentId) && s.studentId === data.studentId);
  if (previous?.reviewedAt) throw new Error('ครูตรวจงานนี้แล้ว กรุณาติดต่อครูก่อนแก้ไข');

  const isInteractive = isInteractiveWorksheetPayload({
    submissionMethod: data.submissionMethod,
    contentData: data.contentData,
  });
  const hasDirectFile = !isInteractive && Boolean(data.contentData && data.contentData.trim().length > 20);
  const hasWorkstation = Boolean(data.workstationNo && data.workstationNo.trim().length >= 1);

  let effectiveUrl = data.contentUrl?.trim() || '';
  if (!effectiveUrl && hasDirectFile) {
    effectiveUrl = buildDirectSubmissionPortalUrl(
      data.assignmentId,
      data.studentId,
      data.attachmentFileName || 'student-file',
      'direct-file',
    );
  } else if (!effectiveUrl && hasWorkstation) {
    effectiveUrl = buildDirectSubmissionPortalUrl(
      data.assignmentId,
      data.studentId,
      data.workstationNo || 'pc',
      'workstation',
    );
  }

  if (effectiveUrl && !isValidSubmissionUrl(effectiveUrl)) {
    throw new Error('ลิงก์ผลงานไม่ถูกต้อง กรุณาใส่ URL เว็บไซต์จริง เช่น Canva หรือ Scratch');
  }
  if (data.designThinkingSteps?.prototypeUrl?.trim() && !isValidSubmissionUrl(data.designThinkingSteps.prototypeUrl)) {
    throw new Error('ลิงก์ผลงานต้นแบบไม่ถูกต้อง กรุณาใส่ URL เว็บไซต์จริง');
  }
  if (!effectiveUrl && !hasDirectFile && !isInteractive && !hasWorkstation && !data.comment?.trim() && !data.designThinkingSteps) {
    throw new Error('กรุณาแนบภาพหน้าจอ/ไฟล์งาน หรือระบุลิงก์ผลงาน หรือพิมพ์คำตอบของงาน');
  }

  const normalizedContentUrl = normalizeHomeworkUrl(effectiveUrl);
  const normalizedDtSteps = data.designThinkingSteps ? {
    ...data.designThinkingSteps,
    prototypeUrl: normalizeHomeworkUrl(data.designThinkingSteps.prototypeUrl),
  } : undefined;

  const submission: Submission = {
    ...data,
    contentUrl: normalizedContentUrl || undefined,
    contentData: hasDirectFile || isInteractive ? data.contentData : undefined,
    attachmentFileName: data.attachmentFileName?.trim() || undefined,
    attachmentMimeType: data.attachmentMimeType?.trim() || undefined,
    workstationNo: data.workstationNo?.trim() || undefined,
    submissionMethod:
      data.submissionMethod ||
      (isInteractive
        ? 'interactive_worksheet'
        : hasDirectFile
        ? 'screenshot_file'
        : hasWorkstation
        ? 'workstation'
        : normalizedContentUrl
        ? 'external_link'
        : 'written_answer'),
    designThinkingSteps: normalizedDtSteps,
    id: previous?.id || uid(),
    submittedAt: Date.now(),
    score: undefined,
    kScore: undefined,
    pScore: undefined,
    feedback: undefined,
    reviewedAt: undefined,
  };
  await saveSubmissionRemote(submission);
  const list = loadSubmissions().filter((item) => item.id !== submission.id);
  cache(SUB_KEY, [submission, ...list]);
  return submission;
};

export const reviewSubmission = async (
  id: string,
  scores: { kScore?: number; pScore?: number },
  feedback: string,
): Promise<void> => {
  const list = loadSubmissions();
  const index = list.findIndex((submission) => submission.id === id);
  if (index === -1) throw new Error('ไม่พบงานที่ส่ง');
  const assignment = loadAssignments().find((item) => item.id === list[index].assignmentId);
  if (!assignment) throw new Error('ไม่พบใบงานที่เชื่อมกับงานส่ง');
  const kScore = assignment.knowledgeMaxScore
    ? Math.max(0, Math.min(assignment.knowledgeMaxScore, scores.kScore || 0))
    : undefined;
  const pScore = assignment.practiceMaxScore
    ? Math.max(0, Math.min(assignment.practiceMaxScore, scores.pScore || 0))
    : undefined;
  const legacyScore = !assignment.knowledgeMaxScore && !assignment.practiceMaxScore
    ? Math.max(
      0,
      Math.min(
        assignment.maxScore,
        assignment.category === 'p' ? scores.pScore || 0 : scores.kScore || 0,
      ),
    )
    : 0;
  const score = (kScore || 0) + (pScore || 0) + legacyScore;
  const submission = {
    ...list[index],
    score,
    kScore,
    pScore,
    feedback,
    reviewedAt: Date.now(),
  };
  await saveSubmissionRemote(submission);
  list[index] = submission;
  cache(SUB_KEY, list);

  if (!assignment.classroom || !assignment.subject) return;

  const grades = loadGrades(assignment.classroom, assignment.subject);
  const rosterFallback = grades.length === 0 ? loadRoster(assignment.classroom) : [];
  const matchedGrade = grades.find((grade) => (
    (submission.studentId && (grade.studentCode === submission.studentId || submission.studentId.includes(grade.studentCode))) ||
    grade.name === submission.studentName ||
    grade.studentNo === submission.studentNo
  ));
  const matchedRoster = !matchedGrade ? rosterFallback.find((r) => (
    (submission.studentId && (r.studentCode === submission.studentId || submission.studentId.includes(r.studentCode))) ||
    r.name === submission.studentName ||
    r.no === submission.studentNo
  )) : undefined;
  const student = matchedGrade || (matchedRoster ? { studentCode: matchedRoster.studentCode } : undefined);
  if (!student) return;
  if (assignment.linkedKnowledgeAssessmentId && kScore !== undefined) {
    updateManualAssessmentScore(
      assignment.classroom,
      assignment.subject,
      assignment.linkedKnowledgeAssessmentId,
      student.studentCode,
      kScore,
    );
  }
  if (assignment.linkedPracticeAssessmentId && pScore !== undefined) {
    updateManualAssessmentScore(
      assignment.classroom,
      assignment.subject,
      assignment.linkedPracticeAssessmentId,
      student.studentCode,
      pScore,
    );
  }
  if (assignment.linkedAssessmentId) {
    updateManualAssessmentScore(
      assignment.classroom,
      assignment.subject,
      assignment.linkedAssessmentId,
      student.studentCode,
      score,
    );
  }
  applyManualAssessmentsToGrades(assignment.classroom, assignment.subject);

  const evidenceBase = {
    studentId: submission.studentId,
    studentCode: student.studentCode,
    studentName: submission.studentName,
    classroom: assignment.classroom,
    subject: assignment.subject,
    indicatorId: assignment.indicatorId,
    lessonPlanId: assignment.lessonPlanId,
    source: 'homework' as const,
    title: assignment.title,
    detail: feedback,
    inClass: false,
    occurredAt: submission.reviewedAt || Date.now(),
  };
  const evidenceTasks: Promise<unknown>[] = [];
  if (kScore !== undefined) {
    evidenceTasks.push(recordLearningEvidence({
      ...evidenceBase,
      domain: 'K',
      score: kScore,
      maxScore: assignment.knowledgeMaxScore,
      dedupKey: `${assignment.id}-k`,
    }));
  }
  if (pScore !== undefined) {
    evidenceTasks.push(recordLearningEvidence({
      ...evidenceBase,
      domain: 'P',
      score: pScore,
      maxScore: assignment.practiceMaxScore,
      dedupKey: `${assignment.id}-p`,
    }));
  }
  await Promise.all(evidenceTasks);
  await writeAuditLog({
    action: 'score',
    entityType: 'submission',
    entityId: submission.id,
    classroom: assignment.classroom,
    subject: assignment.subject,
    summary: `ตรวจงาน ${assignment.title} ของ ${submission.studentName}`,
    after: submission,
  });
};

export const getSubmissionsByAssignment = (assignmentId: string): Submission[] => (
  loadSubmissions().filter((submission) => submission.assignmentId === assignmentId)
);

export const getSubmissionsByStudent = (studentId: string): Submission[] => (
  loadSubmissions().filter((submission) => submission.studentId === studentId)
);

export const getStudentSubmissionForAssignment = (
  assignmentId: string,
  studentId: string,
  classroom?: string,
  studentNo?: number,
): Submission | null => {
  const allSubs = loadSubmissions();
  const direct = allSubs.find(
    (submission) => submission.assignmentId === assignmentId && submission.studentId === studentId,
  );
  if (direct) return direct;

  if (classroom && studentNo !== undefined && !Number.isNaN(studentNo)) {
    const byNo = allSubs.find(
      (submission) =>
        submission.assignmentId === assignmentId &&
        submission.classroom === classroom &&
        submission.studentNo === studentNo,
    );
    if (byNo) return byNo;
  }
  return null;
};

export type StudentTaskStatus = 'overdue' | 'pending' | 'waiting_review' | 'graded';

export interface StudentTaskStatusItem {
  assignment: Assignment;
  submission: Submission | null;
  status: StudentTaskStatus;
  isOverdue: boolean;
  daysRemaining: number; // ติดลบถ้าเลยกำหนดแล้ว, 0 ถ้าครบกำหนดวันนี้, บวกถ้ายังไม่ถึงกำหนด
  dueLabel: string;
  subjectTitle: string;
  indicatorCode?: string;
}

export interface MissingManualAssessmentItem {
  assessmentId: string;
  title: string;
  subject: Subject;
  subjectTitle: string;
  indicatorId: string;
  indicatorCode: string;
  category: AssessmentCategory;
  maxScore: number;
  resourceUrl?: string;
  linkedAssignmentId?: string;
}

export interface StudentWorkStatusOverview {
  tasks: StudentTaskStatusItem[];
  missingTasks: StudentTaskStatusItem[];
  overdueTasks: StudentTaskStatusItem[];
  pendingTasks: StudentTaskStatusItem[];
  waitingReviewTasks: StudentTaskStatusItem[];
  gradedTasks: StudentTaskStatusItem[];
  missingManualAssessments: MissingManualAssessmentItem[];
  totalRequiredCount: number;
  completedCount: number;
  totalMissingCount: number;
  overdueCount: number;
  pendingCount: number;
  waitingReviewCount: number;
  gradedCount: number;
  completionPercent: number;
}

/**
 * สรุปภาพรวมงานที่ต้องส่ง งานค้างส่ง งานเลยกำหนด และใบงานในสมุดคะแนนที่ยังไม่มีคะแนนของนักเรียนรายคน
 */
export const getStudentWorkStatusOverview = (
  classroom: string,
  studentId: string,
  studentNo?: number,
  studentName?: string,
  packChoices: Record<string, string> = {},
): StudentWorkStatusOverview => {
  const rawAssignments = getAssignmentsForStudent(classroom, studentId, studentNo);
  const subjects = getSubjectsForClassroom(classroom);
  const subjectTitleMap = new Map<string, string>(subjects.map((s) => [s.id, s.title]));

  // Deduplicate 3-tier personalized packs into 1 task per pack
  const chosenPackAssignmentId = new Map<string, string>();
  for (const a of rawAssignments) {
    if (!a.personalizedPackId || chosenPackAssignmentId.has(a.personalizedPackId)) continue;
    const variants = rawAssignments.filter((v) => v.personalizedPackId === a.personalizedPackId);
    const submittedVariant = variants.find((v) =>
      Boolean(getStudentSubmissionForAssignment(v.id, studentId, classroom, studentNo)),
    );
    const recommendedDiff = recommendAssignment(a, studentId).difficulty;
    const chosenId =
      submittedVariant?.id ||
      packChoices[a.personalizedPackId] ||
      variants.find((v) => (v.difficulty || 'standard') === recommendedDiff)?.id ||
      a.id;
    chosenPackAssignmentId.set(a.personalizedPackId, chosenId);
  }

  const deduplicatedAssignments = rawAssignments.filter((a) => {
    if (!a.personalizedPackId) return true;
    return chosenPackAssignmentId.get(a.personalizedPackId) === a.id;
  });

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const tasks: StudentTaskStatusItem[] = deduplicatedAssignments.map((a) => {
    const sub = getStudentSubmissionForAssignment(a.id, studentId, classroom, studentNo);
    const dueTime = a.dueDate ? new Date(`${a.dueDate}T23:59:59`).getTime() : todayMidnight + 86400000 * 7;
    const dueMidnight = a.dueDate
      ? new Date(`${a.dueDate}T00:00:00`).getTime()
      : todayMidnight + 86400000 * 7;
    const daysRemaining = Number.isFinite(dueMidnight)
      ? Math.round((dueMidnight - todayMidnight) / 86400000)
      : 7;
    const isOverdue = !sub && Number.isFinite(dueTime) && dueTime < now.getTime();

    let status: StudentTaskStatus = 'pending';
    if (sub) {
      status = sub.score !== undefined ? 'graded' : 'waiting_review';
    } else if (isOverdue) {
      status = 'overdue';
    }

    let dueLabel = a.dueDate ? `ส่งภายใน ${a.dueDate}` : 'ไม่ระบุวันครบกำหนด';
    if (!sub) {
      if (isOverdue) {
        const lateDays = Math.max(1, Math.abs(daysRemaining));
        dueLabel = `เลยกำหนดมาแล้ว ${lateDays} วัน (กำหนด ${a.dueDate})`;
      } else if (daysRemaining === 0) {
        dueLabel = `ครบกำหนดส่งวันนี้! (${a.dueDate})`;
      } else if (daysRemaining > 0 && daysRemaining <= 3) {
        dueLabel = `เหลือเวลาอีก ${daysRemaining} วัน (${a.dueDate})`;
      }
    }

    const subj = a.subject || 'main';
    const indicators = getIndicators(classroom, subj);
    const indObj = indicators.find((ind) => ind.id === a.indicatorId);

    return {
      assignment: a,
      submission: sub,
      status,
      isOverdue,
      daysRemaining,
      dueLabel,
      subjectTitle: subjectTitleMap.get(subj) || 'เทคโนโลยี (วิทยาการคำนวณ)',
      indicatorCode: indObj?.code || a.indicatorId,
    };
  });

  // Sort tasks: overdue first, then pending (by due date), then waiting_review, then graded
  const statusPriority: Record<StudentTaskStatus, number> = {
    overdue: 0,
    pending: 1,
    waiting_review: 2,
    graded: 3,
  };
  tasks.sort((x, y) => {
    if (statusPriority[x.status] !== statusPriority[y.status]) {
      return statusPriority[x.status] - statusPriority[y.status];
    }
    return (x.assignment.dueDate || '').localeCompare(y.assignment.dueDate || '');
  });

  // Check manual assessments in Gradebook (ชิ้นงาน/ใบงานในชั้นเรียนที่ยังไม่มีคะแนน)
  const linkedAssessmentIdsFromSubmittedHomework = new Set<string>();
  const assignmentByAssessmentId = new Map<string, string>();
  for (const a of rawAssignments) {
    const sub = getStudentSubmissionForAssignment(a.id, studentId, classroom, studentNo);
    const ids = [
      a.linkedAssessmentId,
      a.linkedKnowledgeAssessmentId,
      a.linkedPracticeAssessmentId,
    ].filter((id): id is string => Boolean(id));
    ids.forEach((id) => {
      if (!assignmentByAssessmentId.has(id)) {
        assignmentByAssessmentId.set(id, a.id);
      }
      if (sub) {
        linkedAssessmentIdsFromSubmittedHomework.add(id);
      }
    });
  }

  const missingManualAssessments: MissingManualAssessmentItem[] = [];
  const seenGroupKeys = new Set<string>();

  for (const subj of subjects) {
    const grades = loadGrades(classroom, subj.id);
    const me = grades.find(
      (g) =>
        (studentNo !== undefined && g.studentNo === studentNo) ||
        (studentName && g.name === studentName) ||
        g.studentCode === studentId,
    );
    if (!me) continue;

    const assessments = loadManualAssessments(classroom, subj.id);
    const scores = loadManualAssessmentScores(classroom, subj.id);
    const indicators = getIndicators(classroom, subj.id);

    for (const assmt of assessments) {
      // Skip if this manual assessment is already linked to a homework task in `tasks`
      if (assignmentByAssessmentId.has(assmt.id)) continue;
      if (linkedAssessmentIdsFromSubmittedHomework.has(assmt.id)) continue;

      const rawScore = scores[assmt.id]?.[me.studentCode];
      if (rawScore !== undefined && rawScore !== null && rawScore > 0) continue;

      const dedupGroupKey = `${subj.id}:${assmt.groupId || assmt.title}`;
      if (seenGroupKeys.has(dedupGroupKey)) continue;
      seenGroupKeys.add(dedupGroupKey);

      const indObj = indicators.find((ind) => ind.id === assmt.indicatorId);
      missingManualAssessments.push({
        assessmentId: assmt.id,
        title: assmt.title,
        subject: subj.id,
        subjectTitle: subj.title,
        indicatorId: assmt.indicatorId,
        indicatorCode: indObj?.code || assmt.indicatorId,
        category: assmt.category,
        maxScore: assmt.maxScore,
        resourceUrl: assmt.resourceUrl,
      });
    }
  }

  const overdueTasks = tasks.filter((t) => t.status === 'overdue');
  const pendingTasks = tasks.filter((t) => t.status === 'pending');
  const waitingReviewTasks = tasks.filter((t) => t.status === 'waiting_review');
  const gradedTasks = tasks.filter((t) => t.status === 'graded');
  const missingTasks = [...overdueTasks, ...pendingTasks];

  const totalRequiredCount = tasks.length + missingManualAssessments.length;
  const completedCount = waitingReviewTasks.length + gradedTasks.length;
  const totalMissingCount = missingTasks.length + missingManualAssessments.length;
  const completionPercent =
    totalRequiredCount > 0 ? Math.round((completedCount / totalRequiredCount) * 100) : 100;

  return {
    tasks,
    missingTasks,
    overdueTasks,
    pendingTasks,
    waitingReviewTasks,
    gradedTasks,
    missingManualAssessments,
    totalRequiredCount,
    completedCount,
    totalMissingCount,
    overdueCount: overdueTasks.length,
    pendingCount: pendingTasks.length,
    waitingReviewCount: waitingReviewTasks.length,
    gradedCount: gradedTasks.length,
    completionPercent,
  };
};

/**
 * ครูรับงานและให้คะแนนหน้าชั้นเรียนทันที (สำหรับนักเรียนที่ทำเสร็จในห้องคอมฯ หรือส่งกระดาษ/ตรวจหน้าเครื่องโดยยังไม่กดส่งเอง)
 */
export const submitTeacherClassroomCheckIn = async (params: {
  assignmentId: string;
  studentId: string;
  studentName: string;
  studentNo: number;
  classroom: string;
  workstationNo?: string;
  scores: { kScore?: number; pScore?: number };
  feedback?: string;
}): Promise<Submission> => {
  const assignment = loadAssignments().find((a) => a.id === params.assignmentId);
  if (!assignment) throw new Error('ไม่พบใบงานนี้');

  const existing = getStudentSubmissionForAssignment(
    params.assignmentId,
    params.studentId,
    params.classroom,
    params.studentNo,
  );

  let targetSubId = existing?.id;
  if (!existing) {
    const portalUrl = buildDirectSubmissionPortalUrl(
      params.assignmentId,
      params.studentId,
      params.workstationNo || 'classroom-checkin',
      'workstation',
    );
    const created: Submission = {
      id: uid(),
      assignmentId: params.assignmentId,
      studentId: params.studentId,
      studentName: params.studentName,
      studentNo: params.studentNo,
      classroom: params.classroom,
      contentUrl: portalUrl,
      workstationNo: params.workstationNo || 'ตรวจรับหน้าชั้นเรียน',
      submissionMethod: 'workstation',
      comment: params.workstationNo
        ? `ส่งงานหน้าชั้นเรียน (${params.workstationNo})`
        : 'ครูตรวจรับผลงานหน้าชั้นเรียนเรียบร้อยแล้ว',
      submittedAt: Date.now(),
    };
    await saveSubmissionRemote(created);
    const list = loadSubmissions().filter((item) => item.id !== created.id);
    cache(SUB_KEY, [created, ...list]);
    targetSubId = created.id;
  }

  await reviewSubmission(
    targetSubId!,
    params.scores,
    params.feedback?.trim() || 'ตรวจรับผลงานหน้าชั้นเรียนเรียบร้อยแล้ว ยอดเยี่ยมมาก!',
  );

  return loadSubmissions().find((s) => s.id === targetSubId)!;
};

/**
 * เชื่อมหรือสร้างใบงานออนไลน์อัตโนมัติจากรายการใบงานในชั้นเรียน (ManualAssessment)
 * เพื่อให้นักเรียนกด "ส่งใบงานนี้ผ่านเว็บ" ได้ทันทีโดยไม่ต้องใช้ Gmail
 */
export const ensureAssignmentForManualAssessment = async (
  classroom: string,
  item: MissingManualAssessmentItem,
): Promise<Assignment> => {
  const allAssignments = loadAssignments();
  const existing = allAssignments.find(
    (a) =>
      a.classroom === classroom &&
      (a.linkedAssessmentId === item.assessmentId ||
        a.linkedKnowledgeAssessmentId === item.assessmentId ||
        a.linkedPracticeAssessmentId === item.assessmentId ||
        (a.title.trim() === item.title.trim() && (a.subject || 'main') === item.subject)),
  );
  if (existing) return existing;

  const isPractice = item.category === 'p';
  const kMax = isPractice ? 0 : item.maxScore;
  const pMax = isPractice ? item.maxScore : 0;
  const dueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const created: Assignment = {
    id: uid(),
    title: item.title,
    description: `ส่งผลงานใบงาน "${item.title}" (${item.indicatorCode}) สามารถแคปภาพหน้าจอ แนบไฟล์จากเครื่องคอมพิวเตอร์ วาดผังงาน หรือระบุหมายเลขเครื่องคอมฯ ได้ทันทีโดยไม่ต้องใช้ Gmail`,
    classroom,
    subject: item.subject,
    dueDate,
    maxScore: item.maxScore,
    knowledgeMaxScore: kMax,
    practiceMaxScore: pMax,
    indicatorId: item.indicatorId,
    category: item.category,
    linkedAssessmentId: item.assessmentId,
    linkedKnowledgeAssessmentId: !isPractice ? item.assessmentId : undefined,
    linkedPracticeAssessmentId: isPractice ? item.assessmentId : undefined,
    resourceUrl: item.resourceUrl,
    createdBy: 'teacher',
    targetType: 'all',
    difficulty: 'standard',
    createdAt: Date.now(),
  };

  await saveAssignmentRemote(created);
  cache(ASS_KEY, [created, ...allAssignments]);
  return created;
};


/**
 * สร้างชุดการบ้าน/ใบงานออนไลน์ วิชาทักษะอาชีพ (IS นวัตกรรมการเกษตร 5 ขั้นตอน) สำหรับ ม.1 หรือ ม.2 อัตโนมัติ
 */
export const seedIsAgriAssignmentsForClassroom = async (
  classroom: 'ม.1' | 'ม.2',
): Promise<{ createdCount: number; totalCount: number }> => {
  const course = IS_CAREER_CURRICULUM[classroom];
  if (!course) return { createdCount: 0, totalCount: 0 };

  let createdCount = 0;
  for (const step of course.steps) {
    const currentList = loadAssignments();
    const exists = currentList.some(
      (a) =>
        a.classroom === classroom &&
        a.subject === 'is' &&
        (a.indicatorId === step.indicatorId || a.title === step.worksheetTitle),
    );
    if (exists) continue;

    const dueDate = new Date(Date.now() + step.stepNo * 7 * 86400000).toISOString().slice(0, 10);
    const kMax = Math.round(step.maxScore * 0.4);
    const pMax = step.maxScore - kMax;
    const taskLines = step.worksheetItems
      .map((item) => `• ตอนที่ ${item.partNo} (${item.title}): ${item.instruction}`)
      .join('\n');

    await createAssignment({
      title: step.worksheetTitle,
      description: `${course.themeTitle}\n${step.title} (${step.indicatorCode})\n${taskLines}\nชิ้นงานที่ต้องส่ง: ${step.deliverable}`,
      classroom,
      subject: 'is',
      indicatorId: step.indicatorId,
      category: 'p',
      dueDate,
      maxScore: step.maxScore,
      knowledgeMaxScore: kMax,
      practiceMaxScore: pMax,
      difficulty: 'standard',
      targetType: 'all',
      hints: step.coreConcepts,
      recommendedReason: `ใบงาน IS ขั้นที่ ${step.stepNo} (${step.isStage}) ด้านนวัตกรรมการเกษตร เชื่อมโยงตลาดนัดอาชีพ`,
      createdBy: 'teacher',
    });
    createdCount += 1;
  }

  return { createdCount, totalCount: course.steps.length };
};


// ============================================================================
// 🧩 ระบบใบงานโต้ตอบออนไลน์ (สั่งใบงานสำเร็จรูป / สร้างเอง / ตัดคะแนนอัตโนมัติเข้า ปพ.5)
// ============================================================================

export interface CreateInteractiveWorksheetOptions {
  title: string;
  description?: string;
  classroom: string;
  subject: Subject;
  indicatorId?: string;
  dueDate?: string;
  spec: InteractiveWorksheetSpec;
  knowledgeMaxScore?: number;
  practiceMaxScore?: number;
  hints?: string[];
  recommendedReason?: string;
}

export interface EvaluatedWorksheetSubmission {
  result: WorksheetGradingResult;
  scaledK: number;
  scaledP: number;
  scaledTotal: number;
  autoFeedback: string;
}

/** สร้างและเปิดสั่งใบงานโต้ตอบออนไลน์ให้นักเรียนทำผ่านเว็บได้ทันที (เชื่อมตัวชี้วัดและ ปพ.5 อัตโนมัติ) */
export const createInteractiveWorksheetAssignment = async (
  options: CreateInteractiveWorksheetOptions,
): Promise<Assignment> => {
  const maxScores = getWorksheetMaxScores(options.spec);
  const kMax = options.knowledgeMaxScore ?? maxScores.kMax;
  const pMax = options.practiceMaxScore ?? maxScores.pMax;
  const dueDate =
    options.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const validIndicators = getIndicators(options.classroom, options.subject);
  const resolvedIndicatorId =
    options.indicatorId && validIndicators.some((ind) => ind.id === options.indicatorId)
      ? options.indicatorId
      : validIndicators[0]?.id || options.indicatorId;

  return createAssignment({
    title: options.title.trim(),
    description:
      options.description?.trim() ||
      'ทำใบงานโต้ตอบออนไลน์ในเว็บได้เลย (เลือกตอบ / ถามต่อ / ลากบล็อกต่อบล็อก / จัดหมวดหมู่) ระบบตรวจคะแนนและส่งครูอัตโนมัติ',
    classroom: options.classroom,
    subject: options.subject,
    indicatorId: resolvedIndicatorId,
    category: 'p',
    dueDate,
    maxScore: Math.max(1, kMax + pMax),
    knowledgeMaxScore: kMax,
    practiceMaxScore: pMax,
    difficulty: 'standard',
    targetType: 'all',
    hints: options.hints,
    recommendedReason:
      options.recommendedReason || 'ใบงานโต้ตอบออนไลน์ในเว็บ ตรวจคะแนนแยกด้าน K/P อัตโนมัติ',
    isDraft: false,
    interactiveWorksheet: options.spec,
    createdBy: 'teacher',
  });
};

/** เปิดสั่งใบงานโต้ตอบจากคลังสำเร็จรูป (ป.1–ม.3) ด้วยคลิกเดียว */
export const createInteractiveWorksheetFromTemplate = async (
  template: InteractiveWorksheetTemplate,
  overrides?: Partial<CreateInteractiveWorksheetOptions>,
): Promise<Assignment> => {
  return createInteractiveWorksheetAssignment({
    title: overrides?.title ?? template.title,
    description:
      overrides?.description ??
      `${template.description} (${template.unitLabel} · ${template.indicatorCode})`,
    classroom: overrides?.classroom ?? template.classroom,
    subject: overrides?.subject ?? template.subject,
    indicatorId: overrides?.indicatorId ?? template.indicatorId,
    dueDate: overrides?.dueDate,
    spec: overrides?.spec ?? template.spec,
    knowledgeMaxScore: overrides?.knowledgeMaxScore,
    practiceMaxScore: overrides?.practiceMaxScore,
    hints: overrides?.hints,
    recommendedReason:
      overrides?.recommendedReason ??
      `ใบงานโต้ตอบคลังมาตรฐาน ${template.classroom} · ${template.subjectLabel} (${template.indicatorCode})`,
  });
};

/**
 * ตรวจคำตอบใบงานโต้ตอบฝั่งครูแบบ Deterministic จากโจทย์จริง (ป้องกันการแก้คะแนนฝั่งนักเรียน)
 */
export const evaluateWorksheetSubmissionForTeacher = (
  assignment: Assignment,
  submission: Submission,
): EvaluatedWorksheetSubmission | null => {
  if (!assignment.interactiveWorksheet) return null;
  const payload = parseWorksheetSubmission(submission.contentData);
  if (!payload) return null;

  const result = gradeInteractiveWorksheet(assignment.interactiveWorksheet, payload.answers);
  const hasSplitKP =
    (assignment.knowledgeMaxScore || 0) > 0 || (assignment.practiceMaxScore || 0) > 0;
  const targetKMax = hasSplitKP
    ? assignment.knowledgeMaxScore || 0
    : assignment.category === 'p'
      ? 0
      : assignment.maxScore;
  const targetPMax = hasSplitKP
    ? assignment.practiceMaxScore || 0
    : assignment.category === 'p'
      ? assignment.maxScore
      : 0;

  const scaled = scaleWorksheetScoresToAssignment(result, targetKMax, targetPMax);
  const scaledTotal = scaled.kScore + scaled.pScore;
  const wrongItems = result.details.filter((d) => !d.correct);
  const praise =
    result.percent >= 80
      ? 'ยอดเยี่ยมมาก!'
      : result.percent >= 60
        ? 'ทำได้ดี ผ่านเกณฑ์แล้ว'
        : 'ควรทบทวนเนื้อหาเพิ่มเติมอีกเล็กน้อย';
  const missedHint =
    wrongItems.length > 0
      ? ` · ทบทวนเพิ่ม ${wrongItems.length} ข้อ (${wrongItems
          .slice(0, 2)
          .map((d) => d.label.split(':')[0])
          .join(', ')})`
      : ' · ตอบถูกครบทุกข้อ!';
  const manualHint =
    result.needsManualReviewCount > 0
      ? ` · มีข้อเติมคำรอครูตรวจเพิ่ม ${result.needsManualReviewCount} ข้อ`
      : '';

  const autoFeedback = `⚡ ตรวจใบงานโต้ตอบอัตโนมัติ: ${praise} ได้ ${scaledTotal}/${assignment.maxScore} คะแนน (K ${scaled.kScore}/${targetKMax}, P ${scaled.pScore}/${targetPMax})${missedHint}${manualHint}`;

  return {
    result,
    scaledK: scaled.kScore,
    scaledP: scaled.pScore,
    scaledTotal,
    autoFeedback,
  };
};

/** ตัดคะแนนใบงานโต้ตอบรายบุคคลเข้า ปพ.5 อัตโนมัติ (เรียก reviewSubmission เพื่อบันทึกครบทุกตาราง) */
export const autoGradeInteractiveWorksheetSubmission = async (
  submissionId: string,
): Promise<{
  graded: boolean;
  kScore?: number;
  pScore?: number;
  totalScore?: number;
  percent?: number;
  reason?: string;
}> => {
  const sub = loadSubmissions().find((s) => s.id === submissionId);
  if (!sub) return { graded: false, reason: 'ไม่พบงานที่ส่ง' };
  const assignment = loadAssignments().find((a) => a.id === sub.assignmentId);
  if (!assignment || !assignment.interactiveWorksheet) {
    return { graded: false, reason: 'ใบงานนี้ไม่ใช่ใบงานโต้ตอบอัตโนมัติ' };
  }
  const evaluated = evaluateWorksheetSubmissionForTeacher(assignment, sub);
  if (!evaluated) {
    return { graded: false, reason: 'ไม่พบข้อมูลคำตอบใบงานโต้ตอบของนักเรียนคนนี้' };
  }

  await reviewSubmission(
    sub.id,
    { kScore: evaluated.scaledK, pScore: evaluated.scaledP },
    evaluated.autoFeedback,
  );
  return {
    graded: true,
    kScore: evaluated.scaledK,
    pScore: evaluated.scaledP,
    totalScore: evaluated.scaledTotal,
    percent: evaluated.result.percent,
  };
};

/** ตัดคะแนนใบงานโต้ตอบทั้งห้องเข้า ปพ.5 ในคลิกเดียว */
export const autoGradeAllWorksheetSubmissions = async (
  assignmentId: string,
  options?: { onlyUnreviewed?: boolean },
): Promise<{ gradedCount: number; skippedCount: number; failedCount: number }> => {
  const onlyUnreviewed = options?.onlyUnreviewed ?? true;
  const subs = getSubmissionsByAssignment(assignmentId);
  let gradedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const sub of subs) {
    if (onlyUnreviewed && sub.reviewedAt) {
      skippedCount += 1;
      continue;
    }
    try {
      const res = await autoGradeInteractiveWorksheetSubmission(sub.id);
      if (res.graded) {
        gradedCount += 1;
      } else {
        skippedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  return { gradedCount, skippedCount, failedCount };
};
