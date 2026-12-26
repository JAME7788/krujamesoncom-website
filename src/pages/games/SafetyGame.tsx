import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, RotateCcw, ShieldCheck, ShieldAlert } from 'lucide-react';
import { useGameProgress } from '../../hooks/useGameProgress';
import { useGameTimers } from '../../hooks/useGameTimers';
import { createGameRoundGuard } from '../../utils/gameRoundGuard';
import './GameStyles.css';

interface Scenario { emoji: string; text: string; safe: boolean; why: string }

const SCENARIOS: Scenario[] = [
  { emoji: '🔐', text: 'ตั้งรหัสผ่านยาก ๆ และไม่บอกใคร', safe: true, why: 'รหัสผ่านที่ดีช่วยปกป้องบัญชีของเรา' },
  { emoji: '🎁', text: 'คลิกลิงก์ "คุณได้รับรางวัล! กรอกข้อมูลด่วน"', safe: false, why: 'เป็นกลลวง (ฟิชชิ่ง) เพื่อขโมยข้อมูล' },
  { emoji: '🏠', text: 'โพสต์บอกที่อยู่บ้านและเบอร์โทรให้คนแปลกหน้า', safe: false, why: 'ข้อมูลส่วนตัวไม่ควรเปิดเผยกับคนไม่รู้จัก' },
  { emoji: '🙋', text: 'บอกผู้ปกครองเมื่อเจอข้อความน่ากลัวออนไลน์', safe: true, why: 'ปรึกษาผู้ใหญ่เมื่อไม่สบายใจเสมอ' },
  { emoji: '📥', text: 'ดาวน์โหลดเกมเถื่อนจากเว็บที่ไม่รู้จัก', safe: false, why: 'อาจมีไวรัส/มัลแวร์แฝงมา' },
  { emoji: '🤝', text: 'ขออนุญาตก่อนใช้ภาพของคนอื่นและให้เครดิต', safe: true, why: 'เคารพลิขสิทธิ์และเจ้าของผลงาน' },
  { emoji: '💬', text: 'นัดเจอคนที่รู้จักกันแค่ในเกมโดยไม่บอกใคร', safe: false, why: 'อันตราย! ต้องบอกผู้ปกครองก่อนเสมอ' },
  { emoji: '🚪', text: 'ออกจากระบบ (Log out) เมื่อใช้คอมพิวเตอร์ส่วนกลางเสร็จ', safe: true, why: 'ป้องกันคนอื่นเข้าถึงบัญชีของเรา' },
  { emoji: '📰', text: 'แชร์ข่าวทันทีโดยไม่ตรวจว่าจริงหรือปลอม', safe: false, why: 'ควรตรวจแหล่งที่มาก่อนแชร์เสมอ' },
  { emoji: '⏰', text: 'พักสายตาและเลิกเล่นตามเวลาที่ตกลงกับผู้ปกครอง', safe: true, why: 'ใช้เทคโนโลยีอย่างพอดีและมีวินัย' },
  { emoji: '🔄', text: 'อัปเดตระบบและแอปจากร้านค้าอย่างเป็นทางการ', safe: true, why: 'การอัปเดตช่วยแก้ช่องโหว่และควรดาวน์โหลดจากแหล่งที่เชื่อถือได้' },
  { emoji: '📶', text: 'ทำธุรกรรมสำคัญผ่าน Wi-Fi สาธารณะที่ไม่รู้จัก', safe: false, why: 'เครือข่ายสาธารณะอาจไม่ปลอดภัย ควรหลีกเลี่ยงการส่งข้อมูลสำคัญ' },
  { emoji: '👤', text: 'ตั้งค่าบัญชีให้เห็นข้อมูลส่วนตัวเฉพาะคนที่รู้จัก', safe: true, why: 'การจำกัดผู้ชมช่วยลดการเปิดเผยข้อมูลส่วนตัวเกินความจำเป็น' },
  { emoji: '🔢', text: 'ใช้รหัสผ่าน 123456 เหมือนกันทุกบัญชี', safe: false, why: 'รหัสผ่านเดาง่ายและใช้ซ้ำทำให้หลายบัญชีเสี่ยงพร้อมกัน' },
  { emoji: '📸', text: 'ขออนุญาตเพื่อนก่อนโพสต์รูปที่มีเพื่อนอยู่ในภาพ', safe: true, why: 'ภาพใบหน้าเป็นข้อมูลของบุคคลอื่น จึงควรได้รับความยินยอมก่อนเผยแพร่' },
  { emoji: '🧑‍💻', text: 'ให้รหัสยืนยัน OTP กับคนที่โทรมาอ้างว่าเป็นเจ้าหน้าที่', safe: false, why: 'OTP เป็นข้อมูลลับ เจ้าหน้าที่จริงไม่ควรขอรหัสนี้จากเรา' },
  { emoji: '🚩', text: 'บล็อกและรายงานบัญชีที่คุกคามหรือส่งข้อความไม่เหมาะสม', safe: true, why: 'การบล็อก เก็บหลักฐาน และบอกผู้ใหญ่ช่วยหยุดการคุกคามออนไลน์' },
  { emoji: '📎', text: 'เปิดไฟล์แนบจากผู้ส่งที่ไม่รู้จักเพราะชื่อไฟล์ดูน่าสนใจ', safe: false, why: 'ไฟล์แนบอาจมีมัลแวร์ ควรตรวจผู้ส่งและไม่เปิดไฟล์ที่น่าสงสัย' },
];

const shuffle = <T,>(arr: T[]): T[] => [...arr].sort(() => Math.random() - 0.5);

const SafetyGame: React.FC = () => {
  const timers = useGameTimers();
  const roundGuard = useRef(createGameRoundGuard());
  const recordGame = useGameProgress('safety', 'ปลอดภัยหรือไม่ปลอดภัยออนไลน์');
  const [order] = useState<Scenario[]>(() => shuffle(SCENARIOS));
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [answered, setAnswered] = useState<boolean | null>(null);
  const [done, setDone] = useState(false);
  const cur = order[idx];

  const answer = (choice: boolean) => {
    if (answered !== null || done || !cur) return;
    if (!roundGuard.current.claim(`q-${idx}`)) return;
    const correct = choice === cur.safe;
    const nextScore = score + (correct ? 1 : 0);
    setAnswered(choice);
    if (correct) setScore(nextScore);
    timers.schedule(() => {
      if (idx + 1 >= order.length) {
        setDone(true);
        void recordGame(nextScore, undefined, order.length);
      } else {
        setIdx(idx + 1);
        setAnswered(null);
      }
    }, 1600);
  };

  const restart = () => {
    timers.clear();
    roundGuard.current.reset();
    setIdx(0);
    setScore(0);
    setAnswered(null);
    setDone(false);
  };

  const isCorrect = Boolean(cur) && answered !== null && answered === cur.safe;

  return (
    <div className="game-page compact-game-page" style={{ maxWidth: 620, textAlign: 'center' }}>
      <Link to="/games" className="btn-ghost" style={{ float: 'left' }}><ChevronLeft size={16} /> เกมทั้งหมด</Link>
      <h1>
        <img src="/images/games/blender/shield_firewall.png" alt="" className="blender-inline-icon" />
        ปลอดภัยหรือไม่ปลอดภัย?
      </h1>
      <p style={{ color: '#6b7280' }}>อ่านสถานการณ์แล้วเลือก — ฝึกใช้เทคโนโลยีอย่างปลอดภัย (ป.4-ม.3)</p>

      {done || !cur ? (
        <div className="card" style={{ padding: '2rem' }}>
          <img
            src={score >= Math.ceil(order.length * 0.8) ? '/images/games/blender/gold_star_3d.png' : '/images/games/blender/shield_firewall.png'}
            alt="โล่ความปลอดภัย 3D"
            className="blender-hero-sprite"
            style={{ width: 92, height: 92 }}
          />
          <h2>ได้ {score}/{order.length} คะแนน!</h2>
          <p>{score >= Math.ceil(order.length * 0.8) ? 'สุดยอด! รู้เท่าทันภัยออนไลน์' : 'ทบทวนเหตุผลแต่ละข้อ แล้วลองใหม่นะ'}</p>
          <button className="btn-primary" onClick={restart}><RotateCcw size={16} /> เล่นอีกครั้ง</button>
        </div>
      ) : (
        <>
          <div style={{ fontSize: '0.9rem', color: '#6b7280', marginBottom: 8 }}>
            ข้อ {idx + 1}/{order.length} • คะแนน {score}
          </div>
          <div className="card" style={{ padding: '2rem 1.5rem' }}>
            <div style={{ fontSize: '3.5rem', marginBottom: 8 }}>{cur.emoji}</div>
            <p style={{ fontSize: '1.15rem', fontWeight: 600, minHeight: 56 }}>{cur.text}</p>

            {answered === null ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
                <button onClick={() => answer(true)} style={btn('#22c55e')}>
                  <ShieldCheck size={22} /> ปลอดภัย
                </button>
                <button onClick={() => answer(false)} style={btn('#ef4444')}>
                  <ShieldAlert size={22} /> ไม่ปลอดภัย
                </button>
              </div>
            ) : (
              <div style={{
                marginTop: 12, padding: 14, borderRadius: 12,
                background: isCorrect ? '#dcfce7' : '#fee2e2',
                color: isCorrect ? '#166534' : '#991b1b',
              }}>
                <strong style={{ fontSize: '1.1rem' }}>
                  {isCorrect ? '✅ ถูกต้อง!' : '❌ ยังไม่ใช่'} — {cur.safe ? 'ปลอดภัย 👍' : 'ไม่ปลอดภัย ⚠️'}
                </strong>
                <p style={{ margin: '6px 0 0', fontSize: '0.9rem' }}>{cur.why}</p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const btn = (color: string): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  padding: '16px', borderRadius: 14, background: color, color: 'white', border: 0,
  fontFamily: 'inherit', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer',
});

export default SafetyGame;
