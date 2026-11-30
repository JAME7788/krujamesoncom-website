import React, { useCallback, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGameProgress } from '../../hooks/useGameProgress';
import GameLearnCard from '../../components/GameLearnCard';
import { ageTierFromClassroom, type AgeTier } from '../../data/gameLessons';
import {
  BLOCK_LEVELS,
  PICTURE_LEVELS,
  PYTHON_LEVELS,
  type CodeLevel,
  type PictureLevel,
  type SceneShape,
} from '../../data/logicPuzzleLevels';
import { findSpotHit } from '../../utils/logicPuzzles';
import { sfxCorrect, sfxWrong } from '../../utils/gameSounds';
import { LevelDots, LogicGameHeader, Stars, TierTabs } from './LogicGameParts';
import './GameStyles.css';
import './LogicPuzzleGames.css';

const GAME_TITLE = 'นักสืบจับผิด';
const HEARTS = 3;
const VIEW_W = 400;
const VIEW_H = 300;

const starsForMistakes = (mistakes: number) => (mistakes === 0 ? 3 : mistakes === 1 ? 2 : 1);

const renderShape = (shape: SceneShape) => {
  switch (shape.kind) {
    case 'rect':
      return <rect key={shape.id} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.rx} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.stroke ? 3 : 0} />;
    case 'circle':
      return <circle key={shape.id} cx={shape.cx} cy={shape.cy} r={shape.r} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.stroke ? 3 : 0} />;
    case 'ellipse':
      return <ellipse key={shape.id} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.stroke ? 3 : 0} />;
    case 'line':
      return <line key={shape.id} x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} stroke={shape.stroke} strokeWidth={shape.width} strokeLinecap="round" />;
    case 'poly':
      return <polygon key={shape.id} points={shape.points} fill={shape.fill} />;
    default:
      return null;
  }
};

/** ภาพขวา = ภาพซ้ายที่ถูกแก้ตามจุดต่างทุกจุด */
const buildChangedScene = (level: PictureLevel): SceneShape[] => {
  const hidden = new Set(level.diffs.flatMap((diff) => diff.hide || []));
  const patches = new Map<string, Record<string, string | number>>();
  level.diffs.forEach((diff) => diff.patch?.forEach((p) => patches.set(p.id, { ...patches.get(p.id), ...p.changes })));
  const base = level.shapes
    .filter((shape) => !hidden.has(shape.id))
    .map((shape) => (patches.has(shape.id) ? ({ ...shape, ...patches.get(shape.id) } as SceneShape) : shape));
  return [...base, ...level.diffs.flatMap((diff) => diff.add || [])];
};

interface BoardProps {
  onDone: (stars: number) => void;
  onNext: (() => void) | null;
}

const useHearts = () => {
  const [mistakes, setMistakes] = useState(0);
  return { mistakes, hearts: Math.max(0, HEARTS - mistakes), miss: () => setMistakes((m) => m + 1) };
};

const ResultPanel: React.FC<{ stars: number; lesson: string; onNext: (() => void) | null }> = ({ stars, lesson, onNext }) => (
  <>
    <Stars value={stars} />
    <p>{lesson}</p>
    {onNext && (
      <div className="lp-actions">
        <button type="button" className="lp-btn primary" onClick={onNext}>ด่านถัดไป</button>
      </div>
    )}
  </>
);

const PictureBoard: React.FC<BoardProps & { level: PictureLevel; onRetry: () => void }> = ({ level, onDone, onNext, onRetry }) => {
  const changed = useMemo(() => buildChangedScene(level), [level]);
  const [found, setFound] = useState<Set<string>>(new Set());
  const [miss, setMiss] = useState<{ x: number; y: number } | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const { mistakes, hearts, miss: addMistake } = useHearts();
  const done = stars !== null;
  const out = hearts === 0 && !done;

  const handleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (done || out) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * VIEW_W;
    const y = ((event.clientY - box.top) / box.height) * VIEW_H;
    const hit = findSpotHit(level.diffs, found, x, y);
    if (!hit) {
      sfxWrong();
      addMistake();
      setMiss({ x, y });
      window.setTimeout(() => setMiss(null), 600);
      return;
    }
    sfxCorrect();
    const next = new Set(found).add(hit.id);
    setFound(next);
    if (next.size === level.diffs.length) {
      const earned = starsForMistakes(mistakes);
      setStars(earned);
      onDone(earned);
    }
  };

  const picture = (shapes: SceneShape[], label: string) => (
    <div>
      <p className="lp-picture-label">{label}</p>
      <div className="lp-picture">
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} onClick={handleClick} role="img" aria-label={`${level.title} ${label}`}>
          {shapes.map(renderShape)}
          {level.diffs.filter((d) => found.has(d.id)).map((d) => (
            <circle key={`f-${d.id}`} cx={d.x} cy={d.y} r={d.r} fill="none" stroke="#16a34a" strokeWidth={5} />
          ))}
          {miss && (
            <text x={miss.x} y={miss.y + 10} textAnchor="middle" fontSize={34} fontWeight={900} fill="#dc2626">×</text>
          )}
        </svg>
      </div>
    </div>
  );

  return (
    <div className="lp-layout">
      <div className="lp-panel">
        <p className="lp-goal">{level.title}: หาจุดที่ต่างกัน {level.diffs.length} จุด แตะที่ภาพไหนก็ได้</p>
        <div className="lp-pictures">
          {picture(level.shapes, 'ภาพต้นฉบับ')}
          {picture(changed, 'ภาพที่ถูกแก้')}
        </div>
      </div>
      <aside className="lp-panel" aria-live="polite">
        <h3>พบแล้ว {found.size}/{level.diffs.length} จุด</h3>
        <div className="lp-hearts" aria-label={`เหลือโอกาส ${hearts} ครั้ง`}>{'❤️'.repeat(hearts)}{'🤍'.repeat(HEARTS - hearts)}</div>
        <ul className="lp-list">
          {level.diffs.filter((d) => found.has(d.id)).map((d) => <li key={d.id}>{d.label}</li>)}
        </ul>
        {done && (
          <ResultPanel
            stars={stars ?? 0}
            lesson="การเปรียบเทียบสองสิ่งทีละส่วน (ขนาด สี จำนวน ตำแหน่ง) เป็นวิธีแก้ปัญหาที่ใช้ได้จริง เช่น ตรวจงานกับตัวอย่าง หรือหาว่าอะไรหายไป"
            onNext={onNext}
          />
        )}
        {out && (
          <div className="lp-feedback bad">
            โอกาสหมดแล้ว ลองดูทีละส่วนของภาพจากซ้ายไปขวา แล้วเริ่มใหม่
            <div className="lp-actions"><button type="button" className="lp-btn" onClick={onRetry}><RotateCcw size={16} /> เริ่มด่านนี้ใหม่</button></div>
          </div>
        )}
      </aside>
    </div>
  );
};

const lineKind = (text: string, index: number) => {
  if (index === 0 && text.startsWith('เมื่อ')) return 'event';
  if (/^(ทำซ้ำ|ถ้า|รอ)/.test(text)) return 'control';
  if (/^(เดิน|หมุน|ไปที่|เปลี่ยน x|เด้งกลับ)/.test(text)) return 'motion';
  return '';
};

const CodeBoard: React.FC<BoardProps & { level: CodeLevel; onRetry: () => void }> = ({ level, onDone, onNext, onRetry }) => {
  const [found, setFound] = useState<Set<number>>(new Set());
  const [missLine, setMissLine] = useState<number | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const { mistakes, hearts, miss: addMistake } = useHearts();
  const done = stars !== null;
  const out = hearts === 0 && !done;
  const diffByLine = new Map(level.diffs.map((d) => [d.line, d]));
  const buggyLines = level.correct.map((line, i) => ({ ...line, text: diffByLine.get(i)?.buggy ?? line.text }));
  const isBlocks = level.language === 'blocks';

  const clickLine = (i: number) => {
    if (done || out || found.has(i)) return;
    if (!diffByLine.has(i)) {
      sfxWrong();
      addMistake();
      setMissLine(i);
      window.setTimeout(() => setMissLine(null), 600);
      return;
    }
    sfxCorrect();
    const next = new Set(found).add(i);
    setFound(next);
    if (next.size === level.diffs.length) {
      const earned = starsForMistakes(mistakes);
      setStars(earned);
      onDone(earned);
    }
  };

  const column = (lines: typeof level.correct, clickable: boolean) => (
    <div className={`lp-code ${isBlocks ? 'blocks' : 'python'} ${clickable ? 'clickable' : ''}`}>
      {lines.map((line, i) => {
        const className = [
          'lp-code-line',
          isBlocks ? lineKind(line.text, i) : '',
          clickable && found.has(i) ? 'found' : '',
          clickable && missLine === i ? 'miss' : '',
        ].join(' ');
        const style = { ['--indent' as string]: line.indent ?? 0 };
        return clickable ? (
          <button key={i} type="button" className={className} style={style} onClick={() => clickLine(i)}>{line.text}</button>
        ) : (
          <div key={i} className={className} style={style}>{line.text}</div>
        );
      })}
    </div>
  );

  return (
    <div className="lp-layout">
      <div className="lp-panel">
        <p className="lp-goal">โจทย์: {level.goal}</p>
        <div className="lp-code-pair">
          <div>
            <p className="lp-picture-label">โปรแกรมที่ทำงานถูกต้อง</p>
            {column(level.correct, false)}
          </div>
          <div>
            <p className="lp-picture-label">โปรแกรมของเพื่อน (มีบั๊ก {level.diffs.length} จุด) แตะบรรทัดที่ผิด</p>
            {column(buggyLines, true)}
          </div>
        </div>
      </div>
      <aside className="lp-panel" aria-live="polite">
        <h3>พบบั๊ก {found.size}/{level.diffs.length} จุด</h3>
        <div className="lp-hearts" aria-label={`เหลือโอกาส ${hearts} ครั้ง`}>{'❤️'.repeat(hearts)}{'🤍'.repeat(HEARTS - hearts)}</div>
        <ul className="lp-list">
          {level.diffs.filter((d) => found.has(d.line)).map((d) => <li key={d.line}>{d.explain}</li>)}
        </ul>
        {done && (
          <ResultPanel
            stars={stars ?? 0}
            lesson="เทียบโปรแกรมที่ถูกกับโปรแกรมที่ผิดทีละบรรทัด แล้วอธิบายว่าบรรทัดนั้นทำให้ผลลัพธ์เปลี่ยนอย่างไร นี่คือการดีบัก (Debug)"
            onNext={onNext}
          />
        )}
        {out && (
          <div className="lp-feedback bad">
            โอกาสหมดแล้ว ลองอ่านโจทย์อีกครั้ง แล้วไล่ดูว่าแต่ละบรรทัดทำอะไร
            <div className="lp-actions"><button type="button" className="lp-btn" onClick={onRetry}><RotateCcw size={16} /> เริ่มด่านนี้ใหม่</button></div>
          </div>
        )}
      </aside>
    </div>
  );
};

const SpotDiffGame: React.FC = () => {
  const { user } = useAuth();
  const [tier, setTier] = useState<AgeTier>(() => ageTierFromClassroom(user?.classroom));
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [results, setResults] = useState<Record<string, number>>({});
  const recordGame = useGameProgress('spot-diff', GAME_TITLE);
  const levelIds = tier === 'lower'
    ? PICTURE_LEVELS.map((l) => l.id)
    : (tier === 'upper' ? BLOCK_LEVELS : PYTHON_LEVELS).map((l) => l.id);
  const levelId = levelIds[index];
  const doneIndexes = new Set(levelIds.map((id, i) => (results[`${tier}:${id}`] ? i : -1)).filter((i) => i >= 0));
  const totalStars = levelIds.reduce((sum, id) => sum + (results[`${tier}:${id}`] || 0), 0);

  const handleDone = useCallback((stars: number) => {
    const key = `${tier}:${levelId}`;
    const next = { ...results, [key]: Math.max(results[key] || 0, stars) };
    setResults(next);
    const tierStars = levelIds.map((id) => next[`${tier}:${id}`] || 0);
    if (tierStars.every((value) => value > 0)) {
      void recordGame(tierStars.reduce((sum, value) => sum + value, 0), `tier-${tier}`, levelIds.length * 3);
    }
  }, [levelId, levelIds, recordGame, results, tier]);

  const onNext = index < levelIds.length - 1 ? () => setIndex(index + 1) : null;
  const onRetry = () => setAttempt(attempt + 1);
  const boardKey = `${tier}-${levelId}-${attempt}`;

  return (
    <div className="game-page lp-game">
      <LogicGameHeader
        title={`🔍 ${GAME_TITLE}`}
        subtitle={tier === 'lower' ? 'เปรียบเทียบภาพสองภาพ หาจุดที่ต่างกัน' : 'เปรียบเทียบโปรแกรมที่ถูกกับโปรแกรมที่มีบั๊ก แล้วอธิบายผลที่เปลี่ยนไป'}
      />
      <div className="lp-toolbar">
        <TierTabs tier={tier} onChange={(next) => { setTier(next); setIndex(0); }} />
        <LevelDots total={levelIds.length} current={index} done={doneIndexes} label="ด่านที่" />
        <div className="lp-actions" style={{ marginTop: 0 }}>
          <button type="button" className="lp-btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>ด่านก่อนหน้า</button>
          <button type="button" className="lp-btn" disabled={index === levelIds.length - 1} onClick={() => setIndex(index + 1)}>ข้ามไปด่านถัดไป</button>
        </div>
      </div>
      {doneIndexes.size === levelIds.length && (
        <div className="lp-feedback good" role="status" style={{ marginBottom: 12 }}>
          ผ่านครบทุกด่านของระดับนี้ ได้ {totalStars} จาก {levelIds.length * 3} ดาว
        </div>
      )}
      {tier === 'lower' ? (
        <PictureBoard key={boardKey} level={PICTURE_LEVELS[index]} onDone={handleDone} onNext={onNext} onRetry={onRetry} />
      ) : (
        <CodeBoard
          key={boardKey}
          level={(tier === 'upper' ? BLOCK_LEVELS : PYTHON_LEVELS)[index]}
          onDone={handleDone}
          onNext={onNext}
          onRetry={onRetry}
        />
      )}
      <div style={{ marginTop: 16 }}>
        <GameLearnCard gameKey="spot-diff" />
      </div>
    </div>
  );
};

export default SpotDiffGame;
