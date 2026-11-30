import React, { useCallback, useState } from 'react';
import { RotateCcw, Undo2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useGameProgress } from '../../hooks/useGameProgress';
import GameLearnCard from '../../components/GameLearnCard';
import { ageTierFromClassroom, type AgeTier } from '../../data/gameLessons';
import { POUR_COLORS, POUR_LEVELS, type PourLevel } from '../../data/logicPuzzleLevels';
import {
  canPour,
  isPourSolved,
  isTubeDone,
  parsePourTubes,
  pour,
  pourStars,
  type PourTube,
} from '../../utils/logicPuzzles';
import { sfxCorrect, sfxWrong } from '../../utils/gameSounds';
import { LevelDots, LogicGameHeader, Stars, TierTabs } from './LogicGameParts';
import './GameStyles.css';
import './LogicPuzzleGames.css';

const GAME_TITLE = 'วางแผนเทสี';
const LETTERS = 'ABCDEFGHIJ';

interface Step {
  from: number;
  to: number;
  color: string;
}

const PourBoard: React.FC<{
  level: PourLevel;
  onSolved: (stars: number) => void;
  onNext: (() => void) | null;
}> = ({ level, onSolved, onNext }) => {
  const [tubes, setTubes] = useState<PourTube[]>(() => parsePourTubes(level.tubes));
  const [history, setHistory] = useState<PourTube[][]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [shake, setShake] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const solved = stars !== null;

  const reject = (index: number, text: string) => {
    sfxWrong();
    setShake(index);
    setMessage({ tone: 'bad', text });
    window.setTimeout(() => setShake(null), 320);
  };

  const clickTube = (index: number) => {
    if (solved) return;
    if (selected === null) {
      if (!tubes[index].length) {
        reject(index, `หลอด ${LETTERS[index]} ว่างอยู่ เลือกหลอดที่มีสีก่อน แล้วค่อยเลือกหลอดปลายทาง`);
        return;
      }
      setSelected(index);
      setMessage({ tone: 'info', text: `เลือกหลอด ${LETTERS[index]} แล้ว ต่อไปเลือกหลอดที่จะเทลงไป` });
      return;
    }
    if (selected === index) {
      setSelected(null);
      setMessage(null);
      return;
    }
    if (!canPour(tubes, selected, index, level.capacity)) {
      const target = tubes[index];
      reject(index, target.length >= level.capacity
        ? `หลอด ${LETTERS[index]} เต็มแล้ว เทเพิ่มไม่ได้`
        : `เทได้เฉพาะสีที่ตรงกับสีบนสุดของหลอด ${LETTERS[index]} หรือเทลงหลอดว่าง`);
      setSelected(null);
      return;
    }
    const source = tubes[selected];
    const color = source[source.length - 1];
    const next = pour(tubes, selected, index, level.capacity);
    const nextSteps = [...steps, { from: selected, to: index, color }];
    setHistory([...history, tubes]);
    setTubes(next);
    setSteps(nextSteps);
    setSelected(null);
    if (isPourSolved(next, level.capacity)) {
      const earned = pourStars(nextSteps.length, level.par);
      setStars(earned);
      setMessage({ tone: 'good', text: `เรียงสีสำเร็จใน ${nextSteps.length} ครั้ง (น้อยที่สุดที่ทำได้คือ ${level.par} ครั้ง)` });
      sfxCorrect();
      onSolved(earned);
    } else {
      setMessage(null);
    }
  };

  const undo = () => {
    if (!history.length || solved) return;
    setTubes(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setSteps(steps.slice(0, -1));
    setSelected(null);
    setMessage({ tone: 'info', text: 'ย้อนกลับ 1 ขั้น เหมือนแก้บั๊กโดยถอยกลับไปจุดที่ยังถูกอยู่' });
  };

  const restart = () => {
    setTubes(parsePourTubes(level.tubes));
    setHistory([]);
    setSteps([]);
    setSelected(null);
    setMessage(null);
  };

  return (
    <div className="lp-layout">
      <div className="lp-panel">
        <p className="lp-goal">จัดให้แต่ละหลอดเหลือสีเดียว ยิ่งใช้จำนวนครั้งน้อยยิ่งได้ดาวมาก</p>
        <div className="lp-tubes" style={{ ['--lp-cap' as string]: level.capacity }}>
          {tubes.map((tube, i) => (
            <button
              key={i}
              type="button"
              className={[
                'lp-tube',
                selected === i ? 'selected' : '',
                isTubeDone(tube, level.capacity) ? 'done' : '',
                shake === i ? 'shake' : '',
              ].join(' ')}
              onClick={() => clickTube(i)}
              aria-pressed={selected === i}
              aria-label={`หลอด ${LETTERS[i]}: ${tube.length ? tube.map((c) => POUR_COLORS[c].name).join(' ') : 'ว่าง'} (จากก้นขึ้นบน)`}
            >
              {tube.map((color, j) => (
                <span key={j} className="lp-seg" style={{ background: POUR_COLORS[color].fill }}>
                  {POUR_COLORS[color].mark}
                </span>
              ))}
              <span className="lp-tube-label">{LETTERS[i]}</span>
            </button>
          ))}
        </div>
        <div className="lp-actions" style={{ marginTop: 36 }}>
          <button type="button" className="lp-btn" onClick={undo} disabled={!history.length || solved}>
            <Undo2 size={18} /> ย้อนกลับ 1 ขั้น
          </button>
          <button type="button" className="lp-btn" onClick={restart} disabled={!steps.length || solved}>
            <RotateCcw size={18} /> เริ่มด่านใหม่
          </button>
        </div>
        {message && <div className={`lp-feedback ${message.tone}`} role="status">{message.text}</div>}
      </div>

      <aside className="lp-panel">
        <h3>อัลกอริทึมของฉัน ({steps.length} ขั้น)</h3>
        {solved && <Stars value={stars ?? 0} />}
        {steps.length ? (
          <ol className="lp-list lp-steps">
            {steps.map((step, i) => (
              <li key={i}>เทจาก {LETTERS[step.from]} ไป {LETTERS[step.to]} (สี{POUR_COLORS[step.color].name})</li>
            ))}
          </ol>
        ) : (
          <p>ทุกครั้งที่เท ระบบจะจดเป็นขั้นตอน เมื่อเสร็จจะได้ “อัลกอริทึม” ของตัวเองไว้เปรียบเทียบกับเพื่อน</p>
        )}
        {solved ? (
          <>
            <p>
              {steps.length <= level.par
                ? 'ใช้จำนวนครั้งน้อยที่สุดแล้ว วางแผนได้ยอดเยี่ยม'
                : `ยังลดได้อีก ${steps.length - level.par} ครั้ง ลองคิดว่าขั้นไหนไม่จำเป็น แล้วเล่นใหม่`}
            </p>
            {onNext && (
              <div className="lp-actions">
                <button type="button" className="lp-btn primary" onClick={onNext}>ด่านถัดไป</button>
              </div>
            )}
          </>
        ) : (
          <div className="lp-feedback info">เคล็ดลับ: หลอดว่างใช้พักสีไว้ชั่วคราว คิดล่วงหน้าก่อนเทว่าหลอดไหนควรเป็นสีอะไร</div>
        )}
      </aside>
    </div>
  );
};

const PourSortGame: React.FC = () => {
  const { user } = useAuth();
  const [tier, setTier] = useState<AgeTier>(() => ageTierFromClassroom(user?.classroom));
  const [index, setIndex] = useState(0);
  const [round, setRound] = useState(0);
  const [results, setResults] = useState<Record<string, number>>({});
  const recordGame = useGameProgress('pour-sort', GAME_TITLE);
  const levels = POUR_LEVELS[tier];
  const level = levels[index];
  const doneIndexes = new Set(levels.map((l, i) => (results[`${tier}:${l.id}`] ? i : -1)).filter((i) => i >= 0));
  const totalStars = levels.reduce((sum, l) => sum + (results[`${tier}:${l.id}`] || 0), 0);

  const handleSolved = useCallback((stars: number) => {
    const key = `${tier}:${level.id}`;
    const next = { ...results, [key]: Math.max(results[key] || 0, stars) };
    setResults(next);
    const tierStars = levels.map((l) => next[`${tier}:${l.id}`] || 0);
    if (tierStars.every((value) => value > 0)) {
      void recordGame(tierStars.reduce((sum, value) => sum + value, 0), `tier-${tier}`, levels.length * 3);
    }
  }, [level.id, levels, recordGame, results, tier]);

  return (
    <div className="game-page lp-game">
      <LogicGameHeader title={`🧪 ${GAME_TITLE}`} subtitle="วางแผนขั้นตอนก่อนลงมือ นับจำนวนขั้น และย้อนแก้เมื่อพลาด" />
      <div className="lp-toolbar">
        <TierTabs tier={tier} onChange={(next) => { setTier(next); setIndex(0); }} />
        <LevelDots total={levels.length} current={index} done={doneIndexes} label="ด่านที่" />
        <div className="lp-actions" style={{ marginTop: 0 }}>
          <button type="button" className="lp-btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>ด่านก่อนหน้า</button>
          <button type="button" className="lp-btn" disabled={index === levels.length - 1} onClick={() => setIndex(index + 1)}>ข้ามไปด่านถัดไป</button>
        </div>
      </div>
      {doneIndexes.size === levels.length && (
        <div className="lp-feedback good" role="status" style={{ marginBottom: 12 }}>
          ผ่านครบทุกด่านของระดับนี้ ได้ {totalStars} จาก {levels.length * 3} ดาว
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
      <PourBoard
        key={`${tier}-${level.id}-${round}`}
        level={level}
        onSolved={handleSolved}
        onNext={index < levels.length - 1 ? () => setIndex(index + 1) : null}
      />
      <div style={{ marginTop: 16 }}>
        <GameLearnCard gameKey="pour-sort" />
      </div>
    </div>
  );
};

export default PourSortGame;
