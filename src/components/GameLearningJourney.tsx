import { useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import GameFitFrame from './GameFitFrame';
import { Link } from 'react-router-dom';
import type { GameInfo } from '../data/gamesCatalog';
import { getGameBlenderAsset } from '../data/gameBlenderAssets';
import { gameMissions } from '../data/gameMissions';
import { gameChallenges } from '../data/gameChallenges';
import {
  getUnifiedGameRecord,
  fetchGameCustomConfigsFromCloud,
  syncGameCustomConfigToCloud,
  resetGameCustomConfigWithCloud,
} from '../services/unifiedDatabaseService';
import { useAuth } from '../context/AuthContext';
import { isAdminPortalUser } from '../services/userAccessService';
import {
  fetchGameReflectionsFromFirebase,
  loadStudentReflections,
  saveGameReflection,
} from '../services/gameReflectionService';
import {
  getGameJourneyProfile,
  getLearningStarCount,
  getReflectionPrompts,
} from '../utils/gameLearningPersonalization';
import './GameLearningJourney.css';

const FULLSCREEN_GAMES = new Set(['tycoon', 'cyber-duel-2p', 'tunnel-rush-3d', 'cyber-2048', 'hook-swing']);

export default function GameLearningJourney({ game, children }: { game: GameInfo; children: ReactNode }) {
  const { user } = useAuth();
  const isTeacher = isAdminPortalUser(user);
  const [configVersion, setConfigVersion] = useState(0);
  const unifiedRecord = useMemo(() => {
    void configVersion;
    return getUnifiedGameRecord(game.id, user?.classroom || 'ป.4');
  }, [configVersion, game.id, user?.classroom]);

  const mission = unifiedRecord?.effectiveMission || gameMissions[game.id];
  // เข้าเล่นเกมทันทีแบบ Poki ไม่คั่นด้วยหน้า "รับภารกิจและเข้าเกม" ที่ทำให้เด็กเบื่อก่อนเล่น
  const [complete, setComplete] = useState(false);
  const [hint, setHint] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const [reflection, setReflection] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [savingReflection, setSavingReflection] = useState(false);
  const [challengeMode, setChallengeMode] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [teacherGuideOpen, setTeacherGuideOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [reversed] = useState(() => Math.random() < 0.5);
  const reviewRef = useRef<HTMLElement>(null);

  // State สำหรับปรับแต่งเกมและภารกิจ (Customizable Config — เฉพาะครู)
  const [customObjectiveInput, setCustomObjectiveInput] = useState(
    () => unifiedRecord?.customOverride?.customObjective || '',
  );
  const [customQuestionInput, setCustomQuestionInput] = useState(
    () => unifiedRecord?.customOverride?.customQuestion || '',
  );
  const [speedMultInput, setSpeedMultInput] = useState<number>(
    () => unifiedRecord?.effectiveSpeedMultiplier ?? 1,
  );
  const [timerBonusInput, setTimerBonusInput] = useState<number>(
    () => unifiedRecord?.effectiveTimerBonusSeconds ?? 0,
  );
  const [showHintsInput, setShowHintsInput] = useState<boolean>(
    () => unifiedRecord?.effectiveShowControlHints ?? true,
  );
  const [configSavedMsg, setConfigSavedMsg] = useState('');

  useEffect(() => {
    let active = true;
    const syncInputsFromRecord = () => {
      const rec = getUnifiedGameRecord(game.id, user?.classroom || 'ป.4');
      setConfigVersion((v) => v + 1);
      if (rec) {
        setCustomObjectiveInput(rec.customOverride?.customObjective || '');
        setCustomQuestionInput(rec.customOverride?.customQuestion || '');
        setSpeedMultInput(rec.effectiveSpeedMultiplier);
        setTimerBonusInput(rec.effectiveTimerBonusSeconds);
        setShowHintsInput(rec.effectiveShowControlHints);
      }
    };
    void fetchGameCustomConfigsFromCloud()
      .then(() => {
        if (active) syncInputsFromRecord();
      })
      .catch(() => {});
    window.addEventListener('unified-game-config-updated', syncInputsFromRecord);
    return () => {
      active = false;
      window.removeEventListener('unified-game-config-updated', syncInputsFromRecord);
    };
  }, [game.id, user?.classroom]);

  const history = useMemo(() => {
    void historyVersion;
    const identity = user?.id || user?.studentCode;
    return identity ? loadStudentReflections(identity) : [];
  }, [historyVersion, user?.id, user?.studentCode]);

  const profile = getGameJourneyProfile(history, game.id);
  const starCount = getLearningStarCount(complete, answer === 0, reviewed ? reflection : '');
  const reflectionPrompts = getReflectionPrompts(game.level, challengeMode);

  useEffect(() => {
    const identity = user?.id || user?.studentCode;
    if (!identity) return;
    let active = true;
    void fetchGameReflectionsFromFirebase(identity)
      .then(() => { if (active) setHistoryVersion((version) => version + 1); })
      .catch(() => { /* ใช้ประวัติในเครื่องต่อเมื่อออฟไลน์ */ });
    return () => { active = false; };
  }, [user?.id, user?.studentCode]);

  useEffect(() => {
    const onComplete = (event: Event) => {
      const id = (event as CustomEvent<{ gameId: string }>).detail.gameId;
      if (({ 'coding-maze': 'maze', 'bug-catcher': 'bug' }[id] || id) === game.id) {
        setComplete(true);
      }
    };
    window.addEventListener('game-learning-complete', onComplete);
    return () => window.removeEventListener('game-learning-complete', onComplete);
  }, [game.id]);

  if (!mission) return <>{children}</>;
  const choices = reversed ? [1, 0] : [0, 1];
  const activeChallenge = challengeMode
    ? (unifiedRecord?.effectiveAdvancedChallenge || gameChallenges[game.id])
    : mission.challenge;

  const handleSaveCustomConfig = async () => {
    if (!isTeacher) return;
    await syncGameCustomConfigToCloud(game.id, {
      customObjective: customObjectiveInput.trim() || undefined,
      customQuestion: customQuestionInput.trim() || undefined,
      speedMultiplier: speedMultInput,
      timerBonusSeconds: timerBonusInput,
      showControlHints: showHintsInput,
    });
    setConfigVersion((v) => v + 1);
    setConfigSavedMsg('บันทึกการปรับแต่งลงฐานข้อมูลแล้ว ✓');
    setTimeout(() => setConfigSavedMsg(''), 2500);
  };

  const handleResetCustomConfig = async () => {
    if (!isTeacher) return;
    await resetGameCustomConfigWithCloud(game.id);
    setCustomObjectiveInput('');
    setCustomQuestionInput('');
    setSpeedMultInput(1);
    setTimerBonusInput(0);
    setShowHintsInput(true);
    setConfigVersion((v) => v + 1);
    setConfigSavedMsg('คืนค่าเริ่มต้นเรียบร้อย ✓');
    setTimeout(() => setConfigSavedMsg(''), 2500);
  };

  const openBonusReview = () => {
    setReviewOpen(true);
    setTimeout(() => {
      reviewRef.current?.scrollIntoView({ behavior: 'smooth' });
      reviewRef.current?.focus();
    }, 60);
  };

  return (
    <div
      className="gbl-journey gbl-playing"
      style={{ '--quest-color': game.color } as CSSProperties}
      data-speed-multiplier={unifiedRecord?.effectiveSpeedMultiplier ?? 1}
      data-timer-bonus={unifiedRecord?.effectiveTimerBonusSeconds ?? 0}
      data-show-hints={unifiedRecord?.effectiveShowControlHints ?? true}
    >
      {/* แถบเกมบางเฉียบสไตล์อาร์เคด: คลิกเกมแล้วเข้าเล่นได้ทันที พร้อมไอคอน 3D จาก Blender 5.2 */}
      <section className="gbl-mission gbl-compact gbl-arcade-bar" aria-label="แถบควบคุมเกม">
        <div className="gbl-strip">
          <Link to="/games" className="gbl-bar-back">← เกมอื่น</Link>
          <img
            src={getGameBlenderAsset(game.id).emblem}
            alt=""
            className="gbl-blender-emblem"
            aria-hidden="true"
          />
          <div className="gbl-bar-title">
            <h2>{unifiedRecord?.effectiveTitle || game.title}</h2>
          </div>
          <span className="gbl-blender-badge" title="ปรับแต่งกราฟิก 3D ด้วย Blender 5.2">
            🧊 {getGameBlenderAsset(game.id).modeLabel}
          </span>

          <div className="gbl-bar-actions">
            <button
              type="button"
              className={`gbl-bar-chip ${expanded ? 'active' : ''}`}
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              💡 ตัวช่วย
            </button>

            <button
              type="button"
              className={`gbl-bar-chip gbl-bonus-chip ${complete ? 'ready' : ''} ${reviewOpen ? 'active' : ''}`}
              onClick={() => (reviewOpen ? setReviewOpen(false) : openBonusReview())}
            >
              ⭐ โบนัสดาว ({starCount}/3)
            </button>

            {isTeacher && (
              <>
                <button
                  type="button"
                  className={`gbl-bar-chip ${teacherGuideOpen ? 'active' : ''}`}
                  aria-expanded={teacherGuideOpen}
                  onClick={() => setTeacherGuideOpen((v) => !v)}
                >
                  🧑‍🏫 แผนสอน
                </button>
                <button
                  type="button"
                  className={`gbl-bar-chip ${customizerOpen ? 'active' : ''}`}
                  aria-expanded={customizerOpen}
                  onClick={() => setCustomizerOpen((v) => !v)}
                >
                  ⚙️ ปรับแต่ง
                </button>
              </>
            )}
          </div>
        </div>

        {/* ตัวช่วย/คำใบ้ (พับเก็บไว้ เปิดเฉพาะตอนเด็กอยากดู) */}
        {expanded && (
          <div className="gbl-expanded">
            <div className="gbl-help-row">
              <div>
                <strong>เป้าหมาย:</strong> {mission.objective}
                <p className="gbl-help-challenge">🎯 {activeChallenge}</p>
              </div>
              <div className="gbl-help-btns">
                <button type="button" onClick={() => setChallengeMode((v) => !v)}>
                  {challengeMode ? '🌱 เปลี่ยนเป็นระดับปกติ' : '🚀 ท้าทายขั้นสูง'}
                </button>
                <button type="button" aria-expanded={hint} onClick={() => setHint((v) => !v)}>
                  {hint ? 'ซ่อนคำใบ้' : 'ดูคำใบ้'}
                </button>
              </div>
            </div>
            {hint && <p role="status" className="gbl-hint-box">💡 {mission.hint}</p>}
          </div>
        )}

        {/* แผนสอน 10 นาที (แสดงเฉพาะบัญชีครู) */}
        {isTeacher && teacherGuideOpen && (
          <div className="gbl-teacher-guide">
            <div className="gbl-linked-badges" aria-label="ข้อมูลการเรียนรู้ที่เชื่อมโยง">
              {unifiedRecord && (
                <>
                  <span className="gbl-linked-pill" style={{ borderColor: unifiedRecord.ctPillar.color }}>
                    {unifiedRecord.ctPillar.emoji} CT: {unifiedRecord.ctPillar.name}
                  </span>
                  <span className="gbl-linked-pill" style={{ borderColor: unifiedRecord.bloom.color }}>
                    {unifiedRecord.bloom.icon} Bloom: {unifiedRecord.bloom.nameTh}
                  </span>
                  {unifiedRecord.targetUnits.length > 0 && (
                    <span className="gbl-linked-pill">
                      📚 หน่วยที่ {unifiedRecord.targetUnits.map((u) => u.unitNo).join(', ')}
                    </span>
                  )}
                </>
              )}
            </div>
            <h2>ใช้เกมนี้สอนในหนึ่งช่วงกิจกรรม</h2>
            <ol>
              <li><strong>ก่อนเล่น 2 นาที</strong><span>ถามนำ: {mission.question}</span></li>
              <li><strong>ทดลอง 5 นาที</strong><span>ให้นักเรียนลองเล่นและลองทำ “{activeChallenge}”</span></li>
              <li><strong>สรุป 3 นาที</strong><span>ให้นักเรียนกดปุ่ม “โบนัสดาว” ตอบคำถามและเล่าวิธีคิดเก็บเป็นหลักฐาน</span></li>
            </ol>
          </div>
        )}

        {/* แผงปรับแต่งเกม (แสดงเฉพาะบัญชีครูเท่านั้น) */}
        {isTeacher && customizerOpen && (
          <div className="gbl-customizer-panel" aria-label="แผงปรับแต่งเกมและภารกิจ">
            <h2>⚙️ ปรับแต่งเกมให้เหมาะกับผู้เรียน (ไม่ลบข้อมูลต้นฉบับ)</h2>
            <div className="gbl-customizer-grid">
              <label>
                <span>ความเร็วเกมสำหรับเด็ก</span>
                <select
                  value={speedMultInput}
                  onChange={(e) => setSpeedMultInput(Number(e.target.value))}
                >
                  <option value={0.75}>🐢 ช้าลง (0.75x - เหมาะกับเด็กเล็ก)</option>
                  <option value={1}>⚡ มาตรฐาน (1.0x - ปกติ)</option>
                  <option value={1.25}>🚀 เร็วขึ้น (1.25x - ท้าทาย)</option>
                </select>
              </label>
              <label>
                <span>เพิ่มเวลาช่วยเหลือ</span>
                <select
                  value={timerBonusInput}
                  onChange={(e) => setTimerBonusInput(Number(e.target.value))}
                >
                  <option value={0}>⏱️ ตามปกติ (+0 วินาที)</option>
                  <option value={15}>⏱️ เพิ่มเวลา +15 วินาที</option>
                  <option value={30}>⏱️ เพิ่มเวลา +30 วินาที</option>
                </select>
              </label>
              <label className="gbl-customizer-full">
                <span>เป้าหมายกำหนดเอง (เว้นว่างเพื่อใช้ค่ามาตรฐาน)</span>
                <input
                  type="text"
                  value={customObjectiveInput}
                  placeholder={unifiedRecord?.mission?.objective || mission.objective}
                  onChange={(e) => setCustomObjectiveInput(e.target.value)}
                />
              </label>
              <label className="gbl-customizer-full">
                <span>คำถามชวนคิดท้ายเกมกำหนดเอง (เว้นว่างเพื่อใช้ค่ามาตรฐาน)</span>
                <input
                  type="text"
                  value={customQuestionInput}
                  placeholder={unifiedRecord?.mission?.question || mission.question}
                  onChange={(e) => setCustomQuestionInput(e.target.value)}
                />
              </label>
            </div>
            <div className="gbl-customizer-actions">
              <button type="button" onClick={handleSaveCustomConfig}>💾 บันทึกการปรับแต่ง</button>
              <button type="button" onClick={handleResetCustomConfig}>↺ คืนค่ามาตรฐาน</button>
              {configSavedMsg && <span className="gbl-config-status" role="status">{configSavedMsg}</span>}
            </div>
          </div>
        )}
      </section>

      {/* ตัวเกมเต็มจอ/พอดีจอ แสดงทันทีตั้งแต่เข้าหน้า! */}
      {FULLSCREEN_GAMES.has(game.id) ? children : <GameFitFrame>{children}</GameFitFrame>}

      {/* กล่องโบนัสดาวหลังเล่น (เปิดเมื่อเด็กกดปุ่ม หรือหลังจบรอบแล้วกดชวนรับโบนัส — ไม่บังหน้าเกม) */}
      {(reviewOpen || (complete && !reviewed)) && (
        <section
          className="gbl-review"
          ref={reviewRef}
          tabIndex={-1}
          aria-label="ทบทวนหลังเล่น"
          onKeyDown={(event) => event.stopPropagation()}
          onKeyUp={(event) => event.stopPropagation()}
        >
          <div className="gbl-review-head">
            <span className="gbl-label">⭐ โบนัสดาวหลังเล่น · เก็บครบ 3 ดาว</span>
            <button type="button" className="gbl-close-review" onClick={() => setReviewOpen(false)}>
              ซ่อนกล่องนี้
            </button>
          </div>
          <div className="gbl-review-reward">
            <strong>{starCount}/3 ดาวการเรียนรู้</strong>
            <span>{profile.nextStep}</span>
          </div>
          <ol className="gbl-progress" aria-label="ความคืบหน้าการเรียนรู้">
            <li className={complete ? 'is-done' : ''}>{complete ? '✓' : '○'} เล่นจบรอบ</li>
            <li className={answer === 0 ? 'is-done' : ''}>{answer === 0 ? '✓' : '○'} ตอบคำถามโบนัส</li>
            <li className={reviewed ? 'is-done' : ''}>{reviewed ? '✓' : '○'} เล่าวิธีคิด</li>
          </ol>
          <h2>คำถามโบนัสหลังเล่น</h2>
          <p>{mission.question}</p>
          <div className="gbl-actions">
            {choices.map((index) => (
              <button
                key={index}
                aria-pressed={answer === index}
                onClick={() => { setAnswer(index); setReviewed(false); }}
              >
                {mission.options[index]}
              </button>
            ))}
          </div>
          {answer !== null && (
            <p role="status" className={answer === 0 ? 'gbl-success' : 'gbl-feedback'}>
              {answer === 0 ? 'ถูกต้อง! ' : 'ลองคิดอีกครั้ง — '}
              {mission.explanation}
            </p>
          )}
          <label htmlFor={`reflection-${game.id}`}>รอบนี้ใช้วิธีไหนถึงเล่นเก่งขึ้น?</label>
          <div className="gbl-reflection-prompts" aria-label="ตัวช่วยเล่าวิธีคิด">
            {reflectionPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  setReflection((current) => (current.includes(prompt) ? current : `${current}${current.trim() ? ' · ' : ''}${prompt}`));
                  setReviewed(false);
                }}
              >
                + {prompt}
              </button>
            ))}
          </div>
          <textarea
            id={`reflection-${game.id}`}
            value={reflection}
            maxLength={1000}
            rows={2}
            placeholder="เลือกปุ่มด้านบน หรือพิมพ์สั้น ๆ ได้เลย"
            onChange={(event) => { setReflection(event.target.value); setReviewed(false); }}
          />
          <div className="gbl-actions">
            <button
              type="button"
              disabled={savingReflection || reviewed || answer !== 0 || !reflection.trim()}
              onClick={async () => {
                if (savingReflection || reviewed || answer !== 0 || !reflection.trim()) return;
                setSavingReflection(true);
                try {
                  const earnedStars = getLearningStarCount(complete, answer === 0, reflection.trim());
                  await saveGameReflection({
                    studentId: user?.id || 'guest',
                    studentCode: user?.studentCode || user?.id || 'guest',
                    studentName: user?.name || 'ผู้ทดลองเล่น',
                    classroom: user?.classroom || game.level || 'ทั่วไป',
                    gameId: game.id,
                    gameTitle: unifiedRecord?.effectiveTitle || game.title,
                    objective: mission.objective,
                    challengeMode,
                    challengeText: activeChallenge,
                    questionAnswered: answer === 0,
                    reflectionText: reflection.trim(),
                    learningStars: earnedStars,
                    learnerStage: profile.stage,
                    recommendedNextStep: profile.nextStep,
                    attemptNumber: history.filter((item) => item.gameId === game.id).length + 1,
                  });
                  setReviewed(true);
                  setHistoryVersion((version) => version + 1);
                } finally {
                  setSavingReflection(false);
                }
              }}
            >
              {savingReflection ? 'กำลังบันทึก...' : reviewed ? 'รับโบนัสดาวแล้ว ✓' : 'รับโบนัสดาว'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAnswer(null);
                setReviewed(false);
                setComplete(false);
                setReviewOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              เล่นอีกรอบ
            </button>
          </div>
          {reviewed && (
            <div role="status" className="gbl-celebration">
              <span aria-hidden="true">🏅</span>
              <div>
                <strong>{starCount === 3 ? 'ครบ 3 ดาว!' : `ได้รับ ${starCount}/3 ดาวแล้ว ✓`}</strong>
                <div className="gbl-earned-stars" aria-label={`ได้รับ ${starCount} จาก 3 ดาว`}>
                  {'★ '.repeat(starCount).trim()}{' ☆'.repeat(Math.max(0, 3 - starCount))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
