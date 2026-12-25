/* eslint-disable react-refresh/only-export-components */
import React from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, Target, BookOpen, Activity, ExternalLink } from 'lucide-react';
import { findGrade, type Grade, type Indicator, type Lesson } from '../data/curriculum';
import './IndicatorDetail.css';

/**
 * Normalize 0-based vs 1-based lesson indexing across all courses:
 * - Primary courses (p1–p6) reference grade.lessons with 1-based numbers (1..N)
 * - Middle school & elective courses (including ai-vibe-coding) use 0-based indices (0..N-1)
 */
export const resolveIndicatorLessons = (
  grade: Pick<Grade, 'indicators' | 'lessons'>,
  indicator: Pick<Indicator, 'lessons'>,
): Array<{ idx: number; lesson: Lesson }> => {
  const isZeroBased = grade.indicators.some((ind) => ind.lessons.includes(0));
  const out: Array<{ idx: number; lesson: Lesson }> = [];
  const seen = new Set<number>();

  for (const n of indicator.lessons) {
    const arrayIndex = isZeroBased
      ? (n < grade.lessons.length ? n : n - 1)
      : n - 1;
    const lesson = grade.lessons[arrayIndex];
    if (lesson && !seen.has(arrayIndex)) {
      seen.add(arrayIndex);
      out.push({ idx: arrayIndex, lesson });
    }
  }
  return out;
};

const isInternalRoute = (url?: string): boolean => Boolean(url && url.startsWith('/'));

const IndicatorDetail: React.FC = () => {
  const { gradeId, idx } = useParams();
  const navigate = useNavigate();
  const grade = findGrade(gradeId || '');
  const indicatorIdx = parseInt(idx || '0', 10);
  const indicator = grade?.indicators[indicatorIdx];

  if (!grade || !indicator) {
    return (
      <div className="container section-padding">
        <h1>ไม่พบตัวชี้วัดนี้</h1>
        <Link to="/courses">← กลับสู่หน้าคอร์สเรียน</Link>
      </div>
    );
  }

  const mappedLessons = resolveIndicatorLessons(grade, indicator);
  const effectiveCourseUrl =
    !grade.courseUrl || grade.courseUrl === '#'
      ? `/curriculum/${grade.id}/unit/1`
      : grade.courseUrl;

  return (
    <div className="indicator-page container section-padding">
      <button className="btn-back" onClick={() => navigate('/courses')}>
        <ChevronLeft size={20} /> กลับไปที่คอร์สเรียน
      </button>

      <div className="ind-hero glass">
        <div className="ind-hero-emoji">{grade.emoji}</div>
        <div>
          <span className="badge">{grade.title}</span>
          <h1><Target size={28} /> {indicator.code}</h1>
          <p className="ind-statement">{indicator.text}</p>
        </div>
      </div>

      <div className="ind-grid">
        <section className="ind-section glass">
          <h2><Activity size={20} /> กิจกรรม / เนื้อหาที่สอน</h2>
          {indicator.activities && indicator.activities.length > 0 ? (
            <ul className="ind-activities">
              {indicator.activities.map((a, i) => (
                <li key={i}>
                  <span className="check">✓</span> {a}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">— ยังไม่ได้ระบุกิจกรรม —</p>
          )}
        </section>

        <section className="ind-section glass">
          <h2><BookOpen size={20} /> บทเรียนที่เกี่ยวข้อง</h2>
          {mappedLessons.length > 0 ? (
            <ol className="ind-lessons">
              {mappedLessons.map(({ idx: ln, lesson }) => (
                <li key={ln}>
                  {lesson.url ? (
                    isInternalRoute(lesson.url) ? (
                      <Link to={lesson.url}>
                        {lesson.name}
                      </Link>
                    ) : (
                      <a href={lesson.url} target="_blank" rel="noreferrer">
                        {lesson.name} <ExternalLink size={14} />
                      </a>
                    )
                  ) : (
                    <span>{lesson.name}</span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">— ตัวชี้วัดนี้เน้นกิจกรรมในชั้นเรียน ไม่ผูกบทเรียน Code.org โดยตรง —</p>
          )}
          {isInternalRoute(effectiveCourseUrl) ? (
            <Link className="btn-primary ind-cta" to={effectiveCourseUrl}>
              เปิดห้องเรียน {grade.title}
            </Link>
          ) : (
            <a className="btn-primary ind-cta" href={effectiveCourseUrl} target="_blank" rel="noreferrer">
              เปิดห้องเรียน {grade.title} <ExternalLink size={16} />
            </a>
          )}
        </section>
      </div>

      <nav className="ind-nav">
        {indicatorIdx > 0 && (
          <Link to={`/curriculum/${grade.id}/${indicatorIdx - 1}`} className="ind-nav-btn">
            ← ตัวชี้วัดก่อนหน้า
          </Link>
        )}
        {indicatorIdx < grade.indicators.length - 1 && (
          <Link to={`/curriculum/${grade.id}/${indicatorIdx + 1}`} className="ind-nav-btn next">
            ตัวชี้วัดถัดไป →
          </Link>
        )}
      </nav>
    </div>
  );
};

export default IndicatorDetail;
