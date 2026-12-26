import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ArrowLeft, Play, RotateCcw, Trophy, Volume2, VolumeX, Zap } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import { fireConfetti, isSfxMuted, playWinSound, setSfxMuted } from '../../utils/celebrate';
import './TunnelRush3DGame.css';

type Phase = 'ready' | 'playing' | 'gameover';

interface ObstacleItem {
  group: THREE.Group;
  z: number;
  kind: 'wall' | 'ring';
  angle: number;
  spin: number;
  arcSpan: number; // radians covered by solid barrier
  passed: boolean;
}

const TUNNEL_RADIUS = 3.6;
const SHIP_RADIUS = 2.65;
const RING_COUNT = 22;
const RING_SPACING = 5.5;

let trAudio: AudioContext | null = null;
const trTone = (freq: number, dur = 0.08, type: OscillatorType = 'triangle', vol = 0.13) => {
  if (isSfxMuted()) return;
  try {
    if (!trAudio) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      trAudio = new Ctor();
    }
    if (trAudio.state === 'suspended') void trAudio.resume();
    const t = trAudio.currentTime;
    const osc = trAudio.createOscillator();
    const g = trAudio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(trAudio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* ignore */
  }
};

const normAngle = (a: number) => {
  let x = a % (Math.PI * 2);
  if (x < -Math.PI) x += Math.PI * 2;
  if (x > Math.PI) x -= Math.PI * 2;
  return x;
};

export default function TunnelRush3DGame() {
  const recordGame = useGameProgress('tunnel-rush-3d', 'Tunnel Rush 3D: ทะยานอุโมงค์ไซเบอร์', {
    recordOnce: false,
  });

  const mountRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => readGameRecord('kj_tunnel3d_best'));
  const [speedLv, setSpeedLv] = useState(1);
  const [streak, setStreak] = useState(0);
  const [muted, setMuted] = useState(isSfxMuted());
  const [webglError, setWebglError] = useState(false);

  const phaseRef = useRef<Phase>('ready');
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const restartSignalRef = useRef<(() => void) | null>(null);

  const startRun = useCallback(() => {
    phaseRef.current = 'playing';
    setPhase('playing');
    setScore(0);
    setSpeedLv(1);
    setStreak(0);
    trTone(620, 0.1, 'triangle', 0.14);
    restartSignalRef.current?.();
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        keysRef.current.right = true;
      } else if (e.code === 'Space' && phaseRef.current !== 'playing') {
        e.preventDefault();
        startRun();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [startRun]);

  // Three.js + Blender 5.2 GLB scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      queueMicrotask(() => setWebglError(true));
      return;
    }

    const width = container.clientWidth || 860;
    const height = container.clientHeight || 480;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050918');
    scene.fog = new THREE.FogExp2('#050918', 0.015);

    const camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 140);
    camera.position.set(0, 0.4, 5.2);

    // Studio Neon Lighting
    scene.add(new THREE.AmbientLight('#8ab4f8', 0.85));
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.6);
    keyLight.position.set(3, 5, 6);
    scene.add(keyLight);
    const neonPoint = new THREE.PointLight('#22d3ee', 4, 24);
    neonPoint.position.set(0, 0, 2);
    scene.add(neonPoint);

    // Infinite neon octagon tunnel segments
    const tunnelGroup = new THREE.Group();
    scene.add(tunnelGroup);
    const tunnelSegments: THREE.Mesh[] = [];
    const segGeo = new THREE.CylinderGeometry(TUNNEL_RADIUS, TUNNEL_RADIUS, RING_SPACING, 8, 1, true);
    segGeo.rotateX(Math.PI / 2);

    const palette = ['#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
    for (let i = 0; i < RING_COUNT; i += 1) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#0b142c',
        emissive: palette[i % palette.length],
        emissiveIntensity: 0.28,
        side: THREE.BackSide,
        wireframe: i % 2 === 0,
        roughness: 0.3,
        metalness: 0.6,
      });
      const mesh = new THREE.Mesh(segGeo, mat);
      mesh.position.z = -i * RING_SPACING;
      tunnelGroup.add(mesh);
      tunnelSegments.push(mesh);
    }

    // Player Ship Pivot + Blender 5.2 GLB Model (`tunnel_ship.glb`)
    const shipOrbit = new THREE.Group();
    scene.add(shipOrbit);
    const shipAnchor = new THREE.Group();
    shipAnchor.position.set(0, -SHIP_RADIUS, 0);
    shipOrbit.add(shipAnchor);

    // Procedural fallback jet while GLB loads
    const fallbackShip = new THREE.Group();
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.95, 8),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: '#22d3ee', emissiveIntensity: 0.4, metalness: 0.4, roughness: 0.2 }),
    );
    nose.rotation.x = -Math.PI / 2;
    const wings = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.08, 0.42),
      new THREE.MeshStandardMaterial({ color: '#0284c7', emissive: '#38bdf8', emissiveIntensity: 0.5 }),
    );
    wings.position.z = 0.2;
    fallbackShip.add(nose, wings);
    shipAnchor.add(fallbackShip);

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      '/models/games/tunnel_ship.glb',
      (gltf) => {
        fallbackShip.visible = false;
        const model = gltf.scene;
        model.scale.setScalar(0.56);
        shipAnchor.add(model);
      },
      undefined,
      () => { /* keep procedural fallback */ },
    );

    // Load Blender 5.2 tunnel_ring.glb template for bonus gates
    let ringTemplate: THREE.Object3D | null = null;
    gltfLoader.load(
      '/models/games/tunnel_ring.glb',
      (gltf) => {
        ringTemplate = gltf.scene;
      },
      undefined,
      () => {},
    );

    // Obstacles pool
    const obstacles: ObstacleItem[] = [];
    const obsContainer = new THREE.Group();
    scene.add(obsContainer);

    const clearObstacles = () => {
      while (obsContainer.children.length > 0) {
        obsContainer.remove(obsContainer.children[0]);
      }
      obstacles.length = 0;
    };

    const spawnObstacle = (zPos: number, level: number) => {
      const group = new THREE.Group();
      const isBonusRing = Math.random() < 0.22;
      const startAngle = Math.random() * Math.PI * 2;
      const spin = (Math.random() < 0.5 ? 1 : -1) * (0.25 + Math.min(1.1, level * 0.12));

      if (isBonusRing) {
        // Bonus glowing ring target positioned along tunnel wall
        const orbHolder = new THREE.Group();
        const rMesh = ringTemplate
          ? ringTemplate.clone()
          : new THREE.Mesh(
              new THREE.TorusGeometry(0.52, 0.1, 8, 16),
              new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#facc15', emissiveIntensity: 1.6 }),
            );
        rMesh.scale.setScalar(ringTemplate ? 0.52 : 1);
        orbHolder.add(rMesh);
        orbHolder.position.set(
          Math.sin(startAngle) * SHIP_RADIUS,
          -Math.cos(startAngle) * SHIP_RADIUS,
          0,
        );
        group.add(orbHolder);
        group.position.z = zPos;
        obsContainer.add(group);
        obstacles.push({
          group,
          z: zPos,
          kind: 'ring',
          angle: startAngle,
          spin: spin * 0.4,
          arcSpan: 0.48,
          passed: false,
        });
        return;
      }

      // Red/Orange neon wall barrier blocking part of the tunnel cross-section
      const wallSpan = level >= 3 ? Math.PI * 0.85 : Math.PI * 0.72;
      const barGeo = new THREE.BoxGeometry(TUNNEL_RADIUS * 1.62, 0.95, 0.52);
      const barMat = new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#e11d48',
        emissiveIntensity: 0.95,
        roughness: 0.2,
        metalness: 0.5,
      });
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(0, -1.65, 0);
      group.add(bar);
      group.rotation.z = startAngle;
      group.position.z = zPos;
      obsContainer.add(group);
      obstacles.push({
        group,
        z: zPos,
        kind: 'wall',
        angle: startAngle,
        spin,
        arcSpan: wallSpan,
        passed: false,
      });
    };

    let playerAngle = 0;
    let shipRoll = 0;
    let distance = 0;
    let bonusPts = 0;
    let currentStreak = 0;
    let speed = 22;
    let nextSpawnZ = -26;
    let lastReportScore = -1;

    const resetWorld = () => {
      clearObstacles();
      playerAngle = 0;
      shipRoll = 0;
      distance = 0;
      bonusPts = 0;
      currentStreak = 0;
      speed = 22;
      nextSpawnZ = -26;
      lastReportScore = -1;
      for (let i = 0; i < 8; i += 1) {
        spawnObstacle(-26 - i * 15, 1);
      }
      nextSpawnZ = -26 - 8 * 15;
    };
    resetWorld();
    restartSignalRef.current = resetWorld;

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 860;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const isPlaying = phaseRef.current === 'playing';
      const moveSpeed = isPlaying ? speed : 8;

      // Scroll tunnel segments infinitely
      for (const seg of tunnelSegments) {
        seg.position.z += moveSpeed * dt;
        seg.rotation.z += dt * 0.14;
        if (seg.position.z > RING_SPACING) {
          seg.position.z -= RING_COUNT * RING_SPACING;
        }
      }

      if (isPlaying) {
        const steer = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        playerAngle += steer * 3.1 * dt;
        shipRoll += (steer * -0.45 - shipRoll) * Math.min(1, dt * 12);
        shipOrbit.rotation.z = playerAngle;
        shipAnchor.rotation.z = shipRoll;
        camera.rotation.z = playerAngle * 0.35;

        distance += speed * dt;
        const lv = 1 + Math.floor(distance / 220);
        speed = Math.min(48, 22 + (lv - 1) * 3.6);

        const totalScore = Math.floor(distance / 4) + bonusPts;
        if (totalScore !== lastReportScore) {
          lastReportScore = totalScore;
          setScore(totalScore);
          setSpeedLv(lv);
        }

        // Move & check obstacles
        for (let i = obstacles.length - 1; i >= 0; i -= 1) {
          const ob = obstacles[i];
          ob.z += speed * dt;
          ob.group.position.z = ob.z;
          ob.angle += ob.spin * dt;
          if (ob.kind === 'wall') {
            ob.group.rotation.z = ob.angle;
          } else {
            ob.group.rotation.z = ob.angle;
          }

          // Collision check around ship plane (z ≈ 0)
          if (!ob.passed && ob.z > -0.7 && ob.z < 0.7) {
            const diff = Math.abs(normAngle(playerAngle - ob.angle));
            if (ob.kind === 'ring') {
              if (diff < 0.65) {
                ob.passed = true;
                obsContainer.remove(ob.group);
                obstacles.splice(i, 1);
                currentStreak += 1;
                bonusPts += 25 + currentStreak * 5;
                setStreak(currentStreak);
                trTone(880 + currentStreak * 40, 0.1, 'triangle', 0.14);
                continue;
              }
            } else if (diff < ob.arcSpan * 0.5) {
              // Crashed!
              phaseRef.current = 'gameover';
              setPhase('gameover');
              trTone(140, 0.26, 'sawtooth', 0.18);
              const finalScore = Math.floor(distance / 4) + bonusPts;
              setScore(finalScore);
              setBestScore((prev) => {
                if (finalScore > prev) {
                  writeGameRecord('kj_tunnel3d_best', finalScore);
                  playWinSound();
                  fireConfetti();
                  return finalScore;
                }
                return prev;
              });
              if (finalScore > 0) {
                void recordGame(Math.min(100, Math.max(25, Math.round(finalScore / 5))), undefined, 100);
              }
              break;
            }
          }

          if (ob.z > 6) {
            obsContainer.remove(ob.group);
            obstacles.splice(i, 1);
            spawnObstacle(nextSpawnZ + distance * 0 + -105, lv);
          }
        }
      } else {
        shipOrbit.rotation.z += dt * 0.55;
        camera.rotation.z *= 0.94;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, [recordGame]);

  return (
    <div className="tr3d-shell">
      <div className="tr3d-topbar">
        <Link to="/games" className="tr3d-back">
          <ArrowLeft size={16} /> คลังเกม
        </Link>
        <div className="tr3d-title">
          <span className="tr3d-tag">🚀 3D BLENDER · TUNNEL RUSH</span>
          <h1>Tunnel Rush 3D</h1>
        </div>
        <div className="tr3d-stats">
          <span><Trophy size={15} /> {score}</span>
          <span><Zap size={15} /> Lv.{speedLv}</span>
          <span>⭐ สูงสุด {bestScore}</span>
          <button
            type="button"
            className="tr3d-mute"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setSfxMuted(next);
            }}
            aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      <div className="tr3d-stage">
        {webglError ? (
          <div className="tr3d-fallback">
            <p>เบราว์เซอร์นี้ยังไม่เปิด WebGL 3D — ลองเปิดด้วย Chrome/Edge บนเครื่องคอมพิวเตอร์</p>
          </div>
        ) : (
          <div ref={mountRef} className="tr3d-canvas-host" />
        )}

        {streak > 0 && phase === 'playing' && (
          <div className="tr3d-streak">⚡ ลอดวงแหวน x{streak}</div>
        )}

        {/* Touch steering overlays (Left / Right half screen) */}
        {phase === 'playing' && (
          <div className="tr3d-touch-zones">
            <button
              type="button"
              aria-label="หมุนซ้าย"
              onPointerDown={() => { keysRef.current.left = true; }}
              onPointerUp={() => { keysRef.current.left = false; }}
              onPointerLeave={() => { keysRef.current.left = false; }}
            >
              ◀
            </button>
            <button
              type="button"
              aria-label="หมุนขวา"
              onPointerDown={() => { keysRef.current.right = true; }}
              onPointerUp={() => { keysRef.current.right = false; }}
              onPointerLeave={() => { keysRef.current.right = false; }}
            >
              ▶
            </button>
          </div>
        )}

        {phase !== 'playing' && (
          <div className="tr3d-overlay">
            <img
              src="/images/games/blender/tunnel_ship_sprite.png"
              alt="ยานไซเบอร์ 3D"
              className="tr3d-overlay-ship"
            />
            {phase === 'gameover' ? (
              <>
                <h2>💥 ชนกำแพงไซเบอร์!</h2>
                <p className="tr3d-score-big">คะแนน <strong>{score}</strong> (สถิติสูงสุด {bestScore})</p>
                <button type="button" className="tr3d-play-btn" onClick={startRun}>
                  <RotateCcw size={18} /> ซิ่งอีกรอบ! (Space)
                </button>
              </>
            ) : (
              <>
                <h2>ทะยานอุโมงค์ไซเบอร์ 3D</h2>
                <p>กด <strong>← / →</strong> หรือ <strong>A / D</strong> หมุนหลบกำแพงสีแดง ลอดวงแหวนทองเก็บโบนัส!</p>
                <button type="button" className="tr3d-play-btn" onClick={startRun}>
                  <Play size={18} fill="currentColor" /> ทะยานเลย! (Space)
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
