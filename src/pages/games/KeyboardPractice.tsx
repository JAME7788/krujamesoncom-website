import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, RotateCcw, Trophy, Clock, Play } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import { sfxCoin, sfxCorrect, sfxWrong } from '../../utils/gameSounds';
import './GameStyles.css';

interface FallingLetter {
  id: number;
  char: string;
  x: number;
  y: number;
  speed: number;
}

interface HitBurst {
  id: number;
  x: number;
  y: number;
  points: number;
  ts: number;
}

const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const charsForKid = 'ABCDEFGHIJ0123456789'; // ป.1 mode

const KeyboardPractice: React.FC = () => {
  const [score, setScore] = useState(0);
  const [time, setTime] = useState(60);
  const [running, setRunning] = useState(false);
  const [letters, setLetters] = useState<FallingLetter[]>([]);
  const [bursts, setBursts] = useState<HitBurst[]>([]);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [easyMode, setEasyMode] = useState(true);
  const [bestScore, setBestScore] = useState(() => readGameRecord('kj_kb_best'));
  const recordGame = useGameProgress('keyboard', 'นักสำรวจคีย์บอร์ด');

  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const lettersRef = useRef<FallingLetter[]>([]);
  const endedRef = useRef(false);

  const start = () => {
    scoreRef.current = 0;
    comboRef.current = 0;
    lettersRef.current = [];
    endedRef.current = false;
    setScore(0);
    setTime(60);
    setLetters([]);
    setBursts([]);
    setCombo(0);
    setMaxCombo(0);
    setRunning(true);
  };

  // Timer (pure state decrement)
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      setTime((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [running]);

  // Handle round completion outside state updater (prevents StrictMode double recordGame)
  useEffect(() => {
    if (!running || time > 0 || endedRef.current) return;
    endedRef.current = true;
    setRunning(false);
    const currentScore = scoreRef.current;
    setBestScore((currentBest) => {
      if (currentScore > currentBest) {
        writeGameRecord('kj_kb_best', currentScore);
        return currentScore;
      }
      return currentBest;
    });
    if (currentScore > 0) void recordGame(currentScore);
  }, [recordGame, running, time]);

  // Spawn falling letters
  useEffect(() => {
    if (!running) return;
    const set = easyMode ? charsForKid : chars;
    const spawn = setInterval(() => {
      const letter: FallingLetter = {
        id: Date.now() + Math.random(),
        char: set[Math.floor(Math.random() * set.length)],
        x: Math.random() * 84 + 8,
        y: 0,
        speed: easyMode ? 0.3 : 0.6,
      };
      lettersRef.current = [...lettersRef.current, letter];
      setLetters(lettersRef.current);
    }, easyMode ? 1500 : 900);
    return () => clearInterval(spawn);
  }, [running, easyMode]);

  // Animate fall (pure state update outside updater)
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      let missedAny = false;
      const nextLetters: FallingLetter[] = [];
      for (const l of lettersRef.current) {
        const ny = l.y + l.speed;
        if (ny > 92) {
          missedAny = true;
        } else {
          nextLetters.push({ ...l, y: ny });
        }
      }
      lettersRef.current = nextLetters;
      setLetters(nextLetters);
      if (missedAny && comboRef.current !== 0) {
        comboRef.current = 0;
        setCombo(0);
      }
    }, 30);
    return () => clearInterval(tick);
  }, [running]);

  // Cleanup burst effects
  useEffect(() => {
    if (bursts.length === 0) return;
    const t = setTimeout(() => {
      const now = Date.now();
      setBursts((prev) => prev.filter((b) => now - b.ts < 560));
    }, 120);
    return () => clearTimeout(t);
  }, [bursts]);

  const submitChar = useCallback((pressed: string) => {
    if (!running) return;
    const currentLetters = lettersRef.current;
    const matches = currentLetters.filter((l) => l.char === pressed).sort((a, b) => b.y - a.y);
    if (matches.length > 0) {
      const target = matches[0];
      const nextLetters = currentLetters.filter((l) => l.id !== target.id);
      lettersRef.current = nextLetters;
      setLetters(nextLetters);

      const points = 10 + comboRef.current;
      const nextScore = scoreRef.current + points;
      scoreRef.current = nextScore;
      setScore(nextScore);

      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));

      setBursts((prev) => [
        ...prev.slice(-8),
        { id: Date.now() + Math.random(), x: target.x, y: target.y, points, ts: Date.now() },
      ]);
      if (nextCombo % 5 === 0) sfxCorrect();
      else sfxCoin();
    } else if (comboRef.current !== 0) {
      comboRef.current = 0;
      setCombo(0);
      sfxWrong();
    }
  }, [running]);

  // Keyboard handler (ignores Shift/Ctrl/Alt modifiers, prevents page scroll, avoids StrictMode double scoring)
  const handleKey = useCallback((e: KeyboardEvent) => {
    if (!running) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key.startsWith('Arrow')) {
      e.preventDefault();
      return;
    }
    if (e.key.length !== 1) return;
    submitChar(e.key.toUpperCase());
  }, [running, submitChar]);

  useEffect(() => {
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleKey]);

  // Nearest-to-floor letter hint for touch/kids on-screen keys
  const lowestLetter = letters.length > 0
    ? [...letters].sort((a, b) => b.y - a.y)[0].char
    : null;
  const activeKeySet = easyMode ? charsForKid : 'QWERTYUIOPASDFGHJKLZXCVBNM0123456789';

  return (
    <div className="game-page">
      <div className="game-topbar">
        <Link to="/games" className="game-back"><ChevronLeft size={18} /> เกมทั้งหมด</Link>
        <h2>
          <img src="/images/games/blender/pc_keyboard.png" alt="" className="blender-inline-icon" />
          นักสำรวจคีย์บอร์ด 3D
        </h2>
      </div>

      <div className="game-stats">
        <div className="gstat"><Trophy size={18} /> คะแนน: <strong>{score}</strong></div>
        <div className="gstat">🔥 Combo: <strong>{combo}</strong> (สูงสุด {maxCombo})</div>
        <div className="gstat"><Clock size={18} /> เหลือ: <strong>{time}s</strong></div>
        <div className="gstat">🏆 ดีที่สุด: <strong>{bestScore}</strong></div>
      </div>

      <div className="kb-arena">
        {!running && (
          <div className="game-overlay">
            <img
              src={time === 0 && score > 0 ? '/images/games/blender/gold_star_3d.png' : '/images/games/blender/pc_keyboard.png'}
              alt="คีย์บอร์ด 3D"
              className="blender-hero-sprite"
            />
            {time === 0 && score > 0 ? (
              <>
                <h2>สุดยอด! จบรอบแล้ว</h2>
                <p>คะแนนที่ได้: <strong style={{ fontSize: '1.55rem' }}>{score}</strong> คะแนน</p>
                <p>Combo สูงสุด: <strong>{maxCombo}</strong> ต่อเนื่อง</p>
              </>
            ) : (
              <>
                <h2>กดปุ่มก่อนตัวอักษรตกถึงเส้นเลเซอร์!</h2>
                <p>กดปุ่มบนคีย์บอร์ด (หรือแตะปุ่มด้านล่าง) ให้ตรงกับบล็อก 3D ที่ตกลงมา</p>
              </>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', margin: '10px 0 12px' }}>
              <button
                type="button"
                className={`mode-btn ${easyMode ? 'active' : ''}`}
                onClick={() => setEasyMode(true)}
              >
                🟢 ง่าย (A–J, 0–9)
              </button>
              <button
                type="button"
                className={`mode-btn ${!easyMode ? 'active' : ''}`}
                onClick={() => setEasyMode(false)}
              >
                🔥 ท้าทาย (A–Z, 0–9)
              </button>
            </div>
            <button type="button" className="btn-game-start" onClick={start}>
              {time === 0 ? <RotateCcw size={20} /> : <Play size={20} />}
              {time === 0 ? 'เล่นอีกรอบ!' : 'เริ่มเลย!'}
            </button>
          </div>
        )}
        {running && letters.map((l) => (
          <div
            key={l.id}
            className={`falling-letter ${l.y > 68 ? 'danger' : ''}`}
            style={{ left: `${l.x}%`, top: `${l.y}%` }}
          >
            {l.char}
          </div>
        ))}
        {running && bursts.map((b) => (
          <div key={b.id} className="kb-burst" style={{ left: `${b.x}%`, top: `${b.y}%` }}>
            <img src="/images/games/blender/gold_star_3d.png" alt="" />
            <span>+{b.points}</span>
          </div>
        ))}
        {running && (
          <div className="kb-floor">⚡ เส้นเลเซอร์ป้องกัน — กดให้ทันก่อนชนเส้นนี้!</div>
        )}
      </div>

      {running && (
        <div className="kb-touch-pad" aria-label="แป้นพิมพ์บนหน้าจอ">
          {activeKeySet.split('').map((ch) => (
            <button
              key={ch}
              type="button"
              className={`kb-touch-key ${lowestLetter === ch ? 'target-hint' : ''}`}
              onClick={() => submitChar(ch)}
            >
              {ch}
            </button>
          ))}
        </div>
      )}

      <div className="game-tips">
        💡 <strong>ฝึกพิมพ์ไว</strong> — กดปุ่มให้ตรงกับบล็อกที่ตกลงมาก่อนชนเส้นเลเซอร์ ยิ่งกดถูกติดต่อกันโดยไม่พลาด คะแนน Combo ยิ่งพุ่งสูง!
      </div>
    </div>
  );
};

export default KeyboardPractice;
