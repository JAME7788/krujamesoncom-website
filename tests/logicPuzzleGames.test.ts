import { describe, expect, it } from 'vitest';
import {
  bitmapClues,
  canPour,
  emptyPixelGrid,
  findSpotHit,
  isPixelPuzzleSolved,
  isPourSolved,
  lineClue,
  parsePourTubes,
  pour,
  pourStars,
  solvePourMinMoves,
  type PixelCell,
} from '../src/utils/logicPuzzles';
import {
  BLOCK_LEVELS,
  PICTURE_LEVELS,
  PIXEL_PUZZLES,
  POUR_COLORS,
  POUR_LEVELS,
  PYTHON_LEVELS,
} from '../src/data/logicPuzzleLevels';
import { getGameTargetUnits } from '../src/services/gameProgressService';
import { gameLessons } from '../src/data/gameLessons';

describe('ไขภาพลับพิกเซล', () => {
  it('คำนวณตัวเลขใบ้ของแถวได้ถูกต้อง', () => {
    expect(lineClue('11101'.split(''))).toEqual([3, 1]);
    expect(lineClue('00000'.split(''))).toEqual([0]);
    expect(lineClue([1, 0, 1, 1, 0])).toEqual([1, 2]);
  });

  it('ยอมรับคำตอบที่ตรงตัวเลขใบ้ แม้ไม่เหมือนภาพเฉลยทุกช่อง', () => {
    // เฉลยแนวทแยง: คำใบ้ทุกแถว/คอลัมน์เป็น 1 → ทแยงอีกด้านก็ตรงเงื่อนไขเช่นกัน
    const bitmap = ['10', '01'];
    const other: PixelCell[][] = [[0, 1], [1, 0]];
    expect(isPixelPuzzleSolved(other, bitmap)).toBe(true);
    expect(isPixelPuzzleSolved(emptyPixelGrid(bitmap), bitmap)).toBe(false);
    // กากบาทนับเป็นช่องว่าง
    expect(isPixelPuzzleSolved([[1, 2], [2, 1]], bitmap)).toBe(true);
  });

  it.each(Object.entries(PIXEL_PUZZLES))('ภาพระดับ %s เป็นตารางจัตุรัส ไม่ว่างเปล่า และระบายตามเฉลยแล้วผ่าน', (_tier, puzzles) => {
    const ids = new Set<string>();
    for (const puzzle of puzzles) {
      expect(ids.has(puzzle.id)).toBe(false);
      ids.add(puzzle.id);
      const size = puzzle.bitmap.length;
      expect(puzzle.bitmap.every((row) => row.length === size && /^[01]+$/.test(row))).toBe(true);
      expect(puzzle.bitmap.join('')).toContain('1');
      const answer = puzzle.bitmap.map((row) => row.split('').map((c) => (c === '1' ? 1 : 0) as PixelCell));
      expect(isPixelPuzzleSolved(answer, puzzle.bitmap)).toBe(true);
      expect(bitmapClues(puzzle.bitmap).cols).toHaveLength(size);
      expect(puzzle.fact.length).toBeGreaterThan(20);
    }
  });
});

describe('วางแผนเทสี', () => {
  it('เทได้เฉพาะสีตรงกันหรือหลอดว่าง และเทเท่าที่มีที่', () => {
    const tubes = parsePourTubes(['rbb', 'rr', '', 'yyy']);
    expect(canPour(tubes, 0, 1, 3)).toBe(false); // บนสุด b ลงบน r ไม่ได้
    expect(canPour(tubes, 0, 2, 3)).toBe(true);
    expect(canPour(tubes, 1, 3, 3)).toBe(false); // หลอดเต็ม
    const next = pour(tubes, 0, 2, 3);
    expect(next[0]).toEqual(['r']);
    expect(next[2]).toEqual(['b', 'b']);
    expect(tubes[0]).toEqual(['r', 'b', 'b']); // ไม่แก้ของเดิม
    const partial = pour(parsePourTubes(['bbb', 'rb']), 0, 1, 3);
    expect(partial).toEqual([['b', 'b'], ['r', 'b', 'b']]);
    expect(isPourSolved(parsePourTubes(['rrr', '', 'bbb']), 3)).toBe(true);
    expect(isPourSolved(parsePourTubes(['rr', 'r', 'bbb']), 3)).toBe(false);
  });

  it('ให้ดาวตามจำนวนขั้นเทียบกับค่าน้อยที่สุด', () => {
    expect(pourStars(10, 10)).toBe(3);
    expect(pourStars(13, 10)).toBe(2);
    expect(pourStars(14, 10)).toBe(1);
  });

  it.each(Object.entries(POUR_LEVELS))('ด่านระดับ %s แก้ได้จริง และค่าน้อยที่สุดตรงกับที่ประกาศ', (_tier, levels) => {
    for (const level of levels) {
      const tubes = parsePourTubes(level.tubes);
      const counts = new Map<string, number>();
      tubes.flat().forEach((color) => counts.set(color, (counts.get(color) || 0) + 1));
      for (const [color, count] of counts) {
        expect(POUR_COLORS[color], `${level.id} สี ${color}`).toBeDefined();
        expect(count, `${level.id} สี ${color}`).toBe(level.capacity);
      }
      expect(tubes.every((tube) => tube.length <= level.capacity)).toBe(true);
      expect(isPourSolved(tubes, level.capacity)).toBe(false);
      expect(solvePourMinMoves(tubes, level.capacity), level.id).toBe(level.par);
    }
  });
});

describe('นักสืบจับผิด', () => {
  it('คลิกในรัศมีจุดต่างที่ยังไม่พบเท่านั้นจึงนับ', () => {
    const spots = [{ id: 'a', x: 100, y: 100, r: 20 }, { id: 'b', x: 300, y: 200, r: 10 }];
    expect(findSpotHit(spots, new Set(), 110, 110)?.id).toBe('a');
    expect(findSpotHit(spots, new Set(['a']), 110, 110)).toBeNull();
    expect(findSpotHit(spots, new Set(), 200, 200)).toBeNull();
  });

  it('ภาพทุกด่านมีจุดต่าง 5 จุด อ้างถึงชิ้นส่วนที่มีอยู่จริง และอยู่ในกรอบภาพ', () => {
    for (const level of PICTURE_LEVELS) {
      const shapeIds = new Set(level.shapes.map((shape) => shape.id));
      expect(shapeIds.size).toBe(level.shapes.length);
      expect(level.diffs).toHaveLength(5);
      expect(new Set(level.diffs.map((d) => d.id)).size).toBe(5);
      for (const diff of level.diffs) {
        expect(diff.patch || diff.hide || diff.add, `${level.id}/${diff.id}`).toBeDefined();
        diff.patch?.forEach((p) => expect(shapeIds.has(p.id), `${level.id}/${p.id}`).toBe(true));
        diff.hide?.forEach((id) => expect(shapeIds.has(id), `${level.id}/${id}`).toBe(true));
        expect(diff.x - diff.r).toBeGreaterThanOrEqual(-10);
        expect(diff.x + diff.r).toBeLessThanOrEqual(410);
        expect(diff.y + diff.r).toBeLessThanOrEqual(310);
      }
    }
  });

  it.each([...BLOCK_LEVELS, ...PYTHON_LEVELS])('โปรแกรม $id: บั๊กอยู่ในบรรทัดที่มีจริงและต่างจากโค้ดที่ถูก', (level) => {
    expect(level.diffs.length).toBeGreaterThanOrEqual(2);
    expect(new Set(level.diffs.map((d) => d.line)).size).toBe(level.diffs.length);
    for (const diff of level.diffs) {
      expect(diff.line).toBeGreaterThanOrEqual(0);
      expect(diff.line).toBeLessThan(level.correct.length);
      expect(diff.buggy).not.toBe(level.correct[diff.line].text);
      expect(diff.explain.length).toBeGreaterThan(15);
    }
  });
});

describe('เกมใหม่นับคะแนนเข้าหน่วยที่ตรงตัวชี้วัด และมีบทเรียนครบ 3 ระดับ', () => {
  it('จับคู่หน่วยตามชั้น', () => {
    expect(getGameTargetUnits('spot-diff', 'ป.1')).toEqual([{ gradeId: 'p1', unitNo: 2 }]); // การเปรียบเทียบ
    expect(getGameTargetUnits('spot-diff', 'ป.2')).toEqual([{ gradeId: 'p2', unitNo: 2 }]); // ตรวจหาข้อผิดพลาด
    expect(getGameTargetUnits('pixel-logic', 'ป.5')).toEqual([{ gradeId: 'p5', unitNo: 1 }]); // เหตุผลเชิงตรรกะ
    expect(getGameTargetUnits('pour-sort', 'ป.3')).toEqual([{ gradeId: 'p3', unitNo: 1 }]); // อัลกอริทึม
    expect(getGameTargetUnits('pour-sort', 'ม.2')).toEqual([{ gradeId: 'm2-cs', unitNo: 1 }]);
  });

  it.each(['pixel-logic', 'pour-sort', 'spot-diff'])('%s มีบทเรียน ป.1-3 / ป.4-6 / ม.1-3', (id) => {
    const lesson = gameLessons[id];
    for (const tier of [lesson.lower, lesson.upper, lesson.middle]) {
      expect(tier.concept.length).toBeGreaterThan(20);
      expect(tier.points.length).toBeGreaterThanOrEqual(2);
      expect(tier.howTo.length).toBeGreaterThanOrEqual(3);
    }
  });
});
