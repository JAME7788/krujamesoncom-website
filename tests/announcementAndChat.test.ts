import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  createAnnouncement,
  deleteAnnouncement,
  getActiveAnnouncements,
  isInternalAppUrl,
  normalizeSafeUrl,
  parseTextWithLinks,
} from '../src/services/announcementService';
import {
  clearClassroomBroadcast,
  GLOBAL_CHAT_ROOM_ID,
  pinChatMessage,
  sanitizeChatText,
  sendChatMessage,
  sendClassroomBroadcast,
  subscribeChatMessages,
  subscribeChatRoomMeta,
  toggleChatLock,
} from '../src/services/classroomChatService';

const createMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
};

describe('Link Announcements & Classroom Chat / Broadcast', () => {
  beforeEach(() => {
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'sessionStorage', { value: ss, configurable: true, writable: true });
  });

  it('sanitizes announcement URLs and blocks javascript:/data:/protocol-relative XSS', () => {
    expect(normalizeSafeUrl('https://forms.gle/abc123')).toBe('https://forms.gle/abc123');
    expect(normalizeSafeUrl('docs.google.com/forms/d/1')).toBe('https://docs.google.com/forms/d/1');
    expect(normalizeSafeUrl('/games/coding-maze')).toBe('/games/coding-maze');
    expect(isInternalAppUrl('/games/coding-maze')).toBe(true);
    expect(isInternalAppUrl('https://forms.gle/abc123')).toBe(false);

    expect(normalizeSafeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(normalizeSafeUrl('//evil.example/steal')).toBeUndefined();
    expect(normalizeSafeUrl('not a valid link')).toBeUndefined();
  });

  it('auto-linkifies both external URLs and internal app routes safely', () => {
    const segments = parseTextWithLinks('เปิดงานที่ https://forms.gle/demo1 หรือเข้าเกม /games/coding-maze ครับ!');
    const links = segments.filter((s) => s.type === 'link');
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({ href: 'https://forms.gle/demo1', isInternal: false });
    expect(links[1]).toMatchObject({ href: '/games/coding-maze', isInternal: true });
  });

  it('creates, filters by classroom, and deletes link announcements', async () => {
    const a1 = await createAnnouncement({
      title: 'เปิดทำแบบฟอร์ม ป.5',
      body: 'กรอกให้ครบในคาบนี้',
      type: 'info',
      classroom: 'ป.5',
      linkUrl: 'forms.gle/p5test',
      linkLabel: 'เปิดแบบฟอร์ม',
      pinned: true,
    });
    const a2 = await createAnnouncement({
      title: 'ประกาศรวมทุกห้อง',
      body: 'เตรียมตัวแข่งตอบไว',
      type: 'celebration',
      linkUrl: '/games/quick-answer-computing',
    });

    expect(a1.linkUrl).toBe('https://forms.gle/p5test');
    expect(a2.linkUrl).toBe('/games/quick-answer-computing');

    const p5List = getActiveAnnouncements('ป.5');
    expect(p5List.map((x) => x.id)).toEqual([a1.id, a2.id]); // pinned first

    const p4List = getActiveAnnouncements('ป.4');
    expect(p4List.map((x) => x.id)).toEqual([a2.id]); // excludes ป.5-only

    await deleteAnnouncement(a1.id);
    expect(getActiveAnnouncements('ป.5').map((x) => x.id)).toEqual([a2.id]);
  });

  it('supports classroom chat, profanity filtering, teacher lock, pin, and live broadcast to everyone', async () => {
    expect(sanitizeChatText('สวัสดีครับ ครูเจมส์')).toBe('สวัสดีครับ ครูเจมส์');
    expect(sanitizeChatText('ทดสอบ fuck หน่อย')).toContain('***');

    // Teacher broadcasts a game link to all classrooms
    const broadcast = await sendClassroomBroadcast({
      roomId: GLOBAL_CHAT_ROOM_ID,
      title: 'เปิดเกม Coding Maze พร้อมกัน',
      text: 'เล่นให้ผ่านด่าน 1-5 ครับ',
      linkUrl: '/games/coding-maze',
      linkLabel: 'เข้าเกมเลย',
      kind: 'game',
      senderId: 'admin_teacher_account',
      senderName: 'ครูเจมส์',
      alsoPostToChat: true,
    });

    expect(broadcast.linkUrl).toBe('/games/coding-maze');

    let latestMeta: { activeBroadcast?: { title?: string } | null; chatLocked: boolean; pinnedText?: string } = { chatLocked: false };
    const unsubMeta = subscribeChatRoomMeta(GLOBAL_CHAT_ROOM_ID, (m) => { latestMeta = m; });
    expect(latestMeta.activeBroadcast?.title).toBe('เปิดเกม Coding Maze พร้อมกัน');

    let latestMsgs: Array<{ id: string; text: string; linkUrl?: string; senderRole: string }> = [];
    const unsubMsgs = subscribeChatMessages(GLOBAL_CHAT_ROOM_ID, (list) => { latestMsgs = list; });
    expect(latestMsgs).toHaveLength(1);
    expect(latestMsgs[0].senderRole).toBe('teacher');
    expect(latestMsgs[0].linkUrl).toBe('/games/coding-maze');

    // Student cannot attach arbitrary link cards (stripped server/service-side)
    const studentMsg = await sendChatMessage({
      roomId: GLOBAL_CHAT_ROOM_ID,
      senderId: 'ป.5_1_สมมุติ',
      senderName: 'ด.ช.สมมุติ',
      senderClassroom: 'ป.5',
      senderRole: 'student',
      text: 'ครูครับ ด่าน 3 เลี้ยวยังไงครับ',
      linkUrl: 'https://evil.example',
    });
    expect(studentMsg.linkUrl).toBeUndefined();

    // Student rate-limit blocks immediate second message
    await expect(sendChatMessage({
      roomId: GLOBAL_CHAT_ROOM_ID,
      senderId: 'ป.5_1_สมมุติ',
      senderName: 'ด.ช.สมมุติ',
      senderClassroom: 'ป.5',
      senderRole: 'student',
      text: 'ส่งรัวๆ',
    })).rejects.toThrow(/กรุณารอสักครู่/);

    // Teacher locks chat -> students blocked even after cooldown clears
    sessionStorage.clear();
    await toggleChatLock(GLOBAL_CHAT_ROOM_ID, true);
    expect(latestMeta.chatLocked).toBe(true);
    await expect(sendChatMessage({
      roomId: GLOBAL_CHAT_ROOM_ID,
      senderId: 'ป.5_2_สมหญิง',
      senderName: 'ด.ญ.สมหญิง',
      senderClassroom: 'ป.5',
      senderRole: 'student',
      text: 'ลองพิมพ์ตอนล็อก',
    })).rejects.toThrow(/ล็อกช่องแชท/);

    // Teacher can still pin & clear broadcast
    await pinChatMessage(GLOBAL_CHAT_ROOM_ID, {
      id: latestMsgs[0].id,
      roomId: GLOBAL_CHAT_ROOM_ID,
      senderId: 'admin_teacher_account',
      senderName: 'ครูเจมส์',
      senderRole: 'teacher',
      text: latestMsgs[0].text,
      linkUrl: latestMsgs[0].linkUrl,
      createdAt: Date.now(),
    });
    expect(latestMeta.pinnedText).toContain('Coding Maze');

    await clearClassroomBroadcast(GLOBAL_CHAT_ROOM_ID);
    expect(latestMeta.activeBroadcast).toBeNull();

    unsubMeta();
    unsubMsgs();
  });

  it('enforces teacher-only broadcast/lock and blocks student teacher-impersonation in firestore.rules', () => {
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    expect(rules).toContain('match /classroomChatRooms/{roomId}');
    expect(rules).toContain("request.resource.data.senderRole != 'teacher'");
    expect(rules).toContain("!('linkUrl' in request.resource.data)");
    expect(rules).toContain('chatLocked != true');
    expect(rules).toContain("strOk('linkUrl', 1000)");
  });
});
