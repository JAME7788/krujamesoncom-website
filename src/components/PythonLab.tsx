/* eslint-disable react-refresh/only-export-components */
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  Lightbulb,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
} from 'lucide-react';
import { PY_CHALLENGES } from '../data/pythonChallenges';
import type { PyChallenge } from '../data/pythonChallenges';
import { useAuth } from '../context/AuthContext';
import { awardBonus } from '../services/progressService';
import { isScoreEligibleUser } from '../services/userAccessService';
import { useToast } from './Toast';

// Blockly workspace — โหลดแบบ lazy (bundle หนัก โหลดเฉพาะตอนเปิดโหมดบล็อก)
const BlocklyPython = React.lazy(() => import('./BlocklyPython'));

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.24.1/full/';
const PYODIDE_SCRIPT_URL = `${PYODIDE_INDEX_URL}pyodide.js`;
export const PYTHON_EXECUTION_TIMEOUT_MS = 5000;
const PYODIDE_INIT_TIMEOUT_MS = 30000;

/** สร้างซอร์สโค้ด Web Worker สำหรับรัน Pyodide แยกจาก UI thread พร้อมแยก globals ใหม่ทุกรอบ */
export const buildPyodideWorkerSource = (): string => `
let pyodide = null;
let loadingPromise = null;

async function ensurePyodide() {
  if (pyodide) return pyodide;
  if (!loadingPromise) {
    loadingPromise = (async () => {
      importScripts(${JSON.stringify(PYODIDE_SCRIPT_URL)});
      pyodide = await self.loadPyodide({ indexURL: ${JSON.stringify(PYODIDE_INDEX_URL)} });
      return pyodide;
    })();
  }
  return loadingPromise;
}

self.onmessage = async (event) => {
  const { id, type, code } = event.data || {};
  if (type === 'init') {
    try {
      await ensurePyodide();
      self.postMessage({ id, type: 'ready' });
    } catch (err) {
      loadingPromise = null;
      self.postMessage({
        id,
        type: 'init-error',
        error: err && err.message ? err.message : String(err),
      });
    }
    return;
  }

  if (type === 'run') {
    const logs = [];
    try {
      const py = await ensurePyodide();
      py.setStdout({ batched: (s) => logs.push(s) });
      py.setStderr({ batched: (s) => logs.push('⚠️ ' + s) });
      // แยก namespace ใหม่ทุกครั้ง ไม่ให้ print=5 หรือตัวแปรจากโจทย์เก่าทำโจทย์ถัดไปพัง
      py.globals.set('__kj_user_code__', String(code || ''));
      try {
        await py.runPythonAsync('exec(__kj_user_code__, {})');
      } finally {
        py.globals.delete('__kj_user_code__');
      }
      self.postMessage({ id, type: 'result', logs });
    } catch (err) {
      self.postMessage({
        id,
        type: 'error',
        logs,
        error: err && err.message ? err.message : String(err),
      });
    }
  }
};
`;

const solvedKey = (ownerId: string) => `krujames_py_solved_${ownerId}`;
const loadSolved = (ownerId: string): string[] => {
  try { return JSON.parse(localStorage.getItem(solvedKey(ownerId)) || '[]'); } catch { return []; }
};
const markSolved = (ownerId: string, id: string): string[] => {
  const next = [...new Set([...loadSolved(ownerId), id])];
  try {
    localStorage.setItem(solvedKey(ownerId), JSON.stringify(next));
  } catch { /* ignore */ }
  return next;
};

const normalize = (s: string) =>
  s.replace(/\r/g, '').split('\n').map((l) => l.trimEnd()).join('\n').trim();

const CHALLENGE_LEVELS: PyChallenge['level'][] = ['ง่าย', 'ปานกลาง', 'ท้าทาย'];

interface PythonLabProps {
  onChallengeSolved?: (solvedCount: number, challengeId: string) => void;
}

type WorkerMessage =
  | { id: number; type: 'ready' }
  | { id: number; type: 'init-error'; error: string }
  | { id: number; type: 'result'; logs: string[] }
  | { id: number; type: 'error'; logs: string[]; error: string };

const PythonLab: React.FC<PythonLabProps> = ({ onChallengeSolved }) => {
  const { user, partner } = useAuth();
  const toast = useToast();
  const ownerId = user?.id || 'guest';
  const [challenge, setChallenge] = useState<PyChallenge>(PY_CHALLENGES[0]);
  const [code, setCode] = useState<string>(PY_CHALLENGES[0].starter);
  const [blocklyCode, setBlocklyCode] = useState<string>('');
  const [blocklyResetKey, setBlocklyResetKey] = useState(0);
  const [mode, setMode] = useState<'editor' | 'blocks'>('editor');
  const [output, setOutput] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'pass' | 'fail'>('idle');
  const [running, setRunning] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [pyReady, setPyReady] = useState(false);
  const [pyLoading, setPyLoading] = useState(false);
  const [pyLoadError, setPyLoadError] = useState<string | null>(null);
  const [solvedOwnerId, setSolvedOwnerId] = useState(ownerId);
  const [solved, setSolved] = useState<string[]>(() => loadSolved(ownerId));
  const taRef = useRef<HTMLTextAreaElement>(null);

  // โหลดรายการโจทย์ที่แก้แล้วใหม่เมื่อเปลี่ยนบัญชีนักเรียนบนเครื่องเดียวกัน
  if (solvedOwnerId !== ownerId) {
    setSolvedOwnerId(ownerId);
    setSolved(loadSolved(ownerId));
  }

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const loadingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeRunCleanupRef = useRef<((reason: string) => void) | null>(null);

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setPyReady(false);
  }, []);

  // โหลด Pyodide ใน Web Worker (มี bounded retry ชัดเจน ไม่วนลูปยิง <script> เมื่อออฟไลน์)
  const initWorker = useCallback(async () => {
    if (loadingRef.current) return;
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
      setPyLoadError('เบราว์เซอร์นี้ไม่รองรับ Web Worker สำหรับรัน Python อย่างปลอดภัย');
      setOutput(['❌ เบราว์เซอร์นี้ไม่รองรับ Web Worker สำหรับรัน Python']);
      return;
    }

    loadingRef.current = true;
    setPyLoading(true);
    setPyLoadError(null);
    setPyReady(false);
    setOutput(['🐍 กำลังโหลด Python ในโหมดปลอดภัย (ครั้งแรกใช้เวลาสักครู่)...']);

    terminateWorker();

    let worker: Worker;
    try {
      const blob = new Blob([buildPyodideWorkerSource()], { type: 'text/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      workerRef.current = worker;
    } catch (err) {
      loadingRef.current = false;
      setPyLoading(false);
      const msg = err instanceof Error ? err.message : String(err);
      setPyLoadError(msg);
      setOutput([`❌ สร้างตัวรัน Python ไม่สำเร็จ: ${msg}`]);
      return;
    }

    const reqId = ++requestIdRef.current;

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (ok: boolean, errorText?: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(initTimer);
        worker.removeEventListener('message', handleMsg);
        worker.removeEventListener('error', handleErr);
        loadingRef.current = false;
        if (!mountedRef.current) {
          resolve();
          return;
        }
        setPyLoading(false);
        if (ok) {
          setPyReady(true);
          setPyLoadError(null);
          setOutput(['✅ Python พร้อมใช้งาน! กด "รัน" ได้เลย']);
        } else {
          terminateWorker();
          const msg = errorText || 'ไม่สามารถเชื่อมต่อคลัง Python ได้ กรุณาตรวจอินเทอร์เน็ตแล้วกดลองใหม่';
          setPyLoadError(msg);
          setOutput([`❌ โหลด Python ไม่สำเร็จ: ${msg}`]);
        }
        resolve();
      };

      const handleMsg = (event: MessageEvent<WorkerMessage>) => {
        const msg = event.data;
        if (!msg || msg.id !== reqId) return;
        if (msg.type === 'ready') finish(true);
        else if (msg.type === 'init-error') finish(false, msg.error);
      };

      const handleErr = (event: ErrorEvent) => {
        finish(false, event.message || 'โหลดสคริปต์ Python ไม่สำเร็จ');
      };

      const initTimer = window.setTimeout(() => {
        finish(false, 'หมดเวลารอโหลด Python (อาจไม่มีอินเทอร์เน็ตหรือเครือข่ายช้า)');
      }, PYODIDE_INIT_TIMEOUT_MS);

      worker.addEventListener('message', handleMsg);
      worker.addEventListener('error', handleErr);
      worker.postMessage({ id: reqId, type: 'init' });
    });
  }, [terminateWorker]);

  // โหลดครั้งเดียวตอน mount — ไม่ผูก dep กับ state ที่เปลี่ยนตอน fail (ป้องกัน infinite loop)
  useEffect(() => {
    mountedRef.current = true;
    const t = window.setTimeout(() => {
      void initWorker();
    }, 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(t);
      activeRunCleanupRef.current = null;
      terminateWorker();
    };
  }, [initWorker, terminateWorker]);

  const pickChallenge = (id: string) => {
    const c = PY_CHALLENGES.find((x) => x.id === id) || PY_CHALLENGES[0];
    setChallenge(c);
    setCode(c.starter);
    setBlocklyCode('');
    setBlocklyResetKey((k) => k + 1);
    setOutput([]);
    setStatus('idle');
    setShowHint(false);
    if (c.mode === 'text') setMode('editor');
  };

  const resetCurrentChallenge = () => {
    setCode(challenge.starter);
    setBlocklyCode('');
    setBlocklyResetKey((k) => k + 1);
    setStatus('idle');
    setOutput([]);
  };

  const stopExecution = () => {
    if (activeRunCleanupRef.current) {
      activeRunCleanupRef.current('⏹️ หยุดการทำงานของโปรแกรมแล้ว — แก้ไขโค้ดแล้วกดรันใหม่ได้เลย');
    }
  };

  // แหล่งโค้ดที่จะรัน — โหมดบล็อกใช้โค้ดที่ Blockly สร้าง
  const activeCode = mode === 'blocks' ? blocklyCode : code;

  const run = async () => {
    if (!pyReady || !workerRef.current) {
      toast.show(pyLoadError ? 'กรุณากด "ลองโหลด Python ใหม่" ก่อนรัน' : 'Python ยังโหลดไม่เสร็จ รอสักครู่', 'info');
      return;
    }
    if (mode === 'blocks' && !blocklyCode.trim()) {
      toast.show('ลากบล็อกมาต่อกันก่อนนะ', 'info');
      return;
    }

    const worker = workerRef.current;
    const reqId = ++requestIdRef.current;
    setRunning(true);
    setStatus('idle');

    const runResult = await new Promise<{ kind: 'result'; logs: string[] } | { kind: 'error'; logs: string[]; error: string } | { kind: 'aborted'; reason: string }>((resolve) => {
      let settled = false;
      const done = (res: { kind: 'result'; logs: string[] } | { kind: 'error'; logs: string[]; error: string } | { kind: 'aborted'; reason: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(execTimer);
        activeRunCleanupRef.current = null;
        worker.removeEventListener('message', handleMsg);
        worker.removeEventListener('error', handleErr);
        resolve(res);
      };

      const abortRun = (reason: string) => {
        terminateWorker();
        done({ kind: 'aborted', reason });
      };

      activeRunCleanupRef.current = abortRun;

      const handleMsg = (event: MessageEvent<WorkerMessage>) => {
        const msg = event.data;
        if (!msg || msg.id !== reqId) return;
        if (msg.type === 'result') {
          done({ kind: 'result', logs: msg.logs });
        } else if (msg.type === 'error') {
          done({ kind: 'error', logs: msg.logs, error: msg.error });
        }
      };

      const handleErr = (event: ErrorEvent) => {
        done({ kind: 'error', logs: [], error: event.message || 'เกิดข้อผิดพลาดระหว่างรันโค้ด' });
      };

      const execTimer = window.setTimeout(() => {
        abortRun(
          `⏱️ โค้ดทำงานเกิน ${PYTHON_EXECUTION_TIMEOUT_MS / 1000} วินาที (อาจติดลูปไม่รู้จบ เช่น while True) — ระบบหยุดให้เพื่อป้องกันหน้าเว็บค้าง`,
        );
      }, PYTHON_EXECUTION_TIMEOUT_MS);

      worker.addEventListener('message', handleMsg);
      worker.addEventListener('error', handleErr);
      worker.postMessage({ id: reqId, type: 'run', code: activeCode });
    });

    if (!mountedRef.current) return;
    setRunning(false);

    if (runResult.kind === 'aborted') {
      setOutput([runResult.reason, '🔄 กำลังเตรียมตัวรัน Python ใหม่ให้อัตโนมัติ...']);
      setStatus('fail');
      toast.show('หยุดโค้ดที่ทำงานนานเกินไปให้แล้ว', 'info');
      void initWorker();
      return;
    }

    if (runResult.kind === 'error') {
      const lastLine = runResult.error.trim().split('\n').slice(-3).join('\n');
      setOutput([...runResult.logs, '❌ เกิดข้อผิดพลาด (Error):', lastLine]);
      setStatus('fail');
      return;
    }

    const logs = runResult.logs;
    const got = normalize(logs.join('\n'));
    const want = normalize(challenge.expectedOutput);
    setOutput(logs.length ? logs : ['(ไม่มีผลลัพธ์ — ลองใช้ print())']);

    if (got === want) {
      setStatus('pass');
      if (!solved.includes(challenge.id)) {
        const nextSolved = markSolved(ownerId, challenge.id);
        setSolved(nextSolved);
        onChallengeSolved?.(nextSolved.length, challenge.id);

        const scoringUsers = [
          ...(user && isScoreEligibleUser(user) ? [user] : []),
          ...(partner && user && partner.id !== user.id && isScoreEligibleUser(partner) ? [partner] : []),
        ];

        if (scoringUsers.length > 0) {
          scoringUsers.forEach((student) => {
            if (student.id !== ownerId) markSolved(student.id, challenge.id);
            void awardBonus(student.id, {
              emoji: '🐍',
              reason: `แก้โจทย์ Python: ${challenge.title}`,
              xp: challenge.xp,
            });
          });
          toast.show(
            `เยี่ยม! แก้โจทย์สำเร็จ +${challenge.xp} XP${scoringUsers.length > 1 ? ' (ทั้ง 2 คน)' : ''} 🎉`,
            'success',
          );
        } else {
          toast.show('เยี่ยม! คำตอบถูกต้อง 🎉', 'success');
        }
      } else {
        toast.show('ถูกต้อง! (แก้โจทย์นี้ไปแล้ว)', 'success');
      }
    } else {
      setStatus('fail');
    }
  };

  const isSolved = solved.includes(challenge.id);
  const levelColor = challenge.level === 'ง่าย' ? '#22c55e' : challenge.level === 'ปานกลาง' ? '#f59e0b' : '#ef4444';
  const solvedCount = useMemo(() => PY_CHALLENGES.filter((c) => solved.includes(c.id)).length, [solved]);
  const challengeIndex = PY_CHALLENGES.findIndex((item) => item.id === challenge.id);
  const moveChallenge = (offset: number) => {
    const nextIndex = (challengeIndex + offset + PY_CHALLENGES.length) % PY_CHALLENGES.length;
    pickChallenge(PY_CHALLENGES[nextIndex].id);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Challenge picker */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>🐍 Python Lab</strong>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => moveChallenge(-1)}
          aria-label="โจทย์ก่อนหน้า"
          title="โจทย์ก่อนหน้า"
          style={{ width: 34, height: 34, padding: 0, justifyContent: 'center' }}
        >
          <ChevronLeft size={17} />
        </button>
        <select value={challenge.id} onChange={(e) => pickChallenge(e.target.value)}
          aria-label="เลือกโจทย์เขียนโปรแกรม"
          style={{ flex: '1 1 260px', minWidth: 0, padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 8, fontFamily: 'inherit' }}>
          {CHALLENGE_LEVELS.map((level) => {
            const levelChallenges = PY_CHALLENGES.filter((item) => item.level === level);
            return (
              <optgroup key={level} label={`${level} (${levelChallenges.length} ข้อ)`}>
                {levelChallenges.map((item) => (
                  <option key={item.id} value={item.id}>
                    {solved.includes(item.id) ? 'ผ่านแล้ว - ' : ''}{item.title}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => moveChallenge(1)}
          aria-label="โจทย์ถัดไป"
          title="โจทย์ถัดไป"
          style={{ width: 34, height: 34, padding: 0, justifyContent: 'center' }}
        >
          <ChevronRight size={17} />
        </button>
        <span style={{ fontSize: '0.82rem', color: '#6b7280', whiteSpace: 'nowrap' }}>
          ข้อ {challengeIndex + 1}/{PY_CHALLENGES.length} · แก้แล้ว {solvedCount}/{PY_CHALLENGES.length}
        </span>
      </div>

      {/* Problem card */}
      <div className="python-problem-card" style={{ padding: 14, borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe' }}>
        <div className="python-problem-heading" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
          <span className="python-problem-level" style={{ padding: '2px 10px', borderRadius: 999, background: levelColor, color: 'white', fontSize: '0.75rem', fontWeight: 700 }}>
            {challenge.level}
          </span>
          <span className="python-problem-topic" style={{ padding: '2px 8px', borderRadius: 6, background: '#ffffff', color: '#475569', fontSize: '0.75rem', fontWeight: 700 }}>
            {challenge.topic}
          </span>
          <strong className="python-problem-title">{challenge.title}</strong>
          {isSolved && <span className="python-problem-solved" style={{ color: '#16a34a', fontSize: '0.8rem' }}><CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> แก้แล้ว</span>}
        </div>
        <p style={{ margin: '4px 0', fontSize: '0.92rem' }}>📋 {challenge.desc}</p>
        <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>
          ผลลัพธ์ที่ต้องได้: <code style={{ background: '#dbeafe', padding: '1px 6px', borderRadius: 4 }}>{challenge.expectedOutput.replace(/\n/g, ' ⏎ ')}</code>
        </div>
        {showHint && (
          <div style={{ marginTop: 8, padding: 8, background: '#fef3c7', borderRadius: 8, fontSize: '0.85rem' }}>
            💡 {challenge.hint}
          </div>
        )}
      </div>

      {/* Mode toggle */}
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={() => setMode('editor')} className={mode === 'editor' ? 'btn-primary' : 'btn-secondary'} style={{ padding: '6px 14px' }}>
          <FileCode2 size={14} /> Text Editor
        </button>
        <button
          onClick={() => setMode('blocks')}
          disabled={challenge.mode === 'text'}
          title={challenge.mode === 'text' ? 'โจทย์นี้ใช้โหมดพิมพ์โค้ด' : 'เขียนโปรแกรมด้วยบล็อก'}
          className={mode === 'blocks' ? 'btn-primary' : 'btn-secondary'}
          style={{ padding: '6px 14px' }}
        >
          <Blocks size={14} /> โหมดบล็อก
        </button>
        <span style={{ alignSelf: 'center', color: '#64748b', fontSize: '0.78rem' }}>
          {challenge.mode === 'both' ? 'ทำได้ทั้งบล็อกและพิมพ์โค้ด' : 'โจทย์นี้ใช้โหมดพิมพ์โค้ด'}
        </span>
      </div>

      {/* โหมดบล็อก — ลากบล็อกจริง (Blockly) → สร้าง Python อัตโนมัติ (รีเซ็ตอัตโนมัติเมื่อเปลี่ยนโจทย์หรือกดเริ่มใหม่) */}
      {mode === 'blocks' && (
        <>
          <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>
            🧱 ลากบล็อกจากกล่องซ้ายมาต่อกัน — โปรแกรมจะแปลงเป็นโค้ด Python ให้อัตโนมัติด้านล่าง
          </div>
          <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center', color: '#6b7280' }}><Loader2 className="spin" /> กำลังโหลดตัวต่อบล็อก...</div>}>
            <BlocklyPython key={`${challenge.id}-${blocklyResetKey}`} onCode={setBlocklyCode} />
          </Suspense>
          <div>
            <strong style={{ fontSize: '0.82rem', color: '#6b7280' }}>🐍 โค้ด Python ที่ได้จากบล็อก:</strong>
            <pre style={{
              margin: '4px 0 0', padding: 12, background: '#1e293b', color: '#e2e8f0',
              borderRadius: 10, minHeight: 60, maxHeight: 180, overflow: 'auto',
              fontFamily: '"JetBrains Mono", Consolas, monospace', fontSize: '0.85rem', whiteSpace: 'pre-wrap',
            }}>
              {blocklyCode.trim() || <span style={{ color: '#64748b' }}>(ยังไม่มีบล็อก — ลากบล็อกมาต่อกัน)</span>}
            </pre>
          </div>
        </>
      )}

      {/* Text Editor — พิมพ์โค้ดเอง */}
      {mode === 'editor' && (
        <textarea
          ref={taRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          style={{
            width: '100%', minHeight: 220, padding: 14,
            fontFamily: '"JetBrains Mono", Consolas, monospace', fontSize: '0.9rem',
            background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 10,
            resize: 'vertical', boxSizing: 'border-box', lineHeight: 1.6,
          }}
        />
      )}

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => void run()} disabled={running || !pyReady}
          style={{ padding: '8px 20px', background: 'linear-gradient(135deg,#16a34a,#15803d)', color: 'white', border: 0, borderRadius: 8, fontWeight: 700, cursor: running || !pyReady ? 'not-allowed' : 'pointer', opacity: running || !pyReady ? 0.7 : 1, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {running ? <Loader2 size={14} className="spin" /> : pyLoading ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
          {pyLoading ? 'กำลังโหลด Python...' : running ? 'กำลังรัน...' : 'รัน + ตรวจคำตอบ'}
        </button>
        {running && (
          <button
            type="button"
            onClick={stopExecution}
            style={{ padding: '8px 14px', background: '#dc2626', color: 'white', border: 0, borderRadius: 8, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Square size={14} /> หยุดรัน
          </button>
        )}
        {pyLoadError && !pyLoading && (
          <button
            type="button"
            onClick={() => void initWorker()}
            className="btn-secondary"
            style={{ padding: '8px 14px', borderColor: '#f59e0b', color: '#92400e', fontWeight: 700 }}
          >
            <RefreshCw size={14} /> ลองโหลด Python ใหม่
          </button>
        )}
        <button onClick={resetCurrentChallenge} className="btn-secondary" style={{ padding: '8px 14px' }}>
          <RotateCcw size={14} /> เริ่มใหม่
        </button>
        <button onClick={() => setShowHint((s) => !s)} className="btn-secondary" style={{ padding: '8px 14px' }}>
          <Lightbulb size={14} /> {showHint ? 'ซ่อนคำใบ้' : 'คำใบ้'}
        </button>
        <button onClick={() => moveChallenge(1)} className="btn-secondary" style={{ padding: '8px 14px' }}>
          ข้อถัดไป <ChevronRight size={14} />
        </button>
      </div>

      {/* Result banner */}
      {status === 'pass' && (
        <div style={{ padding: 12, borderRadius: 10, background: '#dcfce7', border: '2px solid #22c55e', color: '#166534', fontWeight: 700, textAlign: 'center' }}>
          🎉 ถูกต้อง! ผลลัพธ์ตรงกับที่โจทย์ต้องการ
        </div>
      )}
      {status === 'fail' && (
        <div style={{ padding: 12, borderRadius: 10, background: '#fef3c7', border: '2px solid #f59e0b', color: '#92400e', fontWeight: 600, textAlign: 'center' }}>
          ยังไม่ตรงกับที่โจทย์ต้องการ — ดูผลลัพธ์ด้านล่างแล้วแก้ไขอีกครั้ง (กด "คำใบ้" ได้)
        </div>
      )}

      {/* Output */}
      <div>
        <strong style={{ fontSize: '0.85rem', color: '#6b7280' }}>📤 ผลลัพธ์ / Error:</strong>
        <pre style={{
          margin: '4px 0 0', padding: 12, background: '#0f172a', color: '#86efac',
          borderRadius: 8, minHeight: 60, maxHeight: 220, overflow: 'auto',
          fontFamily: '"JetBrains Mono", Consolas, monospace', fontSize: '0.85rem', whiteSpace: 'pre-wrap',
        }}>
          {output.length === 0 ? <span style={{ color: '#64748b' }}>(ยังไม่มีผลลัพธ์ — กด "รัน + ตรวจคำตอบ")</span> : output.join('\n')}
        </pre>
      </div>
    </div>
  );
};

export default PythonLab;
