import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { drawBlenderSprite, preloadBlenderSprites } from '../../utils/gameSpriteLoader';
import { fireConfetti, isSfxMuted, playWinSound, setSfxMuted } from '../../utils/celebrate';
import './HookSwingGame.css';

interface LevelDef {
  name: string;
  startX: number;
  startY: number;
  goalX: number;
  anchors: Array<{ x: number; y: number }>;
  pads: Array<{ x: number; y: number; w: number }>;
  stars: Array<{ x: number; y: number }>;
}

const LEVELS: LevelDef[] = [
  {
    name: 'ด่าน 1 · เหวี่ยงแรกสู่เส้นชัย',
    startX: 110, startY: 220, goalX: 1450,
    anchors: [{ x: 360, y: 120 }, { x: 740, y: 110 }, { x: 1120, y: 120 }],
    pads: [{ x: 540, y: 420, w: 120 }, { x: 960, y: 420, w: 120 }],
    stars: [{ x: 460, y: 230 }, { x: 840, y: 210 }, { x: 1220, y: 200 }],
  },
  {
    name: 'ด่าน 2 · หุบเขากระเด้ง',
    startX: 100, startY: 200, goalX: 1720,
    anchors: [{ x: 350, y: 125 }, { x: 780, y: 100 }, { x: 1180, y: 135 }, { x: 1480, y: 110 }],
    pads: [{ x: 560, y: 425, w: 115 }, { x: 1010, y: 420, w: 115 }, { x: 1330, y: 425, w: 115 }],
    stars: [{ x: 560, y: 250 }, { x: 960, y: 210 }, { x: 1350, y: 220 }],
  },
  {
    name: 'ด่าน 3 · สะพานสลิงไซเบอร์',
    startX: 100, startY: 190, goalX: 1980,
    anchors: [{ x: 340, y: 110 }, { x: 690, y: 145 }, { x: 1040, y: 95 }, { x: 1400, y: 140 }, { x: 1730, y: 105 }],
    pads: [{ x: 860, y: 425, w: 110 }, { x: 1560, y: 425, w: 110 }],
    stars: [{ x: 520, y: 220 }, { x: 1040, y: 245 }, { x: 1570, y: 230 }],
  },
  {
    name: 'ด่าน 4 · จังหวะซูเปอร์สวิง',
    startX: 100, startY: 185, goalX: 2220,
    anchors: [
      { x: 340, y: 115 }, { x: 740, y: 100 }, { x: 1140, y: 150 },
      { x: 1520, y: 95 }, { x: 1920, y: 120 },
    ],
    pads: [{ x: 530, y: 425, w: 105 }, { x: 1320, y: 425, w: 105 }],
    stars: [{ x: 740, y: 260 }, { x: 1320, y: 210 }, { x: 1920, y: 245 }],
  },
  {
    name: 'ด่าน 5 · มหาศึกแกรวิตี้',
    startX: 100, startY: 190, goalX: 2550,
    anchors: [
      { x: 350, y: 110 }, { x: 720, y: 140 }, { x: 1120, y: 95 },
      { x: 1500, y: 145 }, { x: 1880, y: 100 }, { x: 2260, y: 125 },
    ],
    pads: [{ x: 520, y: 430, w: 100 }, { x: 1310, y: 430, w: 100 }, { x: 2070, y: 430, w: 100 }],
    stars: [{ x: 720, y: 265 }, { x: 1500, y: 260 }, { x: 2260, y: 235 }],
  },
];

const CANVAS_W = 860;
const CANVAS_H = 480;
const GRAVITY = 1080;

const BLENDER_URLS = [
  '/images/games/blender/hook_hero.png',
  '/images/games/blender/hook_anchor.png',
  '/images/games/blender/hook_pad.png',
  '/images/games/blender/gold_star_3d.png',
  '/images/games/blender/goal_flag_3d.png',
];

let hookAudio: AudioContext | null = null;
const hookTone = (freq: number, dur = 0.08, type: OscillatorType = 'triangle', vol = 0.13) => {
  if (isSfxMuted()) return;
  try {
    if (!hookAudio) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      hookAudio = new Ctor();
    }
    if (hookAudio.state === 'suspended') void hookAudio.resume();
    const t = hookAudio.currentTime;
    const osc = hookAudio.createOscillator();
    const g = hookAudio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(hookAudio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* ignore */
  }
};

export default function HookSwingGame() {
  const recordGame = useGameProgress('hook-swing', 'Hook Swing: นักเหวี่ยงแกรวิตี้', {
    recordOnce: false,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [levelIdx, setLevelIdx] = useState(0);
  const [starsGot, setStarsGot] = useState(0);
  const [totalStars, setTotalStars] = useState(0);
  const [status, setStatus] = useState<'playing' | 'won' | 'fell'>('playing');
  const [muted, setMuted] = useState(isSfxMuted());

  const holdingRef = useRef(false);
  const resetTriggerRef = useRef(0);
  const [resetTick, setResetTick] = useState(0);

  useEffect(() => {
    preloadBlenderSprites(BLENDER_URLS);
  }, []);

  const restartLevel = useCallback(() => {
    holdingRef.current = false;
    setStatus('playing');
    setStarsGot(0);
    resetTriggerRef.current += 1;
    setResetTick(resetTriggerRef.current);
  }, []);

  const nextLevel = useCallback(() => {
    holdingRef.current = false;
    setLevelIdx((idx) => (idx + 1) % LEVELS.length);
    setStatus('playing');
    setStarsGot(0);
  }, []);

  // Spacebar / mouse hold controls
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (status === 'fell') {
          restartLevel();
        } else if (status === 'won') {
          nextLevel();
        } else {
          holdingRef.current = true;
        }
      } else if (e.code === 'KeyR') {
        restartLevel();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') holdingRef.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [status, restartLevel, nextLevel]);

  // 60fps Pendulum Grapple Physics Engine
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CANVAS_W * dpr;
    canvas.height = CANVAS_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const lvl = LEVELS[levelIdx];
    const hero = { x: lvl.startX, y: lvl.startY, vx: 290, vy: -140, r: 22 };
    let activeAnchor: { x: number; y: number } | null = null;
    let ropeLen = 150;
    let wasHolding = false;
    let camX = 0;
    let localStatus: 'playing' | 'won' | 'fell' = 'playing';
    const collected = lvl.stars.map(() => false);
    const trail: Array<{ x: number; y: number }> = [];
    const particles: Array<{ x: number; y: number; vx: number; vy: number; life: number; col: string }> = [];

    const burst = (x: number, y: number, col: string, count = 14) => {
      for (let i = 0; i < count; i += 1) {
        const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const s = 90 + Math.random() * 190;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, col });
      }
    };

    const findBestAnchor = () => {
      let best: { x: number; y: number } | null = null;
      let bestDist = 420;
      for (const a of lvl.anchors) {
        if (a.x < hero.x - 160) continue;
        const d = Math.hypot(a.x - hero.x, a.y - hero.y);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
      return best;
    };

    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.032, (now - lastTs) / 1000);
      lastTs = now;

      if (localStatus === 'playing') {
        const holding = holdingRef.current;

        // Latch onto nearest anchor on press
        if (holding && !wasHolding) {
          const found = findBestAnchor();
          if (found) {
            activeAnchor = found;
            ropeLen = Math.max(95, Math.min(265, Math.hypot(hero.x - found.x, hero.y - found.y)));
            // Small forward tangential kick to feel buttery smooth like Stickman Hook!
            if (hero.vx < 220) hero.vx += 95;
            hookTone(540, 0.06, 'sine', 0.11);
          }
        } else if (!holding && wasHolding && activeAnchor) {
          // Release boost at upward arc!
          if (hero.vx > 0) hero.vx *= 1.08;
          if (hero.vy < 0) hero.vy *= 1.06;
          activeAnchor = null;
          hookTone(740, 0.06, 'triangle', 0.1);
        }
        wasHolding = holding;

        // Gravity
        hero.vy += GRAVITY * dt;
        hero.x += hero.vx * dt;
        hero.y += hero.vy * dt;

        // Pendulum taut-rope constraint
        if (activeAnchor) {
          const dx = hero.x - activeAnchor.x;
          const dy = hero.y - activeAnchor.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist > ropeLen) {
            const nx = dx / dist;
            const ny = dy / dist;
            hero.x = activeAnchor.x + nx * ropeLen;
            hero.y = activeAnchor.y + ny * ropeLen;
            const radialVel = hero.vx * nx + hero.vy * ny;
            if (radialVel > 0) {
              hero.vx -= radialVel * nx;
              hero.vy -= radialVel * ny;
            }
            // Gentle swing pump so player never stalls mid-air
            const tx = -ny;
            const ty = nx;
            if (tx > 0) {
              hero.vx += tx * 115 * dt;
              hero.vy += ty * 115 * dt;
            }
          }
        }

        // Ceiling soft clamp
        if (hero.y < hero.r + 8) {
          hero.y = hero.r + 8;
          if (hero.vy < 0) hero.vy *= -0.3;
        }

        // Bounce pads
        for (const pad of lvl.pads) {
          if (
            hero.vy > 0
            && hero.x > pad.x - pad.w / 2 - hero.r * 0.5
            && hero.x < pad.x + pad.w / 2 + hero.r * 0.5
            && hero.y + hero.r >= pad.y - 12
            && hero.y - hero.r <= pad.y + 18
          ) {
            hero.y = pad.y - 12 - hero.r;
            hero.vy = -720;
            hero.vx = Math.max(hero.vx, 290);
            activeAnchor = null;
            burst(hero.x, pad.y, '#10b981', 16);
            hookTone(460, 0.12, 'triangle', 0.15);
          }
        }

        // Collect Blender 3D Stars
        lvl.stars.forEach((st, idx) => {
          if (!collected[idx] && Math.hypot(hero.x - st.x, hero.y - st.y) < hero.r + 24) {
            collected[idx] = true;
            const got = collected.filter(Boolean).length;
            setStarsGot(got);
            burst(st.x, st.y, '#facc15', 18);
            hookTone(880 + got * 90, 0.1, 'triangle', 0.15);
          }
        });

        // Goal check!
        if (hero.x >= lvl.goalX) {
          localStatus = 'won';
          setStatus('won');
          const got = collected.filter(Boolean).length;
          setTotalStars((prev) => prev + got);
          burst(lvl.goalX, hero.y, '#facc15', 30);
          playWinSound();
          fireConfetti();
          const scorePct = Math.min(100, 60 + got * 14);
          void recordGame(scorePct, `level-${levelIdx + 1}`, 100);
        }

        // Fell off bottom!
        if (hero.y > CANVAS_H + 70) {
          localStatus = 'fell';
          setStatus('fell');
          hookTone(160, 0.22, 'sawtooth', 0.16);
        }

        trail.push({ x: hero.x, y: hero.y });
        if (trail.length > 18) trail.shift();
      }

      // Smooth camera follow
      const targetCam = Math.max(0, hero.x - CANVAS_W * 0.34);
      camX += (targetCam - camX) * Math.min(1, dt * 8);

      // Update particles
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt * 1.9;
        if (pt.life <= 0) particles.splice(i, 1);
      }

      // RENDER SCENE
      const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
      sky.addColorStop(0, '#09152c');
      sky.addColorStop(0.65, '#12244a');
      sky.addColorStop(1, '#1c1036');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Parallax background grid lines
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      const offset = -(camX * 0.4) % 60;
      for (let x = offset; x < CANVAS_W; x += 60) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, CANVAS_H); ctx.stroke();
      }

      ctx.save();
      ctx.translate(-camX, 0);

      // Finish line pillar & Blender 3D Goal Flag
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(lvl.goalX, 20); ctx.lineTo(lvl.goalX, CANVAS_H); ctx.stroke();
      ctx.setLineDash([]);
      if (!drawBlenderSprite(ctx, '/images/games/blender/goal_flag_3d.png', lvl.goalX + 8, 95, 76, 76)) {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText('🏁', lvl.goalX - 16, 95);
      }

      // Bounce Pads (Blender 3D)
      for (const pad of lvl.pads) {
        if (!drawBlenderSprite(ctx, '/images/games/blender/hook_pad.png', pad.x, pad.y, pad.w + 14, 48)) {
          ctx.fillStyle = '#10b981';
          ctx.fillRect(pad.x - pad.w / 2, pad.y - 10, pad.w, 20);
        }
      }

      // Anchors (Blender 3D + highlight nearest)
      const nearest = findBestAnchor();
      for (const a of lvl.anchors) {
        const isCurrent = activeAnchor === a;
        const isTarget = !activeAnchor && nearest === a;
        if (isCurrent || isTarget) {
          ctx.beginPath();
          ctx.arc(a.x, a.y, isCurrent ? 34 : 28, 0, Math.PI * 2);
          ctx.strokeStyle = isCurrent ? '#22d3ee' : 'rgba(250, 204, 21, 0.55)';
          ctx.lineWidth = isCurrent ? 3.5 : 2;
          ctx.stroke();
        }
        if (!drawBlenderSprite(ctx, '/images/games/blender/hook_anchor.png', a.x, a.y, 44, 44)) {
          ctx.beginPath();
          ctx.arc(a.x, a.y, 14, 0, Math.PI * 2);
          ctx.fillStyle = '#facc15';
          ctx.fill();
        }
      }

      // Stars (Blender 3D)
      lvl.stars.forEach((st, idx) => {
        if (collected[idx]) return;
        const bob = Math.sin(now / 260 + idx) * 5;
        if (!drawBlenderSprite(ctx, '/images/games/blender/gold_star_3d.png', st.x, st.y + bob, 44, 44)) {
          ctx.font = '26px sans-serif';
          ctx.fillText('⭐', st.x - 12, st.y + bob);
        }
      });

      // Glowing Neon Grapple Rope
      if (activeAnchor) {
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 4;
        ctx.shadowColor = '#22d3ee';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(activeAnchor.x, activeAnchor.y);
        ctx.lineTo(hero.x, hero.y);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Speed trail
      trail.forEach((pt, idx) => {
        const alpha = (idx + 1) / trail.length;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, hero.r * alpha * 0.65, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 113, 133, ${alpha * 0.25})`;
        ctx.fill();
      });

      // Hero Orb (Blender 3D)
      if (!drawBlenderSprite(ctx, '/images/games/blender/hook_hero.png', hero.x, hero.y, hero.r * 2.5, hero.r * 2.5)) {
        ctx.beginPath();
        ctx.arc(hero.x, hero.y, hero.r, 0, Math.PI * 2);
        ctx.fillStyle = '#f97316';
        ctx.fill();
      }

      // Particles
      for (const pt of particles) {
        ctx.globalAlpha = Math.max(0, pt.life);
        ctx.fillStyle = pt.col;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      // Bottom Progress Bar
      const pct = Math.max(0, Math.min(1, (hero.x - lvl.startX) / (lvl.goalX - lvl.startX)));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(18, 14, 210, 14);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(18, 14, 210 * pct, 14);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.strokeRect(18, 14, 210, 14);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [levelIdx, resetTick, recordGame]);

  const lvl = LEVELS[levelIdx];

  return (
    <div className="hswing-shell">
      <div className="hswing-topbar">
        <Link to="/games" className="hswing-back"><ArrowLeft size={16} /> คลังเกม</Link>
        <div className="hswing-title">
          <span className="hswing-kicker">⚓ BLENDER 3D · PHYSICS SWING</span>
          <h1>{lvl.name}</h1>
        </div>
        <div className="hswing-stats">
          <span>⭐ {starsGot}/3</span>
          <span><Trophy size={14} /> รวม {totalStars}</span>
          <button type="button" className="hswing-icon" onClick={restartLevel} title="เริ่มด่านใหม่ (R)">
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            className="hswing-icon"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setSfxMuted(next);
            }}
            aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
        </div>
      </div>

      <div className="hswing-stage-wrap">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="hswing-canvas"
          onPointerDown={() => {
            if (status === 'playing') holdingRef.current = true;
          }}
          onPointerUp={() => { holdingRef.current = false; }}
          onPointerLeave={() => { holdingRef.current = false; }}
        />

        <div className="hswing-hint-pill">
          กดค้าง <strong>คลิกซ้าย / Space / แตะจอ</strong> เพื่อเกี่ยวเชือกเหวี่ยง — ปล่อยตอนกำลังพุ่งขึ้น!
        </div>

        {status === 'fell' && (
          <div className="hswing-overlay">
            <h2>💨 หลุดขอบสนาม!</h2>
            <p>กะจังหวะปล่อยเชือกตอนเหวี่ยงเฉียงขึ้นด้านหน้า จะลอยได้ไกลขึ้นเยอะ!</p>
            <button type="button" className="hswing-btn-main" onClick={restartLevel}>
              <RotateCcw size={17} /> เหวี่ยงใหม่ทันที! (Space)
            </button>
          </div>
        )}

        {status === 'won' && (
          <div className="hswing-overlay won">
            <img src="/images/games/blender/goal_flag_3d.png" alt="" className="hswing-win-icon" />
            <h2>🏆 ผ่านด่าน {levelIdx + 1} แล้ว!</h2>
            <p>เก็บดาวได้ {'⭐'.repeat(Math.max(1, starsGot))} ({starsGot}/3 ดวง)</p>
            <div className="hswing-overlay-btns">
              <button type="button" className="hswing-btn-main" onClick={nextLevel}>
                ด่านถัดไป <ChevronRight size={18} />
              </button>
              <button type="button" className="hswing-btn-sec" onClick={restartLevel}>
                <RotateCcw size={15} /> เก็บดาวเพิ่ม
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
