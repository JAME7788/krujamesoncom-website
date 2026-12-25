import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Eye,
  Plus,
  Save,
  Trash2,
  X,
  Sparkles,
  Wand2,
  Link2,
  Check,
  ClipboardCopy,
  EyeOff,
  Zap,
  Pencil,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  loadAssignments, createAssignment, deleteAssignment, updateAssignment,
  isAssignmentPublishedForStudents, formatMissingStudentsMessage,
  getSubmissionsByAssignment, reviewSubmission,
  fetchAssignmentsFromFirebase, fetchSubmissionsFromFirebase,
  generate3TierAssignments,
  isDirectPortalSubmissionUrl,
  submitTeacherClassroomCheckIn,
  loadGoogleDriveBridgeConfig,
  saveGoogleDriveBridgeConfig,
  getGoogleDriveAppsScriptTemplate,
  getSubmissionStorageUsageSummary,
  purgeSubmissionBinaryCache,
  createInteractiveWorksheetFromTemplate,
  evaluateWorksheetSubmissionForTeacher,
  autoGradeInteractiveWorksheetSubmission,
  autoGradeAllWorksheetSubmissions,
  type AssignmentDifficulty, type AssignmentTargetType, type AbilityTier,
  type GoogleDriveBridgeConfig,
} from '../services/homeworkService';
import type { Assignment, Submission } from '../services/homeworkService';
import {
  INTERACTIVE_WORKSHEET_TEMPLATES,
  type InteractiveWorksheetTemplate,
} from '../data/interactiveWorksheetTemplates';
import InteractiveWorksheetBuilder from './InteractiveWorksheetBuilder';
import { allClassrooms2569 } from '../data/students2569';
import { getSubjectsForClassroom, getIndicators } from '../services/gradeService';
import type { Subject } from '../services/gradeService';
import { getTechnologyLessonPlans } from '../data/technologyLessonPlans';
import type { PrimaryTechnologyGradeId } from '../data/technologyTeachingSchedule';
import { loadRoster } from '../services/rosterService';
import './HomeworkManager.css';
import { appAlert, appConfirm, appPrompt } from '../services/appDialogService';

const getSubmissionLinkBadge = (url: string) => {
  if (/canva\.com/i.test(url)) return { label: '🎨 เปิดดูงาน Canva', bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' };
  if (/scratch\.mit\.edu/i.test(url)) return { label: '🐱 เปิดโปรเจกต์ Scratch', bg: '#fef3c7', color: '#b45309', border: '#fde68a' };
  if (/drive\.google\.com|docs\.google\.com/i.test(url)) return { label: '📁 เปิด Google Drive / Docs', bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' };
  if (/youtube\.com|youtu\.be/i.test(url)) return { label: '▶️ เปิดคลิป YouTube', bg: '#fee2e2', color: '#b91c1c', border: '#fecaca' };
  if (/github\.com/i.test(url)) return { label: '💻 เปิดโค้ด GitHub', bg: '#f1f5f9', color: '#0f172a', border: '#cbd5e1' };
  if (/figma\.com/i.test(url)) return { label: '📐 เปิด Figma Design', bg: '#fae8ff', color: '#86198f', border: '#f5d0fe' };
  return { label: '🔗 เปิดลิงก์ผลงาน', bg: '#f8fafc', color: '#334155', border: '#e2e8f0' };
};

const buildDueDateDaysAhead = (days: number): string =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const HomeworkManager: React.FC = () => {
  const [list, setList] = useState(loadAssignments());
  const [show, setShow] = useState(false);
  const [showAuto3Tier, setShowAuto3Tier] = useState(false);
  const [showDriveSetup, setShowDriveSetup] = useState(false);
  const [showWorksheetLibrary, setShowWorksheetLibrary] = useState(false);
  const [libClassroom, setLibClassroom] = useState<string>('ป.1');
  const [builderState, setBuilderState] = useState<{
    open: boolean;
    template: InteractiveWorksheetTemplate | null;
  }>({ open: false, template: null });
  const [driveConfig, setDriveConfig] = useState<GoogleDriveBridgeConfig>(() => loadGoogleDriveBridgeConfig());
  const [storageSummary, setStorageSummary] = useState(() => getSubmissionStorageUsageSummary());
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedMissingId, setCopiedMissingId] = useState<string | null>(null);

  const handleCopyMissing = async (assignment: Assignment) => {
    const text = formatMissingStudentsMessage(assignment);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedMissingId(assignment.id);
        setTimeout(() => setCopiedMissingId(null), 2500);
      }).catch(async () => {
        await appPrompt('คัดลอกรายชื่อคนค้างงานส่งแชทกลุ่ม:', text);
      });
    } else {
      await appPrompt('คัดลอกรายชื่อคนค้างงานส่งแชทกลุ่ม:', text);
    }
  };

  const handleTogglePublished = (assignment: Assignment) => {
    const currentlyPublished = isAssignmentPublishedForStudents(assignment);
    setSyncing(true);
    void updateAssignment(assignment.id, { isDraft: currentlyPublished })
      .then(reload)
      .catch(() => appAlert('อัปเดตสถานะการบ้านไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ Firebase'))
      .finally(() => setSyncing(false));
  };

  const handleCopyLink = async (id: string) => {
    const shareUrl = `${window.location.origin}/homework?id=${id}`;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2500);
      }).catch(async () => {
        await appPrompt('คัดลอกลิงก์ส่งงานให้นักเรียน:', shareUrl);
      });
    } else {
      await appPrompt('คัดลอกลิงก์ส่งงานให้นักเรียน:', shareUrl);
    }
  };
  const [draft, setDraft] = useState<Partial<Assignment>>({
    title: '',
    description: '',
    classroom: '',
    dueDate: new Date().toISOString().slice(0, 10),
    maxScore: 10,
    knowledgeMaxScore: 5,
    practiceMaxScore: 5,
    resourceUrl: '',
    category: 'k',
    difficulty: 'standard',
    targetType: 'all',
    targetTier: 'proficient',
    targetStudentIds: [],
    hints: [''],
    recommendedReason: '',
    bonusPoints: 0,
  });

  // 3-Tier Auto Modal state
  const [autoDraft, setAutoDraft] = useState(() => ({
    classroom: 'ป.1',
    subject: '' as Subject | '',
    indicatorId: '',
    topic: '',
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    lessonPlanId: '',
  }));

  const [filterDifficulty, setFilterDifficulty] = useState<'all' | AssignmentDifficulty>('all');
  const [filterTarget, setFilterTarget] = useState<'any' | AssignmentTargetType>('any');
  const [filterClassroom, setFilterClassroom] = useState<string>('all');

  const [viewing, setViewing] = useState<Assignment | null>(null);
  const [syncing, setSyncing] = useState(true);

  const draftSubjects = useMemo(
    () => (draft.classroom ? getSubjectsForClassroom(draft.classroom) : []),
    [draft.classroom]
  );
  const draftIndicators = useMemo(
    () => (draft.classroom && draft.subject ? getIndicators(draft.classroom, draft.subject) : []),
    [draft.classroom, draft.subject]
  );
  const draftLessonPlans = useMemo(() => {
    const match = draft.classroom?.match(/^ป\.([1-6])$/);
    if (!match) return [];
    return getTechnologyLessonPlans(`p${match[1]}` as PrimaryTechnologyGradeId);
  }, [draft.classroom]);

  const classroomRoster = useMemo(() => {
    return draft.classroom ? loadRoster(draft.classroom) : [];
  }, [draft.classroom]);

  // Auto 3-Tier subjects & indicators
  const autoSubjects = useMemo(
    () => (autoDraft.classroom ? getSubjectsForClassroom(autoDraft.classroom) : []),
    [autoDraft.classroom]
  );
  const autoIndicators = useMemo(
    () => (autoDraft.classroom && autoDraft.subject ? getIndicators(autoDraft.classroom, autoDraft.subject) : []),
    [autoDraft.classroom, autoDraft.subject]
  );

  const reload = () => {
    setList(loadAssignments());
    setDriveConfig(loadGoogleDriveBridgeConfig());
    setStorageSummary(getSubmissionStorageUsageSummary());
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchAssignmentsFromFirebase(), fetchSubmissionsFromFirebase()])
      .then(([assignments]) => {
        if (!cancelled) {
          setList(assignments);
          setDriveConfig(loadGoogleDriveBridgeConfig());
          setStorageSummary(getSubmissionStorageUsageSummary());
        }
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });
    return () => { cancelled = true; };
  }, []);

  const handleSaveDriveBridge = async () => {
    setSyncing(true);
    try {
      await saveGoogleDriveBridgeConfig(driveConfig);
      setDriveConfig(loadGoogleDriveBridgeConfig());
      setStorageSummary(getSubmissionStorageUsageSummary());
      appAlert('บันทึกการตั้งค่า Google Drive สำเร็จ! เครื่องคอมนักเรียนทุกเครื่องจะอัปโหลดงานเข้า Google Drive ของคุณครูโดยอัตโนมัติ (ไม่เปลืองความจำเว็บ 100%) ☁️');
    } catch (err) {
      console.error(err);
      appAlert('เกิดข้อผิดพลาดในการบันทึกตั้งค่า Google Drive');
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyAppsScript = () => {
    const code = getGoogleDriveAppsScriptTemplate(driveConfig.sharedFolderUrl);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(() => {
        setCopiedScript(true);
        setTimeout(() => setCopiedScript(false), 3000);
      });
    }
  };

  const handlePurgeBinaryCache = async (onlyReviewed: boolean) => {
    const label = onlyReviewed ? 'เฉพาะงานที่ครูตรวจให้คะแนนแล้ว' : 'ไฟล์สำรองทั้งหมดในความจำเว็บ';
    if (!await appConfirm(`ยืนยันการล้างข้อมูลภาพสำรอง (${label}) เพื่อคืนพื้นที่ฐานข้อมูลเว็บ?\n(ประวัติการส่งงาน คะแนน และลิงก์ Google Drive ของเด็กจะยังอยู่ครบ 100%)`)) {
      return;
    }
    setSyncing(true);
    try {
      const res = await purgeSubmissionBinaryCache(onlyReviewed);
      setStorageSummary(getSubmissionStorageUsageSummary());
      appAlert(`🧹 ล้างไฟล์สำรองสำเร็จ ${res.purgedCount} รายการ! คืนพื้นที่ฐานข้อมูลเว็บได้ ${res.freedKB} KB`);
    } finally {
      setSyncing(false);
    }
  };

  const handleAddHint = () => {
    setDraft((prev) => ({
      ...prev,
      hints: [...(prev.hints || []), ''],
    }));
  };

  const handleHintChange = (index: number, val: string) => {
    setDraft((prev) => {
      const updated = [...(prev.hints || [])];
      updated[index] = val;
      return { ...prev, hints: updated };
    });
  };

  const handleRemoveHint = (index: number) => {
    setDraft((prev) => {
      const updated = [...(prev.hints || [])];
      updated.splice(index, 1);
      return { ...prev, hints: updated };
    });
  };

  const toggleTargetStudent = (code: string) => {
    setDraft((prev) => {
      const current = prev.targetStudentIds || [];
      const exists = current.includes(code);
      const updated = exists ? current.filter((id) => id !== code) : [...current, code];
      return { ...prev, targetStudentIds: updated };
    });
  };

  const submit = async () => {
    const kMax = Math.max(0, draft.knowledgeMaxScore || 0);
    const pMax = Math.max(0, draft.practiceMaxScore || 0);
    if (!draft.title || !draft.dueDate || !draft.classroom || !draft.subject || !draft.indicatorId) {
      appAlert('กรอกชื่องาน ห้อง วิชา ตัวชี้วัด และกำหนดส่งให้ครบ');
      return;
    }
    if (draft.targetType === 'specific_students' && !draft.targetStudentIds?.length) { appAlert('กรุณาเลือกนักเรียนอย่างน้อย 1 คน'); return; }
    if (kMax + pMax <= 0) {
      appAlert('กำหนดคะแนน K หรือ P อย่างน้อย 1 คะแนน');
      return;
    }
    setSyncing(true);
    try {
      const cleanHints = (draft.hints || []).map((h) => h.trim()).filter(Boolean);
      await createAssignment({
        title: draft.title,
        description: draft.description || '',
        classroom: draft.classroom || '',
        dueDate: draft.dueDate,
        maxScore: kMax + pMax,
        knowledgeMaxScore: kMax,
        practiceMaxScore: pMax,
        resourceUrl: draft.resourceUrl?.trim() || undefined,
        createdBy: 'teacher',
        subject: draft.subject,
        indicatorId: draft.indicatorId,
        category: 'k',
        lessonPlanId: draft.lessonPlanId,
        difficulty: draft.difficulty || 'standard',
        targetType: draft.targetType || 'all',
        targetTier: draft.targetType === 'ability_tier' ? draft.targetTier : undefined,
        targetStudentIds: draft.targetType === 'specific_students' ? draft.targetStudentIds : undefined,
        hints: cleanHints.length > 0 ? cleanHints : undefined,
        recommendedReason: draft.recommendedReason?.trim() || undefined,
        bonusPoints: draft.difficulty === 'advanced' ? Number(draft.bonusPoints) || 0 : undefined,
        isDesignThinking: draft.isDesignThinking || undefined,
      });

      setDraft({
        title: '',
        description: '',
        classroom: '',
        dueDate: new Date().toISOString().slice(0, 10),
        maxScore: 10,
        knowledgeMaxScore: 5,
        practiceMaxScore: 5,
        resourceUrl: '',
        category: 'k',
        difficulty: 'standard',
        targetType: 'all',
        targetTier: 'proficient',
        targetStudentIds: [],
        hints: [''],
        recommendedReason: '',
        bonusPoints: 0,
        isDesignThinking: false,
      });
      setShow(false);
      reload();
    } catch (error) {
      console.error(error);
      appAlert('สร้างการบ้านไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ Firebase');
    } finally {
      setSyncing(false);
    }
  };

  const handleExecuteAuto3Tier = async () => {
    if (!autoDraft.classroom || !autoDraft.subject || !autoDraft.indicatorId || !autoDraft.topic.trim()) {
      appAlert('กรุณาเลือกห้อง วิชา ตัวชี้วัด และพิมพ์หัวข้อบทเรียนให้ครบถ้วน');
      return;
    }
    setSyncing(true);
    try {
      await generate3TierAssignments({
        classroom: autoDraft.classroom,
        subject: autoDraft.subject,
        indicatorId: autoDraft.indicatorId,
        topic: autoDraft.topic.trim(),
        dueDate: autoDraft.dueDate,
        lessonPlanId: autoDraft.lessonPlanId || undefined,
      });
      setShowAuto3Tier(false);
      setAutoDraft({
        classroom: 'ป.1',
        subject: '',
        indicatorId: '',
        topic: '',
        dueDate: buildDueDateDaysAhead(7),
        lessonPlanId: '',
      });
      reload();
      appAlert('สร้างชุดภารกิจ 3 ระดับ (พื้นฐาน, มาตรฐาน, ท้าทาย) สำเร็จแล้ว 🎉');
    } catch (e) {
      console.error(e);
      appAlert('เกิดข้อผิดพลาดในการสร้างชุดงานอัตโนมัติ');
    } finally {
      setSyncing(false);
    }
  };

  const handlePublishTemplateNow = async (tpl: InteractiveWorksheetTemplate) => {
    setSyncing(true);
    try {
      await createInteractiveWorksheetFromTemplate(tpl);
      reload();
      appAlert(`✅ เปิดสั่งใบงานโต้ตอบ "${tpl.title}" ให้ชั้น ${tpl.classroom} เรียบร้อยแล้ว!\nนักเรียนสามารถตอบผ่านเว็บและระบบจะตรวจคะแนนให้ทันที`);
    } catch (err) {
      console.error(err);
      appAlert('เปิดสั่งใบงานไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ Firebase');
    } finally {
      setSyncing(false);
    }
  };

  const handlePublishAllTemplatesForClassroom = async (targetClass: string) => {
    const templates = INTERACTIVE_WORKSHEET_TEMPLATES.filter((t) => t.classroom === targetClass);
    if (templates.length === 0) return;
    const existingTemplateIds = new Set(
      list
        .filter((a) => a.classroom === targetClass && a.interactiveWorksheet?.templateId)
        .map((a) => a.interactiveWorksheet!.templateId!),
    );
    const toCreate = templates.filter((t) => !existingTemplateIds.has(t.id));
    if (toCreate.length === 0) {
      appAlert(`ห้อง ${targetClass} เปิดสั่งครบทุกใบงานในคลังแล้ว (${templates.length} ใบงาน)`);
      return;
    }
    if (!await appConfirm(`ยืนยันเปิดสั่งใบงานโต้ตอบทั้งหมด ${toCreate.length} ใบงาน ให้ห้อง ${targetClass}?`)) {
      return;
    }
    setSyncing(true);
    try {
      for (const tpl of toCreate) {
        await createInteractiveWorksheetFromTemplate(tpl);
      }
      reload();
      appAlert(`🎉 เปิดสั่งใบงานโต้ตอบให้ห้อง ${targetClass} สำเร็จ ${toCreate.length} ใบงาน!`);
    } catch (err) {
      console.error(err);
      appAlert('เปิดสั่งใบงานบางรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setSyncing(false);
    }
  };

  const libraryTemplates = useMemo(() => {
    if (libClassroom === 'all') return INTERACTIVE_WORKSHEET_TEMPLATES;
    return INTERACTIVE_WORKSHEET_TEMPLATES.filter((t) => t.classroom === libClassroom);
  }, [libClassroom]);

  const filteredList = useMemo(() => {
    return list.filter((a) => {
      if (filterClassroom !== 'all' && a.classroom !== filterClassroom) return false;
      if (filterDifficulty !== 'all') {
        const diff = a.difficulty || 'standard';
        if (diff !== filterDifficulty) return false;
      }
      if (filterTarget !== 'any') {
        const tgt = a.targetType || 'all';
        if (tgt !== filterTarget) return false;
      }
      return true;
    });
  }, [list, filterClassroom, filterDifficulty, filterTarget]);

  return (
    <div>
      <div className="filter-row" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn-primary" onClick={() => setShow(!show)}>
          <Plus size={16} /> {show ? 'ยกเลิก' : 'สร้างการบ้านใหม่'}
        </button>
        <button
          className="btn-primary"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'linear-gradient(135deg, #2563eb, #0d9488)',
            fontWeight: 800,
          }}
          onClick={() => setShowWorksheetLibrary(!showWorksheetLibrary)}
        >
          <Zap size={16} /> 🧩 คลังใบงานโต้ตอบ ป.1–ม.3 (สั่ง + ตัดคะแนนอัตโนมัติ)
        </button>
        <button
          className="btn-secondary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FEF3C7', color: '#92400E', border: '1px solid #FCD34D' }}
          onClick={() => setShowAuto3Tier(!showAuto3Tier)}
        >
          <Wand2 size={16} /> ⚡ สร้างชุดงาน 3 ระดับอัตโนมัติ (Differentiated 3-Tier)
        </button>
        <button
          className="btn-secondary"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: driveConfig.scriptWebAppUrl ? '#dcfce7' : '#e0f2fe',
            color: driveConfig.scriptWebAppUrl ? '#166534' : '#0369a1',
            border: `1px solid ${driveConfig.scriptWebAppUrl ? '#86efac' : '#7dd3fc'}`,
            fontWeight: 700,
          }}
          onClick={() => {
            setStorageSummary(getSubmissionStorageUsageSummary());
            setShowDriveSetup(!showDriveSetup);
          }}
        >
          ☁️ {driveConfig.scriptWebAppUrl ? 'เชื่อม Google Drive ครูแล้ว (ความจำเว็บ 0 KB)' : 'ตั้งค่า Google Drive รับงานเด็ก (ไม่เปลืองความจำเว็บ)'}
        </button>
      </div>

      {/* 🧩 คลังใบงานโต้ตอบสำเร็จรูป ป.1–ม.3 (สั่งให้ห้องทันที / แก้โจทย์ก่อนสั่ง / สร้างใหม่) */}
      {showWorksheetLibrary && (
        <div
          className="card"
          style={{
            marginTop: 12,
            background: 'linear-gradient(135deg, #eff6ff 0%, #f0fdf4 100%)',
            border: '1.5px solid #60a5fa',
            padding: '1.25rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.04rem' }}>
                🧩 คลังใบงานโต้ตอบออนไลน์ ป.1–ม.3 (ตอบผ่านเว็บ • ตัดคะแนนเข้า ปพ.5 อัตโนมัติ)
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#334155' }}>
                มีโจทย์ครบทั้งแบบฝึกหัดปรนัย ถามต่อ ลากบล็อกต่อบล็อก จัดหมวดหมู่ และเติมคำ ตรงตัวชี้วัด ว 4.2 / ว 4.1 / ทักษะอาชีพ IS (K 5 / P 5)
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {libClassroom !== 'all' && (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={syncing}
                  onClick={() => void handlePublishAllTemplatesForClassroom(libClassroom)}
                  style={{ fontSize: '0.8rem', padding: '6px 12px', background: 'linear-gradient(135deg, #059669, #10b981)' }}
                >
                  <Zap size={14} /> สั่งครบทุกใบงานของห้อง {libClassroom}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setBuilderState({
                    open: true,
                    template: null,
                  })
                }
                style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              >
                <Plus size={14} /> สร้างใบงานโต้ตอบใหม่เอง
              </button>
              <button type="button" className="btn-ghost" onClick={() => setShowWorksheetLibrary(false)}>
                <X size={16} />
              </button>
            </div>
          </div>

          {/* แถบเลือกชั้นเรียน */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {['all', ...allClassrooms2569].map((cls) => {
              const count =
                cls === 'all'
                  ? INTERACTIVE_WORKSHEET_TEMPLATES.length
                  : INTERACTIVE_WORKSHEET_TEMPLATES.filter((t) => t.classroom === cls).length;
              const active = libClassroom === cls;
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setLibClassroom(cls)}
                  style={{
                    padding: '4px 11px',
                    borderRadius: 999,
                    border: active ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: active ? '#2563eb' : '#ffffff',
                    color: active ? '#ffffff' : '#334155',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {cls === 'all' ? `ทั้งหมด (${count})` : `${cls} (${count})`}
                </button>
              );
            })}
          </div>

          {/* การ์ดใบงานในคลัง */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 10 }}>
            {libraryTemplates.map((tpl) => {
              const alreadyPublished = list.some(
                (a) =>
                  a.classroom === tpl.classroom &&
                  a.interactiveWorksheet?.templateId === tpl.id,
              );
              return (
                <div
                  key={tpl.id}
                  style={{
                    background: '#ffffff',
                    borderRadius: 12,
                    padding: 12,
                    border: alreadyPublished ? '1.5px solid #86efac' : '1px solid #cbd5e1',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', background: '#eff6ff', padding: '2px 8px', borderRadius: 999 }}>
                      {tpl.classroom} · {tpl.subjectLabel} ({tpl.indicatorCode})
                    </span>
                    {alreadyPublished && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '2px 7px', borderRadius: 999 }}>
                        ✅ สั่งแล้ว
                      </span>
                    )}
                  </div>
                  <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>{tpl.title}</strong>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: '#475569', lineHeight: 1.45, flex: 1 }}>
                    {tpl.description}
                  </p>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {tpl.tags.map((tag) => (
                      <span key={tag} style={{ fontSize: '0.69rem', padding: '1px 7px', borderRadius: 999, background: '#f1f5f9', color: '#334155', fontWeight: 700 }}>
                        #{tag}
                      </span>
                    ))}
                    <span style={{ fontSize: '0.69rem', padding: '1px 7px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontWeight: 700 }}>
                      K 5 / P 5
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={syncing}
                      onClick={() => void handlePublishTemplateNow(tpl)}
                      style={{ flex: 1, fontSize: '0.77rem', padding: '6px 8px', justifyContent: 'center' }}
                    >
                      🚀 {alreadyPublished ? 'สั่งซ้ำอีกครั้ง' : `สั่งให้ห้อง ${tpl.classroom} เลย`}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={syncing}
                      onClick={() => setBuilderState({ open: true, template: tpl })}
                      style={{ fontSize: '0.77rem', padding: '6px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      title="แก้ไขโจทย์หรือปรับห้องก่อนเปิดสั่ง"
                    >
                      <Pencil size={12} /> แก้โจทย์
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Teacher Google Drive Bridge & Zero-Bloat Memory Manager */}
      {showDriveSetup && (
        <div className="card" style={{ marginTop: 12, background: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%)', border: '1.5px solid #38bdf8', padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
            <div>
              <h3 style={{ margin: 0, color: '#0c4a6e', display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.02rem' }}>
                ☁️ ระบบฝากไฟล์งานนักเรียนเข้า Google Drive ของครูโดยตรง (Zero-Bloat Cloud Bridge)
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#0369a1', lineHeight: 1.5 }}>
                แก้ปัญหา <strong>เด็กไม่มี Gmail + ห้ามใช้โทรศัพท์ + ไม่เปลืองความจำเว็บ</strong>: เมื่อเด็กกดแคปหน้าจอหรือแนบไฟล์จากคอมโรงเรียน ระบบจะส่งไฟล์เข้า <strong>Google Drive ของครู (ฟรี 15 GB / Google Workspace โรงเรียน)</strong> ทันที แล้วบันทึกเฉพาะลิงก์สั้นๆ ลงฐานข้อมูลเว็บ (ใช้ความจำเว็บ 0 KB!)
              </p>
            </div>
            <button className="btn-ghost" onClick={() => setShowDriveSetup(false)}><X size={16} /></button>
          </div>

          {/* Storage Usage Bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', background: 'white', padding: '10px 14px', borderRadius: 10, border: '1px solid #bae6fd', marginBottom: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', fontSize: '0.83rem' }}>
              <span>📊 <strong>งานที่ส่งทั้งหมด:</strong> {storageSummary.totalSubmissions} ชิ้น</span>
              <span style={{ color: '#0369a1', fontWeight: 700 }}>☁️ <strong>เก็บเป็นลิงก์ Cloud / Google Drive (0 KB):</strong> {storageSummary.cloudLinkCount} ชิ้น</span>
              <span style={{ color: storageSummary.embeddedBinaryKB > 250 ? '#b45309' : '#475569', fontWeight: 600 }}>
                💾 <strong>ไฟล์ภาพสำรองในความจำเว็บ:</strong> {storageSummary.embeddedBinaryCount} ชิ้น ({storageSummary.embeddedBinaryKB} KB)
              </span>
            </div>
            {storageSummary.embeddedBinaryCount > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handlePurgeBinaryCache(true)}
                  style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  🧹 ล้างเฉพาะงานที่ตรวจแล้ว
                </button>
                <button
                  type="button"
                  onClick={() => handlePurgeBinaryCache(false)}
                  style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  🗑️ ล้างไฟล์สำรองทั้งหมด ({storageSummary.embeddedBinaryKB} KB)
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#0c4a6e', marginBottom: 4 }}>
                1. ลิงก์โฟลเดอร์ Google Drive กลางของครู (แชร์ให้เด็กเปิดดู/ส่งงานได้)
              </label>
              <input
                type="url"
                value={driveConfig.sharedFolderUrl}
                onChange={(e) => setDriveConfig({ ...driveConfig, sharedFolderUrl: e.target.value })}
                placeholder="เช่น https://drive.google.com/drive/folders/1AbCdEfG..."
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #7dd3fc', background: 'white', fontSize: '0.84rem' }}
              />
              <div style={{ fontSize: '0.76rem', color: '#0369a1', marginTop: 4 }}>
                * สร้างโฟลเดอร์ใน Google Drive ของครู แล้วยังช่วยแยกโฟลเดอร์ย่อยตามชั้นเรียน (ป.1–ป.6) และชื่องานให้อัตโนมัติ
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#0c4a6e', marginBottom: 4 }}>
                2. Google Apps Script Web App URL (ตัวรับไฟล์เข้า Drive ครูโดยเด็กไม่ต้องล็อกอิน)
              </label>
              <input
                type="url"
                value={driveConfig.scriptWebAppUrl}
                onChange={(e) => setDriveConfig({ ...driveConfig, scriptWebAppUrl: e.target.value })}
                placeholder="เช่น https://script.google.com/macros/s/AKfycb.../exec"
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #7dd3fc', background: 'white', fontSize: '0.84rem' }}
              />
              <div style={{ fontSize: '0.76rem', color: '#0369a1', marginTop: 4 }}>
                * เมื่อใส่ลิงก์นี้แล้ว เวลาเด็กกดแคปหน้าจอหรือแนบไฟล์ ไฟล์จะวิ่งเข้า Google Drive ครูทันที (ความจำเว็บ = 0 KB)
              </div>
            </div>
          </div>

          {/* Step-by-step 1-Minute Setup Guide */}
          <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.85)', border: '1px dashed #38bdf8', fontSize: '0.8rem', color: '#0f172a' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              <strong style={{ color: '#0369a1' }}>💡 วิธีเชื่อมต่อ Google Drive ของครูใน 1 นาที (ทำครั้งเดียวใช้ได้ตลอดปี):</strong>
              <button
                type="button"
                onClick={handleCopyAppsScript}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid #0284c7',
                  background: copiedScript ? '#16a34a' : '#0284c7',
                  color: 'white',
                  fontWeight: 700,
                  fontSize: '0.79rem',
                  cursor: 'pointer',
                }}
              >
                {copiedScript ? '✅ คัดลอกโค้ด Apps Script แล้ว!' : '📋 คัดลอกโค้ด Google Apps Script สำเร็จรูป'}
              </button>
            </div>
            <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.65 }}>
              <li>เปิดเว็บ <a href="https://script.google.com" target="_blank" rel="noreferrer" style={{ color: '#0284c7', fontWeight: 700 }}>script.google.com</a> ด้วยบัญชี Gmail ของครู แล้วกด <strong>โครงการใหม่ (New Project)</strong></li>
              <li>กดปุ่ม <strong>"📋 คัดลอกโค้ด Google Apps Script สำเร็จรูป"</strong> ด้านบน แล้วนำไปวางทับในช่องโค้ดทั้งหมด</li>
              <li>กดปุ่มสีน้ำเงินมุมขวาบน <strong>การทำให้ใช้งานได้ (Deploy) &rarr; การทำให้ใช้งานได้รายการใหม่ (New deployment)</strong></li>
              <li>เลือกประเภทเป็น <strong>เว็บแอป (Web app)</strong> &bull; ช่อง <em>ดำเนินการในฐานะ (Execute as)</em> เลือก <strong>"ฉัน (Me)"</strong> &bull; ช่อง <em>ผู้ที่มีสิทธิ์เข้าถึง (Who has access)</em> เลือก <strong>"ทุกคน (Anyone)"</strong></li>
              <li>คัดลอก <strong>Web App URL (`https://script.google.com/macros/s/.../exec`)</strong> มาวางในช่องที่ 2 ด้านบน แล้วกดบันทึก!</li>
            </ol>
          </div>

          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn-primary"
              onClick={handleSaveDriveBridge}
              disabled={syncing}
              style={{ background: '#0284c7', borderColor: '#0284c7' }}
            >
              <Save size={15} /> บันทึกและซิงค์ไปคอมนักเรียนทุกเครื่อง
            </button>
          </div>
        </div>
      )}

      {/* Auto 3-Tier Generator Modal */}
      {showAuto3Tier && (
        <div className="card" style={{ marginTop: 12, background: 'linear-gradient(135deg, #FFF9E6 0%, #FEF3C7 100%)', border: '1px solid #FCD34D', padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0, color: '#78350F', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wand2 size={18} /> ตัวช่วยสร้างชุดงาน 3 ระดับอัตโนมัติ (Personalized Learning)
            </h3>
            <button className="btn-ghost" onClick={() => setShowAuto3Tier(false)}><X size={16} /></button>
          </div>
          <p style={{ margin: '0 0 12px', fontSize: '0.85rem', color: '#92400E' }}>
            ระบบจะสร้างการบ้านพร้อมกัน 3 ฉบับแบ่งตามศักยภาพ: <strong>🟢 ระดับพื้นฐาน (มีคำใบ้ช่วยคิด)</strong>, <strong>🟡 ระดับมาตรฐาน (ตัวชี้วัด สพฐ.)</strong>, และ <strong>🔵 ระดับท้าทาย (ต่อยอดสร้างสรรค์ + Bonus XP)</strong>
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>ห้องเรียน</label>
              <select
                value={autoDraft.classroom}
                onChange={(e) => setAutoDraft({ ...autoDraft, classroom: e.target.value, subject: '', indicatorId: '' })}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #FCD34D', background: 'white' }}
              >
                {allClassrooms2569.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>วิชา</label>
              <select
                value={autoDraft.subject}
                onChange={(e) => setAutoDraft({ ...autoDraft, subject: e.target.value as Subject, indicatorId: '' })}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #FCD34D', background: 'white' }}
              >
                <option value="">-- เลือกวิชา --</option>
                {autoSubjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.emoji} {s.title} ({s.code})</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>ตัวชี้วัด</label>
              <select
                value={autoDraft.indicatorId}
                onChange={(e) => setAutoDraft({ ...autoDraft, indicatorId: e.target.value })}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #FCD34D', background: 'white' }}
              >
                <option value="">-- เลือกตัวชี้วัด --</option>
                {autoIndicators.map((ind) => (
                  <option key={ind.id} value={ind.id}>{ind.code} — {ind.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>กำหนดส่ง</label>
              <input
                type="date"
                value={autoDraft.dueDate}
                onChange={(e) => setAutoDraft({ ...autoDraft, dueDate: e.target.value })}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #FCD34D', background: 'white' }}
              />
            </div>
          </div>

          <div style={{ marginTop: 10 }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>หัวข้อบทเรียน/โจทย์ภารกิจ *</label>
            <input
              type="text"
              placeholder="เช่น การเขียนโปรแกรมวนซ้ำ Scratch, การค้นหาข้อมูลอย่างปลอดภัย"
              value={autoDraft.topic}
              onChange={(e) => setAutoDraft({ ...autoDraft, topic: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #FCD34D', background: 'white' }}
            />
          </div>

          <p>นักเรียนเลือกทำหนึ่งทางเลือกต่อชุด ระบบแนะนำจากผลตรวจงานในตัวชี้วัดเดียวกัน ทุกทางเลือกใช้คะแนนเต็มและรายการประเมิน K/P ร่วมกัน คำใบ้ไม่ลดคะแนน</p>
          <button
            className="btn-primary"
            style={{ marginTop: 12, background: '#92400E', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            onClick={() => void handleExecuteAuto3Tier()}
            disabled={syncing}
          >
            <Sparkles size={16} /> {syncing ? 'กำลังสร้างชุดงาน...' : 'มอบหมายชุดงาน 3 ทางเลือก (เลือกทำหนึ่งงาน)'}
          </button>
        </div>
      )}

      {/* Manual / Customized Create Form */}
      {show && (
        <div className="sm-add-form" style={{ flexDirection: 'column', gap: 10, marginTop: 12 }}>
          <div className="filter-row" style={{ width: '100%' }}>
            <div className="filter-group" style={{ flex: 2 }}>
              <label>หัวข้องาน *</label>
              <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="เช่น ใบงานที่ 1: เขียน Flowchart" />
            </div>
            <div className="filter-group">
              <label>ห้อง</label>
              <select
                value={draft.classroom}
                onChange={(e) => {
                  const nextClassroom = e.target.value;
                  const nextSubjects = nextClassroom ? getSubjectsForClassroom(nextClassroom) : [];
                  setDraft({
                    ...draft,
                    classroom: nextClassroom,
                    subject: nextSubjects[0]?.id,
                    indicatorId: undefined,
                    lessonPlanId: undefined,
                    targetStudentIds: [],
                  });
                }}
              >
                <option value="">ทุกห้อง</option>
                {allClassrooms2569.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="filter-group">
              <label>ส่งภายใน *</label>
              <input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} />
            </div>
            <div className="filter-group">
              <label>K ความรู้</label>
              <input type="number" value={draft.knowledgeMaxScore || 0} min={0} max={15} onChange={(e) => setDraft({ ...draft, knowledgeMaxScore: parseInt(e.target.value) || 0 })} />
            </div>
            <div className="filter-group">
              <label>P ปฏิบัติ</label>
              <input type="number" value={draft.practiceMaxScore || 0} min={0} max={30} onChange={(e) => setDraft({ ...draft, practiceMaxScore: parseInt(e.target.value) || 0 })} />
            </div>
          </div>

          {/* Section: Personalized Settings */}
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, fontWeight: 700, color: '#334155' }}>
              <Sparkles size={16} className="text-primary" /> ปรับแต่งเฉพาะบุคคล (Personalized Assignment Settings)
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>ระดับความยาก (Difficulty Tier)</label>
                <select
                  value={draft.difficulty || 'standard'}
                  onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as AssignmentDifficulty })}
                  style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'white' }}
                >
                  <option value="foundation">🟢 ระดับพื้นฐาน (Foundation - มีคำใบ้ช่วย)</option>
                  <option value="standard">🟡 ระดับมาตรฐาน (Standard - ตามตัวชี้วัด)</option>
                  <option value="advanced">🔵 ระดับท้าทาย (Advanced - ต่อยอดสร้างสรรค์)</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>กลุ่มเป้าหมาย (Target Mode)</label>
                <select
                  value={draft.targetType || 'all'}
                  onChange={(e) => setDraft({ ...draft, targetType: e.target.value as AssignmentTargetType })}
                  style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'white' }}
                >
                  <option value="all">👥 นักเรียนทั้งห้อง (ทุกคน)</option>
                  <option value="ability_tier">🎯 ตามกลุ่มศักยภาพ (Ability Tier)</option>
                  <option value="specific_students">👤 เจาะจงนักเรียนรายบุคคล (Specific Students)</option>
                </select>
              </div>

              {draft.targetType === 'ability_tier' && (
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>กลุ่มศักยภาพเป้าหมาย</label>
                  <select
                    value={draft.targetTier || 'proficient'}
                    onChange={(e) => setDraft({ ...draft, targetTier: e.target.value as AbilityTier })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'white' }}
                  >
                    <option value="advanced">กลุ่มต่อยอด/ก้าวหน้า (Advanced)</option>
                    <option value="proficient">กลุ่มปกติ/มาตรฐาน (Proficient)</option>
                    <option value="developing">กลุ่มควรเสริม (Developing)</option>
                    <option value="intervention">กลุ่มช่วยเหลือเร่งด่วน (Intervention)</option>
                  </select>
                </div>
              )}

              {draft.difficulty === 'advanced' && (
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>คะแนนพิเศษ Bonus XP</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={draft.bonusPoints || 0}
                    onChange={(e) => setDraft({ ...draft, bonusPoints: parseInt(e.target.value) || 0 })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'white' }}
                  />
                </div>
              )}
            </div>

            {/* Target specific students checkbox list */}
            {draft.targetType === 'specific_students' && draft.classroom && (
              <div style={{ marginTop: 10, padding: 10, background: '#ffffff', borderRadius: 8, border: '1px dashed #cbd5e1' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 700, marginBottom: 6, display: 'block' }}>
                  เลือกนักเรียนที่ได้รับมอบหมาย ({draft.targetStudentIds?.length || 0}/{classroomRoster.length} คน):
                </label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 150, overflowY: 'auto' }}>
                  {classroomRoster.map((s) => {
                    const selected = draft.targetStudentIds?.includes(s.studentCode) || draft.targetStudentIds?.includes(String(s.no));
                    return (
                      <button
                        key={s.studentCode}
                        type="button"
                        onClick={() => toggleTargetStudent(s.studentCode)}
                        style={{
                          padding: '4px 8px',
                          borderRadius: 6,
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                          border: selected ? '1px solid #3b82f6' : '1px solid #e2e8f0',
                          background: selected ? '#eff6ff' : '#f8fafc',
                          color: selected ? '#1d4ed8' : '#475569',
                          fontWeight: selected ? 700 : 400,
                        }}
                      >
                        {s.no}. {s.name} {selected ? '✓' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Scaffolding Hints */}
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>💡 คำใบ้และแนวทางช่วยเหลือ (Scaffolding Hints):</label>
                <button
                  type="button"
                  onClick={handleAddHint}
                  style={{ fontSize: '0.75rem', padding: '2px 6px', background: '#FEF3C7', color: '#92400E', border: '1px solid #FCD34D', borderRadius: 4, cursor: 'pointer' }}
                >
                  + เพิ่มคำใบ้
                </button>
              </div>
              {(draft.hints || []).map((h, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                  <input
                    type="text"
                    placeholder={`คำใบ้ที่ ${i + 1} เช่น ตรวจสอบตัวแปร และทดสอบลูปวนซ้ำ`}
                    value={h}
                    onChange={(e) => handleHintChange(i, e.target.value)}
                    style={{ flex: 1, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
                  />
                  {(draft.hints || []).length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveHint(i)}
                      style={{ background: '#fee2e2', color: '#991b1b', border: 'none', borderRadius: 6, padding: '0 8px', cursor: 'pointer' }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div style={{ marginTop: 8 }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>เหตุผลที่แนะนำ (เช่น เหมาะสำหรับผู้ที่ต้องการทบทวนคำสั่งเบื้องต้น)</label>
              <input
                type="text"
                placeholder="ระบุข้อความแนะนำสั้นๆ แก่นักเรียน"
                value={draft.recommendedReason || ''}
                onChange={(e) => setDraft({ ...draft, recommendedReason: e.target.value })}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              />
            </div>
          </div>

          <div className="filter-group" style={{ width: '100%' }}>
            <label>ลิงก์ใบงาน/คำสั่งงาน (Canva, Google Docs หรือเว็บไซต์อื่น)</label>
            <input
              type="url"
              value={draft.resourceUrl || ''}
              onChange={(e) => setDraft({ ...draft, resourceUrl: e.target.value })}
              placeholder="https://..."
            />
          </div>
          <div className="filter-group" style={{ width: '100%' }}>
            <label>รายละเอียด</label>
            <textarea
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              rows={3}
              style={{ width: '100%', padding: 8, border: '1px solid #d1d5db', borderRadius: 8, fontFamily: 'inherit' }}
            />
          </div>

          <div style={{ width: '100%', marginTop: 2 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', color: '#0f766e' }}>
              <input
                type="checkbox"
                checked={!!draft.isDesignThinking}
                onChange={(e) => setDraft({ ...draft, isDesignThinking: e.target.checked })}
              />
              💡 งานโครงงานกระบวนการคิดเชิงออกแบบ (Design Thinking: ว 4.1 - 4 ขั้นตอน Define, Ideate, Prototype, Test)
            </label>
          </div>

          {draft.classroom && draftSubjects.length > 0 && (
            <div className="filter-row" style={{ width: '100%', background: '#f0fdf4', padding: 10, borderRadius: 10, border: '1px dashed #86efac' }}>
              <div className="filter-group" style={{ flex: 1 }}>
                <label>📊 ผูกเข้ากระดาษเกรด — เลือกวิชา</label>
                <select
                  value={draft.subject || ''}
                  onChange={(e) => setDraft({ ...draft, subject: (e.target.value as Subject) || undefined, indicatorId: undefined })}
                >
                  <option value="">(ไม่ผูก — ให้คะแนนเฉยๆ)</option>
                  {draftSubjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.emoji} {s.title} ({s.code})</option>
                  ))}
                </select>
              </div>
              {draft.subject && (
                <>
                  <div className="filter-group" style={{ flex: 2 }}>
                    <label>ตัวชี้วัด</label>
                    <select
                      value={draft.indicatorId || ''}
                      onChange={(e) => setDraft({ ...draft, indicatorId: e.target.value || undefined })}
                    >
                      <option value="">(ไม่ผูกตัวชี้วัด)</option>
                      {draftIndicators.map((ind) => (
                        <option key={ind.id} value={ind.id}>{ind.code} — {ind.title}</option>
                      ))}
                    </select>
                  </div>
                  {draft.indicatorId && draftLessonPlans.length > 0 && (
                    <div className="filter-group">
                      <label>แผนรายคาบ (ไม่บังคับ)</label>
                      <select
                        value={draft.lessonPlanId || ''}
                        onChange={(e) => setDraft({ ...draft, lessonPlanId: e.target.value || undefined })}
                      >
                        <option value="">ไม่ระบุแผน</option>
                        {draftLessonPlans.map((plan) => (
                          <option key={plan.no} value={`p${draft.classroom?.slice(2)}-${plan.no}`}>
                            แผน {plan.no}: {plan.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <button className="btn-export" onClick={() => void submit()} disabled={syncing}>
            {syncing ? 'กำลังบันทึก...' : 'สร้างการบ้าน'}
          </button>
        </div>
      )}

      {/* Filter Row for Table */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '14px 0 8px' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>ตัวกรอง:</span>
        <select
          value={filterClassroom}
          onChange={(e) => setFilterClassroom(e.target.value)}
          style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
        >
          <option value="all">ทุกห้อง ({list.length})</option>
          {allClassrooms2569.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={filterDifficulty}
          onChange={(e) => setFilterDifficulty(e.target.value as typeof filterDifficulty)}
          style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
        >
          <option value="all">ทุกระดับความยาก</option>
          <option value="foundation">🟢 ระดับพื้นฐาน</option>
          <option value="standard">🟡 ระดับมาตรฐาน</option>
          <option value="advanced">🔵 ระดับท้าทาย</option>
        </select>

        <select
          value={filterTarget}
          onChange={(e) => setFilterTarget(e.target.value as typeof filterTarget)}
          style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
        >
          <option value="any">ทุกกลุ่มเป้าหมาย</option>
          <option value="all">👥 ทั้งห้อง (ทุกคน)</option>
          <option value="ability_tier">🎯 ตามกลุ่มศักยภาพ</option>
          <option value="specific_students">👤 เจาะจงรายคน</option>
        </select>
      </div>

      {filteredList.length === 0 ? (
        <div className="empty-state-card">
          <p>ยังไม่มีการบ้านในเงื่อนไขนี้ — กดสร้างใหม่ หรือเลือกตัวช่วยสร้าง 3 ระดับ</p>
        </div>
      ) : (
        <div className="att-table-wrap">
          <table className="att-table">
            <thead>
              <tr>
                <th>หัวข้อภารกิจ</th>
                <th>ระดับ / เป้าหมาย</th>
                <th>ห้อง</th>
                <th>ส่งภายใน</th>
                <th>K/P</th>
                <th>ส่งแล้ว</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredList.map((a) => {
                const subs = getSubmissionsByAssignment(a.id);
                const isPublished = isAssignmentPublishedForStudents(a);
                return (
                  <tr key={a.id} style={!isPublished ? { opacity: 0.72, background: '#f8fafc' } : undefined}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{a.title}</strong>
                        {a.interactiveWorksheet && (
                          <span style={{ background: 'linear-gradient(135deg, #dbeafe, #d1fae5)', color: '#065f46', border: '1px solid #6ee7b7', padding: '1px 7px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 800 }}>
                            🧩 ใบงานโต้ตอบ (ตัดคะแนนอัตโนมัติ)
                          </span>
                        )}
                        {isPublished ? (
                          <span style={{ background: '#dcfce7', color: '#15803d', padding: '1px 7px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700 }}>
                            🟢 เปิดสั่งงาน
                          </span>
                        ) : (
                          <span style={{ background: '#e2e8f0', color: '#475569', padding: '1px 7px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700 }}>
                            ⚪ แบบร่าง/ซ่อนอยู่
                          </span>
                        )}
                      </div>
                      {a.hints && a.hints.length > 0 && (
                        <div style={{ fontSize: '0.72rem', color: '#2563eb' }}>
                          💡 มี {a.hints.length} คำใบ้ช่วยคิด
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                        {a.difficulty === 'foundation' ? (
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 6px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
                            🟢 พื้นฐาน
                          </span>
                        ) : a.difficulty === 'advanced' ? (
                          <span style={{ background: '#FEF3C7', color: '#92400E', padding: '2px 6px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
                            🔵 ท้าทาย {a.bonusPoints ? `+${a.bonusPoints} XP` : ''}
                          </span>
                        ) : (
                          <span style={{ background: '#fef3c7', color: '#854d0e', padding: '2px 6px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
                            🟡 มาตรฐาน
                          </span>
                        )}
                        {a.targetType === 'specific_students' ? (
                          <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            👤 เจาะจง ({a.targetStudentIds?.length || 0} คน)
                          </span>
                        ) : a.targetType === 'ability_tier' ? (
                          <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            🎯 กลุ่ม {a.targetTier}
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            👥 ทั้งห้อง
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{a.classroom || 'ทุกห้อง'}</td>
                    <td>{a.dueDate}</td>
                    <td>
                      K {a.knowledgeMaxScore ?? (a.category === 'k' ? a.maxScore : 0)}
                      {' / '}
                      P {a.practiceMaxScore ?? (a.category === 'p' ? a.maxScore : 0)}
                    </td>
                    <td>{subs.length} คน</td>
                    <td>
                      <button
                        className="cb-icon-btn"
                        disabled={syncing}
                        title={isPublished ? 'ซ่อนกลับเป็นแบบร่าง (นักเรียนไม่เห็น)' : 'เปิดสั่งงานให้นักเรียนเห็นทันที'}
                        onClick={() => handleTogglePublished(a)}
                        style={isPublished ? { color: '#16a34a', borderColor: '#86efac' } : { color: '#64748b' }}
                      >
                        {isPublished ? <CheckCircle2 size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        className="cb-icon-btn"
                        title={copiedMissingId === a.id ? 'คัดลอกรายชื่อคนค้างงานแล้ว!' : 'คัดลอกรายชื่อคนค้างงานส่งแชทกลุ่ม'}
                        onClick={() => handleCopyMissing(a)}
                        style={copiedMissingId === a.id ? { color: '#16a34a', borderColor: '#86efac' } : undefined}
                      >
                        {copiedMissingId === a.id ? <Check size={14} /> : <ClipboardCopy size={14} />}
                      </button>
                      <button
                        className="cb-icon-btn"
                        title={copiedId === a.id ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์ส่งงาน (แชร์ให้นักเรียน)'}
                        onClick={() => handleCopyLink(a.id)}
                        style={copiedId === a.id ? { color: '#16a34a', borderColor: '#86efac' } : undefined}
                      >
                        {copiedId === a.id ? <Check size={14} /> : <Link2 size={14} />}
                      </button>
                      <button className="cb-icon-btn" title="ดูผลงานและตรวจงาน" onClick={() => setViewing(a)}><Eye size={14} /></button>
                      <button className="cb-icon-btn danger" title="ลบการบ้าน" disabled={syncing} onClick={async () => {
                        if (!await appConfirm('ยืนยันลบการบ้านนี้?')) return;
                        setSyncing(true);
                        void deleteAssignment(a.id)
                          .then(reload)
                          .catch(() => appAlert('ลบไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ Firebase'))
                          .finally(() => setSyncing(false));
                      }}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viewing && (
        <ReviewSubmissions assignment={viewing} onClose={() => setViewing(null)} />
      )}

      {builderState.open && (
        <InteractiveWorksheetBuilder
          initialTemplate={builderState.template}
          defaultClassroom={libClassroom === 'all' ? 'ป.1' : libClassroom}
          onPublished={(created) => {
            setBuilderState({ open: false, template: null });
            reload();
            appAlert(`🚀 เปิดสั่งใบงานโต้ตอบ "${created.title}" ให้ห้อง ${created.classroom} เรียบร้อยแล้ว!`);
          }}
          onClose={() => setBuilderState({ open: false, template: null })}
        />
      )}
    </div>
  );
};

const ReviewSubmissions: React.FC<{ assignment: Assignment; onClose: () => void }> = ({ assignment, onClose }) => {
  const [subs, setSubs] = useState<Submission[]>(getSubmissionsByAssignment(assignment.id));
  const [syncing, setSyncing] = useState(true);
  const [grading, setGrading] = useState<Submission | null>(null);
  const [checkInTarget, setCheckInTarget] = useState<{ studentCode: string; name: string; no: number } | null>(null);
  const [checkInWorkstation, setCheckInWorkstation] = useState('ตรวจรับหน้าชั้นเรียน');
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [kScore, setKScore] = useState(0);
  const [pCriteria, setPCriteria] = useState([0, 0, 0, 0]);
  const [pOverride, setPOverride] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [expandedSubIds, setExpandedSubIds] = useState<Record<string, boolean>>({});
  const [autoGrading, setAutoGrading] = useState(false);
  const reload = () => setSubs(getSubmissionsByAssignment(assignment.id));
  const roster = loadRoster(assignment.classroom);
  const kMax = assignment.knowledgeMaxScore ?? (assignment.category === 'k' ? assignment.maxScore : 0);
  const pMax = assignment.practiceMaxScore ?? (assignment.category === 'p' ? assignment.maxScore : 0);
  const pRaw = pCriteria.reduce((sum, value) => sum + value, 0);
  const calculatedPScore = pMax > 0 ? Math.round((pRaw / 12) * pMax) : 0;
  const pScore = pOverride ?? calculatedPScore;

  const isInteractiveAssignment = Boolean(assignment.interactiveWorksheet);
  const unreviewedAutoCount = useMemo(() => {
    if (!isInteractiveAssignment) return 0;
    return subs.filter(
      (s) => !s.reviewedAt && Boolean(evaluateWorksheetSubmissionForTeacher(assignment, s)),
    ).length;
  }, [assignment, subs, isInteractiveAssignment]);

  const handleAutoGradeAll = async (onlyUnreviewed: boolean) => {
    setAutoGrading(true);
    try {
      const res = await autoGradeAllWorksheetSubmissions(assignment.id, { onlyUnreviewed });
      reload();
      appAlert(
        `⚡ ตัดคะแนนใบงานโต้ตอบเข้า ปพ.5 สำเร็จ ${res.gradedCount} คน!` +
          (res.skippedCount > 0 ? ` (ข้าม ${res.skippedCount} คน)` : '') +
          (res.failedCount > 0 ? ` · ผิดพลาด ${res.failedCount} คน` : ''),
      );
    } catch (err) {
      console.error(err);
      appAlert('เกิดข้อผิดพลาดระหว่างตัดคะแนนอัตโนมัติ');
    } finally {
      setAutoGrading(false);
    }
  };

  const handleAutoGradeOne = async (subId: string) => {
    setAutoGrading(true);
    try {
      const res = await autoGradeInteractiveWorksheetSubmission(subId);
      if (res.graded) {
        reload();
      } else {
        appAlert(res.reason || 'ไม่สามารถตัดคะแนนอัตโนมัติได้');
      }
    } catch (err) {
      console.error(err);
      appAlert('ตัดคะแนนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setAutoGrading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchSubmissionsFromFirebase()
      .then(() => { if (!cancelled) setSubs(getSubmissionsByAssignment(assignment.id)); })
      .finally(() => { if (!cancelled) setSyncing(false); });
    return () => { cancelled = true; };
  }, [assignment.id]);

  const openScore = (submission: Submission) => {
    setCheckInTarget(null);
    setGrading(submission);
    const autoEval =
      submission.reviewedAt === undefined && isInteractiveAssignment
        ? evaluateWorksheetSubmissionForTeacher(assignment, submission)
        : null;
    const initK = autoEval ? autoEval.scaledK : submission.kScore || 0;
    const initP = autoEval ? autoEval.scaledP : submission.pScore;
    setKScore(initK);
    const existingRatio = pMax > 0 ? (initP || 0) / pMax : 0;
    const criterion = Math.max(0, Math.min(3, Math.round(existingRatio * 3)));
    setPCriteria([criterion, criterion, criterion, criterion]);
    setPOverride(initP === undefined ? null : initP);
    setFeedback(submission.feedback || autoEval?.autoFeedback || '');
  };

  const openClassroomCheckIn = (student: { studentCode: string; name: string; no: number }) => {
    setGrading(null);
    setCheckInTarget(student);
    setCheckInWorkstation('ตรวจรับหน้าชั้นเรียน');
    setKScore(kMax);
    setPCriteria([3, 3, 3, 3]);
    setPOverride(null);
    setFeedback('ตรวจรับผลงานหน้าชั้นเรียนเรียบร้อยแล้ว ยอดเยี่ยมมาก!');
  };

  const saveScore = async () => {
    if (!grading && !checkInTarget) return;
    setSyncing(true);
    try {
      if (checkInTarget) {
        await submitTeacherClassroomCheckIn({
          assignmentId: assignment.id,
          studentId: checkInTarget.studentCode,
          studentName: checkInTarget.name,
          studentNo: checkInTarget.no,
          classroom: assignment.classroom || '',
          workstationNo: checkInWorkstation,
          scores: {
            kScore: Math.max(0, Math.min(kMax, kScore)),
            pScore: Math.max(0, Math.min(pMax, pScore)),
          },
          feedback,
        });
        reload();
        setCheckInTarget(null);
      } else if (grading) {
        await reviewSubmission(
          grading.id,
          {
            kScore: Math.max(0, Math.min(kMax, kScore)),
            pScore: Math.max(0, Math.min(pMax, pScore)),
          },
          feedback,
        );
        reload();
        setGrading(null);
      }
    } catch (error) {
      console.error(error);
      appAlert('บันทึกคะแนนไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ Firebase');
    } finally {
      setSyncing(false);
    }
  };

  const setPracticePreset = (ratio: number) => {
    if (ratio <= 0) {
      setPCriteria([0, 0, 0, 0]);
      setPOverride(Math.min(1, pMax));
      return;
    }
    setPOverride(null);
    const level = ratio >= 1 ? 3 : ratio >= 0.8 ? 2.4 : ratio >= 0.5 ? 1.5 : 0.1;
    const base = Math.floor(level);
    const total = Math.round(level * 4);
    setPCriteria(Array.from({ length: 4 }, (_, index) => (
      index < total - base * 4 ? Math.min(3, base + 1) : base
    )));
  };

  const dueTime = new Date(`${assignment.dueDate}T23:59:59`).getTime();
  const rosterRows = roster.map((student) => ({
    student,
    submission: subs.find((item) => (
      item.studentId === student.studentCode
      || item.studentNo === student.no
      || item.studentName === student.name
    )),
  }));

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16,
    }} onClick={onClose}>
      <div className="card homework-review-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <h2 style={{ margin: 0 }}>{assignment.title}</h2>
              {assignment.difficulty === 'foundation' ? (
                <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
                  🟢 พื้นฐาน
                </span>
              ) : assignment.difficulty === 'advanced' ? (
                <span style={{ background: '#FEF3C7', color: '#92400E', padding: '2px 8px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
                  🔵 ท้าทาย
                </span>
              ) : null}
            </div>
            {assignment.resourceUrl && (() => {
              const safeUrl = /^https?:\/\//i.test(assignment.resourceUrl) ? assignment.resourceUrl : `https://${assignment.resourceUrl}`;
              return (
                <a href={safeUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} /> เปิดใบงานต้นฉบับ
                </a>
              );
            })()}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '0.8rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={async () => {
                const shareUrl = `${window.location.origin}/homework?id=${assignment.id}`;
                if (navigator?.clipboard?.writeText) {
                  navigator.clipboard.writeText(shareUrl).then(() => {
                    appAlert('คัดลอกลิงก์ส่งงานแล้ว:\n' + shareUrl);
                  }).catch(async () => {
                    await appPrompt('คัดลอกลิงก์ส่งงาน:', shareUrl);
                  });
                } else {
                  await appPrompt('คัดลอกลิงก์ส่งงาน:', shareUrl);
                }
              }}
              title="คัดลอกลิงก์ส่งงานให้นักเรียนในกลุ่มไลน์"
            >
              <Link2 size={13} /> คัดลอกลิงก์ส่งงาน
            </button>
            <button onClick={onClose} className="btn-ghost"><X size={16} /></button>
          </div>
        </div>
        <div className="homework-review-summary">
          <div><span>ส่งแล้ว</span><strong>{subs.length}/{roster.length}</strong></div>
          <div><span>ตรวจแล้ว</span><strong>{subs.filter((item) => item.reviewedAt).length}</strong></div>
          <div><span>ส่งช้า</span><strong>{subs.filter((item) => item.submittedAt > dueTime).length}</strong></div>
          <div><span>ขาดส่ง</span><strong>{Math.max(0, roster.length - subs.length)}</strong></div>
        </div>
        {isInteractiveAssignment && (
          <div
            style={{
              margin: '10px 0 12px',
              padding: '10px 14px',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #eff6ff 0%, #ecfdf5 100%)',
              border: '1.5px solid #6ee7b7',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ fontSize: '0.82rem', color: '#065f46' }}>
              <strong>🧩 ใบงานโต้ตอบออนไลน์ (ตรวจอัตโนมัติ):</strong>{' '}
              ระบบคำนวณคะแนน K/P จากคำตอบจริงของนักเรียนทุกคนให้แล้ว กดปุ่มเดียวเพื่อตัดคะแนนลง ปพ.5 ได้ทันที
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary"
                disabled={syncing || autoGrading || unreviewedAutoCount === 0}
                onClick={() => void handleAutoGradeAll(true)}
                style={{
                  padding: '6px 13px',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  background: 'linear-gradient(135deg, #2563eb, #10b981)',
                }}
              >
                <Zap size={14} />{' '}
                {autoGrading
                  ? 'กำลังตัดคะแนน...'
                  : `ตัดคะแนนอัตโนมัติทั้งห้องเข้า ปพ.5 (รอตรวจ ${unreviewedAutoCount} คน)`}
              </button>
              {subs.some((item) => item.reviewedAt) && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={syncing || autoGrading}
                  onClick={async () => {
                    if (await appConfirm('ยืนยันคำนวณและอัปเดตคะแนนอัตโนมัติใหม่สำหรับนักเรียนที่ส่งทุกคน?')) {
                      void handleAutoGradeAll(false);
                    }
                  }}
                  style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                >
                  🔄 คำนวณใหม่ทุกคน
                </button>
              )}
            </div>
          </div>
        )}
        {rosterRows.length === 0 ? <p>ยังไม่มีรายชื่อนักเรียนในห้องนี้</p> : (
          <div className="homework-submission-list">
            {rosterRows.map(({ student, submission: s }) => {
              const wsEval =
                s && isInteractiveAssignment
                  ? evaluateWorksheetSubmissionForTeacher(assignment, s)
                  : null;
              const isExpanded = Boolean(s && expandedSubIds[s.id]);
              return (
              <div key={student.studentCode} className={`homework-submission-row ${s ? '' : 'missing'}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <strong>{student.no}. {student.name}</strong>
                    {s ? (
                      <div className="submission-status-line" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {s.submittedAt > dueTime
                          ? <span className="late"><Clock3 size={13} /> ส่งช้า</span>
                          : <span className="submitted"><CheckCircle2 size={13} /> ส่งแล้ว</span>}
                        <small>{new Date(s.submittedAt).toLocaleString('th-TH')}</small>
                        {s.submissionMethod === 'interactive_worksheet' && (
                          <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '1px 8px', borderRadius: 999, fontSize: '0.73rem', fontWeight: 800 }}>
                            🧩 ทำใบงานโต้ตอบในเว็บ
                          </span>
                        )}
                        {s.workstationNo && (
                          <span style={{ background: '#FEF3C7', color: '#92400E', padding: '1px 8px', borderRadius: 999, fontSize: '0.73rem', fontWeight: 700 }}>
                            🖥️ {s.workstationNo}
                          </span>
                        )}
                        {s.submissionMethod === 'canvas_drawing' && (
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '1px 8px', borderRadius: 999, fontSize: '0.73rem', fontWeight: 700 }}>
                            🎨 วาดผังงานในระบบ
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="missing-label"><AlertTriangle size={13} /> ยังไม่ส่ง</span>
                    )}
                    {s?.comment && <div style={{ fontSize: '0.85rem', marginTop: 6 }}>{s.comment}</div>}
                    {wsEval && s && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ padding: '2px 9px', borderRadius: 999, background: '#ecfdf5', color: '#065f46', border: '1px solid #6ee7b7', fontSize: '0.76rem', fontWeight: 800 }}>
                            ⚡ ผลตรวจอัตโนมัติ: {wsEval.scaledTotal}/{assignment.maxScore} (K {wsEval.scaledK} / P {wsEval.scaledP} · {wsEval.result.percent}%)
                          </span>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() =>
                              setExpandedSubIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                            }
                            style={{ padding: '2px 9px', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            {isExpanded ? 'ซ่อนคำตอบรายข้อ' : `ดูคำตอบรายข้อ (${wsEval.result.details.length} ข้อย่อย)`}
                          </button>
                        </div>
                        {isExpanded && (
                          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, background: '#f8fafc', padding: 10, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                            {wsEval.result.details.map((d) => (
                              <div
                                key={d.id}
                                style={{
                                  padding: '6px 9px',
                                  borderRadius: 8,
                                  background: d.correct ? '#f0fdf4' : '#fef2f2',
                                  border: `1px solid ${d.correct ? '#bbf7d0' : '#fecaca'}`,
                                  fontSize: '0.78rem',
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 700 }}>
                                  <span>{d.correct ? '✅' : '❌'} {d.label}</span>
                                  <span style={{ whiteSpace: 'nowrap', color: d.correct ? '#15803d' : '#b91c1c' }}>
                                    {d.domain.toUpperCase()} {d.earned}/{d.max}
                                  </span>
                                </div>
                                <div style={{ color: '#334155', marginTop: 2 }}>
                                  <strong>คำตอบนักเรียน:</strong> {d.studentSummary}
                                </div>
                                {!d.correct && (
                                  <div style={{ color: '#9a3412', marginTop: 1 }}>
                                    <strong>เฉลย:</strong> {d.expectedSummary}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {s?.designThinkingSteps && (
                      <div style={{ marginTop: 8, padding: 8, background: '#f0fdfa', borderRadius: 8, border: '1px solid #ccfbf1', fontSize: '0.82rem' }}>
                        <strong style={{ color: '#0f766e', display: 'block', marginBottom: 4 }}>💡 รายละเอียดกระบวนการ Design Thinking:</strong>
                        {s.designThinkingSteps.define && <div style={{ marginBottom: 2 }}><strong>1. ปัญหา (Define):</strong> {s.designThinkingSteps.define}</div>}
                        {s.designThinkingSteps.ideate && <div style={{ marginBottom: 2 }}><strong>2. ไอเดีย (Ideate):</strong> {s.designThinkingSteps.ideate}</div>}
                        {s.designThinkingSteps.prototypeUrl && !isDirectPortalSubmissionUrl(s.designThinkingSteps.prototypeUrl) && (() => {
                          const safeProto = /^https?:\/\//i.test(s.designThinkingSteps.prototypeUrl) ? s.designThinkingSteps.prototypeUrl : `https://${s.designThinkingSteps.prototypeUrl}`;
                          return (
                            <div style={{ marginBottom: 2 }}><strong>3. ต้นแบบ (Prototype):</strong> <a href={safeProto} target="_blank" rel="noreferrer" style={{ color: '#0284c7' }}>เปิดลิงก์ชิ้นงาน</a></div>
                          );
                        })()}
                        {s.designThinkingSteps.testFeedback && <div><strong>4. ผลทดสอบ (Test):</strong> {s.designThinkingSteps.testFeedback}</div>}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {s?.score !== undefined ? (
                      <div>
                        <strong style={{ color: '#22c55e' }}>{s.score}/{assignment.maxScore}</strong>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          K {s.kScore ?? '-'} / P {s.pScore ?? '-'}
                        </div>
                        <button type="button" className="homework-edit-score" onClick={() => openScore(s)}>แก้คะแนน</button>
                      </div>
                    ) : s ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-end' }}>
                        {wsEval && (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={syncing || autoGrading}
                            onClick={() => void handleAutoGradeOne(s.id)}
                            style={{
                              padding: '4px 10px',
                              fontSize: '0.76rem',
                              fontWeight: 800,
                              background: 'linear-gradient(135deg, #2563eb, #10b981)',
                            }}
                          >
                            ⚡ ตัดคะแนน ({wsEval.scaledTotal}/{assignment.maxScore})
                          </button>
                        )}
                        <button className="btn-secondary" disabled={syncing} onClick={() => openScore(s)} style={{ padding: '4px 10px', fontSize: '0.78rem' }}>
                          {wsEval ? 'ปรับคะแนนเอง' : 'ให้คะแนน'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={syncing}
                        onClick={() => openClassroomCheckIn(student)}
                        style={{ padding: '4px 10px', fontSize: '0.76rem', fontWeight: 700, color: '#0369a1', borderColor: '#7dd3fc', background: '#f0f9ff' }}
                        title="สำหรับนักเรียนที่ทำเสร็จในห้องคอมฯ หรือส่งกระดาษโดยไม่ได้กดส่งในเว็บ"
                      >
                        ⚡ รับงานหน้าชั้น / ให้คะแนน
                      </button>
                    )}
                  </div>
                </div>
                {s && (s.contentUrl || (s.contentData && s.submissionMethod !== 'interactive_worksheet')) && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {s.contentUrl && !isDirectPortalSubmissionUrl(s.contentUrl) && (() => {
                        const safeUrl = /^https?:\/\//i.test(s.contentUrl) ? s.contentUrl : `https://${s.contentUrl}`;
                        const badge = getSubmissionLinkBadge(safeUrl);
                        return (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '4px 10px',
                              borderRadius: 6,
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              textDecoration: 'none',
                            }}
                          >
                            <span>{badge.label}</span>
                            <ExternalLink size={12} />
                          </a>
                        );
                      })()}
                      {s.contentUrl && isDirectPortalSubmissionUrl(s.contentUrl) && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 10px',
                            borderRadius: 6,
                            background: '#ecfeff',
                            color: '#0e7490',
                            border: '1px solid #a5f3fc',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                          }}
                        >
                          🛡️ ส่งตรงผ่านระบบโรงเรียน (ไม่ต้องใช้ Gmail)
                        </span>
                      )}
                      {s.contentData && s.submissionMethod !== 'interactive_worksheet' && (
                        <a
                          href={s.contentData}
                          download={s.attachmentFileName || `งาน_${student.no}_${student.name}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 6,
                            background: '#f0fdf4',
                            color: '#166534',
                            border: '1px solid #86efac',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            textDecoration: 'none',
                          }}
                        >
                          📥 ดาวน์โหลดไฟล์แนบ: {s.attachmentFileName || 'ไฟล์ผลงาน'}
                        </a>
                      )}
                    </div>
                    {s.contentData?.startsWith('data:image') && (
                      <div>
                        <img
                          src={s.contentData}
                          alt="งานนักเรียน"
                          onClick={() => setZoomedImage(s.contentData || null)}
                          title="คลิกเพื่อขยายดูภาพขนาดใหญ่"
                          style={{
                            maxWidth: '100%',
                            maxHeight: 220,
                            borderRadius: 8,
                            border: '1px solid #cbd5e1',
                            cursor: 'zoom-in',
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}

        {zoomedImage && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.82)',
              zIndex: 1200,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
            }}
            onClick={() => setZoomedImage(null)}
          >
            <img
              src={zoomedImage}
              alt="ขยายผลงานนักเรียน"
              style={{ maxWidth: '94vw', maxHeight: '90vh', borderRadius: 12, boxShadow: '0 20px 50px rgba(0,0,0,0.5)' }}
            />
          </div>
        )}

        {(grading || checkInTarget) && (
          <div className="homework-score-overlay">
            <div className="homework-score-dialog">
              <div className="homework-score-heading">
                <div>
                  <span>{checkInTarget ? '⚡ ตรวจรับงานหน้าชั้นเรียนและบันทึกคะแนน' : 'ตรวจงานและบันทึกเข้า K/P/A'}</span>
                  <h3>{grading ? grading.studentName : `${checkInTarget?.no}. ${checkInTarget?.name}`}</h3>
                </div>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setGrading(null);
                    setCheckInTarget(null);
                  }}
                >
                  <X size={17} />
                </button>
              </div>
              {checkInTarget && (
                <label style={{ display: 'block', marginBottom: 10, fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>
                  รูปแบบการส่งงานหน้าชั้นเรียน / เครื่องคอมพิวเตอร์:
                  <input
                    type="text"
                    value={checkInWorkstation}
                    onChange={(e) => setCheckInWorkstation(e.target.value)}
                    placeholder="เช่น ตรวจหน้าเครื่องที่ 05 หรือ ส่งใบงานกระดาษ"
                    style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                  />
                </label>
              )}

              {kMax > 0 && (
                <section>
                  <div className="score-section-title">
                    <strong>K ความรู้</strong>
                    <span>{kScore}/{kMax}</span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={kMax}
                    value={kScore}
                    onChange={(event) => setKScore(Number(event.target.value) || 0)}
                  />
                  <div className="score-presets">
                    <button type="button" onClick={() => setKScore(kMax)}>เต็ม</button>
                    <button type="button" onClick={() => setKScore(Math.round(kMax * 0.8))}>ปานกลาง 80%</button>
                    <button type="button" onClick={() => setKScore(Math.round(kMax * 0.5))}>พอใช้ 50%</button>
                    <button type="button" onClick={() => setKScore(Math.min(1, kMax))}>ไม่ผ่าน</button>
                  </div>
                </section>
              )}

              {pMax > 0 && (
                <section>
                  <div className="score-section-title">
                    <strong>P การปฏิบัติ</strong>
                    <span>{pScore}/{pMax}</span>
                  </div>
                  {[
                    'ปฏิบัติตามขั้นตอน',
                    'ใช้เครื่องมือถูกต้องและปลอดภัย',
                    'ตรวจสอบและแก้ไขผลงาน',
                    'อธิบายผลงานหรือทำงานร่วมกับผู้อื่น',
                  ].map((label, index) => (
                    <label className="practice-criterion" key={label}>
                      <span>{label}</span>
                      <select
                        value={pCriteria[index]}
                        onChange={(event) => {
                          setPOverride(null);
                          setPCriteria((items) => (
                            items.map((value, itemIndex) => itemIndex === index ? Number(event.target.value) : value)
                          ));
                        }}
                      >
                        <option value={0}>0 ไม่ผ่าน</option>
                        <option value={1}>1 พอใช้</option>
                        <option value={2}>2 ปานกลาง</option>
                        <option value={3}>3 ดีมาก</option>
                      </select>
                    </label>
                  ))}
                  <div className="score-presets">
                    <button type="button" onClick={() => setPracticePreset(1)}>เต็ม</button>
                    <button type="button" onClick={() => setPracticePreset(0.8)}>ปานกลาง 80%</button>
                    <button type="button" onClick={() => setPracticePreset(0.5)}>พอใช้ 50%</button>
                    <button type="button" onClick={() => setPracticePreset(0)}>ไม่ผ่าน 1 คะแนน</button>
                  </div>
                </section>
              )}

              <label className="feedback-field">
                ข้อเสนอแนะ
                <textarea
                  rows={3}
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  placeholder="สิ่งที่ทำได้ดีและสิ่งที่ควรปรับปรุง"
                />
              </label>
              <button type="button" className="save-homework-score" onClick={() => void saveScore()} disabled={syncing}>
                <Save size={17} /> {syncing ? 'กำลังบันทึก...' : 'บันทึกคะแนน'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default HomeworkManager;
