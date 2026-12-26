/* eslint-disable react-refresh/only-export-components */
import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ChevronRight,
  Play,
  BookOpen,
  BarChart3,
  ShieldCheck,
  Heart,
  Users,
  Target,
  Zap,
  Globe,
  Gamepad2,
  ClipboardCheck,
  Box,
  Radio,
  GraduationCap,
  Calendar,
  CheckCircle2,
  Presentation,
  Award,
} from 'lucide-react';
import LeaderboardSection from '../components/LeaderboardSection';
import AnnouncementBanner from '../components/AnnouncementBanner';
import { useAuth } from '../context/AuthContext';
import { isAdminPortalUser, isScoreEligibleUser } from '../services/userAccessService';
import { getStudentWorkStatusOverview } from '../services/homeworkService';
import { getWorksheetTemplatesForClassroom } from '../data/interactiveWorksheetTemplates';
import { getSummary } from '../services/progressService';
import { findGrade } from '../data/curriculum';
import { dayNames, loadSchedule, minutesOf, type ClassSlot } from '../data/schedule';
import { gamesCatalog, getGameTrack } from '../data/gamesCatalog';
import './Home.css';

/** คำนวณคาบถัดไปโดยไม่เลือกคาบของวันนี้ที่จบเวลาเรียนไปแล้ว */
export const findNextScheduleSlot = (
  slots: ClassSlot[],
  now: Date = new Date(),
): { activeSlot: ClassSlot | null; nextSlot: ClassSlot | null } => {
  const todayDay = now.getDay();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const activeSlot =
    slots.find((s) => s.day === todayDay && nowMin >= minutesOf(s.start) && nowMin < minutesOf(s.end)) || null;
  if (activeSlot) return { activeSlot, nextSlot: activeSlot };

  const upcomingToday = slots
    .filter((s) => s.day === todayDay && minutesOf(s.start) > nowMin)
    .sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  if (upcomingToday.length > 0) return { activeSlot: null, nextSlot: upcomingToday[0] };

  const nextDays = [...slots].sort((a, b) => {
    const dayOffset = (s: ClassSlot) => {
      const diff = (s.day - todayDay + 7) % 7;
      // ถ้าเป็นวันเดียวกันแต่จบคาบไปแล้ว ให้เลื่อนไปสัปดาห์หน้า (7 วัน)
      return diff === 0 ? 7 : diff;
    };
    const dDiff = dayOffset(a) - dayOffset(b);
    return dDiff !== 0 ? dDiff : minutesOf(a.start) - minutesOf(b.start);
  });

  return { activeSlot: null, nextSlot: nextDays[0] || null };
};

const TOTAL_GAMES_COUNT = gamesCatalog.length;
const CURRICULUM_GAMES_COUNT = gamesCatalog.filter((g) => getGameTrack(g.id) === 'curriculum').length;
const ARCADE_GAMES_COUNT = gamesCatalog.filter((g) => getGameTrack(g.id) === 'arcade').length;

const Home: React.FC = () => {
  const navigate = useNavigate();
  const { user, partner } = useAuth();
  const scoreEligible = isScoreEligibleUser(user);
  const adminUser = isAdminPortalUser(user);

  const studentWorkspace = useMemo(() => {
    if (!scoreEligible || !user) return null;
    try {
      const overview = getStudentWorkStatusOverview(
        user.classroom,
        user.id,
        Number(user.studentNumber) || 1,
        user.name,
      );
      const templates = getWorksheetTemplatesForClassroom(user.classroom);
      // แสดงเฉพาะใบงานที่ครูมอบหมายให้ห้องนี้แล้ว เพื่อไม่ให้เด็กกดไปแล้วโดนบล็อก
      const assignedTemplateById = new Map<string, string>();
      overview.tasks.forEach((task) => {
        const tplId = task.assignment.interactiveWorksheet?.templateId;
        if (tplId) assignedTemplateById.set(tplId, task.assignment.id);
      });
      const assignedTemplates = templates
        .filter((tpl) => assignedTemplateById.has(tpl.id))
        .map((tpl) => ({ tpl, assignmentId: assignedTemplateById.get(tpl.id)! }));
      const summary = getSummary(user.id, user.classroom);
      const latestUnit = [...summary.units].sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
      const defaultGradeId = user.classroom.startsWith('ป.')
        ? `p${user.classroom.replace('ป.', '').trim()}`
        : user.classroom.startsWith('ม.')
          ? `m${user.classroom.replace('ม.', '').trim()}`
          : '';
      const defaultGrade = defaultGradeId ? findGrade(defaultGradeId) : null;
      const firstUnit = defaultGrade?.units?.[0] || null;
      let resumePath = defaultGrade && firstUnit ? `/curriculum/${defaultGrade.id}/unit/${firstUnit.no}` : '/courses';
      let resumeLabel = firstUnit ? `หน่วยที่ ${firstUnit.no}: ${firstUnit.title}` : `เปิดบทเรียนชั้น ${user.classroom}`;
      if (latestUnit) {
        const [gId, uNo] = latestUnit.key.split('_');
        const g = findGrade(gId);
        const u = g?.units?.find((x) => x.no === Number(uNo));
        if (g && u) {
          resumePath = `/curriculum/${gId}/unit/${uNo}`;
          resumeLabel = `เรียนต่อ: หน่วย ${u.no} ${u.title}`;
        }
      }

      // หาคาบเรียนวันนี้ / ถัดไป (ตัดคาบที่จบแล้วของวันนี้ออก)
      const slots = loadSchedule().filter((s) => s.classroom === user.classroom);
      const { activeSlot, nextSlot } = findNextScheduleSlot(slots);

      return {
        overview,
        templates,
        assignedTemplates,
        summary,
        resumePath,
        resumeLabel,
        activeSlot,
        nextSlot,
      };
    } catch {
      return null;
    }
  }, [scoreEligible, user]);

  // =========================================================================
  // โหมด 1: STUDENT CLASSROOM WORKSPACE (เมื่อนักเรียนล็อกอินแล้ว)
  // =========================================================================
  if (scoreEligible && user && studentWorkspace) {
    const { overview, assignedTemplates, summary, resumePath, resumeLabel, activeSlot, nextSlot } = studentWorkspace;
    const isYoungKid = /^ป\.[1-5]/.test(user.classroom);

    // โหมดเด็กประถม (ป.1–ป.5): หน้าแรกปุ่มใหญ่ 2 ปุ่มหลัก กดทีเดียวเข้าเรียนหรือเล่นเกมได้เลย
    if (isYoungKid) {
      return (
        <div className="home-page page-transition" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
          <div className="container">
            <div style={{ marginBottom: '1rem' }}>
              <AnnouncementBanner compact />
            </div>

            <section className="kid-home-hero">
              <div className="kid-home-greet">
                <span className="kid-home-badge">🌟 ห้องเรียนชั้น {user.classroom}</span>
                <h1>
                  สวัสดี {user.name.replace(/^เด็กชาย|^เด็กหญิง/, '').trim()}!
                  {partner ? ` และ ${partner.name.replace(/^เด็กชาย|^เด็กหญิง/, '').trim().split(' ')[0]}` : ''}
                </h1>
                <p>วันนี้เลือกได้เลยว่าจะเข้าเรียนบทเรียน หรือไปเล่นเกมสนุกๆ ก่อน</p>
              </div>

              {/* 2 ปุ่มยักษ์หลัก: 1 คลิกถึงสไลด์บทเรียนวันนี้ หรือเข้าสนามเกมทันที */}
              <div className="kid-home-big-grid">
                <Link to={resumePath} className="kid-big-card kid-big-learn">
                  <div className="kid-big-icon" aria-hidden>📖</div>
                  <div className="kid-big-body">
                    <span className="kid-big-tag">กดที่นี่เพื่อเข้าเรียนเลย!</span>
                    <strong>▶ เข้าเรียนบทนี้เลย!</strong>
                    <small>{resumeLabel}</small>
                  </div>
                  <ChevronRight size={32} className="kid-big-arrow" />
                </Link>

                <Link to="/games" className="kid-big-card kid-big-games">
                  <div className="kid-big-icon" aria-hidden>🎮</div>
                  <div className="kid-big-body">
                    <span className="kid-big-tag">ฝึกสมอง & ดวล 2 คน</span>
                    <strong>🎮 เล่นเกมสนุกๆ</strong>
                    <small>มี {TOTAL_GAMES_COUNT} เกมภาพ 3D เล่นได้เลย!</small>
                  </div>
                  <ChevronRight size={32} className="kid-big-arrow" />
                </Link>
              </div>

              {/* การ์ดรอง 3 ใบ กดง่าย ไม่รก */}
              <div className="kid-home-sub-grid">
                <Link to="/courses" className="kid-sub-card kid-sub-map">
                  <span className="kid-sub-emoji" aria-hidden>🗺️</span>
                  <div>
                    <strong>เลือกบทเรียนทั้งหมด</strong>
                    <small>ดูแผนที่ด่านของชั้น {user.classroom}</small>
                  </div>
                </Link>

                <Link to="/homework" className={`kid-sub-card ${overview.totalMissingCount > 0 ? 'kid-sub-warn' : 'kid-sub-ok'}`}>
                  <span className="kid-sub-emoji" aria-hidden>✏️</span>
                  <div>
                    <strong>ใบงานของฉัน</strong>
                    <small>
                      {overview.totalMissingCount > 0
                        ? `มีใบงานรอทำ ${overview.totalMissingCount} ชิ้น`
                        : 'ส่งงานครบแล้ว เก่งมาก!'}
                    </small>
                  </div>
                </Link>

                <Link to="/dashboard" className="kid-sub-card kid-sub-star">
                  <span className="kid-sub-emoji" aria-hidden>⭐</span>
                  <div>
                    <strong>ดาวของฉัน ({summary.totalPoints})</strong>
                    <small>ดูคะแนนและรางวัลสะสม</small>
                  </div>
                </Link>
              </div>
            </section>
          </div>
        </div>
      );
    }

    return (
      <div className="home-page page-transition" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
        <div className="container">
          <div style={{ marginBottom: '1rem' }}>
            <AnnouncementBanner compact />
          </div>

          {/* แถบต้อนรับ + สถานะคาบเรียน */}
          <section className="card home-ws-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
              <div>
                <h1 className="home-ws-title">
                  สวัสดี {user.name}
                  {partner ? ` และ ${partner.name.split(' ')[0]}` : ''}
                </h1>
                <p className="home-ws-subtitle">
                  <span>ชั้น {user.classroom} • เลขที่ {user.studentNumber}</span>
                  {activeSlot ? (
                    <span className="home-ws-pill live">
                      ● กำลังเรียนคาบวิชา{activeSlot.subject || 'เทคโนโลยี'} ({activeSlot.start}–{activeSlot.end} น.)
                    </span>
                  ) : nextSlot ? (
                    <span className="home-ws-pill next">
                      <Calendar size={13} /> คาบถัดไป: วัน{dayNames[nextSlot.day]} {nextSlot.start}–{nextSlot.end} น.
                    </span>
                  ) : null}
                </p>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Link to="/games/cyber-duel-2p" className="btn-secondary home-ws-quick-live">
                  <Gamepad2 size={15} /> ⚔️ ดวล 2 คนเลย!
                </Link>
                <Link to="/live" className="btn-secondary home-ws-quick-btn">
                  <Radio size={15} /> เข้าร่วมควิซสด
                </Link>
                <Link to="/world" className="btn-secondary home-ws-quick-btn">
                  <Box size={15} /> ห้องเรียน 3D
                </Link>
                <Link to="/report-card" className="btn-secondary home-ws-quick-btn">
                  <GraduationCap size={15} /> สมุดรายงานผล
                </Link>
              </div>
            </div>

            {/* เส้นทางเรียน 4 ขั้นในคาบเดียว */}
            <div className="home-ws-steps">
              <Link to={resumePath} className="home-ws-step step-blue">
                <div className="home-ws-step-head">
                  <span>ขั้นที่ 1 • เรียนบทเรียน</span>
                  <BookOpen size={17} />
                </div>
                <strong className="home-ws-step-main">{resumeLabel}</strong>
                <span className="home-ws-step-meta">
                  อ่านสไลด์แล้ว {summary.totalSlidesViewed} หน้า • จบแล้ว {summary.unitsCompleted} หน่วย
                </span>
              </Link>

              <Link to="/homework" className={`home-ws-step ${overview.totalMissingCount > 0 ? 'step-amber' : 'step-emerald'}`}>
                <div className="home-ws-step-head">
                  <span>ขั้นที่ 2 • ใบงานโต้ตอบ & การบ้าน</span>
                  <ClipboardCheck size={17} />
                </div>
                <strong className="home-ws-step-main">
                  {overview.totalMissingCount > 0
                    ? `มีงานค้างรอส่ง ${overview.totalMissingCount} รายการ`
                    : 'ส่งงานครบแล้ว — ฝึกทำใบงานต่อได้'}
                </strong>
                <span className="home-ws-step-meta">
                  {assignedTemplates.length > 0
                    ? `มีใบงานโต้ตอบที่ครูมอบหมายแล้ว ${assignedTemplates.length} ชุด`
                    : 'ดูรายการงานและการบ้านที่ครูมอบหมายในหน้านี้'}
                </span>
              </Link>

              <Link to="/games" className="home-ws-step step-gold">
                <div className="home-ws-step-head">
                  <span>ขั้นที่ 3 • สนามเกมอาร์เคด</span>
                  <Gamepad2 size={17} />
                </div>
                <strong className="home-ws-step-main">เล่นเลย {TOTAL_GAMES_COUNT} เกม (มีโหมดดวล 2 คน!)</strong>
                <span className="home-ws-step-meta">
                  คลิกเข้าเล่นได้ทันที • เล่นสะสมแล้ว {summary.totalActivities} ครั้ง
                </span>
              </Link>

              <Link to="/dashboard" className="home-ws-step step-slate">
                <div className="home-ws-step-head">
                  <span>ขั้นที่ 4 • คะแนนของฉัน</span>
                  <BarChart3 size={17} />
                </div>
                <strong className="home-ws-step-main tabular-nums">
                  คะแนนสะสม {summary.totalPoints} • เฉลี่ย {summary.averageScore}%
                </strong>
                <span className="home-ws-step-meta">
                  ดูคะแนน K/P/A และเขียนตั๋วบอกลาคาบเรียน
                </span>
              </Link>
            </div>
          </section>

          {/* ใบงานโต้ตอบที่ครูมอบหมายให้ชั้นนี้แล้ว (เปิดทำได้จริงทันที ไม่ติดป๊อปอัปบล็อก) */}
          {assignedTemplates.length > 0 && (
            <section className="card home-ws-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <div>
                  <h2 className="home-ws-section-title">
                    ใบงานโต้ตอบที่ครูมอบหมายให้ชั้น {user.classroom} (ตอบผ่านเว็บ • ตรวจคะแนนทันที)
                  </h2>
                  <p className="home-ws-section-desc">
                    กดเลือกใบงานเพื่อทำแบบฝึกหัด ถามต่อ ลากบล็อกต่อบล็อก และจัดหมวดหมู่ได้เลย
                  </p>
                </div>
                <Link to="/homework" className="home-ws-more-link">
                  ดูใบงานและการบ้านทั้งหมด →
                </Link>
              </div>
              <div className="home-ws-tpl-grid">
                {assignedTemplates.slice(0, 3).map(({ tpl, assignmentId }) => (
                  <Link
                    key={tpl.id}
                    to={`/homework?id=${encodeURIComponent(assignmentId)}`}
                    className="home-ws-tpl-card"
                  >
                    <span className="home-ws-tpl-tag">
                      {tpl.subjectLabel} • {tpl.indicatorCode}
                    </span>
                    <strong className="home-ws-tpl-title">{tpl.title}</strong>
                    <span className="home-ws-tpl-desc">{tpl.description}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        <LeaderboardSection />
      </div>
    );
  }

  // =========================================================================
  // โหมด 2: TEACHER COMMAND HOME (เมื่อครูผู้สอนล็อกอินแล้ว)
  // =========================================================================
  if (adminUser) {
    return (
      <div className="home-page page-transition" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
        <div className="container">
          <div style={{ marginBottom: '1rem' }}>
            <AnnouncementBanner compact />
          </div>
          <section className="card home-ws-card home-ws-teacher-shell">
            <h1 className="home-ws-title">
              ศูนย์ควบคุมการสอนครูเจมส์
            </h1>
            <p className="home-ws-subtitle" style={{ marginBottom: '1.25rem' }}>
              โรงเรียนบ้านคลองมดแดง • เลือกงานประจำคาบเพื่อเข้าสู่หน้าจัดการได้ทันที
            </p>
            <div className="home-ws-teacher-grid">
              {[
                { title: 'คาบเรียนวันนี้', desc: 'เช็คชื่อ เปิดสไลด์ ปลดล็อกหน่วย และบันทึกหลังสอน', to: '/admin?tab=today', icon: <Presentation size={19} color="#d97706" />, tone: 'amber' },
                { title: 'ใบงานโต้ตอบ & ตัดคะแนน', desc: 'สั่งใบงาน ป.1–ม.3 และตัดคะแนนอัตโนมัติเข้า ปพ.5', to: '/admin?tab=homework', icon: <ClipboardCheck size={19} color="#059669" />, tone: 'emerald' },
                { title: 'เช็คชื่อด่วน', desc: 'เช็คมา/ขาด/ลา แยกห้องเรียนในหน้าเดียว', to: '/admin?tab=quick-att', icon: <CheckCircle2 size={19} color="#2563eb" />, tone: 'blue' },
                { title: 'สมุดคะแนน ปพ.5', desc: 'ตรวจคะแนน K/P/A และส่งออกเอกสารวัดผล', to: '/admin?tab=gradebook', icon: <Award size={19} color="#7c3aed" />, tone: 'violet' },
                { title: 'เปิดห้อง Live Quiz', desc: 'ควิซสดแข่งขันทั้งห้องแบบเรียลไทม์', to: '/live/host', icon: <Radio size={19} color="#dc2626" />, tone: 'rose' },
                { title: 'รายชื่อ & ลิงก์ผู้ปกครอง', desc: 'จัดการนักเรียนและคัดลอกลิงก์พอร์ทัลผู้ปกครอง', to: '/admin?tab=roster', icon: <Users size={19} color="#0f766e" />, tone: 'teal' },
              ].map((card) => (
                <Link
                  key={card.to}
                  to={card.to}
                  className={`home-ws-teacher-card tone-${card.tone}`}
                >
                  <div className="home-ws-teacher-card-head">
                    {card.icon}
                    <span>{card.title}</span>
                  </div>
                  <span className="home-ws-teacher-card-desc">{card.desc}</span>
                </Link>
              ))}
            </div>
          </section>
        </div>
        <LeaderboardSection />
      </div>
    );
  }

  // =========================================================================
  // โหมด 3: GUEST / PUBLIC LANDING PAGE (ยังไม่ล็อกอิน)
  // =========================================================================
  const goals = [
    { title: 'พัฒนาการคิดเชิงคำนวณ', desc: 'เน้นการแก้ปัญหาอย่างเป็นขั้นตอนและเป็นระบบ เพื่อรากฐานที่แข็งแกร่ง', icon: <Zap /> },
    { title: 'ต่อยอดสู่อาชีพดิจิทัล', desc: 'เตรียมทักษะพื้นฐานสำหรับสายงานเทคโนโลยีในอนาคต', icon: <Target /> },
    { title: 'ทักษะศตวรรษที่ 21', desc: 'ส่งเสริมการคิดวิเคราะห์ และความคิดสร้างสรรค์ที่ไร้ขีดจำกัด', icon: <Users /> },
    { title: 'การรู้เท่าทันสื่อ', desc: 'คัดกรองข้อมูล และวิเคราะห์ความน่าเชื่อถือในโลกออนไลน์', icon: <Globe /> },
    { title: 'จริยธรรมความปลอดภัย', desc: 'เข้าใจกฎหมายคอมพิวเตอร์และมารยาทการใช้สื่อสังคมออนไลน์', icon: <ShieldCheck /> },
    { title: 'รับผิดชอบต่อส่วนรวม', desc: 'ตระหนักถึงผลกระทบของเทคโนโลยีที่มีต่อสิ่งแวดล้อมและโลก', icon: <Heart /> },
  ];

  return (
    <div className="home-page page-transition">
      <div className="container home-announcements">
        <AnnouncementBanner compact />
      </div>

      {/* Hero Section */}
      <section className="hero">
        <div className="hero-shape"></div>
        <div className="hero-shape-secondary"></div>
        <div className="container hero-content">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
            className="hero-text"
          >
            <h1>เรียนเทคโนโลยี <span>ไปทำไม?</span></h1>
            <p>
              ห้องเรียนคอมพิวเตอร์ครบวงจร โรงเรียนบ้านคลองมดแดง (ป.1–ม.3) — เรียนสไลด์ เล่นเกมตามหลักสูตร ทำใบงานโต้ตอบ และดูคะแนน K/P/A ครบจบในเว็บเดียว
            </p>
            <div className="hero-btns">
              <button className="btn-primary" onClick={() => navigate('/login')}>
                เข้าสู่ระบบนักเรียน <ChevronRight size={20} />
              </button>
              <button className="btn-secondary" onClick={() => navigate('/games')}>
                ทดลองเล่นคลังเกม ({TOTAL_GAMES_COUNT} เกม)
              </button>
              <button className="btn-secondary" onClick={() => window.open('https://www.youtube.com/watch?v=TJpkm-WDRHU', '_blank')}>
                <Play size={18} fill="currentColor" /> วิดีโอแนะนำ
              </button>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            className="hero-image"
          >
            <div className="img-card">
              <img src="https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&q=80&w=600" alt="ห้องเรียนเทคโนโลยีครูเจมส์" />
              <div className="card-badge">
                <div className="pulse"></div>
                Active Learning • ป.1–ม.3
              </div>
              <div className="card-badge-top">
                ใบงานโต้ตอบ + {TOTAL_GAMES_COUNT} เกมฝึกทักษะ
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Features Grid */}
      <section className="features section-padding" style={{ background: 'var(--surface)' }}>
        <div className="container">
          <div className="section-header">
            <h2>ครบ 3 ขั้นการเรียนรู้ในเว็บเดียว</h2>
            <p>ออกแบบเพื่อห้องคอมพิวเตอร์โรงเรียนโดยเฉพาะ ไม่ต้องสมัครหลายแอปและไม่ต้องใช้ Gmail ของนักเรียน</p>
          </div>

          <div className="features-grid">
            <div className="feature-card" role="button" tabIndex={0} onClick={() => navigate('/courses')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/courses'); } }} style={{ cursor: 'pointer' }}>
              <div className="f-icon"><BookOpen size={30} /></div>
              <h3>1. บทเรียนและสไลด์ ป.1–ม.3</h3>
              <p>สไลด์ภาพ วิดีโอ และแบบทดสอบตรงตามตัวชี้วัด ว 4.2, ว 4.1 และทักษะอาชีพ IS</p>
            </div>
            <div className="feature-card" role="button" tabIndex={0} onClick={() => navigate('/homework')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/homework'); } }} style={{ cursor: 'pointer' }}>
              <div className="f-icon"><ClipboardCheck size={30} /></div>
              <h3>2. ใบงานโต้ตอบตรวจคะแนนทันที</h3>
              <p>ปรนัย ถามต่อ ลากบล็อกต่อบล็อก และจัดหมวดหมู่ ตอบในเว็บและตัดคะแนนลง ปพ.5 อัตโนมัติ</p>
            </div>
            <div className="feature-card" role="button" tabIndex={0} onClick={() => navigate('/games')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/games'); } }} style={{ cursor: 'pointer' }}>
              <div className="f-icon"><Gamepad2 size={30} /></div>
              <h3>3. เกมหลักสูตรและห้องเรียน 3D</h3>
              <p>แยกชัดเจนระหว่างเกมตามหลักสูตร {CURRICULUM_GAMES_COUNT} เกม และโซนอาร์เคดฝึกไหวพริบ {ARCADE_GAMES_COUNT} เกม</p>
            </div>
          </div>
        </div>
      </section>

      {/* Intro Video Section */}
      <section className="video-section section-padding">
        <div className="container">
          <div className="video-container glass">
            <iframe
              width="100%"
              height="520"
              src="https://www.youtube.com/embed/TJpkm-WDRHU"
              title="ทำไมต้องเรียนวิชา เทคโนโลยี"
              loading="lazy"
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              style={{ borderRadius: 'var(--radius-lg)' }}
            ></iframe>
          </div>
        </div>
      </section>

      {/* Educational Goals */}
      <section className="goals section-padding">
        <div className="container">
          <div className="section-header">
            <h2>เป้าหมายการเรียนรู้ 6 ประการ</h2>
            <p>พัฒนาผู้เรียนให้คิดเป็น ทำเป็น และใช้เทคโนโลยีอย่างปลอดภัยและสร้างสรรค์</p>
          </div>
          <div className="goals-grid">
            {goals.map((goal, i) => (
              <div key={i} className="goal-card">
                <div className="goal-icon"><div className="f-icon">{goal.icon}</div></div>
                <h3>{goal.title}</h3>
                <p>{goal.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <LeaderboardSection />

      {/* CTA Section */}
      <section className="cta section-padding">
        <div className="container">
          <div className="cta-box">
            <h2>พร้อมเริ่มเรียนหรือยัง?</h2>
            <p>เลือกชั้นเรียนและชื่อของคุณเพื่อเข้าสู่ห้องเรียนออนไลน์และสะสมคะแนนได้ทันที</p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => navigate('/login')}>เข้าสู่ระบบ</button>
              <button className="btn-primary" style={{ background: 'var(--secondary)', color: 'white' }} onClick={() => navigate('/courses')}>ไปที่บทเรียน</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Home;
