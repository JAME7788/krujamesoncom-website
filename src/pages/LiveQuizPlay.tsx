import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, Users, AlertCircle, ChevronLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { Student } from '../context/AuthContext';
import { isScoreEligibleUser } from '../services/userAccessService';
import { joinRoom, subscribeRoom, submitAnswer } from '../services/liveQuizService';
import type { LiveQuizRoom } from '../services/liveQuizService';
import { saveQuizAttempt } from '../services/progressService';
import { syncStudentGradesFromProgress } from '../services/gameProgressService';
import { getDefaultProgressGradeIdForClassroom } from '../services/courseAccessService';
import { recordLearningEvidence } from '../services/learningEvidenceService';
import { getLinkedUnitsForSubject } from '../services/gradeService';
import { isInClassTime, loadSchedule } from '../data/schedule';
import { loadRoster } from '../services/rosterService';

const LiveQuizPlay: React.FC = () => {
  const { user, partner } = useAuth();
  const [code, setCode] = useState('');
  const [room, setRoom] = useState<LiveQuizRoom | null>(null);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);
  const [pendingAnswer, setPendingAnswer] = useState<{ questionIndex: number; choice: number } | null>(null);

  useEffect(() => {
    if (!joined || !code) return;
    return subscribeRoom(code, (nextRoom) => {
      setRoom(nextRoom);
      if (nextRoom) setError('');
    }, {
      onError: () => setError('การเชื่อมต่อห้องควิซขัดข้อง กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง'),
    });
  }, [joined, code]);

  // บันทึก quiz attempt ลง progress + sync เข้า K/P/A เมื่อ Live Quiz จบ (รองรับโหมดนั่งคู่ partner ด้วย)
  const savedKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!user || !room || room.state !== 'finished') return;
    const me = room.players[user.id];
    if (!me) return;
    const answeredCount = Object.keys(me.answers).length;
    // ถ้า join แต่ไม่ตอบเลย ไม่ต้องบันทึก — ป้องกัน bestQuizScore=0 ทับของเก่า
    if (answeredCount === 0) return;

    const scoringTargets: Student[] = [user, partner]
      .filter((student): student is Student => isScoreEligibleUser(student))
      .filter((student, idx, list) => list.findIndex((item) => item.id === student.id) === idx);
    if (scoringTargets.length === 0) return;

    const total = room.questions.length;
    const correct = Object.values(me.answers).filter((a) => a.correct).length;
    const occurredAt = Date.now();
    const schedule = loadSchedule();

    scoringTargets.forEach((student) => {
      const saveKey = `${room.code}:${student.id}`;
      if (savedKeysRef.current.has(saveKey)) return;
      const targetGradeId = room.targetGradeId || getDefaultProgressGradeIdForClassroom(student.classroom);
      const targetUnitNo = room.targetUnitNo || 1;
      if (!targetGradeId) return;
      savedKeysRef.current.add(saveKey);
      void saveQuizAttempt(student.id, targetGradeId, targetUnitNo, correct, total, {}).then(async (attempt) => {
        if (!attempt.saved) {
          savedKeysRef.current.delete(saveKey);
          return;
        }
        await syncStudentGradesFromProgress({
          id: student.id,
          name: student.name,
          classroom: student.classroom,
          studentNumber: student.studentNumber,
        });
        const subject = targetGradeId.includes('design')
          ? 'dt'
          : targetGradeId.startsWith('m') ? 'cs' : 'main';
        const indicator = getLinkedUnitsForSubject(student.classroom, subject)
          .find((entry) => entry.units.some((unit) => (
            unit.gradeId === targetGradeId && unit.unitNo === targetUnitNo
          )))?.indicator;
        await recordLearningEvidence({
          studentId: student.id,
          studentCode: loadRoster(student.classroom).find((entry) => (
            entry.no === Number(student.studentNumber) || entry.name === student.name
          ))?.studentCode,
          studentName: student.name,
          classroom: student.classroom,
          subject,
          indicatorId: indicator?.id,
          indicatorCode: indicator?.code,
          source: 'live-quiz',
          domain: 'K',
          title: room.title,
          detail: `ตอบถูก ${correct} จาก ${total} ข้อ`,
          score: correct,
          maxScore: total,
          inClass: isInClassTime(occurredAt, student.classroom, schedule),
          occurredAt,
          dedupKey: room.code,
        });
      }).catch(() => {
        savedKeysRef.current.delete(saveKey);
      });
    });
  }, [room, user, partner]);

  const handleJoin = async () => {
    if (!user) { setError('ต้อง login ก่อน'); return; }
    if (code.length !== 6) { setError('รหัสต้องเป็น 6 หลัก'); return; }
    setJoining(true);
    try {
      const ok = await joinRoom(code, {
        id: user.id,
        name: user.name,
        emoji: '🧑‍🎓',
      });
      if (!ok) { setError('ไม่พบห้องนี้ หรือเริ่มไปแล้ว'); return; }
      setJoined(true);
      setError('');
    } catch {
      setError('เข้าห้องไม่สำเร็จ กรุณาตรวจการเชื่อมต่อแล้วลองใหม่');
    } finally {
      setJoining(false);
    }
  };

  const handleAnswer = async (roomCode: string, playerId: string, choice: number) => {
    const questionIndex = room?.currentQuestion ?? -1;
    setError('');
    setPendingAnswer({ questionIndex, choice });
    try {
      const accepted = await submitAnswer(roomCode, playerId, choice);
      if (!accepted) {
        setPendingAnswer(null);
        setError('ไม่สามารถส่งคำตอบได้ในขณะนี้ (อาจหมดเวลาหรือส่งคำตอบไปแล้ว)');
      }
    } catch {
      setPendingAnswer(null);
      setError('ส่งคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง');
    }
  };

  const renderErrorBanner = () => (error ? (
    <div
      role="alert"
      style={{
        background: '#fef2f2',
        border: '1px solid #fecaca',
        color: '#991b1b',
        padding: '0.75rem 1rem',
        borderRadius: 12,
        fontWeight: 600,
        margin: '0 auto 1rem',
        maxWidth: 560,
      }}
    >
      {error}
    </div>
  ) : null);

  if (!user) {
    return (
      <div className="container section-padding" style={{ paddingTop: '6.5rem', maxWidth: 520 }}>
        <div className="card" style={{ textAlign: 'center', padding: '2.25rem 2rem', borderRadius: 20 }}>
          <AlertCircle size={48} color="#f59e0b" />
          <h2 style={{ margin: '0.75rem 0 0.4rem' }}>กรุณาเข้าสู่ระบบก่อน</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>ต้องเข้าสู่ระบบเพื่อเข้าร่วม Live Quiz กับเพื่อนในห้อง</p>
          <Link to="/login" className="btn-primary">เข้าสู่ระบบ</Link>
        </div>
      </div>
    );
  }

  if (!joined) {
    return (
      <div className="container section-padding" style={{ paddingTop: '6.5rem', maxWidth: 520 }}>
        <div className="card" style={{ textAlign: 'center', padding: '2.25rem 2rem', borderRadius: 20 }}>
          <span className="badge-yellow" style={{ marginBottom: '0.75rem' }}>⚡ Live Classroom Quiz</span>
          <h1 style={{ margin: '0.35rem 0 0.4rem', fontSize: '1.85rem' }}>🎯 เข้าร่วม Live Quiz</h1>
          <p style={{ color: 'var(--text-muted)', margin: '0 0 1.25rem' }}>
            ใส่รหัสห้อง 6 หลักที่ครูขึ้นหน้าจอ แล้วกดเข้าร่วมได้เลย
          </p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={(e) => { if (e.key === 'Enter' && code.length === 6 && !joining) void handleJoin(); }}
            placeholder="000000"
            maxLength={6}
            inputMode="numeric"
            aria-label="รหัสห้อง Live Quiz 6 หลัก"
            style={{
              fontSize: '2.75rem',
              padding: '0.9rem 1rem',
              width: '100%',
              maxWidth: 340,
              textAlign: 'center',
              letterSpacing: '0.5rem',
              border: '2px solid var(--border)',
              borderRadius: 16,
              fontWeight: 800,
              fontFamily: 'monospace',
              margin: '0.5rem auto 1rem',
              display: 'block',
            }}
          />
          {error && <p style={{ color: '#dc2626', fontWeight: 600, marginBottom: '0.75rem' }}>{error}</p>}
          <button
            onClick={() => void handleJoin()}
            disabled={joining || code.length !== 6}
            className="btn-primary"
            style={{ width: '100%', maxWidth: 340, padding: '14px 28px', fontSize: '1.05rem', margin: '0 auto' }}
          >
            {joining ? 'กำลังเข้าห้อง...' : 'เข้าร่วมห้องควิซ'}
          </button>
          <div style={{ marginTop: '1.25rem' }}>
            <Link to="/" className="btn-ghost" style={{ fontSize: '0.88rem' }}>
              <ChevronLeft size={16} /> กลับหน้าแรก
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="container section-padding" style={{ paddingTop: '6rem', textAlign: 'center' }}>
        {renderErrorBanner()}
        <p>กำลังเชื่อมต่อ...</p>
      </div>
    );
  }

  const me = room.players[user.id];

  if (room.state === 'lobby') {
    return (
      <div className="container section-padding" style={{ paddingTop: '6rem', textAlign: 'center' }}>
        {renderErrorBanner()}
        <h2>{room.title}</h2>
        <div style={{ fontSize: '4rem', margin: '1rem 0' }}>⏳</div>
        <p>กำลังรอครูเริ่มเกม...</p>
        <p style={{ color: '#6b7280' }}><Users size={16} /> {Object.keys(room.players).length} คนในห้อง</p>
      </div>
    );
  }

  if (room.state === 'question') {
    const q = room.questions[room.currentQuestion];
    const myAnswer = me?.answers[room.currentQuestion];
    const pendingChoice = pendingAnswer?.questionIndex === room.currentQuestion ? pendingAnswer.choice : null;
    return (
      <div className="container section-padding" style={{ paddingTop: '6rem', maxWidth: 700, textAlign: 'center' }}>
        {renderErrorBanner()}
        <small>ข้อ {room.currentQuestion + 1} / {room.questions.length}</small>
        <h2 style={{ fontSize: '1.6rem' }}>{q.q}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12, marginTop: 20 }}>
          {q.options.map((opt, i) => {
            const cls = ['#ef4444', '#3b82f6', '#facc15', '#22c55e'][i];
            const textColor = i === 2 ? '#111827' : 'white';
            const picked = (myAnswer?.choice ?? pendingChoice) === i;
            return (
              <button
                key={i}
                onClick={() => { if (!myAnswer && pendingChoice === null) void handleAnswer(room.code, user.id, i); }}
                disabled={!!myAnswer || pendingChoice !== null}
                style={{
                  background: cls,
                  color: textColor,
                  padding: '1.5rem',
                  borderRadius: 14,
                  border: picked ? '4px solid #1f2937' : (i === 2 ? '2px solid #ca8a04' : 'none'),
                  cursor: myAnswer || pendingChoice !== null ? 'default' : 'pointer',
                  fontSize: '1.2rem',
                  fontWeight: 700,
                  fontFamily: 'inherit',
                  opacity: myAnswer && !picked ? 0.4 : 1,
                }}
              >
                {['ก', 'ข', 'ค', 'ง'][i]}. {opt}
              </button>
            );
          })}
        </div>
        {(myAnswer || pendingChoice !== null) && <p style={{ marginTop: 20 }}>✓ ส่งคำตอบแล้ว — รอเฉลย</p>}
      </div>
    );
  }

  if (room.state === 'reveal') {
    const q = room.questions[room.currentQuestion];
    const myAnswer = me?.answers[room.currentQuestion];
    const answerIndex = room.revealedAnswer;
    const correct = myAnswer?.choice === answerIndex;
    return (
      <div className="container section-padding" style={{ paddingTop: '6rem', textAlign: 'center' }}>
        {renderErrorBanner()}
        <h1 style={{ fontSize: '3rem' }}>{correct ? '✅' : '❌'}</h1>
        <h2>{correct ? 'ถูกต้อง!' : 'เสียดาย!'}</h2>
        <p>คำตอบที่ถูก: <strong>{Number.isInteger(answerIndex) ? q.options[answerIndex as number] : 'กำลังโหลดเฉลย'}</strong></p>
        <p>คะแนนของคุณ: <strong>{me?.score || 0}</strong></p>
      </div>
    );
  }

  // Finished
  const ranked = Object.values(room.players).sort((a, b) => b.score - a.score);
  const myRank = ranked.findIndex(p => p.id === user.id) + 1;
  return (
    <div className="container section-padding" style={{ paddingTop: '6rem', textAlign: 'center', maxWidth: 600 }}>
      <Trophy size={64} color="#f59e0b" />
      <h1>🏆 จบแล้ว!</h1>
      <p>อันดับของคุณ: <strong style={{ fontSize: '2rem', color: '#B45309' }}>#{myRank}</strong></p>
      <p>คะแนน: <strong>{me?.score}</strong></p>
      <div style={{ marginTop: 20 }}>
        {ranked.slice(0, 5).map((p, i) => (
          <div key={p.id} style={{
            display: 'flex', justifyContent: 'space-between',
            padding: '8px 14px', marginBottom: 4,
            background: p.id === user.id ? '#fef3c7' : '#f9fafb',
            borderRadius: 8,
          }}>
            <span>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`} {p.emoji} {p.name}</span>
            <strong>{p.score}</strong>
          </div>
        ))}
      </div>
    </div>
  );
};

export default LiveQuizPlay;
