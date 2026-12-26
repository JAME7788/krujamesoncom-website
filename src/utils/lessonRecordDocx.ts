// สร้างไฟล์ Word ของ "บันทึกผลหลังการจัดกิจกรรมการเรียนรู้"
// ตามแบบฟอร์มราชการของโรงเรียนบ้านคลองมดแดง (ไฟล์ตัวอย่างบันทึกหลังสอน 2569)
//
// เรียงหัวข้อและถ้อยคำให้ตรงต้นฉบับ เพื่อให้ครูเปิดใน Word แล้วแก้ต่อหรือส่งได้เลย
// ใช้ได้กับทุกชั้นและทุกคาบ ไม่ผูกกับข้อมูลชุดใดชุดหนึ่ง

import {
  buildDocx,
  buildOfficialSignatureDocxTable,
  downloadBlob,
  type DocxBlock,
  type DocxOptions,
} from './docxWriter';
import {
  COURSE_TEACHER_NAME,
  COURSE_TEACHER_POSITION,
  DEPUTY_DIRECTOR_NAME,
  DEPUTY_DIRECTOR_TITLE,
  SCHOOL_DIRECTOR_NAME,
  SCHOOL_NAME,
} from '../config/schoolProfile';

/** ระยะขอบกระดาษตรงตามไฟล์ต้นฉบับโรงเรียน (`ไฟล์ตัวอย่างบันทึกหลังสอน 2569.docx`) เพื่อให้ครบ 1 หน้า A4 พอดี */
export const LESSON_RECORD_DOCX_OPTIONS: DocxOptions = {
  orientation: 'portrait',
  marginsTwips: {
    top: 680,
    right: 1417,
    bottom: 426,
    left: 1622,
  },
};

export interface LessonRecordDocData {
  courseName: string;
  gradeLabel: string;        // เช่น "1" สำหรับ ป.1 หรือ "ม.1" สำหรับ ม.1
  classroom?: string;        // เช่น "ป.1", "ม.1" — ใช้ระบุระดับประถม/มัธยมให้ถูกต้อง
  levelLabel?: string;       // กำหนดคำนำหน้าระดับชั้นเองได้ เช่น "ชั้นมัธยมศึกษาปีที่"
  unitNo: number | string;
  unitTitle: string;
  planNo: number | string;
  planTitle: string;
  week: number | string;
  day: string;
  month: string;
  buddhistYear: string;
  semester: number | string;
  academicYear: string;
  totalStudents: number;
  passedCount: number;
  summary: string;
  problems: string;
  improvements: string;
  teacherName: string;
  teacherPosition: string;
  deputyName: string;
  directorName: string;
  schoolName: string;
}

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

/** แปลงวันที่ ISO เป็น วัน / เดือนไทย / พ.ศ. สำหรับเติมลงช่องว่างของแบบฟอร์ม */
export const splitIsoToThai = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return { day: '', month: '', buddhistYear: '' };
  return {
    day: String(d),
    month: THAI_MONTHS[m - 1] || '',
    buddhistYear: String(y + 543),
  };
};

export const percentOf = (count: number, total: number): string => {
  if (!total || total <= 0) return '-';
  return (Math.round((count / total) * 1000) / 10).toFixed(1);
};

/** ช่องว่างที่ต้องขีดเส้นใต้ในแบบฟอร์ม — ถ้าไม่มีค่าให้เว้นเป็นจุดไข่ปลาเหมือนต้นฉบับ */
const blank = (value: string | number | undefined, dots = 20) => {
  const text = value === undefined || value === null || value === '' ? '' : String(value);
  if (!text) return { text: '.'.repeat(dots) };
  return { text: ` ${text} `, underline: true };
};

const label = (text: string, bold = false) => ({ text, bold });

const resolveGradeLevel = (data: LessonRecordDocData): { prefix: string; gradeNo: string } => {
  const rawClassroom = (data.classroom || '').trim();
  const rawGrade = (data.gradeLabel || '').trim();
  const isSecondary = data.levelLabel
    ? data.levelLabel.includes('มัธยม')
    : rawClassroom.startsWith('ม.') || rawGrade.startsWith('ม.');
  const prefix = data.levelLabel || (isSecondary ? 'ชั้นมัธยมศึกษาปีที่' : 'ชั้นประถมศึกษาปีที่');
  const gradeNo = rawGrade.replace(/^(ป\.|ม\.)\s*/, '') || rawClassroom.replace(/^(ป\.|ม\.)\s*/, '');
  return { prefix, gradeNo };
};

export const buildLessonRecordParagraphs = (
  data: LessonRecordDocData,
): DocxBlock[] => {
  const failed = Math.max(0, data.totalStudents - data.passedCount);
  const passPct = percentOf(data.passedCount, data.totalStudents);
  const failPct = percentOf(failed, data.totalStudents);
  const { prefix: gradePrefix, gradeNo } = resolveGradeLevel(data);
  // ตัดระดับชั้นซ้ำท้ายชื่อรายวิชา เช่น "เทคโนโลยี (วิทยาการคำนวณ) ป.1" -> "เทคโนโลยี (วิทยาการคำนวณ)"
  const cleanCourseName = (data.courseName || '')
    .replace(/\s*(?:ป\.|ม\.)\s*\d+\s*$/, '')
    .trim();
  const teacherName = data.teacherName || COURSE_TEACHER_NAME;
  const teacherPos = data.teacherPosition || COURSE_TEACHER_POSITION;
  const deputyName = data.deputyName || DEPUTY_DIRECTOR_NAME;
  const directorName = data.directorName || SCHOOL_DIRECTOR_NAME;
  const schoolName = data.schoolName || SCHOOL_NAME;
  const LS = 204; // ระยะห่างบรรทัดตรงตามต้นฉบับ 2569 (ครบ 1 หน้า A4 พอดีแม้กรอกข้อความยาว)
  const FS = 15.5;

  return [
    // หัวแบบฟอร์ม 5 บรรทัด: จัดกึ่งกลางทุกบรรทัดเหมือนต้นฉบับ `ไฟล์ตัวอย่างบันทึกหลังสอน 2569.docx`
    {
      runs: [label('บันทึกผลหลังการจัดกิจกรรมการเรียนรู้', true)],
      align: 'center',
      fontSize: 16,
      spaceAfter: 0,
      lineSpacing: LS,
      keepNext: true,
    },
    {
      runs: [
        label('รายวิชา ', true), blank(cleanCourseName, 26),
        label(`  ${gradePrefix} `, true), blank(gradeNo, 6),
      ],
      align: 'center',
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
      keepNext: true,
    },
    {
      runs: [
        label('หน่วยการเรียนรู้ที่ ', true), blank(data.unitNo, 5),
        label(' เรื่อง ', true), blank(data.unitTitle, 42),
      ],
      align: 'center',
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
      keepNext: true,
    },
    {
      runs: [
        label('แผนการจัดการเรียนรู้ที่ ', true), blank(data.planNo, 5),
        label(' เรื่อง ', true), blank(data.planTitle, 42),
      ],
      align: 'center',
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
      keepNext: true,
    },
    {
      runs: [
        label('สัปดาห์ที่ ', true), blank(data.week, 5),
        label(' วันที่ ', true), blank(data.day, 5),
        label(' เดือน ', true), blank(data.month, 12),
        label(' พ.ศ. ', true), blank(data.buddhistYear, 6),
        label(' ภาคเรียนที่ ', true), blank(data.semester, 4),
        label(' ปีการศึกษา ', true), blank(data.academicYear, 6),
      ],
      align: 'center',
      fontSize: FS,
      spaceAfter: 40,
      lineSpacing: LS,
    },

    // 1. ผลการจัดการเรียนรู้ (ตารางไร้เส้นจัดแนวคอลัมน์ "คน" และ "คิดเป็นร้อยละ" ตรงกันเหมือนต้นฉบับ)
    { runs: [label('1. ผลการจัดการเรียนรู้', true)], fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      kind: 'table',
      border: 'none',
      compact: true,
      colWidthsTwips: [5400, 3400],
      fontSize: FS,
      spaceAfter: 0,
      rows: [
        {
          cells: [
            {
              paragraphs: [{
                runs: [label('นักเรียนจำนวน '), blank(data.totalStudents, 18), label(' คน')],
                indentLeft: 420,
                spaceAfter: 0,
                lineSpacing: LS,
              }],
            },
            { text: '' },
          ],
        },
        {
          cells: [
            {
              paragraphs: [{
                runs: [label('ผ่านจุดประสงค์การเรียนรู้ '), blank(data.passedCount, 12), label(' คน')],
                indentLeft: 420,
                spaceAfter: 0,
                lineSpacing: LS,
              }],
            },
            {
              paragraphs: [{
                runs: [label('คิดเป็นร้อยละ '), blank(passPct, 12)],
                spaceAfter: 0,
                lineSpacing: LS,
              }],
            },
          ],
        },
        {
          cells: [
            {
              paragraphs: [{
                runs: [label('ไม่ผ่านจุดประสงค์การเรียนรู้ '), blank(failed, 12), label(' คน')],
                indentLeft: 420,
                spaceAfter: 0,
                lineSpacing: LS,
              }],
            },
            {
              paragraphs: [{
                runs: [label('คิดเป็นร้อยละ '), blank(failPct, 12)],
                spaceAfter: 0,
                lineSpacing: LS,
              }],
            },
          ],
        },
      ],
    },

    { runs: [label('2. สรุปผลการจัดการเรียนรู้', true)], fontSize: FS, spaceBefore: 40, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label(data.summary || '.'.repeat(118))],
      indentFirstLine: 567,
      align: 'left',
      fontSize: FS,
      spaceAfter: 40,
      lineSpacing: LS,
    },

    { runs: [label('3. ปัญหาและอุปสรรคระหว่างการจัดกิจกรรมการสอน', true)], fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label(data.problems || '.'.repeat(118))],
      indentFirstLine: 567,
      align: 'left',
      fontSize: FS,
      spaceAfter: 40,
      lineSpacing: LS,
    },

    { runs: [label('4. การปรับปรุงและพัฒนา', true)], fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label(data.improvements || '.'.repeat(118))],
      indentFirstLine: 567,
      align: 'left',
      fontSize: FS,
      spaceAfter: 60,
      lineSpacing: LS,
    },

    // ลายเซ็นครูผู้สอนฝั่งขวา (ตรงต้นฉบับ 2569 — ไม่ซ้ำวันที่เพราะระบุวันที่สอนไว้ที่ส่วนหัวแล้ว)
    buildOfficialSignatureDocxTable(
      [
        {
          signSuffix: 'ครูผู้สอน',
          name: teacherName,
          position: teacherPos,
          includeDate: false,
        },
      ],
      { fontSize: FS, compact: true, lineSpacing: LS },
    ),

    // ความคิดเห็น (หัวหน้ากลุ่มสาระการเรียนรู้ / หรือผู้ที่ได้รับมอบหมาย)
    {
      runs: [label('ความคิดเห็น (หัวหน้ากลุ่มสาระการเรียนรู้ / หรือผู้ที่ได้รับมอบหมาย)', true)],
      fontSize: FS,
      spaceBefore: 40,
      spaceAfter: 0,
      lineSpacing: LS,
      keepNext: true,
    },
    { runs: [label('ได้ทำการตรวจแผนการจัดการเรียนรู้แล้วมีความคิดเห็นดังนี้')], indentLeft: 420, fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    { runs: [label('1. เป็นแผนการจัดการเรียนรู้ที่', true)], indentLeft: 420, fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      kind: 'table',
      border: 'none',
      compact: true,
      colWidthsTwips: [3600, 5200],
      fontSize: FS,
      spaceAfter: 0,
      rows: [
        {
          cells: [
            { paragraphs: [{ runs: [label('☐  ดีมาก')], indentLeft: 840, spaceAfter: 0, lineSpacing: LS }] },
            { paragraphs: [{ runs: [label('☐  ดี')], spaceAfter: 0, lineSpacing: LS }] },
          ],
        },
        {
          cells: [
            { paragraphs: [{ runs: [label('☐  พอใช้')], indentLeft: 840, spaceAfter: 0, lineSpacing: LS }] },
            { paragraphs: [{ runs: [label('☐  ต้องปรับปรุง')], spaceAfter: 0, lineSpacing: LS }] },
          ],
        },
      ],
    },
    { runs: [label('2. การจัดกิจกรรมการเรียนรู้ได้นำเอากระบวนการเรียนรู้', true)], indentLeft: 420, fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label('☐  ที่เน้นผู้เรียนเป็นสำคัญ ใช้ในการสอนได้อย่างเหมาะสม')],
      indentLeft: 840,
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
    },
    {
      runs: [label('☐  ที่ยังไม่เน้นผู้เรียนเป็นสำคัญ ควรปรับปรุงพัฒนาต่อไป')],
      indentLeft: 840,
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
    },
    { runs: [label('3. เป็นแผนการจัดการเรียนรู้ที่', true)], indentLeft: 420, fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label('☐  นำไปใช้ในการสอนได้')],
      indentLeft: 840,
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
    },
    {
      runs: [label('☐  ควรปรับปรุงก่อนนำไปใช้')],
      indentLeft: 840,
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
    },
    { runs: [label('4. ข้อเสนอแนะอื่นๆ', true)], indentLeft: 420, fontSize: FS, spaceAfter: 0, lineSpacing: LS, keepNext: true },
    {
      runs: [label('........................................................................................................................................')],
      fontSize: FS,
      spaceAfter: 0,
      lineSpacing: LS,
    },
    {
      runs: [label('........................................................................................................................................')],
      fontSize: FS,
      spaceAfter: 60,
      lineSpacing: LS,
    },

    // ลายเซ็นรองผู้อำนวยการ + ผู้อำนวยการ (ตรงต้นฉบับ 2569 เป๊ะ)
    buildOfficialSignatureDocxTable(
      [
        {
          name: deputyName,
          position: DEPUTY_DIRECTOR_TITLE,
          omitPositionPrefix: true,
          organization: schoolName,
          includeDate: false,
        },
        {
          name: directorName,
          position: 'ผู้อำนวยการสถานศึกษา',
          omitPositionPrefix: true,
          organization: schoolName,
          includeDate: false,
        },
      ],
      { fontSize: FS, compact: true, lineSpacing: LS },
    ),
  ];
};

/** ดาวน์โหลดบันทึกหลังสอนเป็นไฟล์ Word จริง หลายคาบรวมเป็นไฟล์เดียว ขึ้นหน้าใหม่ทุกคาบ (1 คาบ = 1 หน้า A4 ตรงต้นฉบับ) */
export const downloadLessonRecordDocx = (
  records: LessonRecordDocData[],
  filename: string,
) => {
  const blocks: DocxBlock[] = [];
  records.forEach((record, index) => {
    if (index > 0) blocks.push('__PAGEBREAK__');
    blocks.push(...buildLessonRecordParagraphs(record));
  });
  downloadBlob(buildDocx(blocks, LESSON_RECORD_DOCX_OPTIONS), filename);
};
