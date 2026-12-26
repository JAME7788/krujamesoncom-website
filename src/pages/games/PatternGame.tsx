import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, RotateCcw, CheckCircle2, XCircle } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { createGameRoundGuard } from '../../utils/gameRoundGuard';
import { readGameRecord, writeGameRecord } from '../../utils/gameRecords';
import GameLearnCard from '../../components/GameLearnCard';
import './GameStyles.css';

interface Pattern {
  sequence: string[];
  options: string[];
  answer: string;
  hint: string;
}

const SESSION_ROUNDS = 15;

function uniqueOptions(answer: string, candidates: string[]): string[] {
  const output = [...new Set([answer, ...candidates.filter((item) => item !== answer)])];
  let offset = 2;
  while (output.length < 4) {
    const fallback = /^\d+$/.test(answer) ? String(Number(answer) + offset) : `${answer}${offset}`;
    if (!output.includes(fallback)) output.push(fallback);
    offset += 1;
  }
  return shuffle(output.slice(0, 4));
}

const generatePattern = (level: number): Pattern => {
  const types = [
    () => {
      // Number sequence: +N
      const start = Math.floor(Math.random() * 10);
      const step = Math.floor(Math.random() * 5) + 1;
      const seq = [start, start + step, start + 2*step, start + 3*step].map(String);
      const correct = String(start + 4*step);
      return {
        sequence: seq,
        options: uniqueOptions(correct, [String(start + 5*step), String(start + 4*step + 1), String(start + 3*step)]),
        answer: correct,
        hint: `เพิ่มทีละ ${step}`,
      };
    },
    () => {
      // Multiplication: ×N
      const start = Math.max(1, Math.floor(Math.random() * 3));
      const mul = Math.floor(Math.random() * 2) + 2;
      const seq = [start, start*mul, start*mul*mul, start*mul*mul*mul].map(String);
      const correct = String(start * Math.pow(mul, 4));
      return {
        sequence: seq,
        options: uniqueOptions(correct, [String(start * Math.pow(mul, 5)), String(start * Math.pow(mul, 4) + 1), String(start * Math.pow(mul, 3))]),
        answer: correct,
        hint: `คูณทีละ ${mul}`,
      };
    },
    () => {
      // Color/emoji pattern: A B A B
      const symbols = [['🔴', '🔵'], ['⭐', '❤️'], ['🐶', '🐱'], ['☀️', '🌙']];
      const pair = symbols[Math.floor(Math.random() * symbols.length)];
      const seq = [pair[0], pair[1], pair[0], pair[1]];
      return {
        sequence: seq,
        options: shuffle([pair[0], pair[1], '🎨', '🎯']),
        answer: pair[0],
        hint: 'สลับไปมา',
      };
    },
    () => {
      // ABBA ABBA
      const symbols = [['🟢', '🔵'], ['🌸', '🌼'], ['🐯', '🦁']];
      const pair = symbols[Math.floor(Math.random() * symbols.length)];
      const seq = [pair[0], pair[1], pair[1], pair[0], pair[0]];
      return {
        sequence: seq,
        options: shuffle([pair[1], pair[0], '🎯', '⭐']),
        answer: pair[1],
        hint: 'ABBA AB?',
      };
    },
    () => {
      // Fibonacci-like
      const seq = ['1', '1', '2', '3', '5'];
      return {
        sequence: seq,
        options: shuffle(['8', '7', '6', '10']),
        answer: '8',
        hint: 'บวก 2 ตัวก่อนหน้า (Fibonacci)',
      };
    },
    () => {
      const start = Math.floor(Math.random() * 8) + 18;
      const step = Math.floor(Math.random() * 4) + 2;
      const seq = [start, start - step, start - 2 * step, start - 3 * step].map(String);
      const correct = String(start - 4 * step);
      return {
        sequence: seq,
        options: uniqueOptions(correct, [String(start - 3 * step), String(start - 5 * step), String(Number(correct) + 1)]),
        answer: correct,
        hint: `ลดลงทีละ ${step}`,
      };
    },
    () => {
      const start = Math.floor(Math.random() * 4) + 1;
      const seq = [start, start + 2, start + 1, start + 3, start + 2].map(String);
      const correct = String(start + 4);
      return {
        sequence: seq,
        options: uniqueOptions(correct, [String(start + 3), String(start + 5), String(start + 2)]),
        answer: correct,
        hint: 'สลับ +2 แล้ว -1',
      };
    },
    () => {
      const base = Math.floor(Math.random() * 3) + 1;
      const seq = [base, base + 1, base + 2, base + 3].map((value) => String(value * value));
      const correct = String((base + 4) * (base + 4));
      return {
        sequence: seq,
        options: uniqueOptions(correct, [String((base + 3) * (base + 4)), String((base + 5) * (base + 5)), String(Number(correct) + 2)]),
        answer: correct,
        hint: 'เป็นกำลังสองของจำนวนที่เรียงต่อกัน',
      };
    },
    () => {
      const symbol = ['⭐', '🔵', '🌱'][Math.floor(Math.random() * 3)];
      return {
        sequence: [symbol, symbol.repeat(2), symbol.repeat(3), symbol.repeat(4)],
        options: shuffle([symbol.repeat(5), symbol.repeat(4), symbol.repeat(6), '🎯']),
        answer: symbol.repeat(5),
        hint: 'เพิ่มสัญลักษณ์ครั้งละ 1 รูป',
      };
    },
    () => {
      const seq = ['2', '3', '5', '8', '12'];
      return {
        sequence: seq,
        options: shuffle(['17', '16', '18', '20']),
        answer: '17',
        hint: 'เพิ่มทีละ 1, 2, 3, 4 และ 5',
      };
    },
    () => {
      // Prime numbers: 2, 3, 5, 7, 11 -> 13
      const seq = ['2', '3', '5', '7', '11'];
      return {
        sequence: seq,
        options: shuffle(['13', '15', '17', '12']),
        answer: '13',
        hint: 'จำนวนเฉพาะ (Prime Number: มีตัวหารแค่ 1 และตัวเอง)',
      };
    },
    () => {
      // Powers of 2: 2, 4, 8, 16, 32 -> 64
      const seq = ['2', '4', '8', '16', '32'];
      return {
        sequence: seq,
        options: shuffle(['64', '48', '128', '36']),
        answer: '64',
        hint: 'เลขยกกำลังสองในคอมพิวเตอร์ (คูณ 2 เพิ่มขึ้นเรื่อยๆ)',
      };
    },
    () => {
      // Triangular numbers: 1, 3, 6, 10, 15 -> 21
      const seq = ['1', '3', '6', '10', '15'];
      return {
        sequence: seq,
        options: shuffle(['21', '20', '25', '18']),
        answer: '21',
        hint: 'จำนวนเชิงสามเหลี่ยม (+2, +3, +4, +5, +6)',
      };
    },
    () => {
      // Alternating operations: +3, *2, +3, *2...
      const seq = ['3', '6', '9', '18', '21'];
      return {
        sequence: seq,
        options: shuffle(['42', '24', '36', '40']),
        answer: '42',
        hint: 'สลับระหว่าง *2 แล้ว +3 (3*2=6, 6+3=9, 9*2=18, 18+3=21, 21*2=42)',
      };
    },
    () => {
      // Binary sequence pattern: 001, 010, 011, 100 -> 101
      const seq = ['001', '010', '011', '100'];
      return {
        sequence: seq,
        options: shuffle(['101', '110', '111', '000']),
        answer: '101',
        hint: 'การนับเลขฐานสอง (1, 2, 3, 4, ต่อไปคือ 5 = 101)',
      };
    },
    () => {
      // Rotational direction arrows
      const seq = ['⬆️', '➡️', '⬇️', '⬅️'];
      return {
        sequence: seq,
        options: shuffle(['⬆️', '↗️', '↘️', '🔄']),
        answer: '⬆️',
        hint: 'หมุนตามเข็มนาฬิกาทีละ 90 องศา ครบหนึ่งรอบกลับมาทิศเดิม',
      };
    },
  ];
  // Higher level → harder patterns
  const availableByLevel = [4, 7, 10, 13, types.length];
  const fnIdx = Math.floor(Math.random() * availableByLevel[Math.min(level, availableByLevel.length - 1)]);
  return types[fnIdx]();
};

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const PatternGame: React.FC = () => {
  const [pattern, setPattern] = useState<Pattern>(() => generatePattern(0));
  const [picked, setPicked] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [level, setLevel] = useState(0);
  const [round, setRound] = useState(1);
  const [done, setDone] = useState(false);
  const [roundGuard] = useState(createGameRoundGuard);
  const [bestStreak, setBestStreak] = useState(() => readGameRecord('kj_pat_best'));
  const recordGame = useGameProgress('pattern', 'หาแพทเทิร์น');

  const next = () => {
    if (done || !showResult || !roundGuard.claim(`next-${round}`)) return;
    if (round >= SESSION_ROUNDS) {
      setDone(true);
      const maximum = Array.from({ length: SESSION_ROUNDS }, (_, index) => 20 + Math.min(4, Math.floor(index / 3)) * 5).reduce((sum, value) => sum + value, 0);
      void recordGame(score, undefined, maximum);
      return;
    }
    const newLevel = Math.min(4, Math.floor(round / 3));
    setLevel(newLevel);
    setPattern(generatePattern(newLevel));
    setPicked(null);
    setShowResult(false);
    setRound((r) => r + 1);
  };

  const restart = () => {
    roundGuard.reset();
    setPattern(generatePattern(0));
    setPicked(null);
    setShowResult(false);
    setScore(0);
    setStreak(0);
    setLevel(0);
    setRound(1);
    setDone(false);
  };

  const submit = (choice: string) => {
    if (done || showResult || !pattern.options.includes(choice) || !roundGuard.claim(`answer-${round}`)) return;
    setPicked(choice);
    setShowResult(true);
    if (choice === pattern.answer) {
      const nextScore = score + 20 + level * 5;
      setScore(nextScore);
      const ns = streak + 1;
      setStreak(ns);
      if (ns > bestStreak) { setBestStreak(ns); writeGameRecord('kj_pat_best', ns); }
    } else {
      setStreak(0);
    }
  };

  const isCorrect = picked === pattern.answer;

  return (
    <div className="game-page">
      <div className="game-topbar">
        <Link to="/games" className="game-back"><ChevronLeft size={18} /> เกมทั้งหมด</Link>
        <h2>
          <img src="/images/games/blender/prop_pattern_prism.png" alt="" className="blender-inline-icon" />
          หาแพทเทิร์น 3D
        </h2>
      </div>

      <div className="game-stats">
        <GameLearnCard gameKey="pattern" />
        <div className="gstat">🏆 คะแนน: <strong>{score}</strong></div>
        <div className="gstat">🔥 ติดต่อกัน: <strong>{streak}</strong></div>
        <div className="gstat">📊 รอบที่: <strong>{Math.min(round, SESSION_ROUNDS)}/{SESSION_ROUNDS}</strong></div>
        <div className="gstat">⚡ ระดับ: <strong>{['ง่าย', 'กลาง', 'กลาง', 'ยาก', 'โหด'][level]}</strong></div>
        <div className="gstat">🎯 ดีที่สุด: <strong>{bestStreak}</strong></div>
      </div>

      <div className="puzzle-card">
        <img
          src="/images/games/blender/prop_pattern_prism.png"
          alt="ปริซึมรูปแบบ 3D"
          className="blender-hero-sprite"
          style={{ width: 72, height: 72, marginBottom: 4 }}
        />
        <h3 style={{ textAlign: 'center', marginBottom: 16 }}>ทายตัวต่อไปในลำดับนี้</h3>

        <div className="pattern-sequence">
          {pattern.sequence.map((s, i) => (
            <div key={i} className="pattern-cell">{s}</div>
          ))}
          <div className="pattern-cell unknown">?</div>
        </div>

        <div className="pattern-options">
          {pattern.options.map((opt) => (
            <button
              key={opt}
              className={`pattern-opt ${picked === opt ? (isCorrect ? 'correct' : 'wrong') : ''} ${showResult && opt === pattern.answer ? 'correct' : ''}`}
              onClick={() => !showResult && submit(opt)}
              disabled={showResult}
            >
              {opt}
            </button>
          ))}
        </div>

        {showResult && (
          <div className={`puzzle-result ${isCorrect ? 'success' : 'fail'}`}>
            {isCorrect ? (
              <><CheckCircle2 size={20} /> ถูกต้อง! +{20 + level * 5} คะแนน • คำใบ้: {pattern.hint}</>
            ) : (
              <><XCircle size={20} /> ผิด — คำตอบคือ <strong>{pattern.answer}</strong> • {pattern.hint}</>
            )}
          </div>
        )}

        <div className="puzzle-actions">
          {done ? (
            <div className="puzzle-result success">
              <CheckCircle2 size={20} /> จบเกมแล้ว ได้ {score} คะแนน จาก {SESSION_ROUNDS} รอบ
              <button className="btn-game-start" type="button" onClick={restart}><RotateCcw size={16} /> เล่นชุดใหม่</button>
            </div>
          ) : showResult ? (
            <button className="btn-game-start" onClick={next}>
              <RotateCcw size={16} /> {round >= SESSION_ROUNDS ? 'ดูผลการเล่น' : 'ข้อต่อไป →'}
            </button>
          ) : (
            <span style={{ color: '#6b7280' }}>เลือกคำตอบที่คิดว่าถูก</span>
          )}
        </div>
      </div>

      <div className="game-tips">
        💡 <strong>Pattern Recognition</strong> = ทักษะการมองหาความสัมพันธ์ — ใช้ในการแก้โจทย์เลข, อัลกอริทึม, AI ทุกแบบ
      </div>
    </div>
  );
};

export default PatternGame;
