// ตรรกะของเกมฝึกคิด 3 เกม (ไขภาพลับพิกเซล / วางแผนเทสี / นักสืบจับผิด) แยกจากหน้าจอเพื่อให้ทดสอบได้

/* ============================== ไขภาพลับพิกเซล (Nonogram) ============================== */

/** ภาพเป้าหมายเป็นแถวของตัวอักษร '0' (ว่าง) และ '1' (ระบาย) */
export type PixelBitmap = string[];
/** สถานะช่องที่ผู้เล่นทำ: 0 = ว่าง, 1 = ระบาย, 2 = กากบาท (มั่นใจว่าว่าง) */
export type PixelCell = 0 | 1 | 2;

/** ตัวเลขใบ้ของหนึ่งแถว: ความยาวช่วงที่ระบายติดกัน เรียงจากซ้ายไปขวา แถวว่างคือ [0] */
export const lineClue = (line: ReadonlyArray<number | string>): number[] => {
  const runs: number[] = [];
  let run = 0;
  for (const cell of line) {
    if (cell === 1 || cell === '1') {
      run += 1;
    } else if (run > 0) {
      runs.push(run);
      run = 0;
    }
  }
  if (run > 0) runs.push(run);
  return runs.length ? runs : [0];
};

export const bitmapClues = (bitmap: PixelBitmap) => {
  const rows = bitmap.map((row) => lineClue(row.split('')));
  const width = bitmap[0]?.length ?? 0;
  const cols = Array.from({ length: width }, (_, x) => lineClue(bitmap.map((row) => row[x])));
  return { rows, cols };
};

export const emptyPixelGrid = (bitmap: PixelBitmap): PixelCell[][] =>
  bitmap.map((row) => row.split('').map(() => 0 as PixelCell));

const sameClue = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** เทียบด้วยตัวเลขใบ้ ไม่เทียบภาพตรง ๆ: ภาพที่ต่างจากเฉลยแต่ตรงทุกเงื่อนไขก็นับว่าถูก */
export const isPixelPuzzleSolved = (grid: PixelCell[][], bitmap: PixelBitmap): boolean => {
  const target = bitmapClues(bitmap);
  const filled = grid.map((row) => row.map((cell) => (cell === 1 ? 1 : 0)));
  const rowsOk = filled.every((row, y) => sameClue(lineClue(row), target.rows[y]));
  if (!rowsOk) return false;
  return target.cols.every((clue, x) => sameClue(lineClue(filled.map((row) => row[x])), clue));
};

/** แถวไหนตรงกับตัวเลขใบ้แล้ว (ใช้ระบายสีตัวเลขให้เด็กรู้ว่าแถวนี้ครบ) */
export const pixelLineStatus = (grid: PixelCell[][], bitmap: PixelBitmap) => {
  const target = bitmapClues(bitmap);
  const filled = grid.map((row) => row.map((cell) => (cell === 1 ? 1 : 0)));
  return {
    rows: target.rows.map((clue, y) => sameClue(lineClue(filled[y]), clue)),
    cols: target.cols.map((clue, x) => sameClue(lineClue(filled.map((row) => row[x])), clue)),
  };
};

/** แถวของภาพในรูปเลขฐานสองและฐานสิบ (ภาพหนึ่งภาพก็คือข้อมูล 0/1 หลายแถว) */
export const rowAsBinary = (row: string) => ({ bits: row, decimal: parseInt(row, 2) });

/* ============================== วางแผนเทสี (Sort puzzle) ============================== */

/** หลอดหนึ่งหลอด เก็บสีจากก้นหลอดขึ้นบน */
export type PourTube = string[];

export const parsePourTubes = (tubes: string[]): PourTube[] => tubes.map((tube) => tube.split(''));

const topRun = (tube: PourTube) => {
  if (!tube.length) return 0;
  const top = tube[tube.length - 1];
  let run = 1;
  while (run < tube.length && tube[tube.length - 1 - run] === top) run += 1;
  return run;
};

export const canPour = (tubes: PourTube[], from: number, to: number, capacity: number): boolean => {
  if (from === to) return false;
  const source = tubes[from];
  const target = tubes[to];
  if (!source?.length || !target || target.length >= capacity) return false;
  return !target.length || target[target.length - 1] === source[source.length - 1];
};

/** เทสีชั้นบนสุด (ที่สีเดียวกันติดกัน) ไปหลอดปลายทางเท่าที่ยังมีที่ว่าง */
export const pour = (tubes: PourTube[], from: number, to: number, capacity: number): PourTube[] => {
  if (!canPour(tubes, from, to, capacity)) return tubes;
  const next = tubes.map((tube) => tube.slice());
  const amount = Math.min(topRun(next[from]), capacity - next[to].length);
  next[to].push(...next[from].splice(next[from].length - amount, amount));
  return next;
};

export const isTubeDone = (tube: PourTube, capacity: number) =>
  tube.length === capacity && tube.every((color) => color === tube[0]);

export const isPourSolved = (tubes: PourTube[], capacity: number): boolean =>
  tubes.every((tube) => tube.length === 0 || isTubeDone(tube, capacity));

const stateKey = (tubes: PourTube[]) => tubes.map((tube) => tube.join('')).sort().join('|');

const nextStates = (tubes: PourTube[], capacity: number): PourTube[][] => {
  const out: PourTube[][] = [];
  tubes.forEach((source, from) => {
    if (!source.length || isTubeDone(source, capacity)) return;
    let triedEmpty = false;
    tubes.forEach((target, to) => {
      if (!canPour(tubes, from, to, capacity)) return;
      if (!target.length) {
        // ย้ายทั้งหลอดที่มีสีเดียวไปหลอดว่างไม่ได้ช่วยอะไร และหลอดว่างทุกหลอดเหมือนกัน
        if (topRun(source) === source.length || triedEmpty) return;
        triedEmpty = true;
      }
      out.push(pour(tubes, from, to, capacity));
    });
  });
  return out;
};

/** จำนวนครั้งเทน้อยที่สุด (ค้นหาแบบกว้าง) — null ถ้าไม่มีทางทำได้หรือเกินขอบเขตที่ค้น */
export const solvePourMinMoves = (start: PourTube[], capacity: number, limit = 400_000): number | null => {
  if (isPourSolved(start, capacity)) return 0;
  const seen = new Set([stateKey(start)]);
  let frontier = [start];
  for (let depth = 1; frontier.length; depth += 1) {
    const next: PourTube[][] = [];
    for (const state of frontier) {
      for (const candidate of nextStates(state, capacity)) {
        const key = stateKey(candidate);
        if (seen.has(key)) continue;
        if (isPourSolved(candidate, capacity)) return depth;
        seen.add(key);
        next.push(candidate);
        if (seen.size > limit) return null;
      }
    }
    frontier = next;
  }
  return null;
};

/** ดาวตามจำนวนครั้งเทเทียบกับครั้งน้อยที่สุด */
export const pourStars = (moves: number, par: number): 1 | 2 | 3 => {
  if (moves <= par) return 3;
  if (moves <= par + 3) return 2;
  return 1;
};

/* ============================== นักสืบจับผิด (Spot the difference) ============================== */

export interface SpotHit {
  id: string;
  x: number;
  y: number;
  r: number;
}

/** คลิกโดนจุดต่างจุดไหน (ยังไม่เคยพบ) — พิกัดเป็นหน่วยของ viewBox ภาพ */
export const findSpotHit = <T extends SpotHit>(spots: T[], found: ReadonlySet<string>, x: number, y: number): T | null =>
  spots.find((spot) => !found.has(spot.id) && Math.hypot(spot.x - x, spot.y - y) <= spot.r) ?? null;
