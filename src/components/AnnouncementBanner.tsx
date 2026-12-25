import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Megaphone, X, Pin, ExternalLink, ArrowRight, Link2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  getActiveAnnouncements,
  isInternalAppUrl,
  normalizeSafeUrl,
  parseTextWithLinks,
  subscribeAnnouncements,
} from '../services/announcementService';
import type { Announcement } from '../services/announcementService';

const typeStyles = {
  info:        { bg: 'linear-gradient(135deg,#dbeafe,#e0e7ff)', border: '#2563eb', btnBg: '#2563eb', emoji: 'ℹ️' },
  warn:        { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', border: '#d97706', btnBg: '#d97706', emoji: '⚠️' },
  urgent:      { bg: 'linear-gradient(135deg,#fee2e2,#fecaca)', border: '#dc2626', btnBg: '#dc2626', emoji: '🚨' },
  celebration: { bg: 'linear-gradient(135deg,#dcfce7,#bbf7d0)', border: '#16a34a', btnBg: '#16a34a', emoji: '🎉' },
};

const renderBodyWithLinks = (text: string, accentColor: string) => {
  const segments = parseTextWithLinks(text);
  return segments.map((seg, idx) => {
    if (seg.type === 'link' && seg.href) {
      if (seg.isInternal) {
        return (
          <Link
            key={idx}
            to={seg.href}
            style={{
              color: accentColor,
              fontWeight: 700,
              textDecoration: 'underline',
              wordBreak: 'break-all',
            }}
          >
            {seg.value}
          </Link>
        );
      }
      return (
        <a
          key={idx}
          href={seg.href}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: accentColor,
            fontWeight: 700,
            textDecoration: 'underline',
            wordBreak: 'break-all',
          }}
        >
          {seg.value}
        </a>
      );
    }
    return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
  });
};

const AnnouncementBanner: React.FC = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<Announcement[]>(() => getActiveAnnouncements(user?.classroom));
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('kj_dismissed_ann') || '[]'); } catch { return []; }
  });

  useEffect(() => {
    const unsub = subscribeAnnouncements((all) => {
      setItems(getActiveAnnouncements(user?.classroom, all));
    });
    return () => unsub();
  }, [user?.classroom]);

  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      localStorage.setItem('kj_dismissed_ann', JSON.stringify(next));
    } catch (e) {
      console.debug('Dismiss storage failed', e);
    }
  };

  const visible = items.filter((a) => a.pinned || !dismissed.includes(a.id));
  if (visible.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: '1.5rem' }}>
      <AnimatePresence>
        {visible.map((a) => {
          const s = typeStyles[a.type] || typeStyles.info;
          const safeLink = normalizeSafeUrl(a.linkUrl);
          const internal = isInternalAppUrl(safeLink);
          return (
            <motion.div
              key={a.id}
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -50 }}
              style={{
                background: s.bg,
                borderLeft: `4px solid ${s.border}`,
                borderRadius: 14,
                padding: '0.9rem 1.15rem',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
                boxShadow: '0 4px 14px rgba(15, 23, 42, 0.06)',
              }}
            >
              <span style={{ fontSize: '1.5rem', flexShrink: 0 }}>{a.emoji || s.emoji}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ color: s.border, fontSize: '0.98rem' }}>{a.title}</strong>
                  {a.pinned && <Pin size={14} style={{ color: s.border }} />}
                  {safeLink && (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.75)',
                        color: s.border,
                      }}
                    >
                      <Link2 size={11} /> มีลิงก์แนบ
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.9rem', marginTop: 4, color: '#1f2937', whiteSpace: 'pre-line', lineHeight: 1.5 }}>
                  {renderBodyWithLinks(a.body, s.border)}
                </div>
                {safeLink && (
                  <div style={{ marginTop: 8 }}>
                    {internal ? (
                      <Link
                        to={safeLink}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 14px',
                          borderRadius: 999,
                          background: s.btnBg,
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          textDecoration: 'none',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.14)',
                        }}
                      >
                        <span>{a.linkLabel || 'เปิดดูเลย'}</span>
                        <ArrowRight size={14} />
                      </Link>
                    ) : (
                      <a
                        href={safeLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 14px',
                          borderRadius: 999,
                          background: s.btnBg,
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          textDecoration: 'none',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.14)',
                        }}
                      >
                        <span>{a.linkLabel || 'เปิดลิงก์ที่แนบ'}</span>
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                )}
                <small style={{ color: '#4b5563', fontSize: '0.75rem', display: 'block', marginTop: 6 }}>
                  📅 {new Date(a.createdAt).toLocaleDateString('th-TH')}
                  {a.classroom ? ` • สำหรับห้อง ${a.classroom}` : ' • สำหรับทุกห้อง'}
                </small>
              </div>
              {!a.pinned && (
                <button
                  onClick={() => dismiss(a.id)}
                  style={{
                    background: 'transparent', border: 0, cursor: 'pointer',
                    color: '#6b7280', padding: 2,
                  }}
                  title="ปิดการแจ้งเตือน"
                  aria-label="ปิดการแจ้งเตือน"
                >
                  <X size={16} />
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

export const AnnouncementIcon = Megaphone;
export default AnnouncementBanner;
