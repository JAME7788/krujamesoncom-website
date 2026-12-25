import { beforeEach, describe, expect, it } from 'vitest';
import {
  PRACTICE_PASS_SCORE,
  applyManualAssessmentsToGrades,
  applyPostLessonAssessmentToGrades,
  cacheGradesLocally,
  computeBreakdown,
  createManualAssessment,
  deleteManualAssessment,
  getIndicators,
  initClassroom,
  loadGrades,
  loadManualAssessments,
  mergeManualIndicatorForTest,
  mergeStudentGradeForTest,
  saveManualAssessments,
  saveManualAssessmentScores,
  syncFromProgress,
  updateFinalExam,
  updateManualAssessmentScore,
  updatePracticeCriteriaScores,
  updateTeacherKnowledgeScore,
  type IndicatorScore,
  type StudentGrade,
} from '../src/services/gradeService';
import { setActiveGradingPeriod } from '../src/services/gradingPeriodService';
import { finalizeGradebook, loadGradebookWorkflow, reopenGradebook } from '../src/services/gradebookWorkflowService';
import { applyPostLessonAssessmentsToGradeRows } from '../src/services/postLessonGradeSync';
import { calculateStudentAttendanceStats, getClassroomExportSummary } from '../src/services/gradeExportService';
import {
  generatePp5CompleteDocxHtml,
  generatePp5CompleteSpreadsheetXml,
  generatePp6CompleteDocxHtml,
  generatePp6CompleteSpreadsheetXml,
} from '../src/services/pp5CompleteGeneratorService';
import { buildDocx, escapeXml, sanitizeXmlText } from '../src/utils/docxWriter';
import { buildLessonRecordParagraphs } from '../src/utils/lessonRecordDocx';
import { computeResearchData } from '../src/services/researchService';
import { findSheetCornerGroups } from '../src/utils/omrScanner';
import { computeKr20 } from '../src/utils/examAnalysis';
import { fetchExamAttempts, saveExamAttempt } from '../src/services/examService';
import { newPaperExam, savePaperResult } from '../src/services/paperExamService';
import { addSkillAssignment, loadSkillGradeData } from '../src/services/skillGradeService';
import { clearProgressCache, saveQuizAttempt } from '../src/services/progressService';

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  public throwOnSet = false;
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) {
    if (this.throwOnSet) throw new DOMException('QuotaExceededError');
    this.data.set(key, String(value));
  }
}

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
  setActiveGradingPeriod({ academicYear: '2569', term: '1' });
});

describe('P0-1: gradeService legacyTeacherK, deleted last work, merge & storage guards', () => {
  it('does not lock K at 0 on freshly initialized classrooms when applying manual work or syncing progress', () => {
    initClassroom('ป.4', 'main', { syncCloud: false });
    const students = loadGrades('ป.4', 'main');
    const student = students[0];
    const ind = getIndicators('ป.4', 'main')[0];

    const work = createManualAssessment('ป.4', 'main', {
      title: 'ใบงานทดสอบ 1',
      indicatorId: ind.id,
      category: 'k',
      maxScore: 10,
    });
    updateManualAssessmentScore('ป.4', 'main', work.id, student.studentCode, 10);
    applyManualAssessmentsToGrades('ป.4', 'main');

    const updated = loadGrades('ป.4', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(updated.indicators[ind.id].teacherK).toBeUndefined();
    expect(updated.indicators[ind.id].manualK).toBe(ind.maxScore);
    expect(updated.indicators[ind.id].k).toBe(ind.maxScore);
  });

  it('does not promote untouched k=0 into teacherK=0 during syncFromProgress', async () => {
    clearProgressCache();
    initClassroom('ป.1', 'main', { syncCloud: false });
    const student = loadGrades('ป.1', 'main')[0];
    const ind = getIndicators('ป.1', 'main')[0];
    const studentId = `ป.1_${student.studentNo}_${student.name.replace(/\s/g, '')}`;
    // ใน curriculum.ts ชั้น ป.1 หน่วยที่ 2 เชื่อมกับตัวชี้วัดแรก (cs_p1_1)
    await saveQuizAttempt(studentId, 'p1', 2, 10, 10);

    syncFromProgress('ป.1', student.studentCode, studentId, 'main', 'local');

    const updated = loadGrades('ป.1', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(updated.indicators[ind.id].teacherK).toBeUndefined();
    expect(updated.indicators[ind.id].k).toBe(ind.maxScore);
    clearProgressCache();
  });

  it('clears manualK and manualPScore when the last manual assessment is deleted', () => {
    initClassroom('ป.4', 'main', { syncCloud: false });
    const student = loadGrades('ป.4', 'main')[0];
    const ind = getIndicators('ป.4', 'main')[0];

    const work = createManualAssessment('ป.4', 'main', {
      title: 'งานชิ้นเดียว',
      indicatorId: ind.id,
      category: 'k',
      maxScore: 10,
    });
    updateManualAssessmentScore('ป.4', 'main', work.id, student.studentCode, 8);
    applyManualAssessmentsToGrades('ป.4', 'main');
    expect(loadGrades('ป.4', 'main')[0].indicators[ind.id].k).toBeGreaterThan(0);

    // Delete the sole manual assessment and re-apply
    deleteManualAssessment('ป.4', 'main', work.id);
    expect(loadManualAssessments('ป.4', 'main')).toHaveLength(0);
    const res = applyManualAssessmentsToGrades('ป.4', 'main');
    expect(res.studentsUpdated).toBeGreaterThan(0);

    const afterDelete = loadGrades('ป.4', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(afterDelete.indicators[ind.id].manualK).toBe(0);
    expect(afterDelete.indicators[ind.id].k).toBe(0);
  });

  it('preserves explicit teacherK=0 override and respects recency in mergeManualIndicatorForTest', () => {
    initClassroom('ป.4', 'main', { syncCloud: false });
    const student = loadGrades('ป.4', 'main')[0];
    const ind = getIndicators('ป.4', 'main')[0];

    updateTeacherKnowledgeScore('ป.4', student.studentCode, ind.id, 0, 'main');
    const work = createManualAssessment('ป.4', 'main', {
      title: 'งาน 1',
      indicatorId: ind.id,
      category: 'k',
      maxScore: 10,
    });
    updateManualAssessmentScore('ป.4', 'main', work.id, student.studentCode, 10);
    applyManualAssessmentsToGrades('ป.4', 'main');

    const afterApply = loadGrades('ป.4', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(afterApply.indicators[ind.id].teacherK).toBe(0);
    expect(afterApply.indicators[ind.id].k).toBe(0);

    const remote: IndicatorScore = {
      k: 15, maxK: 15, teacherK: 15, teacherKUpdatedAt: 1000,
      p: 'ดี', pScore: 30, teacherPScore: 30, a: true, teacherA: true, note: 'old', updatedAt: 1000,
    };
    const incoming: IndicatorScore = {
      k: 9, maxK: 15, teacherK: 9, teacherKUpdatedAt: 2000, manualK: 12,
      p: 'ปานกลาง', pScore: 18, teacherPScore: 18, a: false, teacherA: false, note: 'new', updatedAt: 2000,
    };
    const merged = mergeManualIndicatorForTest(remote, incoming);
    expect(merged.teacherK).toBe(9);
    expect(merged.k).toBe(9);
    expect(merged.teacherPScore).toBe(18);
    expect(merged.teacherA).toBe(false);
    expect(merged.note).toBe('new');

    const remoteStudent: StudentGrade = {
      studentCode: 's1', classroom: 'ม.1', studentNo: 1, name: 'Test', emoji: '👤',
      midtermExam: 15, midtermExamUpdatedAt: 1000, indicators: {}, updatedAt: 1000,
    };
    const clearedExamStudent: StudentGrade = {
      ...remoteStudent, midtermExam: undefined, midtermExamUpdatedAt: 2000, updatedAt: 2000,
    };
    expect(mergeStudentGradeForTest(remoteStudent, clearedExamStudent).midtermExam).toBeUndefined();
  });

  it('does not crash when localStorage quota is exceeded in saveManualAssessments/Scores', () => {
    storage.throwOnSet = true;
    expect(() => saveManualAssessments('ป.4', [], 'main')).not.toThrow();
    expect(() => saveManualAssessmentScores('ป.4', {}, 'main')).not.toThrow();
  });
});

describe('P0-2: Official ปพ.5/ปพ.6 unconfirmed evaluations, DOCX writer, lessonRecordDocx & researchService', () => {
  it('never fabricates unconfirmed qualitative evaluations as 3 or "3 + ไม่ผ่าน" and uses primary total 50', () => {
    const summary = getClassroomExportSummary('ป.1', 'main');
    expect(summary.rows[0].characteristicsScore).toBeNull();

    const pp5Html = generatePp5CompleteDocxHtml(summary);
    expect(pp5Html).toContain('รวม ๕๐ คะแนน');
    expect(pp5Html).toContain('รวมทั้งสิ้น<br>(50)');
    expect(pp5Html).not.toContain('รวม ๑๐๐ คะแนน');
    // Unconfirmed students must show '-' instead of fabricated '3' next to 'ไม่ผ่าน'
    expect(pp5Html).not.toContain('>3</td>\n          <td class="text-center bold" style="color: #15803d;">ไม่ผ่าน</td>');

    const pp5Xml = generatePp5CompleteSpreadsheetXml(summary);
    expect(pp5Xml).toContain('<Data ss:Type="String">รวม 50</Data>');
    expect(pp5Xml).toContain('<Cell ss:StyleID="CellBorder"><Data ss:Type="String">-</Data></Cell>');

    const pp6Html = generatePp6CompleteDocxHtml(summary);
    expect(pp6Html).toContain('<strong>คุณลักษณะอันพึงประสงค์ของสถานศึกษา:</strong> -');

    const pp6Xml = generatePp6CompleteSpreadsheetXml(summary);
    expect(pp6Xml).toContain('คุณลักษณะอันพึงประสงค์: -');
  });

  it('sanitizes illegal XML 1.0 control chars and converts newlines to <w:br/> in docxWriter', async () => {
    expect(sanitizeXmlText('สวัสดี\u0000\u0008\u000B\u001Fโลก')).toBe('สวัสดีโลก');
    expect(escapeXml('A&B <C> "D" \'E\'')).toBe('A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;');

    const blob = buildDocx([{ runs: [{ text: 'บรรทัด 1\nบรรทัด 2\u0000' }] }]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    const docXmlStart = text.indexOf('<w:document');
    const docXmlEnd = text.indexOf('</w:document>') + '</w:document>'.length;
    const documentXml = text.slice(docXmlStart, docXmlEnd);
    expect(documentXml).toContain('<w:br/>');
    expect(documentXml).not.toContain('\u0000');
  });

  it('uses มัธยมศึกษา for secondary classes and ประถมศึกษา for primary classes in lessonRecordDocx', () => {
    const base = {
      courseName: 'วิทยาการคำนวณ',
      unitNo: 1,
      unitTitle: 'แนวคิดเชิงคำนวณ',
      planNo: 1,
      planTitle: 'การแบ่งปัญหาใหญ่เป็นปัญหาย่อย',
      week: 1,
      day: '15',
      month: 'พฤษภาคม',
      buddhistYear: '2569',
      semester: 1,
      academicYear: '2569',
      totalStudents: 12,
      passedCount: 11,
      summary: 'ผ่านเกณฑ์',
      problems: '-',
      improvements: '-',
      teacherName: 'ครูเจมส์',
      teacherPosition: 'ครู',
      deputyName: 'รอง ผอ.',
      directorName: 'ผอ.',
      schoolName: 'โรงเรียนบ้านคลองมดแดง',
    };

    const m1Paragraphs = buildLessonRecordParagraphs({ ...base, classroom: 'ม.1', gradeLabel: '1' });
    const m1Header = m1Paragraphs.find((p) => p !== '__PAGEBREAK__' && p.runs.some((r) => r.text.includes('มัธยมศึกษา')));
    expect(m1Header).toBeDefined();

    const p1Paragraphs = buildLessonRecordParagraphs({ ...base, classroom: 'ป.1', gradeLabel: '1' });
    const p1Header = p1Paragraphs.find((p) => p !== '__PAGEBREAK__' && p.runs.some((r) => r.text.includes('ประถมศึกษา')));
    expect(p1Header).toBeDefined();
  });

  it('computes E1/E2 and passRate per classroom gradingPolicy in researchService', () => {
    initClassroom('ป.2', 'main', { syncCloud: false });
    const rows = loadGrades('ป.2', 'main');
    const inds = getIndicators('ป.2', 'main');
    // Student 1: full primary score (35 collected + 15 final = 50/50 -> 100%)
    inds.forEach((ind) => {
      rows[0].indicators[ind.id] = {
        k: ind.maxScore, maxK: ind.maxScore, webK: ind.maxScore,
        p: 'ดี', pScore: 30, pAssessed: true, practicePassed: true,
        a: true, aAssessed: true, updatedAt: Date.now(),
      };
    });
    // Student 2: evaluated genuine 0 score
    inds.forEach((ind) => {
      rows[1].indicators[ind.id] = {
        k: 0, maxK: ind.maxScore, teacherK: 0, teacherKUpdatedAt: Date.now(),
        p: 'พอใช้', pScore: 0, pAssessed: true, practicePassed: false,
        a: false, aAssessed: true, updatedAt: Date.now(),
      };
    });
    cacheGradesLocally('ป.2', rows, 'main');
    updateFinalExam('ป.2', rows[0].studentCode, 15, 'main');
    updateFinalExam('ป.2', rows[1].studentCode, 0, 'main');

    const data = computeResearchData('ป.2');
    expect(data.n).toBe(2);
    expect(data.passRate).toBe(50);
    expect(data.e1).toBe(50);
    expect(data.e2).toBe(50);
    expect(data.achievementMean100).toBe(50);
  });
});

describe('P1-3: OMR fiducials, paperExam manualAssessment storage, examService scoping & weighted KR-20', () => {
  it('finds valid sheet corners despite a larger dark distractor blob and supports landscape 2-sheet split', () => {
    const mk = (cx: number, cy: number, area: number) => ({
      cx, cy, area, width: Math.sqrt(area), height: Math.sqrt(area), squareness: 2,
    });
    // Sheet 1 at ~3 px/mm (552x372, marker 21x21 = 441 px^2 -> exact 49/22816 ratio ~0.00215)
    const sheet1 = [mk(100, 100, 441), mk(652, 100, 441), mk(100, 472, 441), mk(652, 472, 441)];
    // Huge dark object on desk
    const distractor = mk(1200, 900, 4000);
    const groupsWithNoise = findSheetCornerGroups([distractor, ...sheet1]);
    expect(groupsWithNoise).toHaveLength(1);

    // Two sheets side-by-side in landscape orientation
    const sheet2 = [mk(760, 100, 441), mk(1312, 100, 441), mk(760, 472, 441), mk(1312, 472, 441)];
    const landscapeGroups = findSheetCornerGroups([...sheet1, ...sheet2]);
    expect(landscapeGroups).toHaveLength(2);
  });

  it('stores indicator OMR scores as manualAssessment instead of overwriting teacherK', async () => {
    initClassroom('ป.4', 'main', { syncCloud: false });
    const student = loadGrades('ป.4', 'main')[0];
    const ind = getIndicators('ป.4', 'main')[0];
    const exam = {
      ...newPaperExam([], 'ป.4', 'main'),
      title: 'สอบย่อยตัวชี้วัด 1',
      questionCount: 4,
      keyMasks: [1, 1, 1, 1],
      points: [1, 1, 1, 1],
      gradebookTarget: 'indicator' as const,
      indicatorId: ind.id,
    };

    const res = await savePaperResult(exam, student.studentNo, [0, 0, 0, 0]);
    expect(res.gradebook).toBe('saved');
    const updated = loadGrades('ป.4', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(updated.indicators[ind.id].teacherK).toBeUndefined();
    expect(updated.indicators[ind.id].manualK).toBe(ind.maxScore);
    expect(updated.indicators[ind.id].k).toBe(ind.maxScore);
  });

  it('scopes fetchExamAttempts by classroom and computes weighted KR-20 consistently', async () => {
    await saveExamAttempt({
      id: 'att_p4', studentId: 'ป.4_1_A', studentName: 'A', classroom: 'ป.4',
      examSetId: 'set1', examTitle: 'Exam', score: 4, totalQuestions: 4,
      percentage: 100, passed: true, answers: { q1: 0, q2: 0 }, timeSpentSeconds: 10, timestamp: 100,
    });
    await saveExamAttempt({
      id: 'att_m1', studentId: 'ม.1_1_B', studentName: 'B', classroom: 'ม.1',
      examSetId: 'set2', examTitle: 'Exam M1', score: 3, totalQuestions: 4,
      percentage: 75, passed: true, answers: { q1: 0, q2: 1 }, timeSpentSeconds: 10, timestamp: 200,
    });

    const m1Only = await fetchExamAttempts(undefined, 'ม.1');
    expect(m1Only.every((a) => a.classroom === 'ม.1')).toBe(true);
    expect(m1Only.some((a) => a.id === 'att_p4')).toBe(false);

    const kr = computeKr20([
      {
        id: '1', studentId: 's1', studentName: '1', classroom: 'ม.1', examSetId: 'e', examTitle: 'e',
        score: 5, totalQuestions: 5, percentage: 100, passed: true, answers: { q1: 0, q2: 0 }, timeSpentSeconds: 0, timestamp: 1,
      },
      {
        id: '2', studentId: 's2', studentName: '2', classroom: 'ม.1', examSetId: 'e', examTitle: 'e',
        score: 3, totalQuestions: 5, percentage: 60, passed: true, answers: { q1: 0, q2: 1 }, timeSpentSeconds: 0, timestamp: 2,
      },
      {
        id: '3', studentId: 's3', studentName: '3', classroom: 'ม.1', examSetId: 'e', examTitle: 'e',
        score: 0, totalQuestions: 5, percentage: 0, passed: false, answers: { q1: 1, q2: 1 }, timeSpentSeconds: 0, timestamp: 3,
      },
    ], [
      { key: 'q1', label: '1', mask: 1, choiceCount: 4, points: 3 },
      { key: 'q2', label: '2', mask: 1, choiceCount: 4, points: 2 },
    ]);
    expect(kr).not.toBeNull();
    expect(kr!).toBeGreaterThan(0);
  });
});

describe('P1-4, P1-5 & P2-1: finalized lock, unified P>=12, workflow history cap, attendance year & skill period', () => {
  it('awards P points at score 12 ("พอใช้") and respects finalized lock + teacher overrides in postLesson sync', () => {
    expect(PRACTICE_PASS_SCORE).toBe(12);
    initClassroom('ป.4', 'main', { syncCloud: false });
    const student = loadGrades('ป.4', 'main')[0];
    const ind = getIndicators('ป.4', 'main')[0];

    // 4 criteria × 3 = 12/30 ("พอใช้")
    updatePracticeCriteriaScores('ป.4', student.studentCode, ind.id, [3, 3, 3, 3, 0, 0, 0, 0, 0, 0], 'main');
    const updated = loadGrades('ป.4', 'main').find((s) => s.studentCode === student.studentCode)!;
    expect(updated.indicators[ind.id].practiceLevel).toBe('พอใช้');
    expect(updated.indicators[ind.id].practicePassed).toBe(true);
    expect(computeBreakdown(updated, 'ป.4', 'main').p).toBeGreaterThan(0);

    // Post-lesson sync must not overwrite teacher-lowered teacherK
    const synced = applyPostLessonAssessmentsToGradeRows({
      grades: [{
        studentCode: student.studentCode,
        studentNo: student.studentNo,
        name: student.name,
        classroom: 'ป.4',
        indicators: {
          [ind.id]: {
            k: 6, maxK: 15, teacherK: 6, pScore: 12, teacherPScore: 12,
            p: 'พอใช้', pAssessed: true, a: true, aAssessed: true, updatedAt: 1,
          },
        },
        updatedAt: 1,
      }],
      indicators: [{ id: ind.id, code: ind.code, maxScore: ind.maxScore }],
      sessions: [{ id: 'sess1', classroom: 'ป.4', subject: 'main', indicatorCodes: [ind.code] }],
      assessments: [{
        id: 'pa1', kind: 'post-lesson', classroom: 'ป.4', sessionId: 'sess1',
        confirmedByTeacher: true, provisional: false, meta: { status: 'complete' },
        entries: { [student.studentCode]: { studentCode: student.studentCode, scores: { k: 3, p: 3, a: 3 } } },
      }],
    });
    expect(synced.grades[0].indicators[ind.id].k).toBe(6);
    expect(synced.grades[0].indicators[ind.id].pScore).toBe(12);

    // Finalized lock blocks applyPostLessonAssessmentToGrades
    finalizeGradebook('ป.4', 'main', { rows: 1 }, 'school-2569-v1');
    const lockedRes = applyPostLessonAssessmentToGrades({
      id: 'pa2', kind: 'post-lesson', classroom: 'ป.4', sessionId: 'sess1',
      confirmedByTeacher: true, provisional: false, meta: { status: 'complete' },
      entries: { [student.studentCode]: { studentCode: student.studentCode, scores: { k: 3, p: 3, a: 3 } } },
    }, { id: 'sess1', classroom: 'ป.4', subject: 'main', indicatorCodes: [ind.code] });
    expect(lockedRes.locked).toBe(true);
    expect(lockedRes.studentsUpdated).toBe(0);
  });

  it('caps workflow.history length to prevent 1 MB Firestore overflow', () => {
    for (let i = 0; i < 12; i += 1) {
      finalizeGradebook('ม.1', 'cs', { iteration: i, payload: 'x'.repeat(200) }, 'school-2569-v1');
      reopenGradebook('ม.1', 'cs', `แก้รอบที่ ${i}`);
    }
    finalizeGradebook('ม.1', 'cs', { iteration: 12 }, 'school-2569-v1');
    const wf = loadGradebookWorkflow('ม.1', 'cs');
    expect(wf.history!.length).toBeLessThanOrEqual(10);
    const entriesWithSnapshot = wf.history!.filter((h) => h.snapshot !== undefined);
    expect(entriesWithSnapshot).toHaveLength(1);
  });

  it('filters attendance stats by active academic year and isolates skill grades across terms', () => {
    // Academic year 2569 = May 2026..Apr 2027
    localStorage.setItem('krujames_attendance_2026-06-10_ป.1', JSON.stringify({
      date: '2026-06-10', classroom: 'ป.1', records: { s100: 'absent' }, updatedAt: 1,
    }));
    // Previous academic year 2568 = should be ignored in 2569
    localStorage.setItem('krujames_attendance_2025-06-10_ป.1', JSON.stringify({
      date: '2025-06-10', classroom: 'ป.1', records: { s100: 'absent' }, updatedAt: 1,
    }));
    const stats = calculateStudentAttendanceStats('ป.1', 's100', 20, '2569');
    expect(stats.absent).toBe(1);

    setActiveGradingPeriod({ academicYear: '2569', term: '1' });
    addSkillAssignment('ม.1', 'ใบงานเทอม 1', 10);
    expect(loadSkillGradeData('ม.1').assignments.some((a) => a.title === 'ใบงานเทอม 1')).toBe(true);

    setActiveGradingPeriod({ academicYear: '2569', term: '2' });
    expect(loadSkillGradeData('ม.1').assignments.some((a) => a.title === 'ใบงานเทอม 1')).toBe(false);
  });
});
