import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Megaphone, X, Pin, ExternalLink, ArrowRight, Link2, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  getActiveAnnouncements,
  isInternalAppUrl,
  normalizeSafeUrl,
  parseTextWithLinks,
  subscribeAnnouncements,
} from '../services/announcementService';
import type { Announcement } from '../services/announcementService';
import './AnnouncementBanner.css';

interface AnnouncementBannerProps {
  /** แสดงเฉพาะใบล่าสุด 1 ใบก่อน แล้วมีปุ่มกางดูเพิ่ม (กันประกาศดัน Hero ตกพับจอ) */
  compact?: boolean;
}

const typeEmojis: Record<Announcement['type'], string> = {
  info: 'ℹ️',
  warn: '⚠️',
  urgent: '🚨',
  celebration: '🎉',
};

const renderBodyWithLinks = (text: string) => {
  const segments = parseTextWithLinks(text);
  return segments.map((seg, idx) => {
    if (seg.type === 'link' && seg.href) {
      if (seg.isInternal) {
        return (
          <Link key={idx} to={seg.href} className="ann-inline-link">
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
          className="ann-inline-link"
        >
          {seg.value}
        </a>
      );
    }
    return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
  });
};

const AnnouncementBanner: React.FC<AnnouncementBannerProps> = ({ compact = false }) => {
  const { user } = useAuth();
  const [items, setItems] = useState<Announcement[]>(() => getActiveAnnouncements(user?.classroom));
  const [expanded, setExpanded] = useState(false);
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

  const displayed = compact && !expanded ? visible.slice(0, 1) : visible;
  const hiddenCount = visible.length - displayed.length;

  return (
    <div className="ann-stack">
      <AnimatePresence>
        {displayed.map((a) => {
          const variant = a.type in typeEmojis ? a.type : 'info';
          const safeLink = normalizeSafeUrl(a.linkUrl);
          const internal = isInternalAppUrl(safeLink);
          return (
            <motion.div
              key={a.id}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -30 }}
              className={`ann-card ann-${variant}`}
            >
              <span className="ann-emoji" aria-hidden="true">{a.emoji || typeEmojis[variant]}</span>
              <div className="ann-content">
                <div className="ann-head">
                  <strong className="ann-title">{a.title}</strong>
                  {a.pinned && <Pin size={14} className="ann-pin" aria-label="ปักหมุด" />}
                  {safeLink && (
                    <span className="ann-link-pill">
                      <Link2 size={11} /> มีลิงก์แนบ
                    </span>
                  )}
                </div>
                <div className="ann-body">
                  {renderBodyWithLinks(a.body)}
                </div>
                {safeLink && (
                  <div className="ann-cta-wrap">
                    {internal ? (
                      <Link to={safeLink} className="ann-cta-btn">
                        <span>{a.linkLabel || 'เปิดดูเลย'}</span>
                        <ArrowRight size={14} />
                      </Link>
                    ) : (
                      <a
                        href={safeLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ann-cta-btn"
                      >
                        <span>{a.linkLabel || 'เปิดลิงก์ที่แนบ'}</span>
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                )}
                <small className="ann-meta">
                  📅 {new Date(a.createdAt).toLocaleDateString('th-TH')}
                  {a.classroom ? ` • สำหรับห้อง ${a.classroom}` : ' • สำหรับทุกห้อง'}
                </small>
              </div>
              {!a.pinned && (
                <button
                  type="button"
                  onClick={() => dismiss(a.id)}
                  className="ann-dismiss-btn"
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

      {compact && visible.length > 1 && (
        <button
          type="button"
          className="ann-expand-btn"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? (
            <>
              <ChevronUp size={15} /> ซ่อนประกาศเก่า
            </>
          ) : (
            <>
              <ChevronDown size={15} /> ดูประกาศอื่นอีก {hiddenCount} เรื่อง
            </>
          )}
        </button>
      )}
    </div>
  );
};

export const AnnouncementIcon = Megaphone;
export default AnnouncementBanner;
