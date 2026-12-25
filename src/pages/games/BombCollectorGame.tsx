import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  RotateCcw,
  Play,
  Trophy,
  Shield,
  Zap,
  Snowflake,
  Heart,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { playGameTone } from '../../utils/gameAudio';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import { sfxCoin, sfxWrong, sfxCorrect } from '../../utils/gameSounds';
import { drawBlenderSprite, preloadBlenderSprites } from '../../utils/gameSpriteLoader';
import GameLearnCard from '../../components/GameLearnCard';
import './GameStyles.css';
import './BombCollectorGame.css';

const BOMB_SPRITES = {
  bot: '/images/games/blender/collector_bot.png',
  bomb: '/images/games/blender/cyber_bomb.png',
  core: '/images/games/blender/chip_battery.png',
  gem: '/images/games/blender/chip_gem.png',
  disk: '/images/games/blender/chip_disk.png',
} as const;
preloadBlenderSprites(Object.values(BOMB_SPRITES));

// Logical arena coordinate system
const ARENA_WIDTH = 800;
const ARENA_HEIGHT = 600;
const PLAYER_SIZE = 26;

interface Bomb {
  id: number;
  x: number;
  y: number;
  radius: number;
  totalFuse: number; // ms
  fuseRemaining: number; // ms
  state: 'ticking' | 'exploding' | 'finished';
  explodeElapsed: number; // ms
  explodeDuration: number;
  color: string;
}

interface ChipItem {
  id: number;
  x: number;
  y: number;
  type: 'chip' | 'gem' | 'core';
  points: number;
  label: string;
}

interface PowerUp {
  id: number;
  x: number;
  y: number;
  type: 'shield' | 'speed' | 'freeze' | 'heart';
  icon: string;
  duration: number; // duration on ground
}

interface FloatingText {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  opacity: number;
  scale: number;
}

const BombCollectorGame: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Game state
  const [gameState, setGameState] = useState<'idle' | 'playing' | 'gameover'>('idle');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => readGameRecord('kj_bomb_collector_best'));
  const [lives, setLives] = useState(3);
  const [level, setLevel] = useState(1);
  const [chipsCollected, setChipsCollected] = useState(0);
  const [bombsDodged, setBombsDodged] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);

  // Active buffs
  const [hasShield, setHasShield] = useState(false);
  const [speedBoostTimer, setSpeedBoostTimer] = useState(0);
  const [freezeTimer, setFreezeTimer] = useState(0);

  // Game progress recording hook
  const recordGame = useGameProgress('bomb-collector', 'Bomb Collector Pro');

  // Mutable Game Loop State (stored in ref so HUD state updates never restart the rAF loop)
  const gameLoopRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const runStatsRef = useRef({
    lives: 3,
    score: 0,
    level: 1,
    chips: 0,
    dodged: 0,
    freeze: 0,
    speedBoost: 0,
    shield: false,
    elapsedSec: 0,
  });

  const keysPressed = useRef<{ [key: string]: boolean }>({});
  const playerRef = useRef({
    x: ARENA_WIDTH / 2,
    y: ARENA_HEIGHT / 2,
    vx: 0,
    vy: 0,
    baseSpeed: 5.5,
    iframe: 0, // invulnerability timer in ms
  });

  const bombsRef = useRef<Bomb[]>([]);
  const chipsRef = useRef<ChipItem[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  const floatingTextsRef = useRef<FloatingText[]>([]);
  const bombSpawnTimerRef = useRef<number>(1200);
  const powerUpSpawnTimerRef = useRef<number>(12000);
  const nextEntityId = useRef(1);

  // Singleton Web Audio tones (prevents AudioContext leaks during play)
  const playSfxTone = useCallback((freq: number, duration: number, type: OscillatorType = 'sine') => {
    playGameTone(freq, duration, type, 0.1);
  }, []);

  const playExplosionSound = useCallback(() => {
    playGameTone(140, 0.35, 'sawtooth', 0.16, 30);
  }, []);

  // Spawn random data chip
  const spawnChip = useCallback(() => {
    const margin = 50;
    const x = margin + Math.random() * (ARENA_WIDTH - margin * 2);
    const y = margin + Math.random() * (ARENA_HEIGHT - margin * 2);
    const rand = Math.random();
    let type: 'chip' | 'gem' | 'core' = 'chip';
    let points = 100;
    let label = '💾 Data Chip';

    if (rand > 0.85) {
      type = 'core';
      points = 300;
      label = '🔋 Energy Core';
    } else if (rand > 0.6) {
      type = 'gem';
      points = 200;
      label = '💎 Cyber Gem';
    }

    chipsRef.current.push({
      id: nextEntityId.current++,
      x,
      y,
      type,
      points,
      label,
    });
  }, []);

  // Spawn random bomb
  const spawnBomb = useCallback((lvl: number) => {
    const margin = 70;
    const x = margin + Math.random() * (ARENA_WIDTH - margin * 2);
    const y = margin + Math.random() * (ARENA_HEIGHT - margin * 2);

    // Harder bombs have varied blast radius
    const isMega = Math.random() < 0.2 + lvl * 0.05;
    const radius = isMega ? 100 : 70;
    const fuse = Math.max(900, 1400 - lvl * 60);

    bombsRef.current.push({
      id: nextEntityId.current++,
      x,
      y,
      radius,
      totalFuse: fuse,
      fuseRemaining: fuse,
      state: 'ticking',
      explodeElapsed: 0,
      explodeDuration: 380,
      color: isMega ? '#ef4444' : '#f97316',
    });
  }, []);

  // Spawn powerup
  const spawnPowerUp = useCallback(() => {
    const margin = 60;
    const x = margin + Math.random() * (ARENA_WIDTH - margin * 2);
    const y = margin + Math.random() * (ARENA_HEIGHT - margin * 2);
    const types: ('shield' | 'speed' | 'freeze' | 'heart')[] = ['shield', 'speed', 'freeze'];
    if (runStatsRef.current.lives < 3) types.push('heart');
    const type = types[Math.floor(Math.random() * types.length)];
    const icons: { [k: string]: string } = {
      shield: '🛡️',
      speed: '⚡',
      freeze: '❄️',
      heart: '❤️',
    };

    powerUpsRef.current.push({
      id: nextEntityId.current++,
      x,
      y,
      type,
      icon: icons[type],
      duration: 9000,
    });
  }, []);

  // Add floating text feedback
  const addFloatingText = (text: string, x: number, y: number, color = '#fbbf24') => {
    floatingTextsRef.current.push({
      id: nextEntityId.current++,
      text,
      x,
      y,
      color,
      opacity: 1,
      scale: 1,
    });
  };

  // Start / Reset Game
  const startGame = useCallback(() => {
    keysPressed.current = {};
    runStatsRef.current = {
      lives: 3,
      score: 0,
      level: 1,
      chips: 0,
      dodged: 0,
      freeze: 0,
      speedBoost: 0,
      shield: false,
      elapsedSec: 0,
    };
    playerRef.current = {
      x: ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2,
      vx: 0,
      vy: 0,
      baseSpeed: 5.5,
      iframe: 0,
    };
    bombsRef.current = [];
    chipsRef.current = [];
    powerUpsRef.current = [];
    floatingTextsRef.current = [];

    // Seed initial chips
    for (let i = 0; i < 4; i++) {
      spawnChip();
    }

    setScore(0);
    setLives(3);
    setLevel(1);
    setChipsCollected(0);
    setBombsDodged(0);
    setElapsedTime(0);
    setHasShield(false);
    setSpeedBoostTimer(0);
    setFreezeTimer(0);

    bombSpawnTimerRef.current = 1400;
    powerUpSpawnTimerRef.current = 10000;
    setGameState('playing');
  }, [spawnChip]);

  // Keyboard events
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      keysPressed.current[e.key] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressed.current[e.key] = false;
    };

    const handleBlur = () => {
      keysPressed.current = {};
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // Canvas drawing function (พิกัดตรรกะ 800×600 เดิม แต่วาดคมชัดตามขนาดจอจริง × devicePixelRatio)
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || ARENA_WIDTH;
    const pxW = Math.round(cssW * dpr);
    const pxH = Math.round(pxW * (ARENA_HEIGHT / ARENA_WIDTH));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const k = pxW / ARENA_WIDTH;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const now = performance.now();

    // พื้นห้องแล็บไซเบอร์: ไล่สีจากกลางจอ + กระเบื้องพื้น
    const floor = ctx.createRadialGradient(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, 60, ARENA_WIDTH / 2, ARENA_HEIGHT / 2, ARENA_WIDTH * 0.7);
    floor.addColorStop(0, '#1b2a4a');
    floor.addColorStop(0.6, '#111a30');
    floor.addColorStop(1, '#070b16');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    const tile = 50;
    for (let tx = 0; tx < ARENA_WIDTH; tx += tile) {
      for (let ty = 0; ty < ARENA_HEIGHT; ty += tile) {
        if (((tx + ty) / tile) % 2 === 0) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.035)';
          ctx.fillRect(tx, ty, tile, tile);
        }
      }
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= ARENA_WIDTH; x += tile) { ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_HEIGHT); }
    for (let y = 0; y <= ARENA_HEIGHT; y += tile) { ctx.moveTo(0, y); ctx.lineTo(ARENA_WIDTH, y); }
    ctx.stroke();

    // ไฟมุมห้อง + ขอบสนาม
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
    ctx.lineWidth = 4;
    const c = 34;
    for (const [cx, cy, sx, sy] of [[6, 6, 1, 1], [ARENA_WIDTH - 6, 6, -1, 1], [6, ARENA_HEIGHT - 6, 1, -1], [ARENA_WIDTH - 6, ARENA_HEIGHT - 6, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * c);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * c, cy);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 3, ARENA_WIDTH - 6, ARENA_HEIGHT - 6);

    const drawEmoji = (icon: string, x: number, y: number, size: number) => {
      ctx.font = `${size}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, x, y);
    };
    const shadow = (x: number, y: number, rx: number) => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y, rx, rx * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    // 1. Draw Bombs
    for (const bomb of bombsRef.current) {
      if (bomb.state === 'ticking') {
        const progress = 1 - bomb.fuseRemaining / bomb.totalFuse;
        const pulse = 0.5 + 0.5 * Math.sin(now * (0.006 + progress * 0.02));

        // พื้นที่ระเบิด (ยิ่งใกล้ระเบิดยิ่งแดง)
        const zone = ctx.createRadialGradient(bomb.x, bomb.y, 10, bomb.x, bomb.y, bomb.radius);
        zone.addColorStop(0, `rgba(239, 68, 68, ${0.05 + progress * 0.12})`);
        zone.addColorStop(1, `rgba(239, 68, 68, ${0.18 + progress * 0.22 + pulse * 0.08})`);
        ctx.fillStyle = zone;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, bomb.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = progress > 0.7 ? '#f87171' : 'rgba(248, 113, 113, 0.7)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 7]);
        ctx.lineDashOffset = -now * 0.03;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, bomb.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // วงนับถอยหลัง
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, 30, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = progress > 0.7 ? '#f87171' : '#fbbf24';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - progress), false);
        ctx.stroke();

        // ตัวระเบิด 3D (Blender Cycles PBR) พร้อมขยาย-หดตามจังหวะนับถอยหลัง
        shadow(bomb.x, bomb.y + 20, 18);
        const bombSize = 54 + pulse * 5;
        if (!drawBlenderSprite(ctx, BOMB_SPRITES.bomb, bomb.x, bomb.y - 2, bombSize, bombSize)) {
          const body = ctx.createRadialGradient(bomb.x - 6, bomb.y - 6, 2, bomb.x, bomb.y, 19);
          body.addColorStop(0, '#64748b');
          body.addColorStop(0.5, '#1e293b');
          body.addColorStop(1, '#020617');
          ctx.fillStyle = body;
          ctx.beginPath();
          ctx.arc(bomb.x, bomb.y + 2, 18, 0, Math.PI * 2);
          ctx.fill();
        }

        // ป้ายเวลา
        const secs = `${(bomb.fuseRemaining / 1000).toFixed(1)}s`;
        ctx.font = '800 17px Kanit, "Prompt", sans-serif';
        const tw = ctx.measureText(secs).width + 16;
        ctx.fillStyle = progress > 0.7 ? '#b91c1c' : 'rgba(15, 23, 42, 0.9)';
        ctx.beginPath();
        ctx.roundRect(bomb.x - tw / 2, bomb.y + 38, tw, 24, 12);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(secs, bomb.x, bomb.y + 50);
      } else if (bomb.state === 'exploding') {
        // Explosion shockwave
        const blastRatio = bomb.explodeElapsed / bomb.explodeDuration;
        const currentRadius = bomb.radius * (0.6 + 0.5 * blastRatio);
        const alpha = Math.max(0, 1 - blastRatio);

        const grad = ctx.createRadialGradient(bomb.x, bomb.y, 10, bomb.x, bomb.y, currentRadius);
        grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        grad.addColorStop(0.3, `rgba(251, 191, 36, ${alpha * 0.9})`);
        grad.addColorStop(0.7, `rgba(239, 68, 68, ${alpha * 0.8})`);
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, currentRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(bomb.x, bomb.y, currentRadius * 1.05, 0, Math.PI * 2);
        ctx.stroke();

        drawEmoji('💥', bomb.x, bomb.y, 40 + blastRatio * 18);
      }
    }

    // 2. Draw Collectible Data Chips (ลอยขึ้นลงเบา ๆ)
    for (const chip of chipsRef.current) {
      const bob = Math.sin(now * 0.004 + chip.x) * 3;
      shadow(chip.x, chip.y + 18, 13);
      const glow = ctx.createRadialGradient(chip.x, chip.y + bob, 4, chip.x, chip.y + bob, 26);
      glow.addColorStop(0, 'rgba(125, 211, 252, 0.45)');
      glow.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(chip.x, chip.y + bob, 26, 0, Math.PI * 2);
      ctx.fill();
      const chipSprite = chip.type === 'core'
        ? BOMB_SPRITES.core
        : chip.type === 'gem'
          ? BOMB_SPRITES.gem
          : BOMB_SPRITES.disk;
      if (!drawBlenderSprite(ctx, chipSprite, chip.x, chip.y + bob, 44, 44)) {
        const icon = chip.type === 'core' ? '🔋' : chip.type === 'gem' ? '💎' : '💾';
        drawEmoji(icon, chip.x, chip.y + bob, 30);
      }
    }

    // 3. Draw Power-Ups (กล่องทองหมุนวง)
    for (const pu of powerUpsRef.current) {
      const spin = now * 0.003;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -spin * 10;
      ctx.beginPath();
      ctx.arc(pu.x, pu.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
      ctx.beginPath();
      ctx.arc(pu.x, pu.y, 23, 0, Math.PI * 2);
      ctx.fill();
      drawEmoji(pu.icon, pu.x, pu.y, 30);
    }

    // 4. Draw Player Character
    const p = playerRef.current;
    const isFlashing = p.iframe > 0 && Math.floor(p.iframe / 100) % 2 === 0;

    if (!isFlashing) {
      shadow(p.x, p.y + PLAYER_SIZE * 0.85, PLAYER_SIZE * 0.85);

      // วงแสงใต้ตัวผู้เล่น ให้หาตัวเองเจอง่าย
      const ring = ctx.createRadialGradient(p.x, p.y, PLAYER_SIZE * 0.4, p.x, p.y, PLAYER_SIZE * 1.5);
      ring.addColorStop(0, 'rgba(250, 204, 21, 0.35)');
      ring.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = ring;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PLAYER_SIZE * 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Shield aura
      if (runStatsRef.current.shield) {
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 3;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, PLAYER_SIZE + 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Speed aura
      if (runStatsRef.current.speedBoost > 0) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -now * 0.05;
        ctx.beginPath();
        ctx.arc(p.x, p.y, PLAYER_SIZE + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Player 3D Bot (Blender Cycles PBR)
      if (!drawBlenderSprite(ctx, BOMB_SPRITES.bot, p.x, p.y - 3, 62, 62)) {
        drawEmoji('🤖', p.x, p.y, 42);
      }
    }

    // 5. Draw Floating Texts
    for (const ft of floatingTextsRef.current) {
      ctx.save();
      ctx.font = '800 20px Kanit, "Prompt", sans-serif';
      ctx.textAlign = 'center';
      ctx.globalAlpha = ft.opacity;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }, []);

  // Main Canvas & Game Loop
  useEffect(() => {
    if (gameState !== 'playing') {
      if (gameLoopRef.current) cancelAnimationFrame(gameLoopRef.current);
      return;
    }

    lastTimeRef.current = performance.now();
    let lastDisplayedSec = Math.floor(runStatsRef.current.elapsedSec);
    let lastDisplayedFreeze = Math.ceil(runStatsRef.current.freeze / 1000);
    let lastDisplayedSpeed = Math.ceil(runStatsRef.current.speedBoost / 1000);

    const loop = (timestamp: number) => {
      const dt = Math.max(0, Math.min(timestamp - lastTimeRef.current, 50)); // cap delta
      lastTimeRef.current = timestamp;
      const dtScale = dt / 16.6667;
      const stats = runStatsRef.current;

      stats.elapsedSec += dt / 1000;
      const wholeSec = Math.floor(stats.elapsedSec);
      if (wholeSec !== lastDisplayedSec) {
        lastDisplayedSec = wholeSec;
        setElapsedTime(wholeSec);
      }

      // 1. Update timers (update React state only when displayed integer second changes)
      if (stats.freeze > 0) {
        stats.freeze = Math.max(0, stats.freeze - dt);
      }
      const nextFreezeSec = Math.ceil(stats.freeze / 1000);
      if (nextFreezeSec !== lastDisplayedFreeze) {
        lastDisplayedFreeze = nextFreezeSec;
        setFreezeTimer(nextFreezeSec);
      }
      if (stats.speedBoost > 0) {
        stats.speedBoost = Math.max(0, stats.speedBoost - dt);
      }
      const nextSpeedSec = Math.ceil(stats.speedBoost / 1000);
      if (nextSpeedSec !== lastDisplayedSpeed) {
        lastDisplayedSpeed = nextSpeedSec;
        setSpeedBoostTimer(nextSpeedSec);
      }

      // 2. Update player position (frame-rate independent)
      const keys = keysPressed.current;
      const speedMultiplier = stats.speedBoost > 0 ? 1.55 : 1;
      const moveSpeed = playerRef.current.baseSpeed * speedMultiplier * dtScale;

      let dx = 0;
      let dy = 0;
      if (keys['ArrowUp'] || keys['w'] || keys['W']) dy -= 1;
      if (keys['ArrowDown'] || keys['s'] || keys['S']) dy += 1;
      if (keys['ArrowLeft'] || keys['a'] || keys['A']) dx -= 1;
      if (keys['ArrowRight'] || keys['d'] || keys['D']) dx += 1;

      if (dx !== 0 && dy !== 0) {
        const factor = 1 / Math.SQRT2;
        dx *= factor;
        dy *= factor;
      }

      playerRef.current.x = Math.max(PLAYER_SIZE, Math.min(ARENA_WIDTH - PLAYER_SIZE, playerRef.current.x + dx * moveSpeed));
      playerRef.current.y = Math.max(PLAYER_SIZE, Math.min(ARENA_HEIGHT - PLAYER_SIZE, playerRef.current.y + dy * moveSpeed));

      // Iframe countdown
      if (playerRef.current.iframe > 0) {
        playerRef.current.iframe = Math.max(0, playerRef.current.iframe - dt);
      }

      // 3. Bomb Spawner
      bombSpawnTimerRef.current -= dt;
      if (bombSpawnTimerRef.current <= 0) {
        spawnBomb(stats.level);
        // Scaling bomb frequency
        const nextDelay = Math.max(650, 1600 - stats.level * 80 + Math.random() * 200);
        bombSpawnTimerRef.current = nextDelay;
      }

      // 4. Power-up Spawner
      powerUpSpawnTimerRef.current -= dt;
      if (powerUpSpawnTimerRef.current <= 0) {
        spawnPowerUp();
        powerUpSpawnTimerRef.current = 13000 + Math.random() * 5000;
      }

      // 5. Update Bombs
      const remainingBombs: Bomb[] = [];
      for (const bomb of bombsRef.current) {
        if (bomb.state === 'ticking') {
          if (stats.freeze <= 0) {
            bomb.fuseRemaining -= dt;
          }
          // Ticking sound when close to detonation
          if (bomb.fuseRemaining <= 350 && bomb.fuseRemaining > 0 && Math.random() < 0.1) {
            playSfxTone(880, 0.04, 'triangle');
          }

          if (bomb.fuseRemaining <= 0) {
            // Detonate!
            bomb.state = 'exploding';
            playExplosionSound();

            // Check if player is inside blast radius
            const dist = Math.hypot(playerRef.current.x - bomb.x, playerRef.current.y - bomb.y);
            if (dist <= bomb.radius + PLAYER_SIZE / 2) {
              if (playerRef.current.iframe <= 0) {
                if (stats.shield) {
                  // Shield absorbs damage!
                  stats.shield = false;
                  setHasShield(false);
                  playerRef.current.iframe = 1000;
                  addFloatingText('🛡️ SHIELD BROKEN!', playerRef.current.x, playerRef.current.y - 20, '#38bdf8');
                  sfxWrong();
                } else {
                  // Take damage
                  stats.lives -= 1;
                  setLives(stats.lives);
                  playerRef.current.iframe = 1500;
                  sfxWrong();
                  addFloatingText('💥 HIT! -1 LIFE', playerRef.current.x, playerRef.current.y - 20, '#ef4444');

                  if (stats.lives <= 0) {
                    setGameState('gameover');
                    return;
                  }
                }
              }
            } else {
              // Successfully dodged
              stats.dodged += 1;
              setBombsDodged(stats.dodged);
              stats.score += 25;
              setScore(stats.score);
            }
          }
          remainingBombs.push(bomb);
        } else if (bomb.state === 'exploding') {
          bomb.explodeElapsed += dt;
          if (bomb.explodeElapsed < bomb.explodeDuration) {
            remainingBombs.push(bomb);
          }
        }
      }
      bombsRef.current = remainingBombs;

      // 6. Check Chip Collection
      const remainingChips: ChipItem[] = [];
      for (const chip of chipsRef.current) {
        const dist = Math.hypot(playerRef.current.x - chip.x, playerRef.current.y - chip.y);
        if (dist <= PLAYER_SIZE + 18) {
          // Collected!
          sfxCoin();
          stats.chips += 1;
          setChipsCollected(stats.chips);
          const pts = chip.points;
          stats.score += pts;
          setScore(stats.score);
          addFloatingText(`+${pts}`, chip.x, chip.y - 10, '#fbbf24');

          // Level up every 6 chips
          if (stats.chips % 6 === 0) {
            stats.level += 1;
            setLevel(stats.level);
            sfxCorrect();
            addFloatingText(`LEVEL UP! LV.${stats.level}`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2, '#a855f7');
          }
        } else {
          remainingChips.push(chip);
        }
      }
      chipsRef.current = remainingChips;

      // Respawn chips if low
      while (chipsRef.current.length < 3) {
        spawnChip();
      }

      // 7. Check Power-up Collection
      const remainingPowerUps: PowerUp[] = [];
      for (const pu of powerUpsRef.current) {
        pu.duration -= dt;
        const dist = Math.hypot(playerRef.current.x - pu.x, playerRef.current.y - pu.y);
        if (dist <= PLAYER_SIZE + 20) {
          sfxCorrect();
          if (pu.type === 'shield') {
            stats.shield = true;
            setHasShield(true);
            addFloatingText('🛡️ SHIELD ACQUIRED!', playerRef.current.x, playerRef.current.y - 20, '#38bdf8');
          } else if (pu.type === 'speed') {
            stats.speedBoost = 6000;
            setSpeedBoostTimer(6);
            addFloatingText('⚡ SPEED BOOST!', playerRef.current.x, playerRef.current.y - 20, '#fbbf24');
          } else if (pu.type === 'freeze') {
            stats.freeze = 4000;
            setFreezeTimer(4);
            addFloatingText('❄️ EMP TIME FREEZE!', playerRef.current.x, playerRef.current.y - 20, '#c084fc');
          } else if (pu.type === 'heart') {
            if (stats.lives < 3) {
              stats.lives = Math.min(3, stats.lives + 1);
              setLives(stats.lives);
              addFloatingText('❤️ LIFE RESTORED!', playerRef.current.x, playerRef.current.y - 20, '#f43f5e');
            }
          }
        } else if (pu.duration > 0) {
          remainingPowerUps.push(pu);
        }
      }
      powerUpsRef.current = remainingPowerUps;

      // 8. Update Floating Texts (frame-rate independent)
      const remainingTexts: FloatingText[] = [];
      for (const ft of floatingTextsRef.current) {
        ft.y -= 0.8 * dtScale;
        ft.opacity -= 0.02 * dtScale;
        if (ft.opacity > 0) {
          remainingTexts.push(ft);
        }
      }
      floatingTextsRef.current = remainingTexts;

      // 9. Render Canvas
      renderCanvas();

      gameLoopRef.current = requestAnimationFrame(loop);
    };

    gameLoopRef.current = requestAnimationFrame(loop);

    return () => {
      if (gameLoopRef.current) cancelAnimationFrame(gameLoopRef.current);
    };
  }, [gameState, spawnBomb, spawnChip, spawnPowerUp, playExplosionSound, playSfxTone, renderCanvas]);

  // Handle game over hook registration
  useEffect(() => {
    if (gameState === 'gameover' && score > 0) {
      void recordGame(score);
      const timer = window.setTimeout(() => {
        setHighScore((prev) => {
          if (score > prev) {
            writeGameRecord('kj_bomb_collector_best', score);
            return score;
          }
          return prev;
        });
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [gameState, score, recordGame]);

  // Virtual directional button handlers for mobile
  const handleVirtualDir = (dir: 'up' | 'down' | 'left' | 'right', pressed: boolean) => {
    const keyMap = {
      up: 'ArrowUp',
      down: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
    };
    keysPressed.current[keyMap[dir]] = pressed;
  };

  return (
    <div className="bomb-collector-container">
      {/* Educational Learning Card */}
      <GameLearnCard gameKey="bomb-collector" />

      {/* Header */}
      <div className="bc-header">
        <Link to="/games" className="bc-back-btn">
          <ChevronLeft size={18} />
          <span>เกมทั้งหมด</span>
        </Link>
        <div className="bc-title-wrap">
          <h1 className="bc-title">💣 Bomb Collector Pro</h1>
          <p className="bc-subtitle">เก็บชิปข้อมูล & หลบหลีกโซนระเบิดกลยุทธ์</p>
        </div>
        <div style={{ width: 80 }} />
      </div>

      {/* HUD Bar */}
      <div className="bc-hud">
        <div className="bc-hud-card">
          <span className="bc-hud-label">พลังชีวิต</span>
          <div className="bc-hud-val danger" style={{ display: 'flex', gap: '3px' }}>
            {Array.from({ length: 3 }).map((_, i) => (
              <Heart
                key={i}
                size={18}
                fill={i < lives ? '#ef4444' : 'none'}
                color={i < lives ? '#ef4444' : '#475569'}
              />
            ))}
          </div>
        </div>

        <div className="bc-hud-card">
          <span className="bc-hud-label">คะแนนรวม</span>
          <span className="bc-hud-val gold">{score.toLocaleString()}</span>
        </div>

        <div className="bc-hud-card">
          <span className="bc-hud-label">ระดับความยาก</span>
          <span className="bc-hud-val cyan">Lv. {level}</span>
        </div>

        <div className="bc-hud-card">
          <span className="bc-hud-label">ชิปที่เก็บได้</span>
          <span className="bc-hud-val">{chipsCollected}</span>
        </div>
      </div>

      {/* Arena Canvas Wrapper */}
      <div className="bc-canvas-wrap">
        <canvas
          ref={canvasRef}
          width={ARENA_WIDTH}
          height={ARENA_HEIGHT}
          className="bc-canvas"
        />

        {/* Active Buffs Overlay */}
        <div className="bc-active-buffs">
          {hasShield && (
            <div className="bc-buff-pill shield">
              <Shield size={14} /> โล่ป้องกัน
            </div>
          )}
          {speedBoostTimer > 0 && (
            <div className="bc-buff-pill speed">
              <Zap size={14} /> ความเร็ว x1.5 ({speedBoostTimer}s)
            </div>
          )}
          {freezeTimer > 0 && (
            <div className="bc-buff-pill freeze">
              <Snowflake size={14} /> แช่แข็งระเบิด ({freezeTimer}s)
            </div>
          )}
        </div>

        {/* Start Screen Overlay */}
        {gameState === 'idle' && (
          <div className="bc-overlay">
            <div className="bc-overlay-icon">🤖</div>
            <h2 className="bc-overlay-title start">ภารกิจกู้ข้อมูลความเร็วสูง</h2>
            <p className="bc-overlay-desc">
              เคลื่อนที่เพื่อสะสม 💾 Data Chips และหลบหนีรัศมีระเบิดสีแดง 💣 
              ที่จะระเบิดภายใน 1.2 วินาที! ระวัง ยิ่งเล่น ระเบิดจะยิ่งเยอะและไวขึ้น!
            </p>
            <div className="bc-btn-group">
              <button
                type="button"
                className="bc-btn-primary"
                onClick={startGame}
              >
                <Play size={20} fill="#fff" />
                <span>เริ่มเล่นเกม</span>
              </button>
            </div>
          </div>
        )}

        {/* Game Over Screen Overlay */}
        {gameState === 'gameover' && (
          <div className="bc-overlay">
            <div className="bc-overlay-icon">💥</div>
            <h2 className="bc-overlay-title over">จบภารกิจ (Game Over)</h2>
            <p className="bc-overlay-desc">
              ระบบได้รับความเสียหายจากคลื่นระเบิด! สรุปผลงานการเก็บข้อมูล:
            </p>

            <div className="bc-results-grid">
              <div className="bc-result-item">
                <div className="bc-result-key">คะแนนสุทธิ</div>
                <div className="bc-result-val" style={{ color: '#fbbf24' }}>
                  {score.toLocaleString()}
                </div>
              </div>
              <div className="bc-result-item">
                <div className="bc-result-key">สถิติสูงสุด</div>
                <div className="bc-result-val" style={{ color: '#38bdf8' }}>
                  {Math.max(highScore, score).toLocaleString()}
                </div>
              </div>
              <div className="bc-result-item">
                <div className="bc-result-key">เวลาที่รอด</div>
                <div className="bc-result-val">
                  {Math.floor(elapsedTime)} วินาที
                </div>
              </div>
              <div className="bc-result-item">
                <div className="bc-result-key">ชิปที่กู้ได้</div>
                <div className="bc-result-val">{chipsCollected} ชิ้น</div>
              </div>
              <div className="bc-result-item">
                <div className="bc-result-key">ระเบิดที่รอดมาได้</div>
                <div className="bc-result-val">{bombsDodged} ลูก</div>
              </div>
            </div>

            <div className="bc-btn-group">
              <button
                type="button"
                className="bc-btn-primary"
                onClick={startGame}
              >
                <RotateCcw size={18} />
                <span>เล่นใหม่อีกครั้ง</span>
              </button>
              <Link to="/games" className="bc-btn-secondary">
                <Trophy size={18} />
                <span>เลือกเกมอื่น</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Virtual D-Pad for Mobile */}
      <div className="bc-touch-controls">
        <button
          type="button"
          className="bc-dpad-btn bc-dpad-up"
          onMouseDown={() => handleVirtualDir('up', true)}
          onMouseUp={() => handleVirtualDir('up', false)}
          onMouseLeave={() => handleVirtualDir('up', false)}
          onTouchStart={(e) => { e.preventDefault(); handleVirtualDir('up', true); }}
          onTouchEnd={(e) => { e.preventDefault(); handleVirtualDir('up', false); }}
          onTouchCancel={() => handleVirtualDir('up', false)}
          aria-label="Move Up"
        >
          <ArrowUp size={24} />
        </button>
        <button
          type="button"
          className="bc-dpad-btn bc-dpad-left"
          onMouseDown={() => handleVirtualDir('left', true)}
          onMouseUp={() => handleVirtualDir('left', false)}
          onMouseLeave={() => handleVirtualDir('left', false)}
          onTouchStart={(e) => { e.preventDefault(); handleVirtualDir('left', true); }}
          onTouchEnd={(e) => { e.preventDefault(); handleVirtualDir('left', false); }}
          onTouchCancel={() => handleVirtualDir('left', false)}
          aria-label="Move Left"
        >
          <ArrowLeft size={24} />
        </button>
        <button
          type="button"
          className="bc-dpad-btn bc-dpad-right"
          onMouseDown={() => handleVirtualDir('right', true)}
          onMouseUp={() => handleVirtualDir('right', false)}
          onMouseLeave={() => handleVirtualDir('right', false)}
          onTouchStart={(e) => { e.preventDefault(); handleVirtualDir('right', true); }}
          onTouchEnd={(e) => { e.preventDefault(); handleVirtualDir('right', false); }}
          onTouchCancel={() => handleVirtualDir('right', false)}
          aria-label="Move Right"
        >
          <ArrowRight size={24} />
        </button>
        <button
          type="button"
          className="bc-dpad-btn bc-dpad-down"
          onMouseDown={() => handleVirtualDir('down', true)}
          onMouseUp={() => handleVirtualDir('down', false)}
          onMouseLeave={() => handleVirtualDir('down', false)}
          onTouchStart={(e) => { e.preventDefault(); handleVirtualDir('down', true); }}
          onTouchEnd={(e) => { e.preventDefault(); handleVirtualDir('down', false); }}
          onTouchCancel={() => handleVirtualDir('down', false)}
          aria-label="Move Down"
        >
          <ArrowDown size={24} />
        </button>
      </div>

      {/* Instructions */}
      <div className="bc-instructions">
        <span>คีย์บอร์ด: <kbd className="bc-kbd">W</kbd><kbd className="bc-kbd">A</kbd><kbd className="bc-kbd">S</kbd><kbd className="bc-kbd">D</kbd> หรือ <kbd className="bc-kbd">ปุ่มลูกศร</kbd></span>
        <span>มือถือ: แตะปุ่มลูกศรจำลองบนหน้าจอ</span>
      </div>
    </div>
  );
};

export default BombCollectorGame;
