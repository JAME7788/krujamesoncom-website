import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { Navigate, Link } from 'react-router-dom';
import {
  LogIn, GraduationCap, Sparkles, Users, ChevronLeft,
  Search, CheckCircle2, UserPlus, Lock, Globe2, ShieldCheck, Volume2,
} from 'lucide-react';
import { allClassrooms2569 } from '../data/students2569';
import type { StudentInfo } from '../data/students2569';
import { fetchRostersFromFirebase, loadAllRosters } from '../services/rosterService';
import { loadSiteSettings, fetchSiteSettingsFromFirebase } from '../services/siteSettingsService';
import { isTTSSupported, speak as speakTTS, stop as stopTTS } from '../services/ttsService';
import './Login.css';

type Step = 'classroom' | 'student';

const ACCESS_FLAG = 'krujames_access_granted_v1';

const Login: React.FC = () => {
  const { user, loginAsStudent, loginAsExternalVisitor, clearStudentSession } = useAuth();
  const [students2569, setStudents2569] = useState<Record<string, StudentInfo[]>>(() => loadAllRosters());
  const [loginReady, setLoginReady] = useState(false);
  const [accessGranted, setAccessGranted] = useState<boolean>(() => {
    try { return sessionStorage.getItem(ACCESS_FLAG) === 'true'; } catch { return false; }
  });
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState('');
  const [currentCode, setCurrentCode] = useState<string>(() => loadSiteSettings().accessCode);
  const [externalMode, setExternalMode] = useState(false);
  const [externalName, setExternalName] = useState('');
  const [externalError, setExternalError] = useState('');

  useEffect(() => {
    // ดึง access code ล่าสุดจาก Firebase (เผื่อครูเปลี่ยน)
    void fetchSiteSettingsFromFirebase().then((s) => {
      if (s) setCurrentCode(s.accessCode);
    });
    // รายชื่อนักเรียนใช้ Firebase เป็นชุดกลาง เครื่องนักเรียนจึงเห็นรายการที่ครูแก้ล่าสุด
    void fetchRostersFromFirebase().then(setStudents2569);
  }, []);
  const [step, setStep] = useState<Step>('classroom');
  const [classroom, setClassroom] = useState<string>('');
  const [pairMode, setPairMode] = useState(false);                  // โหมดนั่งคู่
  const [selected, setSelected] = useState<string[]>([]);           // studentCode[] ที่เลือก (1 หรือ 2 คน)
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [loginError, setLoginError] = useState('');

  // ⚠️ All hooks ต้องอยู่ก่อน early return เพื่อ rules-of-hooks
  const studentList: StudentInfo[] = useMemo(() => {
    if (!classroom) return [];
    const main = students2569[classroom] || [];
    if (!search.trim()) return main;
    const q = search.toLowerCase();
    return main.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.studentCode.includes(q) ||
        String(s.no).includes(q)
    );
  }, [classroom, search, students2569]);

  useEffect(() => {
    if (user && user.id !== 'admin_teacher_account') {
      clearStudentSession();
    }
    const timer = window.setTimeout(() => setLoginReady(true), 0);
    return () => window.clearTimeout(timer);
    // Run once on page entry. After a new login succeeds, user changes and should navigate to Dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!loginReady) {
    return (
      <div className="login-page page-transition">
        <div className="login-bg"></div>
        <div className="login-card">
          <h1>กำลังเตรียมหน้าเลือกนักเรียน...</h1>
        </div>
      </div>
    );
  }
  if (user?.accountType === 'admin') return <Navigate to="/admin" />;
  if (user?.accountType === 'external') return <Navigate to="/games" />;
  if (user) {
    // เด็ก ป.1–ป.5 พาไปหน้าแรกโหมดเด็กประถม (ปุ่มยักษ์ 2 ปุ่ม: เข้าเรียนเลย / เล่นเกม) ไม่ต้องงงกราฟคะแนน
    if (/^ป\.[1-5]/.test(user.classroom || '')) return <Navigate to="/" />;
    return <Navigate to="/dashboard" />;
  }

  // ขั้นที่ 0: ต้องใส่รหัสเข้าระบบก่อน (รหัสเดียวทั้งโรงเรียน — ครูแจ้ง)
  if (!accessGranted) {
    const grant = () => {
      try { sessionStorage.setItem(ACCESS_FLAG, 'true'); } catch { /* ignore */ }
      setAccessGranted(true);
      setCodeError('');
    };
    const tryUnlock = async () => {
      const typed = codeInput.trim().toLowerCase();
      if (typed === currentCode.toLowerCase()) {
        grant();
        return;
      }
      // ไม่ตรง — อาจเป็นเพราะรหัสเพิ่งถูกครูเปลี่ยน / fetch ตอน mount ยังไม่เสร็จ
      // ดึงสดจาก Firebase แล้วเทียบอีกครั้งก่อนแจ้ง error
      const fresh = await fetchSiteSettingsFromFirebase();
      if (fresh) {
        setCurrentCode(fresh.accessCode);
        if (typed === fresh.accessCode.toLowerCase()) {
          grant();
          return;
        }
      }
      setCodeError('รหัสไม่ถูกต้อง — ลองอีกครั้ง');
      setCodeInput('');
    };
    const tryExternalLogin = async () => {
      const name = externalName.replace(/\s+/g, ' ').trim();
      if (name.length < 2) {
        setExternalError('กรุณากรอกชื่ออย่างน้อย 2 ตัวอักษร');
        return;
      }
      setSubmitting('external');
      setExternalError('');
      try {
        await loginAsExternalVisitor(name);
      } catch (error) {
        setExternalError(error instanceof Error ? error.message : 'เข้าโหมดทดลองไม่สำเร็จ');
      } finally {
        setSubmitting(null);
      }
    };
    return (
      <div className="login-page page-transition">
        <div className="login-bg"></div>
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="login-card"
          style={{ maxWidth: 420, textAlign: 'center' }}
        >
          <div className="login-header">
            <div className="auth-icon">
              {externalMode ? <Globe2 size={44} /> : <Lock size={44} />}
            </div>
            <span className="badge-yellow" style={{ marginBottom: '0.75rem' }}>
              <Sparkles size={14} /> {externalMode ? 'Website Trial' : 'Student Portal'}
            </span>
            <h1>{externalMode ? 'นักเรียนนอกทดลองใช้' : 'ใส่รหัสเข้าระบบ'}</h1>
            <p>
              {externalMode
                ? 'กรอกชื่อเพื่อทดลองบทเรียนและเกม โดยไม่บันทึกคะแนน'
                : 'พิมพ์รหัสที่ครูเขียนบนกระดาน แล้วกดปุ่มสีเหลืองด้านล่าง'}
            </p>
            {isTTSSupported() && !externalMode && (
              <button
                type="button"
                className="login-voice-help-btn"
                onClick={() => {
                  stopTTS();
                  speakTTS('วิธีเข้าห้องเรียน ให้นักเรียนพิมพ์รหัสที่ครูบอกบนกระดาน ลงในช่องสีขาว แล้วกดปุ่มเข้าใช้งานด้านล่างครับ', { rate: 0.92 });
                }}
              >
                <Volume2 size={16} /> ฟังเสียงครูอธิบาย
              </button>
            )}
          </div>

          <div className="portal-mode-switch" role="tablist" aria-label="ประเภทผู้เข้าใช้งาน">
            <button
              type="button"
              className={!externalMode ? 'active' : ''}
              onClick={() => { setExternalMode(false); setExternalError(''); }}
            >
              <GraduationCap size={17} /> นักเรียนโรงเรียน
            </button>
            <button
              type="button"
              className={externalMode ? 'active' : ''}
              onClick={() => { setExternalMode(true); setCodeError(''); }}
            >
              <Globe2 size={17} /> นักเรียนนอก
            </button>
          </div>

          {externalMode ? (
            <>
              <label className="external-name-field">
                <span>ชื่อผู้ทดลองใช้</span>
                <input
                  type="text"
                  value={externalName}
                  onChange={(event) => {
                    setExternalName(event.target.value);
                    setExternalError('');
                  }}
                  onKeyDown={(event) => { if (event.key === 'Enter') void tryExternalLogin(); }}
                  placeholder="กรอกชื่อ"
                  maxLength={100}
                  autoFocus
                  autoComplete="name"
                />
              </label>
              {externalError && <p className="login-inline-error">{externalError}</p>}
              <div className="external-privacy-note">
                <ShieldCheck size={20} />
                <span>
                  เก็บเฉพาะชื่อและเวลาเข้าใช้เพื่อสถิติการเผยแพร่เว็บไซต์
                  ไม่เพิ่มเข้ารายชื่อนักเรียน ไม่เช็กชื่อ และไม่สร้างคะแนน K/P/A
                </span>
              </div>
            </>
          ) : (
            <>
              <input
                type="text"
                value={codeInput}
                onChange={(e) => { setCodeInput(e.target.value); setCodeError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void tryUnlock(); }}
                placeholder="รหัสเข้าระบบ"
                autoFocus
                spellCheck={false}
                className={`access-code-input ${codeError ? 'has-error' : ''}`}
              />
              {codeError && <p className="login-inline-error">{codeError}</p>}
            </>
          )}

          <button
            onClick={() => { if (externalMode) void tryExternalLogin(); else void tryUnlock(); }}
            disabled={externalMode ? !externalName.trim() || submitting === 'external' : !codeInput.trim()}
            className="btn-login-submit"
            style={{ marginTop: 16 }}
          >
            <LogIn size={18} />
            {externalMode
              ? submitting === 'external' ? 'กำลังเข้า...' : 'เริ่มทดลองใช้'
              : 'เข้าใช้งาน'}
          </button>

          {!externalMode && (
            <p style={{ marginTop: 16, fontSize: '0.8rem', color: '#9ca3af' }}>
              * รหัสจะใช้ได้ครั้งเดียวต่อการเปิดเบราว์เซอร์ — ปิดแล้วต้องใส่ใหม่
            </p>
          )}
        </motion.div>
      </div>
    );
  }

  // คลิก card นักเรียน
  const handleCardClick = (s: StudentInfo) => {
    if (!pairMode) {
      // โหมดเดี่ยว → login เลย
      loginSingle(s);
      return;
    }
    // โหมดคู่ — toggle selection (สูงสุด 2 คน)
    setSelected((prev) => {
      if (prev.includes(s.studentCode)) {
        return prev.filter((c) => c !== s.studentCode);
      }
      if (prev.length >= 2) {
        // ถ้าเลือกครบ 2 แล้ว แทนที่คนแรก
        return [prev[1], s.studentCode];
      }
      return [...prev, s.studentCode];
    });
  };

  const loginSingle = async (s: StudentInfo) => {
    setSubmitting(s.studentCode);
    setLoginError('');
    try {
      await loginAsStudent(s.name, classroom, String(s.no));
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(null);
    }
  };

  const loginPair = async () => {
    if (selected.length !== 2) return;
    const [code1, code2] = selected;
    const s1 = (students2569[classroom] || []).find((s) => s.studentCode === code1);
    const s2 = (students2569[classroom] || []).find((s) => s.studentCode === code2);
    if (!s1 || !s2) return;
    setSubmitting('pair');
    setLoginError('');
    // login เป็นคู่ — ระบบจะบันทึกคะแนนให้ทั้ง 2 คน
    try {
      await loginAsStudent(
        s1.name,
        classroom,
        String(s1.no),
        { name: s2.name, classroom, studentNumber: String(s2.no) }
      );
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="login-page page-transition">
      <div className="login-bg"></div>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="login-card login-card-wide"
      >
        <div className="login-header">
          <div className="auth-icon">
            <GraduationCap size={44} />
          </div>
          <span className="badge-yellow" style={{ marginBottom: '0.75rem' }}>
            <Sparkles size={14} /> Student Portal
          </span>
          <h1>เข้าใช้งานระบบเรียน</h1>
          <p>
            {step === 'classroom'
              ? 'เลือกห้องเรียนของคุณก่อน'
              : `เลือกชื่อของคุณ — ห้อง ${classroom}`}
          </p>
        </div>

        {/* STEPPER */}
        <div className="login-stepper">
          <div className={`step ${step === 'classroom' ? 'active' : 'done'}`}>
            <div className="step-num">1</div>
            <span>เลือกห้อง</span>
          </div>
          <div className="step-line" />
          <div className={`step ${step === 'student' ? 'active' : ''}`}>
            <div className="step-num">2</div>
            <span>เลือกชื่อ</span>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {step === 'classroom' && (
            <motion.div
              key="classroom"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              <h3 style={{ marginBottom: 6 }}>
                <Users size={20} style={{ verticalAlign: 'middle' }} /> จิ้มเลือกห้องเรียนของคุณได้เลย!
              </h3>
              <p style={{ margin: '0 0 14px', fontSize: '0.92rem', color: '#64748b' }}>
                แตะที่ปุ่มห้องของตัวเอง 1 ครั้ง ระบบจะพาไปหน้าเลือกชื่อทันที
              </p>
              {[
                { label: '🌈 ประถมต้น (ป.1 – ป.3)', tone: 'primary-early', rooms: allClassrooms2569.filter((c) => /^ป\.[1-3]$/.test(c)) },
                { label: '📘 ประถมปลาย (ป.4 – ป.6)', tone: 'primary-upper', rooms: allClassrooms2569.filter((c) => /^ป\.[4-6]$/.test(c)) },
                { label: '🚀 มัธยมต้น (ม.1 – ม.3)', tone: 'secondary', rooms: allClassrooms2569.filter((c) => /^ม\./.test(c)) },
              ].map((group) => (
                <div key={group.tone} className={`class-group class-group-${group.tone}`}>
                  <div className="class-group-label">{group.label}</div>
                  <div className="class-grid">
                    {group.rooms.map((c) => {
                      const count = students2569[c]?.length || 0;
                      return (
                        <button
                          key={c}
                          type="button"
                          className={`class-card class-card-${group.tone} ${classroom === c ? 'selected' : ''}`}
                          onClick={() => {
                            setClassroom(c);
                            setSelected([]);
                            setSearch('');
                            setLoginError('');
                            setStep('student');
                          }}
                        >
                          <div className="class-name">{c}</div>
                          <div className="class-count">{count} คน</div>
                          {classroom === c && <CheckCircle2 size={18} className="class-check" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </motion.div>
          )}

          {step === 'student' && (
            <motion.div
              key="student"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              <button
                className="back-btn"
                onClick={() => {
                  setSelected([]);
                  setSearch('');
                  setLoginError('');
                  setStep('classroom');
                }}
              >
                <ChevronLeft size={16} /> กลับไปเลือกห้อง
              </button>

              <>
                  <div className="search-box">
                    <Search size={16} />
                    <input
                      type="text"
                      placeholder="ค้นหาชื่อ หรือเลขที่..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      autoFocus
                    />
                  </div>

                  {/* Toggle "นั่งคู่" — เปิดแล้วเลือก 2 คนจาก grid ตรงๆ */}
                  <div className="pair-mode-toggle">
                    <label className={`pair-switch ${pairMode ? 'on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={pairMode}
                        onChange={(e) => {
                          setPairMode(e.target.checked);
                          setSelected([]);
                        }}
                      />
                      <span className="switch-slider"></span>
                      <span className="switch-text">
                        <UserPlus size={16} /> โหมดนั่งคู่ <strong>(2 คน/เครื่อง)</strong>
                      </span>
                    </label>
                    {pairMode && (
                      <span className="pair-hint">
                        👆 กดเลือกชื่อ <strong>2 คน</strong>ที่นั่งด้วยกัน
                      </span>
                    )}
                  </div>

                  {studentList.length === 0 ? (
                    <p style={{ textAlign: 'center', color: '#6b7280', padding: '2rem' }}>
                      ไม่พบนักเรียน — ลองเปลี่ยนคำค้น
                    </p>
                  ) : (
                    <div className={`student-grid ${/^ป\.[1-5]$/.test(classroom) ? 'kid-student-grid' : ''}`}>
                      {studentList.map((s) => {
                        const idx = selected.indexOf(s.studentCode);
                        const isSelected = idx !== -1;
                        return (
                          <button
                            key={s.studentCode}
                            className={`student-card ${isSelected ? 'selected-card' : ''}`}
                            onClick={() => handleCardClick(s)}
                            disabled={submitting !== null}
                          >
                            {isSelected && (
                              <div className="sc-pick-num">{idx + 1}</div>
                            )}
                            <div className="sc-emoji">{s.emoji}</div>
                            <div className="sc-info">
                              <div className="sc-no">เลขที่ {s.no}</div>
                              <div className="sc-name">{s.name}</div>
                            </div>
                            {submitting === s.studentCode && (
                              <div className="sc-loading">⏳</div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Pair confirm bar — โผล่เฉพาะตอน pairMode + เลือกครบ 2 คน */}
                  {pairMode && selected.length > 0 && (
                    <motion.div
                      initial={{ y: 50, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      className={`pair-confirm-bar ${selected.length === 2 ? 'ready' : ''}`}
                    >
                      <div className="pcb-info">
                        <strong>เลือกแล้ว {selected.length}/2 คน:</strong>
                        <span>
                          {selected.map((code, i) => {
                            const s = (students2569[classroom] || []).find((x) => x.studentCode === code);
                            return s ? (
                              <span key={code} className="pcb-chip">
                                {i === 0 ? '👤' : '👥'} เลข {s.no} {s.name}
                              </span>
                            ) : null;
                          })}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn-secondary" onClick={() => setSelected([])}>
                          ล้าง
                        </button>
                        {selected.length === 2 ? (
                          <button
                            className="btn-login-submit pcb-submit"
                            onClick={loginPair}
                            disabled={submitting !== null}
                          >
                            {submitting === 'pair' ? 'กำลังเข้า...' : (
                              <><LogIn size={18} /> เข้าสู่ระบบทั้งคู่</>
                            )}
                          </button>
                        ) : (
                          <span style={{ padding: '0.5rem 1rem', color: '#6b7280', fontSize: '0.85rem' }}>
                            เหลืออีก 1 คน
                          </span>
                        )}
                      </div>
                    </motion.div>
                  )}

                  {loginError && <p className="login-inline-error">{loginError}</p>}
                  <div className="roster-protection-note">
                    <ShieldCheck size={18} />
                    <span>ไม่พบชื่อหรือข้อมูลไม่ถูกต้อง กรุณาแจ้งครู ไม่สามารถสร้างบัญชีนักเรียนเองได้</span>
                  </div>
                </>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="auth-footer" style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'center' }}>
          <span>* เครื่องห้องคอมจะไม่จำชื่อนักเรียนข้ามรอบใช้งาน • ครูเห็นคะแนนได้แบบเรียลไทม์</span>
          <Link 
            to="/admin" 
            style={{ 
              color: 'var(--primary-ink)', 
              fontWeight: 700, 
              textDecoration: 'none', 
              fontSize: '0.85rem', 
              display: 'inline-flex', 
              alignItems: 'center', 
              gap: '6px',
              padding: '0.45rem 1.25rem',
              borderRadius: '20px',
              border: '1px solid rgba(250, 176, 5, 0.3)',
              background: 'rgba(250, 176, 5, 0.06)',
              transition: 'all 0.2s',
            }}
            className="teacher-login-btn"
          >
            🔑 สำหรับคุณครู/ผู้ดูแลระบบ (Admin Login)
          </Link>
        </p>
      </motion.div>
    </div>
  );
};

export default Login;
