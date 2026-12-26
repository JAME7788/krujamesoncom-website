import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Trophy, Volume2, VolumeX, Zap, Users, Bot, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGameProgress } from '../../hooks/useGameProgress';
import { drawBlenderSprite, preloadBlenderSprites } from '../../utils/gameSpriteLoader';
import { fireConfetti, isSfxMuted, playWinSound, setSfxMuted } from '../../utils/celebrate';
import './CyberDuel2PGame.css';

type DuelMode = 'hockey' | 'dash' | 'flash';
type OpponentMode = '2p' | 'bot-easy' | 'bot-mid' | 'bot-pro';
type Phase = 'lobby' | 'playing' | 'gameover';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface FlashQuestion {
  q: string;
  choices: [string, string, string];
  answer: number;
}

const FLASH_QUESTIONS: FlashQuestion[] = [
  { q: 'สมองหลักของคอมพิวเตอร์ที่ประมวลผลคำสั่งคืออะไร?', choices: ['CPU', 'Monitor', 'Mouse'], answer: 0 },
  { q: 'เลขฐานสอง (Binary) มีตัวเลขกี่ตัว?', choices: ['2 ตัว (0, 1)', '8 ตัว', '10 ตัว'], answer: 0 },
  { q: 'ปุ่มลัด "คัดลอก (Copy)" บนคีย์บอร์ดคือข้อใด?', choices: ['Ctrl + V', 'Ctrl + C', 'Ctrl + Z'], answer: 1 },
  { q: 'ปุ่มลัด "ย้อนกลับ (Undo)" คือข้อใด?', choices: ['Ctrl + Z', 'Ctrl + X', 'Ctrl + S'], answer: 0 },
  { q: 'สัญลักษณ์ "ข้าวหลามตัด" ในผังงาน (Flowchart) หมายถึงอะไร?', choices: ['เริ่มต้น/จบ', 'ตัดสินใจ (เงื่อนไข)', 'แสดงผล'], answer: 1 },
  { q: 'ข้อใดคือ "หน่วยความจำชั่วคราว" ที่ข้อมูลหายเมื่อปิดเครื่อง?', choices: ['SSD', 'RAM', 'USB'], answer: 1 },
  { q: 'คำสั่งทำซ้ำในการเขียนโปรแกรมเรียกว่าอะไร?', choices: ['Loop', 'Bug', 'Pixel'], answer: 0 },
  { q: 'ข้อผิดพลาดในโค้ดโปรแกรมเรียกว่าอะไร?', choices: ['Cache', 'Bug', 'Cloud'], answer: 1 },
  { q: '101 ในเลขฐานสอง เท่ากับเลขฐานสิบใด?', choices: ['3', '5', '7'], answer: 1 },
  { q: 'อุปกรณ์ใดเป็น "หน่วยรับข้อมูล (Input)"?', choices: ['ลำโพง', 'เครื่องพิมพ์', 'คีย์บอร์ด'], answer: 2 },
  { q: 'รหัสผ่านแบบใดปลอดภัยที่สุด?', choices: ['12345678', 'ชื่อเล่น+วันเกิด', 'Kmd#9xQ2!p'], answer: 2 },
  { q: 'URL ของเว็บที่เข้ารหัสปลอดภัยขึ้นต้นด้วยอะไร?', choices: ['http://', 'https://', 'ftp://'], answer: 1 },
  { q: 'ในภาษา Python คำสั่งแสดงข้อความบนหน้าจอคือ?', choices: ['print()', 'show()', 'echo()'], answer: 0 },
  { q: 'ภาพดิจิทัลประกอบด้วยจุดสีเล็ก ๆ เรียกว่าอะไร?', choices: ['Vector', 'Pixel', 'Packet'], answer: 1 },
  { q: 'การแก้ปัญหาใหญ่โดยแบ่งเป็นปัญหาย่อยเรียกว่า?', choices: ['Decomposition', 'Looping', 'Encrypting'], answer: 0 },
  { q: 'ปุ่มลัด "บันทึกไฟล์ (Save)" คือข้อใด?', choices: ['Ctrl + P', 'Ctrl + S', 'Ctrl + A'], answer: 1 },
  { q: 'หากมีคนแปลกหน้าทักมาขอรหัส OTP ควรทำอย่างไร?', choices: ['ส่งให้ทันที', 'ไม่ส่งและบล็อก', 'ถามชื่อก่อนส่ง'], answer: 1 },
  { q: 'AND ของ 1 และ 0 ได้ผลลัพธ์เป็นอะไร?', choices: ['0', '1', '2'], answer: 0 },
  { q: 'OR ของ 1 และ 0 ได้ผลลัพธ์เป็นอะไร?', choices: ['0', '1', 'ไม่มีคำตอบ'], answer: 1 },
  { q: 'ส่วนใดของคอมพิวเตอร์ที่ช่วยประมวลผลภาพกราฟิก 3D และเกม?', choices: ['GPU (การ์ดจอ)', 'Power Supply', 'Sound Card'], answer: 0 },
];

const ARENA_W = 860;
const ARENA_H = 480;
const WIN_GOALS = 5;
const DASH_SECONDS = 45;

let sfxCtx: AudioContext | null = null;
const playTone = (freq: number, dur = 0.08, type: OscillatorType = 'triangle', vol = 0.14) => {
  if (isSfxMuted()) return;
  try {
    if (!sfxCtx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      sfxCtx = new Ctor();
    }
    if (sfxCtx.state === 'suspended') void sfxCtx.resume();
    const t = sfxCtx.currentTime;
    const osc = sfxCtx.createOscillator();
    const g = sfxCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(sfxCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* ignore */
  }
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const shuffleQuestions = () => {
  const arr = [...FLASH_QUESTIONS];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

export default function CyberDuel2PGame() {
  const { user, partner } = useAuth();
  const recordGame = useGameProgress('cyber-duel-2p', 'ศึก 2 คน 1 คีย์บอร์ด (Cyber Duel 2P)', {
    recordOnce: false,
  });

  const p1Label = user?.name ? user.name.split(' ')[0] : 'ผู้เล่น 1';
  const [opponent, setOpponent] = useState<OpponentMode>('2p');
  const p2Label = opponent === '2p'
    ? (partner?.name ? partner.name.split(' ')[0] : 'ผู้เล่น 2')
    : opponent === 'bot-easy'
    ? 'บอทฝึกหัด'
    : opponent === 'bot-mid'
    ? 'บอทสายซิ่ง'
    : 'บอทระดับเทพ';

  const [mode, setMode] = useState<DuelMode>('hockey');
  const [phase, setPhase] = useState<Phase>('lobby');
  const [muted, setMuted] = useState<boolean>(isSfxMuted());
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [timeLeft, setTimeLeft] = useState<number>(DASH_SECONDS);
  const [winner, setWinner] = useState<'p1' | 'p2' | 'draw' | null>(null);
  const [statusBanner, setStatusBanner] = useState<string>('');

  // Flash Quiz Duel state
  const [flashHp, setFlashHp] = useState<[number, number]>([100, 100]);
  const [flashCombo, setFlashCombo] = useState<[number, number]>([0, 0]);
  const [flashDeck, setFlashDeck] = useState<FlashQuestion[]>(() => shuffleQuestions());
  const [flashIdx, setFlashIdx] = useState(0);
  const [flashLocked, setFlashLocked] = useState(false);
  const [flashBeam, setFlashBeam] = useState<'p1' | 'p2' | null>(null);
  const [flashFeedback, setFlashFeedback] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<Phase>(phase);
  const opponentRef = useRef<OpponentMode>(opponent);
  const modeRef = useRef<DuelMode>(mode);
  useEffect(() => {
    phaseRef.current = phase;
    opponentRef.current = opponent;
    modeRef.current = mode;
  }, [phase, opponent, mode]);

  const finishMatch = useCallback(
    (winSide: 'p1' | 'p2' | 'draw', finalScores: [number, number]) => {
      if (phaseRef.current === 'gameover') return;
      phaseRef.current = 'gameover';
      setWinner(winSide);
      setScores(finalScores);
      setPhase('gameover');
      playWinSound();
      fireConfetti();
      const topScore = Math.max(finalScores[0], finalScores[1], 10);
      const normalizedScore = modeRef.current === 'hockey'
        ? Math.min(100, 50 + topScore * 10)
        : modeRef.current === 'flash'
        ? Math.min(100, 60 + Math.round(topScore * 0.4))
        : Math.min(100, Math.max(40, Math.round(topScore * 0.6)));
      void recordGame(normalizedScore, `${modeRef.current}-${opponentRef.current}`, 100);
    },
    [recordGame],
  );

  const startMatch = useCallback(
    (nextMode?: DuelMode) => {
      const m = nextMode ?? mode;
      if (nextMode) setMode(nextMode);
      setWinner(null);
      setStatusBanner('');
      setScores([0, 0]);
      setTimeLeft(DASH_SECONDS);
      if (m === 'flash') {
        setFlashHp([100, 100]);
        setFlashCombo([0, 0]);
        setFlashDeck(shuffleQuestions());
        setFlashIdx(0);
        setFlashLocked(false);
        setFlashBeam(null);
        setFlashFeedback('กด A/S/D (ฝั่งซ้าย) หรือ J/K/L (ฝั่งขวา) แย่งตอบ!');
      }
      phaseRef.current = 'playing';
      setPhase('playing');
      playTone(580, 0.1, 'square', 0.12);
    },
    [mode],
  );

  useEffect(() => {
    preloadBlenderSprites([
      '/images/games/blender/duel_p1_disc.png',
      '/images/games/blender/duel_p2_disc.png',
      '/images/games/blender/duel_puck.png',
      '/images/games/blender/gold_star_3d.png',
      '/images/games/blender/chip_gem.png',
      '/images/games/blender/dodge_bolt.png',
      '/images/games/blender/cyber_bomb.png',
      '/images/games/blender/racer_shield.png',
    ]);
  }, []);

  // Keyboard tracking for canvas modes
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const code = e.code;
      if (
        phaseRef.current === 'playing'
        && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
      ) {
        e.preventDefault();
      }
      if (phaseRef.current === 'gameover' && code === 'Space') {
        e.preventDefault();
        startMatch();
        return;
      }
      keysRef.current.add(code);
    };
    const up = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [startMatch]);

  // =========================================================================
  // FLASH QUIZ DUEL LOGIC (Mode 3)
  // =========================================================================
  const handleFlashPick = useCallback(
    (side: 'p1' | 'p2', choiceIdx: number) => {
      if (phaseRef.current !== 'playing' || modeRef.current !== 'flash' || flashLocked) return;
      const currentQ = flashDeck[flashIdx % flashDeck.length];
      if (!currentQ) return;

      const isCorrect = choiceIdx === currentQ.answer;
      if (isCorrect) {
        setFlashLocked(true);
        const sideIdx = side === 'p1' ? 0 : 1;
        const targetIdx = side === 'p1' ? 1 : 0;
        const nextCombo: [number, number] = [
          side === 'p1' ? flashCombo[0] + 1 : 0,
          side === 'p2' ? flashCombo[1] + 1 : 0,
        ];
        const dmg = nextCombo[sideIdx] >= 2 ? 35 : 25;
        const nextHp: [number, number] = [...flashHp] as [number, number];
        nextHp[targetIdx] = Math.max(0, nextHp[targetIdx] - dmg);

        setFlashCombo(nextCombo);
        setFlashHp(nextHp);
        setScores([100 - nextHp[1], 100 - nextHp[0]]);
        setFlashBeam(side);
        setFlashFeedback(
          `⚡ ${side === 'p1' ? p1Label : p2Label} ตอบถูก! ยิงสายฟ้า -${dmg} HP${nextCombo[sideIdx] >= 2 ? ' (คอมโบ!)' : ''}`,
        );
        playTone(760, 0.12, 'sawtooth', 0.14);
        setTimeout(() => playTone(1040, 0.14, 'triangle', 0.14), 70);

        if (nextHp[targetIdx] <= 0) {
          setTimeout(() => {
            finishMatch(side, [100 - nextHp[1], 100 - nextHp[0]]);
          }, 550);
          return;
        }
        setTimeout(() => {
          setFlashBeam(null);
          setFlashIdx((idx) => idx + 1);
          setFlashLocked(false);
        }, 850);
      } else {
        const selfIdx = side === 'p1' ? 0 : 1;
        const nextHp: [number, number] = [...flashHp] as [number, number];
        nextHp[selfIdx] = Math.max(0, nextHp[selfIdx] - 10);
        setFlashHp(nextHp);
        setFlashCombo((prev) => (side === 'p1' ? [0, prev[1]] : [prev[0], 0]));
        setFlashFeedback(`💥 ${side === 'p1' ? p1Label : p2Label} ตอบพลาด! โดนช็อต -10 HP`);
        playTone(180, 0.16, 'sawtooth', 0.14);
        if (nextHp[selfIdx] <= 0) {
          const otherSide = side === 'p1' ? 'p2' : 'p1';
          finishMatch(otherSide, [100 - nextHp[1], 100 - nextHp[0]]);
        }
      }
    },
    [finishMatch, flashCombo, flashDeck, flashHp, flashIdx, flashLocked, p1Label, p2Label],
  );

  // Flash Quiz keyboard shortcuts: P1 = A/S/D, P2 = J/K/L (or 1/2/3 when solo vs bot)
  useEffect(() => {
    if (phase !== 'playing' || mode !== 'flash') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const mapP1: Record<string, number> = { KeyA: 0, KeyS: 1, KeyD: 2, Digit1: 0, Digit2: 1, Digit3: 2 };
      const mapP2: Record<string, number> = { KeyJ: 0, KeyK: 1, KeyL: 2, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2 };
      if (e.code in mapP1) {
        e.preventDefault();
        handleFlashPick('p1', mapP1[e.code]);
      } else if (opponent === '2p' && e.code in mapP2) {
        e.preventDefault();
        handleFlashPick('p2', mapP2[e.code]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, mode, opponent, handleFlashPick]);

  // Bot timer for Flash Quiz
  useEffect(() => {
    if (phase !== 'playing' || mode !== 'flash' || opponent === '2p' || flashLocked) return;
    const baseMs = opponent === 'bot-easy' ? 4200 : opponent === 'bot-mid' ? 2700 : 1750;
    const delay = baseMs + Math.random() * 1100;
    const accuracy = opponent === 'bot-easy' ? 0.65 : opponent === 'bot-mid' ? 0.82 : 0.94;
    const timer = window.setTimeout(() => {
      const q = flashDeck[flashIdx % flashDeck.length];
      if (!q) return;
      const pick = Math.random() < accuracy ? q.answer : (q.answer + 1) % 3;
      handleFlashPick('p2', pick);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [phase, mode, opponent, flashLocked, flashDeck, flashIdx, handleFlashPick]);

  // =========================================================================
  // 60FPS CANVAS ENGINE: MODE 1 (NEON AIR HOCKEY) & MODE 2 (TURBO STAR DASH)
  // =========================================================================
  useEffect(() => {
    if (phase !== 'playing' || mode === 'flash') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = ARENA_W * dpr;
    canvas.height = ARENA_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles: Particle[] = [];
    const floats: FloatText[] = [];
    let shake = 0;

    const burst = (x: number, y: number, color: string, count = 16, speed = 5) => {
      for (let i = 0; i < count; i += 1) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = (0.4 + Math.random() * 0.9) * speed;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 1,
          maxLife: 0.45 + Math.random() * 0.35,
          color,
          size: 2.5 + Math.random() * 3.5,
        });
      }
    };

    const addFloat = (x: number, y: number, text: string, color: string) => {
      floats.push({ x, y, text, color, life: 1 });
    };

    // Shared player objects
    const p1 = { x: 140, y: ARENA_H / 2, vx: 0, vy: 0, r: 28, boost: 0, giant: 0 };
    const p2 = { x: ARENA_W - 140, y: ARENA_H / 2, vx: 0, vy: 0, r: 28, boost: 0, giant: 0 };
    const scorePair: [number, number] = [0, 0];

    // Hockey-specific state
    const puck = { x: ARENA_W / 2, y: ARENA_H / 2, vx: 0, vy: 0, r: 16, trail: [] as Array<{ x: number; y: number }>, turbo: 0 };
    const goalTop = ARENA_H / 2 - 82;
    const goalBot = ARENA_H / 2 + 82;
    let goalFreeze = 0;
    let powerUp: { x: number; y: number; kind: 'turbo' | 'giant'; pulse: number } | null = null;
    let powerTimer = 6;

    const resetPuck = (serveTo: 'p1' | 'p2' | 'center') => {
      puck.x = serveTo === 'p1' ? ARENA_W * 0.36 : serveTo === 'p2' ? ARENA_W * 0.64 : ARENA_W / 2;
      puck.y = ARENA_H / 2 + (Math.random() - 0.5) * 60;
      puck.vx = (serveTo === 'p1' ? -1 : serveTo === 'p2' ? 1 : Math.random() < 0.5 ? -1 : 1) * 4.2;
      puck.vy = (Math.random() - 0.5) * 4;
      puck.trail = [];
      puck.turbo = 0;
    };
    if (mode === 'hockey') resetPuck('center');

    // Dash-specific state
    interface ArenaItem {
      x: number;
      y: number;
      kind: 'star' | 'mega' | 'boost' | 'bomb';
      r: number;
      phase: number;
    }
    const items: ArenaItem[] = [];
    const spawnItem = (kind: ArenaItem['kind']) => {
      items.push({
        x: 70 + Math.random() * (ARENA_W - 140),
        y: 60 + Math.random() * (ARENA_H - 120),
        kind,
        r: kind === 'mega' ? 18 : kind === 'bomb' ? 16 : 14,
        phase: Math.random() * Math.PI * 2,
      });
    };
    if (mode === 'dash') {
      p1.r = 22;
      p2.r = 22;
      for (let i = 0; i < 6; i += 1) spawnItem('star');
      spawnItem('mega');
      spawnItem('boost');
      spawnItem('bomb');
      spawnItem('bomb');
    }

    let dashClock = DASH_SECONDS;
    let lastWholeSec = DASH_SECONDS;
    let lastTs = performance.now();

    const step = (now: number) => {
      if (phaseRef.current !== 'playing') return;
      const dt = Math.min(0.035, (now - lastTs) / 1000);
      lastTs = now;
      const keys = keysRef.current;

      // Read P1 input (WASD)
      const p1ix = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const p1iy = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);

      // Read P2 input (Arrows or Bot AI)
      let p2ix = 0;
      let p2iy = 0;
      if (opponentRef.current === '2p') {
        p2ix = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
        p2iy = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
      } else {
        const aiSkill = opponentRef.current === 'bot-easy' ? 0.58 : opponentRef.current === 'bot-mid' ? 0.82 : 1.05;
        if (mode === 'hockey') {
          let tx = ARENA_W - 110;
          let ty = ARENA_H / 2;
          if (puck.x > ARENA_W * 0.44) {
            tx = clamp(puck.x + 18, ARENA_W / 2 + 42, ARENA_W - 44);
            ty = puck.y;
          } else {
            tx = ARENA_W - 95;
            ty = clamp(puck.y * 0.7 + ARENA_H * 0.15, goalTop + 20, goalBot - 20);
          }
          const dx = tx - p2.x;
          const dy = ty - p2.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist > 8) {
            p2ix = (dx / dist) * aiSkill;
            p2iy = (dy / dist) * aiSkill;
          }
        } else {
          // Bot chases nearest valuable star/mega while steering away from bombs
          let best: ArenaItem | null = null;
          let bestScore = -Infinity;
          for (const it of items) {
            if (it.kind === 'bomb') continue;
            const d = Math.hypot(it.x - p2.x, it.y - p2.y);
            const val = (it.kind === 'mega' ? 320 : it.kind === 'boost' ? 190 : 120) - d;
            if (val > bestScore) {
              bestScore = val;
              best = it;
            }
          }
          if (best) {
            const dx = best.x - p2.x;
            const dy = best.y - p2.y;
            const dist = Math.hypot(dx, dy) || 1;
            p2ix = (dx / dist) * aiSkill;
            p2iy = (dy / dist) * aiSkill;
          }
          // Avoid bombs
          for (const it of items) {
            if (it.kind !== 'bomb') continue;
            const dx = p2.x - it.x;
            const dy = p2.y - it.y;
            const d = Math.hypot(dx, dy);
            if (d < 85 && d > 1) {
              p2ix += (dx / d) * 1.4;
              p2iy += (dy / d) * 1.4;
            }
          }
        }
      }

      // Normalize diagonal
      const n1 = Math.hypot(p1ix, p1iy);
      const n2 = Math.hypot(p2ix, p2iy);
      const spd1 = (mode === 'hockey' ? 430 : 310) * (p1.boost > 0 ? 1.45 : 1);
      const spd2 = (mode === 'hockey' ? 430 : 310) * (p2.boost > 0 ? 1.45 : 1);

      if (p1.boost > 0) p1.boost = Math.max(0, p1.boost - dt);
      if (p2.boost > 0) p2.boost = Math.max(0, p2.boost - dt);
      if (p1.giant > 0) p1.giant = Math.max(0, p1.giant - dt);
      if (p2.giant > 0) p2.giant = Math.max(0, p2.giant - dt);
      if (shake > 0) shake = Math.max(0, shake - dt * 28);

      const p1r = (mode === 'hockey' ? 28 : 22) * (p1.giant > 0 ? 1.4 : 1);
      const p2r = (mode === 'hockey' ? 28 : 22) * (p2.giant > 0 ? 1.4 : 1);
      p1.r = p1r;
      p2.r = p2r;

      if (mode === 'hockey') {
        const tvx1 = n1 > 0.01 ? (p1ix / Math.max(1, n1)) * spd1 : 0;
        const tvy1 = n1 > 0.01 ? (p1iy / Math.max(1, n1)) * spd1 : 0;
        const tvx2 = n2 > 0.01 ? (p2ix / Math.max(1, n2)) * spd2 : 0;
        const tvy2 = n2 > 0.01 ? (p2iy / Math.max(1, n2)) * spd2 : 0;

        p1.vx = tvx1;
        p1.vy = tvy1;
        p2.vx = tvx2;
        p2.vy = tvy2;

        p1.x = clamp(p1.x + p1.vx * dt, p1.r + 10, ARENA_W / 2 - p1.r - 4);
        p1.y = clamp(p1.y + p1.vy * dt, p1.r + 10, ARENA_H - p1.r - 10);
        p2.x = clamp(p2.x + p2.vx * dt, ARENA_W / 2 + p2.r + 4, ARENA_W - p2.r - 10);
        p2.y = clamp(p2.y + p2.vy * dt, p2.r + 10, ARENA_H - p2.r - 10);

        // Power-up spawning
        powerTimer -= dt;
        if (powerTimer <= 0 && !powerUp) {
          powerUp = {
            x: ARENA_W / 2 + (Math.random() - 0.5) * 180,
            y: 80 + Math.random() * (ARENA_H - 160),
            kind: Math.random() < 0.5 ? 'turbo' : 'giant',
            pulse: 0,
          };
          powerTimer = 9;
        }
        if (powerUp) {
          powerUp.pulse += dt * 5;
          if (Math.hypot(puck.x - powerUp.x, puck.y - powerUp.y) < puck.r + 18) {
            if (powerUp.kind === 'turbo') {
              puck.turbo = 5;
              puck.vx *= 1.35;
              puck.vy *= 1.35;
              addFloat(powerUp.x, powerUp.y, '⚡ TURBO!', '#facc15');
            } else {
              const target = puck.vx >= 0 ? p1 : p2;
              target.giant = 6;
              addFloat(powerUp.x, powerUp.y, '🛡️ ไม้ยักษ์!', '#38bdf8');
            }
            burst(powerUp.x, powerUp.y, '#facc15', 18, 6);
            playTone(880, 0.12, 'triangle', 0.16);
            powerUp = null;
          }
        }

        if (goalFreeze > 0) {
          goalFreeze -= dt;
        } else {
          if (puck.turbo > 0) puck.turbo = Math.max(0, puck.turbo - dt);
          puck.x += puck.vx * dt * 60;
          puck.y += puck.vy * dt * 60;
          puck.vx *= 0.996;
          puck.vy *= 0.996;

          const maxSpd = puck.turbo > 0 ? 15.5 : 12.2;
          const curSpd = Math.hypot(puck.vx, puck.vy);
          if (curSpd > maxSpd) {
            puck.vx = (puck.vx / curSpd) * maxSpd;
            puck.vy = (puck.vy / curSpd) * maxSpd;
          }

          puck.trail.push({ x: puck.x, y: puck.y });
          if (puck.trail.length > 14) puck.trail.shift();

          // Top / Bottom wall bounce
          if (puck.y - puck.r < 10) {
            puck.y = 10 + puck.r;
            puck.vy = Math.abs(puck.vy) * 0.96;
            burst(puck.x, puck.y, '#38bdf8', 7, 3);
            playTone(320, 0.05, 'sine', 0.08);
          } else if (puck.y + puck.r > ARENA_H - 10) {
            puck.y = ARENA_H - 10 - puck.r;
            puck.vy = -Math.abs(puck.vy) * 0.96;
            burst(puck.x, puck.y, '#38bdf8', 7, 3);
            playTone(320, 0.05, 'sine', 0.08);
          }

          // Left / Right wall OR GOAL!
          const inGoalY = puck.y > goalTop + 4 && puck.y < goalBot - 4;
          if (puck.x - puck.r < 10) {
            if (inGoalY) {
              scorePair[1] += 1;
              setScores([scorePair[0], scorePair[1]]);
              shake = 14;
              burst(24, puck.y, '#fb7185', 34, 8);
              addFloat(ARENA_W / 2, ARENA_H / 2 - 20, `🔥 GOAL! ${p2Label}`, '#fb7185');
              playTone(220, 0.15, 'sawtooth', 0.16);
              setTimeout(() => playTone(660, 0.2, 'triangle', 0.16), 90);
              if (scorePair[1] >= WIN_GOALS) {
                finishMatch('p2', [scorePair[0], scorePair[1]]);
                return;
              }
              goalFreeze = 0.7;
              resetPuck('p1');
            } else {
              puck.x = 10 + puck.r;
              puck.vx = Math.abs(puck.vx) * 0.96;
              playTone(300, 0.05, 'sine', 0.08);
            }
          } else if (puck.x + puck.r > ARENA_W - 10) {
            if (inGoalY) {
              scorePair[0] += 1;
              setScores([scorePair[0], scorePair[1]]);
              shake = 14;
              burst(ARENA_W - 24, puck.y, '#22d3ee', 34, 8);
              addFloat(ARENA_W / 2, ARENA_H / 2 - 20, `⚡ GOAL! ${p1Label}`, '#22d3ee');
              playTone(523, 0.14, 'triangle', 0.16);
              setTimeout(() => playTone(784, 0.2, 'triangle', 0.16), 90);
              if (scorePair[0] >= WIN_GOALS) {
                finishMatch('p1', [scorePair[0], scorePair[1]]);
                return;
              }
              goalFreeze = 0.7;
              resetPuck('p2');
            } else {
              puck.x = ARENA_W - 10 - puck.r;
              puck.vx = -Math.abs(puck.vx) * 0.96;
              playTone(300, 0.05, 'sine', 0.08);
            }
          }

          // Paddle collisions
          const hitPaddle = (pad: typeof p1, color: string) => {
            const dx = puck.x - pad.x;
            const dy = puck.y - pad.y;
            const dist = Math.hypot(dx, dy);
            const minD = puck.r + pad.r;
            if (dist < minD && dist > 0.001) {
              const nx = dx / dist;
              const ny = dy / dist;
              puck.x = pad.x + nx * (minD + 1);
              puck.y = pad.y + ny * (minD + 1);
              const impact = Math.max(7.2, Math.hypot(pad.vx, pad.vy) / 38 + 6.4);
              puck.vx = nx * impact + pad.vx / 130;
              puck.vy = ny * impact + pad.vy / 130;
              shake = Math.max(shake, 5);
              burst(puck.x, puck.y, color, 12, 4.5);
              playTone(520 + impact * 20, 0.06, 'triangle', 0.13);
            }
          };
          hitPaddle(p1, '#22d3ee');
          hitPaddle(p2, '#fb7185');
        }
      } else {
        // ============================================================
        // MODE 2: TURBO STAR DASH 2P
        // ============================================================
        dashClock = Math.max(0, dashClock - dt);
        const wholeSec = Math.ceil(dashClock);
        if (wholeSec !== lastWholeSec) {
          lastWholeSec = wholeSec;
          setTimeLeft(wholeSec);
        }
        if (dashClock <= 0) {
          const w = scorePair[0] > scorePair[1] ? 'p1' : scorePair[1] > scorePair[0] ? 'p2' : 'draw';
          finishMatch(w, [scorePair[0], scorePair[1]]);
          return;
        }

        const accel = 1600;
        if (n1 > 0.01) {
          p1.vx += (p1ix / Math.max(1, n1)) * accel * dt;
          p1.vy += (p1iy / Math.max(1, n1)) * accel * dt;
        }
        if (n2 > 0.01) {
          p2.vx += (p2ix / Math.max(1, n2)) * accel * dt;
          p2.vy += (p2iy / Math.max(1, n2)) * accel * dt;
        }
        p1.vx *= 0.88;
        p1.vy *= 0.88;
        p2.vx *= 0.88;
        p2.vy *= 0.88;

        const cap1 = spd1;
        const cap2 = spd2;
        const s1 = Math.hypot(p1.vx, p1.vy);
        if (s1 > cap1) { p1.vx = (p1.vx / s1) * cap1; p1.vy = (p1.vy / s1) * cap1; }
        const s2 = Math.hypot(p2.vx, p2.vy);
        if (s2 > cap2) { p2.vx = (p2.vx / s2) * cap2; p2.vy = (p2.vy / s2) * cap2; }

        p1.x = clamp(p1.x + p1.vx * dt, p1.r + 12, ARENA_W - p1.r - 12);
        p1.y = clamp(p1.y + p1.vy * dt, p1.r + 12, ARENA_H - p1.r - 12);
        p2.x = clamp(p2.x + p2.vx * dt, p2.r + 12, ARENA_W - p2.r - 12);
        p2.y = clamp(p2.y + p2.vy * dt, p2.r + 12, ARENA_H - p2.r - 12);

        // Player-vs-Player bump!
        const bdx = p2.x - p1.x;
        const bdy = p2.y - p1.y;
        const bdist = Math.hypot(bdx, bdy);
        if (bdist < p1.r + p2.r && bdist > 0.01) {
          const nx = bdx / bdist;
          const ny = bdy / bdist;
          const push = 420;
          p1.vx -= nx * push;
          p1.vy -= ny * push;
          p2.vx += nx * push;
          p2.vy += ny * push;
          shake = 8;
          burst((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, '#facc15', 16, 6);
          addFloat((p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 14, '💥 ชนกระเด็น!', '#facc15');
          playTone(260, 0.09, 'square', 0.13);
        }

        // Collect items
        for (let i = items.length - 1; i >= 0; i -= 1) {
          const it = items[i];
          it.phase += dt * 4;
          const checkCollect = (pl: typeof p1, idx: 0 | 1, col: string) => {
            if (Math.hypot(pl.x - it.x, pl.y - it.y) < pl.r + it.r) {
              if (it.kind === 'star') {
                scorePair[idx] += 10;
                addFloat(it.x, it.y, '+10', '#facc15');
                burst(it.x, it.y, '#facc15', 10, 4);
                playTone(720, 0.07, 'triangle', 0.12);
              } else if (it.kind === 'mega') {
                scorePair[idx] += 30;
                addFloat(it.x, it.y, '⭐ +30!', '#e879f9');
                burst(it.x, it.y, '#e879f9', 22, 6);
                playTone(980, 0.14, 'triangle', 0.15);
              } else if (it.kind === 'boost') {
                pl.boost = 4.5;
                addFloat(it.x, it.y, '⚡ TURBO!', col);
                burst(it.x, it.y, col, 16, 5);
                playTone(840, 0.12, 'sine', 0.14);
              } else {
                scorePair[idx] = Math.max(0, scorePair[idx] - 15);
                shake = 11;
                addFloat(it.x, it.y, '💣 -15', '#ef4444');
                burst(it.x, it.y, '#ef4444', 22, 7);
                playTone(150, 0.18, 'sawtooth', 0.16);
              }
              setScores([scorePair[0], scorePair[1]]);
              const respawnKind = it.kind;
              items.splice(i, 1);
              spawnItem(respawnKind);
              return true;
            }
            return false;
          };
          if (!checkCollect(p1, 0, '#22d3ee')) {
            checkCollect(p2, 1, '#fb7185');
          }
        }
      }

      // Update particles & float text
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
        pt.life -= dt / pt.maxLife;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (let i = floats.length - 1; i >= 0; i -= 1) {
        floats[i].y -= dt * 42;
        floats[i].life -= dt * 1.15;
        if (floats[i].life <= 0) floats.splice(i, 1);
      }

      // ============================================================
      // RENDER ARENA (60FPS NEON CYBER GRAPHICS)
      // ============================================================
      ctx.save();
      if (shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      }

      // Background + cyber grid
      const bg = ctx.createLinearGradient(0, 0, ARENA_W, ARENA_H);
      bg.addColorStop(0, '#071022');
      bg.addColorStop(0.5, '#0b1530');
      bg.addColorStop(1, '#180c24');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < ARENA_W; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, ARENA_H); ctx.stroke();
      }
      for (let gy = 40; gy < ARENA_H; gy += 40) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(ARENA_W, gy); ctx.stroke();
      }

      // Outer border
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, ARENA_W - 20, ARENA_H - 20);

      if (mode === 'hockey') {
        // Center line & circle
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ARENA_W / 2, 10); ctx.lineTo(ARENA_W / 2, ARENA_H - 10); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(ARENA_W / 2, ARENA_H / 2, 66, 0, Math.PI * 2); ctx.stroke();

        // Goal zones
        ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
        ctx.fillRect(2, goalTop, 12, goalBot - goalTop);
        ctx.fillStyle = 'rgba(251, 113, 133, 0.22)';
        ctx.fillRect(ARENA_W - 14, goalTop, 12, goalBot - goalTop);

        // Power-up
        if (powerUp) {
          const pr = 16 + Math.sin(powerUp.pulse) * 3;
          ctx.beginPath();
          ctx.arc(powerUp.x, powerUp.y, pr, 0, Math.PI * 2);
          ctx.fillStyle = powerUp.kind === 'turbo' ? 'rgba(250, 204, 21, 0.28)' : 'rgba(56, 189, 248, 0.28)';
          ctx.fill();
          ctx.strokeStyle = powerUp.kind === 'turbo' ? '#facc15' : '#38bdf8';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.font = 'bold 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(powerUp.kind === 'turbo' ? '⚡' : '🛡️', powerUp.x, powerUp.y + 1);
        }

        // Puck trail + Blender 3D Puck
        puck.trail.forEach((pt, idx) => {
          const alpha = (idx + 1) / puck.trail.length;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, puck.r * (0.4 + alpha * 0.55), 0, Math.PI * 2);
          ctx.fillStyle = puck.turbo > 0
            ? `rgba(250, 204, 21, ${alpha * 0.35})`
            : `rgba(255, 255, 255, ${alpha * 0.25})`;
          ctx.fill();
        });
        if (!drawBlenderSprite(ctx, '/images/games/blender/duel_puck.png', puck.x, puck.y, puck.r * 2.5, puck.r * 2.5)) {
          ctx.beginPath();
          ctx.arc(puck.x, puck.y, puck.r, 0, Math.PI * 2);
          ctx.fillStyle = puck.turbo > 0 ? '#facc15' : '#ffffff';
          ctx.fill();
        }
      } else {
        // Render stars, megas, boosts, bombs using Blender 5.2 PBR 3D sprites
        for (const it of items) {
          const bob = Math.sin(it.phase) * 3;
          const spriteUrl = it.kind === 'star'
            ? '/images/games/blender/gold_star_3d.png'
            : it.kind === 'mega'
            ? '/images/games/blender/chip_gem.png'
            : it.kind === 'boost'
            ? '/images/games/blender/dodge_bolt.png'
            : '/images/games/blender/cyber_bomb.png';
          const sz = it.kind === 'mega' ? 44 : 38;
          if (!drawBlenderSprite(ctx, spriteUrl, it.x, it.y + bob, sz, sz)) {
            ctx.beginPath();
            ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
            ctx.fillStyle = it.kind === 'bomb' ? '#ef4444' : '#facc15';
            ctx.fill();
          }
        }
      }

      // Draw P1 & P2 Blender 3D Neon Discs
      const drawPlayer = (pl: typeof p1, spriteUrl: string, fallbackFill: string, labelTxt: string) => {
        if (!drawBlenderSprite(ctx, spriteUrl, pl.x, pl.y, pl.r * 2.45, pl.r * 2.45)) {
          ctx.beginPath();
          ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
          ctx.fillStyle = fallbackFill;
          ctx.fill();
        }
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelTxt, pl.x, pl.y + pl.r + 12);
      };
      drawPlayer(p1, '/images/games/blender/duel_p1_disc.png', '#22d3ee', 'P1');
      drawPlayer(p2, '/images/games/blender/duel_p2_disc.png', '#fb7185', opponentRef.current === '2p' ? 'P2' : 'AI');

      // Particles
      for (const pt of particles) {
        ctx.globalAlpha = Math.max(0, pt.life);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Floating score text
      for (const fl of floats) {
        ctx.globalAlpha = Math.max(0, fl.life);
        ctx.fillStyle = fl.color;
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(fl.text, fl.x, fl.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [phase, mode, finishMatch, p1Label, p2Label]);

  // Mobile/Touch helper button press
  const holdKey = (code: string, pressed: boolean) => {
    if (pressed) keysRef.current.add(code);
    else keysRef.current.delete(code);
  };

  const currentFlashQ = flashDeck[flashIdx % flashDeck.length];

  return (
    <div className="duel2p-shell">
      <div className="duel2p-topbar">
        <Link to="/games" className="duel2p-back">
          <ArrowLeft size={16} /> คลังเกม
        </Link>
        <div className="duel2p-title-cluster">
          <span className="duel2p-badge-2p">⚔️ 2 PLAYER ARCADE</span>
          <h1>Cyber Duel 2P</h1>
        </div>
        <div className="duel2p-top-actions">
          <button
            type="button"
            className="duel2p-icon-btn"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setSfxMuted(next);
            }}
            aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          {phase !== 'lobby' && (
            <button type="button" className="duel2p-icon-btn" onClick={() => setPhase('lobby')}>
              เปลี่ยนโหมด
            </button>
          )}
        </div>
      </div>

      {/* SCOREBOARD HUD */}
      <div className="duel2p-hud">
        <div className="duel2p-hud-side p1">
          <span className="duel2p-hud-key">P1 · WASD</span>
          <strong>{p1Label}</strong>
          <span className="duel2p-hud-score">
            {mode === 'flash' ? `${flashHp[0]} HP` : scores[0]}
          </span>
        </div>

        <div className="duel2p-hud-center">
          {mode === 'hockey' && <span className="duel2p-hud-goal">ชิง {WIN_GOALS} ประตู</span>}
          {mode === 'dash' && <span className="duel2p-hud-timer">⏱ {timeLeft}s</span>}
          {mode === 'flash' && <span className="duel2p-hud-goal">⚡ ดวลฟ้าผ่า</span>}
          {statusBanner && <small>{statusBanner}</small>}
        </div>

        <div className="duel2p-hud-side p2">
          <span className="duel2p-hud-score">
            {mode === 'flash' ? `${flashHp[1]} HP` : scores[1]}
          </span>
          <strong>{p2Label}</strong>
          <span className="duel2p-hud-key">{opponent === '2p' ? 'P2 · ↑←↓→' : '🤖 BOT'}</span>
        </div>
      </div>

      {/* LOBBY SCREEN — 1 CLICK PLAY */}
      {phase === 'lobby' && (
        <div className="duel2p-lobby">
          <div className="duel2p-opponent-row" role="group" aria-label="เลือกคู่แข่ง">
            {([
              { id: '2p', label: '2 คน (1 คีย์บอร์ด)', icon: <Users size={16} /> },
              { id: 'bot-easy', label: '1 คน vs บอทง่าย', icon: <Bot size={16} /> },
              { id: 'bot-mid', label: '1 คน vs บอทกลาง', icon: <Bot size={16} /> },
              { id: 'bot-pro', label: '1 คน vs บอทเทพ', icon: <Zap size={16} /> },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`duel2p-opt-btn ${opponent === opt.id ? 'active' : ''}`}
                onClick={() => setOpponent(opt.id)}
              >
                {opt.icon} {opt.label}
              </button>
            ))}
          </div>

          <div className="duel2p-modes-grid">
            <button
              type="button"
              className={`duel2p-mode-card hockey ${mode === 'hockey' ? 'selected' : ''}`}
              onClick={() => startMatch('hockey')}
            >
              <span className="duel2p-mode-icon">🏒</span>
              <strong>นีออนฮอกกี้ 2P</strong>
              <p>หวดลูกพลังงานเข้าโกลเพื่อน เก็บไอเทมไม้ยักษ์ & เทอร์โบ ชิง 5 ประตู!</p>
              <span className="duel2p-mode-cta">เล่นเลย →</span>
            </button>

            <button
              type="button"
              className={`duel2p-mode-card dash ${mode === 'dash' ? 'selected' : ''}`}
              onClick={() => startMatch('dash')}
            >
              <span className="duel2p-mode-icon">⭐</span>
              <strong>ซิ่งชิงดาว 2P</strong>
              <p>ซิ่งเก็บดาวทอง-เพชร 45 วิ เก็บสายฟ้าชนเพื่อนกระเด็น หลบระเบิด!</p>
              <span className="duel2p-mode-cta">เล่นเลย →</span>
            </button>

            <button
              type="button"
              className={`duel2p-mode-card flash ${mode === 'flash' ? 'selected' : ''}`}
              onClick={() => startMatch('flash')}
            >
              <span className="duel2p-mode-icon">⚡</span>
              <strong>ดวลฟ้าผ่า 2P</strong>
              <p>แย่งกดตอบไว (A/S/D vs J/K/L) ยิงสายฟ้าลด HP คู่แข่งให้หมดหลอด!</p>
              <span className="duel2p-mode-cta">เล่นเลย →</span>
            </button>
          </div>
        </div>
      )}

      {/* ACTIVE ARENA: CANVAS MODES (HOCKEY & STAR DASH) */}
      {phase !== 'lobby' && mode !== 'flash' && (
        <div className="duel2p-stage-wrap">
          <canvas ref={canvasRef} className="duel2p-canvas" width={ARENA_W} height={ARENA_H} />

          {/* Touch D-Pad for mobile/tablet */}
          <div className="duel2p-touch-pads" aria-label="ปุ่มควบคุมสัมผัส">
            <div className="duel2p-dpad p1">
              <button type="button" onPointerDown={() => holdKey('KeyW', true)} onPointerUp={() => holdKey('KeyW', false)} onPointerLeave={() => holdKey('KeyW', false)}>▲</button>
              <div>
                <button type="button" onPointerDown={() => holdKey('KeyA', true)} onPointerUp={() => holdKey('KeyA', false)} onPointerLeave={() => holdKey('KeyA', false)}>◀</button>
                <button type="button" onPointerDown={() => holdKey('KeyS', true)} onPointerUp={() => holdKey('KeyS', false)} onPointerLeave={() => holdKey('KeyS', false)}>▼</button>
                <button type="button" onPointerDown={() => holdKey('KeyD', true)} onPointerUp={() => holdKey('KeyD', false)} onPointerLeave={() => holdKey('KeyD', false)}>▶</button>
              </div>
            </div>
            {opponent === '2p' && (
              <div className="duel2p-dpad p2">
                <button type="button" onPointerDown={() => holdKey('ArrowUp', true)} onPointerUp={() => holdKey('ArrowUp', false)} onPointerLeave={() => holdKey('ArrowUp', false)}>▲</button>
                <div>
                  <button type="button" onPointerDown={() => holdKey('ArrowLeft', true)} onPointerUp={() => holdKey('ArrowLeft', false)} onPointerLeave={() => holdKey('ArrowLeft', false)}>◀</button>
                  <button type="button" onPointerDown={() => holdKey('ArrowDown', true)} onPointerUp={() => holdKey('ArrowDown', false)} onPointerLeave={() => holdKey('ArrowDown', false)}>▼</button>
                  <button type="button" onPointerDown={() => holdKey('ArrowRight', true)} onPointerUp={() => holdKey('ArrowRight', false)} onPointerLeave={() => holdKey('ArrowRight', false)}>▶</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ACTIVE ARENA: MODE 3 FLASH QUIZ DUEL */}
      {phase === 'playing' && mode === 'flash' && currentFlashQ && (
        <div className={`duel2p-flash-arena ${flashBeam ? `beam-${flashBeam}` : ''}`}>
          <div className="duel2p-hp-bars">
            <div className="duel2p-hp-track p1">
              <div className="duel2p-hp-fill" style={{ width: `${flashHp[0]}%` }} />
              <span>{p1Label}: {flashHp[0]} HP {flashCombo[0] >= 2 ? `🔥 x${flashCombo[0]}` : ''}</span>
            </div>
            <div className="duel2p-hp-track p2">
              <div className="duel2p-hp-fill" style={{ width: `${flashHp[1]}%` }} />
              <span>{p2Label}: {flashHp[1]} HP {flashCombo[1] >= 2 ? `🔥 x${flashCombo[1]}` : ''}</span>
            </div>
          </div>

          <div className="duel2p-flash-question">
            <span className="duel2p-flash-tag">⚡ แย่งกันตอบให้ไวที่สุด!</span>
            <h2>{currentFlashQ.q}</h2>
            {flashFeedback && <p className="duel2p-flash-feedback">{flashFeedback}</p>}
          </div>

          <div className="duel2p-flash-split">
            <div className="duel2p-flash-col p1">
              <div className="duel2p-flash-col-head">{p1Label} (กด A / S / D)</div>
              {currentFlashQ.choices.map((c, idx) => (
                <button
                  key={`p1-${idx}`}
                  type="button"
                  disabled={flashLocked}
                  className="duel2p-flash-btn p1"
                  onClick={() => handleFlashPick('p1', idx)}
                >
                  <kbd>{['A', 'S', 'D'][idx]}</kbd>
                  <span>{c}</span>
                </button>
              ))}
            </div>

            <div className="duel2p-flash-col p2">
              <div className="duel2p-flash-col-head">
                {p2Label} {opponent === '2p' ? '(กด J / K / L)' : '(บอทกำลังคิด...)'}
              </div>
              {currentFlashQ.choices.map((c, idx) => (
                <button
                  key={`p2-${idx}`}
                  type="button"
                  disabled={flashLocked || opponent !== '2p'}
                  className="duel2p-flash-btn p2"
                  onClick={() => handleFlashPick('p2', idx)}
                >
                  <kbd>{['J', 'K', 'L'][idx]}</kbd>
                  <span>{c}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* INSTANT REMATCH OVERLAY */}
      {phase === 'gameover' && (
        <div className="duel2p-gameover">
          <Trophy size={42} className="duel2p-trophy" />
          <h2>
            {winner === 'draw'
              ? 'เสมอกันสุดมันส์!'
              : `🏆 ${winner === 'p1' ? p1Label : p2Label} ชนะ!`}
          </h2>
          <p className="duel2p-final-score">
            {p1Label} <strong>{scores[0]}</strong> — <strong>{scores[1]}</strong> {p2Label}
          </p>
          <div className="duel2p-gameover-actions">
            <button type="button" className="duel2p-rematch-btn" onClick={() => startMatch()}>
              <RotateCcw size={18} /> ดวลอีกตา! (Space)
            </button>
            <button type="button" className="duel2p-switch-btn" onClick={() => setPhase('lobby')}>
              เปลี่ยนสนามดวล
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
