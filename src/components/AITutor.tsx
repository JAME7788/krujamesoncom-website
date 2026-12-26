import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bot, X, Send, Trash2, Sparkles, Settings } from 'lucide-react';
import { askAI, loadHistory, clearHistory, loadSettings, saveSettings } from '../services/aiTutorService';
import type { ChatMessage, AISettings } from '../services/aiTutorService';
import { useAuth } from '../context/AuthContext';
import { trackMediaClick } from '../services/progressService';
import { syncStudentGradesFromProgress } from '../services/gameProgressService';
import { getDefaultProgressGradeIdForClassroom } from '../services/courseAccessService';
import './AITutor.css';
import { appAlert, appConfirm } from '../services/appDialogService';
import { validateAdminSession } from '../services/authAdmin';

const AITutor: React.FC = () => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<AISettings>(loadSettings());
  const [isVerifiedTeacher, setIsVerifiedTeacher] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const userId = user?.id || 'guest';
  const isJuniorPrimary = Boolean(user?.classroom && /^ป\.[1-3]$/.test(user.classroom));

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showSettings) setShowSettings(false);
      else setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, showSettings]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setMessages(loadHistory(userId));
      setSettings(loadSettings());
    }, 0);
    void validateAdminSession().then((session) => {
      if (cancelled) return;
      const verified = Boolean(session && (session.role === 'admin' || session.role === 'teacher'));
      setIsVerifiedTeacher(verified);
      if (!verified) setShowSettings(false);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, userId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const trackedRef = useRef(false);
  const send = async (overrideMsg?: string) => {
    const raw = typeof overrideMsg === 'string' ? overrideMsg : input;
    if (!raw.trim() || loading) return;
    const msg = raw.trim();
    if (typeof overrideMsg !== 'string') setInput('');
    setErrorMsg('');
    setLastFailedPrompt('');
    setLoading(true);
    // optimistic update
    setMessages((current) => [...current, { id: `tmp_${Date.now()}`, role: 'user', content: msg, timestamp: Date.now() }]);
    try {
      await askAI(userId, msg);
      setMessages(loadHistory(userId));
      // นับการใช้ AI Tutor เป็น "ทักษะ" (P skill points) — 1 ครั้งต่อ session
      if (!trackedRef.current && user && user.id !== 'admin_teacher_account') {
        const gradeId = getDefaultProgressGradeIdForClassroom(user.classroom);
        if (gradeId) {
          void trackMediaClick(user.id, gradeId, 1, 'fun', '[AI Tutor] คำถามถึง AI').then((saved) => {
            if (!saved) return;
            trackedRef.current = true;
            return syncStudentGradesFromProgress({
              id: user.id,
              name: user.name,
              classroom: user.classroom,
              studentNumber: user.studentNumber,
            });
          });
        }
      }
    } catch (e) {
      console.warn('AI failed', e);
      setMessages(loadHistory(userId));
      setLastFailedPrompt(msg);
      setErrorMsg('เชื่อมต่อครู AI ไม่สำเร็จ ลองกดส่งใหม่อีกครั้งนะครับ');
    }
    setLoading(false);
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const handleClear = async () => {
    if (!await appConfirm('ล้างประวัติแชท?')) return;
    clearHistory(userId);
    setMessages([]);
  };

  const saveSettingsAndClose = () => {
    saveSettings(settings);
    setShowSettings(false);
    appAlert('บันทึกการตั้งค่าแล้ว ✓');
  };

  const examples = isJuniorPrimary
    ? [
        'คอมพิวเตอร์มีส่วนประกอบอะไรบ้าง?',
        'วิธีใช้อินเทอร์เน็ตอย่างปลอดภัยทำยังไง?',
        'ช่วยอธิบายการเรียงลำดับขั้นตอนง่ายๆ หน่อย',
        'ช่วยใบ้โจทย์ใบงานข้อนี้หน่อยครับ',
      ]
    : [
        'อัลกอริทึมคืออะไร?',
        'อธิบาย Loop ใน Scratch',
        'AI ทำงานยังไง?',
        'ช่วยแก้ปัญหาเรื่อง...',
      ];

  return (
    <>
      <button
        type="button"
        className="ai-tutor-trigger"
        onClick={() => setOpen(true)}
        title="ถามครู AI"
        aria-label="เปิดหน้าต่างครู AI"
      >
        <Bot size={22} />
      </button>

      {open && createPortal(
        <div className="ai-overlay" onClick={() => setOpen(false)}>
          <div
            className="ai-modal"
            role="dialog"
            aria-modal="true"
            aria-label="ครู AI ผู้ช่วยการเรียน"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ai-head">
              <div className="ai-head-info">
                <Bot size={20} />
                <strong>ครู AI</strong>
                <span className="ai-status" aria-hidden="true">●</span>
                <small>พร้อมช่วยตอบ</small>
              </div>
              <div className="ai-head-actions">
                <button type="button" onClick={handleClear} title="ล้างประวัติแชท" aria-label="ล้างประวัติแชท"><Trash2 size={16} /></button>
                {isVerifiedTeacher && (
                  <button type="button" onClick={() => setShowSettings(true)} title="ตั้งค่า (ครูเท่านั้น)" aria-label="ตั้งค่าครู AI"><Settings size={16} /></button>
                )}
                <button type="button" onClick={() => setOpen(false)} title="ปิดหน้าต่าง" aria-label="ปิดหน้าต่างครู AI"><X size={18} /></button>
              </div>
            </div>

            <div className="ai-messages" ref={scrollRef}>
              {messages.length === 0 && (
                <div className="ai-welcome">
                  <Sparkles size={32} color="#f59e0b" />
                  <h3>สวัสดี! ฉันคือครู AI 🤖</h3>
                  <p>ถามอะไรเกี่ยวกับวิทยาการคำนวณ เทคโนโลยี หรือ AI ได้เลยครับ</p>
                  <div className="ai-examples">
                    {examples.map((ex, i) => (
                      <button type="button" key={i} onClick={() => setInput(ex)}>{ex}</button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m) => (
                <div key={m.id} className={`ai-msg ai-msg-${m.role}`}>
                  <div className="ai-msg-avatar">
                    {m.role === 'user' ? '👤' : '🤖'}
                  </div>
                  <div className="ai-msg-bubble">{m.content}</div>
                </div>
              ))}
              {loading && (
                <div className="ai-msg ai-msg-assistant">
                  <div className="ai-msg-avatar">🤖</div>
                  <div className="ai-msg-bubble loading">
                    <span></span><span></span><span></span>
                  </div>
                </div>
              )}
              {errorMsg && (
                <div className="ai-error-box" role="alert">
                  <span>{errorMsg}</span>
                  {lastFailedPrompt && (
                    <button type="button" className="ai-retry-btn" onClick={() => void send(lastFailedPrompt)}>
                      ลองส่งใหม่
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="ai-input-row">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKey}
                placeholder="พิมพ์คำถาม..."
                aria-label="พิมพ์คำถามถึงครู AI"
                rows={2}
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={loading || !input.trim()}
                className="ai-send"
                aria-label="ส่งคำถามถึงครู AI"
                title="ส่งคำถาม"
              >
                <Send size={18} />
              </button>
            </div>
          </div>

          {/* Settings modal — เฉพาะครูที่ยืนยันตัวตนกับ Firebase แล้วเท่านั้น (ไม่รับ API key ฝั่งเบราว์เซอร์) */}
          {showSettings && isVerifiedTeacher && (
            <div className="ai-settings-overlay" onClick={() => setShowSettings(false)}>
              <div className="ai-settings-modal" onClick={(e) => e.stopPropagation()}>
                <h3>⚙️ ตั้งค่า AI Tutor (สำหรับครู)</h3>
                <p style={{ fontSize: '0.85rem', color: '#6b7280' }}>
                  Anthropic API Key ถูกเก็บอย่างปลอดภัยฝั่งเซิร์ฟเวอร์ (Vercel Environment Variable: <code>ANTHROPIC_API_KEY</code>) เพื่อไม่ให้นักเรียนอ่านคีย์จากเบราว์เซอร์ได้
                </p>
                <div className="ai-settings-field">
                  <label>Model</label>
                  <select value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })}>
                    <option value="claude-haiku-4-5-20251001">Claude Haiku 4.5 (เร็ว ราคาถูก)</option>
                    <option value="claude-sonnet-4-6">Claude Sonnet 4.6 (สมดุล)</option>
                    <option value="claude-opus-4-7">Claude Opus 4.7 (ฉลาดสุด)</option>
                    <option value="claude-opus-4-8">Claude Opus 4.8 (รุ่นใหม่ล่าสุด)</option>
                  </select>
                </div>
                <div className="ai-settings-field">
                  <label>System Prompt</label>
                  <textarea
                    value={settings.systemPrompt}
                    onChange={(e) => setSettings({ ...settings, systemPrompt: e.target.value })}
                    rows={6}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn-secondary" onClick={() => setShowSettings(false)}>ยกเลิก</button>
                  <button className="btn-primary" onClick={saveSettingsAndClose}>บันทึก</button>
                </div>
              </div>
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
};

export default AITutor;
