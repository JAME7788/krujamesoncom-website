import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Megaphone, Pin, Link2, ExternalLink, Send } from 'lucide-react';
import {
  loadAnnouncements,
  createAnnouncement,
  deleteAnnouncement,
  updateAnnouncement,
  fetchAnnouncementsFromFirebase,
  normalizeSafeUrl,
  isInternalAppUrl,
} from '../services/announcementService';
import type { Announcement } from '../services/announcementService';
import {
  getQuickLinkPresets,
  sendClassroomBroadcast,
  toChatRoomId,
} from '../services/classroomChatService';
import { allClassrooms2569 } from '../data/students2569';
import { useAuth } from '../context/AuthContext';
import { appAlert, appConfirm } from '../services/appDialogService';

const AnnouncementManager: React.FC = () => {
  const { user } = useAuth();
  const [list, setList] = useState(loadAnnouncements());
  const [show, setShow] = useState(false);
  const [syncing, setSyncing] = useState(true);
  const [broadcastNow, setBroadcastNow] = useState(true);
  const [draft, setDraft] = useState<Partial<Announcement>>({
    title: '',
    body: '',
    type: 'info',
    emoji: '',
    classroom: '',
    linkUrl: '',
    linkLabel: '',
    pinned: false,
  });

  const presets = useMemo(() => getQuickLinkPresets(), []);

  const reload = () => setList(loadAnnouncements());

  useEffect(() => {
    let cancelled = false;
    fetchAnnouncementsFromFirebase()
      .then((items) => { if (!cancelled) setList(items); })
      .finally(() => { if (!cancelled) setSyncing(false); });
    return () => { cancelled = true; };
  }, []);

  const applyPreset = (url: string) => {
    if (!url) return;
    const found = presets.find((p) => p.url === url);
    setDraft((prev) => ({
      ...prev,
      linkUrl: url,
      linkLabel: prev.linkLabel?.trim() || (found ? `เปิด ${found.label.replace(/^[^\s]+\s/, '')}` : 'เปิดดูเลย'),
      title: prev.title?.trim() || (found ? found.label : ''),
    }));
  };

  const submit = async () => {
    if (!draft.title?.trim() || !draft.body?.trim()) {
      await appAlert('กรุณากรอกหัวข้อและเนื้อหาประกาศ');
      return;
    }
    const rawLink = draft.linkUrl?.trim();
    const safeLink = rawLink ? normalizeSafeUrl(rawLink) : undefined;
    if (rawLink && !safeLink) {
      await appAlert('รูปแบบลิงก์ไม่ถูกต้อง กรุณาใส่ลิงก์ https://... หรือเส้นทางในเว็บเช่น /homework');
      return;
    }

    setSyncing(true);
    try {
      const created = await createAnnouncement({
        title: draft.title.trim(),
        body: draft.body.trim(),
        type: draft.type || 'info',
        emoji: draft.emoji?.trim() || undefined,
        classroom: draft.classroom || undefined,
        pinned: Boolean(draft.pinned),
        linkUrl: safeLink,
        linkLabel: safeLink ? (draft.linkLabel?.trim() || 'เปิดลิงก์เลย') : undefined,
        isBroadcast: broadcastNow,
      });

      if (broadcastNow) {
        try {
          await sendClassroomBroadcast({
            roomId: toChatRoomId(draft.classroom),
            title: created.title,
            text: created.body,
            linkUrl: created.linkUrl,
            linkLabel: created.linkLabel,
            kind: created.linkUrl ? 'link' : 'notice',
            senderId: user?.id || 'admin_teacher_account',
            senderName: user?.name || 'ครูเจมส์',
            alsoPostToChat: true,
          });
        } catch (err) {
          console.warn('Broadcast mirror failed:', err);
        }
      }

      setDraft({
        title: '',
        body: '',
        type: 'info',
        emoji: '',
        classroom: '',
        linkUrl: '',
        linkLabel: '',
        pinned: false,
      });
      setShow(false);
      reload();
    } catch {
      await appAlert('บันทึกประกาศไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ต');
    } finally {
      setSyncing(false);
    }
  };

  const togglePin = async (id: string, current: boolean) => {
    setSyncing(true);
    try { await updateAnnouncement(id, { pinned: !current }); reload(); }
    finally { setSyncing(false); }
  };

  const pushExistingToAll = async (a: Announcement) => {
    setSyncing(true);
    try {
      await sendClassroomBroadcast({
        roomId: toChatRoomId(a.classroom),
        title: a.title,
        text: a.body,
        linkUrl: a.linkUrl,
        linkLabel: a.linkLabel,
        kind: a.linkUrl ? 'link' : 'notice',
        senderId: user?.id || 'admin_teacher_account',
        senderName: user?.name || 'ครูเจมส์',
        alsoPostToChat: true,
      });
      await appAlert(`ส่งเด้งประกาศ "${a.title}" ไปยังหน้าจอ${a.classroom ? `ห้อง ${a.classroom}` : 'ทุกห้อง'}แล้วครับ`);
    } catch {
      await appAlert('ส่งแจ้งเตือนไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ต');
    } finally {
      setSyncing(false);
    }
  };

  const remove = async (id: string) => {
    if (!await appConfirm('ลบประกาศนี้?')) return;
    setSyncing(true);
    try { await deleteAnnouncement(id); reload(); }
    finally { setSyncing(false); }
  };

  return (
    <div className="ann-mgr">
      <div className="filter-row">
        <button className="btn-primary" onClick={() => setShow(!show)}>
          <Plus size={16} /> {show ? 'ยกเลิก' : 'สร้างประกาศ / ส่งลิงก์ใหม่'}
        </button>
        <div style={{ marginLeft: 'auto', color: '#6b7280', fontSize: '0.85rem' }}>
          ทั้งหมด {list.length} ประกาศ
        </div>
      </div>

      {show && (
        <div className="sm-add-form" style={{ flexDirection: 'column', gap: 12 }}>
          <div className="filter-row" style={{ width: '100%' }}>
            <div className="filter-group">
              <label>ประเภท</label>
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as Announcement['type'] })}>
                <option value="info">ℹ️ ข่าวสาร / ลิงก์เรียน</option>
                <option value="warn">⚠️ แจ้งเตือน</option>
                <option value="urgent">🚨 ด่วน</option>
                <option value="celebration">🎉 ยินดี/ฉลอง</option>
              </select>
            </div>
            <div className="filter-group">
              <label>Emoji</label>
              <input value={draft.emoji} onChange={(e) => setDraft({ ...draft, emoji: e.target.value })} placeholder="📣" style={{ width: 64 }} />
            </div>
            <div className="filter-group" style={{ flex: 1 }}>
              <label>หัวข้อ *</label>
              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="เช่น เปิดทำแบบฝึกหัด Google Form หรือเข้าเกม Coding Maze"
              />
            </div>
            <div className="filter-group">
              <label>ส่งถึงห้อง</label>
              <select value={draft.classroom} onChange={(e) => setDraft({ ...draft, classroom: e.target.value })}>
                <option value="">🌍 ทุกห้อง</option>
                {allClassrooms2569.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div className="filter-group" style={{ width: '100%' }}>
            <label>เนื้อหา * (หากวาง URL ในข้อความจะคลิกเปิดได้อัตโนมัติ)</label>
            <textarea
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              rows={3}
              placeholder="พิมพ์คำอธิบายหรือวางลิงก์เพิ่มเติม..."
              style={{ width: '100%', padding: '0.5rem', border: '1px solid #d1d5db', borderRadius: 8, fontFamily: 'inherit' }}
            />
          </div>

          {/* ส่วนแนบลิงก์ + เลือกทางลัดในเว็บ */}
          <div
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 10,
              background: 'var(--banner-info-bg, #eff6ff)',
              border: '1px solid var(--banner-info-border, #93c5fd)',
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.88rem', color: 'var(--banner-info-ink, #1d4ed8)' }}>
              <Link2 size={16} /> แนบลิงก์ปุ่มกดเปิดทันที (ใส่เว็บภายนอก Google Form / Drive / YouTube หรือเลือกหน้าในเว็บ)
            </div>
            <div className="filter-row" style={{ width: '100%', margin: 0 }}>
              <div className="filter-group" style={{ flex: '1 1 220px' }}>
                <label>เลือกทางลัดในเว็บ (ไม่บังคับ)</label>
                <select value="" onChange={(e) => applyPreset(e.target.value)}>
                  <option value="">-- เลือกหน้า/เกมในเว็บ 1 คลิก --</option>
                  {presets.map((p) => (
                    <option key={p.url} value={p.url}>{p.label} ({p.url})</option>
                  ))}
                </select>
              </div>
              <div className="filter-group" style={{ flex: '2 1 260px' }}>
                <label>URL ลิงก์</label>
                <input
                  value={draft.linkUrl || ''}
                  onChange={(e) => setDraft({ ...draft, linkUrl: e.target.value })}
                  placeholder="https://forms.gle/... หรือ /games/coding-maze"
                />
              </div>
              <div className="filter-group" style={{ flex: '1 1 180px' }}>
                <label>ข้อความบนปุ่ม</label>
                <input
                  value={draft.linkLabel || ''}
                  onChange={(e) => setDraft({ ...draft, linkLabel: e.target.value })}
                  placeholder="เช่น เปิดใบงานเลย"
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={Boolean(draft.pinned)} onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} />
              📌 ปักหมุดด้านบน (ไม่ให้ปิด)
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem', cursor: 'pointer', fontWeight: 700, color: '#0f766e' }}>
              <input type="checkbox" checked={broadcastNow} onChange={(e) => setBroadcastNow(e.target.checked)} />
              📣 ส่งเด้งแจ้งเตือนขึ้นจอทุกคนทันที + ลงแชทห้องเรียน
            </label>
          </div>

          <button className="btn-export" onClick={() => void submit()} disabled={syncing}>
            <Megaphone size={16} /> {syncing ? 'กำลังบันทึก...' : 'ประกาศเลย'}
          </button>
        </div>
      )}

      {list.length === 0 ? (
        <div className="empty-state-card">
          <Megaphone size={48} color="#9ca3af" />
          <h3>ยังไม่มีประกาศ</h3>
          <p>สร้างประกาศพร้อมลิงก์แรกเพื่อแจ้งข่าวและส่งงานให้นักเรียนทุกคน</p>
        </div>
      ) : (
        <div className="att-table-wrap">
          <table className="att-table">
            <thead>
              <tr>
                <th></th>
                <th>หัวข้อ & ลิงก์</th>
                <th>ประเภท</th>
                <th>ห้อง</th>
                <th>วันที่</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => {
                const safeLink = normalizeSafeUrl(a.linkUrl);
                return (
                  <tr key={a.id}>
                    <td className="text-center" style={{ fontSize: '1.4rem' }}>{a.emoji || '📣'}</td>
                    <td>
                      <strong>{a.title}</strong>
                      <div style={{ fontSize: '0.8rem', color: '#6b7280' }}>
                        {a.body.slice(0, 90)}{a.body.length > 90 ? '...' : ''}
                      </div>
                      {safeLink && (
                        <div style={{ marginTop: 4, fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0284c7' }}>
                          <ExternalLink size={12} />
                          <span>{a.linkLabel || 'ลิงก์แนบ'}:</span>
                          <code>{isInternalAppUrl(safeLink) ? safeLink : safeLink.slice(0, 48)}</code>
                        </div>
                      )}
                    </td>
                    <td>{a.type}</td>
                    <td>{a.classroom || 'ทุกห้อง'}</td>
                    <td style={{ fontSize: '0.78rem' }}>{new Date(a.createdAt).toLocaleDateString('th-TH')}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="cb-icon-btn"
                          disabled={syncing}
                          onClick={() => void pushExistingToAll(a)}
                          title="ส่งเด้งแจ้งเตือนขึ้นจอทุกคนอีกครั้ง"
                        >
                          <Send size={14} color="#0f766e" />
                        </button>
                        <button
                          className="cb-icon-btn"
                          disabled={syncing}
                          onClick={() => void togglePin(a.id, !!a.pinned)}
                          title={a.pinned ? 'ยกเลิกหมุด' : 'ปักหมุด'}
                        >
                          <Pin size={14} fill={a.pinned ? '#B45309' : 'none'} color={a.pinned ? '#B45309' : '#6b7280'} />
                        </button>
                        <button className="cb-icon-btn danger" disabled={syncing} onClick={() => void remove(a.id)} title="ลบประกาศ">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default AnnouncementManager;
