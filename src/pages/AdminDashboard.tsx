import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Users, Calendar, BarChart3, TrendingUp, Activity, Clock,
  Download, Search, RefreshCw, Plus, Trash2, Save, CheckCircle2,
  XCircle, BookOpen, Award, FileText, Gamepad2, PlayCircle,
  LogOut, Pencil, Lock, MonitorPlay,
  Globe2, FileSpreadsheet, Layers,
  ChevronDown, Briefcase, ExternalLink,
} from 'lucide-react';
import AdminGate from '../components/AdminGate';
import Loading from '../components/Loading';
import { PA_PORTFOLIO_URL } from './PaPortfolioPage';

// Code-splitting ทุกแท็บในพื้นที่ครู เพื่อลดขนาดโหลดแรกจาก ~1.3 MB เหลือเฉพาะแท็บที่เปิดใช้งาน
const CourseBuilder = React.lazy(() => import('../components/CourseBuilder'));
const GradeBook = React.lazy(() => import('../components/GradeBook'));
const OfficialGradeExportModal = React.lazy(() =>
  import('../components/OfficialGradeExportModal').then((m) => ({ default: m.OfficialGradeExportModal })),
);
const MediaReportHub = React.lazy(() =>
  import('../components/MediaReportHub').then((m) => ({ default: m.MediaReportHub })),
);
const SkillGradeTable = React.lazy(() => import('../components/SkillGradeTable'));
const BonusAwarder = React.lazy(() => import('../components/BonusAwarder'));
const DailyQuestionEditor = React.lazy(() => import('../components/DailyQuestionEditor'));
const QuickAttendance = React.lazy(() => import('../components/QuickAttendance'));
const MasterCsvExport = React.lazy(() => import('../components/MasterCsvExport'));
const ResearchGenerator = React.lazy(() => import('../components/ResearchGenerator'));
const StudentManager = React.lazy(() => import('../components/StudentManager'));
const AnnouncementManager = React.lazy(() => import('../components/AnnouncementManager'));
const CalendarManager = React.lazy(() => import('../components/CalendarManager'));
const HomeworkManager = React.lazy(() => import('../components/HomeworkManager'));
const ThemeCustomizer = React.lazy(() => import('../components/ThemeCustomizer'));
const LessonLockManager = React.lazy(() => import('../components/LessonLockManager'));
const SlideManager = React.lazy(() => import('../components/SlideManager'));
const VirtualClassroomManager = React.lazy(() => import('../components/VirtualClassroomManager'));
const TechnologyPlanHub = React.lazy(() => import('../components/TechnologyPlanHub'));
const CoursePlan5 = React.lazy(() => import('../components/CoursePlan5'));
const StudentAssessmentHub = React.lazy(() => import('../components/StudentAssessmentHub'));
const TeacherClassroomHub = React.lazy(() => import('../components/TeacherClassroomHub'));
const ExternalVisitorManager = React.lazy(() => import('../components/ExternalVisitorManager'));
const QuestionBankManager = React.lazy(() => import('../components/QuestionBankManager'));
const ExamResultsPanel = React.lazy(() => import('../components/ExamResultsPanel'));
const PaperExamManager = React.lazy(() => import('../components/PaperExamManager'));
const AuditLogViewer = React.lazy(() => import('../components/AuditLogViewer'));
const StudentReflectionJournal = React.lazy(() => import('../components/StudentReflectionJournal'));
import { loadErrors, clearErrors } from '../services/errorLogger';
import { Megaphone, Calendar as CalIcon, Bug, Printer } from 'lucide-react';
import { adminLogout, getAdminSession } from '../services/authAdmin';
import { getActiveWeeklyGoal } from '../services/srlService';
import { loadStudentReflections } from '../services/gameReflectionService';
import {
  fetchAllStudents, computeAttendance, getSiteStats, getStudentDevelopment,
} from '../services/adminService';
import type { StudentRecord, AttendanceRecord } from '../services/adminService';
import {
  loadSchedule, saveSchedule, defaultSchedule, dayNames, dayNamesShort, todaySlots,
  fetchScheduleFromFirebase, syncScheduleToFirebase,
} from '../data/schedule';
import type { ClassSlot } from '../data/schedule';
import type { ActivityLog } from '../services/progressService';
import './AdminDashboard.css';
import { useToast } from '../components/Toast';
import { appAlert, appConfirm, appPrompt } from '../services/appDialogService';

type Tab = 'today' | 'overview' | 'world' | 'roster' | 'external-visitors' | 'attendance' | 'quick-att' | 'scores' | 'gradebook' | 'export-grades' | 'media-reports' | 'assessments' | 'question-bank' | 'exam-results' | 'paper-exam' | 'skill' | 'bonus' | 'daily' | 'research' | 'pa-portfolio' | 'reflections' | 'development' | 'schedule' | 'courses' | 'p1-plan' | 'teaching-schedule' | 'course-plan5' | 'locks' | 'slides' | 'announcements' | 'calendar' | 'homework' | 'theme' | 'audit' | 'errors' | 'site';

interface NavItem {
  id: Tab;
  label: string;
  icon: React.ReactNode;
}

interface NavFolder {
  id: string;
  label: string;
  icon: React.ReactNode;
  items: NavItem[];
}

interface NavGroup {
  title: string;
  folders: NavFolder[];
}

const NAVIGATION_GROUPS: NavGroup[] = [
  {
    title: '🎯 สอนในคาบเรียน (Daily)',
    folders: [
      {
        id: 'today', label: 'คาบเรียนวันนี้', icon: <PlayCircle size={16} />,
        items: [{ id: 'today', label: 'คาบเรียนวันนี้', icon: <PlayCircle size={16} /> }],
      },
      {
        id: 'homework-folder', label: 'ใบงานโต้ตอบ & การบ้าน', icon: <Award size={16} />,
        items: [{ id: 'homework', label: 'ใบงานโต้ตอบ / การบ้าน', icon: <Award size={16} /> }],
      },
      {
        id: 'attendance-folder', label: 'เช็คชื่อนักเรียน', icon: <Calendar size={16} />,
        items: [
          { id: 'quick-att', label: 'เช็คชื่อด่วน (มา/ขาด/ลา)', icon: <Calendar size={16} /> },
          { id: 'attendance', label: 'เช็คชื่อตามตารางเรียน', icon: <Calendar size={16} /> },
        ],
      },
      {
        id: 'lesson-content', label: 'สื่อ สไลด์ & ปลดล็อก', icon: <BookOpen size={16} />,
        items: [
          { id: 'locks', label: 'ปลดล็อกบทเรียน', icon: <Lock size={16} /> },
          { id: 'slides', label: 'จัดการสไลด์', icon: <BookOpen size={16} /> },
          { id: 'courses', label: 'จัดการรายวิชา', icon: <Pencil size={16} /> },
          { id: 'world', label: 'ห้องเรียน 3D', icon: <MonitorPlay size={16} /> },
        ],
      },
    ],
  },
  {
    title: '📊 วัดผลและ ปพ.5',
    folders: [
      {
        id: 'grades', label: 'สมุดคะแนนและ ปพ.5', icon: <FileSpreadsheet size={16} />,
        items: [
          { id: 'gradebook', label: 'เก็บคะแนน K/P/A', icon: <Award size={16} /> },
          { id: 'export-grades', label: 'ปพ.5 และเอกสารวัดผล', icon: <FileSpreadsheet size={16} /> },
          { id: 'skill', label: 'ทักษะอาชีพ IS (K/P)', icon: <Award size={16} /> },
          { id: 'assessments', label: 'แบบประเมินและหลังสอน', icon: <FileText size={16} /> },
        ],
      },
      {
        id: 'assessment-activities', label: 'ข้อสอบและกิจกรรมคะแนน', icon: <Award size={16} />,
        items: [
          { id: 'question-bank', label: 'คลังข้อสอบ', icon: <FileText size={16} /> },
          { id: 'exam-results', label: 'ผลสอบรายห้อง + วิเคราะห์ข้อสอบ', icon: <BarChart3 size={16} /> },
          { id: 'paper-exam', label: 'สแกนตรวจข้อสอบ (ZipGrade OMR)', icon: <Printer size={16} /> },
          { id: 'daily', label: 'คำถามประจำวัน', icon: <Award size={16} /> },
          { id: 'bonus', label: 'รางวัลและ Bonus', icon: <Award size={16} /> },
          { id: 'reflections', label: 'บันทึกสะท้อนคิด (GBL)', icon: <BookOpen size={16} /> },
        ],
      },
      {
        id: 'insights', label: 'สถิติและพัฒนาการ', icon: <BarChart3 size={16} />,
        items: [
          { id: 'overview', label: 'ภาพรวมระบบ', icon: <BarChart3 size={16} /> },
          { id: 'scores', label: 'สถิตินักเรียนในเว็บ', icon: <BarChart3 size={16} /> },
          { id: 'development', label: 'พัฒนาการรายคน', icon: <TrendingUp size={16} /> },
        ],
      },
    ],
  },
  {
    title: '📚 แผนการสอนและเอกสาร ว.PA',
    folders: [
      {
        id: 'lesson-plans', label: 'แผนและตารางสอน', icon: <FileText size={16} />,
        items: [
          { id: 'p1-plan', label: 'แผนเทคโนโลยีและหลังสอน', icon: <FileText size={16} /> },
          { id: 'teaching-schedule', label: 'กำหนดการสอน ป.1-6', icon: <Calendar size={16} /> },
          { id: 'schedule', label: 'จัดการตารางสอน', icon: <Clock size={16} /> },
        ],
      },
      {
        id: 'reports', label: 'รายงานสื่อ วิจัย & ว.PA', icon: <Layers size={16} />,
        items: [
          { id: 'media-reports', label: 'รายงานผลิตสื่อ (A4)', icon: <Layers size={16} /> },
          { id: 'research', label: 'วิจัย ๕ บท และ ว.PA', icon: <FileText size={16} /> },
          { id: 'pa-portfolio', label: 'แฟ้มผลงาน ว.PA (Portfolio)', icon: <Briefcase size={16} /> },
        ],
      },
    ],
  },
  {
    title: '⚙️ จัดการชั้นเรียนและระบบ',
    folders: [
      {
        id: 'students', label: 'นักเรียนและสื่อสาร', icon: <Users size={16} />,
        items: [
          { id: 'roster', label: 'รายชื่อนักเรียน & ลิงก์ผู้ปกครอง', icon: <Users size={16} /> },
          { id: 'external-visitors', label: 'ผู้ทดลองภายนอก', icon: <Globe2 size={16} /> },
          { id: 'announcements', label: 'ประกาศข่าวสาร', icon: <Megaphone size={16} /> },
          { id: 'calendar', label: 'ปฏิทินกิจกรรม', icon: <CalIcon size={16} /> },
        ],
      },
      {
        id: 'settings', label: 'ตั้งค่าและตรวจสอบระบบ', icon: <Activity size={16} />,
        items: [
          { id: 'theme', label: 'ธีมและสำรองข้อมูล', icon: <Activity size={16} /> },
          { id: 'audit', label: 'ประวัติการแก้ไข', icon: <Clock size={16} /> },
          { id: 'site', label: 'ข้อมูลเว็บ', icon: <Activity size={16} /> },
          { id: 'errors', label: 'Error Log', icon: <Bug size={16} /> },
        ],
      },
    ],
  },
];

const findNavigationFolder = (tab: Tab) => (
  NAVIGATION_GROUPS
    .flatMap((group) => group.folders)
    .find((folder) => folder.items.some((item) => item.id === tab))
);

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtTime = (ts?: number) =>
  ts ? new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '—';

const fmtDateTime = (ts?: number) =>
  ts ? new Date(ts).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '—';

const getTimeAgo = (timestamp?: number): string => {
  if (!timestamp) return '—';
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return 'เมื่อสักครู่';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} ชม.ที่แล้ว`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} วันที่แล้ว`;
};

const describeActivity = (act: ActivityLog): { icon: string; text: string; time: string } => {
  const time = fmtTime(act.timestamp);
  const gradeLabel = act.gradeId === 'login' ? '' : `${act.gradeId.toUpperCase()} น.${act.unitNo}`;
  switch (act.type) {
    case 'slide':
      return {
        icon: '📖',
        text: `อ่านสไลด์บทเรียน หน้า ${(act.index ?? 0) + 1} ${gradeLabel ? `(${gradeLabel})` : ''}`,
        time,
      };
    case 'video':
      return {
        icon: '🎬',
        text: `ดูวิดีโอ: ${act.detail || 'วิดีโอการสอน'} ${gradeLabel ? `(${gradeLabel})` : ''}`,
        time,
      };
    case 'fun':
      if (act.gradeId === 'login') {
        return { icon: '🔑', text: 'เข้าสู่ระบบ', time };
      }
      return {
        icon: '🎮',
        text: `เล่นเกม/กิจกรรม: ${act.detail || 'เกมการเรียนรู้'} ${gradeLabel ? `(${gradeLabel})` : ''}`,
        time,
      };
    case 'practice':
      return {
        icon: '🛠️',
        text: `ปฏิบัติภารกิจ: ${act.detail || 'แบบฝึกปฏิบัติ'} ${gradeLabel ? `(${gradeLabel})` : ''}`,
        time,
      };
    case 'article':
      return {
        icon: '📄',
        text: `อ่านบทความ: ${act.detail || 'เอกสารความรู้'} ${gradeLabel ? `(${gradeLabel})` : ''}`,
        time,
      };
    case 'quiz':
      return {
        icon: '📝',
        text: `ทำแบบทดสอบ ${gradeLabel ? `(${gradeLabel})` : ''} ${act.detail ? `- ${act.detail}` : ''}`,
        time,
      };
    default:
      return {
        icon: '⚡',
        text: act.detail || 'กิจกรรมในระบบ',
        time,
      };
  }
};

const getStudentLiveStatus = (lastActive?: number): { status: 'online' | 'today' | 'offline'; label: string } => {
  if (!lastActive) return { status: 'offline', label: '⚪ ออฟไลน์' };
  const diffMin = (Date.now() - lastActive) / (1000 * 60);
  if (diffMin <= 15) {
    return { status: 'online', label: '🟢 กำลังออนไลน์' };
  }
  const isToday = new Date(lastActive).toDateString() === new Date().toDateString();
  if (isToday) {
    return { status: 'today', label: '🟡 ใช้งานวันนี้' };
  }
  return { status: 'offline', label: '⚪ ออฟไลน์' };
};

const getInitialAdminTab = (): Tab => {
  const requested = new URLSearchParams(window.location.search).get('tab') as Tab | null;
  if (requested === 'course-plan5') return requested;
  const exists = requested && NAVIGATION_GROUPS.some((group) => (
    group.folders.some((folder) => folder.items.some((item) => item.id === requested))
  ));
  return exists ? requested : 'today';
};

const AdminDashboardInner: React.FC = () => {
  const [tab, setTab] = useState<Tab>(getInitialAdminTab);
  const [openNavigationFolder, setOpenNavigationFolder] = useState<string | null>(() => (
    findNavigationFolder(getInitialAdminTab())?.id ?? null
  ));
  const session = getAdminSession();
  const visibleNavigationGroups = useMemo(() => {
    if (session?.role !== 'viewer') return NAVIGATION_GROUPS;
    const viewerTabs: Tab[] = ['overview', 'scores', 'development'];
    return NAVIGATION_GROUPS
      .map((group) => ({
        ...group,
        folders: group.folders
          .map((folder) => ({
            ...folder,
            items: folder.items.filter((item) => viewerTabs.includes(item.id)),
          }))
          .filter((folder) => folder.items.length > 0),
      }))
      .filter((group) => group.folders.length > 0);
  }, [session?.role]);

  const navigateToTab = (nextTab: Tab) => {
    setTab(nextTab);
    setOpenNavigationFolder(findNavigationFolder(nextTab)?.id ?? null);
  };
  const handleLogout = async () => {
    if (await appConfirm('ออกจากระบบ Admin?')) {
      adminLogout();
      window.location.reload();
    }
  };
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [schedule, setSchedule] = useState<ClassSlot[]>(loadSchedule());
  const [loading, setLoading] = useState(true);
  const [classroom, setClassroom] = useState('ป.1');
  const [date, setDate] = useState(todayKey());
  const [search, setSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<string | null>(null);
  const [devClassroom, setDevClassroom] = useState('all');

  const devStudents = useMemo(() => {
    return students.filter((s) => devClassroom === 'all' || s.classroom === devClassroom);
  }, [students, devClassroom]);

  const currentDevIndex = devStudents.findIndex((s) => s.id === selectedStudent);
  const handlePrevStudent = () => {
    if (currentDevIndex > 0) {
      setSelectedStudent(devStudents[currentDevIndex - 1].id);
    }
  };
  const handleNextStudent = () => {
    if (currentDevIndex < devStudents.length - 1) {
      setSelectedStudent(devStudents[currentDevIndex + 1].id);
    } else if (currentDevIndex === -1 && devStudents.length > 0) {
      setSelectedStudent(devStudents[0].id);
    }
  };

  const refresh = async () => {
    setLoading(true);
    const data = await fetchAllStudents();
    setStudents(data);
    const remoteSchedule = await fetchScheduleFromFirebase();
    if (remoteSchedule) {
      setSchedule(remoteSchedule);
    }
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (session?.role === 'viewer' && !['overview', 'scores', 'development'].includes(tab)) {
      const timer = window.setTimeout(() => setTab('overview'), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [session?.role, tab]);

  const [prevTab, setPrevTab] = useState(tab);
  if (tab !== prevTab) {
    setPrevTab(tab);
    const activeFolder = findNavigationFolder(tab);
    if (activeFolder) setOpenNavigationFolder(activeFolder.id);
  }

  const stats = useMemo(() => getSiteStats(students), [students]);

  const dateMs = useMemo(() => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d, 12).getTime();
  }, [date]);

  const allClassrooms = ['ป.1','ป.2','ป.3','ป.4','ป.5','ป.6','ม.1','ม.2','ม.3'];
  const attendanceClassroom = classroom === 'all' ? allClassrooms[0] : classroom;

  const attendance: AttendanceRecord[] = useMemo(
    () => computeAttendance(students, attendanceClassroom, schedule, dateMs),
    [students, attendanceClassroom, schedule, dateMs]
  );

  const [activityFilter, setActivityFilter] = useState<'all' | 'activeNow' | 'activeToday'>('all');
  const [activityClock, setActivityClock] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setActivityClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const baseFilteredStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          (!search || s.name.includes(search) || s.studentNumber.includes(search)) &&
          (classroom === 'all' || s.classroom === classroom)
      ),
    [students, search, classroom]
  );

  const countOnline = useMemo(
    () => baseFilteredStudents.filter((s) => (activityClock - (s.progress?.lastActive || 0)) <= 15 * 60 * 1000).length,
    [activityClock, baseFilteredStudents]
  );

  const countToday = useMemo(
    () => baseFilteredStudents.filter((s) => s.progress?.lastActive && new Date(s.progress.lastActive).toDateString() === new Date().toDateString()).length,
    [baseFilteredStudents]
  );

  const filteredStudents = useMemo(() => {
    if (activityFilter === 'activeNow') {
      return baseFilteredStudents.filter((s) => (activityClock - (s.progress?.lastActive || 0)) <= 15 * 60 * 1000);
    }
    if (activityFilter === 'activeToday') {
      return baseFilteredStudents.filter((s) => s.progress?.lastActive && new Date(s.progress.lastActive).toDateString() === new Date().toDateString());
    }
    return baseFilteredStudents;
  }, [activityClock, baseFilteredStudents, activityFilter]);

  const recentActivitiesAcrossAll = useMemo(() => {
    const list: Array<{
      studentId: string;
      studentName: string;
      classroom: string;
      studentNumber: string;
      activity: ActivityLog;
    }> = [];
    students.forEach((s) => {
      (s.progress?.activities || []).slice(0, 5).forEach((act) => {
        list.push({
          studentId: s.id,
          studentName: s.name,
          classroom: s.classroom,
          studentNumber: s.studentNumber,
          activity: act,
        });
      });
    });
    return list.sort((a, b) => b.activity.timestamp - a.activity.timestamp).slice(0, 10);
  }, [students]);

  const exportAttendanceCSV = () => {
    let csv = 'เลขที่,ชื่อ,สถานะ,เข้าในเวลาเรียน,เข้านอกเวลาเรียน,เข้าครั้งแรก,เข้าครั้งสุดท้าย\n';
    attendance.forEach((a) => {
      csv += `${a.studentNumber},${a.studentName},${statusLabel(a.status)},${a.inClassEvents},${a.outClassEvents},${fmtTime(a.firstSeen)},${fmtTime(a.lastSeen)}\n`;
    });
    download(csv, `เช็คชื่อ_${attendanceClassroom}_${date}.csv`);
  };

  const exportScoresCSV = () => {
    let csv = 'เลขที่,ชื่อ,ห้อง,สถานะ,กิจกรรมล่าสุด,หน่วยที่เริ่ม,หน่วยที่จบ,สไลด์ที่อ่าน,วิดีโอ,กิจกรรม,ครั้งทำควิซ,คะแนนรวม,ใช้งานล่าสุด\n';
    filteredStudents.forEach((s) => {
      const p = s.progress;
      const videos = p ? Object.values(p.units || {}).reduce((a, u: { videosClicked?: string[] }) => a + (u.videosClicked?.length || 0), 0) : 0;
      const fun = p ? Object.values(p.units || {}).reduce((a, u: { funClicked?: string[] }) => a + (u.funClicked?.length || 0), 0) : 0;
      const attempts = p ? Object.values(p.units || {}).reduce((a, u: { quizAttempts?: number }) => a + (u.quizAttempts || 0), 0) : 0;
      const liveStatus = getStudentLiveStatus(p?.lastActive);
      const lastAct = p?.activities?.[0];
      const actDesc = lastAct ? describeActivity(lastAct).text.replace(/,/g, ' ') : '-';
      csv += `${s.studentNumber},"${s.name}",${s.classroom},"${liveStatus.label}","${actDesc}",${Object.keys(p?.units || {}).length},${p?.unitsCompleted || 0},${p?.totalSlidesViewed || 0},${videos},${fun},${attempts},${p?.totalPoints || 0},${fmtDateTime(p?.lastActive)}\n`;
    });
    download(csv, `คะแนน_${classroom}_${date}.csv`);
  };


  return (
    <div className="admin2 page-transition">
      <div className="admin2-shell">
        {/* HEADER */}
        <header className="admin2-header">
          <div>
            <h1>🎛️ แผงควบคุมครู (Admin Dashboard)</h1>
            <p>จัดการนักเรียน คะแนน เช็คชื่อ และดูสถิติเว็บการสอนแบบเรียลไทม์</p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {session && (
              <span style={{ fontSize: '0.85rem', color: '#6b7280', marginRight: '0.5rem' }}>
                👤 <strong>{session.user}</strong>
                {session.role && <small style={{ marginLeft: 5 }}>({session.role})</small>}
              </span>
            )}
            <button className="admin2-refresh" onClick={refresh} disabled={loading}>
              <RefreshCw size={16} className={loading ? 'spin' : ''} />
              {loading ? 'กำลังโหลด...' : 'รีเฟรช'}
            </button>
            <button className="admin2-refresh" onClick={handleLogout} style={{ color: '#ef4444' }}>
              <LogOut size={16} /> ออกจากระบบ
            </button>
          </div>
        </header>

        {/* แถบคำสั่งด่วนประจำวัน (Daily Teacher Cockpit — กดเข้างานหลักได้ในคลิกเดียว) */}
        <div
          role="navigation"
          aria-label="ทางลัดงานสอนประจำวัน"
          className="admin2-cockpit"
        >
          <span className="admin2-cockpit-label">
            งานหลักประจำคาบ:
          </span>
          {[
            { id: 'today' as Tab, label: '🎯 คาบเรียนวันนี้' },
            { id: 'homework' as Tab, label: '🧩 ใบงานโต้ตอบ & ตัดคะแนน' },
            { id: 'quick-att' as Tab, label: '✅ เช็คชื่อด่วน' },
            { id: 'gradebook' as Tab, label: '📊 สมุดคะแนน ปพ.5' },
            { id: 'paper-exam' as Tab, label: '📷 สแกนตรวจข้อสอบ (ZipGrade)' },
            { id: 'roster' as Tab, label: '👥 รายชื่อ & ลิงก์ผู้ปกครอง' },
          ].map((quick) => (
            <button
              key={quick.id}
              type="button"
              onClick={() => navigateToTab(quick.id)}
              className={`admin2-cockpit-btn ${tab === quick.id ? 'active' : ''}`}
            >
              {quick.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => window.open('/live/host', '_blank')}
            className="admin2-cockpit-live"
          >
            ⚡ เปิด Live Quiz ↗
          </button>
        </div>

        {/* ADMIN LAYOUT */}
        <div className="admin2-layout">
          {/* Sidebar Navigation */}
          <aside className="admin2-sidebar">
            {visibleNavigationGroups.map((g) => (
              <div key={g.title} className="sidebar-group">
                <h4 className="sidebar-group-title">{g.title}</h4>
                <div className="sidebar-group-items">
                  {g.folders.map((folder) => {
                    const isSingleItem = folder.items.length === 1;
                    const containsActiveTab = folder.items.some((item) => item.id === tab);
                    const isOpen = openNavigationFolder === folder.id;

                    if (isSingleItem) {
                      const item = folder.items[0];
                      return (
                        <button
                          key={folder.id}
                          className={`sidebar-item ${tab === item.id ? 'active' : ''}`}
                          onClick={() => navigateToTab(item.id)}
                        >
                          {folder.icon}
                          <span>{folder.label}</span>
                        </button>
                      );
                    }

                    return (
                      <div key={folder.id} className={`sidebar-folder ${isOpen ? 'open' : ''}`}>
                        <button
                          className={`sidebar-folder-button ${containsActiveTab ? 'current' : ''}`}
                          onClick={() => setOpenNavigationFolder(isOpen ? null : folder.id)}
                          aria-expanded={isOpen}
                          aria-controls={`sidebar-folder-${folder.id}`}
                        >
                          {folder.icon}
                          <span>{folder.label}</span>
                          <ChevronDown className="sidebar-folder-chevron" size={16} />
                        </button>
                        {isOpen && (
                          <div id={`sidebar-folder-${folder.id}`} className="sidebar-folder-items">
                            {folder.items.map((item) => (
                              <button
                                key={item.id}
                                className={`sidebar-subitem ${tab === item.id ? 'active' : ''}`}
                                onClick={() => navigateToTab(item.id)}
                              >
                                {item.icon}
                                <span>{item.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </aside>

          {/* Mobile selector */}
          <div className="admin2-mobile-selector-wrap">
            <label htmlFor="admin-menu-select">🎛️ เลือกเมนูแผงควบคุม:</label>
            <select
              id="admin-menu-select"
              value={tab}
              onChange={(e) => navigateToTab(e.target.value as Tab)}
              className="admin2-mobile-select"
            >
              {visibleNavigationGroups.map((g) => (
                <optgroup key={g.title} label={g.title}>
                  {g.folders.flatMap((folder) => folder.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {folder.items.length > 1 ? `${folder.label} — ${item.label}` : folder.label}
                    </option>
                  )))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Content Area */}
          <div className="admin2-content">
            <Suspense fallback={<Loading text="กำลังโหลดเครื่องมือครู..." />}>
            {/* TAB: TODAY'S CLASS */}
            {tab === 'today' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <TeacherClassroomHub onNavigate={(nextTab) => navigateToTab(nextTab)} />
              </motion.div>
            )}

            {/* TAB: OVERVIEW */}
            {tab === 'overview' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <MasterCsvExport />
                <div className="kpi-grid">
                  <KPI icon={<Users />} color="#B45309" label="นักเรียนทั้งหมด" value={stats.total} sub="คน" />
                  <KPI icon={<Activity />} color="#22c55e" label="เข้าใช้วันนี้" value={stats.activeToday} sub={`จากทั้งหมด ${stats.total}`} />
                  <KPI icon={<TrendingUp />} color="#f59e0b" label="เข้าใน 7 วัน" value={stats.activeWeek} sub="คน" />
                  <KPI icon={<FileText />} color="#A16207" label="สไลด์ที่อ่านรวม" value={stats.totalSlides} sub="หน้า" />
                  <KPI icon={<Gamepad2 />} color="#ec4899" label="กิจกรรม/สื่อ" value={stats.totalActivities} sub="ครั้ง" />
                  <KPI icon={<Award />} color="#ef4444" label="แบบทดสอบรวม" value={stats.totalQuizzes} sub="ครั้ง" />
                </div>

                <h3 style={{ marginTop: '2rem' }}>📊 สรุปแยกตามชั้นเรียน</h3>
                <div className="classroom-bars">
                  {allClassrooms.map((c) => {
                    const data = stats.byClassroom[c] || { count: 0, active: 0, points: 0 };
                    const pct = data.count > 0 ? (data.active / data.count) * 100 : 0;
                    return (
                      <div key={c} className="cb-row">
                        <div className="cb-label">{c}</div>
                        <div className="cb-bar-wrap">
                          <div className="cb-bar" style={{ width: `${pct}%` }} />
                          <span className="cb-text">
                            {data.active}/{data.count} active • {data.points} คะแนน
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <h3 style={{ marginTop: '2rem' }}>📅 ตารางสอนวันนี้</h3>
                <div className="today-slots">
                  {todaySlots(schedule).length === 0 ? (
                    <p style={{ color: '#6b7280' }}>ไม่มีคาบเรียนวันนี้</p>
                  ) : (
                    todaySlots(schedule).map((s) => {
                      const now = new Date();
                      const [sh, sm] = s.start.split(':').map(Number);
                      const [eh, em] = s.end.split(':').map(Number);
                      const cur = now.getHours() * 60 + now.getMinutes();
                      const startMin = sh * 60 + sm;
                      const endMin = eh * 60 + em;
                      const isNow = cur >= startMin && cur <= endMin;
                      const isPast = cur > endMin;
                      return (
                        <div key={s.id} className={`slot-card ${isNow ? 'now' : isPast ? 'past' : 'future'}`}>
                          <div className="slot-time">
                            {s.start} - {s.end}
                          </div>
                          <div className="slot-class">{s.classroom}</div>
                          <div className="slot-subject">{s.subject}</div>
                          {isNow && <span className="slot-badge live">🔴 กำลังเรียน</span>}
                          {isPast && <span className="slot-badge done">✓ จบคาบแล้ว</span>}
                          {!isNow && !isPast && <span className="slot-badge upcoming">⏰ กำลังจะเรียน</span>}
                        </div>
                      );
                    })
                  )}
                </div>

                <h3 style={{ marginTop: '2.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span>⚡ ความเคลื่อนไหวนักเรียนล่าสุดในระบบ (Live Student Activity Stream)</span>
                  <button
                    type="button"
                    onClick={() => navigateToTab('scores')}
                    style={{ fontSize: '0.82rem', color: '#B45309', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                  >
                    ดูนักเรียนทั้งหมด ({stats.total} คน) →
                  </button>
                </h3>
                {recentActivitiesAcrossAll.length === 0 ? (
                  <p style={{ color: '#6b7280' }}>ยังไม่มีบันทึกกิจกรรมล่าสุดของนักเรียน</p>
                ) : (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: '0.75rem',
                  }}>
                    {recentActivitiesAcrossAll.map((item, idx) => {
                      const desc = describeActivity(item.activity);
                      return (
                        <div
                          key={`${item.studentId}_${item.activity.timestamp}_${idx}`}
                          onClick={() => {
                            setSelectedStudent(item.studentId);
                            navigateToTab('development');
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '0.75rem 1rem',
                            background: '#f8fafc',
                            borderRadius: 12,
                            border: '1px solid #e2e8f0',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                          title="คลิกเพื่อดูพัฒนาการของนักเรียนคนนี้"
                        >
                          <span style={{ fontSize: '1.4rem' }}>{desc.icon}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontWeight: 700, fontSize: '0.85rem', color: '#0f172a' }}>
                                {item.classroom} เลขที่ {item.studentNumber} {item.studentName}
                              </span>
                              <span style={{ fontSize: '0.72rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                                {getTimeAgo(item.activity.timestamp)}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: '#334155', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                              {desc.text}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {tab === 'world' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <VirtualClassroomManager />
              </motion.div>
            )}

            {/* TAB: ATTENDANCE */}
            {tab === 'attendance' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div className="filter-row">
                  <div className="filter-group">
                    <label>ชั้นเรียน</label>
                    <select value={attendanceClassroom} onChange={(e) => setClassroom(e.target.value)}>
                      {allClassrooms.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="filter-group">
                    <label>วันที่</label>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                  </div>
                  <button className="btn-export" onClick={exportAttendanceCSV}>
                    <Download size={16} /> Export CSV
                  </button>
                </div>

                <div className="attendance-summary">
                  <SummaryPill label="มาเรียน" count={attendance.filter(a => a.status === 'present').length} color="#22c55e" />
                  <SummaryPill label="เรียนเอง (นอกเวลา)" count={attendance.filter(a => a.status === 'self-study').length} color="#3b82f6" />
                  <SummaryPill label="ขาด" count={attendance.filter(a => a.status === 'absent').length} color="#ef4444" />
                </div>

                <div className="att-table-wrap">
                  <table className="att-table">
                    <thead>
                      <tr>
                        <th>เลขที่</th>
                        <th>ชื่อ-นามสกุล</th>
                        <th>สถานะ</th>
                        <th title="กิจกรรมที่ทำในเวลาเรียน">ในเวลา</th>
                        <th title="กิจกรรมที่ทำนอกเวลาเรียน">นอกเวลา</th>
                        <th>เข้าครั้งแรก</th>
                        <th>เข้าครั้งสุดท้าย</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendance.length === 0 ? (
                        <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#6b7280' }}>
                          ไม่มีข้อมูลนักเรียนในห้อง {attendanceClassroom} — รอนักเรียนเข้าระบบก่อน
                        </td></tr>
                      ) : attendance.map((a) => (
                        <tr key={a.studentId}>
                          <td>{a.studentNumber}</td>
                          <td>{a.studentName}</td>
                          <td><StatusChip status={a.status} /></td>
                          <td className="text-center">
                            {a.inClassEvents > 0 ? <span style={{ color: '#22c55e', fontWeight: 700 }}>{a.inClassEvents}</span> : '—'}
                          </td>
                          <td className="text-center">
                            {a.outClassEvents > 0 ? <span style={{ color: '#3b82f6', fontWeight: 700 }}>{a.outClassEvents}</span> : '—'}
                          </td>
                          <td>{fmtTime(a.firstSeen)}</td>
                          <td>{fmtTime(a.lastSeen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* TAB: SCORES */}
            {tab === 'scores' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div className="filter-row">
                  <div className="filter-group">
                    <label>ชั้นเรียน</label>
                    <select value={classroom} onChange={(e) => setClassroom(e.target.value)}>
                      <option value="all">ทุกห้อง</option>
                      {allClassrooms.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="filter-group" style={{ flex: 1 }}>
                    <label><Search size={14} /> ค้นหาชื่อ/เลขที่</label>
                    <input type="text" placeholder="ค้นหา..." value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <button className="btn-export" onClick={exportScoresCSV}>
                    <Download size={16} /> Export CSV
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1.25rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>สถานะการใช้งาน:</span>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('all')}
                    style={{
                      padding: '4px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 999,
                      background: activityFilter === 'all' ? '#B45309' : '#f1f5f9',
                      color: activityFilter === 'all' ? '#fff' : '#475569',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    ทั้งหมด ({baseFilteredStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('activeNow')}
                    style={{
                      padding: '4px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 999,
                      background: activityFilter === 'activeNow' ? '#10b981' : '#ecfdf5',
                      color: activityFilter === 'activeNow' ? '#fff' : '#047857',
                      border: '1px solid #a7f3d0',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    🟢 กำลังออนไลน์ ({countOnline})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('activeToday')}
                    style={{
                      padding: '4px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 999,
                      background: activityFilter === 'activeToday' ? '#f59e0b' : '#fffbeb',
                      color: activityFilter === 'activeToday' ? '#fff' : '#b45309',
                      border: '1px solid #fde68a',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    🟡 ใช้งานวันนี้ ({countToday})
                  </button>
                  <div style={{ flex: 1 }} />
                  <button
                    type="button"
                    onClick={refresh}
                    disabled={loading}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 8,
                      background: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      cursor: 'pointer',
                      fontWeight: 600,
                      color: '#334155',
                    }}
                  >
                    <RefreshCw size={13} className={loading ? 'spin' : ''} /> ดึงข้อมูลสด
                  </button>
                </div>

                <div className="att-table-wrap">
                  <table className="att-table">
                    <thead>
                      <tr>
                        <th>เลขที่</th>
                        <th>ห้อง</th>
                        <th>ชื่อ-นามสกุล</th>
                        <th>สถานะ & กิจกรรมล่าสุด</th>
                        <th>หน่วยที่เริ่ม</th>
                        <th>หน่วยที่จบ</th>
                        <th><FileText size={12}/> สไลด์</th>
                        <th><PlayCircle size={12}/> วิดีโอ</th>
                        <th><Gamepad2 size={12}/> กิจกรรม</th>
                        <th><Award size={12}/> ทำควิซ</th>
                        <th>คะแนนรวม</th>
                        <th>ใช้งานล่าสุด</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStudents.length === 0 ? (
                        <tr><td colSpan={13} style={{ textAlign: 'center', padding: '2rem', color: '#6b7280' }}>
                          ไม่พบข้อมูลนักเรียน
                        </td></tr>
                      ) : filteredStudents.map((s) => {
                        const p = s.progress;
                        const videos = p ? Object.values(p.units || {}).reduce((a, u) => a + (u.videosClicked?.length || 0), 0) : 0;
                        const fun = p ? Object.values(p.units || {}).reduce((a, u) => a + (u.funClicked?.length || 0), 0) : 0;
                        const attempts = p ? Object.values(p.units || {}).reduce((a, u) => a + (u.quizAttempts || 0), 0) : 0;
                        const liveStatus = getStudentLiveStatus(p?.lastActive);
                        const lastAct = p?.activities?.[0];
                        const actDesc = lastAct ? describeActivity(lastAct) : null;
                        return (
                          <tr key={s.id}>
                            <td>{s.studentNumber}</td>
                            <td>{s.classroom}</td>
                            <td>{s.name}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  color: liveStatus.status === 'online' ? '#047857' : liveStatus.status === 'today' ? '#b45309' : '#64748b',
                                  background: liveStatus.status === 'online' ? '#d1fae5' : liveStatus.status === 'today' ? '#fef3c7' : '#f1f5f9',
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  width: 'fit-content',
                                }}>
                                  {liveStatus.label}
                                </span>
                                {actDesc ? (
                                  <span style={{ fontSize: '0.78rem', color: '#1e293b', fontWeight: 500, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={actDesc.text}>
                                    {actDesc.icon} {actDesc.text}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>ยังไม่มีกิจกรรม</span>
                                )}
                              </div>
                            </td>
                            <td className="text-center">{Object.keys(p?.units || {}).length}</td>
                            <td className="text-center" style={{ color: '#22c55e', fontWeight: 700 }}>{p?.unitsCompleted || 0}</td>
                            <td className="text-center">{p?.totalSlidesViewed || 0}</td>
                            <td className="text-center">{videos}</td>
                            <td className="text-center">{fun}</td>
                            <td className="text-center">{attempts}</td>
                            <td className="text-center" style={{ fontWeight: 800, color: '#B45309' }}>{p?.totalPoints || 0}</td>
                            <td style={{ fontSize: '0.78rem' }}>{fmtDateTime(p?.lastActive)}</td>
                            <td>
                              <button className="link-btn" onClick={() => { setSelectedStudent(s.id); setTab('development'); }}>
                                ดูพัฒนาการ →
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* TAB: DEVELOPMENT */}
            {tab === 'development' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div className="filter-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div className="filter-group">
                    <label>ชั้นเรียน</label>
                    <select
                      value={devClassroom}
                      onChange={(e) => {
                        setDevClassroom(e.target.value);
                      }}
                    >
                      <option value="all">ทุกห้อง ({students.length} คน)</option>
                      {allClassrooms.map((c) => {
                        const count = students.filter(s => s.classroom === c).length;
                        return <option key={c} value={c}>{c} ({count} คน)</option>;
                      })}
                    </select>
                  </div>
                  <div className="filter-group" style={{ flex: 1, minWidth: 220 }}>
                    <label>เลือกนักเรียน ({devStudents.length} คน)</label>
                    <select value={selectedStudent || ''} onChange={(e) => setSelectedStudent(e.target.value)}>
                      <option value="">— เลือกนักเรียน —</option>
                      {devStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.classroom} เลขที่ {s.studentNumber} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handlePrevStudent}
                      disabled={currentDevIndex <= 0}
                      title="นักเรียนคนก่อนหน้า"
                      style={{ padding: '0.55rem 0.85rem', fontSize: '0.82rem', fontWeight: 600 }}
                    >
                      ◀ ก่อนหน้า
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleNextStudent}
                      disabled={currentDevIndex < 0 || currentDevIndex >= devStudents.length - 1}
                      title="นักเรียนคนถัดไป"
                      style={{ padding: '0.55rem 0.85rem', fontSize: '0.82rem', fontWeight: 600 }}
                    >
                      ถัดไป ▶
                    </button>
                  </div>
                </div>

                {(() => {
                  const activeStudent = selectedStudent ? students.find((s) => s.id === selectedStudent) : undefined;
                  return activeStudent ? (
                    <StudentDetail student={activeStudent} />
                  ) : (
                    <div className="empty-state-card">
                      <TrendingUp size={48} style={{ color: '#B45309' }} />
                      <h3>เลือกนักเรียนเพื่อดูพัฒนาการ</h3>
                      <p>คุณจะเห็นกราฟคะแนนตามวัน รายการกิจกรรม และความก้าวหน้าทุกหน่วย</p>
                    </div>
                  );
                })()}
              </motion.div>
            )}

            {/* TAB: ROSTER */}
            {tab === 'roster' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>👥 จัดการรายชื่อนักเรียน</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    เพิ่ม/แก้ไข/ลบนักเรียน • ย้ายห้อง • จัดเรียงเลขที่ • Export CSV
                  </p>
                </div>
                <StudentManager />
              </motion.div>
            )}

            {tab === 'external-visitors' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <ExternalVisitorManager />
              </motion.div>
            )}

            {/* TAB: GRADEBOOK */}
            {tab === 'gradebook' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📋 สมุดเก็บคะแนน K/P/A — ปีการศึกษา 2569</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    เลียนแบบไฟล์ "คมด.เก็บคะแนน V.2 2568" — มีรายชื่อจริงจากโรงเรียนบ้านคลองมดแดง พร้อมกรอก K, P, A ต่อตัวชี้วัด
                  </p>
                </div>
                <GradeBook />
              </motion.div>
            )}

            {/* TAB: EXPORT GRADES */}
            {tab === 'export-grades' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <OfficialGradeExportModal
                  isOpen={true}
                  onClose={() => setTab('gradebook')}
                />
              </motion.div>
            )}

            {/* TAB: MEDIA REPORTS (แบบบันทึกข้อมูลการผลิตสื่อการสอน Canva A4) */}
            {tab === 'media-reports' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <MediaReportHub />
              </motion.div>
            )}

            {/* TAB: STUDENT ASSESSMENTS */}
            {tab === 'assessments' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <StudentAssessmentHub />
              </motion.div>
            )}

            {tab === 'exam-results' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <ExamResultsPanel />
              </motion.div>
            )}

            {tab === 'paper-exam' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <PaperExamManager />
              </motion.div>
            )}

            {/* TAB: QUESTION BANK */}
            {tab === 'question-bank' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <QuestionBankManager />
              </motion.div>
            )}

            {/* TAB: SKILL (ทักษะอาชีพ) */}
            {tab === 'skill' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>🎨 เก็บคะแนนวิชาทักษะอาชีพ</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    ทักษะอาชีพ 1–2 (ม.1–ม.2 สอนแบบ IS: การศึกษาค้นคว้าด้วยตนเอง 5 ขั้นตอน &amp; ตลาดนัดอาชีพ) — บันทึกอัตโนมัติลง Firebase และเชื่อมสมุดคะแนน ปพ.5
                  </p>
                </div>
                <SkillGradeTable />
              </motion.div>
            )}

            {/* TAB: BONUS — Quick reward / sticker */}
            {tab === 'bonus' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>🎁 แจกรางวัล / โบนัส</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    คลิกชื่อเด็ก → เลือก preset หรือกำหนดเอง (emoji + เหตุผล + XP) → ส่ง — XP เพิ่มทันทีใน Dashboard เด็ก, sync Firebase ข้ามเครื่อง
                  </p>
                </div>
                <BonusAwarder />
              </motion.div>
            )}

            {/* TAB: QUICK ATTENDANCE — ครูคลิกมา/ขาด/ลา */}
            {tab === 'quick-att' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>✅ เช็คชื่อ Quick (มา / ขาด / ลา)</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    คลิกสถานะหน้าห้องเรียน — เซ็ตทุกคนพร้อมกันได้ — มาเรียน +5 XP, ขาด/ลาไม่มี XP
                  </p>
                </div>
                <QuickAttendance />
              </motion.div>
            )}

            {/* TAB: RESEARCH — สร้างเอกสารงานวิจัย & ว.PA */}
            {tab === 'research' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📄 วิจัยในชั้นเรียน ๕ บท & ข้อตกลงพัฒนางาน ว.PA</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    คำนวณสถิติจริงจากฐานข้อมูลนักเรียน ป.๑ เชื่อมโยงเล่มวิจัย ๕ บท และประเด็นท้าทาย ว.PA (PA ๑/ส) เป็นเรื่องเดียวกัน พร้อมส่งออกไฟล์ Word (.docx) ในคลิกเดียว
                  </p>
                </div>
                <ResearchGenerator />
              </motion.div>
            )}

            {/* TAB: PA PORTFOLIO — แฟ้มผลงาน ว.PA ครูเจมส์ */}
            {tab === 'pa-portfolio' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: '1rem' }}>
                  <div>
                    <h2 style={{ margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Briefcase size={22} style={{ color: '#d97706' }} /> แฟ้มผลงาน ว.PA ครูเจมส์ (Portfolio)
                    </h2>
                    <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                      รายงานผลการพัฒนางานตามข้อตกลง ว.PA รอบ 2569 ฉบับเต็ม (3 ด้าน 15 ตัวชี้วัด + ประเด็นท้าทายทักษะเมาส์ ป.1)
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <a
                      href="/portfolio"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        padding: '8px 14px',
                        background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                        border: 'none',
                        borderRadius: 8,
                        color: '#fff',
                        fontWeight: 700,
                      }}
                    >
                      เปิดพอร์ตในแท็บใหม่ ↗
                    </a>
                    <a
                      href={PA_PORTFOLIO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        background: '#f8fafc',
                        color: '#334155',
                        border: '1px solid #cbd5e1',
                        borderRadius: 8,
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        padding: '8px 14px',
                        textDecoration: 'none',
                      }}
                    >
                      <ExternalLink size={15} /> เว็บภายนอก Vercel ↗
                    </a>
                  </div>
                </div>
                <div style={{ width: '100%', height: '760px', borderRadius: 12, overflow: 'hidden', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(0,0,0,0.06)', background: '#fff' }}>
                  <iframe
                    src={PA_PORTFOLIO_URL}
                    title="แฟ้มผลงาน ว.PA ครูเจมส์"
                    style={{ width: '100%', height: '100%', border: 'none' }}
                    sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
                    loading="lazy"
                  />
                </div>
              </motion.div>
            )}

            {/* TAB: REFLECTIONS — บันทึกสะท้อนคิดของผู้เรียน (GBL) */}
            {tab === 'reflections' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <StudentReflectionJournal />
              </motion.div>
            )}

            {/* TAB: DAILY — คำถามประจำวัน */}
            {tab === 'daily' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>❓ คำถามประจำวัน</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    ครูตั้งคำถาม 1 ข้อต่อวัน — เด็กเห็นบน Dashboard ตอบครั้งเดียว, ถูก +10 XP / ผิด +3 XP
                  </p>
                </div>
                <DailyQuestionEditor />
              </motion.div>
            )}

            {/* TAB: ANNOUNCEMENTS */}
            {tab === 'announcements' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📣 ประกาศข่าวสาร</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    สร้างประกาศแจ้งนักเรียน — แสดงบนหน้าหลักและ Dashboard ของนักเรียน
                  </p>
                </div>
                <AnnouncementManager />
              </motion.div>
            )}

            {/* TAB: CALENDAR */}
            {tab === 'calendar' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📅 ปฏิทินกิจกรรม</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    เพิ่มกำหนดส่งงาน, สอบ, กิจกรรมพิเศษ — แสดงใน Dashboard นักเรียน 14 วันล่วงหน้า
                  </p>
                </div>
                <CalendarManager />
              </motion.div>
            )}

            {/* TAB: HOMEWORK */}
            {tab === 'homework' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📝 ส่งการบ้าน</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    สร้างการบ้านให้นักเรียน • ตรวจงาน • ให้คะแนน + feedback
                  </p>
                </div>
                <HomeworkManager />
              </motion.div>
            )}

            {/* TAB: THEME */}
            {tab === 'theme' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>🎨 ธีม & สำรองข้อมูล</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    เปลี่ยนธีมสี • Dark mode • Backup/Restore ข้อมูลทั้งระบบ • ติดตั้งเป็นแอป PWA
                  </p>
                </div>
                <ThemeCustomizer />
              </motion.div>
            )}

            {/* TAB: AUDIT */}
            {tab === 'audit' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <AuditLogViewer />
              </motion.div>
            )}

            {/* TAB: ERRORS */}
            {tab === 'errors' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h2 style={{ margin: '0 0 0.25rem' }}>🐛 Error Log</h2>
                    <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                      รายการ error ที่เกิดขึ้นในเว็บ (เก็บใน localStorage นี้เท่านั้น สูงสุด 50 รายการ)
                    </p>
                  </div>
                  <button
                    className="btn-secondary"
                    onClick={async () => { if (await appConfirm('ลบ error log ทั้งหมด?')) { clearErrors(); window.location.reload(); } }}
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
                {(() => {
                  const errors = loadErrors();
                  if (errors.length === 0) {
                    return (
                      <div className="empty-state-card">
                        <Bug size={48} color="#22c55e" />
                        <h3>ไม่มี error 🎉</h3>
                        <p>เว็บทำงานปกติดี</p>
                      </div>
                    );
                  }
                  return (
                    <div className="att-table-wrap">
                      <table className="att-table">
                        <thead>
                          <tr>
                            <th>เวลา</th>
                            <th>ประเภท</th>
                            <th>ข้อความ</th>
                            <th>หน้า</th>
                            <th>User</th>
                          </tr>
                        </thead>
                        <tbody>
                          {errors.map((e) => (
                            <tr key={e.id}>
                              <td style={{ fontSize: '0.78rem' }}>{new Date(e.timestamp).toLocaleString('th-TH')}</td>
                              <td><span style={{
                                padding: '2px 8px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700,
                                background: e.type === 'crash' ? '#fee2e2' : '#fef3c7',
                                color: e.type === 'crash' ? '#991b1b' : '#92400e',
                              }}>{e.type}</span></td>
                              <td><strong>{e.message}</strong>{e.stack && <details><summary style={{ cursor: 'pointer', fontSize: '0.78rem', color: '#B45309' }}>stack</summary><pre style={{ fontSize: '0.7rem', overflow: 'auto', maxHeight: 100 }}>{e.stack}</pre></details>}</td>
                              <td style={{ fontSize: '0.78rem', color: '#6b7280' }}>{e.url.replace(window.location.origin, '')}</td>
                              <td style={{ fontSize: '0.78rem' }}>{e.user || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </motion.div>
            )}

            {/* TAB: COURSES */}
            {tab === 'courses' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>📚 จัดการรายวิชาและเนื้อหา</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    สร้างรายวิชา เพิ่มหน่วย แก้ไขเนื้อหา ลิงก์สื่อ และแบบทดสอบ — บันทึกในเครื่องและส่งออก JSON ได้
                  </p>
                </div>
                <CourseBuilder />
              </motion.div>
            )}

            {/* TAB: PRIMARY TECHNOLOGY TEACHING PLANS */}
            {(tab === 'p1-plan' || tab === 'course-plan5') && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <TechnologyPlanHub initialView={tab === 'course-plan5' ? 'primary-outcomes' : 'p1-year'} />
              </motion.div>
            )}

            {/* TAB: PRIMARY TECHNOLOGY TEACHING SCHEDULES */}
            {tab === 'teaching-schedule' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <CoursePlan5 />
              </motion.div>
            )}

            {/* TAB: LOCKS */}
            {tab === 'locks' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <div style={{ marginBottom: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.25rem' }}>🔒 ล็อกเนื้อหา/บทเรียน</h2>
                  <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
                    กำหนดเงื่อนไขการเข้าถึงบทเรียนสำหรับนักเรียน
                  </p>
                </div>
                <LessonLockManager />
              </motion.div>
            )}

            {/* TAB: SLIDES */}
            {tab === 'slides' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <SlideManager />
              </motion.div>
            )}

            {/* TAB: SCHEDULE */}
            {tab === 'schedule' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <ScheduleEditor schedule={schedule} setSchedule={setSchedule} />
              </motion.div>
            )}

            {/* TAB: SITE INFO */}
            {tab === 'site' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="admin2-panel">
                <SiteInfo stats={stats} students={students} />
              </motion.div>
            )}
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
};

// ================= Subcomponents =================

const KPI: React.FC<{ icon: React.ReactNode; color: string; label: string; value: number; sub: string }> = ({ icon, color, label, value, sub }) => (
  <div className="kpi-card">
    <div className="kpi-icon" style={{ background: `${color}20`, color }}>{icon}</div>
    <div className="kpi-info">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value.toLocaleString()}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  </div>
);

const SummaryPill: React.FC<{ label: string; count: number; color: string }> = ({ label, count, color }) => (
  <div className="sum-pill" style={{ borderColor: color }}>
    <span className="sum-count" style={{ color }}>{count}</span>
    <span className="sum-label">{label}</span>
  </div>
);

const statusLabel = (s: AttendanceRecord['status']) => {
  switch (s) {
    case 'present': return 'มาเรียน';
    case 'self-study': return 'เรียนเอง';
    case 'absent': return 'ขาด';
  }
};

const StatusChip: React.FC<{ status: AttendanceRecord['status'] }> = ({ status }) => {
  const map = {
    present: { c: '#22c55e', bg: '#dcfce7', icon: <CheckCircle2 size={14}/> },
    'self-study': { c: '#3b82f6', bg: '#dbeafe', icon: <BookOpen size={14}/> },
    absent: { c: '#ef4444', bg: '#fee2e2', icon: <XCircle size={14}/> },
  };
  const m = map[status];
  return (
    <span className="status-chip" style={{ color: m.c, background: m.bg }}>
      {m.icon} {statusLabel(status)}
    </span>
  );
};

const StudentDetail: React.FC<{ student: StudentRecord }> = ({ student }) => {
  const [actTypeFilter, setActTypeFilter] = useState<'all' | 'slide' | 'fun' | 'quiz' | 'video'>('all');
  const dev = getStudentDevelopment(student);
  const p = student.progress;
  const liveStatus = getStudentLiveStatus(p?.lastActive);
  const srlGoal = getActiveWeeklyGoal(student.id);
  const reflections = loadStudentReflections(student.id);

  const filteredActivities = useMemo(() => {
    const list = p?.activities || [];
    if (actTypeFilter === 'all') return list;
    return list.filter((act) => {
      if (actTypeFilter === 'slide') return act.type === 'slide';
      if (actTypeFilter === 'fun') return act.type === 'fun' || act.type === 'practice';
      if (actTypeFilter === 'quiz') return act.type === 'quiz';
      if (actTypeFilter === 'video') return act.type === 'video';
      return true;
    });
  }, [p?.activities, actTypeFilter]);

  const slideCount = useMemo(() => (p?.activities || []).filter(a => a.type === 'slide').length, [p?.activities]);
  const funCount = useMemo(() => (p?.activities || []).filter(a => a.type === 'fun' || a.type === 'practice').length, [p?.activities]);
  const quizCount = useMemo(() => (p?.activities || []).filter(a => a.type === 'quiz').length, [p?.activities]);
  const videoCount = useMemo(() => (p?.activities || []).filter(a => a.type === 'video').length, [p?.activities]);

  const maxPct = 100;
  const points = (_date: string, pct: number, i: number, total: number) => {
    const x = total > 1 ? (i / (total - 1)) * 100 : 50;
    const y = 100 - (pct / maxPct) * 100;
    return `${x},${y}`;
  };
  const polyline = dev.map((d, i) => points(d.date, d.avgPct, i, dev.length)).join(' ');

  return (
    <div className="student-detail">
      <div className="sd-header" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
        <div className="sd-avatar">{student.name.charAt(0)}</div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0 }}>{student.name}</h2>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: '0.78rem',
              fontWeight: 700,
              color: liveStatus.status === 'online' ? '#047857' : liveStatus.status === 'today' ? '#b45309' : '#64748b',
              background: liveStatus.status === 'online' ? '#d1fae5' : liveStatus.status === 'today' ? '#fef3c7' : '#f1f5f9',
              padding: '3px 10px',
              borderRadius: 999,
            }}>
              {liveStatus.label}
            </span>
          </div>
          <p style={{ margin: '4px 0 0', color: '#475569', fontSize: '0.92rem' }}>
            ชั้น {student.classroom} • เลขที่ {student.studentNumber}
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 4, fontSize: '0.82rem', color: '#64748b' }}>
            <span>🕒 ใช้งานล่าสุด: {fmtDateTime(p?.lastActive)} ({getTimeAgo(p?.lastActive)})</span>
            {srlGoal && (
              <span style={{ color: '#B45309', fontWeight: 600 }}>
                🎯 เป้าหมายสัปดาห์: {srlGoal.goal.title} ({srlGoal.currentCount}/{srlGoal.goal.targetCount} {srlGoal.goal.unit})
              </span>
            )}
            {reflections.length > 0 && (
              <span style={{ color: '#0d9488', fontWeight: 600 }}>
                📖 บันทึกสะท้อนคิด: {reflections.length} รายการ
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="kpi-grid" style={{ marginTop: '1.5rem' }}>
        <KPI icon={<Award />} color="#B45309" label="คะแนนรวม" value={p?.totalPoints || 0} sub="คะแนน" />
        <KPI icon={<FileText />} color="#A16207" label="สไลด์ที่อ่าน" value={p?.totalSlidesViewed || 0} sub="หน้า" />
        <KPI icon={<Gamepad2 />} color="#ec4899" label="กิจกรรม" value={p?.totalActivities || 0} sub="ครั้ง" />
        <KPI icon={<CheckCircle2 />} color="#22c55e" label="หน่วยจบแล้ว" value={p?.unitsCompleted || 0} sub={`จาก ${Object.keys(p?.units || {}).length} หน่วย`} />
      </div>

      <h3 style={{ marginTop: '2rem' }}>📈 กราฟพัฒนาการ (คะแนนเฉลี่ยรายวัน)</h3>
      {dev.length === 0 ? (
        <p style={{ color: '#6b7280' }}>ยังไม่มีข้อมูลการทำแบบทดสอบ</p>
      ) : (
        <div className="dev-chart">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: '100%', height: 200 }}>
            <line x1="0" y1="20" x2="100" y2="20" stroke="#e5e7eb" strokeWidth="0.2" strokeDasharray="0.5"/>
            <line x1="0" y1="50" x2="100" y2="50" stroke="#e5e7eb" strokeWidth="0.2" strokeDasharray="0.5"/>
            <line x1="0" y1="80" x2="100" y2="80" stroke="#e5e7eb" strokeWidth="0.2" strokeDasharray="0.5"/>
            <polyline points={polyline} fill="none" stroke="#B45309" strokeWidth="0.8" />
            {dev.map((d, i) => {
              const x = dev.length > 1 ? (i / (dev.length - 1)) * 100 : 50;
              const y = 100 - (d.avgPct / maxPct) * 100;
              return <circle key={i} cx={x} cy={y} r="1.5" fill="#B45309" />;
            })}
          </svg>
          <div className="dev-x-labels">
            {dev.map((d, i) => (
              <span key={i} style={{ fontSize: '0.7rem' }}>
                {d.date.slice(5)} ({Math.round(d.avgPct)}%)
              </span>
            ))}
          </div>
        </div>
      )}

      <h3 style={{ marginTop: '2rem' }}>🎯 ความก้าวหน้าแต่ละหน่วย</h3>
      <div className="unit-grid">
         {Object.entries(p?.units || {}).map(([k, u]: [string, { completionPct: number; slidesViewed?: number[]; totalSlides?: number; videosClicked?: string[]; funClicked?: string[]; bestQuizScore?: number; bestQuizMax?: number }]) => (
          <div key={k} className="unit-progress-card">
            <h4>{k}</h4>
            <div className="upc-pct">{u.completionPct}%</div>
            <div className="upc-stats">
              <span><FileText size={11}/> {u.slidesViewed?.length || 0}/{u.totalSlides || 0}</span>
              <span><PlayCircle size={11}/> {u.videosClicked?.length || 0}</span>
              <span><Gamepad2 size={11}/> {u.funClicked?.length || 0}</span>
              <span><Award size={11}/> {u.bestQuizScore || 0}/{u.bestQuizMax || 0}</span>
            </div>
          </div>
        ))}
      </div>

      <h3 style={{ marginTop: '2rem' }}>📜 ประวัติการทำแบบทดสอบ</h3>
      {(p?.attempts || []).length === 0 ? <p style={{ color: '#6b7280' }}>ยังไม่มีประวัติ</p> : (
        <div className="att-table-wrap">
          <table className="att-table">
            <thead>
              <tr><th>เวลา</th><th>หน่วย</th><th>คะแนน</th><th>เปอร์เซ็นต์</th></tr>
            </thead>
            <tbody>
              {(p?.attempts || []).slice(0, 30).map((a, i) => (
                <tr key={i}>
                  <td>{fmtDateTime(a.timestamp)}</td>
                  <td>{a.gradeId} หน่วย {a.unitNo}</td>
                  <td>{a.score}/{a.maxScore}</td>
                  <td style={{ color: a.percentage >= 80 ? '#22c55e' : a.percentage >= 50 ? '#f59e0b' : '#ef4444', fontWeight: 700 }}>
                    {a.percentage}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 style={{ marginTop: '2.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span>🕒 ไทม์ไลน์กิจกรรมล่าสุด (Recent Activity Log: นักเรียนทำอะไรไปบ้าง)</span>
        <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 400 }}>แสดงตามลำดับเวลาล่าสุด</span>
      </h3>

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.85rem', alignItems: 'center' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>กรองประเภท:</span>
        <button
          type="button"
          onClick={() => setActTypeFilter('all')}
          style={{
            padding: '3px 10px',
            fontSize: '0.78rem',
            borderRadius: 999,
            background: actTypeFilter === 'all' ? '#B45309' : '#f1f5f9',
            color: actTypeFilter === 'all' ? '#fff' : '#475569',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
          }}
        >
          ทั้งหมด ({(p?.activities || []).length})
        </button>
        <button
          type="button"
          onClick={() => setActTypeFilter('slide')}
          style={{
            padding: '3px 10px',
            fontSize: '0.78rem',
            borderRadius: 999,
            background: actTypeFilter === 'slide' ? '#0284c7' : '#f0f9ff',
            color: actTypeFilter === 'slide' ? '#fff' : '#0369a1',
            border: '1px solid #bae6fd',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          📖 สไลด์ ({slideCount})
        </button>
        <button
          type="button"
          onClick={() => setActTypeFilter('fun')}
          style={{
            padding: '3px 10px',
            fontSize: '0.78rem',
            borderRadius: 999,
            background: actTypeFilter === 'fun' ? '#ec4899' : '#fdf2f8',
            color: actTypeFilter === 'fun' ? '#fff' : '#be185d',
            border: '1px solid #fbcfe8',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          🎮 เกม/กิจกรรม ({funCount})
        </button>
        <button
          type="button"
          onClick={() => setActTypeFilter('quiz')}
          style={{
            padding: '3px 10px',
            fontSize: '0.78rem',
            borderRadius: 999,
            background: actTypeFilter === 'quiz' ? '#ea580c' : '#fff7ed',
            color: actTypeFilter === 'quiz' ? '#fff' : '#c2410c',
            border: '1px solid #fed7aa',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          📝 ข้อสอบ ({quizCount})
        </button>
        <button
          type="button"
          onClick={() => setActTypeFilter('video')}
          style={{
            padding: '3px 10px',
            fontSize: '0.78rem',
            borderRadius: 999,
            background: actTypeFilter === 'video' ? '#A16207' : '#FFF9E6',
            color: actTypeFilter === 'video' ? '#fff' : '#92400E',
            border: '1px solid #FDE68A',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          🎬 วิดีโอ ({videoCount})
        </button>
      </div>

      {filteredActivities.length === 0 ? (
        <p style={{ color: '#6b7280', fontSize: '0.88rem' }}>ไม่มีประวัติกิจกรรมในหมวดหมู่นี้</p>
      ) : (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: '1rem',
          maxHeight: 380,
          overflowY: 'auto',
        }}>
          {filteredActivities.slice(0, 30).map((act, i) => {
            const desc = describeActivity(act);
            return (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  background: 'white',
                  padding: '9px 14px',
                  borderRadius: 10,
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                }}
              >
                <span style={{ fontSize: '1.3rem' }}>{desc.icon}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', color: '#1e293b' }}>
                    {desc.text}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                    {fmtDateTime(act.timestamp)} • ({getTimeAgo(act.timestamp)})
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const HourMinutePicker: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [h, m] = (value || '08:00').split(':');
  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutes = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
  
  return (
    <div style={{ display: 'flex', gap: '4px', alignItems: 'center', justifyContent: 'center' }}>
      <select 
        value={h || '08'} 
        onChange={(e) => onChange(`${e.target.value}:${m || '00'}`)} 
        style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #d1d5db', background: 'white', fontSize: '0.88rem', width: '60px', textAlign: 'center' }}
      >
        {hours.map(hr => <option key={hr} value={hr}>{hr}</option>)}
      </select>
      <span style={{ fontWeight: 'bold' }}>:</span>
      <select 
        value={m || '00'} 
        onChange={(e) => onChange(`${h || '08'}:${e.target.value}`)} 
        style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #d1d5db', background: 'white', fontSize: '0.88rem', width: '60px', textAlign: 'center' }}
      >
        {minutes.map(mn => <option key={mn} value={mn}>{mn}</option>)}
      </select>
    </div>
  );
};

const ScheduleEditor: React.FC<{ schedule: ClassSlot[]; setSchedule: (s: ClassSlot[]) => void }> = ({ schedule, setSchedule }) => {
  const [draft, setDraft] = useState<ClassSlot[]>(schedule);

  useEffect(() => {
    const timer = window.setTimeout(() => setDraft(schedule), 0);
    return () => window.clearTimeout(timer);
  }, [schedule]);

  const update = (id: string, patch: Partial<ClassSlot>) => {
    setDraft(draft.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };
  const add = () => {
    setDraft([
      ...draft,
      { id: `s${Date.now()}`, classroom: 'ป.1', day: 1, start: '08:30', end: '09:30', subject: 'เทคโนโลยี' },
    ]);
  };
  const remove = (id: string) => setDraft(draft.filter((s) => s.id !== id));
  const persist = async () => {
    saveSchedule(draft);
    const result = await syncScheduleToFirebase(draft);
    if (!result.ok) {
      appAlert(`บันทึกในเครื่องแล้ว แต่ยังไม่ขึ้น Firebase\n\nสาเหตุ: ${result.error || 'ไม่ทราบสาเหตุ'}`);
      return;
    }
    setSchedule(draft);
    appAlert('บันทึกตารางสอนลง Firebase แล้ว ✓');
  };
  const reset = () => {
    setDraft(defaultSchedule);
  };

  return (
    <div>
      <div className="filter-row">
        <button className="btn-secondary" onClick={add}><Plus size={16}/> เพิ่มคาบ</button>
        <button className="btn-secondary" onClick={reset}><RefreshCw size={16}/> รีเซ็ตเป็นค่าเริ่มต้น</button>
        <div style={{ flex: 1 }} />
        <button className="btn-export" onClick={persist}><Save size={16}/> บันทึก</button>
      </div>

      <div className="att-table-wrap">
        <table className="att-table">
          <thead>
            <tr>
              <th>ห้อง</th>
              <th>วัน</th>
              <th style={{ textAlign: 'center' }}>เริ่ม</th>
              <th style={{ textAlign: 'center' }}>สิ้นสุด</th>
              <th>วิชา</th>
              <th style={{ textAlign: 'center' }} title="ติ๊กถ้าเป็นคาบ CS ที่นับ A score">นับเกรด</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {draft.map((s) => (
              <tr key={s.id}>
                <td>
                  <select value={s.classroom} onChange={(e) => update(s.id, { classroom: e.target.value })}>
                    {['ป.1','ป.2','ป.3','ป.4','ป.5','ป.6','ม.1','ม.2','ม.3'].map((c) => <option key={c}>{c}</option>)}
                  </select>
                </td>
                <td>
                  <select value={s.day} onChange={(e) => update(s.id, { day: parseInt(e.target.value) })}>
                    {dayNames.map((n, i) => <option key={i} value={i}>{n}</option>)}
                  </select>
                </td>
                <td><HourMinutePicker value={s.start} onChange={(val) => update(s.id, { start: val })} /></td>
                <td><HourMinutePicker value={s.end} onChange={(val) => update(s.id, { end: val })} /></td>
                <td><input type="text" value={s.subject || ''} onChange={(e) => update(s.id, { subject: e.target.value })} /></td>
                <td style={{ textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={!s.excludeFromGrading}
                    onChange={(e) => update(s.id, { excludeFromGrading: !e.target.checked })}
                    title="ติ๊ก = เป็นคาบ CS ที่นับ A score / ไม่ติ๊ก = แสดงเฉยๆ ไม่ผูกเกรด"
                  />
                </td>
                <td>
                  <button className="link-btn danger" onClick={() => remove(s.id)}>
                    <Trash2 size={14}/>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: '2rem' }}>👁️ ตารางสอนแบบ Grid</h3>
      <div className="schedule-grid">
        <div className="sg-cell sg-head">เวลา</div>
        {[1,2,3,4,5].map((d) => <div key={d} className="sg-cell sg-head">{dayNamesShort[d]}</div>)}
        {['08:30','09:20','10:10','11:00','13:00','13:50','14:40'].map((t, idx) => (
          <React.Fragment key={t}>
            <div className="sg-cell sg-time">คาบ {idx + 1} ({t})</div>
            {[1,2,3,4,5].map((d) => {
              const slot = draft.find((s) => s.day === d && s.start === t);
              return (
                <div key={d} className="sg-cell">
                  {slot ? (
                    <div className="sg-block">
                      <strong>{slot.subject || 'เทคโนโลยี'} ({slot.classroom})</strong>
                      <small>{slot.start}-{slot.end}</small>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

const SiteInfo: React.FC<{ stats: ReturnType<typeof getSiteStats>; students: StudentRecord[] }> = ({ stats }) => {
  const fbConfigured = !!import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const toast = useToast();

  const handleBackup = () => {
    try {
      const backup: Record<string, string> = {};
      let keysFound = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('krujames_')) {
          const val = localStorage.getItem(key);
          if (val !== null) {
            backup[key] = val;
            keysFound++;
          }
        }
      }
      if (keysFound === 0) {
        toast.show('ไม่พบข้อมูลสำหรับระบบ KruJames ในเครื่องนี้', 'info');
        return;
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `krujames_backup_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.show(`ส่งออกข้อมูลสำรองเรียบร้อยแล้ว (${keysFound} รายการ) ✓`, 'success');
    } catch (e) {
      console.warn(e);
      toast.show('เกิดข้อผิดพลาดในการสร้างไฟล์สำรอง', 'error');
    }
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const data = JSON.parse(text);
        if (typeof data !== 'object' || data === null) {
          throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
        }
        const keys = Object.keys(data);
        const validKeys = keys.filter((k) => k.startsWith('krujames_'));
        if (validKeys.length === 0) {
          toast.show('ไม่พบข้อมูลสำหรับระบบ KruJames ในไฟล์นี้', 'error');
          return;
        }
        if (
          await appConfirm(
            `ต้องการกู้คืนข้อมูลจำนวน ${validKeys.length} รายการจากไฟล์สำรองใช่ไหม? \n\n⚠️ คำเตือน: ข้อมูลเดิมในระบบบนเครื่องนี้จะถูกเขียนทับด้วยข้อมูลในไฟล์สำรอง`
          )
        ) {
          validKeys.forEach((k) => {
            localStorage.setItem(k, data[k]);
          });
          toast.show('กู้คืนข้อมูลระบบเสร็จสิ้น! กำลังโหลดหน้าเว็บใหม่เพื่อความถูกต้อง...', 'success');
          setTimeout(() => {
            window.location.reload();
          }, 1500);
        }
      } catch (e) {
        console.warn(e);
        toast.show('อ่านไฟล์สำรองล้มเหลว กรุณาตรวจสอบความถูกต้องของไฟล์ JSON', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Database Cleaner handlers
  const clearLocalProgressCache = async () => {
    if (!await appConfirm('ล้างแคชความก้าวหน้าในเบราว์เซอร์เครื่องนี้เท่านั้น?\n\nข้อมูลจริงบน Firebase จะยังอยู่ครบ และโหลดกลับมาใหม่ได้เมื่อรีเฟรช')) return;
    const { clearProgressCache } = await import('../services/progressService');
    let count = 0;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('krujames_progress_')) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => {
      localStorage.removeItem(k);
      count += 1;
    });
    clearProgressCache();
    toast.show(`ล้างแคชความก้าวหน้าในเบราว์เซอร์นี้แล้ว (${count} รายการ — ข้อมูลบน Firebase ยังอยู่ครบ)`, 'success');
  };

  const clearCloudStudentProgress = async () => {
    if (!await appConfirm('🚨 คำเตือนขั้นสูง (ลบฐานข้อมูลกลาง Firebase):\nยืนยันที่จะลบเอกสารความก้าวหน้า (progress) ของนักเรียนทุกคนบน Firebase ถาวรใช่ไหม?\n\nการลบนี้มีผลกับทุกเครื่องทันที (ไม่ใช่แค่เบราว์เซอร์นี้)')) return;
    const confirmWord = await appPrompt('พิมพ์คำว่า DELETE เพื่อยืนยันการลบข้อมูล progress บน Firebase ทั้งหมด');
    if (confirmWord?.trim() !== 'DELETE') {
      toast.show('ยกเลิกการลบข้อมูลบน Firebase แล้ว', 'info');
      return;
    }
    const { db } = await import('../services/firebase');
    const { collection, getDocs, writeBatch } = await import('firebase/firestore');
    const { clearProgressCache } = await import('../services/progressService');
    let count = 0;
    try {
      const snap = await getDocs(collection(db, 'progress'));
      const docs = snap.docs;
      const BATCH_LIMIT = 400;
      for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.delete(d.ref));
        await batch.commit();
        count += Math.min(BATCH_LIMIT, docs.length - i);
      }
      clearProgressCache();
      toast.show(`ลบข้อมูลความก้าวหน้าบน Firebase ถาวรแล้ว (${count} รายการ)`, 'success');
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      toast.show(`ลบบน Firebase ไม่สำเร็จ (ลบไปแล้ว ${count} รายการ): ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const clearGradebook = async () => {
    if (await appConfirm('⚠️ ยืนยันที่จะล้างสมุดเก็บคะแนน K/P/A ทั้งหมดใช่ไหม?\n\nการดำเนินการนี้จะลบข้อมูลการเก็บคะแนนตัวชี้วัด K, P, A ทุกชั้นเรียนที่คุณครูได้บันทึกไว้ในเครื่องนี้')) {
      let count = 0;
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('krujames_grades_v1_')) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(k => {
        localStorage.removeItem(k);
        count++;
      });
      toast.show(`ล้างคะแนน K/P/A ในสมุดเก็บคะแนนเรียบร้อยแล้ว (${count} รายการ)`, 'success');
      setTimeout(() => window.location.reload(), 1500);
    }
  };

  const clearRosters = async () => {
    if (await appConfirm('⚠️ ยืนยันที่จะรีเซ็ตรายชื่อนักเรียนกลับเป็นค่าเริ่มต้นใช่ไหม?\n\nการดำเนินการนี้จะลบรายชื่อนักเรียนที่ครูเพิ่มหรือแก้ไข และเปลี่ยนกลับไปใช้รายชื่อนักเรียนเริ่มต้นของโรงเรียนบ้านคลองมดแดง ปีการศึกษา 2569')) {
      localStorage.removeItem('krujames_roster_overrides_v1');
      toast.show('รีเซ็ตรายชื่อนักเรียนกลับเป็นค่าเริ่มต้นเรียบร้อยแล้ว', 'success');
      setTimeout(() => window.location.reload(), 1500);
    }
  };

  const clearAnnouncementsAndEvents = async () => {
    if (await appConfirm('⚠️ ยืนยันที่จะลบประกาศและปฏิทินกิจกรรมทั้งหมดใช่ไหม?\n\nการดำเนินการนี้จะลบประกาศด่วนและกิจกรรม/วันสอบทั้งหมดในระบบ')) {
      localStorage.removeItem('krujames_announcements_v1');
      localStorage.removeItem('krujames_calendar_v1');
      localStorage.removeItem('krujames_calendar_events_v1');
      toast.show('ลบประกาศและกิจกรรมเรียบร้อยแล้ว', 'success');
      setTimeout(() => window.location.reload(), 1500);
    }
  };

  const resetScheduleData = async () => {
    if (await appConfirm('⚠️ ยืนยันที่จะรีเซ็ตตารางสอนใช่ไหม?\n\nการดำเนินการนี้จะรีเซ็ตตารางคาบเรียนวิชาเทคโนโลยีกลับเป็นตารางเริ่มต้น')) {
      saveSchedule(defaultSchedule);
      const result = await syncScheduleToFirebase(defaultSchedule);
      toast.show(
        result.ok
          ? 'รีเซ็ตตารางสอนและบันทึก Firebase แล้ว'
          : `รีเซ็ตในเครื่องแล้ว แต่ยังไม่ขึ้น Firebase: ${result.error || 'ไม่ทราบสาเหตุ'}`,
        result.ok ? 'success' : 'error'
      );
      setTimeout(() => window.location.reload(), 1500);
    }
  };

  const factoryResetAll = async () => {
    if (await appConfirm('🚨🚨 คำเตือนขั้นสูงสุด: ยืนยันที่จะรีเซ็ตระบบทั้งหมดเป็นค่าเริ่มต้นจากโรงงาน (Factory Reset) ใช่ไหม?\n\nการดำเนินการนี้จะลบข้อมูล "ทุกอย่าง" รวมถึงบัญชีนักเรียน ความก้าวหน้า คะแนนเช็คชื่อ คะแนน K/P/A ตารางสอน และประกาศข่าวสาร (ยกเว้นรหัสผ่าน Admin)\n\nระบบจะล้างข้อมูลและพาท่านกลับสู่หน้าแรก')) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('krujames_') || key === 'current_student' || key === 'current_partner')) {
          if (key !== 'krujames_admin_session_v1') {
            keysToRemove.push(key);
          }
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
      toast.show('รีเซ็ตระบบทั้งหมดเรียบร้อยแล้ว! กำลังโหลดหน้าเว็บใหม่...', 'success');
      setTimeout(() => {
        window.location.href = '/';
      }, 1500);
    }
  };

  return (
    <div className="site-info">
      <div className="kpi-grid">
        <KPI icon={<Users />} color="#B45309" label="จำนวนผู้ใช้รวม" value={stats.total} sub="คน (จาก localStorage + Firebase)" />
        <KPI icon={<BarChart3 />} color="#22c55e" label="คะแนนสะสมในระบบ" value={stats.totalPoints} sub="คะแนนทั้งหมด" />
      </div>

      <h3 style={{ marginTop: '2rem' }}>🔗 สถานะการเชื่อมต่อระบบ</h3>
      <div className="status-list" style={{ marginBottom: '2rem' }}>
        <div className="status-item">
          <span className={`status-dot ${fbConfigured ? 'green' : 'orange'}`}></span>
          <strong>Firebase Firestore:</strong> {fbConfigured ? '✓ เชื่อมต่อแล้ว (sync ข้ามอุปกรณ์)' : '⚠ ยังไม่ได้ตั้งค่า — ใช้ localStorage อย่างเดียว'}
        </div>
        <div className="status-item">
          <span className="status-dot green"></span>
          <strong>localStorage:</strong> ✓ พร้อมใช้งาน (บันทึกใน browser ของคุณ)
        </div>
        <div className="status-item">
          <span className="status-dot green"></span>
          <strong>ระบบติดตามความก้าวหน้า:</strong> ✓ ทำงานเรียลไทม์
        </div>
      </div>

      <h3 style={{ marginTop: '2rem' }}>🔑 รหัสเข้าระบบ (Access Code)</h3>
      <AccessCodeEditor />

      <h3 style={{ marginTop: '2rem' }}>💾 สำรองข้อมูลและกู้คืนระบบ (Backup & Restore)</h3>
      <p style={{ fontSize: '0.85rem', color: '#6b7280', marginBottom: '1rem' }}>
        คุณสามารถดาวน์โหลดข้อมูลทั้งหมดในระบบ (คะแนนนักเรียน, การเช็คชื่อ, ตารางสอน, กิจกรรม) เก็บไว้เป็นไฟล์สำรอง และนำกลับมากู้คืนได้ทุกเมื่อเพื่อป้องกันข้อมูลสูญหาย
      </p>
      <div className="status-list" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', background: 'rgba(245, 158, 11, 0.05)', padding: '1.5rem', borderRadius: '12px', border: '1px solid rgba(245, 158, 11, 0.15)', marginBottom: '2rem' }}>
        <button className="btn-export" onClick={handleBackup} style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '0.75rem 1.25rem', borderRadius: '10px' }}>
          <Download size={16} /> ส่งออกข้อมูลสำรอง (Backup JSON)
        </button>
        <div style={{ display: 'inline-flex', alignItems: 'center', position: 'relative' }}>
          <label htmlFor="restore-upload" className="btn-secondary" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '0.75rem 1.25rem', borderRadius: '10px', background: 'white', border: '1px solid #e5e7eb', cursor: 'pointer', fontWeight: 600 }}>
            📥 นำเข้าเพื่อกู้คืน (Restore JSON)
          </label>
          <input
            id="restore-upload"
            type="file"
            accept=".json"
            onChange={handleRestore}
            style={{ display: 'none' }}
          />
        </div>
      </div>

      <h3 style={{ marginTop: '2rem' }}>🧹 จัดการและล้างข้อมูลระบบ (Database Management & Cleaner)</h3>
      <p style={{ fontSize: '0.85rem', color: '#ef4444', marginBottom: '1rem', fontWeight: 600 }}>
        ⚠️ คำเตือน: ปุ่มสีอ่อนจะล้างเฉพาะแคชในเบราว์เซอร์นี้ ส่วนปุ่มลบข้อมูลบน Firebase (ป้ายสีแดงเข้ม) จะลบข้อมูลจริงบนคลาวด์ถาวรทุกเครื่อง กรุณาส่งออกไฟล์สำรองก่อนเสมอ
      </p>
      <div className="database-cleaner-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
        
        {/* Card 1A: Clear Local Cache Only */}
        <div style={{ background: '#fff', border: '1px solid #fde68a', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(245, 158, 11, 0.05)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#b45309', display: 'flex', alignItems: 'center', gap: '6px' }}><Activity size={18} /> ล้างแคชความก้าวหน้าในเบราว์เซอร์นี้</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280', lineHeight: 1.4 }}>ล้างเฉพาะแคชในเครื่องนี้เพื่อให้ดึงข้อมูลใหม่จากคลาวด์ (ปลอดภัย: ไม่ลบข้อมูลจริงบน Firebase)</p>
          </div>
          <button className="btn-secondary" onClick={clearLocalProgressCache} style={{ color: '#b45309', border: '1px solid #fcd34d', background: '#fffbeb', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            ล้างแคชในเบราว์เซอร์นี้
          </button>
        </div>

        {/* Card 1B: Destructive Cloud Firestore Delete */}
        <div style={{ background: '#fff', border: '2px solid #ef4444', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.08)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '6px' }}><Activity size={18} /> ลบความก้าวหน้าบน Firebase ถาวร (ทุกเครื่อง)</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#7f1d1d', lineHeight: 1.4 }}>ลบเอกสาร progress ของนักเรียนทุกคนบนฐานข้อมูลกลาง Firebase ถาวร (มีผลกับทุกเครื่อง ต้องพิมพ์ยืนยัน DELETE)</p>
          </div>
          <button className="btn-secondary" onClick={clearCloudStudentProgress} style={{ color: '#ffffff', border: '1px solid #b91c1c', background: '#dc2626', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            ลบข้อมูลบน Firebase ถาวร
          </button>
        </div>

        {/* Card 2: Clear Gradebook */}
        <div style={{ background: '#fff', border: '1px solid #fee2e2', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.03)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '6px' }}><Award size={18} /> ล้างคะแนนสมุดเก็บคะแนน K/P/A</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280', lineHeight: 1.4 }}>ลบตารางคะแนนเก็บของครูที่บันทึกไว้ในสมุดเก็บคะแนน K/P/A ของทุกห้องเรียนและทุกวิชาที่ถูกบันทึกในเครื่องนี้</p>
          </div>
          <button className="btn-secondary" onClick={clearGradebook} style={{ color: '#ef4444', border: '1px solid #fecaca', background: '#fef2f2', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            ล้างตารางเก็บคะแนน
          </button>
        </div>

        {/* Card 3: Reset Rosters */}
        <div style={{ background: '#fff', border: '1px solid #fee2e2', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.03)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#dc2626', display: 'flex', alignItems: 'center', gap: '6px' }}><Users size={18} /> รีเซ็ตรายชื่อนักเรียนเริ่มต้น</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280', lineHeight: 1.4 }}>ลบข้อมูลการแก้ไขรายชื่อนักเรียน (การเพิ่ม, แก้ไขชื่อ, สลับเลขที่, ย้ายห้อง) และเปลี่ยนกลับไปใช้รายชื่อนักเรียนดั้งเดิมจากโรงเรียน</p>
          </div>
          <button className="btn-secondary" onClick={clearRosters} style={{ color: '#dc2626', border: '1px solid #fecaca', background: '#fef2f2', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            รีเซ็ตรายชื่อเริ่มต้น
          </button>
        </div>

        {/* Card 4: Clear announcements/calendar */}
        <div style={{ background: '#fff', border: '1px solid #fee2e2', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.03)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '6px' }}><Megaphone size={18} /> ล้างประกาศและกิจกรรมปฏิทิน</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280', lineHeight: 1.4 }}>ลบข้อมูลบอร์ดประกาศข่าวสารด่วนของระบบ และการบ้าน/ปฏิทินวันสอบที่คุณครูได้สร้างปักหมุดไว้สำหรับนักเรียนทั้งหมด</p>
          </div>
          <button className="btn-secondary" onClick={clearAnnouncementsAndEvents} style={{ color: '#ef4444', border: '1px solid #fecaca', background: '#fef2f2', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            ลบประกาศ & กิจกรรม
          </button>
        </div>

        {/* Card 5: Reset Schedule */}
        <div style={{ background: '#fff', border: '1px solid #fee2e2', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.03)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '6px' }}><Clock size={18} /> รีเซ็ตตารางสอนเริ่มต้น</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280', lineHeight: 1.4 }}>ลบข้อมูลตารางเวลาเรียนเทคโนโลยีที่คุณครูได้ปรับเปลี่ยน และกลับไปใช้ค่าเริ่มต้นของตารางการสอนดั้งเดิม</p>
          </div>
          <button className="btn-secondary" onClick={resetScheduleData} style={{ color: '#ef4444', border: '1px solid #fecaca', background: '#fef2f2', marginTop: '1.25rem', width: '100%', fontWeight: 700 }}>
            รีเซ็ตตารางสอน
          </button>
        </div>

        {/* Card 6: FACTORY RESET ALL */}
        <div style={{ background: 'linear-gradient(135deg, #fff5f5 0%, #fee2e2 100%)', border: '2px dashed #f87171', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(220, 38, 38, 0.08)' }}>
          <div>
            <h4 style={{ margin: '0 0 0.5rem', color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800 }}><Trash2 size={18} /> ล้างข้อมูลทั้งหมด (Factory Reset)</h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#991b1b', lineHeight: 1.4 }}>ล้างฐานข้อมูล "ทุกอย่าง" ในเบราว์เซอร์นี้ (คะแนนนักเรียน, การเช็คชื่อ, คะแนนสมุด K/P/A, ตารางเรียน, ประกาศ และรายชื่อที่ปรับแต่ง) กลับสู่สภาพเริ่มต้นเพิ่งติดตั้งเว็บไซต์</p>
          </div>
          <button className="btn-export" onClick={factoryResetAll} style={{ background: 'linear-gradient(135deg, #ef4444, #dc2626)', border: 0, color: 'white', marginTop: '1.25rem', width: '100%', fontWeight: 800, padding: '0.75rem' }}>
            🚨🚨 รีเซ็ตระบบทั้งหมด 🚨🚨
          </button>
        </div>
      </div>

      <h3 style={{ marginTop: '2rem' }}>📚 เนื้อหาในเว็บการสอน</h3>
      <div className="content-summary">
        <div className="cs-card">
          <BookOpen size={32} style={{ color: '#B45309' }} />
          <h4>คอร์สเรียน</h4>
          <p><strong>10 ระดับชั้น</strong> ป.1 - ม.3 + AI 3 คอร์ส</p>
        </div>
        <div className="cs-card">
          <FileText size={32} style={{ color: '#A16207' }} />
          <h4>สไลด์การสอน</h4>
          <p>มากกว่า <strong>500+ สไลด์</strong> เรียบเรียงใหม่ตามตัวชี้วัด</p>
        </div>
        <div className="cs-card">
          <Award size={32} style={{ color: '#B45309' }} />
          <h4>แบบทดสอบ</h4>
          <p><strong>200+ ข้อ</strong> พร้อมเฉลย</p>
        </div>
        <div className="cs-card">
          <Gamepad2 size={32} style={{ color: '#ec4899' }} />
          <h4>กิจกรรม no-login</h4>
          <p>Teachable Machine, Quick Draw, Code.org และอีกมาก</p>
        </div>
      </div>

      <h3 style={{ marginTop: '2rem' }}>ℹ️ ข้อมูลเว็บไซต์</h3>
      <table className="info-table">
        <tbody>
          <tr><td>ชื่อเว็บ</td><td><strong>Kru James Soncom — ห้องเรียนเทคโนโลยี</strong></td></tr>
          <tr><td>เป้าหมาย</td><td>ป.1 - ม.3 (วิทยาการคำนวณ + การออกแบบเทคโนโลยี + AI)</td></tr>
          <tr><td>เทคโนโลยี</td><td>React 18 + TypeScript + Vite + Framer Motion</td></tr>
          <tr><td>ฐานข้อมูล</td><td>{fbConfigured ? 'Firebase Firestore + localStorage' : 'localStorage (offline-first)'}</td></tr>
          <tr><td>การติดตาม</td><td>สไลด์ • วิดีโอ • เกม • บทความ • แบบทดสอบ (เรียลไทม์)</td></tr>
          <tr><td>นักเรียนในระบบ</td><td>{stats.total} คน • Active 7 วัน {stats.activeWeek} คน</td></tr>
        </tbody>
      </table>
    </div>
  );
};

// ================= Access Code Editor =================
const AccessCodeEditor: React.FC = () => {
  const toast = useToast();
  const [code, setCode] = useState<string>('');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const init = async () => {
      const { loadSiteSettings, fetchSiteSettingsFromFirebase } = await import('../services/siteSettingsService');
      const remote = await fetchSiteSettingsFromFirebase();
      const s = remote || loadSiteSettings();
      setCode(s.accessCode);
      setLoaded(true);
    };
    void init();
  }, []);

  const handleSave = async () => {
    if (!code.trim()) { toast.show('รหัสว่างไม่ได้', 'error'); return; }
    setSaving(true);
    const { saveSiteSettings } = await import('../services/siteSettingsService');
    const result = await saveSiteSettings({ accessCode: code.trim() });
    setSaving(false);
    if (result.ok) {
      toast.show(`บันทึกรหัสใหม่ "${code.trim()}" ลง Firebase แล้ว ✓ — นักเรียนต้องใช้รหัสนี้เข้าระบบในครั้งถัดไป`, 'success');
    } else {
      toast.show(`บันทึกไม่สำเร็จ: ${result.error || 'ไม่ทราบสาเหตุ'}`, 'error');
    }
  };

  return (
    <div style={{
      background: 'rgba(245, 158, 11, 0.05)', padding: '1.25rem',
      borderRadius: 12, border: '1px solid rgba(245, 158, 11, 0.15)',
      marginBottom: '2rem',
    }}>
      <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '0 0 12px' }}>
        นักเรียนต้องใส่รหัสนี้ก่อนเข้าใช้งานเว็บ ครูเปลี่ยนได้ทุกเมื่อ — เปลี่ยนแล้ว sync Firebase ไปทุกเครื่อง
        (เครื่องที่ login อยู่แล้วยังเข้าใช้ต่อได้จนกว่าจะปิด browser)
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={!loaded || saving}
          placeholder="รหัสเข้าระบบ"
          spellCheck={false}
          style={{
            flex: 1, minWidth: 200, padding: '10px 14px',
            fontSize: '1.1rem', letterSpacing: '0.2rem',
            border: '2px solid #d1d5db', borderRadius: 10,
            fontFamily: 'inherit', textTransform: 'lowercase',
          }}
        />
        <button
          className="btn-primary"
          onClick={handleSave}
          disabled={!loaded || saving}
          style={{ padding: '10px 24px' }}
        >
          {saving ? 'กำลังบันทึก...' : 'บันทึกรหัสใหม่'}
        </button>
      </div>
      <p style={{ fontSize: '0.78rem', color: '#9ca3af', margin: '8px 0 0' }}>
        💡 รหัสกัน case แล้ว (ajj = AJJ = Ajj). หลีกเลี่ยงเว้นวรรค
      </p>
    </div>
  );
};

// ================= helpers =================
const download = (text: string, filename: string) => {
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

// Wrap with login gate
const AdminDashboard: React.FC = () => (
  <AdminGate>
    <AdminDashboardInner />
  </AdminGate>
);

export default AdminDashboard;
