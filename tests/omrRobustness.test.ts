import { describe, expect, it } from 'vitest';
import {
  BUBBLE_R,
  MARKER_CENTERS,
  MARKER_SIZE,
  SHEET_H,
  SHEET_W,
  answerBubble,
  encodeExamCode,
  examCodeBubble,
  studentNoBubble,
  type Point,
} from '../src/utils/answerSheet';
import {
  applyHomography,
  scanAnswerSheets,
  solveHomography,
  type GrayImage,
  type Homography,
} from '../src/utils/omrScanner';

/* ---------- ตัววาดภาพจำลอง: วาดกระดาษคำตอบลงภาพเทาด้วยมุมมองเอียงได้ ---------- */

type Shape =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; gray: number }
  | { kind: 'disk'; c: Point; r: number; gray: number }
  | { kind: 'ring'; c: Point; r: number; t: number; gray: number };

interface FakeSheet {
  examCode: number;
  questionCount: number;
  choiceCount: number;
  studentNo: number | null;
  answers: (number | null | number[])[];
  /** มุมแผ่น (ซ้ายบน ขวาบน ขวาล่าง ซ้ายล่าง) ในภาพ */
  corners: Point[];
  missingMarker?: number;
}

const sheetShapes = (s: FakeSheet): Shape[] => {
  const shapes: Shape[] = [];
  MARKER_CENTERS.forEach((c, i) => {
    if (i !== s.missingMarker) shapes.push({ kind: 'rect', x: c.x - MARKER_SIZE / 2, y: c.y - MARKER_SIZE / 2, w: MARKER_SIZE, h: MARKER_SIZE, gray: 25 });
  });
  // ตัวหนังสือหัวกระดาษจำลอง (ขีดเข้ม ๆ) กันไม่ให้ไปสับสนกับสี่เหลี่ยมมุม
  for (let i = 0; i < 18; i += 1) shapes.push({ kind: 'rect', x: 16 + i * 3.4, y: 6, w: 2.2, h: 3.4, gray: 30 });
  shapes.push({ kind: 'rect', x: 16, y: 20, w: 60, h: 0.4, gray: 60 });
  encodeExamCode(s.examCode).forEach((bit, i) => {
    shapes.push({ kind: 'ring', c: examCodeBubble(i), r: BUBBLE_R, t: 0.3, gray: 40 });
    if (bit) shapes.push({ kind: 'disk', c: examCodeBubble(i), r: BUBBLE_R, gray: 25 });
  });
  ([0, 1] as const).forEach((col) => {
    for (let d = 0; d < 10; d += 1) {
      shapes.push({ kind: 'ring', c: studentNoBubble(col, d), r: BUBBLE_R, t: 0.3, gray: 40 });
    }
    if (s.studentNo !== null) {
      const digit = col === 0 ? Math.floor(s.studentNo / 10) : s.studentNo % 10;
      shapes.push({ kind: 'disk', c: studentNoBubble(col, digit), r: BUBBLE_R * 0.9, gray: 70 });
    }
  });
  for (let q = 0; q < s.questionCount; q += 1) {
    for (let c = 0; c < s.choiceCount; c += 1) shapes.push({ kind: 'ring', c: answerBubble(q, c), r: BUBBLE_R, t: 0.3, gray: 40 });
    const marked = s.answers[q];
    const list = marked === null || marked === undefined ? [] : Array.isArray(marked) ? marked : [marked];
    // ดินสอฝนไม่เต็มวงพอดี: รัศมี 85% และสีเทาเข้ม (ไม่ดำสนิท)
    list.forEach((c) => shapes.push({ kind: 'disk', c: answerBubble(q, c), r: BUBBLE_R * 0.85, gray: 75 }));
  }
  return shapes;
};

interface MarkStyle {
  /** สีดินสอ (0 = ดำ, 238 = สีกระดาษ) */
  gray: number;
  /** ขนาดรอยฝนเทียบกับวง */
  fill: number;
  /** ฝนเยื้องจากกลางวง (มม.) */
  offset: number;
}

const styleMarks = (shapes: Shape[], mark?: MarkStyle): Shape[] => (mark
  ? shapes.map((shape) => (shape.kind === 'disk' && shape.gray === 75
    ? { ...shape, gray: mark.gray, r: BUBBLE_R * mark.fill, c: { x: shape.c.x + mark.offset, y: shape.c.y + mark.offset * 0.5 } }
    : shape))
  : shapes);

const render = (width: number, height: number, sheets: FakeSheet[], opts: { noise?: number; gradient?: number; seed?: number; mark?: MarkStyle } = {}): GrayImage => {
  let seed = opts.seed ?? 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const data = new Uint8Array(width * height);
  // พื้นโต๊ะสีกลาง ๆ + แสงไม่เท่ากัน
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data[y * width + x] = 150;
  }
  const sheetSrc = [MARKER_CENTERS[0], MARKER_CENTERS[1], MARKER_CENTERS[3], MARKER_CENTERS[2]];
  for (const sheet of sheets) {
    const toImg = solveHomography(sheetSrc, sheet.corners) as Homography;
    const toSheet = solveHomography(sheet.corners, sheetSrc) as Homography;
    // กระดาษขาว (ขอบนอกเล็กน้อยรอบกรอบสี่เหลี่ยมมุม)
    const paper: Shape = { kind: 'rect', x: 0, y: 0, w: SHEET_W, h: SHEET_H, gray: 238 };
    const shapesFn = (sheet: FakeSheet) => styleMarks(sheetShapes(sheet), opts.mark);
    for (const shape of [paper, ...shapesFn(sheet)]) {
      const box = shape.kind === 'rect'
        ? [{ x: shape.x, y: shape.y }, { x: shape.x + shape.w, y: shape.y }, { x: shape.x, y: shape.y + shape.h }, { x: shape.x + shape.w, y: shape.y + shape.h }]
        : [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: shape.c.x + sx * (shape.r + 0.5), y: shape.c.y + sy * (shape.r + 0.5) })));
      const pts = box.map((p) => applyHomography(toImg, p));
      const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x))));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(...pts.map((p) => p.x))));
      const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y))));
      const y1 = Math.min(height - 1, Math.ceil(Math.max(...pts.map((p) => p.y))));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const p = applyHomography(toSheet, { x: x + 0.5, y: y + 0.5 });
          let inside = false;
          if (shape.kind === 'rect') inside = p.x >= shape.x && p.x <= shape.x + shape.w && p.y >= shape.y && p.y <= shape.y + shape.h;
          else {
            const d = Math.hypot(p.x - shape.c.x, p.y - shape.c.y);
            inside = shape.kind === 'disk' ? d <= shape.r : Math.abs(d - shape.r) <= shape.t / 2;
          }
          if (!inside) continue;
          const idx = y * width + x;
          data[idx] = shape === paper ? shape.gray : Math.min(data[idx], shape.gray);
        }
      }
    }
  }
  const noise = opts.noise ?? 0;
  const gradient = opts.gradient ?? 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const shade = gradient * (x / width) + (rand() - 0.5) * noise;
      data[idx] = Math.max(0, Math.min(255, Math.round(data[idx] - shade)));
    }
  }
  return { width, height, data };
};

const answersFor = (count: number, choices: number) => Array.from({ length: count }, (_, q) => (q * 7 + 3) % choices);
const opts40 = { questionCount: 40, choiceCount: 4 };
const resolve = (code: number | null) => (code === 1234 ? opts40 : null);

/* ---------- สภาพภาพถ่ายยาก ๆ ที่เจอจริงในห้องเรียน ---------- */
interface Cond {
  name: string;
  pencil?: number;
  fill?: number;
  offset?: number;
  blur?: number;
  rot?: number;
  scale?: number;
  persp?: number;
  band?: number;
  darken?: number;
  noise?: number;
  gradient?: number;
  erased?: number;
}

const boxBlur = (img: GrayImage, passes: number) => {
  const { width: w, height: h } = img;
  let src = Float32Array.from(img.data);
  for (let p = 0; p < passes; p += 1) {
    const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0; let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx; const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          s += src[yy * w + xx]; n += 1;
        }
        dst[y * w + x] = s / n;
      }
    }
    src = dst;
  }
  img.data.set(Array.from(src, (v) => Math.round(v)));
};

const cornersFor = (W: number, H: number, c: Cond): Point[] => {
  const scale = c.scale ?? 0.84;
  const sw = W * scale;
  const sh = sw * (124 / 184);
  const cx = W / 2; const cy = H / 2;
  const half = [[-sw / 2, -sh / 2], [sw / 2, -sh / 2], [sw / 2, sh / 2], [-sw / 2, sh / 2]];
  const persp = c.persp ?? 0;
  const pts = half.map(([x, y], i) => [i < 2 ? x * (1 - persp) : x, y]);
  const a = ((c.rot ?? 0) * Math.PI) / 180;
  return pts.map(([x, y]) => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) }));
};

const runCond = (c: Cond) => {
  const W = 1100; const H = 1000;
  const answers = answersFor(40, 4);
  const sheet: FakeSheet = { examCode: 1234, questionCount: 40, choiceCount: 4, studentNo: 27, answers, corners: cornersFor(W, H, c) };
  const mark: MarkStyle = { gray: c.pencil ?? 75, fill: c.fill ?? 0.85, offset: c.offset ?? 0 };
  const img = render(W, H, [sheet], { noise: c.noise ?? 6, gradient: c.gradient ?? 0, seed: 11, mark });
  if (c.erased) {
    // รอยยางลบจาง ๆ ที่ตัวเลือกถัดไปทุกข้อที่ 3
    const toImg = solveHomography([MARKER_CENTERS[0], MARKER_CENTERS[1], MARKER_CENTERS[3], MARKER_CENTERS[2]], sheet.corners) as Homography;
    for (let q = 0; q < 40; q += 3) {
      const p = applyHomography(toImg, answerBubble(q, (answers[q] + 1) % 4));
      for (let dy = -6; dy <= 6; dy += 1) for (let dx = -6; dx <= 6; dx += 1) {
        if (dx * dx + dy * dy > 30) continue;
        const idx = Math.round(p.y + dy) * W + Math.round(p.x + dx);
        img.data[idx] = Math.min(img.data[idx], c.erased);
      }
    }
  }
  if (c.band) {
    for (let y = 0; y < H; y += 1) for (let x = Math.floor(W * 0.4); x < W * 0.62; x += 1) {
      const idx = y * W + x; img.data[idx] = Math.max(0, img.data[idx] - c.band);
    }
  }
  if (c.darken) for (let i = 0; i < img.data.length; i += 1) img.data[i] = Math.round(img.data[i] * c.darken);
  if (c.blur) boxBlur(img, c.blur);
  return { result: scanAnswerSheets(img, resolve, opts40), answers };
};

const readable: Cond[] = [
  { name: 'ภาพปกติ' },
  { name: 'ดินสออ่อน (เทา 130)', pencil: 130 },
  { name: 'ดินสออ่อนมาก (เทา 165)', pencil: 165 },
  { name: 'ฝนเป็นจุดครึ่งวง', fill: 0.5 },
  { name: 'ฝนเยื้องกลางวง 0.9 มม.', offset: 0.9 },
  { name: 'ภาพเบลอ', blur: 2 },
  { name: 'ภาพเบลอมาก', blur: 4 },
  { name: 'กระดาษเล็กในภาพ (40%)', scale: 0.4 },
  { name: 'กระดาษเล็กมาก (30%)', scale: 0.3 },
  { name: 'เอียง 20°', rot: 20 },
  { name: 'เอียง 35°', rot: 35, scale: 0.6 },
  { name: 'ถ่ายแนวตั้ง (หมุน 90°)', rot: 90, scale: 0.55 },
  { name: 'มุมมองบิดแรง', persp: 0.18 },
  { name: 'เงาพาดกลางแผ่น', band: 90 },
  { name: 'แสงน้อย + สัญญาณรบกวน', darken: 0.55, noise: 25 },
  { name: 'มีรอยยางลบ', erased: 185 },
  { name: 'สัญญาณรบกวนแรง', noise: 70 },
  { name: 'ผสมแบบกล้องมือถือจริง', blur: 2, noise: 25, gradient: 60, rot: 8, pencil: 110, persp: 0.06 },
];

describe('อ่านกระดาษคำตอบได้ในสภาพภาพถ่ายยาก ๆ (ไม่เลือกคำตอบผิด)', () => {
  it.each(readable)('$name', (c) => {
    const { result, answers } = runCond(c);
    expect(result.error).toBeNull();
    const sheet = result.sheets[0];
    expect(sheet.examCode).toBe(1234);
    expect(sheet.studentNo).toBe(27);
    expect(sheet.answers).toEqual(answers);
  });

  it('มุมดำหลุดกรอบภาพ: แจ้งให้ถ่ายใหม่ ไม่อ่านมั่ว', () => {
    const { result } = runCond({ name: 'มุมหลุดกรอบ', rot: 35 });
    expect(result.sheets).toEqual([]);
    expect(result.error).toContain('มุม');
  });
});
