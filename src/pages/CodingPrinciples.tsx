// หน้าหลักการเขียนโค้ด สำหรับนักเรียน ม.1–ม.3 ใช้คู่กับคอร์ส AI Vibe Coding
// เน้นอ่านโค้ดที่ AI สร้างให้เข้าใจ: แต่ละประโยคภาษาไทยในแผน ตรงกับโค้ดบรรทัดไหน
import { useState } from 'react';
import { Link } from 'react-router-dom';
import './CodingPrinciples.css';

type Concept = { id: string; name: string; plain: string; thai: string; code: string };

const CONCEPTS: Concept[] = [
  { id: 'var', name: 'ตัวแปร', plain: 'ช่องเก็บค่าที่เปลี่ยนได้ ต้องมีชื่อและค่าเริ่มต้น', thai: 'คะแนนเริ่มที่ 0', code: 'let score = 0;' },
  { id: 'if', name: 'เงื่อนไข', plain: 'เลือกทำเมื่อเหตุการณ์เป็นจริง', thai: 'ถ้าแมวรับปลาได้ ให้คะแนนเพิ่ม 1', code: 'if (catchFish) {\n  score = score + 1;\n}' },
  { id: 'loop', name: 'การวนซ้ำ', plain: 'ทำงานเดิมซ้ำจนกว่าจะถึงจุดหยุด', thai: 'ทุก 1 วินาที ให้สร้างปลาใหม่ 1 ตัว', code: 'setInterval(spawnFish, 1000);' },
  { id: 'func', name: 'ฟังก์ชัน', plain: 'ตั้งชื่อชุดคำสั่งที่ใช้ซ้ำ แล้วเรียกด้วยชื่อ', thai: 'ทำส่วน "สร้างปลาใหม่" ไว้เรียกใช้ซ้ำ', code: 'function spawnFish() {\n  fish.push({ x: randomX(), y: 0 });\n}' },
  { id: 'event', name: 'เหตุการณ์', plain: 'รอให้ผู้เล่นทำบางอย่าง แล้วตอบสนอง', thai: 'กดลูกศรซ้าย ให้แมวเลื่อนซ้าย', code: "document.addEventListener('keydown', (e) => {\n  if (e.key === 'ArrowLeft') cat.x -= 20;\n});" },
];

const GAME_LINES: { code: string; plan?: string }[] = [
  { code: 'let score = 0;', plan: 'คะแนนเริ่มที่ 0' },
  { code: 'let missed = 0;', plan: 'พลาดเริ่มที่ 0' },
  { code: '' },
  { code: 'function gameLoop() {', plan: 'ทำซ้ำไปเรื่อย ๆ' },
  { code: '  moveFish();' },
  { code: '  if (fishTouchesCat()) {', plan: 'ถ้าแมวรับปลาได้' },
  { code: '    score = score + 1;', plan: 'ให้คะแนนเพิ่ม 1' },
  { code: '    spawnFish();', plan: 'แล้วสร้างปลาใหม่' },
  { code: '  }' },
  { code: '  if (fishHitsFloor()) {', plan: 'ถ้าปลาหล่นพื้น' },
  { code: '    missed = missed + 1;', plan: 'ให้พลาดเพิ่ม 1' },
  { code: '  }' },
  { code: '  if (missed >= 3) {', plan: 'พลาดครบ 3 ครั้ง' },
  { code: '    showGameOver(score);', plan: 'เกมจบ แสดงคะแนน' },
  { code: '    return;' },
  { code: '  }' },
  { code: '  requestAnimationFrame(gameLoop);', plan: 'วนกลับไปทำซ้ำ' },
  { code: '}' },
];

const HABITS = [
  { title: 'ตั้งชื่อให้อ่านรู้เรื่อง', good: 'score, missed, spawnFish', bad: 'a, x2, doIt' },
  { title: 'ทำทีละส่วน ทดสอบทุกครั้ง', good: 'เพิ่มการควบคุม แล้วลองกดทันที', bad: 'สั่งทั้งเกมทีเดียว แล้วงงว่าพังตรงไหน' },
  { title: 'หนึ่งฟังก์ชัน หนึ่งหน้าที่', good: 'moveFish() ขยับปลาอย่างเดียว', bad: 'ฟังก์ชันเดียวทำทุกอย่างยาว 200 บรรทัด' },
  { title: 'เก็บรุ่นที่ยังเล่นได้', good: 'บันทึก game-v2.html ก่อนสั่งแก้', bad: 'แก้ทับไฟล์เดียวจนกลับไปไม่ได้' },
];

const BUG_STEPS = ['ทำอะไร: กดลูกศรขวาค้างไว้', 'เห็นอะไร: แมวหลุดออกนอกจอ', 'ควรเป็นอย่างไร: แมวหยุดที่ขอบจอ'];

export default function CodingPrinciples() {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div className="cp-page">
      <header className="cp-hero">
        <p className="cp-eyebrow">ใช้คู่กับคอร์ส AI Vibe Coding · ม.1–ม.3</p>
        <h1>หลักการเขียนโค้ด</h1>
        <p className="cp-lead">
          แม้ AI จะช่วยเขียนโค้ด เราต้องอ่านโค้ดให้เข้าใจ ทุกประโยคภาษาไทยในแผนของเรา มีโค้ดที่ทำหน้าที่ตรงกันเสมอ
        </p>
        <Link className="cp-btn" to="/curriculum/ai-vibe-coding/unit/1">ไปที่คอร์ส AI Vibe Coding</Link>
      </header>

      <section aria-labelledby="cp-concepts">
        <h2 id="cp-concepts">5 อย่างที่อยู่ในทุกโปรแกรม</h2>
        <div className="cp-grid">
          {CONCEPTS.map((c) => (
            <article key={c.id} className="cp-card">
              <h3>{c.name}</h3>
              <p>{c.plain}</p>
              <p className="cp-thai">“{c.thai}”</p>
              <pre className="cp-code"><code>{c.code}</code></pre>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="cp-read">
        <h2 id="cp-read">อ่านโค้ดเกมแมวเก็บปลา</h2>
        <p className="cp-muted">กดที่บรรทัดโค้ด เพื่อดูว่าตรงกับประโยคไหนในแผน</p>
        <div className="cp-reader">
          <ol className="cp-lines">
            {GAME_LINES.map((line, i) => (
              <li key={i}>
                {line.plan ? (
                  <button
                    type="button"
                    className={`cp-line${active === i ? ' is-active' : ''}`}
                    aria-pressed={active === i}
                    onClick={() => setActive(active === i ? null : i)}
                  >
                    <code>{line.code}</code>
                  </button>
                ) : (
                  <code className="cp-line is-plain">{line.code || ' '}</code>
                )}
              </li>
            ))}
          </ol>
          <aside className="cp-plan" aria-live="polite">
            <h3>ประโยคในแผน</h3>
            {active !== null && GAME_LINES[active].plan ? (
              <p className="cp-plan-text">“{GAME_LINES[active].plan}”</p>
            ) : (
              <p className="cp-muted">ยังไม่ได้เลือกบรรทัด</p>
            )}
          </aside>
        </div>
      </section>

      <section aria-labelledby="cp-habits">
        <h2 id="cp-habits">นิสัยของนักเขียนโค้ดที่ดี</h2>
        <div className="cp-grid">
          {HABITS.map((h) => (
            <article key={h.title} className="cp-card">
              <h3>{h.title}</h3>
              <p className="cp-good">ควรทำ: {h.good}</p>
              <p className="cp-bad">ควรเลี่ยง: {h.bad}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="cp-bug" className="cp-bug">
        <h2 id="cp-bug">เจอบั๊ก บอก AI ให้ครบ 3 ส่วน</h2>
        <ol>
          {BUG_STEPS.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="cp-muted">AI เขียนโค้ดผิดได้ ตรวจผลทุกครั้ง และเราต้องอธิบายได้ว่าเกมของเราทำงานอย่างไร</p>
      </section>
    </div>
  );
}
