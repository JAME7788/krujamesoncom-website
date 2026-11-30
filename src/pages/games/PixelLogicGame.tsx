import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Eraser, Lightbulb, PaintBucket, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGameProgress } from '../../hooks/useGameProgress';
import GameLearnCard from '../../components/GameLearnCard';
import { ageTierFromClassroom, type AgeTier } from '../../data/gameLessons';
import { PIXEL_PUZZLES, type PixelPuzzle } from '../../data/logicPuzzleLevels';
import {
  bitmapClues,
  emptyPixelGrid,
  isPixelPuzzleSolved,
  pixelLineStatus,
  rowAsBinary,
  type PixelCell,
} from '../../utils/logicPuzzles';
import { sfxCorrect } from '../../utils/gameSounds';
import { LevelDots, LogicGameHeader, Stars, TierTabs } from './LogicGameParts';
import './GameStyles.css';
import './LogicPuzzleGames.css';

const GAME_TITLE = 'ไขภาพลับพิกเซล';

const starsForHints = (hints: number) => (hints === 0 ? 3 : hints <= 2 ? 2 : 1);

/** กระดานหนึ่งภาพ — เปลี่ยนภาพด้วย key จึงเริ่มสถานะใหม่ทุกครั้ง */
const PixelBoard: React.FC<{
  puzzle: PixelPuzzle;
  tier: AgeTier;
  onSolved: (stars: number) => void;
  onNext: (() => void) | null;
}> = ({ puzzle, tier, onSolved, onNext }) => {
  const size = puzzle.bitmap.length;
  const clues = useMemo(() => bitmapClues(puzzle.bitmap), [puzzle.bitmap]);
  const [grid, setGrid] = useState<PixelCell[][]>(() => emptyPixelGrid(puzzle.bitmap));
  const [mode, setMode] = useState<'fill' | 'cross'>('fill');
  const [hints, setHints] = useState(0);
  const [solvedStars, setSolvedStars] = useState<number | null>(null);
  const paintRef = useRef<PixelCell | null>(null);
  const status = pixelLineStatus(grid, puzzle.bitmap);
  const solved = solvedStars !== null;
  const cellSize = size <= 5 ? 48 : size <= 7 ? 40 : 30;
  const block = size >= 10 ? 5 : 0;

  const commit = useCallback((next: PixelCell[][], usedHints: number) => {
    setGrid(next);
    if (isPixelPuzzleSolved(next, puzzle.bitmap)) {
      const stars = starsForHints(usedHints);
      setSolvedStars(stars);
      sfxCorrect();
      onSolved(stars);
    }
  }, [onSolved, puzzle.bitmap]);

  const paint = useCallback((x: number, y: number, value: PixelCell) => {
    if (solved || grid[y]?.[x] === value) return;
    const next = grid.map((row) => row.slice());
    next[y][x] = value;
    commit(next, hints);
  }, [commit, grid, hints, solved]);

  const toggleValue = (cell: PixelCell, how: 'fill' | 'cross'): PixelCell => {
    if (how === 'fill') return cell === 1 ? 0 : 1;
    return cell === 2 ? 0 : 2;
  };

  const cellFromPoint = (clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-cell]');
    if (!el) return null;
    const [x, y] = (el.dataset.cell || '').split(',').map(Number);
    return Number.isInteger(x) && Number.isInteger(y) ? { x, y } : null;
  };

  const handlePointerDown = (event: React.PointerEvent, x: number, y: number) => {
    if (solved) return;
    event.preventDefault();
    (event.target as Element).releasePointerCapture?.(event.pointerId);
    const how = event.button === 2 ? 'cross' : mode;
    const value = toggleValue(grid[y][x], how);
    paintRef.current = value;
    paint(x, y, value);
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (paintRef.current === null) return;
    const hit = cellFromPoint(event.clientX, event.clientY);
    if (hit) paint(hit.x, hit.y, paintRef.current);
  };

  const stopPainting = () => { paintRef.current = null; };

  const giveHint = () => {
    if (solved) return;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const shouldFill = puzzle.bitmap[y][x] === '1';
        const cell = grid[y][x];
        if (shouldFill ? cell !== 1 : cell === 1) {
          const next = grid.map((row) => row.slice());
          next[y][x] = shouldFill ? 1 : 2;
          setHints(hints + 1);
          commit(next, hints + 1);
          return;
        }
      }
    }
  };

  return (
    <div className="lp-layout">
      <div className="lp-panel">
        <p className="lp-goal">
          ระบายช่องให้ตรงกับตัวเลขใบ้ทุกแถวและทุกคอลัมน์ ภาพที่ซ่อนอยู่คือ “{solved ? puzzle.name : '???'}”
        </p>
        <div className="lp-actions" style={{ marginTop: 0, marginBottom: 12 }}>
          <button type="button" className={`lp-btn ${mode === 'fill' ? 'active' : ''}`} onClick={() => setMode('fill')} aria-pressed={mode === 'fill'}>
            <PaintBucket size={18} /> ระบาย
          </button>
          <button type="button" className={`lp-btn ${mode === 'cross' ? 'active' : ''}`} onClick={() => setMode('cross')} aria-pressed={mode === 'cross'}>
            <X size={18} /> กากบาท (ช่องว่าง)
          </button>
        </div>
        <div
          className="lp-nonogram"
          style={{ gridTemplateColumns: `auto repeat(${size}, ${cellSize}px)`, ['--lp-cell' as string]: `${cellSize}px` }}
          onPointerMove={handlePointerMove}
          onPointerUp={stopPainting}
          onPointerLeave={stopPainting}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span />
          {clues.cols.map((clue, x) => (
            <div key={`c${x}`} className={`lp-clue-col ${status.cols[x] ? 'ok' : ''}`}>
              {clue.map((n, i) => <span key={i}>{n}</span>)}
            </div>
          ))}
          {grid.map((row, y) => (
            <React.Fragment key={`r${y}`}>
              <div className={`lp-clue-row ${status.rows[y] ? 'ok' : ''}`}>
                {clues.rows[y].map((n, i) => <span key={i}>{n}</span>)}
              </div>
              {row.map((cell, x) => (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  data-cell={`${x},${y}`}
                  className={[
                    'lp-cell',
                    cell === 1 ? 'filled' : '',
                    solved ? 'solved' : '',
                    block && (x + 1) % block === 0 && x + 1 < size ? 'edge-r' : '',
                    block && (y + 1) % block === 0 && y + 1 < size ? 'edge-b' : '',
                  ].join(' ')}
                  aria-label={`แถว ${y + 1} คอลัมน์ ${x + 1} ${cell === 1 ? 'ระบายแล้ว' : cell === 2 ? 'กากบาท' : 'ว่าง'}`}
                  onPointerDown={(event) => handlePointerDown(event, x, y)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    paint(x, y, toggleValue(cell, mode));
                  }}
                >
                  {cell === 2 && !solved ? '×' : ''}
                </button>
              ))}
            </React.Fragment>
          ))}
        </div>
        <div className="lp-actions">
          <button type="button" className="lp-btn" onClick={giveHint} disabled={solved}>
            <Lightbulb size={18} /> ขอคำใบ้ ({hints})
          </button>
          <button
            type="button"
            className="lp-btn"
            onClick={() => { setGrid(emptyPixelGrid(puzzle.bitmap)); }}
            disabled={solved}
          >
            <Eraser size={18} /> ล้างกระดาน
          </button>
        </div>
      </div>

      <aside className="lp-panel" aria-live="polite">
        {solved ? (
          <>
            <h3>ไขภาพสำเร็จ: {puzzle.name}</h3>
            <Stars value={solvedStars ?? 0} />
            <p>{puzzle.fact}</p>
            {tier !== 'lower' && (
              <div className="lp-binary" aria-label="ภาพนี้ในรูปเลขฐานสอง">
                {puzzle.bitmap.map((row, i) => {
                  const { bits, decimal } = rowAsBinary(row);
                  return (
                    <div key={i}>
                      {bits}{tier === 'middle' && <span> = {decimal}</span>}
                    </div>
                  );
                })}
              </div>
            )}
            {onNext && (
              <div className="lp-actions">
                <button type="button" className="lp-btn primary" onClick={onNext}>ภาพถัดไป</button>
              </div>
            )}
          </>
        ) : (
          <>
            <h3>วิธีคิด</h3>
            <ul className="lp-list">
              <li>เลขใบ้คือจำนวนช่องที่ระบายติดกัน เรียงจากซ้ายไปขวา หรือบนลงล่าง</li>
              <li>ระหว่างกลุ่มต้องมีช่องว่างคั่นอย่างน้อย 1 ช่อง</li>
              <li>เริ่มจากแถวที่ตัวเลขมาก ๆ หรือเลข 0 ก่อน เพราะมั่นใจได้ทันที</li>
              <li>ใช้กากบาทจดช่องที่มั่นใจว่าว่าง (คลิกขวาก็ได้)</li>
            </ul>
            <div className="lp-feedback info">ตัวเลขที่เป็นสีเขียว = แถวนั้นตรงเงื่อนไขแล้ว</div>
          </>
        )}
      </aside>
    </div>
  );
};

const PixelLogicGame: React.FC = () => {
  const { user } = useAuth();
  const [tier, setTier] = useState<AgeTier>(() => ageTierFromClassroom(user?.classroom));
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Record<string, number>>({});
  const [round, setRound] = useState(0);
  const recordGame = useGameProgress('pixel-logic', GAME_TITLE);
  const puzzles = PIXEL_PUZZLES[tier];
  const puzzle = puzzles[index];
  const doneIndexes = new Set(puzzles.map((p, i) => (results[`${tier}:${p.id}`] ? i : -1)).filter((i) => i >= 0));
  const allDone = doneIndexes.size === puzzles.length;

  const handleSolved = useCallback((stars: number) => {
    const key = `${tier}:${puzzle.id}`;
    const next = { ...results, [key]: Math.max(results[key] || 0, stars) };
    setResults(next);
    const tierStars = puzzles.map((p) => next[`${tier}:${p.id}`] || 0);
    if (tierStars.every((value) => value > 0)) {
      const total = tierStars.reduce((sum, value) => sum + value, 0);
      // คีย์คงที่ต่อระดับ: เล่นซ้ำไม่สร้างรายการคะแนนใหม่ (กันปั๊มคะแนน P)
      void recordGame(total, `tier-${tier}`, puzzles.length * 3);
    }
  }, [puzzle.id, puzzles, recordGame, results, tier]);

  const totalStars = puzzles.reduce((sum, p) => sum + (results[`${tier}:${p.id}`] || 0), 0);

  return (
    <div className="game-page lp-game">
      <LogicGameHeader title={`🔲 ${GAME_TITLE}`} subtitle="ใช้เหตุผลจากตัวเลขใบ้ ระบายช่องจนเห็นภาพ และรู้ว่าภาพคือข้อมูล 0 กับ 1" />
      <div className="lp-toolbar">
        <TierTabs tier={tier} onChange={(next) => { setTier(next); setIndex(0); }} />
        <LevelDots total={puzzles.length} current={index} done={doneIndexes} label="ภาพที่" />
        <div className="lp-actions" style={{ marginTop: 0 }}>
          <button type="button" className="lp-btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>ภาพก่อนหน้า</button>
          <button type="button" className="lp-btn" disabled={index === puzzles.length - 1} onClick={() => setIndex(index + 1)}>ข้ามไปภาพถัดไป</button>
        </div>
      </div>
      {allDone && (
        <div className="lp-feedback good" role="status" style={{ marginBottom: 12 }}>
          ไขครบทุกภาพของระดับนี้แล้ว ได้ {totalStars} จาก {puzzles.length * 3} ดาว
          <button
            type="button"
            className="lp-btn"
            style={{ marginLeft: 10 }}
            onClick={() => {
              setResults((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${tier}:`))));
              setIndex(0);
              setRound(round + 1);
            }}
          >
            <RotateCcw size={16} /> เล่นชุดนี้อีกครั้ง
          </button>
        </div>
      )}
      <PixelBoard
        key={`${tier}-${puzzle.id}-${round}`}
        puzzle={puzzle}
        tier={tier}
        onSolved={handleSolved}
        onNext={index < puzzles.length - 1 ? () => setIndex(index + 1) : null}
      />
      <div style={{ marginTop: 16 }}>
        <GameLearnCard gameKey="pixel-logic" />
      </div>
    </div>
  );
};

export default PixelLogicGame;
