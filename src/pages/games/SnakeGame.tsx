import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Play, Trophy, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import { canTurnSnake, chooseSnakeFood, stepSnake } from '../../utils/snakeEngine';
import './GameStyles.css';
import './SnakeGame.css';

type Dir = 'U' | 'D' | 'L' | 'R';
type Pos = { x: number; y: number };

const SIZE = 18;
const SPEEDS = { easy: 200, medium: 130, hard: 80 };

const SnakeGame: React.FC = () => {
  const [snake, setSnake] = useState<Pos[]>([{ x: 9, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 9 }]);
  const [food, setFood] = useState<Pos | null>({ x: 12, y: 9 });
  const [dir, setDir] = useState<Dir>('R');
  const [running, setRunning] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [speed, setSpeed] = useState<keyof typeof SPEEDS>('medium');
  const [bestScore, setBestScore] = useState(() => readGameRecord('kj_snake_best'));
  const dirRef = useRef(dir);
  const turnQueued = useRef(false);
  const recordGame = useGameProgress('snake', 'งูกินผลไม้');

  const randomFood = (snakeBody: Pos[]) => chooseSnakeFood(snakeBody, SIZE);

  const reset = () => {
    const initSnake = [{ x: 9, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 9 }];
    setSnake(initSnake);
    setFood(randomFood(initSnake));
    setDir('R');
    dirRef.current = 'R';
    turnQueued.current = false;
    setScore(0);
    setGameOver(false);
    setRunning(true);
  };

  // Game loop
  useEffect(() => {
    if (!running || gameOver) return;
    const tick = setInterval(() => {
      const next = stepSnake(snake, dirRef.current, food, SIZE);
      turnQueued.current = false;
      if (next.collided) {
        setGameOver(true);
        setRunning(false);
        return;
      }
      setSnake(next.body);
      if (next.ate) {
        const nextScore = score + 10;
        setScore(nextScore);
        if (nextScore > bestScore) {
          setBestScore(nextScore);
          writeGameRecord('kj_snake_best', nextScore);
        }
        const nextFood = chooseSnakeFood(next.body, SIZE);
        setFood(nextFood);
        if (!nextFood) {
          setGameOver(true);
          setRunning(false);
        }
      }
    }, SPEEDS[speed]);
    return () => clearInterval(tick);
  }, [running, gameOver, snake, food, speed, score, bestScore]);

  useEffect(() => {
    if (gameOver && score > 0) void recordGame(score);
  }, [gameOver, recordGame, score]);

  const tryDir = useCallback((d: Dir) => {
    if (!running || turnQueued.current || !canTurnSnake(dirRef.current, d)) return;
    dirRef.current = d;
    turnQueued.current = true;
    setDir(d);
  }, [running]);

  // Keyboard
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!running) return;
      const directions: Record<string, Dir> = { ArrowUp: 'U', w: 'U', ArrowDown: 'D', s: 'D', ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R' };
      const next = directions[e.key] || directions[e.key.toLowerCase()];
      if (next) { e.preventDefault(); tryDir(next); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [running, tryDir]);

  return (
    <div className="game-page">
      <div className="game-topbar">
        <Link to="/games" className="game-back"><ChevronLeft size={18} /> เกมทั้งหมด</Link>
        <h2>
          <img src="/images/games/blender/snake_head.png" alt="" className="blender-inline-icon" />
          งูกินผลไม้ 3D
        </h2>
      </div>

      <div className="game-stats">
        <div className="gstat"><Trophy size={18} /> คะแนน: <strong>{score}</strong></div>
        <div className="gstat">📏 ยาว: <strong>{snake.length}</strong></div>
        <div className="gstat">🏆 ดีที่สุด: <strong>{bestScore}</strong></div>
        <div className="gstat">⚡ ความเร็ว:
          <select
            value={speed}
            onChange={(e) => setSpeed(e.target.value as keyof typeof SPEEDS)}
            style={{ marginLeft: 6, padding: '2px 6px', border: '1px solid #d1d5db', borderRadius: 4 }}
            disabled={running}
          >
            <option value="easy">🐢 ช้า</option>
            <option value="medium">🐰 กลาง</option>
            <option value="hard">🚀 เร็ว</option>
          </select>
        </div>
      </div>

      <div className="snake-wrap">
        <div className="snake-board" style={{ gridTemplateColumns: `repeat(${SIZE}, 1fr)` }}>
          {Array.from({ length: SIZE * SIZE }).map((_, i) => {
            const x = i % SIZE;
            const y = Math.floor(i / SIZE);
            const isHead = snake[0].x === x && snake[0].y === y;
            const isBody = !isHead && snake.some((s) => s.x === x && s.y === y);
            const isFood = food?.x === x && food?.y === y;
            return (
              <div key={i} className={`snake-cell ${isHead ? 'head' : isBody ? 'body' : ''} ${isFood ? 'food' : ''}`}>
                {isFood && (
                  <img
                    src="/images/games/blender/snake_apple.png"
                    alt="แอปเปิล"
                    style={{ width: '92%', height: '92%', objectFit: 'contain' }}
                  />
                )}
                {isHead && (
                  <img
                    src="/images/games/blender/snake_head.png"
                    alt="หัวงู"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      transform:
                        dir === 'U' ? 'rotate(0deg)'
                        : dir === 'R' ? 'rotate(90deg)'
                        : dir === 'D' ? 'rotate(180deg)'
                        : 'rotate(-90deg)',
                    }}
                  />
                )}
              </div>
            );
          })}

          {(!running || gameOver) && (
            <div className="game-overlay">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <img
                  src={gameOver && score === bestScore && score > 0 ? '/images/games/blender/gold_star_3d.png' : '/images/games/blender/snake_head.png'}
                  alt="งู 3D"
                  className="blender-hero-sprite"
                  style={{ width: 92, height: 92, margin: 0 }}
                />
                {!gameOver && (
                  <img
                    src="/images/games/blender/snake_apple.png"
                    alt="แอปเปิล 3D"
                    className="blender-hero-sprite"
                    style={{ width: 76, height: 76, margin: 0, animationDelay: '0.4s' }}
                  />
                )}
              </div>
              {gameOver ? (
                <>
                  <h2>เกมจบ!</h2>
                  <p>คะแนนของคุณ: <strong style={{ fontSize: '1.5rem' }}>{score}</strong></p>
                  <p>งูยาว <strong>{snake.length}</strong> ช่อง</p>
                  {score === bestScore && score > 0 && <p>🎉 สถิติใหม่!</p>}
                </>
              ) : (
                <>
                  <h2>กดเริ่มเล่น!</h2>
                  <p>📱 ใช้ปุ่มลูกศรด้านล่าง<br/>💻 หรือกด WASD / ปุ่มลูกศรบนคีย์บอร์ด</p>
                </>
              )}
              <button type="button" className="btn-game-start" onClick={reset}>
                <Play size={20} /> {gameOver ? 'เล่นใหม่' : 'เริ่มเลย'}
              </button>
            </div>
          )}
        </div>

        {/* Mobile controls */}
        <div className="snake-controls">
          <button onClick={() => tryDir('U')} className="snake-btn"><ArrowUp size={24} /></button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => tryDir('L')} className="snake-btn"><ArrowLeft size={24} /></button>
            <button onClick={() => tryDir('D')} className="snake-btn"><ArrowDown size={24} /></button>
            <button onClick={() => tryDir('R')} className="snake-btn"><ArrowRight size={24} /></button>
          </div>
        </div>
      </div>

      <div className="game-tips">
        💡 <strong>เกมงู</strong> สอนเรื่อง <strong>Loop, Conditional, Array</strong> ในแบบที่เห็นภาพได้ — งูเดินไปข้างหน้าเรื่อยๆ (Loop) ถ้าชนกำแพง/ตัวเอง = จบ (Condition)
      </div>
    </div>
  );
};

export default SnakeGame;
