// ระบบแชทรวมกับครู & ส่งลิงก์/สิ่งของให้ทุกคนแบบเรียลไทม์ (ออกแบบประหยัดโควตา Firestore)
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import { normalizeSafeUrl } from './announcementService';
import { gamesCatalog } from '../data/gamesCatalog';

export const GLOBAL_CHAT_ROOM_ID = 'all';
export const MAX_CHAT_MESSAGE_LENGTH = 400;
export const STUDENT_CHAT_COOLDOWN_MS = 3000;

export type ChatSenderRole = 'teacher' | 'student' | 'visitor';
export type BroadcastKind = 'link' | 'lesson' | 'game' | 'homework' | 'quiz' | 'notice';

export interface ClassroomChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderClassroom?: string;
  senderRole: ChatSenderRole;
  text: string;
  linkUrl?: string;
  linkLabel?: string;
  kind?: BroadcastKind;
  createdAt: number;
}

export interface ClassroomBroadcastItem {
  id: string;
  roomId: string;
  title: string;
  text: string;
  linkUrl?: string;
  linkLabel?: string;
  kind: BroadcastKind;
  senderName: string;
  createdAt: number;
}

export interface ClassroomChatRoomMeta {
  roomId: string;
  chatLocked: boolean;
  pinnedMessageId?: string;
  pinnedText?: string;
  pinnedLinkUrl?: string;
  pinnedLinkLabel?: string;
  lastMessageAt?: number;
  lastMessagePreview?: string;
  lastSenderName?: string;
  activeBroadcast?: ClassroomBroadcastItem | null;
  updatedAt: number;
}

export interface QuickLinkPreset {
  group: string;
  label: string;
  url: string;
  kind: BroadcastKind;
}

const ROOMS_COLLECTION = 'classroomChatRooms';
const META_CACHE_PREFIX = 'kj_chat_meta_v1_';
const MSG_CACHE_PREFIX = 'kj_chat_msgs_v1_';
const LAST_SENT_KEY = 'kj_chat_last_sent_at';
const CHAT_EVENT = 'kj-classroom-chat-updated';

type LocalChatListener = (roomId: string, type: 'meta' | 'messages') => void;
const localChatListeners = new Set<LocalChatListener>();
const emitLocalChatUpdate = (roomId: string, type: 'meta' | 'messages') => {
  for (const listener of localChatListeners) {
    try { listener(roomId, type); } catch { /* ignore */ }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHAT_EVENT, { detail: { roomId, type } }));
  }
};

const firebaseAvailable = (): boolean => Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID);
const makeId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// คำไม่สุภาพพื้นฐานสำหรับกรองในแชทนักเรียน
const BLOCKED_WORDS = ['ควย', 'เหี้ย', 'สัส', 'เย็ด', 'หี', 'มึง', 'กู', 'fuck', 'shit'];

export const sanitizeChatText = (raw: string): string => {
  let text = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
  for (const word of BLOCKED_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(escaped, 'gi'), '***');
  }
  return text;
};

const stripUndefined = <T extends object>(obj: T): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
};

export const toChatRoomId = (classroom?: string): string => {
  if (!classroom || classroom === 'all' || classroom === 'ทุกห้อง') return GLOBAL_CHAT_ROOM_ID;
  return classroom.trim();
};

export const getQuickLinkPresets = (): QuickLinkPreset[] => [
  { group: 'หน้าหลักในเว็บ', label: '📝 หน้าส่งใบงาน/การบ้าน', url: '/homework', kind: 'homework' },
  { group: 'หน้าหลักในเว็บ', label: '📡 เข้าร่วม Live Quiz สด', url: '/live', kind: 'quiz' },
  { group: 'หน้าหลักในเว็บ', label: '📚 คลังบทเรียนทั้งหมด', url: '/courses', kind: 'lesson' },
  { group: 'หน้าหลักในเว็บ', label: '🤖 คอร์ส AI Vibe Coding', url: '/courses/ai-vibe-coding', kind: 'lesson' },
  { group: 'หน้าหลักในเว็บ', label: '🧪 คลังข้อสอบมาตรฐาน ว 4.2', url: '/quiz', kind: 'quiz' },
  { group: 'หน้าหลักในเว็บ', label: '🎮 คลังเกมฝึกทักษะ', url: '/games', kind: 'game' },
  { group: 'หน้าหลักในเว็บ', label: '🧊 ห้องเรียน 3 มิติ (/world)', url: '/world', kind: 'lesson' },
  { group: 'หน้าหลักในเว็บ', label: '💡 หลักการเขียนโค้ด (Coding Principles)', url: '/coding-principles', kind: 'lesson' },
  ...gamesCatalog.slice(0, 20).map((g) => ({
    group: 'เกมฝึกทักษะยอดนิยม',
    label: `${g.emoji} ${g.title}`,
    url: g.path,
    kind: 'game' as BroadcastKind,
  })),
];

const readMetaCache = (roomId: string): ClassroomChatRoomMeta => {
  try {
    const raw = localStorage.getItem(`${META_CACHE_PREFIX}${roomId}`);
    if (raw) return JSON.parse(raw) as ClassroomChatRoomMeta;
  } catch {
    // ignore
  }
  return { roomId, chatLocked: false, updatedAt: 0 };
};

const writeMetaCache = (meta: ClassroomChatRoomMeta) => {
  try {
    localStorage.setItem(`${META_CACHE_PREFIX}${meta.roomId}`, JSON.stringify(meta));
  } catch {
    // ignore
  }
  emitLocalChatUpdate(meta.roomId, 'meta');
};

const readMsgCache = (roomId: string): ClassroomChatMessage[] => {
  try {
    const raw = localStorage.getItem(`${MSG_CACHE_PREFIX}${roomId}`);
    return raw ? JSON.parse(raw) as ClassroomChatMessage[] : [];
  } catch {
    return [];
  }
};

const writeMsgCache = (roomId: string, messages: ClassroomChatMessage[]) => {
  try {
    localStorage.setItem(`${MSG_CACHE_PREFIX}${roomId}`, JSON.stringify(messages.slice(-50)));
  } catch {
    // ignore
  }
  emitLocalChatUpdate(roomId, 'messages');
};

/** ฟัง metadata เบา ๆ ของห้องแชท (1 เอกสารต่อห้อง — ใช้แสดงจุดแดง unread และแถบ Broadcast สดโดยไม่โหลดข้อความทั้งหมด) */
export const subscribeChatRoomMeta = (
  roomId: string,
  onMeta: (meta: ClassroomChatRoomMeta) => void,
): (() => void) => {
  const safeRoom = toChatRoomId(roomId);
  onMeta(readMetaCache(safeRoom));

  const onLocalMem: LocalChatListener = (changedRoom, type) => {
    if (type === 'meta' && changedRoom === safeRoom) {
      onMeta(readMetaCache(safeRoom));
    }
  };
  localChatListeners.add(onLocalMem);

  const onLocal = (ev: Event) => {
    const detail = (ev as CustomEvent<{ roomId?: string }>).detail;
    if (!detail?.roomId || detail.roomId === safeRoom) {
      onMeta(readMetaCache(safeRoom));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(CHAT_EVENT, onLocal);
  }

  let unsub: (() => void) | null = null;
  if (firebaseAvailable()) {
    try {
      unsub = onSnapshot(
        doc(db, ROOMS_COLLECTION, safeRoom),
        (snap) => {
          const meta: ClassroomChatRoomMeta = snap.exists()
            ? ({ roomId: safeRoom, chatLocked: false, ...(snap.data() as Partial<ClassroomChatRoomMeta>) } as ClassroomChatRoomMeta)
            : { roomId: safeRoom, chatLocked: false, updatedAt: 0 };
          try {
            localStorage.setItem(`${META_CACHE_PREFIX}${safeRoom}`, JSON.stringify(meta));
          } catch {
            // ignore
          }
          onMeta(meta);
        },
        (error) => {
          console.warn('subscribeChatRoomMeta failed:', error);
          onMeta(readMetaCache(safeRoom));
        },
      );
    } catch {
      onMeta(readMetaCache(safeRoom));
    }
  }

  return () => {
    localChatListeners.delete(onLocalMem);
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHAT_EVENT, onLocal);
    }
    if (unsub) unsub();
  };
};

/** ฟังข้อความล่าสุด 40 ข้อความ (เปิดเฉพาะตอนเปิดหน้าต่างแชทเพื่อประหยัด Firestore reads) */
export const subscribeChatMessages = (
  roomId: string,
  onMessages: (messages: ClassroomChatMessage[]) => void,
  maxItems = 40,
): (() => void) => {
  const safeRoom = toChatRoomId(roomId);
  onMessages(readMsgCache(safeRoom));

  const onLocalMem: LocalChatListener = (changedRoom, type) => {
    if (type === 'messages' && changedRoom === safeRoom) {
      onMessages(readMsgCache(safeRoom));
    }
  };
  localChatListeners.add(onLocalMem);

  const onLocal = (ev: Event) => {
    const detail = (ev as CustomEvent<{ roomId?: string }>).detail;
    if (!detail?.roomId || detail.roomId === safeRoom) {
      onMessages(readMsgCache(safeRoom));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(CHAT_EVENT, onLocal);
  }

  let unsub: (() => void) | null = null;
  if (firebaseAvailable()) {
    try {
      const q = query(
        collection(db, ROOMS_COLLECTION, safeRoom, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(maxItems),
      );
      unsub = onSnapshot(
        q,
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as ClassroomChatMessage)
            .sort((a, b) => a.createdAt - b.createdAt);
          try {
            localStorage.setItem(`${MSG_CACHE_PREFIX}${safeRoom}`, JSON.stringify(list));
          } catch {
            // ignore
          }
          onMessages(list);
        },
        (error) => {
          console.warn('subscribeChatMessages failed:', error);
          onMessages(readMsgCache(safeRoom));
        },
      );
    } catch {
      onMessages(readMsgCache(safeRoom));
    }
  }

  return () => {
    localChatListeners.delete(onLocalMem);
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHAT_EVENT, onLocal);
    }
    if (unsub) unsub();
  };
};

export const checkStudentRateLimit = (now = Date.now()): number => {
  try {
    const last = Number(sessionStorage.getItem(LAST_SENT_KEY) || '0');
    const wait = STUDENT_CHAT_COOLDOWN_MS - (now - last);
    return wait > 0 ? wait : 0;
  } catch {
    return 0;
  }
};

export const sendChatMessage = async (input: {
  roomId: string;
  senderId: string;
  senderName: string;
  senderClassroom?: string;
  senderRole: ChatSenderRole;
  text: string;
  linkUrl?: string;
  linkLabel?: string;
  kind?: BroadcastKind;
}): Promise<ClassroomChatMessage> => {
  const safeRoom = toChatRoomId(input.roomId);
  const cleanedText = sanitizeChatText(input.text);
  const safeLink = normalizeSafeUrl(input.linkUrl);

  if (!cleanedText && !safeLink) {
    throw new Error('กรุณาพิมพ์ข้อความหรือแนบลิงก์ก่อนส่ง');
  }

  if (input.senderRole !== 'teacher') {
    const meta = readMetaCache(safeRoom);
    if (meta.chatLocked) {
      throw new Error('ขณะนี้ครูเจมส์ล็อกช่องแชทชั่วคราว');
    }
    const waitMs = checkStudentRateLimit();
    if (waitMs > 0) {
      throw new Error(`กรุณารอสักครู่ (${Math.ceil(waitMs / 1000)} วินาที) ก่อนส่งข้อความถัดไป`);
    }
    try {
      sessionStorage.setItem(LAST_SENT_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  }

  const msg: ClassroomChatMessage = stripUndefined({
    id: makeId(),
    roomId: safeRoom,
    senderId: input.senderId.slice(0, 120),
    senderName: input.senderName.slice(0, 120),
    senderClassroom: input.senderClassroom?.slice(0, 20),
    senderRole: input.senderRole,
    text: cleanedText || (safeLink ? (input.linkLabel?.trim() || 'แนบลิงก์ให้เปิดดู') : ''),
    linkUrl: input.senderRole === 'teacher' ? safeLink : undefined,
    linkLabel: input.senderRole === 'teacher' && safeLink ? (input.linkLabel?.trim() || undefined) : undefined,
    kind: input.senderRole === 'teacher' ? (input.kind || (safeLink ? 'link' : 'notice')) : undefined,
    createdAt: Date.now(),
  });

  if (firebaseAvailable()) {
    await setDoc(doc(db, ROOMS_COLLECTION, safeRoom, 'messages', msg.id), msg);
    // ครูเท่านั้นที่อัปเดต room meta บน Firestore (เพื่อให้กฎ security แน่นหนา)
    if (input.senderRole === 'teacher') {
      const currentMeta = readMetaCache(safeRoom);
      const nextMeta: ClassroomChatRoomMeta = stripUndefined({
        ...currentMeta,
        roomId: safeRoom,
        lastMessageAt: msg.createdAt,
        lastMessagePreview: msg.text.slice(0, 100),
        lastSenderName: msg.senderName,
        updatedAt: msg.createdAt,
      });
      await setDoc(doc(db, ROOMS_COLLECTION, safeRoom), nextMeta, { merge: true });
      writeMetaCache(nextMeta);
    }
  }

  const cached = readMsgCache(safeRoom);
  writeMsgCache(safeRoom, [...cached.filter((m) => m.id !== msg.id), msg]);
  if (input.senderRole !== 'teacher') {
    const currentMeta = readMetaCache(safeRoom);
    writeMetaCache({
      ...currentMeta,
      roomId: safeRoom,
      lastMessageAt: msg.createdAt,
      lastMessagePreview: msg.text.slice(0, 100),
      lastSenderName: msg.senderName,
      updatedAt: msg.createdAt,
    });
  }
  return msg;
};

/** ครูส่งลิงก์ / ใบงาน / เกม / ข้อความสำคัญ เด้งขึ้นจอทุกคนในห้องทันที + ลงในแชทด้วย */
export const sendClassroomBroadcast = async (input: {
  roomId: string;
  title: string;
  text?: string;
  linkUrl?: string;
  linkLabel?: string;
  kind?: BroadcastKind;
  senderId: string;
  senderName: string;
  alsoPostToChat?: boolean;
}): Promise<ClassroomBroadcastItem> => {
  const safeRoom = toChatRoomId(input.roomId);
  const safeLink = normalizeSafeUrl(input.linkUrl);
  const title = input.title.trim().slice(0, 140);
  const text = (input.text || '').trim().slice(0, 300);
  if (!title && !safeLink) {
    throw new Error('กรุณากรอกหัวข้อหรือลิงก์ที่ต้องการส่งให้ทุกคน');
  }

  const now = Date.now();
  const broadcast: ClassroomBroadcastItem = stripUndefined({
    id: makeId(),
    roomId: safeRoom,
    title: title || input.linkLabel?.trim() || 'ลิงก์ด่วนจากครูเจมส์',
    text: text || (safeLink ? 'คลิกปุ่มด้านล่างเพื่อเปิดใช้งานพร้อมกันเลยครับ' : ''),
    linkUrl: safeLink,
    linkLabel: safeLink ? (input.linkLabel?.trim() || 'เปิดเลย') : undefined,
    kind: input.kind || (safeLink ? 'link' : 'notice'),
    senderName: input.senderName.slice(0, 120),
    createdAt: now,
  });

  const currentMeta = readMetaCache(safeRoom);
  const nextMeta: ClassroomChatRoomMeta = stripUndefined({
    ...currentMeta,
    roomId: safeRoom,
    activeBroadcast: broadcast,
    lastMessageAt: now,
    lastMessagePreview: `📣 ${broadcast.title}`.slice(0, 100),
    lastSenderName: broadcast.senderName,
    updatedAt: now,
  });

  if (firebaseAvailable()) {
    await setDoc(doc(db, ROOMS_COLLECTION, safeRoom), nextMeta, { merge: true });
  }
  writeMetaCache(nextMeta);

  if (input.alsoPostToChat !== false) {
    await sendChatMessage({
      roomId: safeRoom,
      senderId: input.senderId,
      senderName: input.senderName,
      senderRole: 'teacher',
      text: broadcast.text ? `📣 ${broadcast.title}\n${broadcast.text}` : `📣 ${broadcast.title}`,
      linkUrl: broadcast.linkUrl,
      linkLabel: broadcast.linkLabel,
      kind: broadcast.kind,
    });
  }

  return broadcast;
};

export const clearClassroomBroadcast = async (roomId: string): Promise<void> => {
  const safeRoom = toChatRoomId(roomId);
  const currentMeta = readMetaCache(safeRoom);
  const nextMeta: ClassroomChatRoomMeta = {
    ...currentMeta,
    roomId: safeRoom,
    activeBroadcast: null,
    updatedAt: Date.now(),
  };
  if (firebaseAvailable()) {
    await setDoc(doc(db, ROOMS_COLLECTION, safeRoom), nextMeta, { merge: true });
  }
  writeMetaCache(nextMeta);
};

export const toggleChatLock = async (roomId: string, locked: boolean): Promise<void> => {
  const safeRoom = toChatRoomId(roomId);
  const currentMeta = readMetaCache(safeRoom);
  const nextMeta: ClassroomChatRoomMeta = {
    ...currentMeta,
    roomId: safeRoom,
    chatLocked: locked,
    updatedAt: Date.now(),
  };
  if (firebaseAvailable()) {
    await setDoc(doc(db, ROOMS_COLLECTION, safeRoom), nextMeta, { merge: true });
  }
  writeMetaCache(nextMeta);
};

export const pinChatMessage = async (
  roomId: string,
  message: ClassroomChatMessage | null,
): Promise<void> => {
  const safeRoom = toChatRoomId(roomId);
  const currentMeta = readMetaCache(safeRoom);
  const nextMeta: ClassroomChatRoomMeta = {
    ...currentMeta,
    roomId: safeRoom,
    pinnedMessageId: message ? message.id : '',
    pinnedText: message ? message.text.slice(0, 240) : '',
    pinnedLinkUrl: message?.linkUrl || '',
    pinnedLinkLabel: message?.linkLabel || '',
    updatedAt: Date.now(),
  };
  if (firebaseAvailable()) {
    await setDoc(doc(db, ROOMS_COLLECTION, safeRoom), nextMeta, { merge: true });
  }
  writeMetaCache(nextMeta);
};

export const deleteChatMessage = async (roomId: string, messageId: string): Promise<void> => {
  const safeRoom = toChatRoomId(roomId);
  if (firebaseAvailable()) {
    await deleteDoc(doc(db, ROOMS_COLLECTION, safeRoom, 'messages', messageId));
  }
  writeMsgCache(safeRoom, readMsgCache(safeRoom).filter((m) => m.id !== messageId));
};

/** เปิดหน้าต่างแชท/ส่งสิ่งให้ทุกคนจากปุ่มลัดใน TeacherClassroomHub หรือที่ใดก็ได้ */
export const openClassroomChatPanel = (options?: { roomId?: string; mode?: 'chat' | 'broadcast' }) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('kj-open-classroom-chat', { detail: options || {} }));
};
