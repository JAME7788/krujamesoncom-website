import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_HEAD_NAME,
  COURSE_TEACHER_NAME,
  OFFICIAL_DATE_DOTS,
  SCHOOL_DIRECTOR_NAME,
  SCHOOL_NAME,
  renderOfficialSignatureTableHtml,
} from '../src/config/schoolProfile';
import {
  buildDocx,
  buildOfficialSignatureDocxTable,
  type DocxBlock,
} from '../src/utils/docxWriter';
import { buildLessonRecordParagraphs, LESSON_RECORD_DOCX_OPTIONS } from '../src/utils/lessonRecordDocx';
import {
  generatePp5CompleteDocxHtml,
  generatePp5CompleteSpreadsheetXml,
  generatePp6CompleteDocxHtml,
  generatePp6CompleteSpreadsheetXml,
} from '../src/services/pp5CompleteGeneratorService';
import {
  generateExcelHtml,
  getClassroomExportSummary,
} from '../src/services/gradeExportService';
import { buildP1TechnologyPlanDocumentHtml } from '../src/utils/p1TechnologyPlanDocument';
import { buildPrimaryTechnologyPlanDocumentHtml } from '../src/utils/primaryTechnologyPlanDocument';
import { getPrimaryTechnologyPlan } from '../src/data/primaryTechnologyCompetencyPlans';
import {
  IS_CAREER_CURRICULUM,
  buildPrintableIsWorksheetHtml,
} from '../src/data/isCareerCurriculum';
import {
  IS_KNOWLEDGE_BLOG_POSTS,
  buildPrintableIsBlogPostHtml,
} from '../src/data/isKnowledgeBlogData';
import { generatePaAgreementDocxParagraphs } from '../src/services/paAgreementService';
import { generateMouseResearchDocxParagraphs } from '../src/services/mouseResearchService';

/** อ่าน XML ข้างในไฟล์ ZIP (stored, uncompressed) ที่ buildDocx สร้างขึ้น */
const readDocxDocumentXml = async (blob: Blob): Promise<string> => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const text = new TextDecoder('utf-8').decode(buf);
  const start = text.indexOf('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document');
  const end = text.indexOf('</w:document>', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end + '</w:document>'.length);
};

describe('มาตรฐานเอกสารราชการโรงเรียน (A4, TH Sarabun New 16pt, ขาวดำ, ขอบ 3/2 ซม., ช่องลงชื่อ)', () => {
  it('schoolProfile.renderOfficialSignatureTableHtml มีบรรทัดวันที่ตรงแนวคำว่า "ลงชื่อ" และไม่จัดกึ่งกลางวันที่', () => {
    const html = renderOfficialSignatureTableHtml([
      { signSuffix: 'ครูผู้สอน', name: COURSE_TEACHER_NAME, position: 'ครูผู้ช่วย' },
      { signSuffix: 'ผู้รับรอง', name: SCHOOL_DIRECTOR_NAME, position: `ผู้อำนวยการ${SCHOOL_NAME}` },
    ]);
    expect(html).toContain('ลงชื่อ');
    expect(html).toContain(OFFICIAL_DATE_DOTS);
    expect(html).toContain('text-align:left');
    expect(html).toContain('break-inside:avoid');
    expect(html).toContain(COURSE_TEACHER_NAME);
    expect(html).toContain(SCHOOL_DIRECTOR_NAME);
  });

  it('docxWriter.buildDocx สร้าง DOCX มาตรฐาน A4 ขอบซ้าย 3 ซม. ขวา 2 ซม. ฟอนต์ TH Sarabun New ตารางหัวซ้ำ และสลับแนวนอนรายส่วน', async () => {
    const blocks: DocxBlock[] = [
      { runs: [{ text: 'หัวเรื่องเอกสารราชการ', bold: true }], align: 'center', fontSize: 18, keepNext: true },
      {
        kind: 'table',
        fontSize: 14,
        colWidthsTwips: [1500, 4000, 2000],
        rows: [
          { isHeader: true, cells: [{ text: 'ลำดับ', align: 'center' }, { text: 'รายการ' }, { text: 'คะแนน', align: 'center' }] },
          { cells: [{ text: '1', align: 'center' }, { text: 'ทักษะการใช้เมาส์' }, { text: '90', align: 'center' }] },
          { shaded: true, cells: [{ text: 'รวม', align: 'center', bold: true }, { text: 'เฉลี่ย', bold: true }, { text: '90', align: 'center', bold: true }] },
        ],
      },
      '__SECTION_LANDSCAPE__',
      { runs: [{ text: 'ตารางแนวนอนเฉพาะส่วน' }], fontSize: 16 },
      '__SECTION_PORTRAIT__',
      buildOfficialSignatureDocxTable([
        { signSuffix: 'ครูผู้สอน', name: COURSE_TEACHER_NAME, position: 'ครูผู้ช่วย', includeDate: true },
        { signSuffix: 'ผู้รับรอง', name: SCHOOL_DIRECTOR_NAME, position: `ผู้อำนวยการ${SCHOOL_NAME}`, includeDate: true },
      ]),
    ];

    const blob = buildDocx(blocks);
    expect(blob.size).toBeGreaterThan(1000);
    const xml = await readDocxDocumentXml(blob);
    expect(xml).toContain('TH Sarabun New');
    expect(xml).toContain('w:color w:val="000000"');
    expect(xml).toContain('w:left="1701"');
    expect(xml).toContain('w:right="1134"');
    expect(xml).toContain('<w:tblHeader/>');
    expect(xml).toContain('<w:cantSplit/>');
    expect(xml).toContain('w:fill="F2F2F2"');
    expect(xml).toContain('w:orient="landscape"');
    expect(xml).toContain(OFFICIAL_DATE_DOTS);
    expect(xml).toContain('<w:keepNext/>');
  });

  it('ปพ.5 Word HTML ใช้ชื่อหัวหน้าวิชาการถูกต้อง ขาวดำ แนวตั้งปก + แนวนอนเฉพาะตารางกว้าง และมีหัวตารางซ้ำ', () => {
    const summary = getClassroomExportSummary('ป.1', 'science');
    const html = generatePp5CompleteDocxHtml(summary);

    // ตรวจชื่อหัวหน้างานวัดผล/วิชาการต้องเป็น นางสาวนริศรา ทำจิตรเหมาะ (ไม่สับสนกับครูผู้สอน)
    expect(html).toContain(ACADEMIC_HEAD_NAME);
    expect(html).toContain(SCHOOL_DIRECTOR_NAME);
    expect(html).toContain(OFFICIAL_DATE_DOTS);
    expect(html).toContain('TH Sarabun New');
    expect(html).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(html).toContain('@page SectionLandscape');
    expect(html).toContain('thead { display: table-header-group; }');
    // ต้องเป็นขาวดำ ไม่มีแถบสีน้ำเงิน/เขียว/เหลือง/แดงเดิม
    expect(html).not.toContain('#1e3a8a');
    expect(html).not.toContain('#15803d');
    expect(html).not.toContain('#b91c1c');
    expect(html).not.toContain('#fef08a');
  });

  it('ปพ.6 Word HTML เป็น A4 ขาวดำ มีช่องติ๊กกิจกรรมพัฒนาผู้เรียนว่าง (ไม่เติม "ผ่าน" แทนครู) และมีวันที่ลงชื่อ', () => {
    const summary = getClassroomExportSummary('ป.1', 'science');
    const html = generatePp6CompleteDocxHtml(summary);

    expect(html).toContain('TH Sarabun New');
    expect(html).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(html).toContain('☐ ผ่าน');
    expect(html).toContain('☐ ไม่ผ่าน');
    expect(html).toContain(OFFICIAL_DATE_DOTS);
    expect(html).toContain(COURSE_TEACHER_NAME);
    expect(html).toContain(SCHOOL_DIRECTOR_NAME);
    expect(html).not.toContain('#1e3a8a');

    // ตรวจ Excel XML ปพ.5 และ ปพ.6 ต้องเป็นขาวดำ TH Sarabun New
    const pp5Xml = generatePp5CompleteSpreadsheetXml(summary);
    const pp6Xml = generatePp6CompleteSpreadsheetXml(summary);
    for (const xml of [pp5Xml, pp6Xml]) {
      expect(xml).toContain('TH Sarabun New');
      expect(xml).not.toContain('#FEF08A');
      expect(xml).not.toContain('#E0E7FF');
      expect(xml).not.toContain('#DCFCE7');
      expect(xml).not.toContain('#FEE2E2');
    }
  });

  it('สรุปคะแนน Excel HTML ใช้มาตรฐานขาวดำ TH Sarabun New และช่องลงชื่อครบ 3 ฝ่าย', () => {
    const html = generateExcelHtml('ป.1', 'science');
    expect(html).toContain('TH Sarabun New');
    expect(html).toContain(OFFICIAL_DATE_DOTS);
    expect(html).toContain(ACADEMIC_HEAD_NAME);
    expect(html).toContain(SCHOOL_DIRECTOR_NAME);
    expect(html).not.toContain('#1e3a8a');
  });

  it('แผนการสอน ป.1 และแผนเทคโนโลยี ป.1–ป.6 (Word HTML) เป็น A4 ขอบ 3/2 ซม. ฟอนต์ 16pt ขาวดำ มีหัวตารางซ้ำและช่องลงชื่อ', () => {
    const p1Html = buildP1TechnologyPlanDocumentHtml([], { planNumbers: [1] });
    expect(p1Html).toContain('TH Sarabun New');
    expect(p1Html).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(p1Html).toMatch(/font-size:\s*16pt/);
    expect(p1Html).toMatch(/thead\s*\{\s*display:\s*table-header-group;/);
    expect(p1Html).toContain(OFFICIAL_DATE_DOTS);
    expect(p1Html).toContain(SCHOOL_DIRECTOR_NAME);

    const p2Plan = getPrimaryTechnologyPlan('ป.2');
    const p2Html = buildPrimaryTechnologyPlanDocumentHtml(p2Plan);
    expect(p2Html).toContain('TH Sarabun New');
    expect(p2Html).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(p2Html).toMatch(/font-size:\s*16pt/);
    expect(p2Html).toContain('<thead>');
    expect(p2Html).toContain(OFFICIAL_DATE_DOTS);
  });

  it('บันทึกหลังสอน, ข้อตกลง ว.PA และรายงานวิจัย 5 บท (.docx) สร้างไฟล์มาตรฐานราชการครบตารางและช่องลงชื่อ', async () => {
    const lessonBlob = buildDocx(buildLessonRecordParagraphs({
      courseName: 'วิทยาการคำนวณ ป.1',
      gradeLabel: '1',
      classroom: 'ป.1',
      unitNo: 1,
      unitTitle: 'รู้จักคอมพิวเตอร์',
      planNo: 1,
      planTitle: 'การจับและคลิกเมาส์อย่างถูกวิธี',
      week: 1,
      day: '18',
      month: 'พฤษภาคม',
      buddhistYear: '2569',
      semester: 1,
      academicYear: '2569',
      totalStudents: 11,
      passedCount: 11,
      summary: 'นักเรียนสามารถจับและคลิกเมาส์ได้ครบทุกคน',
      problems: 'บางคนยังจับเกร็งในช่วงแรก',
      improvements: 'เพิ่มกิจกรรมอุ่นเครื่องกล้ามเนื้อมือ 3 นาที',
      teacherName: COURSE_TEACHER_NAME,
      teacherPosition: 'ครูผู้ช่วย',
      deputyName: 'นางสาวเจนจีรา บุญเกตุ',
      directorName: SCHOOL_DIRECTOR_NAME,
      schoolName: SCHOOL_NAME,
    }), LESSON_RECORD_DOCX_OPTIONS);
    const lessonXml = await readDocxDocumentXml(lessonBlob);
    expect(lessonXml).toContain('TH Sarabun New');
    expect(lessonXml).toContain('w:jc w:val="center"');
    expect(lessonXml).toContain('รองผู้อำนวยการสถานศึกษา');
    expect(lessonXml).toContain(SCHOOL_DIRECTOR_NAME);
    expect(lessonXml).not.toContain('ป.1  ชั้นประถมศึกษาปีที่');

    const paXml = await readDocxDocumentXml(buildDocx(generatePaAgreementDocxParagraphs()));
    expect(paXml).toContain('<w:tblHeader/>');
    expect(paXml).toContain(OFFICIAL_DATE_DOTS);
    expect(paXml).toContain(SCHOOL_DIRECTOR_NAME);

    const researchXml = await readDocxDocumentXml(buildDocx(generateMouseResearchDocxParagraphs()));
    expect(researchXml).toContain('<w:tblHeader/>');
    expect(researchXml).toContain(OFFICIAL_DATE_DOTS);
    expect(researchXml).toContain(SCHOOL_DIRECTOR_NAME);
  });

  it('ใบงาน IS และบทความความรู้ IS เป็น A4 ขอบ 3/2 ซม. ฟอนต์ 16pt ขาวดำ ไม่มีกรอบสีเขียวหรืออีโมจิหัวข้อ', () => {
    const wsHtml = buildPrintableIsWorksheetHtml(IS_CAREER_CURRICULUM['ม.1'], IS_CAREER_CURRICULUM['ม.1'].steps[0], false);
    expect(wsHtml).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(wsHtml).toContain('TH Sarabun New');
    expect(wsHtml).toContain('font-size: 16pt');
    expect(wsHtml).toContain(SCHOOL_NAME);
    expect(wsHtml).not.toContain('#15803d');
    expect(wsHtml).not.toContain('#f0fdf4');
    expect(wsHtml).not.toContain('📚');

    const blogHtml = buildPrintableIsBlogPostHtml(IS_KNOWLEDGE_BLOG_POSTS[0]);
    expect(blogHtml).toContain('margin: 2cm 2cm 2cm 3cm');
    expect(blogHtml).toContain('TH Sarabun New');
    expect(blogHtml).toContain('font-size: 16pt');
    expect(blogHtml).toContain(SCHOOL_NAME);
    expect(blogHtml).not.toContain('#0f766e');
  });
});
