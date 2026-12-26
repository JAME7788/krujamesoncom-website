import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Play, Trophy, Heart, Clock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGameProgress } from '../../hooks/useGameProgress';
import { useGameTimers } from '../../hooks/useGameTimers';
import './GameStyles.css';
import './BugCatcher.css';

interface Bug {
  id: number;
  x: number;
  y: number;
  type: 'normal' | 'fast' | 'big' | 'good';
  born: number;
}

const readBugBestScore = (key: string): number => {
  try {
    const parsed = parseInt(localStorage.getItem(key) || '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
};

const BugCatcher: React.FC = () => {
  const { user } = useAuth();
  const bestScoreKey = `kj_bug_best_${user?.id || 'guest'}`;
  const timers = useGameTimers();
  const activeBugs = useRef(new Set<number>());
  const livesRef = useRef(3);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [time, setTime] = useState(0);
  const [bugs, setBugs] = useState<Bug[]>([]);
  const [running, setRunning] = useState(false);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [bestScoreState, setBestScoreState] = useState(() => ({
    key: bestScoreKey,
    value: readBugBestScore(bestScoreKey),
  }));
  const bestScore = bestScoreState.key === bestScoreKey
    ? bestScoreState.value
    : readBugBestScore(bestScoreKey);
  const [particles, setParticles] = useState<{ id: number; x: number; y: number; emoji: string; ts: number }[]>([]);
  const arenaRef = useRef<HTMLDivElement>(null);
  const runningRef = useRef(running);
  const scoreRef = useRef(score);
  const recordGame = useGameProgress('bug-catcher', 'จับบั๊ก');
  useEffect(() => {
    runningRef.current = running;
  }, [running]);
  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  const start = () => {
    timers.clear();
    activeBugs.current.clear();
    livesRef.current = 3;
    scoreRef.current = 0;
    runningRef.current = true;
    setScore(0);
    setLives(3);
    setTime(0);
    setBugs([]);
    setRunning(true);
    setCombo(0);
    setMaxCombo(0);
    setParticles([]);
  };

  const endGame = useCallback(() => {
    if (!runningRef.current) return;
    runningRef.current = false;
    timers.clear();
    activeBugs.current.clear();
    setRunning(false);
    const finalScore = scoreRef.current;
    setBestScoreState((current) => {
      const currentBest = current.key === bestScoreKey ? current.value : readBugBestScore(bestScoreKey);
      if (finalScore > currentBest) {
        try { localStorage.setItem(bestScoreKey, String(finalScore)); } catch { /* Storage may be unavailable. */ }
        return { key: bestScoreKey, value: finalScore };
      }
      return { key: bestScoreKey, value: currentBest };
    });
    if (finalScore > 0) void recordGame(finalScore);
  }, [bestScoreKey, recordGame, timers]);

  const loseLife = useCallback(() => {
    livesRef.current = Math.max(0, livesRef.current - 1);
    setLives(livesRef.current);
    setCombo(0);
    if (livesRef.current === 0) endGame();
  }, [endGame]);

  // Time + game over check
  const timeRef = useRef(0);
  useEffect(() => {
    if (!running) {
      timeRef.current = 0;
      return;
    }
    const t = setInterval(() => {
      timeRef.current += 1;
      setTime((s) => s + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [running]);

  // Spawn bugs (recursive schedule so changing `time` never resets the spawn timer every 1s)
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const scheduleNext = () => {
      const delay = Math.max(400, 900 - timeRef.current * 15);
      timers.schedule(() => {
        if (cancelled || !runningRef.current) return;
        if (arenaRef.current) {
          const rect = arenaRef.current.getBoundingClientRect();
          const r = Math.random();
          let type: Bug['type'] = 'normal';
          if (r < 0.1) type = 'good';        // 🦋 ห้ามตี!
          else if (r < 0.3) type = 'fast';    // เร็ว หาย 0.8s
          else if (r < 0.45) type = 'big';    // ใหญ่ หาย 1.2s

          const bug: Bug = {
            id: Date.now() + Math.random(),
            x: Math.random() * (rect.width - 80) + 10,
            y: Math.random() * (rect.height - 80) + 10,
            type,
            born: Date.now(),
          };
          activeBugs.current.add(bug.id);
          setBugs((prev) => [...prev, bug]);

          // Auto remove
          const lifetime = type === 'fast' ? 800 : type === 'big' ? 1200 : 1500;
          timers.schedule(() => {
            if (!runningRef.current || !activeBugs.current.delete(bug.id)) return;
            setBugs((prev) => prev.filter((b) => b.id !== bug.id));
            if (bug.type !== 'good') loseLife();
          }, lifetime);
        }
        scheduleNext();
      }, delay);
    };
    scheduleNext();
    return () => {
      cancelled = true;
    };
  }, [loseLife, running, timers]);

  // Cleanup particles
  useEffect(() => {
    if (particles.length === 0) return;
    const t = setTimeout(() => {
      const now = Date.now();
      setParticles((prev) => prev.filter((p) => now - p.ts < 700));
    }, 100);
    return () => clearTimeout(t);
  }, [particles]);

  const hit = (bug: Bug, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!runningRef.current || !activeBugs.current.delete(bug.id)) return;
    if (bug.type === 'good') {
      // ตีผีเสื้อ — เสียคะแนน
      loseLife();
      setParticles((p) => [...p, { id: Date.now(), x: bug.x, y: bug.y, emoji: '💔', ts: Date.now() }]);
    } else {
      const points = bug.type === 'fast' ? 20 : bug.type === 'big' ? 15 : 10;
      const bonusPoints = points + combo;
      scoreRef.current += bonusPoints;
      setScore(scoreRef.current);
      setCombo(combo + 1);
      setMaxCombo((m) => Math.max(m, combo + 1));
      setParticles((p) => [...p, { id: Date.now(), x: bug.x, y: bug.y, emoji: `+${bonusPoints}`, ts: Date.now() }]);
    }
    setBugs((prev) => prev.filter((b) => b.id !== bug.id));
  };

  const bugSprite = (type: Bug['type']) => {
    if (type === 'good') return '/images/games/blender/bug_butterfly.png';
    if (type === 'big') return '/images/games/blender/bug_caterpillar.png';
    return '/images/games/blender/bug_beetle.png';
  };

  const bugSize = (type: Bug['type']) => {
    if (type === 'big') return 70;
    if (type === 'fast') return 40;
    return 50;
  };

  return (
    <div className="game-page">
      <div className="game-topbar">
        <Link to="/games" className="game-back"><ChevronLeft size={18} /> เกมทั้งหมด</Link>
        <h2>
          <img src="/images/games/blender/bug_beetle.png" alt="" className="blender-inline-icon" />
          จับบั๊ก 3D (Bug Catcher!)
        </h2>
      </div>

      <div className="game-stats">
        <div className="gstat"><Trophy size={18} /> คะแนน: <strong>{score}</strong></div>
        <div className="gstat">
          <Heart size={16} fill="red" color="red" /> ชีวิต:
          <strong>{'❤️'.repeat(lives) + '🤍'.repeat(3 - lives)}</strong>
        </div>
        <div className="gstat">🔥 Combo: <strong>{combo}</strong> (สูงสุด {maxCombo})</div>
        <div className="gstat"><Clock size={16} /> เวลา: <strong>{time}s</strong></div>
        <div className="gstat">🏆 Best: <strong>{bestScore}</strong></div>
      </div>

      <div className="bug-arena" ref={arenaRef}>
        {!running ? (
          <div className="game-overlay">
            <img
              src={lives <= 0 && score > 0 ? '/images/games/blender/gold_star_3d.png' : '/images/games/blender/bug_beetle.png'}
              alt="บั๊ก 3D"
              className="blender-hero-sprite"
              style={{ width: 96, height: 96 }}
            />
            {lives <= 0 ? (
              <>
                <h2>เกมจบ!</h2>
                <p>คะแนน: <strong style={{ fontSize: '1.5rem' }}>{score}</strong></p>
                <p>Combo สูงสุด: <strong>{maxCombo}</strong></p>
              </>
            ) : (
              <>
                <h2>จับบั๊กให้ทัน!</h2>
                <p>คลิกบั๊ก 3D ก่อนหนีไป — ถ้าปล่อยหนีเสีย 1 ชีวิต</p>
                <ul className="bug-legend">
                  <li><img src="/images/games/blender/bug_beetle.png" alt="" /> บั๊กธรรมดา = <strong>+10</strong> คะแนน</li>
                  <li><img src="/images/games/blender/bug_beetle.png" alt="" style={{ width: 22, height: 22 }} /> บั๊กจิ๋วเร็ว = <strong>+20</strong> (หายไว!)</li>
                  <li><img src="/images/games/blender/bug_caterpillar.png" alt="" /> บั๊กใหญ่ = <strong>+15</strong> คะแนน</li>
                  <li><img src="/images/games/blender/bug_butterfly.png" alt="" /> ผีเสื้อ = <strong style={{ color: '#f87171' }}>ห้ามตี! เสียชีวิต</strong></li>
                </ul>
              </>
            )}
            <button type="button" className="btn-game-start" onClick={start}>
              <Play size={20} /> {lives <= 0 ? 'เล่นใหม่' : 'เริ่มจับบั๊ก!'}
            </button>
          </div>
        ) : (
          <>
            {bugs.map((b) => (
              <button
                key={b.id}
                className={`bug bug-${b.type}`}
                style={{
                  left: b.x,
                  top: b.y,
                  width: bugSize(b.type) + 8,
                  height: bugSize(b.type) + 8,
                  padding: 0,
                  background: 'transparent',
                }}
                onClick={(e) => hit(b, e)}
              >
                <img
                  src={bugSprite(b.type)}
                  alt={b.type === 'good' ? 'ผีเสื้อ ห้ามตี' : 'บั๊ก'}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none', filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.35))' }}
                />
              </button>
            ))}
            {particles.map((p) => (
              <div
                key={p.id}
                className="bug-particle"
                style={{ left: p.x, top: p.y }}
              >
                {p.emoji}
              </div>
            ))}
          </>
        )}
      </div>

      <div className="game-tips">
        💡 <strong>Debugging</strong> = หาและแก้ไขบั๊ก — ทักษะสำคัญของโปรแกรมเมอร์! ฝึกความเร็วและการจดจำสีโดยไม่กดผิด
      </div>
    </div>
  );
};

export default BugCatcher;
