// ตัวสร้างไฟล์ .docx จริงในเบราว์เซอร์ โดยไม่ต้องเพิ่มไลบรารีภายนอก
// มาตรฐานเอกสารราชการโรงเรียน:
// - กระดาษ A4 ฟอนต์ TH Sarabun New ขนาดเนื้อความ 16 pt
// - ขอบกระดาษมาตรฐาน ซ้าย 3 ซม. (1701 twips), ขวา/บน/ล่าง 2 ซม. (1134 twips)
// - รองรับตารางจริง (<w:tbl>) พร้อมหัวตารางซ้ำทุกหน้า (<w:tblHeader/>) และกันแถวฉีก (<w:cantSplit/>)
// - รองรับการสลับแนวตั้ง/แนวนอนเฉพาะส่วน (per-section landscape)
// - รองรับ keepNext / keepLines กันกล่องลงชื่อและหัวข้อถูกตัดข้ามหน้า

import { OFFICIAL_DATE_DOTS, type OfficialSignerSpec } from '../config/schoolProfile';

const encoder = new TextEncoder();

/** ตาราง CRC32 สร้างครั้งเดียวแล้วใช้ซ้ำ */
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (data: Uint8Array): number => {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc = crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
};

interface ZipEntry {
  name: string;
  data: Uint8Array;
  crc: number;
  offset: number;
}

const writeUint32 = (arr: number[], value: number) => {
  arr.push(value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF, (value >>> 24) & 0xFF);
};

const writeUint16 = (arr: number[], value: number) => {
  arr.push(value & 0xFF, (value >>> 8) & 0xFF);
};

/**
 * รวมไฟล์หลายไฟล์เป็น ZIP เดียว (แบบ stored)
 * ตั้งธง 0x0800 เพื่อบอกว่าชื่อไฟล์เป็น UTF-8 แม้ชื่อไฟล์ในเอกสารนี้จะเป็น ASCII ทั้งหมด
 */
export const createZip = (files: Array<{ name: string; content: string }>): Blob => {
  const entries: ZipEntry[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const data = encoder.encode(file.content);
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(data);

    const header: number[] = [];
    writeUint32(header, 0x04034b50);
    writeUint16(header, 20);      // version needed
    writeUint16(header, 0x0800);  // flag: ชื่อไฟล์เป็น UTF-8
    writeUint16(header, 0);       // stored
    writeUint16(header, 0);       // mod time
    writeUint16(header, 0x21);    // mod date (1 ม.ค. 1980)
    writeUint32(header, crc);
    writeUint32(header, data.length);
    writeUint32(header, data.length);
    writeUint16(header, nameBytes.length);
    writeUint16(header, 0);       // extra length

    const headerBytes = new Uint8Array(header);
    chunks.push(headerBytes, nameBytes, data);
    entries.push({ name: file.name, data, crc, offset });
    offset += headerBytes.length + nameBytes.length + data.length;
  }

  const cdStart = offset;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const cd: number[] = [];
    writeUint32(cd, 0x02014b50);
    writeUint16(cd, 20);          // version made by
    writeUint16(cd, 20);          // version needed
    writeUint16(cd, 0x0800);
    writeUint16(cd, 0);
    writeUint16(cd, 0);
    writeUint16(cd, 0x21);
    writeUint32(cd, entry.crc);
    writeUint32(cd, entry.data.length);
    writeUint32(cd, entry.data.length);
    writeUint16(cd, nameBytes.length);
    writeUint16(cd, 0);           // extra
    writeUint16(cd, 0);           // comment
    writeUint16(cd, 0);           // disk number
    writeUint16(cd, 0);           // internal attrs
    writeUint32(cd, 0);           // external attrs
    writeUint32(cd, entry.offset);

    const cdBytes = new Uint8Array(cd);
    chunks.push(cdBytes, nameBytes);
    offset += cdBytes.length + nameBytes.length;
  }

  const end: number[] = [];
  writeUint32(end, 0x06054b50);
  writeUint16(end, 0);
  writeUint16(end, 0);
  writeUint16(end, entries.length);
  writeUint16(end, entries.length);
  writeUint32(end, offset - cdStart);
  writeUint32(end, cdStart);
  writeUint16(end, 0);
  chunks.push(new Uint8Array(end));

  return new Blob(chunks as BlobPart[], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
};

export const sanitizeXmlText = (value: string): string => {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code === 0x09
      || code === 0x0A
      || code === 0x0D
      || (code >= 0x20 && code !== 0xFFFE && code !== 0xFFFF)
    ) {
      out += value[i];
    }
  }
  return out;
};

export const escapeXml = (value: string): string => sanitizeXmlText(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

export interface DocxRun {
  text: string;
  bold?: boolean;
  underline?: boolean;
}

export interface DocxParagraph {
  runs: DocxRun[];
  align?: 'left' | 'center' | 'right' | 'both';
  /** ระยะเยื้องซ้าย หน่วย twip (1 ซม. ประมาณ 567) */
  indentLeft?: number;
  /** เยื้องบรรทัดแรก หน่วย twip */
  indentFirstLine?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  /** ระยะห่างบรรทัด หน่วย 1/240 ของ 1 บรรทัด (ค่าเริ่มต้น 276 = 1.15 เท่า, ต้นฉบับกระชับใช้ 216–228) */
  lineSpacing?: number;
  fontSize?: number;   // หน่วย pt (มาตรฐานราชการ = 16)
  /** กันไม่ให้ย่อหน้านี้แยกหน้าจากย่อหน้าถัดไป (ใช้กับหัวข้อและช่องลงชื่อ) */
  keepNext?: boolean;
  /** กันไม่ให้บรรทัดในย่อหน้านี้ฉีกข้ามหน้า */
  keepLines?: boolean;
}

export interface DocxTableCell {
  text?: string;
  paragraphs?: DocxParagraph[];
  bold?: boolean;
  align?: 'left' | 'center' | 'right' | 'both';
  /** พื้นเทาอ่อน (#F2F2F2) เฉพาะหัวตารางหรือแถวรวม — ห้ามใช้สี */
  shaded?: boolean;
  colSpan?: number;
  widthTwips?: number;
}

export interface DocxTableRow {
  cells: DocxTableCell[];
  /** แถวหัวตาราง: พิมพ์ซ้ำทุกหน้าอัตโนมัติใน Word (<w:tblHeader/>) */
  isHeader?: boolean;
  /** แถวรวม/สรุป: พื้นเทาอ่อน #F2F2F2 */
  shaded?: boolean;
}

export interface DocxTable {
  kind: 'table';
  rows: DocxTableRow[];
  /** 'black' = เส้นตารางสีดำ #000000 (ค่าเริ่มต้น), 'none' = ตารางจัดแนวไร้เส้นขอบ (เช่น ช่องลงชื่อ) */
  border?: 'black' | 'none';
  /** ลดระยะขอบในเซลล์สำหรับตารางจัดแนวแบบกระชับ (เช่น แบบฟอร์ม 1 หน้าตามต้นฉบับโรงเรียน) */
  compact?: boolean;
  colWidthsTwips?: number[];
  fontSize?: number;
  spaceAfter?: number;
}

export type DocxBlock =
  | DocxParagraph
  | DocxTable
  | '__PAGEBREAK__'
  | '__SECTION_LANDSCAPE__'
  | '__SECTION_PORTRAIT__';

export interface DocxMarginsTwips {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface DocxOptions {
  orientation?: 'portrait' | 'landscape';
  /** กำหนดระยะขอบกระดาษเองเมื่อยึดตามต้นฉบับโรงเรียน (ค่าเริ่มต้น ซ้าย 3 ซม. ขวา/บน/ล่าง 2 ซม.) */
  marginsTwips?: DocxMarginsTwips;
}

const FONT = 'TH Sarabun New';

const buildSectXml = (orientation: 'portrait' | 'landscape', margins?: DocxMarginsTwips): string => {
  if (orientation === 'landscape') {
    const top = margins?.top ?? 850;
    const right = margins?.right ?? 850;
    const bottom = margins?.bottom ?? 850;
    const left = margins?.left ?? 1417;
    return `<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
  }
  const top = margins?.top ?? 1134;
  const right = margins?.right ?? 1134;
  const bottom = margins?.bottom ?? 1134;
  const left = margins?.left ?? 1701;
  return `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>`;
};

const runXml = (run: DocxRun, fontSize: number) => {
  const half = Math.round(fontSize * 2); // Word ใช้ครึ่ง pt
  const props = [
    `<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>`,
    `<w:color w:val="000000"/>`,
    `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`,
    run.bold ? '<w:b/><w:bCs/>' : '',
    run.underline ? '<w:u w:val="single"/>' : '',
  ].join('');
  // xml:space="preserve" กันไม่ให้ Word ตัดช่องว่างหัวท้ายทิ้ง และแปลง \n เป็น <w:br/>
  const lines = sanitizeXmlText(run.text).replace(/\r\n?/g, '\n').split('\n');
  const content = lines
    .map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`)
    .join('<w:br/>');
  return `<w:r><w:rPr>${props}</w:rPr>${content}</w:r>`;
};

const paragraphXml = (p: DocxParagraph) => {
  const size = p.fontSize ?? 16;
  const indent = (p.indentLeft || p.indentFirstLine)
    ? `<w:ind${p.indentLeft ? ` w:left="${p.indentLeft}"` : ''}${p.indentFirstLine ? ` w:firstLine="${p.indentFirstLine}"` : ''}/>`
    : '';
  const align = p.align && p.align !== 'left' ? `<w:jc w:val="${p.align}"/>` : '';
  const keepNext = p.keepNext ? '<w:keepNext/>' : '';
  const keepLines = p.keepLines ? '<w:keepLines/>' : '';
  const before = p.spaceBefore ? ` w:before="${p.spaceBefore}"` : '';
  const line = p.lineSpacing ?? 276;
  const spacing = `<w:spacing${before} w:after="${p.spaceAfter ?? 40}" w:line="${line}" w:lineRule="auto"/>`;
  return `<w:p><w:pPr>${keepNext}${keepLines}${spacing}${indent}${align}</w:pPr>${p.runs.map((r) => runXml(r, size)).join('')}</w:p>`;
};

const tableXml = (table: DocxTable) => {
  const isBorderless = table.border === 'none';
  const defaultFontSize = table.fontSize ?? (isBorderless ? 16 : 14);
  const borders = isBorderless
    ? `<w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
        <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
      </w:tblBorders>`
    : `<w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="000000"/>
        <w:left w:val="single" w:sz="6" w:space="0" w:color="000000"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/>
        <w:right w:val="single" w:sz="6" w:space="0" w:color="000000"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>
      </w:tblBorders>`;

  const tblGrid = table.colWidthsTwips && table.colWidthsTwips.length > 0
    ? `<w:tblGrid>${table.colWidthsTwips.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
    : '';

  const rowsXml = table.rows.map((row) => {
    const trPr = `<w:trPr><w:cantSplit/>${row.isHeader ? '<w:tblHeader/>' : ''}</w:trPr>`;
    const cellsXml = row.cells.map((cell, colIdx) => {
      const width = cell.widthTwips ?? table.colWidthsTwips?.[colIdx];
      const tcW = width ? `<w:tcW w:w="${width}" w:type="dxa"/>` : '<w:tcW w:w="0" w:type="auto"/>';
      const gridSpan = cell.colSpan && cell.colSpan > 1 ? `<w:gridSpan w:val="${cell.colSpan}"/>` : '';
      const shouldShade = !isBorderless && (cell.shaded || row.isHeader || row.shaded);
      const shd = shouldShade ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '';
      const cellMar = table.compact
        ? '<w:tcMar><w:top w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tcMar>'
        : isBorderless
          ? '<w:tcMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar>'
          : '<w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tcMar>';
      const paras = cell.paragraphs && cell.paragraphs.length > 0
        ? cell.paragraphs.map((p) => paragraphXml({ fontSize: defaultFontSize, spaceAfter: table.compact ? 0 : 20, ...p })).join('')
        : paragraphXml({
            runs: [{ text: cell.text ?? '', bold: cell.bold ?? row.isHeader }],
            align: cell.align ?? (row.isHeader ? 'center' : 'left'),
            fontSize: defaultFontSize,
            spaceAfter: table.compact ? 0 : 20,
            lineSpacing: table.compact ? 228 : undefined,
          });
      return `<w:tc><w:tcPr>${tcW}${gridSpan}${shd}${cellMar}</w:tcPr>${paras}</w:tc>`;
    }).join('');
    return `<w:tr>${trPr}${cellsXml}</w:tr>`;
  }).join('');

  const spacer = table.spaceAfter !== undefined && table.spaceAfter > 0
    ? paragraphXml({ runs: [{ text: '' }], spaceAfter: table.spaceAfter, fontSize: 8 })
    : '';

  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${borders}</w:tblPr>${tblGrid}${rowsXml}</w:tbl>${spacer}`;
};

/** ตัวคั่นหน้า ใช้ขึ้นหน้าใหม่ระหว่างบันทึกแต่ละคาบ */
export const pageBreak = (): DocxParagraph => ({
  runs: [{ text: '' }],
  spaceAfter: 0,
});

/**
 * สร้างตารางลงชื่อมาตรฐานราชการสำหรับ .docx (ไร้เส้นขอบ + cantSplit ไม่ฉีกข้ามหน้า)
 * บรรทัด "วันที่" ชิดซ้ายตรงแนวคำว่า "ลงชื่อ" ตามกติกาสกิลเอกสารราชการโรงเรียน
 */
export const buildOfficialSignatureDocxTable = (
  signers: OfficialSignerSpec[],
  options?: { fontSize?: number; singleAlignRight?: boolean; compact?: boolean; lineSpacing?: number },
): DocxTable => {
  const fontSize = options?.fontSize ?? 16;
  const lineSpacing = options?.lineSpacing ?? (options?.compact ? 220 : 276);
  const cols = signers.length === 1 && options?.singleAlignRight !== false
    ? 1
    : (signers.length <= 3 ? signers.length : 2);
  const makeParas = (s: OfficialSignerSpec): DocxParagraph[] => {
    const prefix = s.signPrefix ?? 'ลงชื่อ';
    const suffix = s.signSuffix ? ` ${s.signSuffix}` : '';
    const dotCount = cols >= 2 ? (s.signSuffix ? 26 : 36) : 36;
    const signDots = '.'.repeat(dotCount);
    const nameLine = s.name ? `(${s.name})` : '(...........................................)';
    const posLine = s.position
      ? (s.omitPositionPrefix || s.position.startsWith('ตำแหน่ง') ? s.position : `ตำแหน่ง ${s.position}`)
      : 'ตำแหน่ง...........................................';
    const paras: DocxParagraph[] = [];
    if (s.heading) {
      paras.push({ runs: [{ text: s.heading, bold: true }], align: 'center', fontSize, spaceAfter: 20, lineSpacing, keepNext: true });
    }
    paras.push(
      { runs: [{ text: `${prefix}${signDots}${suffix}` }], align: s.includeDate === false ? 'center' : 'left', fontSize, spaceAfter: 0, lineSpacing, keepNext: true, keepLines: true },
      { runs: [{ text: nameLine }], align: 'center', fontSize, spaceAfter: 0, lineSpacing, keepNext: true, keepLines: true },
      { runs: [{ text: posLine }], align: 'center', fontSize, spaceAfter: 0, lineSpacing, keepNext: Boolean(s.organization || s.includeDate !== false), keepLines: true },
    );
    if (s.organization) {
      paras.push({
        runs: [{ text: s.organization }],
        align: 'center',
        fontSize,
        spaceAfter: 0,
        lineSpacing,
        keepNext: s.includeDate !== false,
        keepLines: true,
      });
    }
    if (s.includeDate !== false) {
      paras.push({
        runs: [{ text: s.dateText || OFFICIAL_DATE_DOTS }],
        align: 'left',
        fontSize,
        spaceAfter: options?.compact ? 0 : 40,
        lineSpacing,
        keepLines: true,
      });
    }
    return paras;
  };

  // ผู้ลงนาม 1 คน: วางฝั่งขวา
  if (signers.length === 1 && options?.singleAlignRight !== false) {
    return {
      kind: 'table',
      border: 'none',
      compact: options?.compact,
      colWidthsTwips: [3800, 5000],
      fontSize,
      rows: [{ cells: [{ text: '' }, { paragraphs: makeParas(signers[0]) }] }],
    };
  }

  const colWidth = Math.floor(8800 / cols);
  const rows: DocxTableRow[] = [];
  for (let i = 0; i < signers.length; i += cols) {
    const slice = signers.slice(i, i + cols);
    const cells: DocxTableCell[] = slice.map((s) => ({ paragraphs: makeParas(s), widthTwips: colWidth }));
    while (cells.length < cols) cells.push({ text: '', widthTwips: colWidth });
    rows.push({ cells });
  }

  return {
    kind: 'table',
    border: 'none',
    compact: options?.compact,
    colWidthsTwips: Array.from({ length: cols }, () => colWidth),
    fontSize,
    rows,
  };
};

const PAGE_BREAK_XML = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

/**
 * สร้างไฟล์ .docx จากรายการบล็อก (ย่อหน้า / ตารางจริง / ขึ้นหน้าใหม่ / สลับแนวกระดาษเฉพาะส่วน)
 */
export const buildDocx = (blocks: DocxBlock[], options?: DocxOptions): Blob => {
  let currentOrientation: 'portrait' | 'landscape' = options?.orientation ?? 'portrait';

  const body = blocks
    .map((block) => {
      if (block === '__PAGEBREAK__') return PAGE_BREAK_XML;
      if (block === '__SECTION_LANDSCAPE__') {
        const closing = buildSectXml(currentOrientation, options?.marginsTwips);
        currentOrientation = 'landscape';
        return `<w:p><w:pPr>${closing}</w:pPr></w:p>`;
      }
      if (block === '__SECTION_PORTRAIT__') {
        const closing = buildSectXml(currentOrientation, options?.marginsTwips);
        currentOrientation = 'portrait';
        return `<w:p><w:pPr>${closing}</w:pPr></w:p>`;
      }
      if ('kind' in block && block.kind === 'table') {
        return tableXml(block);
      }
      return paragraphXml(block as DocxParagraph);
    })
    .join('');

  const finalSect = buildSectXml(currentOrientation, options?.marginsTwips);

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${body}${finalSect}</w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rels },
    { name: 'word/document.xml', content: documentXml },
  ]);
};

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // ปล่อย URL ช้าหน่อยเพื่อให้เบราว์เซอร์เริ่มดาวน์โหลดทัน
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
