/**
 * ข้อมูลกลางและมาตรฐานการจัดหน้าเอกสารราชการของโรงเรียน (Single Source of Truth)
 * อ้างอิงตามกติกาสกิล `เอกสารราชการโรงเรียน`:
 * - กระดาษ A4 ฟอนต์ TH Sarabun New / TH SarabunPSK ขนาดเนื้อความ 16 pt
 * - ขอบกระดาษมาตรฐาน: ซ้าย 3 ซม. ขวา 2 ซม. บน 2 ซม. ล่าง 2 ซม.
 * - ขาวดำ ตารางเส้นดำ (#000000) เน้นแถวรวม/หัวตารางด้วยสีเทาอ่อน (#f2f2f2) เท่านั้น ห้ามใช้สี
 * - แนวตั้งเป็นค่าเริ่มต้น แนวนอนเฉพาะส่วนตารางกว้าง (@page landscape)
 * - ตารางข้ามหน้าพิมพ์หัวตารางซ้ำทุกหน้า (thead { display: table-header-group })
 * - ช่องลงชื่อไม่ตัดข้ามหน้า และบรรทัด "วันที่" อยู่ใต้ช่องลงชื่อตรงแนวคำว่า "ลงชื่อ" (ไม่จัดกึ่งกลางหน้า)
 */

export const SCHOOL_NAME = 'โรงเรียนบ้านคลองมดแดง';
export const SCHOOL_AFFILIATION = 'สำนักงานเขตพื้นที่การศึกษาประถมศึกษากำแพงเพชร เขต 2';
export const SCHOOL_AFFILIATION_THAI_NUM = 'สำนักงานเขตพื้นที่การศึกษาประถมศึกษากำแพงเพชร เขต ๒';
export const SCHOOL_DIRECTOR_NAME = 'นายปรัชญา ปรางค์ชัยภูมิ';
export const SCHOOL_DIRECTOR_TITLE = `ผู้อำนวยการ${SCHOOL_NAME}`;
export const DEPUTY_DIRECTOR_NAME = 'นางสาวเจนจีรา บุญเกตุ';
export const DEPUTY_DIRECTOR_TITLE = 'รองผู้อำนวยการสถานศึกษา';
export const ACADEMIC_HEAD_NAME = 'นางสาวนริศรา ทำจิตรเหมาะ';
export const ACADEMIC_HEAD_TITLE = 'หัวหน้างานวัดผล / วิชาการ';
export const COURSE_TEACHER_NAME = 'นายอนันตชัย เพ็ชรรี่';
export const COURSE_TEACHER_POSITION = 'ครูผู้ช่วย';

export const OFFICIAL_FONT_FAMILY = "'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', sans-serif";
export const OFFICIAL_DATE_DOTS = 'วันที่.........เดือน.........................พ.ศ.............';
export const OFFICIAL_SIGN_DOTS = 'ลงชื่อ..................................................';
export const OFFICIAL_NAME_DOTS = '(..................................................) ';

export interface OfficialSignerSpec {
  /** ข้อความนำหน้าช่องลงชื่อ เช่น "ลงชื่อ" */
  signPrefix?: string;
  /** ข้อความต่อท้ายเส้นลงชื่อ เช่น "ครูผู้สอน" */
  signSuffix?: string;
  /** ชื่อเต็ม (ถ้าว่างให้เว้นจุดไข่ปลา) */
  name?: string;
  /** ตำแหน่ง (ถ้าว่างให้เว้นจุดไข่ปลา) */
  position?: string;
  /** ไม่เติมคำว่า "ตำแหน่ง " นำหน้า (ใช้กับต้นฉบับที่ไม่ใส่คำว่าตำแหน่ง เช่น บันทึกหลังสอน 2569) */
  omitPositionPrefix?: boolean;
  /** หน่วยงาน/โรงเรียน (ไม่บังคับ) */
  organization?: string;
  /** แสดงบรรทัดวันที่ใต้ตำแหน่ง (ค่าเริ่มต้น true) */
  includeDate?: boolean;
  /** วันที่ระบุชัดเจน (เฉพาะเอกสารตัวอย่าง/ที่มีวันที่จริง; เอกสารว่างให้เว้นจุดไว้) */
  dateText?: string;
  /** หัวข้อเหนือช่องลงชื่อ (เฉพาะใบที่มีหัวเฉพาะ เช่น "ผู้ตรวจรับ") */
  heading?: string;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * CSS ฐานกลางสำหรับเอกสารราชการ (ใช้ได้ทั้งหน้าพิมพ์ popup HTML และไฟล์ Word HTML)
 * - แนวตั้ง A4 ขอบ ซ้าย 3 ซม. ขวา/บน/ล่าง 2 ซม.
 * - named page `@page landscape` สำหรับส่วนตารางกว้างโดยเฉพาะ
 * - ขาวดำ 100% (#000000 บน #ffffff, เน้นด้วย #f2f2f2 เท่านั้น)
 */
export const OFFICIAL_DOC_BASE_CSS = `
  @page {
    size: A4 portrait;
    margin: 2cm 2cm 2cm 3cm;
  }
  @page landscape {
    size: A4 landscape;
    margin: 1.5cm 1.5cm 1.5cm 2.5cm;
  }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff !important;
    color: #000000 !important;
    font-family: ${OFFICIAL_FONT_FAMILY};
    font-size: 16pt;
    line-height: 1.45;
  }
  .official-landscape {
    page: landscape;
  }
  .official-page-break {
    page-break-before: always;
    break-before: page;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: ${OFFICIAL_FONT_FAMILY};
  }
  thead {
    display: table-header-group;
  }
  tfoot {
    display: table-footer-group;
  }
  tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  th, td {
    border: 1px solid #000000;
    color: #000000;
    padding: 4pt 6pt;
    vertical-align: top;
  }
  th {
    background: #f2f2f2 !important;
    font-weight: 700;
    text-align: center;
  }
  .official-summary-row td,
  .official-shaded {
    background: #f2f2f2 !important;
    font-weight: 700;
  }
  /* กล่องลงชื่อมาตรฐาน: ไม่ตัดข้ามหน้า และบรรทัด "วันที่" ตรงแนวคำว่า "ลงชื่อ" (ไม่จัดกึ่งกลางหน้า) */
  .official-sig-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 22pt;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .official-sig-table td {
    border: none !important;
    padding: 6pt 8pt;
    vertical-align: top;
    text-align: center;
    background: transparent !important;
  }
  .official-sig-inner {
    display: inline-block;
    text-align: left;
    min-width: 220pt;
    line-height: 1.55;
    font-size: 16pt;
    color: #000000;
  }
  .official-sig-heading {
    font-weight: 700;
    margin-bottom: 6pt;
    text-align: center;
  }
  .official-sig-name,
  .official-sig-pos,
  .official-sig-org {
    text-align: center;
  }
  .official-sig-date {
    text-align: left;
    margin-top: 2pt;
    white-space: nowrap;
  }
  @media print {
    .no-print { display: none !important; }
  }
`;

/**
 * สร้างตารางช่องลงชื่อราชการ (HTML) — ใช้ได้ทั้ง Popup Print และ Word HTML
 * บรรทัด "วันที่" จะชิดซ้ายตรงแนวคำว่า "ลงชื่อ" เสมอ และห่อด้วย break-inside: avoid
 */
export const renderOfficialSignatureTableHtml = (
  signers: OfficialSignerSpec[],
  columnsPerRow?: number,
): string => {
  if (signers.length === 0) return '';
  const cols = columnsPerRow ?? (signers.length === 1 ? 1 : signers.length <= 3 ? signers.length : 2);
  const rows: OfficialSignerSpec[][] = [];
  for (let i = 0; i < signers.length; i += cols) {
    rows.push(signers.slice(i, i + cols));
  }

  const renderCell = (s: OfficialSignerSpec) => {
    const prefix = s.signPrefix ?? 'ลงชื่อ';
    const suffix = s.signSuffix ? ` ${escapeHtml(s.signSuffix)}` : '';
    const nameLine = s.name ? `(${escapeHtml(s.name)})` : '(..................................................) ';
    const posLine = s.position
      ? (s.position.startsWith('ตำแหน่ง') ? escapeHtml(s.position) : `ตำแหน่ง ${escapeHtml(s.position)}`)
      : 'ตำแหน่ง..................................................';
    const orgLine = s.organization ? `<div class="official-sig-org" style="text-align:center;">${escapeHtml(s.organization)}</div>` : '';
    const dateLine = s.includeDate === false
      ? ''
      : `<div class="official-sig-date" style="text-align:left;white-space:nowrap;">${escapeHtml(s.dateText || OFFICIAL_DATE_DOTS)}</div>`;
    const headingLine = s.heading ? `<div class="official-sig-heading" style="text-align:center;font-weight:bold;">${escapeHtml(s.heading)}</div>` : '';

    return `<td style="border:0;vertical-align:top;text-align:center;padding:6pt 8pt;background:transparent;">
      <div class="official-sig-inner" style="display:inline-block;text-align:left;line-height:1.45;color:#000000;">
        ${headingLine}
        <div class="official-sig-line" style="text-align:left;white-space:nowrap;">${escapeHtml(prefix)}..................................................${suffix}</div>
        <div class="official-sig-name" style="text-align:center;">${nameLine}</div>
        <div class="official-sig-pos" style="text-align:center;">${posLine}</div>
        ${orgLine}
        ${dateLine}
      </div>
    </td>`;
  };

  // ถ้ามีผู้ลงนาม 1 คน วางชิดฝั่งขวาตามหนังสือราชการ (เว้นคอลัมน์ซ้ายว่าง)
  if (signers.length === 1 && cols === 1) {
    return `<table class="official-sig-table" style="width:100%;border-collapse:collapse;page-break-inside:avoid;break-inside:avoid;"><tr><td style="width:42%;border:0;"></td>${renderCell(signers[0])}</tr></table>`;
  }

  const widthPct = Math.floor(100 / cols);
  const rowsHtml = rows
    .map((row) => {
      const cells = row
        .map((s) => renderCell(s).replace('<td style="', `<td style="width:${widthPct}%;`))
        .join('');
      const padCount = cols - row.length;
      const pads = padCount > 0 ? `<td style="width:${widthPct}%;border:0;"></td>`.repeat(padCount) : '';
      return `<tr>${cells}${pads}</tr>`;
    })
    .join('');

  return `<table class="official-sig-table" style="width:100%;border-collapse:collapse;page-break-inside:avoid;break-inside:avoid;">${rowsHtml}</table>`;
};
