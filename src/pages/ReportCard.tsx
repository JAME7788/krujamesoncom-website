import React, { useMemo, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Printer, ChevronLeft, GraduationCap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  loadGrades, getIndicators, computeBreakdown, computeGrade,
  getSubjectsForClassroom, examMaxScores, getGradingPolicy,
  fetchClassroomFromFirebase, cacheGradesLocally, COURSE_TEACHER_NAME,
  getGradingPeriodLabel, getExamPolicyLabel,
} from '../services/gradeService';
import type { Subject } from '../services/gradeService';
import { fetchStudentProgress, getSummary } from '../services/progressService';
import { syncStudentGradesFromProgress } from '../services/gameProgressService';
import './ReportCard.css';
import { isScoreEligibleUser } from '../services/userAccessService';
import { OFFICIAL_DATE_DOTS, SCHOOL_AFFILIATION, SCHOOL_NAME } from '../config/schoolProfile';

const ReportCard: React.FC = () => {
  const { user, partner } = useAuth();
  const [printableMode, setPrintableMode] = useState(false);
  const [loadingGrades, setLoadingGrades] = useState(true);
  const [localGradesVersion, setLocalGradesVersion] = useState(0);

  const stats = useMemo(() => {
    void localGradesVersion;
    return user ? getSummary(user.id, user.classroom) : null;
  }, [user, localGradesVersion]);

  useEffect(() => {
    if (!isScoreEligibleUser(user)) return;

    let cancelled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) setLoadingGrades(false);
    }, 3000);

    const syncGrades = async () => {
      setLoadingGrades(true);
      try {
        // ดึง progress ล่าสุดของนักเรียนจากคลาวด์แล้วคำนวณพรีวิวคะแนน K/P/A (ใช้ได้ทุกเครื่องแม้คอลเลกชัน grades จำกัดเฉพาะครู)
        await fetchStudentProgress(user.id).catch(() => null);
        await syncStudentGradesFromProgress({
          id: user.id,
          name: user.name,
          classroom: user.classroom,
          studentNumber: user.studentNumber,
        }).catch(() => {});

        const subjects = getSubjectsForClassroom(user.classroom);
        for (const subj of subjects) {
          const remoteGrades = await fetchClassroomFromFirebase(user.classroom, subj.id).catch(() => null);
          if (remoteGrades && remoteGrades.length > 0) {
            cacheGradesLocally(user.classroom, remoteGrades, subj.id);
          }
        }
        if (!cancelled) {
          setLocalGradesVersion((v) => v + 1);
        }
      } catch (e) {
        console.warn('Sync grades failed', e);
      } finally {
        window.clearTimeout(safetyTimer);
        if (!cancelled) setLoadingGrades(false);
      }
    };

    void syncGrades();
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [user]);

  if (!user) {
    return (
      <div className="report-card-page container section-padding">
        <div className="rc-empty">
          <GraduationCap size={48} />
          <h2>กรุณาเข้าสู่ระบบ</h2>
          <p>เพื่อดูสมุดรายงานผลการเรียนของคุณ</p>
          <Link to="/login" className="btn-primary">เข้าสู่ระบบ</Link>
        </div>
      </div>
    );
  }

  if (!isScoreEligibleUser(user)) {
    return (
      <div className="report-card-page container section-padding">
        <div className="rc-empty">
          <GraduationCap size={48} />
          <h2>สมุดรายงานสำหรับนักเรียนในโรงเรียน</h2>
          <p>บัญชีครูและผู้ทดลองภายนอกไม่มีการสร้างหรือบันทึกผลการเรียน</p>
          <Link to="/courses" className="btn-primary">ไปหน้าบทเรียน</Link>
        </div>
      </div>
    );
  }

  const subjects = getSubjectsForClassroom(user.classroom);
  const SCORE_WEIGHT = getGradingPolicy(user.classroom);

  const findMyGrade = (subject: Subject) => {
    // Reference localGradesVersion to satisfy TypeScript compile checks and trigger updates
    void localGradesVersion;
    const grades = loadGrades(user.classroom, subject);
    return grades.find(
      (g) => g.studentNo === parseInt(user.studentNumber) || g.name === user.name
    );
  };

  const handlePrint = () => {
    setPrintableMode(true);
    setTimeout(() => {
      window.print();
      setPrintableMode(false);
    }, 100);
  };

  return (
    <div className={`report-card-page container ${printableMode ? 'print-mode' : ''}`}>
      {!printableMode && (
        <div className="rc-toolbar">
          <Link to="/dashboard" className="game-back">
            <ChevronLeft size={18} /> แดชบอร์ด
          </Link>
          <button className="btn-primary" onClick={handlePrint}>
            <Printer size={18} /> พิมพ์/ดาวน์โหลด PDF
          </button>
        </div>
      )}

      <div className="rc-paper">
        {/* Header */}
        <div className="rc-header">
          <div className="rc-school-logo no-print">🎓</div>
          <div className="rc-school-info">
            <h1>{SCHOOL_NAME}</h1>
            <p className="rc-affiliation">{SCHOOL_AFFILIATION}</p>
            <p>สมุดรายงานผลการเรียน • {getGradingPeriodLabel(user.classroom)}</p>
            <p className="rc-subject">วิชาเทคโนโลยี • {getExamPolicyLabel(user.classroom)}</p>
          </div>
        </div>

        {/* Student info */}
        <div className="rc-student">
          <div className="rc-student-row">
            <div><strong>ชื่อ-นามสกุล:</strong> {user.name}</div>
            <div><strong>ชั้น:</strong> {user.classroom}</div>
            <div><strong>เลขที่:</strong> {user.studentNumber}</div>
          </div>
          {partner && (
            <div className="rc-partner">
              👯 เรียนคู่กับ: {partner.name} (เลข {partner.studentNumber})
            </div>
          )}
        </div>

        {/* Subjects */}
        {subjects.map((subj) => {
          const grade = findMyGrade(subj.id);
          if (!grade) {
            return (
              <div key={subj.id} className="rc-subject-block">
                <h2>{subj.emoji} {subj.title} ({subj.code})</h2>
                {loadingGrades ? (
                  <p style={{ color: '#B45309', fontStyle: 'italic' }}>กำลังดึงข้อมูลคะแนนจากระบบ...</p>
                ) : (
                  <p style={{ color: '#9ca3af', fontStyle: 'italic' }}>ยังไม่มีข้อมูลคะแนน — เริ่มเรียนเพื่อสะสมคะแนน</p>
                )}
              </div>
            );
          }
          const indicators = getIndicators(user.classroom, subj.id);
          const breakdown = computeBreakdown(grade, user.classroom, subj.id);
          const finalGrade = computeGrade(grade, user.classroom, subj.id);
          const exam = examMaxScores(user.classroom);

          return (
            <div key={subj.id} className="rc-subject-block">
              <h2>{subj.emoji} {subj.title} ({subj.code})</h2>

              {/* Indicators table */}
              <table className="rc-table">
                <thead>
                  <tr>
                    <th>ตัวชี้วัด</th>
                    <th>K (ความรู้)</th>
                    <th>P (ทักษะ)</th>
                    <th>A (จิตพิสัย)</th>
                  </tr>
                </thead>
                <tbody>
                  {indicators.map((ind) => {
                    const s = grade.indicators[ind.id];
                    if (!s) return null;
                    return (
                      <tr key={ind.id}>
                        <td>
                          <strong>{ind.code}</strong><br/>
                          <small>{ind.title}</small>
                        </td>
                        <td className="rc-num">{s.k}/{ind.maxScore}</td>
                        <td className="rc-num">
                          <span className={`p-${s.p}`}>{s.p}</span>
                        </td>
                        <td className="rc-num">{s.a ? '✓' : '✗'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Score breakdown */}
              <table className="rc-summary-table">
                <tbody>
                  <tr>
                    <td>คะแนน K (ความรู้, จาก {SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.K_RATIO})</td>
                    <td className="rc-num">{breakdown.k.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td>คะแนน P (ทักษะ, จาก {SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.P_RATIO})</td>
                    <td className="rc-num">{breakdown.p.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td>คะแนน A (จิตพิสัย, จาก {SCORE_WEIGHT.COLLECTED * SCORE_WEIGHT.A_RATIO})</td>
                    <td className="rc-num">{breakdown.a.toFixed(2)}</td>
                  </tr>
                  <tr className="rc-subtotal">
                    <td><strong>รวมคะแนนเก็บ (จาก {SCORE_WEIGHT.COLLECTED})</strong></td>
                    <td className="rc-num"><strong>{breakdown.collected.toFixed(2)}</strong></td>
                  </tr>
                  {exam.midterm > 0 && (
                    <tr>
                      <td>สอบกลางภาค (จาก {exam.midterm})</td>
                      <td className="rc-num">{grade.midtermExam === undefined ? 'ยังไม่กรอก' : breakdown.midterm}</td>
                    </tr>
                  )}
                  <tr>
                    <td>สอบปลายภาค (จาก {exam.final})</td>
                    <td className="rc-num">{grade.finalExam === undefined ? 'ยังไม่กรอก' : breakdown.final}</td>
                  </tr>
                  <tr className="rc-total">
                    <td><strong>คะแนนรวม (จาก {SCORE_WEIGHT.TOTAL})</strong></td>
                    <td className="rc-num"><strong>{breakdown.total.toFixed(2)}</strong></td>
                  </tr>
                  <tr className="rc-grade">
                    <td><strong>เกรด</strong></td>
                    <td className="rc-num"><strong className={`grade-${finalGrade.replace('.', '_')}`}>{finalGrade}</strong></td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })}

        {/* Engagement summary */}
        {stats && (
          <div className="rc-engagement">
            <h3>📊 สถิติการเรียนในระบบ</h3>
            <div className="rc-stats-grid">
              <div className="rc-stat-cell">
                <strong>{stats.totalSlidesViewed}</strong>
                <small>สไลด์ที่อ่าน</small>
              </div>
              <div className="rc-stat-cell">
                <strong>{stats.totalActivities}</strong>
                <small>กิจกรรม/สื่อที่เล่น</small>
              </div>
              <div className="rc-stat-cell">
                <strong>
                  {Math.max(
                    stats.recentAttempts.length,
                    stats.units.reduce((sum, u) => sum + (u.quizAttempts || 0), 0),
                  )}
                </strong>
                <small>แบบทดสอบที่ทำ</small>
              </div>
              <div className="rc-stat-cell">
                <strong>{stats.averageScore}%</strong>
                <small>คะแนนเฉลี่ยควิซ</small>
              </div>
            </div>
          </div>
        )}

        {/* Signatures — มาตรฐานราชการ บรรทัดวันที่ตรงแนวคำว่า "ลงชื่อ" */}
        <div className="rc-signatures official-sig-block">
          <div className="rc-sig-block">
            <div className="rc-sig-dots">ลงชื่อ........................................</div>
            <p className="rc-sig-name">({user.name})</p>
            <small className="rc-sig-role">นักเรียน</small>
            <div className="rc-sig-date">{OFFICIAL_DATE_DOTS}</div>
          </div>
          <div className="rc-sig-block">
            <div className="rc-sig-dots">ลงชื่อ........................................</div>
            <p className="rc-sig-name">({COURSE_TEACHER_NAME})</p>
            <small className="rc-sig-role">ครูประจำวิชา</small>
            <div className="rc-sig-date">{OFFICIAL_DATE_DOTS}</div>
          </div>
          <div className="rc-sig-block">
            <div className="rc-sig-dots">ลงชื่อ........................................</div>
            <p className="rc-sig-name">(........................................)</p>
            <small className="rc-sig-role">ผู้ปกครองผู้รับทราบ</small>
            <div className="rc-sig-date">{OFFICIAL_DATE_DOTS}</div>
          </div>
        </div>

        <div className="rc-footer no-print">
          <small>อัปเดตหน้าจอ: {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</small>
        </div>
      </div>
    </div>
  );
};

export default ReportCard;
