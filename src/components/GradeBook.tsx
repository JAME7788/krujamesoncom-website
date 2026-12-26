import { ExamScoreInput } from './ExamScoreInput';
import React, { useEffect, useMemo, useState } from 'react';
import { Download, Users, RefreshCw, FileSpreadsheet, BookOpen, Calculator, Printer, Plus, Trash2, X, CalendarRange, LockKeyhole, CircleCheckBig } from 'lucide-react';
import {
  loadGrades, initClassroom, updateStudentScore, updateFinalExam, updateMidtermExam,
  computeBreakdown, computeGrade, getIndicators, examMaxScores,
  syncAllFromProgressAsync, downloadCSV, fetchClassroomFromFirebase,
  getLinkedUnits, diagnoseProgress, getSubjectsForClassroom, cacheGradesLocally,
  getGradingPolicy, getFinalExamScore, loadManualAssessments, loadManualAssessmentScores,
  createManualAssessment, deleteManualAssessment, updateManualAssessmentScore,
  updateManualAssessment, updateTeacherKnowledgeScore,
  updatePracticeCriteriaScores, getPracticeLevel, PRACTICE_MAX_SCORE,
  applyManualAssessmentsToGrades, COURSE_TEACHER_NAME,
  getGradingPeriodLabel, getExamPolicyLabel, mergeRemoteWithLocalGrades,
  getGradeSaveStatus, subscribeGradeSaveStatus, retryGradeSaves,
} from '../services/gradeService';
import { findGrade } from '../data/curriculum';
import { Link as LinkIcon, Info } from 'lucide-react';
import type { Skill, Subject, ManualAssessment, AssessmentCategory } from '../services/gradeService';
import { allClassrooms2569 } from '../data/students2569';
import { fetchRostersFromFirebase, loadAllRosters } from '../services/rosterService';
import { useToast } from './Toast';
import { loadAssignments } from '../services/homeworkService';
import { OfficialGradeExportModal } from './OfficialGradeExportModal';
import { StudentGradeSlipPrintLayout } from './StudentGradeSlipPrintLayout';
import { getClassroomExportSummary } from '../services/gradeExportService';
import {
  ACADEMIC_HEAD_NAME,
  ACADEMIC_HEAD_TITLE,
  OFFICIAL_DATE_DOTS,
  SCHOOL_AFFILIATION,
  SCHOOL_DIRECTOR_NAME,
  SCHOOL_DIRECTOR_TITLE,
  SCHOOL_NAME,
} from '../config/schoolProfile';
import { calculatePresetScore, type ScorePresetRatio } from '../utils/scorePresets';
import { getActiveGradingPeriod, setActiveGradingPeriod, gradingPeriodKey, type GradingPeriod } from '../services/gradingPeriodService';
import {
  fetchGradebookWorkflowFromCloud,
  finalizeGradebook,
  getGradebookWorkflowCloudStatus,
  loadGradebookWorkflow,
  markGradebookForReview,
  queueGradebookWorkflowCloudSync,
  reopenGradebook,
  retryGradebookWorkflowCloudSync,
  subscribeGradebookWorkflowCloudStatus,
} from '../services/gradebookWorkflowService';
import { appConfirm, appPrompt } from '../services/appDialogService';

const withTimeout = async <T,>(promise: Promise<T>, milliseconds: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} ใช้เวลานานเกิน ${milliseconds / 1000} วินาที`)), milliseconds);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const PRACTICE_CRITERIA = [
  'ปฏิบัติงานตามขั้นตอนที่กำหนด',
  'เลือกและใช้เครื่องมือได้เหมาะสม',
  'ลงมือทำงานได้ถูกต้องตามภารกิจ',
  'แก้ปัญหาระหว่างปฏิบัติงานได้',
  'ตรวจสอบและปรับปรุงผลงาน',
  'จัดการข้อมูลหรือชิ้นงานเป็นระบบ',
  'อธิบายวิธีทำและผลการทำงานได้',
  'ทำงานร่วมกับผู้อื่นได้',
  'ใช้เทคโนโลยีอย่างปลอดภัย',
  'รับผิดชอบและทำงานจนสำเร็จ',
];

const PRACTICE_RATING_OPTIONS = [
  { score: 0, label: 'ยังไม่ประเมิน', scoreLabel: '0' },
  { score: 1, label: 'ไม่ผ่าน', scoreLabel: '1' },
  { score: 2, label: 'พอใช้', scoreLabel: '2' },
  { score: 3, label: 'ผ่าน', scoreLabel: '3 เต็ม' },
] as const;

const PRACTICE_PRESET_OPTIONS = PRACTICE_RATING_OPTIONS.filter(({ score }) => score > 0);

const SCORE_PRESET_OPTIONS: Array<{
  ratio: ScorePresetRatio;
  label: string;
  scoreLabel: string;
  className: string;
}> = [
  { ratio: 1, label: 'เต็ม', scoreLabel: '100%', className: 'full' },
  { ratio: 0.8, label: 'ปานกลาง', scoreLabel: 'หัก 20%', className: 'moderate' },
  { ratio: 0.5, label: 'พอใช้', scoreLabel: '50%', className: 'fair' },
];

interface KScoreInputProps {
  score: number;
  webScore: number;
  hasTeacherScore: boolean;
  maxScore: number;
  onSave: (val: string) => void;
}

const KScoreInput: React.FC<KScoreInputProps> = ({
  score,
  webScore,
  hasTeacherScore,
  maxScore,
  onSave,
}) => {
  const [localVal, setLocalVal] = useState<string>(
    score !== undefined && score !== null ? String(score) : '',
  );
  const [isFocused, setIsFocused] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalVal(e.target.value);
    setIsDirty(true);
  };

  const handleBlur = () => {
    if (!isDirty) {
      setIsFocused(false);
      return;
    }
    if (localVal.trim() === '') {
      onSave('');
      setLocalVal(webScore > 0 ? String(webScore) : '');
    } else {
      const num = Number(localVal);
      if (!Number.isNaN(num)) {
        const clamped = Math.max(0, Math.min(maxScore, Math.round(num * 10) / 10));
        setLocalVal(String(clamped));
        onSave(String(clamped));
      } else {
        setLocalVal(score !== undefined && score !== null ? String(score) : '');
      }
    }
    setIsDirty(false);
    setIsFocused(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      (e.target as HTMLInputElement).blur();
    }
  };

  return (
    <input
      type="number"
      className={`k-input ${hasTeacherScore ? 'teacher-override' : ''}`}
      value={isFocused ? localVal : score !== undefined && score !== null ? String(score) : ''}
      min={0}
      max={maxScore}
      step="any"
      placeholder={webScore > 0 ? String(webScore) : '-'}
      onFocus={() => {
        setLocalVal(score !== undefined && score !== null ? String(score) : '');
        setIsDirty(false);
        setIsFocused(true);
      }}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      title={`คะแนน K (เต็ม ${maxScore})${hasTeacherScore ? ' • ครูกรอกทับไว้' : ` • จากแบบทดสอบ/งาน: ${webScore}`}`}
    />
  );
};

const TeacherKOverrideInput: React.FC<{
  value: number | undefined;
  maxScore: number;
  onSave: (value: string) => void;
}> = ({ value, maxScore, onSave }) => {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  const [focused, setFocused] = useState(false);
  const [dirty, setDirty] = useState(false);

  const commit = () => {
    if (dirty) {
      const raw = draft.trim();
      if (raw === '') onSave('');
      else {
        const number = Number(raw);
        if (Number.isFinite(number)) {
          onSave(String(Math.max(0, Math.min(maxScore, Math.round(number * 10) / 10))));
        }
      }
    }
    setFocused(false);
    setDirty(false);
  };

  return (
    <input
      type="number"
      min={0}
      max={maxScore}
      step="any"
      value={focused ? draft : value ?? ''}
      onFocus={() => { setDraft(value == null ? '' : String(value)); setFocused(true); setDirty(false); }}
      onChange={(event) => { setDraft(event.target.value); setDirty(true); }}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      aria-label="คะแนน K ที่ครูกรอกเอง"
    />
  );
};

const GradeBook: React.FC = () => {
  const [period, setPeriod] = useState<GradingPeriod>(getActiveGradingPeriod);
  const [classroom, setClassroom] = useState<string>('ป.1');
  const SCORE_WEIGHT = getGradingPolicy(classroom);
  const [subject, setSubject] = useState<Subject>('main');
  const [, updateSaveStatus] = useState(0);
  const saveStatus = getGradeSaveStatus(classroom, subject);
  useEffect(() => subscribeGradeSaveStatus(() => updateSaveStatus(value => value + 1)), []);
  const [loading, setLoading] = useState(false);
  const [showLinkage, setShowLinkage] = useState(false);
  const [printableMode, setPrintableMode] = useState(false);
  const [draftAssessment, setDraftAssessment] = useState({
    title: '',
    indicatorId: '',
    category: 'k' as AssessmentCategory,
    maxScore: 10,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const [workflowKey, setWorkflowKey] = useState(0);
  const [, setWorkflowCloudKey] = useState(0);
  const [loadedGradebookKey, setLoadedGradebookKey] = useState('');
  const [scoreDialog, setScoreDialog] = useState<{ studentCode: string; indicatorId: string } | null>(null);
  const [practiceDialog, setPracticeDialog] = useState<{ studentCode: string; indicatorId: string } | null>(null);
  const [newKnowledgeItem, setNewKnowledgeItem] = useState({ title: '', maxScore: 10 });
  const [newPracticeItem, setNewPracticeItem] = useState({ title: '', maxScore: 10 });
  const [students2569, setStudents2569] = useState(loadAllRosters);
  const [showOfficialExportModal, setShowOfficialExportModal] = useState(false);
  const [showBatchSlipsModal, setShowBatchSlipsModal] = useState(false);
  const toast = useToast();
  const gradebookKey = `${gradingPeriodKey(period)}_${classroom}_${subject}`;
  const gradebookReady = loadedGradebookKey === gradebookKey;
  const workflow = useMemo(() => {
    void workflowKey;
    return loadGradebookWorkflow(classroom, subject, period);
  }, [classroom, period, subject, workflowKey]);
  const workflowCloudStatus = getGradebookWorkflowCloudStatus(classroom, subject);

  useEffect(() => subscribeGradebookWorkflowCloudStatus(() => setWorkflowCloudKey((key) => key + 1)), []);

  useEffect(() => {
    let cancelled = false;
    void fetchGradebookWorkflowFromCloud(classroom, subject, period)
      .then((remote) => {
        if (!cancelled && remote) setWorkflowKey((key) => key + 1);
      })
      .catch(() => {
        // Local workflow stays available when Firebase Auth/network is unavailable.
      });
    return () => { cancelled = true; };
  }, [classroom, period, subject]);

  useEffect(() => {
    let cancelled = false;
    fetchRostersFromFirebase().then((rosters) => {
      if (!cancelled) setStudents2569(rosters);
    });
    return () => { cancelled = true; };
  }, []);

  const handlePrint = () => {
    setPrintableMode(true);
    setTimeout(() => {
      window.print();
      setPrintableMode(false);
    }, 100);
  };

  const subjectsAvailable = useMemo(() => getSubjectsForClassroom(classroom), [classroom]);
  const indicators = useMemo(() => getIndicators(classroom, subject), [classroom, subject]);

  // เมื่อเปลี่ยนห้อง — เลือกวิชาแรกอัตโนมัติ (main สำหรับ ป., cs สำหรับ ม.)
  const [prevClassroom, setPrevClassroom] = useState(classroom);
  if (classroom !== prevClassroom) {
    setPrevClassroom(classroom);
    const subs = getSubjectsForClassroom(classroom);
    if (subs.length > 0 && !subs.find((s) => s.id === subject)) {
      setSubject(subs[0].id);
    }
  }

  // Synchronize draft assessment indicator when indicators change
  const [prevIndicators, setPrevIndicators] = useState(indicators);
  if (indicators !== prevIndicators) {
    setPrevIndicators(indicators);
    if (indicators.length > 0 && !indicators.some((ind) => ind.id === draftAssessment.indicatorId)) {
      setDraftAssessment((prev) => ({ ...prev, indicatorId: indicators[0].id }));
    }
  }

  const grades = useMemo(() => {
    void reloadKey;
    return loadGrades(classroom, subject);
  }, [classroom, subject, reloadKey]);

  const manualAssessments = useMemo(() => {
    void reloadKey;
    return loadManualAssessments(classroom, subject);
  }, [classroom, subject, reloadKey]);

  const manualScores = useMemo(() => {
    void reloadKey;
    return loadManualAssessmentScores(classroom, subject);
  }, [classroom, subject, reloadKey]);

  const reload = () => {
    setReloadKey((k) => k + 1);
  };

  const ensureGradebookEditable = (): boolean => {
    if (workflow.state !== 'finalized') return true;
    toast.show('ผลคะแนนถูกปิดแล้ว กรุณากด “เปิดแก้ไขใหม่” และระบุเหตุผลก่อนแก้คะแนน', 'error');
    return false;
  };

  useEffect(() => {
    let cancelled = false;
    const expectedPeriodKey = `${period.academicYear}_${period.term}`;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (loadGrades(classroom, subject).length === 0 && students2569[classroom]) {
        initClassroom(classroom, subject, { syncCloud: false });
      }
      setLoadedGradebookKey(gradebookKey);
      setReloadKey((key) => key + 1);

      // Auto-sync with Firebase in background so localhost and live site show identical grades
      void fetchClassroomFromFirebase(classroom, subject).then((remote) => {
        if (cancelled) return;
        const currentPeriod = getActiveGradingPeriod();
        if (`${currentPeriod.academicYear}_${currentPeriod.term}` !== expectedPeriodKey) return;
        if (remote && remote.length > 0) {
          const currentLocal = loadGrades(classroom, subject);
          const merged = mergeRemoteWithLocalGrades(remote, currentLocal);
          cacheGradesLocally(classroom, merged, subject);
          setReloadKey((k) => k + 1);
        }
      }).catch(() => {
        // offline or unconfigured, ignore
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [classroom, gradebookKey, period.academicYear, period.term, students2569, subject]);

  const handleTeacherK = (studentCode: string, indicatorId: string, value: string) => {
    if (!ensureGradebookEditable()) return;
    if (value.trim() === '') {
      updateTeacherKnowledgeScore(classroom, studentCode, indicatorId, null, subject);
      reload();
      return;
    }
    const num = Number(value);
    if (Number.isNaN(num)) return;
    updateTeacherKnowledgeScore(classroom, studentCode, indicatorId, num, subject);
    reload();
  };

  const openKnowledgeDialog = (studentCode: string, indicatorId: string) => {
    setPracticeDialog(null);
    setNewKnowledgeItem({ title: '', maxScore: 10 });
    setScoreDialog({ studentCode, indicatorId });
  };

  const openPracticeDialog = (studentCode: string, indicatorId: string) => {
    setScoreDialog(null);
    setNewPracticeItem({ title: '', maxScore: 10 });
    setPracticeDialog({ studentCode, indicatorId });
  };

  const handleCreateKnowledgeItem = () => {
    if (!ensureGradebookEditable()) return;
    if (!scoreDialog || !newKnowledgeItem.title.trim()) {
      toast.show('กรุณาใส่ชื่อการบ้านหรืองานเพิ่มเติม', 'error');
      return;
    }
    createManualAssessment(classroom, subject, {
      title: newKnowledgeItem.title,
      indicatorId: scoreDialog.indicatorId,
      category: 'k',
      maxScore: Math.max(1, newKnowledgeItem.maxScore || 1),
    });
    setNewKnowledgeItem({ title: '', maxScore: 10 });
    reload();
    toast.show('เพิ่มช่องคะแนนและบันทึกอัตโนมัติแล้ว', 'success');
  };

  const handleCreatePracticeItem = () => {
    if (!ensureGradebookEditable()) return;
    if (!practiceDialog || !newPracticeItem.title.trim()) {
      toast.show('กรุณาใส่ชื่อการบ้านหรืองานปฏิบัติ', 'error');
      return;
    }
    createManualAssessment(classroom, subject, {
      title: newPracticeItem.title,
      indicatorId: practiceDialog.indicatorId,
      category: 'p',
      maxScore: Math.max(1, newPracticeItem.maxScore || 1),
    });
    setNewPracticeItem({ title: '', maxScore: 10 });
    reload();
    toast.show('เพิ่มช่องคะแนนปฏิบัติและบันทึกอัตโนมัติแล้ว', 'success');
  };

  const handlePracticeCriterion = (index: number, score: number) => {
    if (!ensureGradebookEditable()) return;
    if (!practiceDialog) return;
    const student = grades.find((grade) => grade.studentCode === practiceDialog.studentCode);
    const current = student?.indicators[practiceDialog.indicatorId]?.practiceCriteria
      || Array.from({ length: 10 }, () => 0);
    const next = current.map((value, itemIndex) => (itemIndex === index ? score : value));
    updatePracticeCriteriaScores(
      classroom,
      practiceDialog.studentCode,
      practiceDialog.indicatorId,
      next,
      subject,
    );
    reload();
  };

  const handlePracticePreset = (score: number) => {
    if (!ensureGradebookEditable()) return;
    if (!practiceDialog) return;
    updatePracticeCriteriaScores(
      classroom,
      practiceDialog.studentCode,
      practiceDialog.indicatorId,
      Array.from({ length: PRACTICE_CRITERIA.length }, () => score),
      subject,
    );
    reload();
    const selected = PRACTICE_RATING_OPTIONS.find((option) => option.score === score);
    toast.show(
      `เลือก "${selected?.label || score}" ให้ครบทุกข้อแล้ว รวม ${score * PRACTICE_CRITERIA.length}/${PRACTICE_MAX_SCORE} คะแนน`,
      'success',
    );
  };

  const handleKnowledgeItemScore = (assessment: ManualAssessment, studentCode: string, raw: string) => {
    if (!ensureGradebookEditable()) return;
    const score = raw.trim() === '' ? null : Number(raw);
    updateManualAssessmentScore(classroom, subject, assessment.id, studentCode, score);
    applyManualAssessmentsToGrades(classroom, subject);
    reload();
  };

  const handleKnowledgeItemUpdate = (
    assessmentId: string,
    patch: Partial<Pick<ManualAssessment, 'title' | 'maxScore'>>,
  ) => {
    if (!ensureGradebookEditable()) return;
    updateManualAssessment(classroom, subject, assessmentId, patch);
    applyManualAssessmentsToGrades(classroom, subject);
    reload();
  };

  const handleKnowledgeItemDelete = async (assessmentId: string) => {
    if (!ensureGradebookEditable()) return;
    if (!await appConfirm('ลบช่องคะแนนนี้และคะแนนของนักเรียนทุกคนในงานนี้?')) return;
    deleteManualAssessment(classroom, subject, assessmentId);
    applyManualAssessmentsToGrades(classroom, subject);
    reload();
  };

  const handleA = (studentCode: string, indicatorId: string, a: boolean) => {
    if (!ensureGradebookEditable()) return;
    updateStudentScore(classroom, studentCode, indicatorId, { a }, subject);
    reload();
  };

  const examMax = useMemo(() => examMaxScores(classroom), [classroom]);
  const gradeStats = useMemo(() => {
    const breakdowns = grades.map((grade) => computeBreakdown(grade, classroom, subject));
    const studentCount = grades.length || 1;
    const evaluatedGrades = grades.map(grade => Number(computeGrade(grade, classroom, subject))).filter(Number.isFinite);
    const midtermEntered = grades.filter((grade) => (
      grade.midtermExam !== undefined && grade.midtermExam !== null
    )).length;
    const finalEntered = grades.filter((grade) => (
      grade.finalExam !== undefined && grade.finalExam !== null
    )).length;

    return {
      averageTotal: breakdowns.reduce((sum, breakdown) => sum + breakdown.total, 0) / studentCount,
      averageGrade: evaluatedGrades.length ? evaluatedGrades.reduce((sum, grade) => sum + grade, 0) / evaluatedGrades.length : null,
      passCount: evaluatedGrades.filter(grade => grade >= 1).length,
      midtermEntered,
      midtermMissing: Math.max(0, grades.length - midtermEntered),
      finalEntered,
      finalMissing: Math.max(0, grades.length - finalEntered),
    };
  }, [classroom, grades, subject]);

  const gradebookComplete = useMemo(() => grades.length > 0 && grades.every((grade) => {
    if (!Number.isFinite(getFinalExamScore(grade, classroom))) return false;
    if (examMax.midterm > 0 && !Number.isFinite(grade.midtermExam)) return false;
    return indicators.every((indicator) => {
      const score = grade.indicators[indicator.id];
      const hasK = score && (
        score.teacherK !== undefined || score.webK !== undefined || score.manualK !== undefined || score.k > 0
      );
      return Boolean(hasK && score.pAssessed && score.aAssessed);
    });
  }), [classroom, examMax.midterm, grades, indicators]);

  const changePeriod = (patch: Partial<GradingPeriod>) => {
    const next = setActiveGradingPeriod({ ...period, ...patch });
    setPeriod(next);
    setLoadedGradebookKey('');
    setReloadKey((key) => key + 1);
  };

  const handleReviewWorkflow = () => {
    if (!gradebookComplete) {
      toast.show('ยังส่งตรวจไม่ได้: กรุณากรอก K/P/A และคะแนนสอบให้ครบทุกคน', 'error');
      return;
    }
    const next = markGradebookForReview(classroom, subject);
    queueGradebookWorkflowCloudSync(next);
    setWorkflowKey((key) => key + 1);
    toast.show('เปลี่ยนสถานะเป็นรอยืนยันแล้ว', 'success');
  };

  const handleFinalizeWorkflow = () => {
    if (!gradebookComplete) {
      toast.show('ยังปิดผลไม่ได้: คะแนนยังไม่ครบ', 'error');
      return;
    }
    const next = finalizeGradebook(classroom, subject, {
      grades,
      manualAssessments,
      manualScores,
      savedAt: Date.now(),
    }, SCORE_WEIGHT.version);
    queueGradebookWorkflowCloudSync(next);
    setWorkflowKey((key) => key + 1);
    toast.show('ปิดผลและเก็บสำเนาคะแนนรุ่นนี้แล้ว', 'success');
  };

  const handleReopenWorkflow = async () => {
    const reason = await appPrompt('ระบุเหตุผลที่เปิดแก้ไขผลอีกครั้ง');
    if (!reason?.trim()) return;
    const next = reopenGradebook(classroom, subject, reason);
    queueGradebookWorkflowCloudSync(next);
    setWorkflowKey((key) => key + 1);
    toast.show('เปิดสมุดคะแนนให้แก้ไขอีกครั้งแล้ว', 'success');
  };

  const handleFinal = (studentCode: string, value: string) => {
    if (!ensureGradebookEditable()) return;
    if (value.trim() === '') {
      updateFinalExam(classroom, studentCode, undefined, subject);
      reload();
      return;
    }
    const num = Number(value);
    if (Number.isNaN(num)) return;
    const v = Math.max(0, Math.min(examMax.final, Math.round(num * 10) / 10));
    updateFinalExam(classroom, studentCode, v, subject);
    reload();
  };

  const handleMidterm = (studentCode: string, value: string) => {
    if (!ensureGradebookEditable()) return;
    if (value.trim() === '') {
      updateMidtermExam(classroom, studentCode, undefined, subject);
      reload();
      return;
    }
    const num = Number(value);
    if (Number.isNaN(num)) return;
    const v = Math.max(0, Math.min(examMax.midterm, Math.round(num * 10) / 10));
    updateMidtermExam(classroom, studentCode, v, subject);
    reload();
  };

  const handleSync = async () => {
    if (!ensureGradebookEditable()) return;
    setLoading(true);
    try {
      const r = await withTimeout(
        syncAllFromProgressAsync(classroom, subject),
        12000,
        'การนำเข้าคะแนนจากกิจกรรม',
      );
      reload();
      let msg = `🔄 ผลการนำเข้าคะแนนจากเว็บ — ${classroom}\n\n`;
      msg += `☁️ ดึง progress จาก Firebase: ${r.firebaseProgressDownloaded} คน\n`;
      if (!r.firebaseProgressAvailable) {
        msg += `⚠️ Firebase ยังไม่ได้ตั้งค่า ระบบใช้ข้อมูลในเครื่องนี้เท่านั้น\n`;
      } else if (r.firebaseProgressError) {
        msg += `⚠️ ดึง Firebase ไม่สำเร็จ: ${r.firebaseProgressError}\n`;
      }
      msg += `✅ อัปเดตได้: ${r.studentsUpdated} คน (${r.indicatorsUpdated} รายการตัวชี้วัด)\n`;
      if (r.firebaseGradeSaved === true) {
        msg += `☁️ บันทึกสมุดคะแนนขึ้น Firebase สำเร็จ\n`;
      } else if (r.firebaseGradeSaved === false) {
        msg += `❌ บันทึกสมุดคะแนนขึ้น Firebase ไม่สำเร็จ: ${r.firebaseGradeError || 'ไม่ทราบสาเหตุ'}\n`;
      }
      msg += `   • Match จากชื่อตรง: ${r.matchedByExact} คน\n`;
      msg += `   • Match จากเลขที่: ${r.matchedByNumber} คน\n`;
      msg += `   • Match จากชื่อบางส่วน: ${r.matchedByName} คน\n\n`;
      if (r.notFound.length > 0) {
        msg += `⚠️ ไม่พบ progress data: ${r.notFound.length} คน\n`;
        msg += `   (นักเรียนเหล่านี้ยังไม่ได้ login + เรียนในเว็บ)\n`;
        if (r.notFound.length <= 10) {
          r.notFound.forEach((n) => (msg += `   • เลข ${n.no}: ${n.name}\n`));
        }
      }
      toast.show(
        msg,
        r.firebaseGradeSaved === false ? 'error' : r.studentsUpdated > 0 ? 'success' : 'info',
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.show(`นำเข้า K/P/A ไม่สำเร็จ: ${msg}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncAllClassrooms = async () => {
    setLoading(true);
    try {
      let totalStudentsUpdated = 0;
      let totalIndicatorsUpdated = 0;
      let totalSubjectsSynced = 0;
      let skippedFinalized = 0;
      let failedSaves = 0;
      for (const cls of allClassrooms2569) {
        const subs = getSubjectsForClassroom(cls);
        for (const subj of subs) {
          if (loadGradebookWorkflow(cls, subj.id).state === 'finalized') {
            skippedFinalized += 1;
            continue;
          }
          const r = await withTimeout(
            syncAllFromProgressAsync(cls, subj.id),
            12000,
            `ซิงก์ ${cls} (${subj.title})`,
          );
          totalSubjectsSynced += 1;
          totalStudentsUpdated += r.studentsUpdated;
          totalIndicatorsUpdated += r.indicatorsUpdated;
          if (r.firebaseGradeSaved === false) failedSaves += 1;
        }
      }
      reload();
      let msg = `🌐 ซิงก์คะแนนทุกห้อง-ทุกวิชาเสร็จแล้ว (${allClassrooms2569.length} ห้อง / ${totalSubjectsSynced} วิชา)\n\n`;
      msg += `✅ อัปเดตคะแนนนักเรียนรวม: ${totalStudentsUpdated} รายการ (${totalIndicatorsUpdated} ตัวชี้วัด)\n`;
      if (skippedFinalized > 0) {
        msg += `🔒 ข้ามสมุดคะแนนที่ปิดผลแล้ว ${skippedFinalized} วิชา\n`;
      }
      if (failedSaves > 0) {
        msg += `⚠️ บันทึกขึ้น Firebase ไม่สำเร็จ ${failedSaves} วิชา (เก็บไว้ในเครื่องแล้ว)\n`;
      } else {
        msg += `☁️ บันทึกสมุดคะแนนทุกห้องขึ้น Firebase เรียบร้อย`;
      }
      toast.show(msg, failedSaves > 0 ? 'error' : totalStudentsUpdated > 0 ? 'success' : 'info');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.show(`ซิงก์ทุกห้องไม่สำเร็จ: ${msg}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDiagnose = () => {
    const d = diagnoseProgress(classroom);
    let msg = `🔍 Diagnostic — ห้อง ${classroom}\n\n`;
    msg += `จำนวน progress key ทั้งหมดในเครื่อง: ${d.totalKeys}\n`;
    msg += `ที่อยู่ในห้อง ${classroom}: ${d.classroomKeys.length} key\n\n`;
    if (d.classroomKeys.length > 0) {
      msg += `รายละเอียด progress data ที่พบในห้องนี้:\n`;
      d.classroomKeys.forEach((k) => {
        const parts = k.split('_');
        msg += `   • เลข ${parts[1]}: ${parts.slice(2).join('_')}\n`;
      });
    } else {
      msg += `❌ ไม่พบ progress data ของห้องนี้เลย\n`;
      msg += `แปลว่ายังไม่มีนักเรียนในห้องนี้ login + เรียนในเว็บ\n\n`;
      msg += `วิธีทดสอบ:\n`;
      msg += `1. Logout admin\n`;
      msg += `2. ไป /login → กรอกชื่อ + ห้อง ${classroom} + เลขที่\n`;
      msg += `3. ไปคอร์สเรียน → เปิดบทเรียน → ดูสไลด์ + ทำควิซ\n`;
      msg += `4. กลับมา admin → กดปุ่ม "นำเข้า K/P/A จากเว็บ"`;
    }
    toast.show(msg, 'info');
  };

  const handleReset = async () => {
    if (!ensureGradebookEditable()) return;
    if (!await appConfirm(`ลบคะแนนทั้งห้อง ${classroom} แล้วเริ่มใหม่จากรายชื่อ 2569?`)) return;
    initClassroom(classroom, subject);
    reload();
  };

  const handleFetchFirebase = async () => {
    setLoading(true);
    try {
      const remote = await withTimeout(
        fetchClassroomFromFirebase(classroom, subject),
        12000,
        'การดึงสมุดคะแนนจาก Firebase',
      );
      if (remote) {
        const currentLocal = loadGrades(classroom, subject);
        const merged = mergeRemoteWithLocalGrades(remote, currentLocal);
        cacheGradesLocally(classroom, merged, subject);
        reload();
        toast.show('ดึงข้อมูลจาก Firebase สำเร็จ ✓', 'success');
      } else {
        toast.show('ไม่พบข้อมูลสำหรับห้องเรียนนี้บน Firebase', 'error');
      }
    } catch (error) {
      toast.show(`${error instanceof Error ? error.message : String(error)} — แสดงข้อมูลที่บันทึกในเครื่องแทน`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateManualAssessment = () => {
    if (!ensureGradebookEditable()) return;
    const title = draftAssessment.title.trim();
    const indicatorId = draftAssessment.indicatorId || indicators[0]?.id;
    if (!title) {
      toast.show('กรุณาตั้งชื่องานหรือใบงานก่อน', 'error');
      return;
    }
    if (!indicatorId) {
      toast.show('ยังไม่มีตัวชี้วัดให้ผูกคะแนน', 'error');
      return;
    }
    createManualAssessment(classroom, subject, {
      title,
      indicatorId,
      category: draftAssessment.category,
      maxScore: Math.max(1, draftAssessment.maxScore || 1),
    });
    setDraftAssessment((prev) => ({ ...prev, title: '' }));
    reload();
    toast.show('เพิ่มงาน/ใบงานนอกเว็บแล้ว กรอกคะแนนแล้วกดคำนวณเข้า K/P ได้เลย', 'success');
  };

  const handleManualScore = (assessment: ManualAssessment, studentCode: string, raw: string) => {
    if (!ensureGradebookEditable()) return;
    const score = raw.trim() === '' ? null : Number(raw);
    updateManualAssessmentScore(classroom, subject, assessment.id, studentCode, score);
    applyManualAssessmentsToGrades(classroom, subject);
    reload();
  };

  const handleApplyManualAssessments = () => {
    if (!ensureGradebookEditable()) return;
    const result = applyManualAssessmentsToGrades(classroom, subject);
    reload();
    toast.show(
      `คำนวณงานนอกเว็บเข้า K/P แล้ว: นักเรียน ${result.studentsUpdated} คน, ตัวชี้วัด ${result.indicatorsUpdated} รายการ`,
      'success'
    );
  };

  const handleDeleteManualAssessment = async (assessmentId: string) => {
    if (!ensureGradebookEditable()) return;
    if (!await appConfirm('ลบงานนี้และคะแนนที่กรอกไว้ทั้งหมด?')) return;
    deleteManualAssessment(classroom, subject, assessmentId);
    applyManualAssessmentsToGrades(classroom, subject);
    reload();
  };

  useEffect(() => {
    if (!scoreDialog && !practiceDialog) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setScoreDialog(null);
        setPracticeDialog(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [practiceDialog, scoreDialog]);

  const dialogStudent = scoreDialog
    ? grades.find((grade) => grade.studentCode === scoreDialog.studentCode)
    : undefined;
  const dialogIndicator = scoreDialog
    ? indicators.find((indicator) => indicator.id === scoreDialog.indicatorId)
    : undefined;
  const dialogIndicatorScore = dialogStudent && scoreDialog
    ? dialogStudent.indicators[scoreDialog.indicatorId]
    : undefined;
  const dialogHasSourceBreakdown = dialogIndicatorScore
    && (dialogIndicatorScore.webK !== undefined
      || dialogIndicatorScore.manualK !== undefined
      || dialogIndicatorScore.teacherK !== undefined);
  const dialogWebK = dialogIndicatorScore?.webK
    ?? (dialogHasSourceBreakdown ? 0 : dialogIndicatorScore?.k || 0);
  const dialogKnowledgeItems = scoreDialog
    ? manualAssessments.filter((assessment) => (
        assessment.indicatorId === scoreDialog.indicatorId && assessment.category === 'k'
      ))
    : [];
  const practiceDialogStudent = practiceDialog
    ? grades.find((grade) => grade.studentCode === practiceDialog.studentCode)
    : undefined;
  const practiceDialogIndicator = practiceDialog
    ? indicators.find((indicator) => indicator.id === practiceDialog.indicatorId)
    : undefined;
  const practiceDialogScore = practiceDialogStudent && practiceDialog
    ? practiceDialogStudent.indicators[practiceDialog.indicatorId]
    : undefined;
  const practiceHasSourceBreakdown = practiceDialogScore
    && (practiceDialogScore.webPScore !== undefined
      || practiceDialogScore.manualPScore !== undefined
      || practiceDialogScore.teacherPScore !== undefined);
  const legacyPracticeScore = practiceDialogScore?.p === 'ดี'
    ? 30
    : practiceDialogScore?.p === 'ปานกลาง'
      ? 20
      : practiceDialogScore?.pAssessed ? 15 : 0;
  const practiceWebScore = practiceDialogScore?.webPScore
    ?? (practiceHasSourceBreakdown ? 0 : legacyPracticeScore);
  const practiceTotalScore = practiceDialogScore?.pScore
    ?? Math.max(
      Math.min(PRACTICE_MAX_SCORE, practiceWebScore + (practiceDialogScore?.manualPScore || 0)),
      practiceDialogScore?.teacherPScore || 0,
    );
  const dialogPracticeItems = practiceDialog
    ? manualAssessments.filter((assessment) => (
        assessment.indicatorId === practiceDialog.indicatorId && assessment.category === 'p'
      ))
    : [];
  const homeworkAssessmentIds = new Set(
    loadAssignments().flatMap((assignment) => [
      assignment.linkedAssessmentId,
      assignment.linkedKnowledgeAssessmentId,
      assignment.linkedPracticeAssessmentId,
    ]).filter((id): id is string => Boolean(id)),
  );

  return (
    <div className={`gradebook ${printableMode ? 'print-mode official-landscape-section' : ''}`}>
      {/* Printable header */}
      <div className="gb-print-header">
        <h1>{SCHOOL_NAME}</h1>
        <p>{SCHOOL_AFFILIATION}</p>
        <p>รายงานผลคะแนนเก็บวิชาเทคโนโลยี (K/P/A) • {getGradingPeriodLabel(classroom)}</p>
        <p style={{ fontWeight: 'bold', marginTop: '0.25rem' }}>
          ชั้น {classroom} • วิชา{subjectsAvailable.find((s) => s.id === subject)?.title || ''} ({subjectsAvailable.find((s) => s.id === subject)?.code || ''})
        </p>
        <p style={{ marginTop: '0.25rem' }}>ครูประจำวิชา: {COURSE_TEACHER_NAME}</p>
      </div>
      {/* Toolbar */}
      <div className="no-print" role="status" aria-live="polite" style={{ padding: '10px 14px', marginBottom: 12, background: saveStatus.state === 'error' ? '#fff1f2' : '#f1f5f9', borderRadius: 8 }}>
        {saveStatus.state === 'idle' && 'ยังไม่มีรายการแก้คะแนนส่งขึ้นคลาวด์ในรอบนี้'}
        {saveStatus.state === 'saving' && `กำลังบันทึกขึ้นคลาวด์ (${saveStatus.pending} รายการ)`}
        {saveStatus.state === 'saved' && saveStatus.pending === 0 && 'บันทึกการแก้คะแนนขึ้นคลาวด์แล้ว'}
        {saveStatus.state === 'error' && `ส่งไม่สำเร็จ — มี ${saveStatus.pending} รายการรอส่ง กรุณาเปิดหน้านี้ไว้`}
        {saveStatus.error && <small style={{ display: 'block' }}>{saveStatus.error}</small>}
        {saveStatus.pending > 0 && <button type="button" className="btn-secondary" onClick={() => void retryGradeSaves()} disabled={saveStatus.state === 'saving'}>ลองส่งใหม่</button>}
        <small style={{ display: 'block' }}>สถานะนี้ครอบคลุมการแก้ K/P/A และคะแนนสอบในสมุดคะแนน</small>
      </div>
      <div className="gb-toolbar">
        <div className="filter-group">
          <label><CalendarRange size={14} /> ปีการศึกษา</label>
          <select value={period.academicYear} onChange={(event) => changePeriod({ academicYear: event.target.value })}>
            <option value="2568">2568</option>
            <option value="2569">2569</option>
            <option value="2570">2570</option>
          </select>
        </div>
        <div className="filter-group">
          <label>ภาคเรียน</label>
          <select value={period.term} onChange={(event) => changePeriod({ term: event.target.value === '2' ? '2' : '1' })}>
            <option value="1">ภาคเรียนที่ 1</option>
            <option value="2">ภาคเรียนที่ 2</option>
          </select>
        </div>
        <div className="filter-group">
          <label><Users size={14} /> ชั้นเรียน</label>
          <select value={classroom} onChange={(e) => setClassroom(e.target.value)}>
            {allClassrooms2569.map((c) => (
              <option key={c} value={c}>
                {c} ({students2569[c]?.length || 0} คน)
              </option>
            ))}
          </select>
        </div>
        {workflow.state === 'draft' && (
          <button className="btn-secondary" onClick={handleReviewWorkflow} disabled={!gradebookComplete}>
            <CircleCheckBig size={14} /> ส่งรอยืนยัน
          </button>
        )}
        {workflow.state === 'review' && (
          <button className="btn-primary" onClick={handleFinalizeWorkflow} disabled={!gradebookComplete}>
            <LockKeyhole size={14} /> ปิดผล
          </button>
        )}
        {workflow.state === 'finalized' && (
          <button className="btn-secondary" onClick={handleReopenWorkflow}>
            เปิดแก้ไขใหม่
          </button>
        )}
        <button className="btn-secondary" onClick={handleSync} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'กำลังดึงคะแนน...' : 'นำเข้า K/P/A จากเว็บ (Firebase)'}
        </button>
        <button
          className="btn-secondary"
          onClick={handleSyncAllClassrooms}
          disabled={loading}
          title="ซิงก์คะแนนจากเว็บให้ครบทุกห้อง (ป.1–ม.3) และทุกวิชาในปุ่มเดียว"
        >
          <RefreshCw size={14} /> {loading ? 'กำลังซิงก์...' : 'ซิงก์ทุกห้อง-ทุกวิชา'}
        </button>
        <button className="btn-secondary" onClick={() => setShowLinkage(!showLinkage)}>
          <LinkIcon size={14} /> {showLinkage ? 'ซ่อน' : 'ดู'} การเชื่อมโยงตัวชี้วัด↔หน่วย
        </button>
        <button className="btn-secondary" onClick={handleDiagnose}>
          <Info size={14} /> Diagnose (ตรวจปัญหา)
        </button>
        <button className="btn-secondary" onClick={handleFetchFirebase} disabled={loading}>
          <BookOpen size={14} /> ดึงจาก Firebase
        </button>
        <button className="btn-secondary" onClick={handleReset}>
          <RefreshCw size={14} /> รีเซ็ตจากรายชื่อ
        </button>
        <button className="btn-secondary" onClick={handlePrint}>
          <Printer size={14} /> พิมพ์รายงานคะแนน
        </button>
        <button
          className="btn-primary"
          style={{
            background: 'linear-gradient(135deg, #16a34a, #15803d)',
            color: 'white',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontWeight: 700,
            padding: '8px 16px',
            borderRadius: 8,
            boxShadow: '0 2px 8px rgba(22, 163, 74, 0.25)',
          }}
          onClick={() => setShowOfficialExportModal(true)}
        >
          <FileSpreadsheet size={16} /> 📄 ส่งออก ปพ.5 & Excel ส่งวิชาการ
        </button>
        <button
          type="button"
          className="btn-primary"
          style={{
            background: 'linear-gradient(135deg, #0284c7, #0369a1)',
            color: 'white',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontWeight: 700,
            padding: '8px 16px',
            borderRadius: 8,
            boxShadow: '0 2px 8px rgba(2, 132, 199, 0.25)',
          }}
          onClick={() => setShowBatchSlipsModal(true)}
        >
          <Printer size={16} /> 🖨️ พิมพ์ใบแจ้งเกรดทั้งห้อง (ปพ.6)
        </button>
        <div style={{ flex: 1 }} />
        <button className="btn-export" onClick={() => downloadCSV(classroom, subject)}>
          <Download size={16} /> Export CSV
        </button>
      </div>
      <div role="status" aria-live="polite" style={{ padding: '10px 14px', marginBottom: 12, borderRadius: 8, background: workflow.state === 'finalized' ? '#dcfce7' : workflow.state === 'review' ? '#fef3c7' : '#eff6ff' }}>
        <strong>สถานะผลคะแนน: {workflow.state === 'finalized' ? 'ปิดผลแล้ว' : workflow.state === 'review' ? 'รอยืนยัน' : gradebookComplete ? 'คะแนนครบ — พร้อมส่งตรวจ' : 'ยังไม่ครบ'}</strong>
        {workflow.finalizedAt && <small style={{ display: 'block' }}>เก็บสำเนาเมื่อ {new Date(workflow.finalizedAt).toLocaleString('th-TH')} • เกณฑ์ {workflow.policyVersion}</small>}
        {workflow.reopenReason && workflow.state === 'draft' && <small style={{ display: 'block' }}>เหตุผลที่เปิดแก้ไข: {workflow.reopenReason}</small>}
        <small style={{ display: 'block' }}>
          {workflowCloudStatus.state === 'saving' && 'กำลังส่งสถานะปิดผลขึ้นคลาวด์'}
          {workflowCloudStatus.state === 'saved' && workflowCloudStatus.pending === 0 && 'สถานะปิดผลขึ้นคลาวด์แล้ว'}
          {workflowCloudStatus.state === 'error' && `ส่งสถานะปิดผลไม่สำเร็จ (${workflowCloudStatus.pending} รายการรอส่ง)`}
          {workflowCloudStatus.state === 'idle' && 'ยังไม่มีการเปลี่ยนสถานะที่ต้องส่งขึ้นคลาวด์'}
        </small>
        {workflowCloudStatus.pending > 0 && (
          <button type="button" className="btn-secondary" onClick={() => void retryGradebookWorkflowCloudSync()} disabled={workflowCloudStatus.state === 'saving'}>
            ลองส่งสถานะปิดผลใหม่
          </button>
        )}
      </div>

      {/* Subject tabs — แสดงเฉพาะห้องที่มีหลายวิชา (ม.1-3) */}
      {subjectsAvailable.length > 1 && (
        <div className="subject-tabs">
          <span className="st-label">📚 เลือกวิชา:</span>
          {subjectsAvailable.map((s) => (
            <button
              key={s.id}
              className={`subject-tab ${subject === s.id ? 'active' : ''}`}
              onClick={() => setSubject(s.id)}
            >
              <span style={{ fontSize: '1.1rem' }}>{s.emoji}</span>
              <strong>{classroom} {s.title}</strong>
              <small>({s.code})</small>
            </button>
          ))}
        </div>
      )}

      {/* Info */}
      {!gradebookReady ? (
        <div className="empty-state-card">
          <RefreshCw size={48} style={{ color: '#B45309' }} />
          <h3>กำลังดึงคะแนนจาก Firebase...</h3>
          <p>รอสักครู่ ระบบกำลังโหลดคะแนนจริงของห้อง {classroom}</p>
        </div>
      ) : indicators.length === 0 ? (
        <div className="empty-state-card">
          <FileSpreadsheet size={48} style={{ color: '#6b7280' }} />
          <h3>ยังไม่มีตัวชี้วัดสำหรับชั้น {classroom}</h3>
          <p>(ระดับอนุบาล ไม่มีตัวชี้วัด ว 4.2 ในระบบนี้)</p>
        </div>
      ) : grades.length === 0 ? (
        <div className="empty-state-card">
          <Users size={48} style={{ color: '#B45309' }} />
          <h3>ยังไม่ได้นำเข้ารายชื่อห้องนี้</h3>
          <button className="btn-primary" onClick={() => { initClassroom(classroom, subject); reload(); }}>
            นำเข้ารายชื่อนักเรียน 2569
          </button>
        </div>
      ) : (
        <>
          {/* Help banner — แสดงเฉพาะตอนคะแนนยังเป็น 0 หมด */}
          {grades.every((g) =>
            Object.values(g.indicators).every((s) => s.k === 0)
          ) && (
            <div className="gb-help-banner">
              <div style={{ display: 'flex', gap: 8 }}>
                <span style={{ fontSize: 24 }}>💡</span>
                <div>
                  <strong>ทำไมคะแนนยังเป็น 0 หมด?</strong>
                  <p style={{ margin: '4px 0 8px', fontSize: '0.88rem', lineHeight: 1.6 }}>
                    คะแนน K (และ P, A) จะอัปเดตอัตโนมัติเมื่อนักเรียนทำกิจกรรมในเว็บ
                    (อ่านสไลด์ ดูวิดีโอ เล่นเกม ทำควิซ) เนื่องจากตอนนี้ยังเป็น 0 ทั้งหมด
                    แปลว่ายังไม่มีนักเรียนในห้องนี้ login เข้ามาเรียน
                  </p>
                  <strong style={{ fontSize: '0.88rem' }}>วิธีแก้:</strong>
                  <ol style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: '0.85rem', lineHeight: 1.7 }}>
                    <li>ให้นักเรียนเข้าเว็บ → กดปุ่ม <em>"เข้าสู่ระบบ"</em> → กรอกชื่อ + ห้อง + เลขที่ <strong style={{ color: '#dc2626' }}>(ตามรายชื่อในตารางนี้)</strong></li>
                    <li>นักเรียนเลือก <em>"คอร์สเรียน"</em> → ทำกิจกรรม + แบบทดสอบ</li>
                    <li>ครูกลับมาที่นี่ → กดปุ่ม <strong>🔄 "นำเข้า K/P/A จากเว็บ"</strong> → คะแนนจะปรากฏ!</li>
                    <li>ถ้ายังไม่ขึ้น → กดปุ่ม <strong>ℹ️ "Diagnose"</strong> เพื่อดูว่ามี progress data ของใครบ้าง</li>
                  </ol>
                  <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#6b7280' }}>
                    💡 ครูสามารถกรอก K, P, A เองได้โดยตรงในตาราง — ระบบ auto-sync เป็นแค่ตัวช่วย
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Manual/outside-web assignments */}
          <div className="gb-manual">
            <div className="gb-manual-head">
              <div>
                <h4>งาน/ใบงานนอกเว็บที่นำมาคิดคะแนน</h4>
                <p>
                  ใช้กับใบงานกระดาษ งานในห้อง งานกลุ่ม หรือคะแนนจากกิจกรรมนอกเว็บ
                  เลือกตัวชี้วัดและประเภท K/P แล้วระบบจะหารคะแนนตามคะแนนเต็มของงานนั้น
                </p>
              </div>
              <button
                className="btn-primary"
                onClick={handleApplyManualAssessments}
                disabled={manualAssessments.length === 0}
              >
                <Calculator size={14} /> คำนวณเข้า K/P
              </button>
            </div>

            <div className="gb-manual-form">
              <input
                type="text"
                value={draftAssessment.title}
                onChange={(e) => setDraftAssessment((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="ชื่องาน เช่น ใบงานที่ 1 ลำดับขั้นตอน"
              />
              <select
                value={draftAssessment.indicatorId}
                onChange={(e) => setDraftAssessment((prev) => ({ ...prev, indicatorId: e.target.value }))}
              >
                {indicators.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.code} — {ind.title}
                  </option>
                ))}
              </select>
              <select
                value={draftAssessment.category}
                onChange={(e) => setDraftAssessment((prev) => ({ ...prev, category: e.target.value as AssessmentCategory }))}
              >
                <option value="k">K ความรู้</option>
                <option value="p">P ทักษะ/ปฏิบัติ</option>
              </select>
              <input
                type="number"
                min={1}
                value={draftAssessment.maxScore}
                onChange={(e) => setDraftAssessment((prev) => ({ ...prev, maxScore: parseInt(e.target.value) || 1 }))}
                aria-label="คะแนนเต็มของงาน"
              />
              <button className="btn-secondary" onClick={handleCreateManualAssessment}>
                <Plus size={14} /> เพิ่มงาน
              </button>
            </div>

            {manualAssessments.length === 0 ? (
              <div className="gb-manual-empty">
                ยังไม่มีงานนอกเว็บ ครูสามารถเพิ่มใบงานหรือภาระงาน แล้วกรอกคะแนนเพื่อคิดเข้า K/P ของตัวชี้วัดได้
              </div>
            ) : (
              <div className="gb-manual-table-wrap">
                <table className="gb-manual-table">
                  <thead>
                    <tr>
                      <th className="ma-student-col">เลขที่</th>
                      <th className="ma-name-col">ชื่อ-สกุล</th>
                      {manualAssessments.map((assessment) => {
                        const indicator = indicators.find((ind) => ind.id === assessment.indicatorId);
                        return (
                          <th key={assessment.id}>
                            <div className="ma-assessment-head">
                              <strong>{assessment.title}</strong>
                              <small>
                                {indicator?.code || 'ตัวชี้วัด'} • {assessment.category.toUpperCase()} • เต็ม {assessment.maxScore}
                              </small>
                              <button
                                type="button"
                                className="ma-delete"
                                onClick={() => handleDeleteManualAssessment(assessment.id)}
                                title="ลบงานนี้"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {grades.map((g) => (
                      <tr key={g.studentCode}>
                        <td className="text-center ma-student-col">{g.studentNo}</td>
                        <td className="ma-name-col">{g.name}</td>
                        {manualAssessments.map((assessment) => (
                          <td key={assessment.id} className="text-center">
                            <input
                              type="number"
                              min={0}
                              max={assessment.maxScore}
                              step="any"
                              className="ma-score-input"
                              value={manualScores[assessment.id]?.[g.studentCode] ?? ''}
                              onChange={(e) => handleManualScore(assessment, g.studentCode, e.target.value)}
                              placeholder="-"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Linkage panel */}
          {showLinkage && (
            <div className="gb-linkage">
              <h4>🔗 การเชื่อมโยงตัวชี้วัด ↔ หน่วยการเรียนในเว็บ</h4>
              <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '0 0 1rem' }}>
                เมื่อนักเรียนทำกิจกรรมในหน่วยที่เชื่อมโยง → คะแนน K/P/A ของตัวชี้วัดนั้นจะอัปเดตอัตโนมัติ
              </p>
              <div className="gb-linkage-grid">
                {getLinkedUnits(classroom, subject).map(({ indicator, units }) => (
                  <div key={indicator.id} className="linkage-card">
                    <div className="lc-head">
                      <span className="lc-code">{indicator.code}</span>
                      <span className="lc-max">เต็ม {indicator.maxScore}</span>
                    </div>
                    <div className="lc-title">{indicator.title}</div>
                    {units.length === 0 ? (
                      <div className="lc-empty">⚠ ยังไม่มีหน่วยที่เชื่อม</div>
                    ) : (
                      <div className="lc-units">
                        {units.map(({ gradeId, unitNo }) => {
                          const g = findGrade(gradeId);
                          const unit = g?.units?.find((u: { no: number }) => u.no === unitNo);
                          return (
                            <a
                              key={`${gradeId}_${unitNo}`}
                              href={`/curriculum/${gradeId}/unit/${unitNo}`}
                              target="_blank"
                              rel="noreferrer"
                              className="lc-unit-pill"
                            >
                              {g?.emoji} หน่วย {unitNo}: {unit?.title}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Indicator legend */}
          <div className="gb-indicators">
            <strong>ตัวชี้วัดของชั้น {classroom}:</strong>
            <div className="ind-list">
              {indicators.map((ind) => (
                <span key={ind.id} className="ind-pill" title={ind.title}>
                  {ind.code}
                </span>
              ))}
            </div>
          </div>

          {examMax.midterm > 0 && (
            <div className={`gb-exam-health ${gradeStats.midtermMissing === 0 ? 'complete' : 'warning'}`}>
              <div>
                <strong>สถานะคะแนนครึ่งเทอม 1 / กลางภาค</strong>
                <span>{gradeStats.midtermEntered}/{grades.length} คน</span>
              </div>
              <p>
                {gradeStats.midtermMissing === 0
                  ? `ห้อง/วิชานี้กรอกคะแนนกลางภาคครบแล้ว เฉลี่ยรวมตอนนี้ ${gradeStats.averageTotal.toFixed(2)}/${SCORE_WEIGHT.TOTAL}`
                  : `ยังขาดคะแนนกลางภาค ${gradeStats.midtermMissing} คน คะแนนรวมตอนนี้จึงยังต่ำกว่าความจริง`}
              </p>
              <small>ช่องสอบว่าง = ยังไม่กรอกคะแนน, เลข 0 = ให้คะแนนศูนย์</small>
            </div>
          )}

          {/* Table */}
          <p className="gb-input-help">คะแนน K และสอบ: กด Enter หรือคลิกนอกช่องเพื่อบันทึก · ล้าง K เพื่อกลับไปใช้คะแนนเว็บและงาน · ช่องสอบว่างคือยังไม่กรอก ส่วน 0 คือให้คะแนนศูนย์</p>
          <div className="gb-table-wrap">
            <table className="gb-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="sticky-col">เลขที่</th>
                  <th rowSpan={2} className="sticky-col" style={{ minWidth: 200 }}>ชื่อ-สกุล</th>
                  {indicators.map((ind) => {
                    const weightPer = SCORE_WEIGHT.COLLECTED / indicators.length;
                    return (
                      <th
                        key={ind.id}
                        colSpan={3}
                        className="ind-header"
                        title={`${ind.title}\n— น้ำหนักในคะแนนเก็บ: ${weightPer.toFixed(2)} คะแนน`}
                      >
                        {ind.code}
                        <br/><small style={{ opacity: 0.85 }}>(เต็ม {weightPer.toFixed(2)})</small>
                      </th>
                    );
                  })}
                  <th rowSpan={2} title="คะแนนเก็บรวมจากทุกตัวชี้วัด">
                    คะแนนเก็บ<br/><small>(เต็ม {SCORE_WEIGHT.COLLECTED})</small>
                  </th>
                  {examMax.midterm > 0 && (
                    <th rowSpan={2}><Calculator size={12}/> กลางภาค<br/><small>(เต็ม {examMax.midterm})</small></th>
                  )}
                  <th rowSpan={2}><Calculator size={12}/> ปลายภาค<br/><small>(เต็ม {examMax.final})</small></th>
                  <th rowSpan={2} className="total-col">รวม<br/><small>(เต็ม {SCORE_WEIGHT.TOTAL})</small></th>
                  <th rowSpan={2} className="grade-col">เกรด</th>
                </tr>
                <tr>
                  {indicators.map((ind) => (
                    <React.Fragment key={ind.id}>
                      <th className="sub-h">K<br/><small>({ind.maxScore})</small></th>
                      <th className="sub-h">P</th>
                      <th className="sub-h">A</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grades.map((g) => {
                  const breakdown = computeBreakdown(g, classroom, subject);
                  const grade = computeGrade(g, classroom, subject);
                  return (
                    <tr key={g.studentCode}>
                      <td className="text-center sticky-col">{g.studentNo}</td>
                      <td className="sticky-col">
                        <span style={{ marginRight: 4 }}>{g.emoji}</span>
                        {g.name}
                      </td>
                      {indicators.map((ind) => {
                        const s = g.indicators[ind.id] || { k: 0, maxK: ind.maxScore, p: 'ปานกลาง' as Skill, a: true, updatedAt: 0 };
                        return (
                          <React.Fragment key={ind.id}>
                            <td className="text-center">
                              <div className="k-cell-container">
                                <KScoreInput
                                  score={s.k}
                                  webScore={Number(s.webK || 0) + Number(s.manualK || 0)}
                                  hasTeacherScore={s.teacherK !== undefined}
                                  maxScore={ind.maxScore}
                                  onSave={(val) => handleTeacherK(g.studentCode, ind.id, val)}
                                />
                                <button
                                  type="button"
                                  className="k-more-btn"
                                  onClick={() => openKnowledgeDialog(g.studentCode, ind.id)}
                                  title="เปิดรายละเอียด K / เพิ่มงานย่อย"
                                  aria-label="ดูรายละเอียดคะแนน K"
                                >
                                  ⋯
                                </button>
                              </div>
                            </td>
                            <td className="text-center">
                              <button
                                type="button"
                                className={`p-score-button ${!s.pAssessed ? 'level-unassessed' : `level-${s.practiceLevel || (s.p === 'ดี' ? 'ดีมาก' : s.p === 'ปานกลาง' ? 'ดี' : 'พอใช้')}`}`}
                                onClick={() => openPracticeDialog(g.studentCode, ind.id)}
                                title="เปิดรายละเอียดคะแนนปฏิบัติ P"
                              >
                                {!s.pAssessed ? '—' : (s.practiceLevel || (s.p === 'ดี' ? 'ดีมาก' : s.p === 'ปานกลาง' ? 'ดี' : 'พอใช้'))}
                              </button>
                            </td>
                            <td className="text-center">
                              <label
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                title={[
                                  `A ${s.aScore ?? 0}/10`,
                                  `มาเรียนในคาบ ${s.aEvidence?.inClassDays ?? 0} วัน`,
                                  `เข้าใช้ ${s.aEvidence?.activeDays ?? 0} วัน`,
                                  `ลงมือทำ ${s.aEvidence?.practiceCount ?? 0} งาน`,
                                  `ทำแบบทดสอบ ${s.aEvidence?.quizAttempts ?? 0} ครั้ง`,
                                ].join(' • ')}
                              >
                                <input
                                  type="checkbox"
                                  checked={s.a}
                                  onChange={(e) => handleA(g.studentCode, ind.id, e.target.checked)}
                                />
                                <small>{s.aScore ?? 0}/10</small>
                              </label>
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td
                        className="text-center"
                        title={`K=${breakdown.k}/${(SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.K_RATIO).toFixed(2)} • P=${breakdown.p}/${(SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.P_RATIO).toFixed(2)} • A=${breakdown.a}/${(SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.A_RATIO).toFixed(2)}`}
                        style={{ background: '#fef9c3', fontWeight: 700 }}
                      >
                        {breakdown.collected.toFixed(2)}
                      </td>
                      {examMax.midterm > 0 && (
                        <td className="text-center">
                          <ExamScoreInput value={g.midtermExam} max={examMax.midterm} label={`คะแนนสอบกลางภาค เลขที่ ${g.studentNo}`} onSave={(value) => handleMidterm(g.studentCode, value)} />
                        </td>
                      )}
                      <td className="text-center">
                        <ExamScoreInput value={getFinalExamScore(g, classroom)} max={examMax.final} label={`คะแนนสอบปลายภาค เลขที่ ${g.studentNo}`} onSave={(value) => handleFinal(g.studentCode, value)} />
                        {g.finalExam !== undefined && (g.finalExamMax ?? 30) !== examMax.final && (
                          <small style={{ display: 'block' }}>เทียบจากเดิม {g.finalExam}/{g.finalExamMax ?? 30}</small>
                        )}
                      </td>
                      <td className="text-center total-col"><strong>{breakdown.total.toFixed(2)}</strong></td>
                      <td className={`text-center grade-col grade-${grade.replace('.', '_')}`}>
                        <strong>{grade}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Summary */}
          <div className="gb-summary">
            <div>
              <strong>นักเรียนทั้งหมด:</strong> {grades.length} คน
            </div>
            {examMax.midterm > 0 && (
              <div>
                <strong>กลางภาค:</strong> {gradeStats.midtermEntered} / {grades.length} คน
                {gradeStats.midtermMissing > 0 ? ` (ขาด ${gradeStats.midtermMissing})` : ' (ครบแล้ว)'}
              </div>
            )}
            {examMax.final > 0 && (
              <div>
                <strong>ปลายภาค:</strong> {gradeStats.finalEntered} / {grades.length} คน
                {gradeStats.finalMissing > 0 ? ` (ขาด ${gradeStats.finalMissing})` : ' (ครบแล้ว)'}
              </div>
            )}
            <div>
              <strong>คะแนนเฉลี่ย:</strong> {gradeStats.averageTotal.toFixed(2)} / {SCORE_WEIGHT.TOTAL}
            </div>
            <div>
              <strong>เกรดเฉลี่ย:</strong> {gradeStats.averageGrade?.toFixed(2) ?? 'ยังไม่มีผลสรุป'}
            </div>
            <div>
              <strong>เกรดผ่านที่สรุปแล้ว:</strong> {gradeStats.passCount} / {grades.length}
            </div>
          </div>

          {/* คำอธิบายโครงสร้างคะแนน */}
          <div className="score-structure">
            <strong>📐 โครงสร้างคะแนน (รวม {SCORE_WEIGHT.TOTAL}):</strong>
            <span className="ss-pill ss-period">{getGradingPeriodLabel(classroom)}</span>
            <span className="ss-pill ss-collected">
              คะแนนเก็บ {SCORE_WEIGHT.COLLECTED}
              <small style={{ marginLeft: 4, opacity: 0.7 }}>
                ÷ {indicators.length} ตัวชี้วัด = {(SCORE_WEIGHT.COLLECTED / indicators.length).toFixed(2)}/ตัว
              </small>
            </span>
            <span style={{ color: '#9ca3af' }}>=</span>
            <span className="ss-pill ss-k">K {Math.round(SCORE_WEIGHT.K_RATIO * 100)}%</span>
            <span style={{ color: '#9ca3af' }}>+</span>
            <span className="ss-pill ss-p">P {Math.round(SCORE_WEIGHT.P_RATIO * 100)}%</span>
            <span style={{ color: '#9ca3af' }}>+</span>
            <span className="ss-pill ss-a">A {Math.round(SCORE_WEIGHT.A_RATIO * 100)}%</span>
            <span style={{ color: '#9ca3af' }}>+</span>
            {examMax.midterm > 0 && (
              <>
                <span className="ss-pill ss-exam">กลางภาค {examMax.midterm}</span>
                <span style={{ color: '#9ca3af' }}>+</span>
              </>
            )}
            <span className="ss-pill ss-exam">ปลายภาค {examMax.final}</span>
          </div>
        </>
      )}

      {scoreDialog && dialogStudent && dialogIndicator && (
        <div
          className="gb-score-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setScoreDialog(null);
          }}
        >
          <section className="gb-score-modal" role="dialog" aria-modal="true" aria-labelledby="gb-score-modal-title">
            <header className="gb-score-modal-header">
              <div>
                <span>{dialogIndicator.code} • คะแนนเต็ม K {dialogIndicator.maxScore}</span>
                <h3 id="gb-score-modal-title">ใส่คะแนน: {dialogStudent.name}</h3>
                <p>{dialogIndicator.title}</p>
              </div>
              <button type="button" onClick={() => setScoreDialog(null)} title="ปิดหน้าต่าง" aria-label="ปิดหน้าต่างคะแนน">
                <X size={20} />
              </button>
            </header>

            <div className="gb-score-source-summary">
              <div><span>แบบทดสอบ/กิจกรรมอัตโนมัติ</span><strong>{dialogWebK}/{dialogIndicator.maxScore}</strong></div>
              <div><span>การบ้านและงานเพิ่มเติม</span><strong>{dialogIndicatorScore?.manualK || 0}/{dialogIndicator.maxScore}</strong></div>
              <div><span>ครูกรอกเอง</span><strong>{dialogIndicatorScore?.teacherK ?? '-'}/{dialogIndicator.maxScore}</strong></div>
              <div className="total"><span>คะแนน K ที่ใช้จริง</span><strong>{dialogIndicatorScore?.k || 0}/{dialogIndicator.maxScore}</strong></div>
            </div>

            <div className="gb-teacher-k-row">
              <div>
                <strong>ครูใส่คะแนน K โดยตรง</strong>
                <p>เว้นว่างเพื่อล้างคะแนนที่ครูกรอก ระบบจะรวมคะแนนจากเว็บกับงานแล้วตัดไม่ให้เกินคะแนนเต็ม</p>
              </div>
              <div className="gb-teacher-k-controls">
                <label>
                  <TeacherKOverrideInput
                    value={dialogIndicatorScore?.teacherK}
                    maxScore={dialogIndicator.maxScore}
                    onSave={(value) => handleTeacherK(dialogStudent.studentCode, dialogIndicator.id, value)}
                  />
                  <span>/ {dialogIndicator.maxScore}</span>
                </label>
                <div className="gb-score-preset-buttons" aria-label="เลือกคะแนน K สำเร็จรูป">
                  {SCORE_PRESET_OPTIONS.map((preset) => {
                    const presetScore = calculatePresetScore(dialogIndicator.maxScore, preset.ratio);
                    return (
                      <button
                        type="button"
                        className={preset.className}
                        key={preset.ratio}
                        onClick={() => handleTeacherK(
                          dialogStudent.studentCode,
                          dialogIndicator.id,
                          String(presetScore),
                        )}
                        title={`ใส่ ${preset.label} ${preset.scoreLabel} = ${presetScore} คะแนน`}
                      >
                        <b>{preset.label}</b>
                        <span>{preset.scoreLabel} = {presetScore}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="gb-score-items-heading">
              <div>
                <h4>ช่องคะแนนการบ้านและงานเพิ่มเติม</h4>
                <p>การบ้านที่ผูกกับตัวชี้วัดนี้จะปรากฏอัตโนมัติ ช่องคะแนน K ที่ครูกรอกเองจะบันทึกเมื่อกด Enter หรือออกจากช่อง</p>
              </div>
              <span>{dialogKnowledgeItems.length} รายการ</span>
            </div>

            <div className="gb-score-item-list">
              {dialogKnowledgeItems.length === 0 ? (
                <div className="gb-score-item-empty">ยังไม่มีการบ้านหรืองานเพิ่มเติมสำหรับตัวชี้วัดนี้</div>
              ) : dialogKnowledgeItems.map((assessment) => {
                const isHomework = homeworkAssessmentIds.has(assessment.id);
                return (
                  <div className="gb-score-item" key={assessment.id}>
                    <div className="gb-score-item-type">{isHomework ? 'การบ้าน' : 'งานเพิ่มเติม'}</div>
                    {isHomework ? (
                      <div className="gb-score-item-title"><strong>{assessment.title}</strong><small>แก้รายละเอียดงานที่เมนูการบ้าน</small></div>
                    ) : (
                      <label className="gb-score-item-title">
                        <span>ชื่องาน</span>
                        <input
                          type="text"
                          defaultValue={assessment.title}
                          onBlur={(event) => handleKnowledgeItemUpdate(assessment.id, { title: event.target.value })}
                        />
                      </label>
                    )}
                    <label>
                      <span>คะแนนเต็ม</span>
                      <input
                        type="number"
                        min={1}
                        defaultValue={assessment.maxScore}
                        disabled={isHomework}
                        onBlur={(event) => handleKnowledgeItemUpdate(assessment.id, { maxScore: Number(event.target.value) || 1 })}
                      />
                    </label>
                    <div className="gb-score-earned">
                      <span>คะแนนที่ได้</span>
                      <input
                        type="number"
                        min={0}
                        max={assessment.maxScore}
                        step="any"
                        value={manualScores[assessment.id]?.[dialogStudent.studentCode] ?? ''}
                        onChange={(event) => handleKnowledgeItemScore(assessment, dialogStudent.studentCode, event.target.value)}
                        aria-label={`คะแนนที่ได้จาก ${assessment.title}`}
                      />
                      <div className="gb-score-preset-buttons" aria-label={`เลือกคะแนนสำเร็จรูปสำหรับ ${assessment.title}`}>
                        {SCORE_PRESET_OPTIONS.map((preset) => {
                          const presetScore = calculatePresetScore(assessment.maxScore, preset.ratio);
                          return (
                            <button
                              type="button"
                              className={preset.className}
                              key={preset.ratio}
                              onClick={() => handleKnowledgeItemScore(
                                assessment,
                                dialogStudent.studentCode,
                                String(presetScore),
                              )}
                              title={`ใส่ ${preset.label} ${preset.scoreLabel} = ${presetScore} คะแนน`}
                            >
                              <b>{preset.label}</b>
                              <span>{preset.scoreLabel} = {presetScore}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {isHomework ? (
                      <span className="gb-score-linked" title="ลบการบ้านได้จากเมนูการบ้าน">เชื่อมการบ้าน</span>
                    ) : (
                      <button type="button" className="gb-score-delete" onClick={() => handleKnowledgeItemDelete(assessment.id)} title="ลบช่องคะแนน">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="gb-score-add-row">
              <label>
                <span>ชื่องานใหม่</span>
                <input
                  type="text"
                  value={newKnowledgeItem.title}
                  onChange={(event) => setNewKnowledgeItem((current) => ({ ...current, title: event.target.value }))}
                  placeholder="เช่น ใบงานที่ 2 หรือกิจกรรมเพิ่มเติม"
                />
              </label>
              <label>
                <span>คะแนนเต็ม</span>
                <input
                  type="number"
                  min={1}
                  value={newKnowledgeItem.maxScore}
                  onChange={(event) => setNewKnowledgeItem((current) => ({ ...current, maxScore: Number(event.target.value) || 1 }))}
                />
              </label>
              <button type="button" onClick={handleCreateKnowledgeItem}><Plus size={17} /> เพิ่มช่องคะแนน</button>
            </div>

            <footer className="gb-score-modal-footer">
              <span>บันทึกในเครื่องทันทีและส่งต่อไปยัง Firebase อัตโนมัติ</span>
              <button type="button" onClick={() => setScoreDialog(null)}>เสร็จสิ้น</button>
            </footer>
          </section>
        </div>
      )}

      {practiceDialog && practiceDialogStudent && practiceDialogIndicator && (
        <div
          className="gb-score-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPracticeDialog(null);
          }}
        >
          <section
            className="gb-score-modal gb-practice-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gb-practice-modal-title"
          >
            <header className="gb-score-modal-header">
              <div>
                <span>{practiceDialogIndicator.code} • คะแนนปฏิบัติ P เต็ม {PRACTICE_MAX_SCORE}</span>
                <h3 id="gb-practice-modal-title">ประเมินการปฏิบัติ: {practiceDialogStudent.name}</h3>
                <p>{practiceDialogIndicator.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setPracticeDialog(null)}
                title="ปิดหน้าต่าง"
                aria-label="ปิดหน้าต่างคะแนนปฏิบัติ"
              >
                <X size={20} />
              </button>
            </header>

            <div className="gb-score-source-summary">
              <div>
                <span>กิจกรรมและการใช้เว็บอัตโนมัติ</span>
                <strong>{practiceWebScore}/{PRACTICE_MAX_SCORE}</strong>
              </div>
              <div>
                <span>การบ้านและงานปฏิบัติเพิ่มเติม</span>
                <strong>{practiceDialogScore?.manualPScore || 0}/{PRACTICE_MAX_SCORE}</strong>
              </div>
              <div>
                <span>เกณฑ์ปฏิบัติที่ครูประเมิน</span>
                <strong>{practiceDialogScore?.teacherPScore || 0}/{PRACTICE_MAX_SCORE}</strong>
              </div>
              <div className="total">
                <span>คะแนน P ที่ใช้จริง</span>
                <strong>{practiceTotalScore}/{PRACTICE_MAX_SCORE} • {getPracticeLevel(practiceTotalScore)}</strong>
              </div>
            </div>

            <div className="gb-practice-thresholds" aria-label="เกณฑ์แปลผลคะแนนปฏิบัติ">
              <div className="excellent"><strong>24–30</strong><span>ดีมาก</span></div>
              <div className="good" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: 8, padding: '4px 8px', textAlign: 'center' }}><strong>18–23</strong><span>ดี</span></div>
              <div className="fair"><strong>12–17</strong><span>พอใช้</span></div>
              <div className="failed"><strong>0–11</strong><span>ปรับปรุง</span></div>
            </div>

            <div className="gb-score-items-heading gb-practice-heading">
              <div>
                <h4>แบบประเมินการปฏิบัติ ข้อละ 1–3 คะแนน (รูบริก 10 ข้อ)</h4>
                <p>ปรับปรุง = 1 • พอใช้ = 2 • ดีมาก = 3 คะแนนเต็ม • เลือก “ยังไม่ประเมิน” เมื่อต้องการล้างคะแนนรายข้อ</p>
              </div>
              <span>{practiceDialogScore?.teacherPScore || 0}/{PRACTICE_MAX_SCORE} คะแนน</span>
            </div>

            <div className="gb-practice-presets">
              <div>
                <strong>ลงคะแนนครบทุกข้ออัตโนมัติ</strong>
                <span>เลือกครั้งเดียว แล้วระบบใส่คะแนนทั้ง 10 ข้อและบันทึกทันที</span>
              </div>
              <div className="gb-practice-preset-actions" role="group" aria-label="ลงคะแนนปฏิบัติครบทุกข้อ">
                {PRACTICE_PRESET_OPTIONS.map((option) => {
                  const isActive = practiceDialogScore?.practiceCriteria?.length === PRACTICE_CRITERIA.length
                    && practiceDialogScore.practiceCriteria.every((score) => score === option.score);
                  return (
                    <button
                      type="button"
                      className={`score-${option.score}${isActive ? ' active' : ''}`}
                      key={option.score}
                      onClick={() => handlePracticePreset(option.score)}
                      aria-pressed={isActive}
                    >
                      <span>{option.label}</span>
                      <small>{option.scoreLabel} ทุกข้อ</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="gb-practice-rubric">
              {PRACTICE_CRITERIA.map((criterion, index) => {
                const criterionScore = practiceDialogScore?.practiceCriteria?.[index] || 0;
                return (
                  <div className="gb-practice-rubric-row" key={criterion}>
                    <div>
                      <span>{index + 1}</span>
                      <strong>{criterion}</strong>
                    </div>
                    <div className="gb-practice-scale" role="group" aria-label={`${criterion} คะแนน`}>
                      {PRACTICE_RATING_OPTIONS.map((option) => (
                        <button
                          type="button"
                          className={`score-${option.score}${criterionScore === option.score ? ' active' : ''}`}
                          key={option.score}
                          onClick={() => handlePracticeCriterion(index, option.score)}
                          aria-pressed={criterionScore === option.score}
                          title={`${option.label} ${option.scoreLabel} คะแนน`}
                        >
                          <span>{option.label}</span>
                          <small>{option.scoreLabel}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="gb-score-items-heading">
              <div>
                <h4>คะแนนงานปฏิบัติและการบ้าน</h4>
                <p>งานที่เชื่อมกับตัวชี้วัดนี้จะแสดงอัตโนมัติ และครูเพิ่มงานนอกเว็บได้</p>
              </div>
              <span>{dialogPracticeItems.length} รายการ</span>
            </div>

            <div className="gb-score-item-list">
              {dialogPracticeItems.length === 0 ? (
                <div className="gb-score-item-empty">ยังไม่มีงานปฏิบัติหรือการบ้านสำหรับตัวชี้วัดนี้</div>
              ) : dialogPracticeItems.map((assessment) => {
                const isHomework = homeworkAssessmentIds.has(assessment.id);
                return (
                  <div className="gb-score-item" key={assessment.id}>
                    <div className="gb-score-item-type">{isHomework ? 'การบ้าน' : 'งานปฏิบัติ'}</div>
                    {isHomework ? (
                      <div className="gb-score-item-title">
                        <strong>{assessment.title}</strong>
                        <small>แก้รายละเอียดงานที่เมนูการบ้าน</small>
                      </div>
                    ) : (
                      <label className="gb-score-item-title">
                        <span>ชื่องาน</span>
                        <input
                          type="text"
                          defaultValue={assessment.title}
                          onBlur={(event) => handleKnowledgeItemUpdate(assessment.id, { title: event.target.value })}
                        />
                      </label>
                    )}
                    <label>
                      <span>คะแนนเต็ม</span>
                      <input
                        type="number"
                        min={1}
                        defaultValue={assessment.maxScore}
                        disabled={isHomework}
                        onBlur={(event) => handleKnowledgeItemUpdate(assessment.id, { maxScore: Number(event.target.value) || 1 })}
                      />
                    </label>
                    <label className="gb-score-earned">
                      <span>คะแนนที่ได้</span>
                      <input
                        type="number"
                        min={0}
                        max={assessment.maxScore}
                        step="any"
                        value={manualScores[assessment.id]?.[practiceDialogStudent.studentCode] ?? ''}
                        onChange={(event) => handleKnowledgeItemScore(assessment, practiceDialogStudent.studentCode, event.target.value)}
                      />
                    </label>
                    {isHomework ? (
                      <span className="gb-score-linked" title="ลบการบ้านได้จากเมนูการบ้าน">เชื่อมการบ้าน</span>
                    ) : (
                      <button
                        type="button"
                        className="gb-score-delete"
                        onClick={() => handleKnowledgeItemDelete(assessment.id)}
                        title="ลบช่องคะแนน"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="gb-score-add-row">
              <label>
                <span>ชื่องานปฏิบัติใหม่</span>
                <input
                  type="text"
                  value={newPracticeItem.title}
                  onChange={(event) => setNewPracticeItem((current) => ({ ...current, title: event.target.value }))}
                  placeholder="เช่น ปฏิบัติที่ 1 หรือชิ้นงานเพิ่มเติม"
                />
              </label>
              <label>
                <span>คะแนนเต็ม</span>
                <input
                  type="number"
                  min={1}
                  value={newPracticeItem.maxScore}
                  onChange={(event) => setNewPracticeItem((current) => ({ ...current, maxScore: Number(event.target.value) || 1 }))}
                />
              </label>
              <button type="button" onClick={handleCreatePracticeItem}><Plus size={17} /> เพิ่มงานปฏิบัติ</button>
            </div>

            <footer className="gb-score-modal-footer">
              <span>บันทึกในเครื่องทันทีและส่งต่อไปยัง Firebase อัตโนมัติ</span>
              <button type="button" onClick={() => setPracticeDialog(null)}>เสร็จสิ้น</button>
            </footer>
          </section>
        </div>
      )}

      <div className="gb-help">
        <h4>💡 ระบบคำนวณ K / P / A อัตโนมัติ (กดปุ่ม "นำเข้า K/P/A จากเว็บ")</h4>
        <ul>
          <li>
            <strong>K = ความรู้</strong> — คำนวณจาก<em>คะแนนควิซเฉลี่ย</em>ของทุกหน่วยที่เกี่ยวกับตัวชี้วัดนี้
            (ตัวชี้วัด 1 อัน อาจมีหลายหน่วยเรียน → เอามาเฉลี่ย × คะแนนเต็ม)
          </li>
          <li>
            <strong>P = ทักษะ</strong> — คำนวณจาก<em>การลงมือทำ</em>: เกม×3 + วิดีโอ×2 + สไลด์/บทความ×1
            โดยกิจกรรมในคาบได้เต็มน้ำหนัก กิจกรรมนอกคาบได้ 40% และรายการเดิมไม่ถูกนับซ้ำ
            <br/>30 คะแนน = <span style={{ color: '#16a34a', fontWeight: 700 }}>ดีมาก</span> •
            20–29 = <span style={{ color: '#d97706', fontWeight: 700 }}>ปานกลาง</span> •
            15–19 = <span style={{ color: '#2563eb', fontWeight: 700 }}>พอใช้</span> •
            0–14 = <span style={{ color: '#dc2626', fontWeight: 700 }}>ไม่ผ่าน</span>
          </li>
          <li>
            <strong>A = จิตพิสัย</strong> — คำนวณเต็ม 10 จากวันมาเรียนตามตาราง ความสม่ำเสมอ
            การลงมือทำ ความพยายามทำแบบทดสอบ และความสำเร็จของหน่วย ผ่านเมื่อได้อย่างน้อย 6
            <br/>👉 ตั้งตารางสอนได้ที่ Tab "จัดการตารางสอน"
          </li>
          <li><strong>ครูแก้ค่าเองได้</strong> — คลิกคะแนน K หรือระดับ P เพื่อเปิดรายละเอียด เพิ่มงานและกรอกคะแนนได้ตลอด</li>
          <li><strong>งานนอกเว็บ/ใบงาน</strong> — ครูแบ่งคะแนน K/P ได้ คะแนนจากเว็บและงานจะสะสมร่วมกันแต่ไม่เกิน K 15 และ P 30</li>
          <li><strong>AI ป.1-6</strong> — คิดเป็นคะแนนเสริมในตัวชี้วัดที่เกี่ยวข้องเมื่อครูกด “นำเข้า K/P/A จากเว็บ” ไม่แยกเป็นวิชาหลักอีกหนึ่งเกรด</li>
          <li><strong>โครงสร้างสอบ</strong> — {getExamPolicyLabel(classroom)}</li>
          <li><strong>เกรด</strong>: คำนวณอัตโนมัติตามเกณฑ์ไทย (≥80%=4, ≥75%=3.5, ≥70%=3, ≥65%=2.5...)</li>
          <li><strong>Export CSV</strong>: ส่งออกตามรูปแบบไฟล์ Excel เดิม</li>
        </ul>
      </div>

      {/* Printable signatures — มาตรฐานราชการ บรรทัดวันที่ตรงแนวคำว่า "ลงชื่อ" */}
      <div className="gb-print-signatures official-sig-block">
        <div className="gb-sig-block">
          <div className="gb-sig-dots">ลงชื่อ..................................................</div>
          <p className="gb-sig-name">({COURSE_TEACHER_NAME})</p>
          <small className="gb-sig-role">ครูผู้สอน</small>
          <div className="gb-sig-date">{OFFICIAL_DATE_DOTS}</div>
        </div>
        <div className="gb-sig-block">
          <div className="gb-sig-dots">ลงชื่อ..................................................</div>
          <p className="gb-sig-name">({ACADEMIC_HEAD_NAME})</p>
          <small className="gb-sig-role">{ACADEMIC_HEAD_TITLE}</small>
          <div className="gb-sig-date">{OFFICIAL_DATE_DOTS}</div>
        </div>
        <div className="gb-sig-block">
          <div className="gb-sig-dots">ลงชื่อ..................................................</div>
          <p className="gb-sig-name">({SCHOOL_DIRECTOR_NAME})</p>
          <small className="gb-sig-role">{SCHOOL_DIRECTOR_TITLE}</small>
          <div className="gb-sig-date">{OFFICIAL_DATE_DOTS}</div>
        </div>
      </div>

      <OfficialGradeExportModal
        isOpen={showOfficialExportModal}
        initialClassroom={classroom}
        initialSubject={subject}
        onClose={() => setShowOfficialExportModal(false)}
      />

      {showBatchSlipsModal && (
        <StudentGradeSlipPrintLayout
          summary={getClassroomExportSummary(classroom, subject)}
          onClose={() => setShowBatchSlipsModal(false)}
        />
      )}
    </div>
  );
};

export default GradeBook;
