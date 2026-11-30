// ด่านของเกมฝึกคิด 3 เกม ออกแบบใหม่ทั้งหมดสำหรับเว็บนี้ (ภาพ โจทย์ และฉากวาดเอง)
import type { AgeTier } from './gameLessons';
import type { PixelBitmap } from '../utils/logicPuzzles';

/* ============================== ไขภาพลับพิกเซล ============================== */

export interface PixelPuzzle {
  id: string;
  name: string;
  /** สิ่งที่ได้เรียนรู้หลังไขภาพสำเร็จ */
  fact: string;
  bitmap: PixelBitmap;
}

export const PIXEL_PUZZLES: Record<AgeTier, PixelPuzzle[]> = {
  lower: [
    {
      id: 'heart',
      name: 'หัวใจ',
      fact: 'ภาพหัวใจนี้มี 5 แถว แถวละ 5 ช่อง รวม 25 ช่อง คอมพิวเตอร์เก็บภาพเป็นช่องเล็ก ๆ แบบนี้ เรียกว่า "พิกเซล"',
      bitmap: ['01010', '11111', '11111', '01110', '00100'],
    },
    {
      id: 'house',
      name: 'บ้าน',
      fact: 'ตัวเลขใบ้บอกว่าต้องระบายกี่ช่องติดกัน ถ้าแถวมีเลข 5 ในตาราง 5 ช่อง ต้องระบายเต็มแถวแน่นอน',
      bitmap: ['00100', '01110', '11111', '11011', '11011'],
    },
    {
      id: 'monitor',
      name: 'จอคอมพิวเตอร์',
      fact: 'เลข 1 1 แปลว่ามีช่องระบาย 2 กลุ่ม และต้องมีช่องว่างคั่นอย่างน้อย 1 ช่อง',
      bitmap: ['11111', '10001', '11111', '00100', '01110'],
    },
    {
      id: 'arrow',
      name: 'ลูกศรขึ้น',
      fact: 'ลองเริ่มจากแถวที่มั่นใจที่สุดก่อน แล้วค่อยใช้คำใบ้แนวตั้งช่วยเช็ก เป็นการแก้ปัญหาทีละขั้น',
      bitmap: ['00100', '01110', '11111', '00100', '00100'],
    },
    {
      id: 'smile',
      name: 'หน้ายิ้ม',
      fact: 'แถวที่มีเลข 0 คือแถวที่ไม่ต้องระบายเลย กากบาทแถวนั้นได้ทันที',
      bitmap: ['01010', '01010', '00000', '10001', '01110'],
    },
  ],
  upper: [
    {
      id: 'robot',
      name: 'หุ่นยนต์',
      fact: 'ภาพ 7×7 มี 49 พิกเซล ถ้าแต่ละช่องเป็นได้แค่ระบายหรือว่าง ใช้ข้อมูล 1 บิตต่อช่อง รวม 49 บิต',
      bitmap: ['0001000', '0111110', '1101011', '1111111', '1100011', '0111110', '0100010'],
    },
    {
      id: 'mouse',
      name: 'เมาส์',
      fact: 'ระบาย = 1 ว่าง = 0 ภาพทั้งภาพจึงเขียนเป็นเลขฐานสองได้ทีละแถว',
      bitmap: ['0011100', '0110110', '0110110', '0111110', '0111110', '0111110', '0011100'],
    },
    {
      id: 'lock',
      name: 'แม่กุญแจ',
      fact: 'ใช้เหตุผล: ถ้าเลขรวมกับช่องคั่นเท่ากับความกว้างพอดี ตำแหน่งทุกช่องถูกบังคับแล้ว เช่น 3 1 3 ในตาราง 7 ช่อง',
      bitmap: ['0011100', '0100010', '0100010', '1111111', '1110111', '1110111', '1111111'],
    },
    {
      id: 'wifi',
      name: 'สัญญาณไวไฟ',
      fact: 'บางช่องยังไม่แน่ใจ ให้ข้ามไปแถวอื่นก่อน แล้วกลับมาเมื่อมีข้อมูลมากขึ้น เหมือนการแก้ปัญหาแบบแบ่งย่อย',
      bitmap: ['0111110', '1000001', '0011100', '0100010', '0001000', '0001000', '0000000'],
    },
    {
      id: 'bulb',
      name: 'หลอดไฟไอเดีย',
      fact: 'ตรวจคำตอบด้วยการเทียบทุกแถวและทุกคอลัมน์กับตัวเลขใบ้ เหมือนทดสอบโปรแกรมกับทุกกรณี',
      bitmap: ['0011100', '0111110', '0111110', '0111110', '0011100', '0011100', '0001000'],
    },
  ],
  middle: [
    {
      id: 'laptop',
      name: 'แล็ปท็อป',
      fact: 'ภาพ 10×10 = 100 บิต ภาพจริงขนาด 1920×1080 มีราว 2 ล้านพิกเซล และแต่ละพิกเซลสีใช้ 24 บิต',
      bitmap: [
        '0111111110', '0100000010', '0100000010', '0100000010', '0100000010',
        '0111111110', '0000000000', '1111111111', '1000000001', '1111111111',
      ],
    },
    {
      id: 'shield',
      name: 'โล่ป้องกันไวรัส',
      fact: 'แต่ละแถวอ่านเป็นเลขฐานสองได้ เช่น 1111001111 = 975 ภาพจึงบีบอัดหรือส่งต่อเป็นตัวเลขได้',
      bitmap: [
        '0111111110', '1111111111', '1111001111', '1111001111', '1100000011',
        '1100000011', '0111001110', '0111001110', '0011111100', '0001111000',
      ],
    },
    {
      id: 'bug',
      name: 'บั๊ก (แมลงในโปรแกรม)',
      fact: 'การไล่ตัดความเป็นไปได้ทีละแถวคือการให้เหตุผลเชิงตรรกะ ใช้ทั้งแก้ปริศนาและหาบั๊กในโปรแกรม',
      bitmap: [
        '0100000010', '0010000100', '0001111000', '0011111100', '1111111111',
        '0011111100', '1111111111', '0011111100', '0101111010', '1000110001',
      ],
    },
    {
      id: 'chip',
      name: 'ชิปประมวลผล',
      fact: 'ภาพที่มีรูปแบบซ้ำ ๆ (ขาชิปเว้นช่อง) เก็บแบบย่อได้ เช่น "ซ้ำ 0101 สามครั้ง" นี่คือแนวคิดของการบีบอัดข้อมูล',
      bitmap: [
        '0101001010', '1111111111', '0100000010', '1101111011', '0101111010',
        '0101111010', '1101111011', '0100000010', '1111111111', '0101001010',
      ],
    },
  ],
};

/* ============================== วางแผนเทสี ============================== */

export interface PourLevel {
  id: string;
  capacity: number;
  /** จำนวนครั้งเทน้อยที่สุด (คำนวณด้วยตัวแก้ปริศนาแบบค้นหาแบบกว้าง ตรวจซ้ำในเทสต์) */
  par: number;
  /** แต่ละหลอดเรียงสีจากก้นขึ้นบน: r แดง b น้ำเงิน y เหลือง g เขียว p ม่วง */
  tubes: string[];
}

export const POUR_COLORS: Record<string, { name: string; fill: string; mark: string }> = {
  r: { name: 'แดง', fill: '#ef4444', mark: '●' },
  b: { name: 'น้ำเงิน', fill: '#3b82f6', mark: '■' },
  y: { name: 'เหลือง', fill: '#facc15', mark: '▲' },
  g: { name: 'เขียว', fill: '#22c55e', mark: '★' },
  p: { name: 'ม่วง', fill: '#a855f7', mark: '◆' },
};

export const POUR_LEVELS: Record<AgeTier, PourLevel[]> = {
  lower: [
    { id: 'l1', capacity: 3, par: 4, tubes: ['brr', 'bby', 'ryy', '', ''] },
    { id: 'l2', capacity: 3, par: 5, tubes: ['ybb', 'yrb', 'rry', '', ''] },
    { id: 'l3', capacity: 3, par: 6, tubes: ['yyr', 'brb', 'byr', '', ''] },
    { id: 'l4', capacity: 3, par: 7, tubes: ['ryr', 'brb', 'yby', '', ''] },
  ],
  upper: [
    { id: 'u1', capacity: 4, par: 10, tubes: ['yygg', 'ybrb', 'rbyb', 'ggrr', '', ''] },
    { id: 'u2', capacity: 4, par: 11, tubes: ['rygg', 'gyrr', 'gbrb', 'ybby', '', ''] },
    { id: 'u3', capacity: 4, par: 12, tubes: ['grry', 'ygbr', 'yggb', 'bybr', '', ''] },
    { id: 'u4', capacity: 4, par: 13, tubes: ['brgb', 'ygry', 'bgyy', 'rgbr', '', ''] },
  ],
  middle: [
    { id: 'm1', capacity: 4, par: 14, tubes: ['yrpp', 'bbgg', 'pgyb', 'gpry', 'rbry', '', ''] },
    { id: 'm2', capacity: 4, par: 15, tubes: ['pgpb', 'prbr', 'pggr', 'yrgy', 'yybb', '', ''] },
    { id: 'm3', capacity: 4, par: 16, tubes: ['gryg', 'yrbb', 'ypbr', 'pgpb', 'yrpg', '', ''] },
    { id: 'm4', capacity: 4, par: 17, tubes: ['prpb', 'grgb', 'pypr', 'ybyg', 'gybr', '', ''] },
  ],
};

/* ============================== นักสืบจับผิด ============================== */

/** ชิ้นส่วนภาพในฉาก (viewBox 400×300) */
export type SceneShape =
  | { id: string; kind: 'rect'; x: number; y: number; w: number; h: number; fill: string; rx?: number; stroke?: string }
  | { id: string; kind: 'circle'; cx: number; cy: number; r: number; fill: string; stroke?: string }
  | { id: string; kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: string; stroke?: string }
  | { id: string; kind: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number }
  | { id: string; kind: 'poly'; points: string; fill: string };

export interface SceneDiff {
  id: string;
  /** จุดกึ่งกลางและรัศมีพื้นที่คลิก (หน่วย viewBox) */
  x: number;
  y: number;
  r: number;
  label: string;
  /** ภาพขวาเปลี่ยนชิ้นส่วนเดิม (patch) ซ่อนชิ้นส่วน (hide) หรือเพิ่มชิ้นส่วนใหม่ (add) */
  patch?: { id: string; changes: Record<string, string | number> }[];
  hide?: string[];
  add?: SceneShape[];
}

export interface PictureLevel {
  id: string;
  title: string;
  shapes: SceneShape[];
  diffs: SceneDiff[];
}

export interface CodeLine {
  text: string;
  /** ระดับย่อหน้า (บล็อกที่อยู่ในบล็อกครอบ) */
  indent?: number;
}

export interface CodeDiff {
  /** แถวที่ต่าง (นับจาก 0) */
  line: number;
  /** ข้อความแถวนั้นในโปรแกรมที่มีบั๊ก */
  buggy: string;
  explain: string;
}

export interface CodeLevel {
  id: string;
  goal: string;
  language: 'blocks' | 'python';
  correct: CodeLine[];
  diffs: CodeDiff[];
}

const desk: SceneShape[] = [
  { id: 'wall', kind: 'rect', x: 0, y: 0, w: 400, h: 210, fill: '#e0f2fe' },
  { id: 'window', kind: 'rect', x: 24, y: 24, w: 110, h: 80, fill: '#bae6fd', rx: 6, stroke: '#0369a1' },
  { id: 'window-bar-v', kind: 'line', x1: 79, y1: 24, x2: 79, y2: 104, stroke: '#0369a1', width: 4 },
  { id: 'window-bar-h', kind: 'line', x1: 24, y1: 64, x2: 134, y2: 64, stroke: '#0369a1', width: 4 },
  { id: 'clock', kind: 'circle', cx: 330, cy: 52, r: 28, fill: '#ffffff', stroke: '#334155' },
  { id: 'clock-hour', kind: 'line', x1: 330, y1: 52, x2: 330, y2: 34, stroke: '#334155', width: 4 },
  { id: 'clock-minute', kind: 'line', x1: 330, y1: 52, x2: 348, y2: 52, stroke: '#334155', width: 3 },
  { id: 'desk', kind: 'rect', x: 0, y: 210, w: 400, h: 90, fill: '#d6a16b' },
  { id: 'monitor', kind: 'rect', x: 150, y: 78, w: 130, h: 92, fill: '#1e293b', rx: 8 },
  { id: 'screen', kind: 'rect', x: 160, y: 88, w: 110, h: 72, fill: '#38bdf8', rx: 4 },
  { id: 'screen-sun', kind: 'circle', cx: 245, cy: 108, r: 10, fill: '#fde047' },
  { id: 'screen-hill', kind: 'poly', points: '160,160 200,124 236,160', fill: '#16a34a' },
  { id: 'stand', kind: 'rect', x: 205, y: 170, w: 20, h: 26, fill: '#475569' },
  { id: 'stand-base', kind: 'rect', x: 185, y: 194, w: 60, h: 10, fill: '#475569', rx: 4 },
  { id: 'keyboard', kind: 'rect', x: 150, y: 224, w: 130, h: 30, fill: '#f8fafc', rx: 5, stroke: '#64748b' },
  { id: 'keys', kind: 'line', x1: 160, y1: 239, x2: 270, y2: 239, stroke: '#94a3b8', width: 8 },
  { id: 'mouse', kind: 'ellipse', cx: 312, cy: 240, rx: 13, ry: 18, fill: '#f8fafc', stroke: '#64748b' },
  { id: 'cup', kind: 'rect', x: 48, y: 222, w: 34, h: 40, fill: '#f97316', rx: 5 },
  { id: 'cup-handle', kind: 'circle', cx: 86, cy: 240, r: 9, fill: '#d6a16b', stroke: '#f97316' },
  { id: 'pot', kind: 'rect', x: 344, y: 178, w: 34, h: 34, fill: '#b45309', rx: 4 },
  { id: 'leaf-1', kind: 'ellipse', cx: 352, cy: 166, rx: 9, ry: 16, fill: '#22c55e' },
  { id: 'leaf-2', kind: 'ellipse', cx: 370, cy: 162, rx: 9, ry: 18, fill: '#16a34a' },
  { id: 'flower', kind: 'circle', cx: 361, cy: 146, r: 8, fill: '#ec4899' },
];

const robot: SceneShape[] = [
  { id: 'bg', kind: 'rect', x: 0, y: 0, w: 400, h: 300, fill: '#ede9fe' },
  { id: 'floor', kind: 'rect', x: 0, y: 248, w: 400, h: 52, fill: '#c4b5fd' },
  { id: 'antenna', kind: 'line', x1: 200, y1: 46, x2: 200, y2: 74, stroke: '#475569', width: 4 },
  { id: 'antenna-ball', kind: 'circle', cx: 200, cy: 40, r: 9, fill: '#ef4444' },
  { id: 'head', kind: 'rect', x: 150, y: 74, w: 100, h: 66, fill: '#94a3b8', rx: 12 },
  { id: 'eye-left', kind: 'circle', cx: 180, cy: 102, r: 12, fill: '#ffffff' },
  { id: 'eye-right', kind: 'circle', cx: 220, cy: 102, r: 12, fill: '#ffffff' },
  { id: 'pupil-left', kind: 'circle', cx: 180, cy: 102, r: 5, fill: '#0f172a' },
  { id: 'pupil-right', kind: 'circle', cx: 220, cy: 102, r: 5, fill: '#0f172a' },
  { id: 'mouth', kind: 'rect', x: 182, y: 122, w: 36, h: 7, fill: '#0f172a', rx: 3 },
  { id: 'body', kind: 'rect', x: 140, y: 146, w: 120, h: 86, fill: '#64748b', rx: 14 },
  { id: 'btn-1', kind: 'circle', cx: 176, cy: 176, r: 8, fill: '#22c55e' },
  { id: 'btn-2', kind: 'circle', cx: 200, cy: 176, r: 8, fill: '#facc15' },
  { id: 'btn-3', kind: 'circle', cx: 224, cy: 176, r: 8, fill: '#3b82f6' },
  { id: 'screen', kind: 'rect', x: 168, y: 196, w: 64, h: 22, fill: '#0f172a', rx: 4 },
  { id: 'arm-left', kind: 'rect', x: 108, y: 156, w: 32, h: 14, fill: '#94a3b8', rx: 7 },
  { id: 'arm-right', kind: 'rect', x: 260, y: 156, w: 32, h: 14, fill: '#94a3b8', rx: 7 },
  { id: 'hand-left', kind: 'circle', cx: 104, cy: 163, r: 11, fill: '#475569' },
  { id: 'hand-right', kind: 'circle', cx: 296, cy: 163, r: 11, fill: '#475569' },
  { id: 'wheel-left', kind: 'circle', cx: 168, cy: 246, r: 18, fill: '#1e293b' },
  { id: 'wheel-right', kind: 'circle', cx: 232, cy: 246, r: 18, fill: '#1e293b' },
  { id: 'box', kind: 'rect', x: 312, y: 206, w: 52, h: 42, fill: '#d97706', rx: 4 },
];

const garden: SceneShape[] = [
  { id: 'sky', kind: 'rect', x: 0, y: 0, w: 400, h: 210, fill: '#bfdbfe' },
  { id: 'sun', kind: 'circle', cx: 62, cy: 56, r: 30, fill: '#fde047' },
  { id: 'cloud-1', kind: 'ellipse', cx: 250, cy: 50, rx: 46, ry: 18, fill: '#ffffff' },
  { id: 'cloud-2', kind: 'ellipse', cx: 282, cy: 40, rx: 30, ry: 16, fill: '#ffffff' },
  { id: 'ground', kind: 'rect', x: 0, y: 210, w: 400, h: 90, fill: '#86efac' },
  { id: 'trunk', kind: 'rect', x: 300, y: 140, w: 20, h: 76, fill: '#92400e' },
  { id: 'crown', kind: 'circle', cx: 310, cy: 120, r: 42, fill: '#16a34a' },
  { id: 'apple', kind: 'circle', cx: 290, cy: 118, r: 7, fill: '#ef4444' },
  { id: 'pole', kind: 'rect', x: 140, y: 150, w: 8, h: 66, fill: '#475569' },
  { id: 'sensor', kind: 'rect', x: 126, y: 130, w: 36, h: 24, fill: '#1e293b', rx: 4 },
  { id: 'sensor-light', kind: 'circle', cx: 144, cy: 142, r: 6, fill: '#22c55e' },
  { id: 'pipe', kind: 'rect', x: 40, y: 236, w: 200, h: 8, fill: '#0ea5e9', rx: 4 },
  { id: 'drop', kind: 'ellipse', cx: 120, cy: 258, rx: 6, ry: 9, fill: '#0ea5e9' },
  { id: 'flower-1', kind: 'circle', cx: 60, cy: 216, r: 9, fill: '#f472b6' },
  { id: 'flower-2', kind: 'circle', cx: 90, cy: 220, r: 9, fill: '#f472b6' },
  { id: 'flower-3', kind: 'circle', cx: 200, cy: 218, r: 9, fill: '#f472b6' },
  { id: 'panel', kind: 'rect', x: 350, y: 236, w: 40, h: 26, fill: '#1d4ed8', rx: 3 },
];

export const PICTURE_LEVELS: PictureLevel[] = [
  {
    id: 'desk',
    title: 'โต๊ะคอมพิวเตอร์ของฉัน',
    shapes: desk,
    diffs: [
      { id: 'screen', x: 215, y: 124, r: 34, label: 'สีหน้าจอเปลี่ยน', patch: [{ id: 'screen', changes: { fill: '#a78bfa' } }] },
      { id: 'mouse', x: 312, y: 240, r: 24, label: 'เมาส์หายไป', hide: ['mouse'] },
      { id: 'clock', x: 330, y: 52, r: 30, label: 'เข็มนาฬิกาชี้ต่างกัน', patch: [{ id: 'clock-minute', changes: { x2: 330, y2: 72 } }] },
      { id: 'flower', x: 361, y: 146, r: 16, label: 'ดอกไม้เปลี่ยนสี', patch: [{ id: 'flower', changes: { fill: '#facc15' } }] },
      { id: 'cup', x: 66, y: 242, r: 26, label: 'แก้วน้ำเปลี่ยนสี', patch: [{ id: 'cup', changes: { fill: '#22c55e' } }, { id: 'cup-handle', changes: { stroke: '#22c55e' } }] },
    ],
  },
  {
    id: 'robot',
    title: 'หุ่นยนต์ผู้ช่วย',
    shapes: robot,
    diffs: [
      { id: 'antenna', x: 200, y: 40, r: 16, label: 'ลูกบอลเสาอากาศเปลี่ยนสี', patch: [{ id: 'antenna-ball', changes: { fill: '#22c55e' } }] },
      { id: 'pupil', x: 220, y: 102, r: 16, label: 'ตาขวาไม่มีลูกตา', hide: ['pupil-right'] },
      { id: 'button', x: 224, y: 176, r: 14, label: 'ปุ่มบนตัวหายไปหนึ่งปุ่ม', hide: ['btn-3'] },
      { id: 'arm', x: 286, y: 163, r: 22, label: 'แขนขวายาวขึ้น', patch: [{ id: 'arm-right', changes: { w: 48 } }, { id: 'hand-right', changes: { cx: 312 } }] },
      { id: 'box', x: 338, y: 227, r: 30, label: 'กล่องเปลี่ยนสี', patch: [{ id: 'box', changes: { fill: '#0ea5e9' } }] },
    ],
  },
  {
    id: 'garden',
    title: 'สวนอัจฉริยะรดน้ำเอง',
    shapes: garden,
    diffs: [
      { id: 'sensor', x: 144, y: 142, r: 18, label: 'ไฟเซนเซอร์เปลี่ยนจากเขียวเป็นแดง', patch: [{ id: 'sensor-light', changes: { fill: '#ef4444' } }] },
      { id: 'cloud', x: 282, y: 40, r: 26, label: 'เมฆก้อนเล็กหายไป', hide: ['cloud-2'] },
      { id: 'apple', x: 290, y: 118, r: 14, label: 'แอปเปิลบนต้นหายไป', hide: ['apple'] },
      { id: 'flower', x: 200, y: 218, r: 16, label: 'ดอกไม้ดอกที่สามเปลี่ยนสี', patch: [{ id: 'flower-3', changes: { fill: '#a855f7' } }] },
      { id: 'drop', x: 120, y: 258, r: 16, label: 'มีหยดน้ำเพิ่มขึ้น', add: [{ id: 'drop-extra', kind: 'ellipse', cx: 120, cy: 280, rx: 6, ry: 9, fill: '#0ea5e9' }] },
    ],
  },
];

export const BLOCK_LEVELS: CodeLevel[] = [
  {
    id: 'square',
    goal: 'วาดรูปสี่เหลี่ยมจัตุรัสด้านละ 100 ก้าว',
    language: 'blocks',
    correct: [
      { text: 'เมื่อคลิกธงเขียว' },
      { text: 'ปากกาลง' },
      { text: 'ทำซ้ำ 4 ครั้ง' },
      { text: 'เดิน 100 ก้าว', indent: 1 },
      { text: 'หมุนขวา 90 องศา', indent: 1 },
      { text: 'ปากกาขึ้น' },
    ],
    diffs: [
      { line: 1, buggy: 'ปากกาขึ้น', explain: 'ยกปากกาขึ้นตั้งแต่แรก ตัวละครเดินแต่ไม่มีเส้นปรากฏเลย' },
      { line: 2, buggy: 'ทำซ้ำ 3 ครั้ง', explain: 'ทำซ้ำแค่ 3 ครั้ง ได้แค่ 3 ด้าน สี่เหลี่ยมไม่ปิด' },
      { line: 4, buggy: 'หมุนขวา 60 องศา', explain: 'หมุน 60 องศาจะได้มุมของรูปหกเหลี่ยม สี่เหลี่ยมจัตุรัสต้องหมุน 90 องศา' },
    ],
  },
  {
    id: 'walk',
    goal: 'แมวพูด "สวัสดี" 2 วินาที แล้วเดินไปทางขวาอย่างนุ่มนวล',
    language: 'blocks',
    correct: [
      { text: 'เมื่อคลิกธงเขียว' },
      { text: 'ไปที่ x: 0 y: 0' },
      { text: 'พูด "สวัสดี" เป็นเวลา 2 วินาที' },
      { text: 'ทำซ้ำ 10 ครั้ง' },
      { text: 'เปลี่ยน x ทีละ 10', indent: 1 },
      { text: 'รอ 0.1 วินาที', indent: 1 },
    ],
    diffs: [
      { line: 2, buggy: 'พูด "สวัสดี" เป็นเวลา 20 วินาที', explain: 'พูดนาน 20 วินาที ทั้งห้องต้องรอนานเกินโจทย์' },
      { line: 4, buggy: 'เปลี่ยน x ทีละ -10', explain: 'ค่า x ติดลบทำให้แมวเดินไปทางซ้าย แทนที่จะไปทางขวา' },
      { line: 5, buggy: 'รอ 0 วินาที', explain: 'ไม่รอเลย แมวจะวาร์ปไปปลายทางทันที ไม่เห็นการเดิน' },
    ],
  },
  {
    id: 'bounce',
    goal: 'ลูกบอลวิ่งไม่หยุด ชนขอบแล้วเด้งกลับ และได้คะแนนทุกครั้งที่ชน',
    language: 'blocks',
    correct: [
      { text: 'เมื่อคลิกธงเขียว' },
      { text: 'ตั้งค่า คะแนน เป็น 0' },
      { text: 'ทำซ้ำตลอดไป' },
      { text: 'เดิน 5 ก้าว', indent: 1 },
      { text: 'ถ้า แตะขอบ แล้ว', indent: 1 },
      { text: 'เปลี่ยน คะแนน ทีละ 1', indent: 2 },
      { text: 'เด้งกลับเมื่อชนขอบ', indent: 2 },
    ],
    diffs: [
      { line: 1, buggy: 'ตั้งค่า คะแนน เป็น 10', explain: 'เริ่มคะแนนที่ 10 ทั้งที่ยังไม่ได้ชนขอบเลย ผลจึงไม่ถูกต้อง' },
      { line: 2, buggy: 'ทำซ้ำ 1 ครั้ง', explain: 'ทำซ้ำครั้งเดียว ลูกบอลขยับ 5 ก้าวแล้วหยุด ไม่วิ่งไม่หยุดตามโจทย์' },
      { line: 4, buggy: 'ถ้า แตะสีแดง แล้ว', explain: 'ตรวจผิดเงื่อนไข ต้องตรวจว่าแตะขอบ ไม่ใช่แตะสีแดง' },
    ],
  },
];

export const PYTHON_LEVELS: CodeLevel[] = [
  {
    id: 'sum',
    goal: 'รวมเลข 1 ถึง 10 แล้วแสดงผล 55',
    language: 'python',
    correct: [
      { text: 'total = 0' },
      { text: 'for i in range(1, 11):' },
      { text: 'total = total + i', indent: 1 },
      { text: 'print(total)' },
    ],
    diffs: [
      { line: 0, buggy: 'total = 1', explain: 'เริ่มที่ 1 ทำให้ผลรวมเกินไป 1 ได้ 56 แทน 55' },
      { line: 1, buggy: 'for i in range(1, 10):', explain: 'range(1, 10) หยุดที่ 9 ไม่รวม 10 ต้องเขียน range(1, 11)' },
    ],
  },
  {
    id: 'pass',
    goal: 'รับคะแนนแล้วบอกว่า "ผ่าน" เมื่อได้ตั้งแต่ 50 ขึ้นไป',
    language: 'python',
    correct: [
      { text: 'score = int(input("คะแนน: "))' },
      { text: 'if score >= 50:' },
      { text: 'print("ผ่าน")', indent: 1 },
      { text: 'else:' },
      { text: 'print("ไม่ผ่าน")', indent: 1 },
    ],
    diffs: [
      { line: 0, buggy: 'score = input("คะแนน: ")', explain: 'input() ได้ข้อความ (str) ต้องแปลงเป็นจำนวนเต็มด้วย int() ก่อนเทียบกับ 50 ไม่งั้นเกิด TypeError' },
      { line: 1, buggy: 'if score > 50:', explain: 'ใช้ > ทำให้คนได้ 50 พอดีไม่ผ่าน โจทย์บอกตั้งแต่ 50 ต้องใช้ >=' },
      { line: 4, buggy: 'print("ผ่าน")', explain: 'ทั้งสองทางพิมพ์ "ผ่าน" เหมือนกัน คนที่ไม่ผ่านก็จะเห็นว่าผ่าน' },
    ],
  },
  {
    id: 'max',
    goal: 'หาค่าที่มากที่สุดในรายการตัวเลข',
    language: 'python',
    correct: [
      { text: 'nums = [4, 9, 2, 7]' },
      { text: 'biggest = nums[0]' },
      { text: 'for n in nums:' },
      { text: 'if n > biggest:', indent: 1 },
      { text: 'biggest = n', indent: 2 },
      { text: 'print(biggest)' },
    ],
    diffs: [
      { line: 1, buggy: 'biggest = 0', explain: 'เริ่มที่ 0 ใช้ไม่ได้ถ้าทุกตัวติดลบ ควรเริ่มจากสมาชิกตัวแรกของรายการ' },
      { line: 3, buggy: 'if n < biggest:', explain: 'ใช้ < กลายเป็นหาค่าที่น้อยกว่า ไม่ใช่ค่ามากที่สุด' },
      { line: 5, buggy: 'print(n)', explain: 'พิมพ์ n ได้ตัวสุดท้ายของรายการ (7) ไม่ใช่ค่ามากที่สุด' },
    ],
  },
];
