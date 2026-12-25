import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  availableExamGrades,
  curriculumExamSets,
  getExamSetById,
  getExamSetsByGrade,
} from '../src/data/curriculumExamBank';
import { INTERACTIVE_WORKSHEET_TEMPLATES } from '../src/data/interactiveWorksheetTemplates';
import { gradeInteractiveWorksheet, getShuffledBlocks } from '../src/utils/interactiveWorksheetEngine';
import { findGrade, grades } from '../src/data/curriculum';
import { resolveIndicatorLessons } from '../src/pages/IndicatorDetail';
import { findExamSetFromParam, getExamSubjectForGrade } from '../src/pages/Quiz';
import { classroomToGradeId } from '../src/pages/Resources';
import { findNextScheduleSlot } from '../src/pages/Home';
import { defaultExitTicketSubject } from '../src/components/ExitTicketModal';
import { buildPyodideWorkerSource, PYTHON_EXECUTION_TIMEOUT_MS } from '../src/components/PythonLab';
import {
  loadAllMissedQuestions,
  recordMissedQuestion,
  resolveReviewAttempt,
} from '../src/services/spacedRepetitionService';
import { speak as speakTTS, stop as stopTTS } from '../src/services/ttsService';

const readSrc = (relPath: string) =>
  readFileSync(new URL(`../src/${relPath}`, import.meta.url), 'utf8');

describe('P0-5: Curriculum Exam Bank Integrity & Quiz Subject/Route Mapping', () => {
  it('covers all 9 classrooms ป.1–ม.3 directly without silent fallback to ป.1', () => {
    expect(availableExamGrades).toEqual([
      'ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6', 'ม.1', 'ม.2', 'ม.3',
    ]);
    for (const g of availableExamGrades) {
      const sets = getExamSetsByGrade(g);
      expect(sets.length, `missing sets for ${g}`).toBeGreaterThanOrEqual(2);
      expect(sets.every((s) => s.grade === g), `grade mismatch for ${g}`).toBe(true);
    }
  });

  it('has zero malformed >4-option or glued-choice questions and zero disallowed emojis', () => {
    const emojiRe = /[\u{1FA70}-\u{1FAFF}]/u;
    const answerHistogram = new Map<number, number>();
    for (const set of curriculumExamSets) {
      expect(set.questions.length).toBe(set.totalQuestions);
      for (const q of set.questions) {
        expect(q.options.length, `${q.id} option count`).toBeGreaterThanOrEqual(3);
        expect(q.options.length, `${q.id} option count`).toBeLessThanOrEqual(4);
        expect(q.answerIndex, `${q.id} answerIndex`).toBeGreaterThanOrEqual(0);
        expect(q.answerIndex, `${q.id} answerIndex`).toBeLessThan(q.options.length);
        for (const opt of q.options) {
          expect(opt).not.toMatch(/\n/);
          expect(opt).not.toMatch(/\s[กขคง]\.\s/);
        }
        expect(emojiRe.test(JSON.stringify(q)), `disallowed emoji in ${q.id}`).toBe(false);
        answerHistogram.set(q.answerIndex, (answerHistogram.get(q.answerIndex) || 0) + 1);
      }
    }
    // Answers must not all be stuck at 0
    expect((answerHistogram.get(1) || 0)).toBeGreaterThan(50);
    expect((answerHistogram.get(2) || 0)).toBeGreaterThan(50);
    expect((answerHistogram.get(3) || 0)).toBeGreaterThan(30);
  });

  it('fixes verified incorrect answer keys across primary and middle school sets', () => {
    const qP1 = getExamSetById('exam_ป1_set1')!.questions.find((q) => q.id === 'exam_ป1_set1_q5')!;
    expect(qP1.answerIndex).toBe(2);
    expect(qP1.options[qP1.answerIndex]).toContain('คุณครู');

    const qP4 = getExamSetById('exam_ป4_set1')!.questions.find((q) => q.id === 'exam_ป4_set1_q2')!;
    expect(qP4.answerIndex).toBe(3);
    expect(qP4.options[qP4.answerIndex]).toContain('PowerPoint');

    const qM2Pow = getExamSetById('exam_ม2_set3')!.questions.find((q) => q.id === 'exam_ม2_set3_q6')!;
    expect(qM2Pow.answerIndex).toBe(2);
    expect(qM2Pow.options[qM2Pow.answerIndex]).toBe('**');

    const qM2List = getExamSetById('exam_ม2_set3')!.questions.find((q) => q.id === 'exam_ม2_set3_q8')!;
    expect(qM2List.answerIndex).toBe(1);
    expect(qM2List.options[qM2List.answerIndex]).toContain('[');
  });

  it('maps exam subject by grade (primary => main, middle => cs) and parses m2-cs_2 route param', () => {
    expect(getExamSubjectForGrade('ป.1')).toBe('main');
    expect(getExamSubjectForGrade('ป.3')).toBe('main');
    expect(getExamSubjectForGrade('ป.6')).toBe('main');
    expect(getExamSubjectForGrade('ม.1')).toBe('cs');
    expect(getExamSubjectForGrade('ม.3')).toBe('cs');

    const m2Set2 = findExamSetFromParam('m2-cs_2');
    expect(m2Set2?.grade).toBe('ม.2');
    expect(m2Set2?.setNumber).toBe(2);

    const p3Set2 = findExamSetFromParam('p3_2');
    expect(p3Set2?.grade).toBe('ป.3');
    expect(p3Set2?.setNumber).toBe(2);
  });

  it('does not leak live quiz score on the UnitDetail submit button', () => {
    const unitDetailCode = readSrc('pages/UnitDetail.tsx');
    expect(unitDetailCode).not.toContain('ส่งคำตอบ (${score}/${maxScore})');
    expect(unitDetailCode).toContain("savingQuiz ? 'กำลังบันทึก...' : 'ส่งคำตอบ'");
  });
});

describe('P1-8: Interactive Worksheet Grading & Indicator Lesson Index Normalization', () => {
  it('treats visually identical ป.2 block_order blocks as interchangeable (no false wrong)', () => {
    const p2Tpl = INTERACTIVE_WORKSHEET_TEMPLATES.find((t) => t.id === 'ws-p2-block-robot')!;
    const blockItem = p2Tpl.spec.items.find((i) => i.id === 'p2_r_q1')!;
    expect(blockItem.kind).toBe('block_order');
    if (blockItem.kind !== 'block_order') return;

    // Swapping b1 and b2 (both "เดินไปทางขวา 1 ช่อง") must still score 3/3 and be marked correct
    const swappedRes = gradeInteractiveWorksheet(
      { version: 1, items: [blockItem] },
      { p2_r_q1: ['b2', 'b1', 'b3', 'b4'] },
    );
    expect(swappedRes.pScore).toBe(3);
    expect(swappedRes.details[0].correct).toBe(true);

    // Shuffled display must not show the exact answer sequence of labels
    const shuffled = getShuffledBlocks(blockItem);
    const labelById = new Map(blockItem.blocks.map((b) => [b.id, b.label]));
    const sameLabelOrder = shuffled.every(
      (b, idx) => b.label === labelById.get(blockItem.correctOrder[idx]),
    );
    expect(sameLabelOrder).toBe(false);
  });

  it('never awards full points on partial match_group answers (3/4 on 2-pt question < 2)', () => {
    const p1Tpl = INTERACTIVE_WORKSHEET_TEMPLATES.find((t) => t.id === 'ws-p1-algo-daily')!;
    const matchItem = p1Tpl.spec.items.find((i) => i.id === 'p1_a_q4')!;
    expect(matchItem.kind).toBe('match_group');
    if (matchItem.kind !== 'match_group') return;

    const partialRes = gradeInteractiveWorksheet(
      { version: 1, items: [matchItem] },
      {
        p1_a_q4: {
          m1: 'study',
          m2: 'personal',
          m3: 'study',
          m4: 'study', // wrong (expected 'personal')
        },
      },
    );
    expect(partialRes.details[0].correct).toBe(false);
    expect(partialRes.pScore).toBeLessThan(matchItem.points);
    expect(partialRes.pScore).toBe(1);
  });

  it('resolves both 0-based (ai-vibe-coding, m1-cs, electives) and 1-based (p1–p6) indicator lessons', () => {
    const aiVibe = findGrade('ai-vibe-coding')!;
    const ind0 = resolveIndicatorLessons(aiVibe, aiVibe.indicators[0]);
    const ind1 = resolveIndicatorLessons(aiVibe, aiVibe.indicators[1]);
    expect(ind0.map((x) => x.lesson.url)).toEqual(['/coding-principles', '/games']);
    expect(ind1.map((x) => x.lesson.url)).toEqual([
      'https://app.diagrams.net/',
      'https://codepen.io/pen/',
    ]);

    const p1 = findGrade('p1')!;
    const p1IndLast = resolveIndicatorLessons(p1, p1.indicators[4]); // lessons: [1, 10]
    expect(p1IndLast.map((x) => x.idx)).toEqual([0, 9]);

    // Every course with non-empty indicator.lessons resolves at least as many lessons as valid indices
    for (const g of grades) {
      for (const ind of g.indicators) {
        if (ind.lessons.length > 0) {
          const resolved = resolveIndicatorLessons(g, ind);
          expect(resolved.length, `${g.id} ${ind.code}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('P0-3, P0-4, P0-7, P1-9, P1-10, P2-2: Student Flows, Security & UI Fixes', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
  });

  it('hides editable Google Drive folder link on IsKnowledgeBlog behind isAdmin check and subscribes to AuthContext', () => {
    const code = readSrc('pages/IsKnowledgeBlog.tsx');
    expect(code).toContain('useAuth()');
    expect(code).toContain('const isAdmin = isAdminAuthed()');
    expect(code).toMatch(/\{isAdmin\s*&&\s*\([\s\S]*?GOOGLE_DRIVE_SLIDES_FOLDER_URL/);
  });

  it('hydrates progress + grade preview in ReportCard and ParentPortal and respects grading policy', () => {
    const rc = readSrc('pages/ReportCard.tsx');
    expect(rc).toContain('fetchStudentProgress');
    expect(rc).toContain('syncStudentGradesFromProgress');

    const pp = readSrc('pages/ParentPortal.tsx');
    expect(pp).toContain('syncStudentGradesFromProgress');
    expect(pp).toContain('checkAchievements');
    expect(pp).toContain('getGradingPolicy');
    expect(pp).not.toContain('/70');
    expect(pp).not.toContain('/100');
  });

  it('defaults ExitTicket subject to main for primary classrooms and cs for middle classrooms', () => {
    expect(defaultExitTicketSubject('ป.1')).toBe('main');
    expect(defaultExitTicketSubject('ป.6')).toBe('main');
    expect(defaultExitTicketSubject('ม.1')).toBe('cs');
    expect(defaultExitTicketSubject('ม.3')).toBe('cs');
  });

  it('runs PythonLab in an isolated Web Worker with timeout and fresh globals', () => {
    expect(PYTHON_EXECUTION_TIMEOUT_MS).toBeGreaterThanOrEqual(3000);
    expect(PYTHON_EXECUTION_TIMEOUT_MS).toBeLessThanOrEqual(10000);
    const workerSrc = buildPyodideWorkerSource();
    expect(workerSrc).toContain('exec(__kj_user_code__, {})');
    const labCode = readSrc('components/PythonLab.tsx');
    expect(labCode).not.toContain('document.head.appendChild(script)');
    expect(labCode).toContain('terminateWorker');
    expect(labCode).toContain('key={`${challenge.id}-${blocklyResetKey}`}');
  });

  it('maps Resources classroom grade filter for ม.1–ม.3 to m1-cs..m3-cs', () => {
    expect(classroomToGradeId('ป.3')).toBe('p3');
    expect(classroomToGradeId('ม.1')).toBe('m1-cs');
    expect(classroomToGradeId('ม.2')).toBe('m2-cs');
    expect(classroomToGradeId('ม.3')).toBe('m3-cs');
    expect(classroomToGradeId('ผู้ทดลองภายนอก')).toBe('all');
  });

  it('skips already-finished periods today in Home findNextScheduleSlot', () => {
    const slots = [
      { day: 1, period: 1, start: '08:30', end: '09:30', classroom: 'ป.4', subject: 'วิทยาการคำนวณ' },
      { day: 3, period: 2, start: '09:30', end: '10:30', classroom: 'ป.4', subject: 'วิทยาการคำนวณ' },
    ];
    // Monday at 11:00 (after Monday 08:30-09:30 ended) -> must pick Wednesday (day 3), not Monday!
    const mondayAfterClass = new Date('2026-11-02T11:00:00');
    expect(mondayAfterClass.getDay()).toBe(1);
    const { activeSlot, nextSlot } = findNextScheduleSlot(slots, mondayAfterClass);
    expect(activeSlot).toBeNull();
    expect(nextSlot?.day).toBe(3);
  });

  it('serializes mastered spaced-repetition items with finite JSON-safe nextReviewDue (never null)', () => {
    recordMissedQuestion('std_sr_1', {
      id: 'q_sr_1',
      text: '1+1=?',
      options: ['1', '2', '3'],
      answerIndex: 1,
      explanation: '2',
      source: 'test',
    });
    resolveReviewAttempt('std_sr_1', 'q_sr_1', true);
    resolveReviewAttempt('std_sr_1', 'q_sr_1', true);
    const third = resolveReviewAttempt('std_sr_1', 'q_sr_1', true);
    expect(third.mastered).toBe(true);

    const raw = localStorage.getItem('kj_spaced_review_mistakes_v1')!;
    expect(raw).not.toContain('"nextReviewDue":null');
    const loaded = loadAllMissedQuestions('std_sr_1');
    expect(loaded[0].mastered).toBe(true);
    expect(Number.isFinite(loaded[0].nextReviewDue)).toBe(true);
    expect(loaded[0].nextReviewDue).toBe(Number.MAX_SAFE_INTEGER);

    expect(readSrc('components/SmartSpacedReviewWidget.tsx')).not.toContain('+10 XP');
  });

  it('keeps Thai lang in ttsService (no English fallback) and fires onEnd on onerror/stop', () => {
    const spoken: Array<{ lang: string; voice: unknown; onend?: () => void; onerror?: () => void }> = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      text: string;
      lang = '';
      voice: unknown = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend?: () => void;
      onerror?: () => void;
      constructor(t: string) {
        this.text = t;
      }
    });
    vi.stubGlobal('window', {
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', name: 'English' }],
        speak: (u: { lang: string; voice: unknown; onend?: () => void; onerror?: () => void }) => spoken.push(u),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        speaking: false,
        paused: false,
        onvoiceschanged: null,
      },
    });

    const onEnd = vi.fn();
    expect(speakTTS('สวัสดี', { onEnd })).toBe(true);
    expect(spoken[0].voice).toBeNull();
    expect(spoken[0].lang).toBe('th-TH');

    // Error must trigger cleanup callback once
    spoken[0].onerror?.();
    spoken[0].onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Calling stop() must also clear active speaking state
    const onEnd2 = vi.fn();
    speakTTS('ทดสอบ', { onEnd: onEnd2 });
    stopTTS();
    expect(onEnd2).toHaveBeenCalledTimes(1);
  });

  it('adds referrerPolicy and Drive fallback on RichSlideViewer and Curriculum covers, and fixes CSS/Leaderboard/Canvas/Login', () => {
    const rsv = readSrc('components/RichSlideViewer.tsx');
    expect(rsv).toContain('getNextDriveImageFallbackUrl');
    expect(rsv.match(/referrerPolicy="no-referrer"/g)?.length).toBeGreaterThanOrEqual(4);

    const cur = readSrc('pages/Curriculum.tsx');
    expect(cur).toContain('getNextDriveImageFallbackUrl');
    expect(cur.match(/referrerPolicy="no-referrer"/g)?.length).toBeGreaterThanOrEqual(2);

    expect(readSrc('pages/CodingPrinciples.css')).toContain('padding: 96px');
    expect(readSrc('pages/Quiz.css')).toContain('padding: 6rem');
    expect(readSrc('pages/Quiz.css')).toContain('[data-theme="dark"]');

    const lb = readSrc('components/LeaderboardSection.tsx');
    expect(lb).not.toContain('เลขที่ {leader.studentNo}');

    const hw = readSrc('pages/HomeworkStudent.tsx');
    expect(hw).toContain("if (submitModeTab === 'canvas_draw' && hasCanvasStrokes)");

    const login = readSrc('pages/Login.tsx');
    expect(login).toMatch(/setSelected\(\[\]\);\s*setSearch\(''\);/);
  });
});
