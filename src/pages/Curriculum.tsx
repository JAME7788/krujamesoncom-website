import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import { BookOpen, Target, ChevronRight, X, ListChecks, Eye, Lock, ClipboardCheck, Download, FileText, GraduationCap } from 'lucide-react';
import { grades } from '../data/curriculum';
import type { Grade, Unit, Indicator } from '../data/curriculum';
import { useAuth } from '../context/AuthContext';
import { isAdminAuthed } from '../services/authAdmin';
import { useToast } from '../components/Toast';
import {
  fetchUnlockedUnits,
  getUnlockedUnits,
  isUnitLocked,
  subscribeUnlockedUnits,
  type UnitUnlockMap,
} from '../services/unitLockService';
import {
  fetchCourseAccessSettings,
  getCourseIdsForClassroom,
  getCourseAccessSettings,
  isCourseOpenForClassroom,
  subscribeCourseAccessSettings,
  type CourseAccessSettings,
} from '../services/courseAccessService';
import './Curriculum.css';
import { isExternalVisitor } from '../services/userAccessService';
import { getCourseCover } from '../data/courseCovers';
import { getUnitSlideImages } from '../data/slideImages';
import { getNextDriveImageFallbackUrl } from '../utils/googleDriveImage';

const handleCoverImageError = (originalUrl: string) => (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  const nextUrl = getNextDriveImageFallbackUrl(img.currentSrc || img.src, originalUrl);
  if (nextUrl && nextUrl !== img.src) {
    img.src = nextUrl;
  }
};

const Curriculum: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = isAdminAuthed();
  const externalVisitor = isExternalVisitor(user);
  const [selectedCourse, setSelectedCourse] = useState<Grade | null>(null);
  const [kidCourseId, setKidCourseId] = useState<string>('');
  const [unlockedMap, setUnlockedMap] = useState<UnitUnlockMap>(() => getUnlockedUnits());
  const [courseAccessSettings, setCourseAccessSettings] = useState<CourseAccessSettings>(() => getCourseAccessSettings());
  const toast = useToast();

  // กรองคอร์สตามสิทธิ์
  const visibleGrades = useMemo(() => {
    if (isAdmin || externalVisitor) return grades; // Admin/ผู้ทดลองเห็นทุกคอร์ส
    if (!user) return [];        // ไม่ login = ไม่เห็น
    const allowed = getCourseIdsForClassroom(user.classroom);
    return grades.filter((g) =>
      allowed.includes(g.id) &&
      isCourseOpenForClassroom(user.classroom, g.id, courseAccessSettings)
    );
  }, [user, isAdmin, externalVisitor, courseAccessSettings]);

  // Stop scrolling when modal is open
  React.useEffect(() => {
    if (selectedCourse) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => { document.body.style.overflow = 'auto'; };
  }, [selectedCourse]);

  React.useEffect(() => {
    let alive = true;

    fetchUnlockedUnits().then((data) => {
      if (alive) setUnlockedMap(data);
    });

    const unsubscribe = subscribeUnlockedUnits((data) => {
      if (alive) setUnlockedMap(data);
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  React.useEffect(() => {
    let alive = true;

    fetchCourseAccessSettings().then((settings) => {
      if (alive) setCourseAccessSettings(settings);
    });

    const unsubscribe = subscribeCourseAccessSettings((settings) => {
      if (alive) setCourseAccessSettings(settings);
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  return (
    <div className="curriculum-page">
      {isAdmin && (
        <div className="admin-view-banner">
          <Eye size={16} /> <strong>Admin View</strong> — ดูทุกคอร์ส ({grades.length} คอร์ส)
        </div>
      )}
      {externalVisitor && user && (
        <div className="student-view-banner">
          🌐 <strong>โหมดทดลองภายนอก</strong> — เปิดให้ดู {visibleGrades.length} คอร์ส และไม่เก็บคะแนน K/P/A
        </div>
      )}
      {user && !isAdmin && !externalVisitor && (
        <div className="student-view-banner">
          📚 <strong>คอร์สสำหรับชั้น {user.classroom}</strong> — แสดง {visibleGrades.length} คอร์ส
        </div>
      )}

      {/* Teacher & Lesson Plan Resource Bar — แสดงเฉพาะครูผู้สอน (ไม่รบกวนหน้านักเรียน) */}
      {isAdmin && (
      <div style={{
        background: 'var(--primary-soft)',
        border: '1px solid rgba(245, 158, 11, 0.3)',
        borderRadius: '12px',
        padding: '1rem 1.25rem',
        marginBottom: '1.5rem',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.85rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div style={{ background: 'linear-gradient(135deg, #FFD43B, #FAB005)', color: '#1D1D1F', borderRadius: '8px', padding: '0.5rem', display: 'flex' }}>
            <FileText size={20} />
          </div>
          <div>
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
              แผนการจัดการเรียนรู้และบันทึกหลังสอน (ว.PA ตัวชี้วัด ๑.๒ - ๑.๓)
            </h4>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569' }}>
              แผนเทคโนโลยี ป.๑ ครบ ๔๐ คาบ พร้อมบันทึกหลังแผนฉบับสมบูรณ์ และแผนตามสมรรถนะ ป.๑–๖
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <a
            href="/docs/Lesson_Plan_P1_40Hours_With_Reflection_2569.docx"
            download="แผนการจัดการเรียนรู้_ป1_40แผน_พร้อมบันทึกหลังแผน_2569_ครูอนันตชัย.docx"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.45rem 0.85rem',
              borderRadius: '8px',
              background: '#B45309',
              color: '#ffffff',
              fontSize: '0.85rem',
              fontWeight: 600,
              textDecoration: 'none',
              boxShadow: '0 1px 3px rgba(180,83,9,0.2)'
            }}
          >
            <Download size={14} /> ดาวน์โหลดแผน ป.๑ (๔๐ แผนพร้อมหลังสอน)
          </a>
          <Link
            to="/admin?tab=p1-plan"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.45rem 0.85rem',
              borderRadius: '8px',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              color: '#334155',
              fontSize: '0.85rem',
              fontWeight: 600,
              textDecoration: 'none'
            }}
          >
            <BookOpen size={14} /> ศูนย์แผนและบันทึกหลังสอน ➔
          </Link>
        </div>
      </div>
      )}
      {visibleGrades.length === 0 && (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#6b7280' }}>
          <p>ไม่มีคอร์สสำหรับชั้นนี้</p>
        </div>
      )}

      {/* ทางลัดต่อยอดการเรียน: แหล่งเรียนรู้เสริม + ใบงานโต้ตอบ */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: '1.1rem' }}>
        <Link
          to="/homework"
          className="btn-secondary"
          style={{ padding: '8px 14px', fontSize: '0.86rem', borderColor: '#6ee7b7', background: '#ecfdf5', color: '#047857', fontWeight: 700 }}
        >
          🧩 ใบงานโต้ตอบออนไลน์ (ตรวจคะแนนทันที)
        </Link>
        <Link
          to="/resources"
          className="btn-secondary"
          style={{ padding: '8px 14px', fontSize: '0.86rem', fontWeight: 600 }}
        >
          <BookOpen size={15} /> แหล่งเรียนรู้เสริมและสื่อดิจิทัล
        </Link>
      </div>

      {/* บล็อกวิชา IS แสดงเฉพาะ ม.1–ม.3, ผู้ทดลองภายนอก, และครูผู้สอน (ไม่แสดงให้ ป.1–ป.6) */}
      {(isAdmin || externalVisitor || /^ม\./.test(user?.classroom || '')) && (
        <Link to="/is-blog" className="is-course-banner">
          <span className="is-course-icon" aria-hidden><GraduationCap size={26} /></span>
          <span className="is-course-text">
            <strong>บล็อกวิชา IS</strong>
            <span>คลังความรู้ I20201 และทักษะอาชีพ 1–2 สำหรับการค้นคว้าอิสระ</span>
          </span>
          <ChevronRight className="is-course-arrow" size={22} aria-hidden />
        </Link>
      )}

      {/* แผนที่ด่านบทเรียน 1 คลิก สำหรับนักเรียน ป.1–ป.5 (ไม่ต้องกดคอร์สเปิดป๊อปอัปหลายชั้น) */}
      {!isAdmin && !externalVisitor && /^ป\.[1-5]/.test(user?.classroom || '') && visibleGrades.length > 0 ? (() => {
        const activeKidGrade = visibleGrades.find((g) => g.id === kidCourseId) || visibleGrades[0];
        const stageColors = ['#2563eb', '#ea580c', '#16a34a', '#7c3aed', '#0891b2', '#db2777'];
        const stageEmojis = ['🖥️', '🧩', '🤖', '🛡️', '🌟', '🚀'];
        return (
          <div className="kid-unit-map">
            {visibleGrades.length > 1 && (
              <div className="kid-course-tabs" role="tablist" aria-label="เลือกวิชา">
                {visibleGrades.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={activeKidGrade.id === g.id}
                    className={`kid-course-tab ${activeKidGrade.id === g.id ? 'active' : ''}`}
                    onClick={() => setKidCourseId(g.id)}
                  >
                    <span>{g.emoji}</span>
                    <span>{g.title}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="kid-unit-map-head">
              <h2>🗺️ แผนที่บทเรียน {activeKidGrade.title}</h2>
              <p>กดที่ด่านด้านล่างเพื่อเข้าดูภาพและเล่นเกมได้เลย!</p>
            </div>

            <div className="kid-unit-grid">
              {activeKidGrade.units?.map((u, idx) => {
                const locked = isUnitLocked(activeKidGrade.id, u.no, unlockedMap);
                const thumb = getUnitSlideImages(activeKidGrade.id, u.no)[0];
                const accent = stageColors[idx % stageColors.length];
                return (
                  <Link
                    key={u.no}
                    to={locked ? '#' : `/curriculum/${activeKidGrade.id}/unit/${u.no}`}
                    className={`kid-unit-card ${locked ? 'locked' : ''}`}
                    style={{ '--stage-accent': accent } as React.CSSProperties}
                    onClick={(e) => {
                      if (locked) {
                        e.preventDefault();
                        toast.show(`🔒 ด่านที่ ${u.no} ยังไม่เปิดเรียน รอคุณครูเปิดให้เรียนพร้อมกันนะ!`, 'info');
                      }
                    }}
                  >
                    <div className="kid-unit-thumb">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`ด่านที่ ${u.no} ${u.title}`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={handleCoverImageError(thumb)}
                        />
                      ) : (
                        <div className="kid-unit-thumb-fallback">{stageEmojis[idx % stageEmojis.length]}</div>
                      )}
                      <span className="kid-unit-stage-pill">
                        {locked ? `🔒 ด่านที่ ${u.no}` : `⭐ ด่านที่ ${u.no}`}
                      </span>
                    </div>
                    <div className="kid-unit-body">
                      <h3>{u.title}</h3>
                      <span className={`kid-unit-cta ${locked ? 'locked' : ''}`}>
                        {locked ? 'รอคุณครูเปิดด่าน' : '▶ เข้าเรียนเลย!'}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })() : (
      <div className="course-cards-grid">
        {visibleGrades.map((g, i) => {
          const cover = getCourseCover(g.id);
          return (
          <motion.div
            key={g.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="course-card"
            onClick={() => setSelectedCourse(g)}
          >
            {cover ? (
              <div className="course-card-header has-cover">
                <img
                  src={cover}
                  alt={g.title}
                  className="course-cover-img"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={handleCoverImageError(cover)}
                />
                <div className="course-cover-badge" aria-hidden="true">
                  {g.emoji}
                </div>
              </div>
            ) : (
              <div className="course-card-header">
                <div className="course-emoji-wrapper">
                  {g.emoji}
                </div>
              </div>
            )}
            
            <div className="course-card-content">
              <h2>{g.title}</h2>
              
              <div className="course-meta">
                <span className="meta-item">
                  <Target size={16} /> {g.indicators.length} ตัวชี้วัด
                </span>
                <span className="meta-item">
                  <BookOpen size={16} /> {g.units?.length || g.lessons.length} หน่วยการเรียน
                </span>
              </div>
              
              <div className="course-topics-preview">
                {g.units && g.units.slice(0, 3).map((u, idx) => (
                  <div key={idx} className="preview-topic">
                    <span className="topic-dot"></span> {u.title}
                  </div>
                ))}
                {g.units && g.units.length > 3 && (
                  <div className="preview-topic more">...และอื่นๆ</div>
                )}
              </div>
            </div>

            <div className="course-card-footer">
              <button className="btn-view-details">
                ดูรายละเอียดคอร์ส <ChevronRight size={18} />
              </button>
            </div>
          </motion.div>
          );
        })}
      </div>
      )}

      {/* Course Details Modal */}
      <AnimatePresence>
        {selectedCourse && (
          <motion.div 
            className="course-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedCourse(null)}
          >
            <motion.div 
              className="course-modal-container"
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()} // Prevent closing when clicking inside
            >
              <button className="modal-close-btn" onClick={() => setSelectedCourse(null)}>
                <X size={24} />
              </button>

              {getCourseCover(selectedCourse.id) ? (
                <div className="modal-header has-cover">
                  <img
                    src={getCourseCover(selectedCourse.id)!}
                    alt={selectedCourse.title}
                    className="modal-header-cover-img"
                    referrerPolicy="no-referrer"
                    onError={handleCoverImageError(getCourseCover(selectedCourse.id)!)}
                  />
                  <div className="modal-header-cover-overlay">
                    <div className="modal-emoji">{selectedCourse.emoji}</div>
                    <div className="modal-title-area">
                      <h2>{selectedCourse.title}</h2>
                      <p>รายละเอียดเนื้อหาและตัวชี้วัดทั้งหมดของชั้นเรียนนี้</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="modal-header">
                  <div className="modal-emoji">{selectedCourse.emoji}</div>
                  <div className="modal-title-area">
                    <h2>{selectedCourse.title}</h2>
                    <p>รายละเอียดเนื้อหาและตัวชี้วัดทั้งหมดของชั้นเรียนนี้</p>
                  </div>
                </div>
              )}

              <div className="modal-content-scroll">
                {/* Quick start */}
                <div style={{
                  background: 'linear-gradient(135deg, #fef3c7, #fde68a)',
                  padding: '0.85rem 1rem', borderRadius: 12, marginBottom: 16,
                  fontSize: '0.88rem', color: '#78350f',
                }}>
                  💡 <strong>กดที่หน่วยใดก็ได้</strong>เพื่อเข้าเรียนหน่วยนั้นโดยตรง
                </div>

                {selectedCourse.technologyProfile && (
                  <div className="modal-section">
                    <h3><ClipboardCheck size={20} className="text-primary" /> กรอบรายวิชาเทคโนโลยี</h3>
                    <div className="technology-profile">
                      <div className="technology-profile-summary">
                        <span className="tech-hours">เวลาเรียน {selectedCourse.technologyProfile.hours} ชั่วโมง</span>
                        <p><strong>{selectedCourse.technologyProfile.courseSummary}</strong></p>
                        <h4>คำอธิบายรายวิชาเทคโนโลยี</h4>
                        <p>{selectedCourse.technologyProfile.courseDescription}</p>
                        <small>อ้างอิงเอกสาร: {selectedCourse.technologyProfile.source}</small>
                      </div>

                      <div className="technology-profile-grid">
                        <section>
                          <h4>เน้นให้เด็กทำได้</h4>
                          <ul>
                            {selectedCourse.technologyProfile.focus.map((item, i) => <li key={i}>{item}</li>)}
                          </ul>
                        </section>
                        <section>
                          <h4>ผลลัพธ์ปลายทาง</h4>
                          <ul>
                            {selectedCourse.technologyProfile.learningOutcomes.map((item, i) => <li key={i}>{item}</li>)}
                          </ul>
                        </section>
                        <section>
                          <h4>หลักฐานการประเมิน</h4>
                          <ul>
                            {selectedCourse.technologyProfile.assessmentEvidence.map((item, i) => <li key={i}>{item}</li>)}
                          </ul>
                        </section>
                      </div>
                    </div>
                  </div>
                )}

                {/* Units List — แต่ละหน่วยกดได้ */}
                <div className="modal-section">
                  <h3><ListChecks size={20} className="text-primary" /> เนื้อหาที่จะได้เรียน ({selectedCourse.units?.length || 0} หน่วย)</h3>
                  <div className="modal-units-list">
                    {selectedCourse.units?.map((u: Unit) => {
                      const locked = !externalVisitor && isUnitLocked(selectedCourse.id, u.no, unlockedMap);
                      return (
                        <Link
                          key={u.no}
                          to={locked ? '#' : `/curriculum/${selectedCourse.id}/unit/${u.no}`}
                          className={`modal-unit-item modal-unit-link ${locked ? 'unit-locked' : ''}`}
                          onClick={(e) => {
                            if (locked) {
                              e.preventDefault();
                              toast.show(`🔒 บทเรียนที่ ${u.no} ยังไม่เปิดให้เข้าเรียนในขณะนี้ คุณครูจะค่อยๆ ปลดล็อกให้เรียนพร้อมกันในห้องเรียนนะคะ`, 'info');
                            } else {
                              setSelectedCourse(null);
                            }
                          }}
                        >
                          <div className={`unit-no-badge ${locked ? 'badge-locked' : ''}`}>
                            หน่วยที่ {u.no} {locked && '🔒'}
                          </div>
                          <div className="unit-info">
                            <h4>{u.title} {locked && <span className="locked-text">(ยังไม่เปิดเรียน)</span>}</h4>
                            {u.topics && (
                              <ul className="unit-topics-mini">
                                {u.topics.map((t: string, i: number) => (
                                  <li key={i}>{t}</li>
                                ))}
                              </ul>
                            )}
                            {u.activities?.length ? (
                              <div className="unit-activity-preview">
                                <strong>กิจกรรม:</strong> {u.activities.slice(0, 2).join(' • ')}
                              </div>
                            ) : null}
                          </div>
                          {locked ? (
                            <Lock size={18} className="unit-lock-icon" />
                          ) : (
                            <ChevronRight size={20} className="unit-arrow" />
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Indicators List */}
                <div className="modal-section">
                  <h3><Target size={20} className="text-primary" /> ตัวชี้วัดรายวิชา</h3>
                  <ul className="modal-indicators-list">
                    {selectedCourse.indicators.map((ind: Indicator, i: number) => (
                      <li key={i} className="modal-indicator-item">
                        <span className="ind-code-badge">{ind.code}</span>
                        <span className="ind-text-desc">{ind.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="modal-footer">
                <button className="btn-cancel" onClick={() => setSelectedCourse(null)}>ปิดหน้าต่าง</button>
                <Link to={`/curriculum/${selectedCourse.id}/unit/1`} className="btn-enter-course-modal" onClick={() => setSelectedCourse(null)}>
                  เริ่มจากหน่วยที่ 1 <ChevronRight size={18} />
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Curriculum;
