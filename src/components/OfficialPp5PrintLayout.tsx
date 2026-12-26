import React, { useState } from 'react';
import { Printer, X, FileSpreadsheet, FileText, BookOpen, TableProperties } from 'lucide-react';
import {
  type ClassroomExportSummary,
  COURSE_TEACHER_NAME,
  ACADEMIC_HEAD_NAME,
  SCHOOL_DIRECTOR_NAME,
} from '../services/gradeExportService';
import {
  OFFICIAL_DATE_DOTS,
  SCHOOL_DIRECTOR_TITLE,
} from '../config/schoolProfile';
import {
  downloadClassroomPp5CompleteExcel,
  downloadClassroomPp5Docx,
} from '../services/pp5CompleteGeneratorService';
import { examMaxScores, getGradingPolicy } from '../services/gradeService';

interface OfficialPp5PrintLayoutProps {
  summary: ClassroomExportSummary;
  onClose: () => void;
}

export const OfficialPp5PrintLayout: React.FC<OfficialPp5PrintLayoutProps> = ({
  summary,
  onClose,
}) => {
  const [printMode, setPrintMode] = useState<'score_sheet' | 'full_booklet'>('score_sheet');
  const exam = examMaxScores(summary.classroom);
  const weights = getGradingPolicy(summary.classroom);

  const totalStudents = summary.rows.length;
  const isFemale = (prefix: string) => (
    prefix.includes('หญิง') || prefix.includes('นาง') || prefix.includes('ด.ญ.')
  );
  const femaleCount = summary.rows.filter((r) => isFemale(r.prefix)).length;
  const maleCount = totalStudents - femaleCount;
  const msCount = summary.rows.filter((r) => r.attendanceStatus === 'มส').length;
  const rCount = summary.rows.filter((r) => r.evaluationText === 'คะแนนยังไม่ครบ').length;

  const charCounts = {
    3: summary.rows.filter((r) => r.characteristicsScore === 3).length,
    2: summary.rows.filter((r) => r.characteristicsScore === 2).length,
    1: summary.rows.filter((r) => r.characteristicsScore === 1).length,
    0: summary.rows.filter((r) => r.characteristicsScore === 0).length,
  };
  const readCounts = {
    3: summary.rows.filter((r) => r.readingThinkingScore === 3).length,
    2: summary.rows.filter((r) => r.readingThinkingScore === 2).length,
    1: summary.rows.filter((r) => r.readingThinkingScore === 1).length,
    0: summary.rows.filter((r) => r.readingThinkingScore === 0).length,
  };
  const toPct = (n: number) => (totalStudents > 0 ? Math.round((n / totalStudents) * 1000) / 10 : 0);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="pp5-print-container">
      {/* Action Toolbar (ซ่อนเวลาพิมพ์) */}
      <div className="pp5-no-print pp5-action-bar">
        <div className="pp5-action-info">
          <strong>แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน (ปพ.5) — {summary.classroom}</strong>
          <span>
            {summary.subjectTitle} ({summary.subjectCode}) • จำนวน {summary.stats.totalStudents} คน
            {printMode === 'full_booklet' ? ' • พิมพ์เล่มสมบูรณ์ 4 หมวด (หน้าปก+ข้อมูลเวลาเรียน+ตารางคะแนนตัวชี้วัด+คุณลักษณะ/อ่านคิด)' : ' • พิมพ์ตารางสรุปคะแนน A4 แนวนอน'}
          </span>
        </div>

        <div className="pp5-action-buttons">
          <div className="pp5-mode-toggle">
            <button
              type="button"
              className={`pp5-mode-btn ${printMode === 'score_sheet' ? 'active' : ''}`}
              onClick={() => setPrintMode('score_sheet')}
            >
              <TableProperties size={15} /> ตารางคะแนน (A4 แนวนอน)
            </button>
            <button
              type="button"
              className={`pp5-mode-btn ${printMode === 'full_booklet' ? 'active' : ''}`}
              onClick={() => setPrintMode('full_booklet')}
            >
              <BookOpen size={15} /> เล่ม ปพ.5 สมบูรณ์ (ครบทุกหน้า)
            </button>
          </div>

          <button
            type="button"
            className="pp5-btn pp5-btn-excel"
            onClick={() => downloadClassroomPp5CompleteExcel(summary)}
          >
            <FileSpreadsheet size={16} /> โหลด Excel ปพ.5 (9 ชีต)
          </button>
          <button
            type="button"
            className="pp5-btn pp5-btn-word"
            onClick={() => downloadClassroomPp5Docx(summary)}
          >
            <FileText size={16} /> โหลด Word เล่มสมบูรณ์
          </button>
          <button
            type="button"
            className="pp5-btn pp5-btn-primary"
            onClick={handlePrint}
          >
            <Printer size={16} /> สั่งพิมพ์ / บันทึก PDF
          </button>
          <button
            type="button"
            className="pp5-btn pp5-btn-close"
            onClick={onClose}
          >
            <X size={18} /> ปิด
          </button>
        </div>
      </div>

      {/* เนื้อหาการพิมพ์ */}
      {printMode === 'score_sheet' ? (
        /* โหมด 1: ตารางคะแนนมาตรฐาน A4 แนวนอน */
        <div className="pp5-page official-landscape-section">
          <div className="pp5-header">
            <div className="pp5-emblem-space">
              <span className="pp5-thai-garuda">🏫</span>
            </div>
            <h1 className="pp5-title">{summary.schoolName}</h1>
            <h2 className="pp5-subtitle">แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน (ปพ.5)</h2>
            <div className="pp5-meta-grid">
              <div><strong>กลุ่มสาระการเรียนรู้:</strong> {summary.subject === 'is' ? 'การงานอาชีพ (การศึกษาค้นคว้าด้วยตนเอง IS)' : 'วิทยาศาสตร์และเทคโนโลยี'}</div>
              <div><strong>รายวิชา:</strong> {summary.subjectTitle} ({summary.subjectCode})</div>
              <div><strong>ระดับชั้น:</strong> {summary.classroom}</div>
              <div><strong>ภาคเรียน/ปีการศึกษา:</strong> {summary.term}/{summary.academicYear}</div>
              <div><strong>ครูผู้สอน:</strong> {summary.teacherName}</div>
              <div><strong>สังกัด:</strong> {summary.affiliation}</div>
            </div>
          </div>

          {/* ตารางคะแนน */}
          <div className="pp5-table-wrap">
            <table className="pp5-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="w-no">เลขที่</th>
                  <th rowSpan={2} className="w-code">เลขประจำตัว</th>
                  <th rowSpan={2} className="w-name">ชื่อ - นามสกุล</th>
                  {summary.indicators.map((ind) => (
                    <th key={ind.id} colSpan={3} className="w-ind">
                      {ind.code}
                    </th>
                  ))}
                  <th colSpan={4} className="w-col-total">คะแนนเก็บระหว่างเรียน</th>
                  {exam.midterm > 0 && <th rowSpan={2} className="w-exam">กลางภาค<br/>({exam.midterm})</th>}
                  <th rowSpan={2} className="w-exam">ปลายภาค<br/>({exam.final})</th>
                  <th rowSpan={2} className="w-exam">รวมสอบ<br/>({weights.EXAM})</th>
                  <th rowSpan={2} className="w-total">รวม<br/>({weights.TOTAL})</th>
                  <th rowSpan={2} className="w-grade">เกรด</th>
                  <th rowSpan={2} className="w-eval">ผล</th>
                </tr>
                <tr>
                  {summary.indicators.map((ind) => (
                    <React.Fragment key={`sub_${ind.id}`}>
                      <th className="sub-th">K</th>
                      <th className="sub-th">P</th>
                      <th className="sub-th">A</th>
                    </React.Fragment>
                  ))}
                  <th className="sub-th">K ({weights.COLLECTED * weights.K_RATIO})</th>
                  <th className="sub-th">P ({weights.COLLECTED * weights.P_RATIO})</th>
                  <th className="sub-th">A ({weights.COLLECTED * weights.A_RATIO})</th>
                  <th className="sub-th">รวม ({weights.COLLECTED})</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.studentCode}>
                    <td className="text-center">{r.studentNo}</td>
                    <td className="text-center">{r.studentCode}</td>
                    <td className="text-left font-sarabun">{r.fullName}</td>
                    {summary.indicators.map((ind) => {
                      const s = r.indicatorScores[ind.id] || { k: 0, p: 'พอใช้', a: false };
                      return (
                        <React.Fragment key={`${r.studentCode}_${ind.id}`}>
                          <td className="text-center">{s.k}</td>
                          <td className="text-center font-small">{s.p}</td>
                          <td className="text-center">{s.a ? 'ผ' : 'มผ'}</td>
                        </React.Fragment>
                      );
                    })}
                    <td className="text-center">{r.collectedK}</td>
                    <td className="text-center">{r.collectedP}</td>
                    <td className="text-center">{r.collectedA}</td>
                    <td className="text-center font-bold">{r.totalCollected}</td>
                    {exam.midterm > 0 && <td className="text-center">{r.midtermExam}</td>}
                    <td className="text-center">{r.finalExam}</td>
                    <td className="text-center font-bold">{r.totalExam}</td>
                    <td className="text-center font-bold total-cell">{r.totalScore}</td>
                    <td className={`text-center font-bold grade-cell grade-${r.grade.replace('.', '_')}`}>
                      {r.grade}
                    </td>
                    <td className={`text-center eval-cell ${r.isPassed ? 'eval-pass' : 'eval-fail'}`}>
                      {r.evaluationText}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ส่วนสรุปผลสัมฤทธิ์ทางการเรียน */}
          <div className="pp5-summary-section">
            <div className="pp5-summary-box">
              <h3 className="pp5-summary-title">สรุปผลสัมฤทธิ์ทางการเรียน (จำนวนและร้อยละ)</h3>
              <table className="pp5-stat-table">
                <thead>
                  <tr>
                    <th>ระดับผลการเรียน</th>
                    <th>4</th>
                    <th>3.5</th>
                    <th>3</th>
                    <th>2.5</th>
                    <th>2</th>
                    <th>1.5</th>
                    <th>1</th>
                    <th>0</th>
                    <th>ร</th>
                    <th>มส</th>
                    <th>รวม</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>จำนวน (คน)</strong></td>
                    <td>{summary.stats.gradeCounts['4']}</td>
                    <td>{summary.stats.gradeCounts['3.5']}</td>
                    <td>{summary.stats.gradeCounts['3']}</td>
                    <td>{summary.stats.gradeCounts['2.5']}</td>
                    <td>{summary.stats.gradeCounts['2']}</td>
                    <td>{summary.stats.gradeCounts['1.5']}</td>
                    <td>{summary.stats.gradeCounts['1']}</td>
                    <td>{summary.stats.gradeCounts['0']}</td>
                    <td>{rCount}</td>
                    <td>{msCount}</td>
                    <td><strong>{summary.stats.totalStudents}</strong></td>
                  </tr>
                  <tr>
                    <td><strong>ร้อยละ (%)</strong></td>
                    <td>{summary.stats.gradePercentages['4']}%</td>
                    <td>{summary.stats.gradePercentages['3.5']}%</td>
                    <td>{summary.stats.gradePercentages['3']}%</td>
                    <td>{summary.stats.gradePercentages['2.5']}%</td>
                    <td>{summary.stats.gradePercentages['2']}%</td>
                    <td>{summary.stats.gradePercentages['1.5']}%</td>
                    <td>{summary.stats.gradePercentages['1']}%</td>
                    <td>{summary.stats.gradePercentages['0']}%</td>
                    <td>{toPct(rCount)}%</td>
                    <td>{toPct(msCount)}%</td>
                    <td><strong>100%</strong></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="pp5-stat-indicators">
              <div className="stat-card">
                <span className="stat-label">คะแนนเฉลี่ย (X̄)</span>
                <span className="stat-value">{summary.stats.meanScore}</span>
              </div>
              <div className="stat-card">
                <span className="stat-label">ส่วนเบี่ยงเบน (S.D.)</span>
                <span className="stat-value">{summary.stats.sdScore}</span>
              </div>
              <div className="stat-card">
                <span className="stat-label">ได้ระดับ 3 ขึ้นไป</span>
                <span className="stat-value">{summary.stats.qualityCount} คน ({summary.stats.qualityPercentage}%)</span>
              </div>
              <div className="stat-card">
                <span className="stat-label">อัตราการผ่านเกณฑ์</span>
                <span className="stat-value">{summary.stats.passCount} คน ({summary.stats.passPercentage}%)</span>
              </div>
            </div>
          </div>

          {/* ส่วนลงนาม 3 ฝ่าย (บรรทัดวันที่ชิดซ้ายตรงแนวคำว่า "ลงชื่อ" และไม่เติมปีล่วงหน้า) */}
          <div className="pp5-signatures">
            <div className="signature-col">
              <div className="sig-line">ลงชื่อ..................................................</div>
              <div className="sig-name">({COURSE_TEACHER_NAME})</div>
              <div className="sig-role">ครูผู้สอน</div>
              <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
            </div>

            <div className="signature-col">
              <div className="sig-line">ลงชื่อ..................................................</div>
              <div className="sig-name">({ACADEMIC_HEAD_NAME})</div>
              <div className="sig-role">หัวหน้างานวัดและประเมินผล</div>
              <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
            </div>

            <div className="signature-col">
              <div className="sig-line">ลงชื่อ..................................................</div>
              <div className="sig-name">({SCHOOL_DIRECTOR_NAME})</div>
              <div className="sig-role">{SCHOOL_DIRECTOR_TITLE}</div>
              <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
            </div>
          </div>
        </div>
      ) : (
        /* โหมด 2: เล่ม ปพ.5 สมบูรณ์ — หน้าปกแนวตั้ง, ตารางกว้างแนวนอนเฉพาะส่วน */
        <div className="pp5-booklet-container">
          {/* หน้าที่ 1: หน้าปกเล่ม ปพ.5 มาตรฐาน สพฐ. (แนวตั้ง A4) */}
          <div className="pp5-booklet-page pp5-cover-portrait pp5-page-break">
            <div className="pp5-cover-inner">
              <div className="pp5-cover-badge">แบบ ปพ.5</div>
              <div className="pp5-cover-logo">🏫</div>
              <h1 className="pp5-cover-title">แบบบันทึกผลการพัฒนาคุณภาพผู้เรียนประจำรายวิชา (ปพ.5)</h1>
              <h2 className="pp5-cover-sub">
                หลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน พุทธศักราช 2551 (ฉบับปรับปรุง พ.ศ. 2560) • {summary.classroom.startsWith('ป.') ? 'ระดับประถมศึกษา' : 'ระดับมัธยมศึกษาตอนต้น'}
              </h2>

              <div className="pp5-cover-subject-box" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 18px', maxWidth: '880px', padding: '10px 16px', marginBottom: '10px', fontSize: '0.92rem', lineHeight: 1.55 }}>
                <div><strong>สถานศึกษา:</strong> {summary.schoolName}</div>
                <div><strong>สังกัด:</strong> {summary.affiliation}</div>
                <div><strong>กลุ่มสาระการเรียนรู้:</strong> {summary.subject === 'is' ? 'การงานอาชีพ (การศึกษาค้นคว้าด้วยตนเอง IS)' : 'วิทยาศาสตร์และเทคโนโลยี'}</div>
                <div><strong>ระดับชั้น:</strong> {summary.classroom} • <strong>ภาคเรียนที่:</strong> {summary.term}/{summary.academicYear}</div>
                <div><strong>รายวิชา:</strong> {summary.subjectTitle} ({summary.subjectCode})</div>
                <div><strong>เวลาเรียน/หน่วยกิต:</strong> {summary.totalHours} ชั่วโมง/ภาค ({summary.credit} หน่วยกิต)</div>
                <div><strong>ครูผู้สอน:</strong> {summary.teacherName}</div>
                <div><strong>ครูประจำชั้น/ที่ปรึกษา:</strong> {summary.advisorName}</div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>จำนวนนักเรียนทั้งหมด:</strong> {totalStudents} คน (ชาย {maleCount} คน • หญิง {femaleCount} คน)
                </div>
              </div>

              {/* 1. ตารางสรุปผลการเรียน (4 - 0, ร, มส) */}
              <div className="pp5-cover-stats" style={{ maxWidth: '880px', marginBottom: '8px' }}>
                <h3 style={{ margin: '0 0 4px', fontSize: '0.95rem' }}>1. สรุปผลการประเมินระดับผลการเรียน</h3>
                <table className="pp5-stat-table">
                  <thead>
                    <tr>
                      <th>จำนวนนักเรียนทั้งหมด</th>
                      <th>เกรด 4</th>
                      <th>เกรด 3.5</th>
                      <th>เกรด 3</th>
                      <th>เกรด 2.5</th>
                      <th>เกรด 2</th>
                      <th>เกรด 1.5</th>
                      <th>เกรด 1</th>
                      <th>เกรด 0</th>
                      <th>ร</th>
                      <th>มส</th>
                      <th>เฉลี่ย (X̄)</th>
                      <th>S.D.</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>{summary.stats.totalStudents} คน</strong></td>
                      <td>{summary.stats.gradeCounts['4']}</td>
                      <td>{summary.stats.gradeCounts['3.5']}</td>
                      <td>{summary.stats.gradeCounts['3']}</td>
                      <td>{summary.stats.gradeCounts['2.5']}</td>
                      <td>{summary.stats.gradeCounts['2']}</td>
                      <td>{summary.stats.gradeCounts['1.5']}</td>
                      <td>{summary.stats.gradeCounts['1']}</td>
                      <td>{summary.stats.gradeCounts['0']}</td>
                      <td>{rCount}</td>
                      <td>{msCount}</td>
                      <td><strong>{summary.stats.meanScore}</strong></td>
                      <td><strong>{summary.stats.sdScore}</strong></td>
                    </tr>
                    <tr>
                      <td><strong>คิดเป็นร้อยละ (%)</strong></td>
                      <td>{summary.stats.gradePercentages['4']}%</td>
                      <td>{summary.stats.gradePercentages['3.5']}%</td>
                      <td>{summary.stats.gradePercentages['3']}%</td>
                      <td>{summary.stats.gradePercentages['2.5']}%</td>
                      <td>{summary.stats.gradePercentages['2']}%</td>
                      <td>{summary.stats.gradePercentages['1.5']}%</td>
                      <td>{summary.stats.gradePercentages['1']}%</td>
                      <td>{summary.stats.gradePercentages['0']}%</td>
                      <td>{toPct(rCount)}%</td>
                      <td>{toPct(msCount)}%</td>
                      <td colSpan={2}><strong>ระดับ 3 ขึ้นไป: {summary.stats.qualityPercentage}%</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 2. ตารางสรุปคุณลักษณะอันพึงประสงค์ และการอ่าน คิดวิเคราะห์ และเขียนสื่อความ (ตรงตามหน้าปกไฟล์ Excel ต้นฉบับ) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', maxWidth: '880px', margin: '0 auto 10px' }}>
                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: '0.92rem' }}>2. ผลการประเมินคุณลักษณะอันพึงประสงค์</h3>
                  <table className="pp5-stat-table">
                    <thead>
                      <tr>
                        <th>รายการ</th>
                        <th>จำนวนประเมิน</th>
                        <th>ดีเยี่ยม (3)</th>
                        <th>ดี (2)</th>
                        <th>ผ่าน (1)</th>
                        <th>ไม่ผ่าน (0)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>จำนวน (คน)</strong></td>
                        <td>{totalStudents}</td>
                        <td>{charCounts[3]}</td>
                        <td>{charCounts[2]}</td>
                        <td>{charCounts[1]}</td>
                        <td>{charCounts[0]}</td>
                      </tr>
                      <tr>
                        <td><strong>ร้อยละ (%)</strong></td>
                        <td>100%</td>
                        <td>{toPct(charCounts[3])}%</td>
                        <td>{toPct(charCounts[2])}%</td>
                        <td>{toPct(charCounts[1])}%</td>
                        <td>{toPct(charCounts[0])}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: '0.92rem' }}>3. ผลการประเมินการอ่าน คิดวิเคราะห์ และเขียน</h3>
                  <table className="pp5-stat-table">
                    <thead>
                      <tr>
                        <th>รายการ</th>
                        <th>จำนวนประเมิน</th>
                        <th>ดีเยี่ยม (3)</th>
                        <th>ดี (2)</th>
                        <th>ผ่าน (1)</th>
                        <th>ไม่ผ่าน (0)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>จำนวน (คน)</strong></td>
                        <td>{totalStudents}</td>
                        <td>{readCounts[3]}</td>
                        <td>{readCounts[2]}</td>
                        <td>{readCounts[1]}</td>
                        <td>{readCounts[0]}</td>
                      </tr>
                      <tr>
                        <td><strong>ร้อยละ (%)</strong></td>
                        <td>100%</td>
                        <td>{toPct(readCounts[3])}%</td>
                        <td>{toPct(readCounts[2])}%</td>
                        <td>{toPct(readCounts[1])}%</td>
                        <td>{toPct(readCounts[0])}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3. การอนุมัติผลการเรียน (ไม่ตัดข้ามหน้า + บรรทัดวันที่ตรงแนวลงชื่อ) */}
              <div className="pp5-cover-approval">
                <div style={{ fontWeight: 'bold', textAlign: 'center', marginBottom: '8px', fontSize: '0.98rem' }}>
                  การอนุมัติผลการเรียนประจำรายวิชา
                </div>
                <div className="pp5-cover-sig-grid">
                  <div className="signature-col">
                    <div className="sig-line">ลงชื่อ..................................................ครูผู้สอน</div>
                    <div className="sig-name">({COURSE_TEACHER_NAME})</div>
                    <div className="sig-role">ครูผู้สอนรายวิชา {summary.subjectTitle}</div>
                    <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
                  </div>
                  <div className="signature-col">
                    <div className="sig-line">ลงชื่อ..................................................หัวหน้าวิชาการ</div>
                    <div className="sig-name">({ACADEMIC_HEAD_NAME})</div>
                    <div className="sig-role">หัวหน้ากลุ่มสาระ / งานวัดผลการศึกษา</div>
                    <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
                  </div>
                  <div className="signature-col pp5-director-box">
                    <div style={{ fontWeight: 700, marginBottom: '4px', textAlign: 'center' }}>
                      เรียนเสนอเพื่อพิจารณา &nbsp; ☐ อนุมัติ &nbsp; ☐ ไม่อนุมัติ
                    </div>
                    <div className="sig-line">ลงชื่อ..................................................ผู้อำนวยการ</div>
                    <div className="sig-name">({SCHOOL_DIRECTOR_NAME})</div>
                    <div className="sig-role">{SCHOOL_DIRECTOR_TITLE}</div>
                    <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* หน้าที่ 2: ข้อมูลเกี่ยวกับนักเรียนและบันทึกสรุปเวลาเรียน (แนวนอนเฉพาะตารางกว้าง) */}
          <div className="pp5-booklet-page official-landscape-section pp5-page-break">
            <h2 className="pp5-booklet-h2">หมวดที่ 1: ข้อมูลเกี่ยวกับนักเรียนและสรุปเวลาเรียน ({summary.classroom} • เวลาเรียนเต็ม {summary.totalHours} ชั่วโมง)</h2>
            <table className="pp5-table" style={{ fontSize: '0.82rem' }}>
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>เลขประจำตัว</th>
                  <th>เลขประจำตัวประชาชน 13 หลัก</th>
                  <th>ชื่อ - นามสกุล</th>
                  <th>เพศ</th>
                  <th>วันเดือนปีเกิด</th>
                  <th>ชื่อบิดา / มารดา</th>
                  <th>เวลาเต็ม</th>
                  <th>มาเรียน</th>
                  <th>ลา</th>
                  <th>ขาด</th>
                  <th>ร้อยละ</th>
                  <th>ผลเวลา</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.studentCode}>
                    <td className="text-center">{r.studentNo}</td>
                    <td className="text-center">{r.studentCode}</td>
                    <td className="text-center" style={{ fontFamily: 'monospace' }}>{r.citizenId || '-'}</td>
                    <td className="text-left font-sarabun">{r.fullName}</td>
                    <td className="text-center">{isFemale(r.prefix) ? 'หญิง' : 'ชาย'}</td>
                    <td className="text-center">{r.birthDate || '-'}</td>
                    <td className="text-left font-small">{r.fatherName || '-'} / {r.motherName || '-'}</td>
                    <td className="text-center">{r.attendanceTotalHours}</td>
                    <td className="text-center font-bold">{r.attendancePresent}</td>
                    <td className="text-center">{r.attendanceSick}</td>
                    <td className="text-center">{r.attendanceAbsent}</td>
                    <td className="text-center font-bold">{r.attendancePercentage}%</td>
                    <td className={`text-center font-bold ${r.attendanceStatus === 'ผ่าน' ? 'eval-pass' : 'eval-fail'}`}>
                      {r.attendanceStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* หน้าที่ 3: โครงสร้างตัวชี้วัดและตารางสรุปคะแนนรายตัวชี้วัด (แนวนอนเฉพาะตารางกว้าง) */}
          <div className="pp5-booklet-page official-landscape-section pp5-page-break">
            <h2 className="pp5-booklet-h2">หมวดที่ 2: โครงสร้างตัวชี้วัดและสรุปคะแนนผลการเรียนรู้รายตัวชี้วัด ({summary.subjectTitle} {summary.subjectCode})</h2>
            <div style={{ marginBottom: '8px', fontSize: '0.8rem', display: 'flex', flexWrap: 'wrap', gap: '6px 14px', background: '#f8fafc', padding: '6px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
              {summary.indicators.map((ind, idx) => (
                <span key={ind.id}>
                  <strong>{idx + 1}. {ind.code}:</strong> {ind.title}
                </span>
              ))}
            </div>
            <table className="pp5-table" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th rowSpan={2}>เลขที่</th>
                  <th rowSpan={2}>เลขประจำตัว</th>
                  <th rowSpan={2}>ชื่อ - นามสกุล</th>
                  {summary.indicators.map((ind) => (
                    <th key={`bk_${ind.id}`} colSpan={3}>{ind.code}</th>
                  ))}
                  <th colSpan={4}>คะแนนเก็บระหว่างเรียน</th>
                  {exam.midterm > 0 && <th rowSpan={2}>กลางภาค<br/>({exam.midterm})</th>}
                  <th rowSpan={2}>ปลายภาค<br/>({exam.final})</th>
                  <th rowSpan={2}>รวม {weights.TOTAL}</th>
                  <th rowSpan={2}>เกรด</th>
                  <th rowSpan={2}>ผลตัดสิน</th>
                </tr>
                <tr>
                  {summary.indicators.map((ind) => (
                    <React.Fragment key={`bk_sub_${ind.id}`}>
                      <th className="sub-th">K</th>
                      <th className="sub-th">P</th>
                      <th className="sub-th">A</th>
                    </React.Fragment>
                  ))}
                  <th className="sub-th">K ({weights.COLLECTED * weights.K_RATIO})</th>
                  <th className="sub-th">P ({weights.COLLECTED * weights.P_RATIO})</th>
                  <th className="sub-th">A ({weights.COLLECTED * weights.A_RATIO})</th>
                  <th className="sub-th">รวม ({weights.COLLECTED})</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={`bk_row_${r.studentCode}`}>
                    <td className="text-center">{r.studentNo}</td>
                    <td className="text-center">{r.studentCode}</td>
                    <td className="text-left font-sarabun">{r.fullName}</td>
                    {summary.indicators.map((ind) => {
                      const s = r.indicatorScores[ind.id] || { k: 0, p: 'พอใช้', a: false };
                      return (
                        <React.Fragment key={`bk_cell_${r.studentCode}_${ind.id}`}>
                          <td className="text-center">{s.k}</td>
                          <td className="text-center font-small">{s.p}</td>
                          <td className="text-center">{s.a ? 'ผ' : 'มผ'}</td>
                        </React.Fragment>
                      );
                    })}
                    <td className="text-center">{r.collectedK}</td>
                    <td className="text-center">{r.collectedP}</td>
                    <td className="text-center">{r.collectedA}</td>
                    <td className="text-center font-bold">{r.totalCollected}</td>
                    {exam.midterm > 0 && <td className="text-center">{r.midtermExam}</td>}
                    <td className="text-center">{r.finalExam}</td>
                    <td className="text-center font-bold">{r.totalScore}</td>
                    <td className="text-center font-bold grade-cell">{r.grade}</td>
                    <td className={`text-center font-bold ${r.isPassed ? 'eval-pass' : 'eval-fail'}`}>{r.evaluationText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* หน้าที่ 4: แบบประเมินคุณลักษณะอันพึงประสงค์ 8 ข้อ และการอ่าน คิดวิเคราะห์ และเขียน 5 ข้อ (แนวนอน) */}
          <div className="pp5-booklet-page official-landscape-section">
            <h2 className="pp5-booklet-h2">หมวดที่ 3: แบบประเมินคุณลักษณะอันพึงประสงค์ (8 ข้อ) และการอ่าน คิดวิเคราะห์ และเขียน (5 ข้อ)</h2>
            <table className="pp5-table" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th rowSpan={2}>เลขที่</th>
                  <th rowSpan={2}>เลขประจำตัว</th>
                  <th rowSpan={2}>ชื่อ - นามสกุล</th>
                  <th colSpan={9}>คุณลักษณะอันพึงประสงค์ 8 ประการ (ระดับ 0-3)</th>
                  <th colSpan={6}>การอ่าน คิดวิเคราะห์ และเขียน 5 ข้อ (ระดับ 0-3)</th>
                  <th rowSpan={2}>สมรรถนะสำคัญ</th>
                </tr>
                <tr>
                  <th className="sub-th">1</th>
                  <th className="sub-th">2</th>
                  <th className="sub-th">3</th>
                  <th className="sub-th">4</th>
                  <th className="sub-th">5</th>
                  <th className="sub-th">6</th>
                  <th className="sub-th">7</th>
                  <th className="sub-th">8</th>
                  <th className="sub-th">สรุป</th>
                  <th className="sub-th">1</th>
                  <th className="sub-th">2</th>
                  <th className="sub-th">3</th>
                  <th className="sub-th">4</th>
                  <th className="sub-th">5</th>
                  <th className="sub-th">สรุป</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => {
                  const cScore = r.characteristicsScore;
                  const rScore = r.readingThinkingScore;
                  const compScore = r.competencyScore;
                  const qualText = (v: 3 | 2 | 1 | 0 | null) => (
                    v === null ? '-' : v === 3 ? 'ดีเยี่ยม' : v === 2 ? 'ดี' : v === 1 ? 'ผ่าน' : 'ไม่ผ่าน'
                  );
                  const qualClass = (v: 3 | 2 | 1 | 0 | null) => (
                    v === null ? '' : v >= 1 ? 'eval-pass' : 'eval-fail'
                  );
                  const cDisplay = cScore === null ? '-' : cScore;
                  const rDisplay = rScore === null ? '-' : rScore;
                  return (
                    <tr key={`attr_${r.studentCode}`}>
                      <td className="text-center">{r.studentNo}</td>
                      <td className="text-center">{r.studentCode}</td>
                      <td className="text-left font-sarabun">{r.fullName}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className="text-center">{cDisplay}</td>
                      <td className={`text-center font-bold ${qualClass(cScore)}`}>{qualText(cScore)}</td>
                      <td className="text-center">{rDisplay}</td>
                      <td className="text-center">{rDisplay}</td>
                      <td className="text-center">{rDisplay}</td>
                      <td className="text-center">{rDisplay}</td>
                      <td className="text-center">{rDisplay}</td>
                      <td className={`text-center font-bold ${qualClass(rScore)}`}>{qualText(rScore)}</td>
                      <td className={`text-center font-bold ${qualClass(compScore)}`}>{qualText(compScore)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <style>{`
        .pp5-print-container {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: #f1f5f9;
          z-index: 99999;
          overflow-y: auto;
          font-family: 'TH Sarabun New', 'Sarabun', -apple-system, sans-serif;
          color: #0f172a;
        }

        .pp5-action-bar {
          position: sticky;
          top: 0;
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: #1e293b;
          color: white;
          padding: 12px 24px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          z-index: 10;
          flex-wrap: wrap;
          gap: 12px;
        }

        .pp5-action-info strong {
          font-size: 1.1rem;
          display: block;
        }

        .pp5-action-info span {
          font-size: 0.85rem;
          color: #94a3b8;
        }

        .pp5-action-buttons {
          display: flex;
          gap: 8px;
          align-items: center;
          flex-wrap: wrap;
        }

        .pp5-mode-toggle {
          display: flex;
          background: #0f172a;
          padding: 3px;
          border-radius: 8px;
          margin-right: 4px;
        }

        .pp5-mode-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 11px;
          border-radius: 6px;
          font-size: 0.82rem;
          font-weight: 600;
          border: none;
          cursor: pointer;
          background: transparent;
          color: #94a3b8;
          transition: all 0.15s;
        }

        .pp5-mode-btn.active {
          background: #3b82f6;
          color: white;
        }

        .pp5-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 13px;
          border-radius: 8px;
          font-size: 0.88rem;
          font-weight: 600;
          cursor: pointer;
          border: none;
          transition: all 0.15s;
        }

        .pp5-btn-excel { background: #10b981; color: white; }
        .pp5-btn-excel:hover { background: #059669; }

        .pp5-btn-word { background: #2563eb; color: white; }
        .pp5-btn-word:hover { background: #1d4ed8; }

        .pp5-btn-primary { background: #22c55e; color: white; }
        .pp5-btn-primary:hover { background: #16a34a; }

        .pp5-btn-close { background: #ef4444; color: white; }
        .pp5-btn-close:hover { background: #dc2626; }

        .pp5-page {
          background: white;
          width: 297mm;
          min-height: 210mm;
          margin: 20px auto;
          padding: 15mm 15mm;
          box-shadow: 0 4px 20px rgba(0,0,0,0.1);
          box-sizing: border-box;
        }

        .pp5-booklet-container {
          max-width: 297mm;
          margin: 20px auto;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .pp5-booklet-page {
          background: white;
          padding: 16mm 18mm;
          box-shadow: 0 4px 16px rgba(0,0,0,0.08);
          box-sizing: border-box;
        }

        .pp5-cover-inner {
          border: 3px double #1e293b;
          border-radius: 12px;
          padding: 24px 30px;
          text-align: center;
          position: relative;
        }

        .pp5-cover-badge {
          position: absolute;
          top: 14px;
          right: 18px;
          border: 2px solid #0f172a;
          padding: 3px 12px;
          font-size: 1.1rem;
          font-weight: bold;
        }

        .pp5-cover-logo { font-size: 2.8rem; margin-bottom: 6px; }
        .pp5-cover-title { font-size: 1.8rem; font-weight: bold; margin: 4px 0; }
        .pp5-cover-sub { font-size: 1.15rem; color: #475569; margin: 0 0 18px; }

        .pp5-cover-subject-box {
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          border-radius: 8px;
          padding: 14px 20px;
          text-align: left;
          font-size: 1rem;
          line-height: 1.8;
          max-width: 700px;
          margin: 0 auto 16px;
        }

        .pp5-cover-stats {
          max-width: 700px;
          margin: 0 auto;
        }
        .pp5-cover-stats h3 { font-size: 1.05rem; margin-bottom: 6px; }

        .pp5-booklet-h2 {
          font-size: 1.3rem;
          font-weight: bold;
          border-bottom: 2px solid #1e3a8a;
          padding-bottom: 6px;
          margin-bottom: 12px;
        }

        .pp5-header {
          text-align: center;
          margin-bottom: 12px;
        }

        .pp5-emblem-space {
          font-size: 2rem;
          line-height: 1;
          margin-bottom: 4px;
        }

        .pp5-title {
          font-size: 1.6rem;
          font-weight: bold;
          margin: 0;
          color: #0f172a;
        }

        .pp5-subtitle {
          font-size: 1.25rem;
          font-weight: 600;
          margin: 2px 0 10px;
          color: #334155;
        }

        .pp5-meta-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 4px 16px;
          font-size: 0.95rem;
          text-align: left;
          background: #f8fafc;
          padding: 8px 12px;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
        }

        .pp5-table-wrap {
          margin-top: 10px;
          overflow-x: auto;
        }

        .pp5-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.85rem;
        }

        .pp5-table th, .pp5-table td {
          border: 1px solid #334155;
          padding: 3px 4px;
          line-height: 1.2;
        }

        .pp5-table th {
          background: #f1f5f9;
          font-weight: bold;
          text-align: center;
        }

        .sub-th {
          font-size: 0.75rem;
          background: #f8fafc !important;
        }

        .text-center { text-align: center; }
        .text-left { text-align: left; }
        .font-bold { font-weight: bold; }
        .font-small { font-size: 0.75rem; }

        .grade-cell {
          font-size: 1rem;
        }
        .grade-4 { color: #15803d; background: #f0fdf4; }
        .grade-0 { color: #b91c1c; background: #fef2f2; }

        .eval-pass { color: #15803d; font-weight: 600; }
        .eval-fail { color: #b91c1c; font-weight: 600; }

        .pp5-summary-section {
          display: grid;
          grid-template-columns: 2fr 1fr;
          gap: 16px;
          margin-top: 14px;
          page-break-inside: avoid;
        }

        .pp5-summary-box {
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 8px;
        }

        .pp5-summary-title {
          font-size: 0.95rem;
          font-weight: bold;
          margin: 0 0 6px;
          text-align: center;
        }

        .pp5-stat-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.82rem;
          text-align: center;
        }

        .pp5-stat-table th, .pp5-stat-table td {
          border: 1px solid #94a3b8;
          padding: 4px;
        }

        .pp5-stat-table th {
          background: #f1f5f9;
        }

        .pp5-stat-indicators {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .stat-card {
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          padding: 8px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          text-align: center;
        }

        .stat-label {
          font-size: 0.8rem;
          color: #64748b;
        }

        .stat-value {
          font-size: 1.05rem;
          font-weight: bold;
          color: #0f172a;
          margin-top: 2px;
        }

        .pp5-signatures {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 18px;
          margin-top: 22px;
          justify-items: center;
          font-size: 0.95rem;
          page-break-inside: avoid;
          break-inside: avoid;
        }

        .pp5-cover-approval {
          max-width: 880px;
          margin: 10px auto 0;
          border: 1px solid #000000;
          border-radius: 4px;
          padding: 10px 14px;
          text-align: left;
          font-size: 0.9rem;
          page-break-inside: avoid;
          break-inside: avoid;
        }

        .pp5-cover-sig-grid {
          display: grid;
          grid-template-columns: 1fr 1fr 1.15fr;
          gap: 12px;
          justify-items: center;
          align-items: end;
        }

        .pp5-director-box {
          border-left: 1px solid #000000;
          padding-left: 10px;
        }

        .signature-col {
          display: inline-flex;
          flex-direction: column;
          align-items: stretch;
          text-align: left;
          page-break-inside: avoid;
          break-inside: avoid;
        }

        .sig-line { margin-bottom: 3px; text-align: left; white-space: nowrap; }
        .sig-name { font-weight: 600; text-align: center; }
        .sig-role { color: #334155; margin-top: 2px; text-align: center; }
        .sig-date { font-size: 0.88em; color: #334155; margin-top: 3px; text-align: left; white-space: nowrap; }

        @media print {
          @page {
            size: A4 portrait;
            margin: 2cm 2cm 2cm 3cm;
          }

          @page landscape {
            size: A4 landscape;
            margin: 1.5cm 1.5cm 1.5cm 2.5cm;
          }

          body {
            background: #ffffff !important;
            color: #000000 !important;
          }

          body:has(.pp5-print-container) * {
            visibility: hidden !important;
          }

          .pp5-print-container,
          .pp5-print-container * {
            visibility: visible !important;
            color: #000000 !important;
            font-family: 'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', sans-serif !important;
          }

          .pp5-no-print,
          .pp5-no-print *,
          .pp5-emblem-space,
          .pp5-cover-logo {
            display: none !important;
          }

          .pp5-print-container {
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            padding: 0 !important;
            overflow: visible !important;
            font-size: 16pt !important;
          }

          .pp5-page, .pp5-booklet-page {
            width: 100% !important;
            min-height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            background: #ffffff !important;
          }

          .pp5-booklet-h2 {
            border-bottom: 1.5pt solid #000000 !important;
          }

          .pp5-meta-grid,
          .pp5-cover-subject-box,
          .pp5-summary-box,
          .stat-card {
            background: #ffffff !important;
            border: 1px solid #000000 !important;
            border-radius: 0 !important;
          }

          .pp5-table,
          .pp5-stat-table {
            font-size: 13pt !important;
          }

          .pp5-table thead,
          .pp5-stat-table thead {
            display: table-header-group !important;
          }

          .pp5-table tr,
          .pp5-stat-table tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }

          .pp5-table th,
          .pp5-table td,
          .pp5-stat-table th,
          .pp5-stat-table td {
            border: 1px solid #000000 !important;
            color: #000000 !important;
            background: #ffffff !important;
          }

          .pp5-table th,
          .pp5-stat-table th,
          .sub-th,
          .grade-4 {
            background: #f2f2f2 !important;
          }

          .grade-0,
          .eval-pass,
          .eval-fail {
            background: #ffffff !important;
            color: #000000 !important;
          }

          .pp5-signatures,
          .pp5-cover-approval,
          .signature-col {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }

          .pp5-page-break {
            page-break-after: always;
          }

          .pp5-table th, .pp5-table td {
            border-color: #000 !important;
          }

          .pp5-meta-grid, .pp5-summary-box, .stat-card {
            border-color: #000 !important;
            background: white !important;
          }
        }
      `}</style>
    </div>
  );
};
