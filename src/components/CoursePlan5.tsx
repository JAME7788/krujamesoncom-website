import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Download,
  FileText,
  Printer,
  Save,
} from 'lucide-react';
import {
  buildTechnologyTeachingSchedule,
  PRIMARY_TECHNOLOGY_GRADE_IDS,
  type PrimaryTechnologyGradeId,
  type TechnologyTeachingSchedule,
} from '../data/technologyTeachingSchedule';
import { ACADEMIC_YEAR, COURSE_TEACHER_NAME } from '../services/gradeService';
import {
  COURSE_TEACHER_POSITION,
  OFFICIAL_DATE_DOTS,
  OFFICIAL_FONT_FAMILY,
  SCHOOL_AFFILIATION,
  SCHOOL_DIRECTOR_NAME,
  SCHOOL_DIRECTOR_TITLE,
  SCHOOL_NAME,
  renderOfficialSignatureTableHtml,
} from '../config/schoolProfile';
import {
  fetchTeachingSessions,
  saveTeachingSession,
  type TeachingSession,
  type TeachingSessionStatus,
} from '../services/teachingSessionService';
import { getAdminSession } from '../services/authAdmin';
import './CoursePlan5.css';

type SemesterFilter = 'all' | 1 | 2;

const statusText: Record<TeachingSessionStatus, string> = {
  planned: 'ยังไม่สอน',
  in_progress: 'กำลังสอน',
  completed: 'สอนแล้ว',
  postponed: 'เลื่อน',
  makeup: 'สอนชดเชย',
};

const escapeHtml = (value: string | number) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const buildTeachingScheduleDocumentHtml = (
  schedule: TechnologyTeachingSchedule,
  sessions: TeachingSession[] = [],
) => {
  const unitRows = schedule.units.map((unit) => `
    <tr>
      <td class="center">${unit.no}</td>
      <td>${escapeHtml(unit.title)}</td>
      <td>${escapeHtml(unit.indicators.join(', '))}</td>
      <td>${escapeHtml(unit.keyEvidence)}</td>
      <td class="center">${unit.hours}</td>
    </tr>`).join('');

  const lessonRows = schedule.rows.map((row) => {
    const session = sessions.find((item) => item.period === row.period);
    return `
    <tr>
      <td class="center">${row.period}</td>
      <td class="center">${row.semester}</td>
      <td class="center">สัปดาห์ที่ ${row.week}<br>ตามแผน ${escapeHtml(session?.plannedDate || '')}<br>สอนจริง ${escapeHtml(session?.teachingDate || '...............')}</td>
      <td>หน่วยที่ ${row.unitNo}<br>${escapeHtml(row.unitTitle)}</td>
      <td><strong>${escapeHtml(row.lessonTitle)}</strong><br><small>${escapeHtml(row.learningActivity)}</small></td>
      <td>${escapeHtml(row.indicators.join(', '))}</td>
      <td>${escapeHtml(row.evidence)}<br><small>${escapeHtml(row.assessment)}</small></td>
      <td class="center">1<br><small>${escapeHtml(session?.status || 'planned')}</small></td>
    </tr>`;
  }).join('');

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <title>กำหนดการสอน ${escapeHtml(schedule.courseName)} ${escapeHtml(schedule.gradeLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 2cm 2cm 2cm 3cm; }
    @page SectionPortrait { size: 21.0cm 29.7cm; margin: 2cm 2cm 2cm 3cm; mso-page-orientation: portrait; }
    @page SectionLandscape { size: 29.7cm 21.0cm; margin: 1.5cm 1.5cm 1.5cm 2.5cm; mso-page-orientation: landscape; }
    div.SectionPortrait { page: SectionPortrait; }
    div.SectionLandscape { page: SectionLandscape; }
    body { font-family: ${OFFICIAL_FONT_FAMILY}; color: #000000; background: #ffffff; font-size: 16pt; line-height: 1.35; }
    h1, h2, p { margin: 0; color: #000000; }
    h1 { font-size: 20pt; text-align: center; font-weight: 700; }
    h2 { font-size: 17pt; margin: 14pt 0 6pt; font-weight: 700; page-break-after: avoid; }
    .center { text-align: center; }
    .meta { margin: 6pt auto 12pt; text-align: center; }
    .description { margin: 8pt 0; text-align: justify; text-indent: 36pt; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 6pt; font-size: 15pt; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th, td { border: 1px solid #000000; padding: 4pt 5pt; vertical-align: top; overflow-wrap: anywhere; color: #000000; }
    th { background: #f2f2f2; text-align: center; font-weight: 700; }
    small { color: #000000; }
    .unit-table td:nth-child(1), .unit-table td:nth-child(5) { width: 8%; text-align: center; }
    .schedule-table { font-size: 13pt; }
    .schedule-table th:nth-child(1) { width: 5%; }
    .schedule-table th:nth-child(2) { width: 5%; }
    .schedule-table th:nth-child(3) { width: 10%; }
    .schedule-table th:nth-child(4) { width: 13%; }
    .schedule-table th:nth-child(5) { width: 25%; }
    .schedule-table th:nth-child(6) { width: 11%; }
    .schedule-table th:nth-child(7) { width: 25%; }
    .schedule-table th:nth-child(8) { width: 6%; }
    .score-note { margin-top: 10pt; padding: 8pt; border: 1px solid #000000; background: #f2f2f2; page-break-inside: avoid; break-inside: avoid; }
    .page-break { page-break-before: always; break-before: page; }
    .official-sig-table { width: 100%; border-collapse: collapse; margin-top: 20pt; page-break-inside: avoid; break-inside: avoid; }
    .official-sig-table td { border: none !important; padding: 6pt 8pt; vertical-align: top; text-align: center; background: transparent !important; }
    .official-sig-inner { display: inline-block; text-align: left; min-width: 205pt; font-size: 15pt; line-height: 1.45; color: #000000; }
    .official-sig-name, .official-sig-pos, .official-sig-org { text-align: center; }
    .official-sig-date { text-align: left; white-space: nowrap; }
  </style>
</head>
<body>
  <div class="SectionPortrait">
    <h1>กำหนดการสอน</h1>
    <div class="meta">
      <p>กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี</p>
      <p><strong>รายวิชา ${escapeHtml(schedule.courseName)}</strong> รหัสวิชา ${escapeHtml(schedule.courseCode)}</p>
      <p>${escapeHtml(schedule.fullGradeLabel)} ปีการศึกษา ${ACADEMIC_YEAR} เวลา 40 ชั่วโมง</p>
      <p>ครูผู้สอน ${escapeHtml(COURSE_TEACHER_NAME)} • ${escapeHtml(SCHOOL_NAME)}</p>
      <p>${escapeHtml(SCHOOL_AFFILIATION)}</p>
    </div>
    <h2>คำอธิบายรายวิชา</h2>
    <p class="description">${escapeHtml(schedule.description)}</p>
    <h2>โครงสร้างรายวิชา</h2>
    <table class="unit-table">
      <thead><tr><th>หน่วยที่</th><th>ชื่อหน่วย</th><th>ตัวชี้วัด</th><th>ภาระงาน/หลักฐานสำคัญ</th><th>ชั่วโมง</th></tr></thead>
      <tbody>${unitRows}</tbody>
    </table>
  </div>
  <div class="SectionLandscape page-break">
    <h2>กำหนดการสอนรายชั่วโมง</h2>
    <table class="schedule-table">
      <thead>
        <tr><th>คาบ</th><th>ภาค</th><th>สัปดาห์/วันที่</th><th>หน่วย</th><th>เรื่องและกิจกรรม</th><th>ตัวชี้วัด</th><th>หลักฐานและการประเมิน K/P/A</th><th>ชม.</th></tr>
      </thead>
      <tbody>${lessonRows}</tbody>
    </table>
    <div class="score-note"><strong>โครงสร้างคะแนนประถมศึกษา:</strong> คะแนนเก็บตามตัวชี้วัด 35 คะแนน + สอบปลายภาค 15 คะแนน = 50 คะแนนต่อภาคเรียน (รวม 2 ภาคเรียน = 100 คะแนนตลอดปี ประถมไม่มีช่องสอบกลางภาคในสมุดคะแนน)</div>
    ${renderOfficialSignatureTableHtml([
      { signSuffix: 'ครูผู้สอน', name: COURSE_TEACHER_NAME, position: COURSE_TEACHER_POSITION, organization: SCHOOL_NAME, includeDate: true },
      { signSuffix: 'ผู้อนุมัติ', name: SCHOOL_DIRECTOR_NAME, position: SCHOOL_DIRECTOR_TITLE, includeDate: true },
    ], 2)}
  </div>
</body>
</html>`;
};

const downloadFile = (content: string, type: string, filename: string) => {
  const blob = new Blob(['\ufeff' + content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

const CoursePlan5: React.FC = () => {
  const [gradeId, setGradeId] = useState<PrimaryTechnologyGradeId>('p1');
  const [semester, setSemester] = useState<SemesterFilter>('all');
  const [sessions, setSessions] = useState<TeachingSession[]>([]);
  const [savingPeriod, setSavingPeriod] = useState<number | null>(null);
  const schedule = useMemo(
    () => buildTechnologyTeachingSchedule(gradeId),
    [gradeId],
  );
  const visibleRows = useMemo(
    () => semester === 'all'
      ? schedule.rows
      : schedule.rows.filter((row) => row.semester === semester),
    [schedule, semester],
  );

  useEffect(() => {
    let cancelled = false;
    void fetchTeachingSessions(gradeId)
      .then((items) => {
        if (!cancelled) setSessions(items);
      })
      .catch((error) => {
        console.warn('fetchTeachingSessions failed', error);
      });
    return () => { cancelled = true; };
  }, [gradeId]);

  const updateSession = async (
    period: number,
    patch: Partial<TeachingSession>,
  ) => {
    const current = sessions.find((item) => item.period === period);
    if (!current) return;
    setSavingPeriod(period);
    try {
      const updated = await saveTeachingSession(
        current,
        patch,
        getAdminSession()?.user || 'teacher',
      );
      setSessions((items) => items.map((item) => item.id === updated.id ? updated : item));
    } catch (error) {
      console.warn('saveTeachingSession failed', error);
    } finally {
      setSavingPeriod(null);
    }
  };

  const downloadWord = () => {
    downloadFile(
      buildTeachingScheduleDocumentHtml(schedule, sessions),
      'application/msword;charset=utf-8',
      `กำหนดการสอน_เทคโนโลยี_${schedule.gradeLabel}_ปี${ACADEMIC_YEAR}.doc`,
    );
  };

  const downloadCsv = () => {
    const header = [
      'คาบ',
      'ภาคเรียน',
      'สัปดาห์',
      'วันที่ตามแผน',
      'วันที่สอนจริง',
      'สถานะ',
      'หน่วย',
      'เรื่อง',
      'ตัวชี้วัด',
      'กิจกรรม',
      'หลักฐาน',
      'การประเมิน K/P/A',
      'ชั่วโมง',
    ];
    const rows = schedule.rows.map((row) => {
      const session = sessions.find((item) => item.period === row.period);
      return [
      row.period,
      row.semester,
      row.week,
      session?.plannedDate || '',
      session?.teachingDate || '',
      session?.status || 'planned',
      `หน่วยที่ ${row.unitNo} ${row.unitTitle}`,
      row.lessonTitle,
      row.indicators.join(', '),
      row.learningActivity,
      row.evidence,
      row.assessment,
      1,
      ];
    });
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
      .join('\r\n');
    downloadFile(
      csv,
      'text/csv;charset=utf-8',
      `กำหนดการสอน_เทคโนโลยี_${schedule.gradeLabel}_ปี${ACADEMIC_YEAR}.csv`,
    );
  };

  return (
    <div className="techschedule-shell">
      <header className="techschedule-header">
        <div>
          <span>เอกสารพร้อมใช้ · ปีการศึกษา {ACADEMIC_YEAR}</span>
          <h2><CalendarDays size={25} /> กำหนดการสอนเทคโนโลยี ป.1-6</h2>
          <p>ตารางรายชั่วโมง 1 แผนต่อ 1 คาบ เชื่อมหน่วย ตัวชี้วัด กิจกรรม หลักฐาน และ K/P/A</p>
        </div>
        <div className="techschedule-actions">
          <button type="button" onClick={() => window.print()}><Printer size={17} /> พิมพ์/PDF</button>
          <button type="button" onClick={downloadWord}><Download size={17} /> Word</button>
          <button type="button" onClick={downloadCsv}><Download size={17} /> CSV</button>
        </div>
      </header>

      <div className="techschedule-controls">
        <div className="techschedule-grade-tabs" aria-label="เลือกระดับชั้น">
          {PRIMARY_TECHNOLOGY_GRADE_IDS.map((id) => (
            <button
              type="button"
              key={id}
              className={gradeId === id ? 'active' : ''}
              onClick={() => {
                setGradeId(id);
                setSemester('all');
              }}
            >
              ป.{id.slice(1)}
            </button>
          ))}
        </div>
        <div className="techschedule-semester-tabs" aria-label="เลือกภาคเรียน">
          {([
            ['all', 'ทั้งปี'],
            [1, 'ภาคเรียนที่ 1'],
            [2, 'ภาคเรียนที่ 2'],
          ] as Array<[SemesterFilter, string]>).map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={semester === value ? 'active' : ''}
              onClick={() => setSemester(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <section className="techschedule-formal-heading">
        <p>กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี</p>
        <h3>รายวิชา {schedule.courseName}</h3>
        <p>
          รหัสวิชา {schedule.courseCode} · {schedule.fullGradeLabel} ·
          เวลา {schedule.totalHours} ชั่วโมง · {schedule.weeklySlot}
        </p>
        <p>ครูผู้สอน {COURSE_TEACHER_NAME} · {SCHOOL_NAME} · {SCHOOL_AFFILIATION}</p>
      </section>

      <div className="techschedule-metrics">
        <div><FileText size={20} /><strong>40</strong><span>แผนรายชั่วโมง</span></div>
        <div><BookOpen size={20} /><strong>{schedule.units.length}</strong><span>หน่วยการเรียนรู้</span></div>
        <div><CalendarDays size={20} /><strong>20 + 20</strong><span>คาบต่อภาคเรียน</span></div>
        <div><ClipboardCheck size={20} /><strong>35 + 15</strong><span>50 คะแนน/ภาค (100/ปี)</span></div>
      </div>

      <section className="techschedule-section">
        <h3>คำอธิบายรายวิชา</h3>
        <p className="techschedule-description">{schedule.description}</p>
        <div className="techschedule-focus">
          {schedule.focus.map((item) => <span key={item}>{item}</span>)}
        </div>
      </section>

      <section className="techschedule-section">
        <h3>โครงสร้างรายวิชา</h3>
        <div className="techschedule-table-wrap">
          <table className="techschedule-unit-table">
            <thead>
              <tr>
                <th>หน่วยที่</th>
                <th>ชื่อหน่วย</th>
                <th>ตัวชี้วัด</th>
                <th>ภาระงาน/หลักฐานสำคัญ</th>
                <th>ชั่วโมง</th>
              </tr>
            </thead>
            <tbody>
              {schedule.units.map((unit) => (
                <tr key={unit.no}>
                  <td>{unit.no}</td>
                  <td><strong>{unit.title}</strong></td>
                  <td>{unit.indicators.join(', ')}</td>
                  <td>{unit.keyEvidence}</td>
                  <td><strong>{unit.hours}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>รวมตลอดปี</td><td>40</td></tr></tfoot>
          </table>
        </div>
      </section>

      <section className="techschedule-section techschedule-landscape-section">
        <div className="techschedule-section-title">
          <div>
            <h3>กำหนดการสอนรายชั่วโมง</h3>
            <p>แสดง {visibleRows.length} คาบ · วันที่ สถานะ เลื่อน และสอนชดเชยบันทึกลง Firebase</p>
          </div>
          <span>{semester === 'all' ? 'ทั้งปี' : `ภาคเรียนที่ ${semester}`}</span>
        </div>
        <div className="techschedule-table-wrap">
          <table className="techschedule-hour-table">
            <thead>
              <tr>
                <th>คาบ</th>
                <th>สัปดาห์/วันที่</th>
                <th>หน่วย</th>
                <th>เรื่องและกิจกรรม</th>
                <th>ตัวชี้วัด</th>
                <th>หลักฐานและการประเมิน K/P/A</th>
                <th>สถานะจริง</th>
                <th>ชม.</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.period} className={row.period === 20 || row.period === 40 ? 'exam-row' : ''}>
                  <td><strong>{row.period}</strong><small>ภาค {row.semester}</small></td>
                  <td>
                    สัปดาห์ที่ {row.week}
                    <small>ตามแผน {sessions.find((item) => item.period === row.period)?.plannedDate || '-'}</small>
                    <small className="techschedule-print-only">
                      สอนจริง {sessions.find((item) => item.period === row.period)?.teachingDate || '......./......./.......'}
                    </small>
                    <input
                      type="date"
                      className="no-print"
                      value={sessions.find((item) => item.period === row.period)?.teachingDate || ''}
                      onChange={(event) => void updateSession(row.period, { teachingDate: event.target.value })}
                      aria-label={`วันที่สอนจริงคาบ ${row.period}`}
                    />
                  </td>
                  <td><strong>หน่วยที่ {row.unitNo}</strong><small>{row.unitTitle}</small></td>
                  <td><strong>{row.lessonTitle}</strong><small>{row.learningActivity}</small></td>
                  <td>{row.indicators.join(', ')}</td>
                  <td>{row.evidence}<small>{row.assessment}</small></td>
                  <td>
                    <span className="techschedule-print-only">
                      {statusText[sessions.find((item) => item.period === row.period)?.status || 'planned']}
                    </span>
                    <select
                      className="no-print"
                      value={sessions.find((item) => item.period === row.period)?.status || 'planned'}
                      onChange={(event) => void updateSession(row.period, {
                        status: event.target.value as TeachingSessionStatus,
                        completedAt: event.target.value === 'completed' ? Date.now() : undefined,
                      })}
                      aria-label={`สถานะคาบ ${row.period}`}
                    >
                      <option value="planned">ยังไม่สอน</option>
                      <option value="in_progress">กำลังสอน</option>
                      <option value="completed">สอนแล้ว</option>
                      <option value="postponed">เลื่อน</option>
                      <option value="makeup">สอนชดเชย</option>
                    </select>
                    {savingPeriod === row.period && <small><Save size={12} /> กำลังบันทึก</small>}
                  </td>
                  <td>1</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="techschedule-score-note">
        <strong>การวัดและประเมินผลประถม 50 คะแนน/ภาค (100 คะแนนตลอดปี)</strong>
        <span>คะแนนเก็บตามตัวชี้วัด 35 คะแนน/ภาค</span>
        <span>สอบปลายภาคของเทอม 15 คะแนน/ภาค</span>
        <p>ประถมศึกษาไม่มีช่องสอบกลางภาคในสมุดคะแนน (รวม 2 ภาคเรียน 70 + 30 = 100 คะแนนตลอดปี) โดยหลักฐานรายคาบส่งต่อการเก็บคะแนน K/P/A ตามตัวชี้วัดในสมุดคะแนนของเว็บ</p>
      </section>

      <div className="official-sig-grid cols-2 techschedule-print-signatures">
        <div className="official-sig-item">
          <div>ลงชื่อ..................................................ครูผู้สอน</div>
          <div className="sig-center">({COURSE_TEACHER_NAME})</div>
          <div className="sig-center">ตำแหน่ง {COURSE_TEACHER_POSITION}</div>
          <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
        </div>
        <div className="official-sig-item">
          <div>ลงชื่อ..................................................ผู้อนุมัติ</div>
          <div className="sig-center">({SCHOOL_DIRECTOR_NAME})</div>
          <div className="sig-center">{SCHOOL_DIRECTOR_TITLE}</div>
          <div className="sig-date">{OFFICIAL_DATE_DOTS}</div>
        </div>
      </div>
    </div>
  );
};

export default CoursePlan5;
