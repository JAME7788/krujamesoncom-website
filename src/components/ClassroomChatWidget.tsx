import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ExternalLink,
  Link2,
  Lock,
  Megaphone,
  MessageCircle,
  Pin,
  Send,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { appConfirm } from '../services/appDialogService';
import { isAdminPortalUser, isExternalVisitor } from '../services/userAccessService';
import { isInternalAppUrl, normalizeSafeUrl, parseTextWithLinks } from '../services/announcementService';
import { allClassrooms2569 } from '../data/students2569';
import {
  clearClassroomBroadcast,
  deleteChatMessage,
  getQuickLinkPresets,
  GLOBAL_CHAT_ROOM_ID,
  MAX_CHAT_MESSAGE_LENGTH,
  pinChatMessage,
  sendChatMessage,
  sendClassroomBroadcast,
  subscribeChatMessages,
  subscribeChatRoomMeta,
  toChatRoomId,
  toggleChatLock,
} from '../services/classroomChatService';
import type {
  BroadcastKind,
  ClassroomBroadcastItem,
  ClassroomChatMessage,
  ClassroomChatRoomMeta,
} from '../services/classroomChatService';
import './ClassroomChatWidget.css';

const READ_AT_PREFIX = 'kj_chat_read_at_v1_';
const DISMISSED_BROADCAST_KEY = 'kj_dismissed_broadcast_ids_v1';

const getLastReadAt = (roomId: string): number => {
  try {
    return Number(localStorage.getItem(`${READ_AT_PREFIX}${roomId}`) || '0');
  } catch {
    return 0;
  }
};

const markRoomRead = (roomId: string, ts = Date.now()) => {
  try {
    localStorage.setItem(`${READ_AT_PREFIX}${roomId}`, String(ts));
  } catch {
    // ignore
  }
};

const getDismissedBroadcasts = (): string[] => {
  try {
    const raw = localStorage.getItem(DISMISSED_BROADCAST_KEY);
    return raw ? JSON.parse(raw) as string[] : [];
  } catch {
    return [];
  }
};

const saveDismissedBroadcast = (id: string) => {
  try {
    const next = [...getDismissedBroadcasts().filter((item) => item !== id), id].slice(-40);
    localStorage.setItem(DISMISSED_BROADCAST_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
};

const formatClock = (ts: number): string => {
  try {
    return new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const renderChatText = (text: string, onInternalNavigate?: () => void) => {
  const segments = parseTextWithLinks(text);
  return segments.map((seg, idx) => {
    if (seg.type === 'link' && seg.href) {
      if (seg.isInternal) {
        return (
          <Link key={idx} to={seg.href} className="ccw-inline-link" onClick={onInternalNavigate}>
            {seg.value}
          </Link>
        );
      }
      return (
        <a key={idx} href={seg.href} target="_blank" rel="noopener noreferrer" className="ccw-inline-link">
          {seg.value}
        </a>
      );
    }
    return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
  });
};

const ClassroomChatWidget: React.FC = () => {
  const { user } = useAuth();
  const isTeacher = isAdminPortalUser(user);
  const isVisitor = isExternalVisitor(user);

  const studentRoomId = user?.classroom && !isTeacher && !isVisitor
    ? toChatRoomId(user.classroom)
    : GLOBAL_CHAT_ROOM_ID;
  const defaultRoomId = isTeacher ? GLOBAL_CHAT_ROOM_ID : studentRoomId;

  const [open, setOpen] = useState(false);

  // กด Escape ปิดหน้าต่างแชท
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [mountNow] = useState(() => Date.now());
  const activeRoom = selectedRoom && (isTeacher || selectedRoom === GLOBAL_CHAT_ROOM_ID || selectedRoom === studentRoomId)
    ? selectedRoom
    : defaultRoomId;
  const setActiveRoom = (roomId: string) => setSelectedRoom(roomId);
  const [composerTab, setComposerTab] = useState<'chat' | 'broadcast'>('chat');

  const [globalMeta, setGlobalMeta] = useState<ClassroomChatRoomMeta>({ roomId: GLOBAL_CHAT_ROOM_ID, chatLocked: false, updatedAt: 0 });
  const [roomMeta, setRoomMeta] = useState<ClassroomChatRoomMeta>({ roomId: studentRoomId, chatLocked: false, updatedAt: 0 });
  const [messages, setMessages] = useState<ClassroomChatMessage[]>([]);
  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<string[]>(() => getDismissedBroadcasts());

  const [textInput, setTextInput] = useState('');
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastKind, setBroadcastKind] = useState<BroadcastKind>('link');
  const [showLinkAttach, setShowLinkAttach] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [readVersion, setReadVersion] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const presets = useMemo(() => getQuickLinkPresets(), []);

  // รับคำสั่งเปิดหน้าต่างแชท/ส่งสิ่งจากปุ่มลัดในหน้าครู
  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ roomId?: string; mode?: 'chat' | 'broadcast' }>).detail || {};
      if (detail.roomId) setSelectedRoom(toChatRoomId(detail.roomId));
      if (detail.mode && isTeacher) setComposerTab(detail.mode);
      setOpen(true);
    };
    window.addEventListener('kj-open-classroom-chat', onOpenEvent);
    return () => window.removeEventListener('kj-open-classroom-chat', onOpenEvent);
  }, [isTeacher]);

  // ฟัง metadata ของห้องรวม 'all' ตลอดเวลา (1 เอกสารเบา ๆ เพื่อรับ Broadcast สด)
  useEffect(() => {
    if (!user) return;
    return subscribeChatRoomMeta(GLOBAL_CHAT_ROOM_ID, setGlobalMeta);
  }, [user]);

  // ฟัง metadata ของห้องเรียนที่เลือก (หรือห้องของนักเรียนเอง)
  const watchedRoomId = open ? activeRoom : studentRoomId;
  useEffect(() => {
    if (!user || watchedRoomId === GLOBAL_CHAT_ROOM_ID) return;
    return subscribeChatRoomMeta(watchedRoomId, setRoomMeta);
  }, [user, watchedRoomId]);

  // โหลดข้อความล่าสุด 40 ข้อความเฉพาะตอนเปิดหน้าต่างแชท (ประหยัด Firestore reads!)
  useEffect(() => {
    if (!user || !open) return;
    const unsub = subscribeChatMessages(activeRoom, (list) => {
      setMessages(list);
      markRoomRead(activeRoom);
      setReadVersion((v) => v + 1);
    });
    return () => unsub();
  }, [user, open, activeRoom]);

  useEffect(() => {
    if (open) {
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      messagesEndRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
    }
  }, [messages.length, open]);

  if (!user) return null;

  const currentMeta = activeRoom === GLOBAL_CHAT_ROOM_ID ? globalMeta : roomMeta;

  // เลือก Broadcast ล่าสุดที่ยังไม่ถูกปิด (เทียบระหว่างห้องเรียนของฉันกับห้องรวมทุกห้อง)
  const candidateBroadcasts: ClassroomBroadcastItem[] = [
    globalMeta.activeBroadcast,
    studentRoomId !== GLOBAL_CHAT_ROOM_ID ? roomMeta.activeBroadcast : null,
  ]
    .filter((b): b is ClassroomBroadcastItem => Boolean(b && b.id))
    .filter((b) => !dismissedBroadcastIds.includes(b.id))
    .filter((b) => mountNow - b.createdAt < 12 * 60 * 60 * 1000) // แสดงเฉพาะของวันนี้ (12 ชม.)
    .sort((a, b) => b.createdAt - a.createdAt);

  const liveBroadcast = candidateBroadcasts[0] || null;

  // คำนวณจุดแดง unread
  void readVersion;
  const hasGlobalUnread = Boolean(globalMeta.lastMessageAt && globalMeta.lastMessageAt > getLastReadAt(GLOBAL_CHAT_ROOM_ID));
  const hasRoomUnread = Boolean(
    studentRoomId !== GLOBAL_CHAT_ROOM_ID
    && roomMeta.lastMessageAt
    && roomMeta.lastMessageAt > getLastReadAt(studentRoomId),
  );
  const hasUnread = !open && (hasGlobalUnread || hasRoomUnread);

  const roomOptions: Array<{ id: string; label: string }> = isTeacher
    ? [
        { id: GLOBAL_CHAT_ROOM_ID, label: '🌍 รวมทุกห้อง' },
        ...allClassrooms2569.map((c) => ({ id: c, label: `🏫 ห้อง ${c}` })),
      ]
    : studentRoomId !== GLOBAL_CHAT_ROOM_ID
      ? [
          { id: studentRoomId, label: `🏫 ห้อง ${studentRoomId}` },
          { id: GLOBAL_CHAT_ROOM_ID, label: '🌍 รวมทุกห้อง' },
        ]
      : [{ id: GLOBAL_CHAT_ROOM_ID, label: '🌍 รวมทุกห้อง' }];

  const applyPreset = (url: string) => {
    if (!url) return;
    const found = presets.find((p) => p.url === url);
    setLinkUrlInput(url);
    if (found) {
      const cleanName = found.label.replace(/^[^\s]+\s/, '');
      setLinkLabelInput(`เปิด ${cleanName}`);
      if (!broadcastTitle.trim()) setBroadcastTitle(found.label);
      setBroadcastKind(found.kind);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const rawLink = linkUrlInput.trim();
    if (isTeacher && rawLink && !normalizeSafeUrl(rawLink)) {
      setErrorMsg('ลิงก์ไม่ถูกต้อง กรุณาใส่ https://... หรือเส้นทางในเว็บเช่น /homework');
      return;
    }

    setSending(true);
    try {
      await sendChatMessage({
        roomId: activeRoom,
        senderId: user.id,
        senderName: isTeacher ? (user.name || 'ครูเจมส์') : `${user.name}${user.studentNumber ? ` (เลขที่ ${user.studentNumber})` : ''}`,
        senderClassroom: user.classroom,
        senderRole: isTeacher ? 'teacher' : (isVisitor ? 'visitor' : 'student'),
        text: textInput,
        linkUrl: isTeacher ? rawLink : undefined,
        linkLabel: isTeacher ? linkLabelInput.trim() : undefined,
        kind: isTeacher && rawLink ? broadcastKind : undefined,
      });
      setTextInput('');
      setLinkUrlInput('');
      setLinkLabelInput('');
      setShowLinkAttach(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งข้อความไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setSending(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTeacher) return;
    setErrorMsg('');
    const rawLink = linkUrlInput.trim();
    if (rawLink && !normalizeSafeUrl(rawLink)) {
      setErrorMsg('ลิงก์ไม่ถูกต้อง กรุณาใส่ https://... หรือเส้นทางในเว็บเช่น /games/coding-maze');
      return;
    }
    setSending(true);
    try {
      await sendClassroomBroadcast({
        roomId: activeRoom,
        title: broadcastTitle.trim() || linkLabelInput.trim() || 'แจ้งเตือนจากครูเจมส์',
        text: textInput.trim(),
        linkUrl: rawLink || undefined,
        linkLabel: linkLabelInput.trim() || 'เปิดเลย',
        kind: broadcastKind,
        senderId: user.id,
        senderName: user.name || 'ครูเจมส์',
        alsoPostToChat: true,
      });
      setBroadcastTitle('');
      setTextInput('');
      setLinkUrlInput('');
      setLinkLabelInput('');
      setComposerTab('chat');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งลิงก์ให้ทุกคนไม่สำเร็จ');
    } finally {
      setSending(false);
    }
  };

  const dismissBroadcast = (id: string) => {
    saveDismissedBroadcast(id);
    setDismissedBroadcastIds((prev) => [...prev, id]);
  };

  const handleToggleLock = async () => {
    if (!isTeacher) return;
    try {
      await toggleChatLock(activeRoom, !currentMeta.chatLocked);
    } catch {
      setErrorMsg('เปลี่ยนสถานะล็อกแชทไม่สำเร็จ');
    }
  };

  const handleClearBroadcast = async (roomId: string) => {
    if (!isTeacher) return;
    try {
      await clearClassroomBroadcast(roomId);
    } catch {
      setErrorMsg('ยกเลิกประกาศด่วนไม่สำเร็จ');
    }
  };

  return (
    <>
      {/* แถบเด้งสด "ครูส่งสิ่ง/ลิงก์ให้ทุกคน" แสดงทันทีไม่ว่านักเรียนอยู่หน้าไหน */}
      {liveBroadcast && (
        <aside className="ccw-broadcast-toast" role="status" aria-live="polite">
          <div className="ccw-broadcast-icon">
            <Megaphone size={18} />
          </div>
          <div className="ccw-broadcast-body">
            <div className="ccw-broadcast-kicker">
              <span>{liveBroadcast.senderName} ส่งถึง{liveBroadcast.roomId === GLOBAL_CHAT_ROOM_ID ? 'ทุกคน' : `ห้อง ${liveBroadcast.roomId}`}</span>
              <span>• {formatClock(liveBroadcast.createdAt)}</span>
            </div>
            <strong>{liveBroadcast.title}</strong>
            {liveBroadcast.text && <p>{liveBroadcast.text}</p>}
            <div className="ccw-broadcast-actions">
              {liveBroadcast.linkUrl && (
                isInternalAppUrl(liveBroadcast.linkUrl) ? (
                  <Link
                    to={liveBroadcast.linkUrl}
                    className="ccw-broadcast-cta"
                    onClick={() => dismissBroadcast(liveBroadcast.id)}
                  >
                    <span>{liveBroadcast.linkLabel || 'เปิดเลย'}</span>
                    <ArrowRight size={14} />
                  </Link>
                ) : (
                  <a
                    href={liveBroadcast.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ccw-broadcast-cta"
                    onClick={() => dismissBroadcast(liveBroadcast.id)}
                  >
                    <span>{liveBroadcast.linkLabel || 'เปิดลิงก์'}</span>
                    <ExternalLink size={14} />
                  </a>
                )
              )}
              <button
                type="button"
                className="ccw-broadcast-open-chat"
                onClick={() => {
                  setActiveRoom(liveBroadcast.roomId);
                  setOpen(true);
                }}
              >
                ดูในแชทห้อง
              </button>
              {isTeacher && (
                <button
                  type="button"
                  className="ccw-broadcast-stop"
                  onClick={() => void handleClearBroadcast(liveBroadcast.roomId)}
                  title="หยุดแสดงแถบนี้บนจอเด็กทุกคน"
                >
                  หยุดส่งให้ทุกคน
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            className="ccw-broadcast-close"
            onClick={() => dismissBroadcast(liveBroadcast.id)}
            aria-label="ปิดการแจ้งเตือน"
          >
            <X size={16} />
          </button>
        </aside>
      )}

      {/* ปุ่มลอยเปิดห้องแชทครู (อยู่เหนือปุ่ม AI Tutor ไม่ทับกัน) */}
      <button
        type="button"
        className={`ccw-trigger ${open ? 'is-open' : ''}`}
        onClick={() => {
          setOpen((v) => !v);
          markRoomRead(activeRoom);
          setReadVersion((v) => v + 1);
        }}
        title="แชทรวมกับครู & ลิงก์ด่วนห้องเรียน"
        aria-label="เปิดแชทรวมกับครู"
      >
        <MessageCircle size={23} />
        <span className="ccw-trigger-label">{isTeacher ? 'แชท/ส่งงาน' : 'แชทครู'}</span>
        {hasUnread && <span className="ccw-unread-dot" aria-label="มีข้อความใหม่" />}
      </button>

      {/* หน้าต่างแชทรวมกับครู & ส่งสิ่งให้ทุกคน */}
      {open && (
        <div className="ccw-overlay" onClick={() => setOpen(false)}>
          <section
            className="ccw-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="แชทรวมห้องเรียนกับครูเจมส์"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="ccw-head">
              <div className="ccw-head-title">
                <MessageCircle size={20} />
                <div>
                  <strong>แชทรวมห้องเรียน & ส่งลิงก์</strong>
                  <small>
                    {activeRoom === GLOBAL_CHAT_ROOM_ID ? 'ทุกห้องเรียน' : `ห้อง ${activeRoom}`}
                    {currentMeta.chatLocked ? ' • 🔒 ล็อกการพิมพ์ชั่วคราว' : ' • 🟢 เปิดคุยกับครู'}
                  </small>
                </div>
              </div>
              <div className="ccw-head-actions">
                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => void handleToggleLock()}
                    title={currentMeta.chatLocked ? 'ปลดล็อกให้เด็กพิมพ์ได้' : 'ล็อกแชทชั่วคราว (เด็กอ่าน/รับลิงก์ได้อย่างเดียว)'}
                    aria-label={currentMeta.chatLocked ? 'ปลดล็อกแชท' : 'ล็อกแชท'}
                  >
                    {currentMeta.chatLocked ? <Unlock size={16} /> : <Lock size={16} />}
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label="ปิดแชท">
                  <X size={18} />
                </button>
              </div>
            </header>

            {/* แถบเลือกห้อง + สลับโหมดครู (แชท / ส่งให้ทุกคน) */}
            <div className="ccw-room-bar">
              {isTeacher ? (
                <select
                  className="ccw-room-select"
                  value={activeRoom}
                  onChange={(e) => setActiveRoom(e.target.value)}
                  aria-label="เลือกห้องแชท"
                >
                  {roomOptions.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              ) : (
                <div className="ccw-room-pills">
                  {roomOptions.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={activeRoom === r.id ? 'active' : ''}
                      onClick={() => setActiveRoom(r.id)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              )}

              {isTeacher && (
                <div className="ccw-mode-switch">
                  <button
                    type="button"
                    className={composerTab === 'chat' ? 'active' : ''}
                    onClick={() => setComposerTab('chat')}
                  >
                    💬 แชท
                  </button>
                  <button
                    type="button"
                    className={composerTab === 'broadcast' ? 'active' : ''}
                    onClick={() => setComposerTab('broadcast')}
                  >
                    📣 ส่งให้ทุกคน
                  </button>
                </div>
              )}
            </div>

            {/* ข้อความปักหมุดด้านบน */}
            {currentMeta.pinnedText && (
              <div className="ccw-pinned-bar">
                <Pin size={14} className="ccw-pin-icon" />
                <div className="ccw-pinned-content">
                  <span>{currentMeta.pinnedText}</span>
                  {currentMeta.pinnedLinkUrl && (
                    isInternalAppUrl(currentMeta.pinnedLinkUrl) ? (
                      <Link to={currentMeta.pinnedLinkUrl} className="ccw-pinned-link" onClick={() => setOpen(false)}>
                        {currentMeta.pinnedLinkLabel || 'เปิดลิงก์'} →
                      </Link>
                    ) : (
                      <a href={currentMeta.pinnedLinkUrl} target="_blank" rel="noopener noreferrer" className="ccw-pinned-link">
                        {currentMeta.pinnedLinkLabel || 'เปิดลิงก์'} ↗
                      </a>
                    )
                  )}
                </div>
                {isTeacher && (
                  <button
                    type="button"
                    className="ccw-unpin-btn"
                    onClick={() => void pinChatMessage(activeRoom, null)}
                    title="ยกเลิกปักหมุด"
                    aria-label="ยกเลิกปักหมุด"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {/* โหมดครู: ส่งสิ่ง/ลิงก์เด้งขึ้นจอทุกคนทันที */}
            {isTeacher && composerTab === 'broadcast' ? (
              <form className="ccw-broadcast-form" onSubmit={(e) => void handleSendBroadcast(e)}>
                <div className="ccw-bf-banner">
                  <Megaphone size={16} />
                  <span>
                    ส่งเด้งขึ้นหน้าจอ<strong>{activeRoom === GLOBAL_CHAT_ROOM_ID ? 'นักเรียนทุกห้อง' : `นักเรียนห้อง ${activeRoom}`}</strong>ทันที + โพสต์ลงแชทให้อัตโนมัติ
                  </span>
                </div>

                <label>
                  เลือกทางลัดในเว็บ (1 คลิก)
                  <select value="" onChange={(e) => applyPreset(e.target.value)}>
                    <option value="">-- เลือกบทเรียน / เกม / ใบงาน / Live Quiz --</option>
                    {presets.map((p) => (
                      <option key={p.url} value={p.url}>{p.label}</option>
                    ))}
                  </select>
                </label>

                <label>
                  หัวข้อที่จะเด้งบนจอเด็ก *
                  <input
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    placeholder="เช่น เปิดทำใบงานหน่วยที่ 2 หรือเข้าเกม Coding Maze"
                    maxLength={140}
                  />
                </label>

                <label>
                  ลิงก์เว็บ / Google Drive / YouTube / เส้นทางในเว็บ
                  <input
                    value={linkUrlInput}
                    onChange={(e) => setLinkUrlInput(e.target.value)}
                    placeholder="https://... หรือ /homework"
                  />
                </label>

                <div className="ccw-bf-row">
                  <label>
                    ชื่อปุ่มกด
                    <input
                      value={linkLabelInput}
                      onChange={(e) => setLinkLabelInput(e.target.value)}
                      placeholder="เปิดเลย"
                      maxLength={40}
                    />
                  </label>
                  <label>
                    ประเภท
                    <select value={broadcastKind} onChange={(e) => setBroadcastKind(e.target.value as BroadcastKind)}>
                      <option value="link">🔗 ลิงก์/ไฟล์</option>
                      <option value="lesson">📚 บทเรียน</option>
                      <option value="homework">📝 ใบงาน/การบ้าน</option>
                      <option value="game">🎮 เกมฝึก</option>
                      <option value="quiz">🧪 ข้อสอบ/ควิซ</option>
                      <option value="notice">📣 แจ้งเตือน</option>
                    </select>
                  </label>
                </div>

                <label>
                  คำอธิบายเพิ่มเติม (ไม่บังคับ)
                  <textarea
                    rows={2}
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    placeholder="เช่น ทำเสร็จแล้วกดส่งภายในคาบนี้ครับ"
                    maxLength={300}
                  />
                </label>

                {errorMsg && <div className="ccw-error">{errorMsg}</div>}

                <button type="submit" className="ccw-bf-submit" disabled={sending}>
                  <Megaphone size={16} /> {sending ? 'กำลังส่ง...' : 'ส่งเด้งให้ทุกคนทันที'}
                </button>
              </form>
            ) : (
              <>
                {/* รายการข้อความแชท */}
                <div className="ccw-messages">
                  {messages.length === 0 ? (
                    <div className="ccw-empty">
                      <MessageCircle size={36} />
                      <strong>ยังไม่มีข้อความในห้องนี้</strong>
                      <p>
                        {isTeacher
                          ? 'พิมพ์ทักทาย แนบลิงก์ หรือกดแท็บ "📣 ส่งให้ทุกคน" เพื่อส่งงานเด้งขึ้นจอเด็กได้เลย'
                          : 'มีคำถามเรื่องบทเรียน ใบงาน หรือเกม พิมพ์ถามครูเจมส์ตรงนี้ได้เลยครับ'}
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderId === user.id;
                      const fromTeacher = msg.senderRole === 'teacher';
                      const safeLink = normalizeSafeUrl(msg.linkUrl);
                      return (
                        <div
                          key={msg.id}
                          className={`ccw-msg ${fromTeacher ? 'is-teacher' : ''} ${isMine ? 'is-mine' : ''}`}
                        >
                          <div className="ccw-msg-meta">
                            <span className="ccw-sender">
                              {fromTeacher ? '👨‍🏫 ' : ''}
                              {msg.senderName}
                              {!fromTeacher && msg.senderClassroom && activeRoom === GLOBAL_CHAT_ROOM_ID
                                ? ` • ${msg.senderClassroom}`
                                : ''}
                            </span>
                            <span className="ccw-time">{formatClock(msg.createdAt)}</span>
                            {isTeacher && (
                              <span className="ccw-mod-btns">
                                <button
                                  type="button"
                                  title="ปักหมุดข้อความนี้"
                                  aria-label="ปักหมุดข้อความนี้"
                                  onClick={() => void pinChatMessage(activeRoom, msg)}
                                >
                                  <Pin size={13} />
                                </button>
                                <button
                                  type="button"
                                  title="ลบข้อความนี้"
                                  aria-label="ลบข้อความนี้"
                                  onClick={async () => {
                                    if (!await appConfirm('ลบข้อความนี้ออกจากแชทห้องเรียน?')) return;
                                    await deleteChatMessage(activeRoom, msg.id);
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </span>
                            )}
                          </div>
                          <div className="ccw-bubble">
                            <div className="ccw-bubble-text">
                              {renderChatText(msg.text, () => setOpen(false))}
                            </div>
                            {safeLink && (
                              isInternalAppUrl(safeLink) ? (
                                <Link
                                  to={safeLink}
                                  className="ccw-link-card"
                                  onClick={() => setOpen(false)}
                                >
                                  <Link2 size={15} />
                                  <span>{msg.linkLabel || 'เปิดหน้านี้ในเว็บ'}</span>
                                  <ArrowRight size={14} />
                                </Link>
                              ) : (
                                <a
                                  href={safeLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ccw-link-card"
                                >
                                  <Link2 size={15} />
                                  <span>{msg.linkLabel || 'เปิดลิงก์ที่แนบ'}</span>
                                  <ExternalLink size={14} />
                                </a>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* แถบพิมพ์ข้อความ */}
                <form className="ccw-composer" onSubmit={(e) => void handleSendChat(e)}>
                  {errorMsg && <div className="ccw-error">{errorMsg}</div>}

                  {isTeacher && showLinkAttach && (
                    <div className="ccw-attach-box">
                      <select value="" onChange={(e) => applyPreset(e.target.value)}>
                        <option value="">เลือกทางลัดในเว็บ...</option>
                        {presets.map((p) => (
                          <option key={p.url} value={p.url}>{p.label}</option>
                        ))}
                      </select>
                      <input
                        value={linkUrlInput}
                        onChange={(e) => setLinkUrlInput(e.target.value)}
                        placeholder="วางลิงก์ https://... หรือ /games/..."
                      />
                      <input
                        value={linkLabelInput}
                        onChange={(e) => setLinkLabelInput(e.target.value)}
                        placeholder="ชื่อปุ่ม (เช่น เปิดแบบฟอร์ม)"
                      />
                    </div>
                  )}

                  {!isTeacher && currentMeta.chatLocked ? (
                    <div className="ccw-locked-notice">
                      <Lock size={15} /> ขณะนี้ครูเจมส์ล็อกช่องพิมพ์ชั่วคราว (ยังอ่านข้อความและคลิกลิงก์จากครูได้ปกติ)
                    </div>
                  ) : (
                    <div className="ccw-input-row">
                      {isTeacher && (
                        <button
                          type="button"
                          className={`ccw-attach-btn ${showLinkAttach ? 'active' : ''}`}
                          onClick={() => setShowLinkAttach((v) => !v)}
                          title="แนบลิงก์/งาน"
                          aria-label="แนบลิงก์"
                        >
                          <Link2 size={17} />
                        </button>
                      )}
                      <input
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder={isTeacher ? 'พิมพ์ข้อความถึงนักเรียน...' : 'พิมพ์คำถามถึงครูเจมส์...'}
                        aria-label={isTeacher ? 'พิมพ์ข้อความถึงนักเรียน' : 'พิมพ์คำถามถึงครูเจมส์'}
                        maxLength={MAX_CHAT_MESSAGE_LENGTH}
                        disabled={sending}
                      />
                      <button
                        type="submit"
                        className="ccw-send-btn"
                        aria-label="ส่งข้อความ"
                        title="ส่งข้อความ"
                        disabled={sending || (!textInput.trim() && !linkUrlInput.trim())}
                      >
                        <Send size={17} />
                      </button>
                    </div>
                  )}
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
};

export default ClassroomChatWidget;
