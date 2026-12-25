// ระบบประกาศข่าวกลาง (รองรับลิงก์ + ซิงก์เรียลไทม์): Firestore เป็นข้อมูลจริงและ localStorage เป็น cache
import { collection, deleteDoc, doc, getDocs, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  emoji?: string;
  type: 'info' | 'warn' | 'urgent' | 'celebration';
  classroom?: string;
  createdAt: number;
  expiresAt?: number;
  pinned?: boolean;
  linkUrl?: string;
  linkLabel?: string;
  isBroadcast?: boolean;
}

export interface TextLinkSegment {
  type: 'text' | 'link';
  value: string;
  href?: string;
  isInternal?: boolean;
}

const KEY = 'krujames_announcements_v1';
const COLLECTION = 'announcements';
const UPDATE_EVENT = 'kj-announcements-updated';
const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const firebaseAvailable = (): boolean => Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID);

const stripUndefinedDeep = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item !== undefined) {
        next[key] = stripUndefinedDeep(item);
      }
    }
    return next as T;
  }
  return value;
};

/** ตรวจสอบและทำความสะอาด URL เพื่อป้องกัน javascript:/data: XSS รองรับทั้งลิงก์ในเว็บและลิงก์ภายนอก */
export const normalizeSafeUrl = (raw?: string): string | undefined => {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return undefined;

  // ไม่อนุญาต protocol-relative URL (//evil.com)
  if (trimmed.startsWith('//')) return undefined;

  // ลิงก์ภายในเว็บ (SPA route) เช่น /games/coding-maze, /courses, /homework
  if (trimmed.startsWith('/')) {
    if (/[\s<>"]/.test(trimmed)) return undefined;
    return trimmed;
  }

  // ห้าม scheme อันตราย
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return undefined;

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed) ? `https://${trimmed}` : '');
  if (!candidate) return undefined;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
};

export const isInternalAppUrl = (url?: string): boolean =>
  Boolean(url && url.startsWith('/') && !url.startsWith('//'));

const URL_IN_TEXT_REGEX = /(https?:\/\/[^\s<>"']+)|(\/(?:courses|curriculum|games|homework|quiz|live|world|resources|tools|dashboard|coding-principles|is-blog|report-card|parent)(?:\/[^\s<>"']*)?)/gi;

/** แยกข้อความธรรมดาให้กลายเป็นส่วนข้อความ + ลิงก์ที่ปลอดภัยสำหรับเรนเดอร์ใน React */
export const parseTextWithLinks = (text: string): TextLinkSegment[] => {
  if (!text) return [];
  const segments: TextLinkSegment[] = [];
  let lastIndex = 0;
  URL_IN_TEXT_REGEX.lastIndex = 0;

  for (const match of text.matchAll(URL_IN_TEXT_REGEX)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, matchIndex) });
    }
    const rawMatch = match[0];
    // ตัดเครื่องหมายวรรคตอนปิดท้ายลิงก์ออก เช่น . , ) ]
    const trimmedMatch = rawMatch.replace(/[.,;!?)\]]+$/, '');
    const trailing = rawMatch.slice(trimmedMatch.length);
    const safeHref = normalizeSafeUrl(trimmedMatch);
    if (safeHref) {
      segments.push({
        type: 'link',
        value: trimmedMatch,
        href: safeHref,
        isInternal: isInternalAppUrl(safeHref),
      });
    } else {
      segments.push({ type: 'text', value: trimmedMatch });
    }
    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }
    lastIndex = matchIndex + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
};

export const loadAnnouncements = (): Announcement[] => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) as Announcement[] : [];
  } catch {
    return [];
  }
};

const cache = (list: Announcement[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // ignore private mode / QuotaExceededError
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  }
};

export const fetchAnnouncementsFromFirebase = async (): Promise<Announcement[]> => {
  if (!firebaseAvailable()) return loadAnnouncements();
  try {
    const snap = await getDocs(collection(db, COLLECTION));
    const remote = snap.docs.map((item) => item.data() as Announcement);
    if (remote.length > 0) {
      const sorted = remote.sort((a, b) => b.createdAt - a.createdAt);
      cache(sorted);
      return sorted;
    }
    return loadAnnouncements();
  } catch (error) {
    console.warn('fetch announcements failed, using local cache', error);
    return loadAnnouncements();
  }
};

/** ฟังประกาศแบบเรียลไทม์ (1 listener ต่อผู้ใช้ ไม่อ่านซ้ำ) */
export const subscribeAnnouncements = (
  onUpdate: (items: Announcement[]) => void,
): (() => void) => {
  const onLocalEvent = () => onUpdate(loadAnnouncements());
  if (typeof window !== 'undefined') {
    window.addEventListener(UPDATE_EVENT, onLocalEvent);
  }

  let unsubFirestore: (() => void) | null = null;
  if (firebaseAvailable()) {
    try {
      unsubFirestore = onSnapshot(
        collection(db, COLLECTION),
        (snap) => {
          const sorted = snap.docs
            .map((item) => item.data() as Announcement)
            .sort((a, b) => b.createdAt - a.createdAt);
          try {
            localStorage.setItem(KEY, JSON.stringify(sorted));
          } catch {
            // ignore storage errors
          }
          onUpdate(sorted);
        },
        (error) => {
          console.warn('subscribe announcements failed, using local cache', error);
          onUpdate(loadAnnouncements());
        },
      );
    } catch {
      onUpdate(loadAnnouncements());
    }
  } else {
    onUpdate(loadAnnouncements());
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(UPDATE_EVENT, onLocalEvent);
    }
    if (unsubFirestore) unsubFirestore();
  };
};

export const createAnnouncement = async (
  data: Omit<Announcement, 'id' | 'createdAt'>,
): Promise<Announcement> => {
  const safeLink = normalizeSafeUrl(data.linkUrl);
  const announcement: Announcement = stripUndefinedDeep({
    ...data,
    linkUrl: safeLink,
    linkLabel: safeLink ? (data.linkLabel?.trim() || undefined) : undefined,
    id: uid(),
    createdAt: Date.now(),
  });
  if (firebaseAvailable()) {
    await setDoc(doc(db, COLLECTION, announcement.id), announcement);
  }
  cache([announcement, ...loadAnnouncements().filter((item) => item.id !== announcement.id)]);
  return announcement;
};

export const updateAnnouncement = async (id: string, patch: Partial<Announcement>): Promise<void> => {
  const list = loadAnnouncements();
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return;
  const normalizedPatch: Partial<Announcement> = { ...patch };
  if ('linkUrl' in patch) {
    normalizedPatch.linkUrl = normalizeSafeUrl(patch.linkUrl);
  }
  const updated = stripUndefinedDeep({ ...list[index], ...normalizedPatch });
  if (firebaseAvailable()) {
    await setDoc(doc(db, COLLECTION, id), updated);
  }
  list[index] = updated;
  cache(list);
};

export const deleteAnnouncement = async (id: string): Promise<void> => {
  if (firebaseAvailable()) {
    await deleteDoc(doc(db, COLLECTION, id));
  }
  cache(loadAnnouncements().filter((item) => item.id !== id));
};

export const getActiveAnnouncements = (classroom?: string, source?: Announcement[]): Announcement[] => {
  const now = Date.now();
  const items = source ?? loadAnnouncements();
  return items
    .filter((item) => !item.expiresAt || item.expiresAt > now)
    .filter((item) => !item.classroom || !classroom || item.classroom === classroom)
    .sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return b.createdAt - a.createdAt;
    });
};
