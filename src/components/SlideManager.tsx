import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { FileText, Save, Eye, RefreshCw, AlertTriangle, ExternalLink, RotateCcw, CheckCircle2 } from 'lucide-react';
import { grades } from '../data/curriculum';
import { fetchCustomSlides, saveCustomSlides, deleteCustomSlides, parseMarkdownToSlides, slidesToMarkdown } from '../services/slideService';
import { getRichSlides, type RichSlide } from '../data/richSlides';
import { getUnitSlideImages } from '../data/slideImages';
import { getNextDriveImageFallbackUrl } from '../utils/googleDriveImage';
import { useToast } from './Toast';
import { appConfirm } from '../services/appDialogService';

const SlideManager: React.FC = () => {
  const toast = useToast();
  const [selectedGradeId, setSelectedGradeId] = useState(grades[0]?.id || 'p1');
  const [selectedUnitNo, setSelectedUnitNo] = useState(1);
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isCustomized, setIsCustomized] = useState(false);

  const currentGrade = useMemo(() => grades.find((g) => g.id === selectedGradeId), [selectedGradeId]);
  const units = useMemo(() => currentGrade?.units || [], [currentGrade]);

  // Reset selected unit number if not valid for the current grade
  const [prevGradeId, setPrevGradeId] = useState(selectedGradeId);
  if (selectedGradeId !== prevGradeId) {
    setPrevGradeId(selectedGradeId);
    if (units.length > 0) {
      const exists = units.some((u) => u.no === selectedUnitNo);
      if (!exists) setSelectedUnitNo(units[0].no);
    }
  }

  // Parse markdown live using useMemo
  const { previewSlides, parseError } = useMemo(() => {
    try {
      const parsed = parseMarkdownToSlides(markdown);
      return { previewSlides: parsed, parseError: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'รูปแบบไม่ถูกต้อง';
      return { previewSlides: [] as RichSlide[], parseError: msg };
    }
  }, [markdown]);

  const loadSlidesData = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    try {
      const custom = await fetchCustomSlides(selectedGradeId, selectedUnitNo);
      if (isCancelled?.()) return;
      if (custom && custom.length > 0) {
        setIsCustomized(true);
        const md = slidesToMarkdown(custom);
        setMarkdown(md);
      } else {
        setIsCustomized(false);
        const defaultRich = getRichSlides(selectedGradeId, selectedUnitNo);
        if (defaultRich && defaultRich.length > 0) {
          const md = slidesToMarkdown(defaultRich);
          setMarkdown(md);
        } else {
          // Generate a default template
          const unitObj = units.find((u) => u.no === selectedUnitNo);
          const template = `# ${unitObj?.title || 'หน่วยการเรียนรู้ใหม่'}
emoji: 📖
theme: blue
layout: cover

ยินดีต้อนรับสู่บทเรียน!
- กดเพื่อเริ่มเรียนบทเรียนนี้
- เรียนรู้อย่างเป็นขั้นตอน
`;
          setMarkdown(template);
        }
      }
    } catch (e) {
      if (isCancelled?.()) return;
      console.error(e);
      toast.show('โหลดข้อมูลสไลด์ผิดพลาด', 'error');
    }
    if (!isCancelled?.()) setLoading(false);
  }, [selectedGradeId, selectedUnitNo, units, toast]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadSlidesData(() => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadSlidesData]);

  const handleResetToDefault = async () => {
    if (!await appConfirm(`ต้องการรีเซ็ตสไลด์ ${currentGrade?.title} หน่วยที่ ${selectedUnitNo} กลับเป็นค่ามาตรฐานของหลักสูตรใช่หรือไม่?`)) {
      return;
    }
    setLoading(true);
    try {
      await deleteCustomSlides(selectedGradeId, selectedUnitNo);
      setIsCustomized(false);
      const defaultRich = getRichSlides(selectedGradeId, selectedUnitNo);
      if (defaultRich && defaultRich.length > 0) {
        setMarkdown(slidesToMarkdown(defaultRich));
      }
      toast.show('รีเซ็ตสไลด์กลับเป็นค่ามาตรฐานสำเร็จแล้ว', 'success');
    } catch (e) {
      console.error(e);
      toast.show('เกิดข้อผิดพลาดในการรีเซ็ต', 'error');
    }
    setLoading(false);
  };

  const handleSave = async () => {
    if (parseError) {
      toast.show('กรุณาแก้ไขรูปแบบสไลด์ให้ถูกต้องก่อนบันทึก', 'error');
      return;
    }
    setSaving(true);
    try {
      const parsed = parseMarkdownToSlides(markdown);
      const success = await saveCustomSlides(selectedGradeId, selectedUnitNo, parsed);
      if (success) {
        setIsCustomized(true);
        toast.show('บันทึกสไลด์และส่งขึ้น Cloud สำเร็จแล้ว!', 'success');
      } else {
        toast.show('บันทึกลงฐานข้อมูลล้มเหลว', 'error');
      }
    } catch (e) {
      console.error(e);
      toast.show('เกิดข้อผิดพลาดในการบันทึก', 'error');
    }
    setSaving(false);
  };

  return (
    <div className="slide-manager-container" style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '1.5rem', marginTop: '1rem' }}>
      {/* Control & Editor Panel */}
      <div className="editor-side glass" style={{ padding: '1.5rem', borderRadius: '16px', border: '1px solid var(--border, #e5e7eb)', background: 'rgba(255,255,255,0.7)' }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileText className="text-primary" /> ตัวจัดการสไลด์บทเรียน
        </h3>
        <p style={{ fontSize: '0.85rem', color: '#6b7280', marginBottom: '1.25rem' }}>
          คุณสามารถก๊อบปี้เนื้อหาสไลด์ที่สร้างจาก <strong>NotebookLM</strong> หรือแอปอื่นมาวาง และปรับแต่งรูปแบบในรูปแบบ Markdown ได้เลย ระบบจะแปลงเป็นสไลด์ปฏิสัมพันธ์ทันที
        </p>

        <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>ระดับชั้น</label>
            <select
              value={selectedGradeId}
              onChange={(e) => setSelectedGradeId(e.target.value)}
              style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #d1d5db', background: 'white', fontSize: '0.9rem', width: '100%' }}
            >
              {grades.map((g) => (
                <option key={g.id} value={g.id}>{g.title}</option>
              ))}
            </select>
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>หน่วยการเรียนรู้</label>
            <select
              value={selectedUnitNo}
              onChange={(e) => setSelectedUnitNo(parseInt(e.target.value))}
              style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #d1d5db', background: 'white', fontSize: '0.9rem', width: '100%' }}
            >
              {units.map((u) => (
                <option key={u.no} value={u.no}>หน่วยที่ {u.no}: {u.title}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>เนื้อหาสไลด์ (Markdown)</label>
              {isCustomized ? (
                <span style={{ padding: '2px 8px', borderRadius: '12px', background: '#FEF3C7', color: '#78350F', fontSize: '0.72rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  ✏️ ปรับแต่งเองบน Cloud
                </span>
              ) : (
                <span style={{ padding: '2px 8px', borderRadius: '12px', background: '#dcfce7', color: '#166534', fontSize: '0.72rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <CheckCircle2 size={12} /> สไลด์มาตรฐานหลักสูตร
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <a
                href={`/curriculum/${selectedGradeId}/unit/${selectedUnitNo}`}
                target="_blank"
                rel="noopener noreferrer"
                title="เปิดดูหน้านักเรียนในแท็บใหม่"
                style={{ padding: '3px 8px', fontSize: '0.78rem', background: '#FFF9E6', color: '#92400E', border: '1px solid #FCD34D', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none' }}
              >
                <ExternalLink size={12} /> ดูหน้านักเรียน
              </a>
              {isCustomized && (
                <button
                  type="button"
                  onClick={handleResetToDefault}
                  disabled={loading}
                  title="คืนค่ากลับเป็นสไลด์มาตรฐานของหลักสูตร"
                  style={{ padding: '3px 8px', fontSize: '0.78rem', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <RotateCcw size={12} /> คืนค่ามาตรฐาน
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadSlidesData()}
                disabled={loading}
                style={{ padding: '3px 8px', fontSize: '0.78rem', background: '#f3f4f6', border: '1px solid #e5e7eb', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <RefreshCw size={12} className={loading ? 'spin' : ''} /> รีโหลด
              </button>
            </div>
          </div>
          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            disabled={loading}
            placeholder="เขียนสไลด์แต่ละแผ่น แยกด้วย ---..."
            style={{
              width: '100%',
              height: '380px',
              fontFamily: 'monospace',
              fontSize: '0.85rem',
              padding: '0.75rem',
              borderRadius: '8px',
              border: parseError ? '1px solid #ef4444' : '1px solid #d1d5db',
              background: '#f9fafb',
              resize: 'vertical',
            }}
          />
          {parseError && (
            <span style={{ color: '#ef4444', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <AlertTriangle size={14} /> รูปแบบไม่ถูกต้อง: {parseError}
            </span>
          )}
        </div>

        <button
          onClick={handleSave}
          disabled={saving || loading || !!parseError}
          style={{
            width: '100%',
            padding: '0.75rem',
            background: 'var(--primary, #B45309)',
            color: 'white',
            fontWeight: 'bold',
            border: 'none',
            borderRadius: '8px',
            cursor: (saving || loading || !!parseError) ? 'not-allowed' : 'pointer',
            opacity: (saving || loading || !!parseError) ? 0.7 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <Save size={18} /> {saving ? 'กำลังบันทึก...' : 'บันทึกสไลด์ลงฐานข้อมูล (Cloud)'}
        </button>
      </div>

      {/* Live Preview Panel */}
      <div className="preview-side glass" style={{ padding: '1.5rem', borderRadius: '16px', border: '1px solid var(--border, #e5e7eb)', background: 'rgba(255,255,255,0.7)', maxHeight: '640px', overflowY: 'auto' }}>
        {getUnitSlideImages(selectedGradeId, selectedUnitNo).length > 0 && (
          <div style={{ marginBottom: '1.25rem', padding: '1rem', borderRadius: '12px', background: '#0f172a', color: '#f8fafc', border: '1px solid #334155' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '6px' }}>
              <strong style={{ fontSize: '0.92rem', color: '#38bdf8' }}>
                🖼️ สไลด์ภาพ 16:9 ประจำหน่วย (ChatGPT DALL-E 3 • {getUnitSlideImages(selectedGradeId, selectedUnitNo).length} แผ่น)
              </strong>
              <a
                href="https://drive.google.com/drive/folders/1kGE6QpzlRkDUnoydErt5XYZK1GsX05L_?usp=sharing"
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: '0.76rem', color: '#93c5fd', textDecoration: 'underline' }}
              >
                เปิดโฟลเดอร์ Google Drive
              </a>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
              {getUnitSlideImages(selectedGradeId, selectedUnitNo).map((imgUrl, idx) => (
                <a
                  key={imgUrl}
                  href={imgUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'block', borderRadius: '8px', overflow: 'hidden', border: '1px solid #334155', background: '#020617', textDecoration: 'none' }}
                  title={`คลิกดูสไลด์แผ่นที่ ${idx + 1} ขนาดเต็ม`}
                >
                  <img
                    src={imgUrl}
                    alt={`สไลด์แผ่นที่ ${idx + 1}`}
                    style={{ width: '100%', aspectRatio: '16/9', objectFit: 'contain', display: 'block' }}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const nextUrl = getNextDriveImageFallbackUrl(e.currentTarget.src, imgUrl);
                      if (nextUrl) e.currentTarget.src = nextUrl;
                    }}
                  />
                  <div style={{ padding: '4px 8px', fontSize: '0.72rem', color: '#cbd5e1', textAlign: 'center', background: '#1e293b' }}>
                    แผ่นที่ {idx + 1}
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Eye className="text-primary" /> พรีวิวสไลด์และบันทึกการสอน ({previewSlides.length} หน้า)
        </h3>

        {previewSlides.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#6b7280' }}>
            ยังไม่มีข้อมูลสไลด์
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {previewSlides.map((slide, idx) => (
              <div
                key={idx}
                style={{
                  background: slide.theme === 'purple' ? 'linear-gradient(135deg, #FEF3C7, #FDE68A)' :
                              slide.theme === 'green' ? 'linear-gradient(135deg, #dcfce7, #bbf7d0)' :
                              slide.theme === 'orange' ? 'linear-gradient(135deg, #ffedd5, #fed7aa)' :
                              slide.theme === 'yellow' ? 'linear-gradient(135deg, #fef9c3, #fef08a)' :
                              slide.theme === 'pink' ? 'linear-gradient(135deg, #fce7f3, #fbcfe8)' :
                              slide.theme === 'red' ? 'linear-gradient(135deg, #fee2e2, #fecaca)' :
                              'linear-gradient(135deg, #dbeafe, #bfdbfe)',
                  border: '1px solid #d1d5db',
                  borderRadius: '12px',
                  padding: '1rem',
                  color: '#1f2937',
                  boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '1.05rem', fontWeight: 'bold', marginBottom: '0.5rem', borderBottom: '1px solid rgba(0,0,0,0.1)', paddingBottom: '4px' }}>
                  <span>{slide.emoji || '✨'}</span>
                  <span>{slide.title}</span>
                  <span style={{ marginLeft: 'auto', fontSize: '0.78rem', opacity: 0.7 }}>
                    {slide.layout ? `[${slide.layout}] ` : ''}หน้า {idx + 1}
                  </span>
                </div>
                {slide.learnerSummary && (
                  <div style={{ background: 'rgba(255,255,255,0.7)', borderRadius: '6px', padding: '4px 8px', fontSize: '0.78rem', color: '#4b5563', marginBottom: '0.5rem' }}>
                    💡 <strong>สรุปย่อ:</strong> {slide.learnerSummary}
                  </div>
                )}
                {slide.body && <p style={{ fontSize: '0.88rem', margin: '0 0 0.5rem', whiteSpace: 'pre-line' }}>{slide.body}</p>}
                {slide.bullets && (
                  <ul style={{ margin: '0 0 0.5rem', paddingLeft: '1.25rem', fontSize: '0.82rem' }}>
                    {slide.bullets.map((b: { text: string; sub?: string }, bIdx: number) => (
                      <li key={bIdx}>
                        <strong>{b.text}</strong>
                        {b.sub && <span style={{ opacity: 0.8, marginLeft: '4px' }}>{b.sub}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {slide.callout && (
                  <div style={{
                    background: slide.callout.type === 'warn' ? '#fef3c7' : slide.callout.type === 'fun' ? '#fce7f3' : '#dbeafe',
                    borderLeft: `4px solid ${slide.callout.type === 'warn' ? '#f59e0b' : slide.callout.type === 'fun' ? '#ec4899' : '#3b82f6'}`,
                    padding: '4px 8px',
                    borderRadius: '4px',
                    fontSize: '0.78rem',
                    margin: '0.4rem 0',
                  }}>
                    {slide.callout.type === 'warn' ? '⚠️ ' : slide.callout.type === 'fun' ? '🎉 ' : '💡 '}
                    {slide.callout.text}
                  </div>
                )}
                {slide.image && (
                  <div style={{ margin: '0.5rem 0', textAlign: 'center' }}>
                    <img src={slide.image} alt={slide.imageCaption || slide.title} style={{ maxWidth: '100%', maxHeight: '160px', borderRadius: '6px', objectFit: 'cover' }} />
                    {slide.imageCaption && <div style={{ fontSize: '0.72rem', color: '#6b7280', marginTop: '2px' }}>{slide.imageCaption}</div>}
                  </div>
                )}
                {slide.code && (
                  <pre style={{ background: '#1e293b', color: '#f8fafc', padding: '0.5rem', borderRadius: '6px', fontSize: '0.75rem', overflowX: 'auto', margin: '0.25rem 0' }}>
                    <code>{slide.code.content}</code>
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default SlideManager;
