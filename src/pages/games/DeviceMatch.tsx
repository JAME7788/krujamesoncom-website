import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, RotateCcw } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { useGameTimers } from '../../hooks/useGameTimers';
import './GameStyles.css';

interface Device { emoji: string; sprite: string; name: string; use: string }

const DEVICES: Device[] = [
  { emoji: '🖱️', sprite: '/images/games/blender/pc_mouse.png', name: 'เมาส์', use: 'เลื่อนตัวชี้และคลิก' },
  { emoji: '⌨️', sprite: '/images/games/blender/pc_keyboard.png', name: 'แป้นพิมพ์', use: 'พิมพ์ตัวอักษรและตัวเลข' },
  { emoji: '🖥️', sprite: '/images/games/blender/pc_monitor.png', name: 'จอภาพ', use: 'แสดงภาพและข้อความ' },
  { emoji: '🖨️', sprite: '/images/games/blender/device_printer.png', name: 'เครื่องพิมพ์', use: 'พิมพ์งานลงกระดาษ' },
  { emoji: '🎧', sprite: '/images/games/blender/device_headphones.png', name: 'หูฟัง', use: 'ฟังเสียงส่วนตัว' },
  { emoji: '📷', sprite: '/images/games/blender/device_webcam.png', name: 'กล้องเว็บแคม', use: 'ถ่ายภาพและวิดีโอคอล' },
  { emoji: '💾', sprite: '/images/games/blender/chip_disk.png', name: 'แฟลชไดรฟ์', use: 'เก็บและพกพาไฟล์' },
  { emoji: '🔊', sprite: '/images/games/blender/pc_speakers.png', name: 'ลำโพง', use: 'เปิดเสียงให้ทุกคนได้ยิน' },
  { emoji: '🎙️', sprite: '/images/games/blender/device_headphones.png', name: 'ไมโครโฟน', use: 'รับและบันทึกเสียงเข้าสู่คอมพิวเตอร์' },
  { emoji: '📠', sprite: '/images/games/blender/device_printer.png', name: 'สแกนเนอร์', use: 'เปลี่ยนภาพหรือเอกสารกระดาษเป็นไฟล์' },
  { emoji: '🕹️', sprite: '/images/games/blender/device_gamepad.png', name: 'จอยเกม', use: 'ควบคุมตัวละครและคำสั่งในเกม' },
  { emoji: '📽️', sprite: '/images/games/blender/pc_monitor.png', name: 'เครื่องฉายภาพ', use: 'แสดงภาพจากคอมพิวเตอร์บนจอขนาดใหญ่' },
  { emoji: '📡', sprite: '/images/games/blender/device_router.png', name: 'เราเตอร์', use: 'เชื่อมต่ออุปกรณ์เข้ากับเครือข่ายและอินเทอร์เน็ต' },
  { emoji: '💿', sprite: '/images/games/blender/pc_ssd.png', name: 'ฮาร์ดดิสก์', use: 'เก็บโปรแกรมและข้อมูลจำนวนมาก' },
  { emoji: '🖊️', sprite: '/images/games/blender/prop_pixel_palette.png', name: 'ปากกาดิจิทัล', use: 'เขียนหรือวาดลงบนหน้าจอ' },
  { emoji: '🔋', sprite: '/images/games/blender/chip_battery.png', name: 'เครื่องสำรองไฟ', use: 'จ่ายไฟชั่วคราวเมื่อไฟฟ้าดับ' },
];

const shuffle = <T,>(arr: T[]): T[] => [...arr].sort(() => Math.random() - 0.5);

const DeviceMatch: React.FC = () => {
  const timers = useGameTimers();
  const recordGame = useGameProgress('device-match', 'จับคู่อุปกรณ์คอมพิวเตอร์');
  const [order, setOrder] = useState<Device[]>(() => shuffle(DEVICES));
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const current = order[idx];
  const options = useMemo(() => {
    const wrong = shuffle(DEVICES.filter((d) => d.name !== current.name)).slice(0, 3);
    return shuffle([current, ...wrong]);
  }, [current]);

  const pick = (name: string) => {
    if (picked) return;
    setPicked(name);
    const correct = name === current.name;
    if (correct) setScore((s) => s + 1);
    timers.schedule(() => {
      if (idx + 1 >= order.length) {
        setDone(true);
        recordGame(score + (correct ? 1 : 0), undefined, order.length);
      } else {
        setIdx((i) => i + 1);
        setPicked(null);
      }
    }, 900);
  };

  const restart = () => {
    timers.clear();
    setOrder(shuffle(DEVICES)); setIdx(0); setScore(0); setPicked(null); setDone(false);
  };

  return (
    <div className="game-page compact-game-page" style={{ maxWidth: 640, textAlign: 'center' }}>
      <Link to="/games" className="btn-ghost" style={{ float: 'left' }}><ChevronLeft size={16} /> เกมทั้งหมด</Link>
      <h1>
        <img src="/images/games/blender/pc_monitor.png" alt="" className="blender-inline-icon" />
        จับคู่อุปกรณ์คอมพิวเตอร์ 3D
      </h1>
      <p style={{ color: '#6b7280' }}>ดูโมเดล 3D แล้วเลือกชื่อที่ถูกต้อง — เหมาะกับ ป.1-3</p>

      {done ? (
        <div className="card" style={{ padding: '2rem' }}>
          <img
            src={score >= Math.ceil(order.length * 0.8) ? '/images/games/blender/gold_star_3d.png' : '/images/games/blender/pc_monitor.png'}
            alt="รางวัล 3D"
            className="blender-hero-sprite"
            style={{ width: 96, height: 96 }}
          />
          <h2>ได้ {score}/{order.length} คะแนน!</h2>
          <p>{score >= Math.ceil(order.length * 0.8) ? 'เก่งมาก! รู้จักอุปกรณ์ได้อย่างแม่นยำ' : 'ลองทบทวนหน้าที่ของอุปกรณ์แล้วเล่นอีกครั้งนะ'}</p>
          <button className="btn-primary" onClick={restart}><RotateCcw size={16} /> เล่นอีกครั้ง</button>
        </div>
      ) : (
        <>
          <div style={{ fontSize: '0.9rem', color: '#6b7280', marginBottom: 8 }}>
            ข้อ {idx + 1}/{order.length} • คะแนน {score}
          </div>
          <div className="card" style={{ padding: '2rem 1.5rem' }}>
            <img
              src={current.sprite}
              alt={current.name}
              style={{ width: 120, height: 120, objectFit: 'contain', margin: '0 auto 10px', display: 'block', filter: 'drop-shadow(0 10px 18px rgba(15, 23, 42, 0.25))' }}
            />
            <p style={{ color: '#6b7280', margin: '0 0 4px' }}>อุปกรณ์นี้ใช้ {current.use}</p>
            <strong style={{ fontSize: '1.1rem' }}>อุปกรณ์นี้คืออะไร?</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 16 }}>
              {options.map((o) => {
                const isPicked = picked === o.name;
                const isCorrect = o.name === current.name;
                const show = picked !== null;
                return (
                  <button
                    key={o.name}
                    onClick={() => pick(o.name)}
                    disabled={show}
                    style={{
                      padding: '14px', borderRadius: 12, fontSize: '1.05rem', fontWeight: 700,
                      fontFamily: 'inherit', cursor: show ? 'default' : 'pointer',
                      background: show ? (isCorrect ? '#22c55e' : isPicked ? '#ef4444' : 'white') : 'white',
                      color: show && (isCorrect || isPicked) ? 'white' : '#1f2937',
                      border: '2px solid ' + (show && isCorrect ? '#16a34a' : '#e5e7eb'),
                      transition: 'all 0.2s',
                    }}
                  >
                    {o.name}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default DeviceMatch;
