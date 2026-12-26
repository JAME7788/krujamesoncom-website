import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RotateCcw, Trophy, Undo2 } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import { fireConfetti, isSfxMuted, playWinSound } from '../../utils/celebrate';
import './Cyber2048Game.css';

type Grid = number[][];
type Dir = 'up' | 'down' | 'left' | 'right';

const SIZE = 4;

const createEmptyGrid = (): Grid => Array.from({ length: SIZE }, () => Array(SIZE).fill(0));

const cloneGrid = (g: Grid): Grid => g.map((r) => [...r]);

const addRandomTile = (grid: Grid): Grid => {
  const next = cloneGrid(grid);
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (next[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return next;
  const [rr, cc] = empty[Math.floor(Math.random() * empty.length)];
  next[rr][cc] = Math.random() < 0.88 ? 2 : 4;
  return next;
};

const initBoard = (): Grid => addRandomTile(addRandomTile(createEmptyGrid()));

const slideLine = (line: number[]): { next: number[]; gained: number; moved: boolean } => {
  const nonZero = line.filter((n) => n !== 0);
  const merged: number[] = [];
  let gained = 0;
  for (let i = 0; i < nonZero.length; i += 1) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const val = nonZero[i] * 2;
      merged.push(val);
      gained += val;
      i += 1;
    } else {
      merged.push(nonZero[i]);
    }
  }
  while (merged.length < SIZE) merged.push(0);
  const moved = merged.some((v, idx) => v !== line[idx]);
  return { next: merged, gained, moved };
};

const moveBoard = (grid: Grid, dir: Dir): { next: Grid; gained: number; moved: boolean } => {
  const next = createEmptyGrid();
  let gained = 0;
  let moved = false;

  for (let i = 0; i < SIZE; i += 1) {
    const line: number[] = [];
    for (let j = 0; j < SIZE; j += 1) {
      if (dir === 'left') line.push(grid[i][j]);
      else if (dir === 'right') line.push(grid[i][SIZE - 1 - j]);
      else if (dir === 'up') line.push(grid[j][i]);
      else line.push(grid[SIZE - 1 - j][i]);
    }
    const res = slideLine(line);
    gained += res.gained;
    if (res.moved) moved = true;
    for (let j = 0; j < SIZE; j += 1) {
      if (dir === 'left') next[i][j] = res.next[j];
      else if (dir === 'right') next[i][SIZE - 1 - j] = res.next[j];
      else if (dir === 'up') next[j][i] = res.next[j];
      else next[SIZE - 1 - j][i] = res.next[j];
    }
  }

  return { next, gained, moved };
};

const hasMoves = (grid: Grid): boolean => {
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (grid[r][c] === 0) return true;
      if (c + 1 < SIZE && grid[r][c] === grid[r][c + 1]) return true;
      if (r + 1 < SIZE && grid[r][c] === grid[r + 1][c]) return true;
    }
  }
  return false;
};

const tileBlenderChip = (val: number): string => {
  if (val <= 8) return '/images/games/blender/merge_chip_1.png';
  if (val <= 64) return '/images/games/blender/merge_chip_2.png';
  if (val <= 512) return '/images/games/blender/merge_chip_3.png';
  return '/images/games/blender/merge_chip_4.png';
};

const bitExponent = (val: number): string => {
  if (val <= 0) return '';
  const exp = Math.round(Math.log2(val));
  return `2^${exp}`;
};

let mergeAudio: AudioContext | null = null;
const playMergeTone = (val: number) => {
  if (isSfxMuted()) return;
  try {
    if (!mergeAudio) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      mergeAudio = new Ctor();
    }
    if (mergeAudio.state === 'suspended') void mergeAudio.resume();
    const t = mergeAudio.currentTime;
    const osc = mergeAudio.createOscillator();
    const g = mergeAudio.createGain();
    osc.type = 'triangle';
    const base = 320 + Math.min(720, Math.log2(Math.max(2, val)) * 68);
    osc.frequency.setValueAtTime(base, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(g).connect(mergeAudio.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  } catch {
    /* ignore */
  }
};

export default function Cyber2048Game() {
  const recordGame = useGameProgress('cyber-2048', '2048 Cyber Merge: รวมพลังเลขฐานสอง', {
    recordOnce: false,
  });

  const [grid, setGrid] = useState<Grid>(() => initBoard());
  const [prevState, setPrevState] = useState<{ grid: Grid; score: number } | null>(null);
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => readGameRecord('kj_cyber2048_best'));
  const [won2048, setWon2048] = useState(false);
  const [gameOver, setGameOver] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const highestTile = Math.max(...grid.flat());

  const doMove = useCallback(
    (dir: Dir) => {
      if (gameOver) return;
      const res = moveBoard(grid, dir);
      if (!res.moved) return;

      setPrevState({ grid: cloneGrid(grid), score });
      const withNew = addRandomTile(res.next);
      const nextScore = score + res.gained;
      setGrid(withNew);
      setScore(nextScore);

      if (res.gained > 0) playMergeTone(res.gained);

      if (nextScore > bestScore) {
        setBestScore(nextScore);
        writeGameRecord('kj_cyber2048_best', nextScore);
      }

      const maxVal = Math.max(...withNew.flat());
      if (maxVal >= 2048 && !won2048) {
        setWon2048(true);
        playWinSound();
        fireConfetti();
        void recordGame(100, 'reached-2048', 100);
      }

      if (!hasMoves(withNew)) {
        setGameOver(true);
        const pct = Math.min(100, Math.max(25, Math.round((Math.log2(Math.max(4, maxVal)) / 11) * 100)));
        void recordGame(pct, 'completed-run', 100);
      }
    },
    [bestScore, gameOver, grid, recordGame, score, won2048],
  );

  const handleUndo = () => {
    if (!prevState) return;
    setGrid(prevState.grid);
    setScore(prevState.score);
    setGameOver(false);
    setPrevState(null);
  };

  const resetGame = () => {
    setGrid(initBoard());
    setScore(0);
    setPrevState(null);
    setWon2048(false);
    setGameOver(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, Dir> = {
        ArrowUp: 'up', KeyW: 'up',
        ArrowDown: 'down', KeyS: 'down',
        ArrowLeft: 'left', KeyA: 'left',
        ArrowRight: 'right', KeyD: 'right',
      };
      if (e.code in map) {
        e.preventDefault();
        doMove(map[e.code]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doMove]);

  return (
    <div className="c2048-shell">
      <div className="c2048-topbar">
        <Link to="/games" className="c2048-back"><ArrowLeft size={16} /> คลังเกม</Link>
        <div className="c2048-title">
          <img src="/images/games/blender/merge_chip_4.png" alt="" className="c2048-title-chip" />
          <div>
            <span className="c2048-kicker">💎 BLENDER 3D · 2ⁿ BINARY PUZZLE</span>
            <h1>2048 Cyber Merge</h1>
          </div>
        </div>
        <div className="c2048-scores">
          <div className="c2048-score-box">
            <span>คะแนน</span>
            <strong>{score}</strong>
          </div>
          <div className="c2048-score-box gold">
            <span><Trophy size={13} /> สูงสุด</span>
            <strong>{bestScore}</strong>
          </div>
        </div>
      </div>

      <div className="c2048-controls-row">
        <span className="c2048-hint">
          เลื่อนปุ่ม <strong>↑ ↓ ← →</strong> หรือปัดนิ้ว รวมชิปเลขเดียวกันไปให้ถึง <strong>2048 (2¹¹)</strong> · สูงสุดตอนนี้: <strong>{highestTile} ({bitExponent(highestTile)})</strong>
        </span>
        <div className="c2048-btns">
          <button type="button" onClick={handleUndo} disabled={!prevState}>
            <Undo2 size={15} /> ย้อน 1 ตา
          </button>
          <button type="button" onClick={resetGame}>
            <RotateCcw size={15} /> เริ่มใหม่
          </button>
        </div>
      </div>

      <div
        className="c2048-board-wrap"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchStartRef.current.x;
          const dy = t.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.hypot(dx, dy) < 24) return;
          if (Math.abs(dx) > Math.abs(dy)) doMove(dx > 0 ? 'right' : 'left');
          else doMove(dy > 0 ? 'down' : 'up');
        }}
      >
        <div className="c2048-grid">
          {grid.flatMap((row, r) =>
            row.map((val, c) => (
              <div key={`${r}-${c}`} className={`c2048-cell ${val > 0 ? `val-${Math.min(2048, val)}` : 'empty'}`}>
                {val > 0 && (
                  <>
                    <img src={tileBlenderChip(val)} alt="" className="c2048-chip-bg" />
                    <span className="c2048-num">{val}</span>
                    <small className="c2048-exp">{bitExponent(val)}</small>
                  </>
                )}
              </div>
            )),
          )}
        </div>

        {(gameOver || won2048) && (
          <div className="c2048-overlay">
            <img src="/images/games/blender/merge_chip_4.png" alt="" className="c2048-overlay-chip" />
            <h2>{won2048 ? '🏆 ปลดล็อก 2048 สำเร็จ!' : 'เต็มกระดานแล้ว!'}</h2>
            <p>คะแนน <strong>{score}</strong> · ชิปสูงสุด <strong>{highestTile}</strong></p>
            <div className="c2048-overlay-btns">
              {won2048 && !gameOver && (
                <button type="button" className="c2048-btn-gold" onClick={() => setWon2048(false)}>
                  เล่นต่อทำลายสถิติ!
                </button>
              )}
              <button type="button" className="c2048-btn-gold" onClick={resetGame}>
                <RotateCcw size={16} /> เล่นรอบใหม่
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
