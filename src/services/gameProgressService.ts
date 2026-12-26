import { trackMediaClick } from './progressService';
import {
  ensureStudentGrade,
  syncFromProgress,
  getLinkedUnitsForSubject,
} from './gradeService';
import type { Subject } from './gradeService';
import { loadRoster } from './rosterService';
import { recordLearningEvidence } from './learningEvidenceService';
import { isInClassTime, loadSchedule } from '../data/schedule';
import {
  fetchCourseAccessSettings,
  filterTargetUnitsForCourseAccess,
  getActiveSubjectsForClassroom,
  getCourseAccessSettings,
  type CourseAccessSettings,
} from './courseAccessService';
import { filterUnlockedTargetUnits, loadUnlockedUnitsForScoring } from './unitLockService';
import { isScoreEligibleUser, type PortalAccountType } from './userAccessService';

export type GameProgressId =
  | 'mouse'
  | 'keyboard'
  | 'algorithm'
  | 'binary'
  | 'memory'
  | 'pattern'
  | 'coding-maze'
  | 'maze'
  | 'snake'
  | 'bug-catcher'
  | 'bug'
  | 'quick-answer'
  | 'safety'
  | 'step-sort'
  | 'device-match'
  | 'pixel-art'
  | 'color-code-pixel'
  | 'logic-gates'
  | 'file-organizer'
  | 'algorithm-runner-3d'
  | 'coding-studio'
  | 'circuit-lab'
  | 'robot-maker'
  | 'tech-system'
  | 'search-smart'
  | 'ct-board'
  | 'tycoon'
  | 'digital-city-quest'
  | 'cyber-shield'
  | 'sorting-dash'
  | 'bomb-collector'
  | 'obstacle-dodge'
  | 'situation-reaction'
  | 'pc-builder'
  | 'stroop-color'
  | 'space-treasure'
  | 'cyber-cop'
  | 'flowchart-bingo'
  | 'cyber-racer'
  | 'claw-platformer'
  | 'electronics-101'
  | 'pixel-logic'
  | 'pour-sort'
  | 'spot-diff'
  | 'cyber-duel-2p'
  | 'tunnel-rush-3d'
  | 'cyber-2048'
  | 'hook-swing';

type StudentLike = {
  id: string;
  name: string;
  classroom: string;
  studentNumber: string;
  accountType?: PortalAccountType;
};

type TargetUnit = {
  gradeId: string;
  unitNo: number;
};

const primaryGradeId = (classroom: string) => `p${classroom.replace('ป.', '')}`;
const middleGradeId = (classroom: string) => `m${classroom.replace('ม.', '')}-cs`;

const primaryDigitalUnit = (classroom: string): TargetUnit => {
  const gradeId = primaryGradeId(classroom);
  const unitByClassroom: Record<string, number> = {
    'ป.1': 1,
    'ป.2': 3,
    'ป.3': 5,
    'ป.4': 4,
    'ป.5': 4,
    'ป.6': 4,
  };
  return { gradeId, unitNo: unitByClassroom[classroom] || 1 };
};

const primaryAlgorithmUnit = (classroom: string): TargetUnit => ({
  gradeId: primaryGradeId(classroom),
  unitNo: classroom === 'ป.1' ? 2 : 1,
});

const primaryCodingUnit = (classroom: string): TargetUnit => ({
  gradeId: primaryGradeId(classroom),
  unitNo: classroom === 'ป.1' ? 3 : 2,
});

const middleAlgorithmUnit = (classroom: string): TargetUnit => ({
  gradeId: middleGradeId(classroom),
  unitNo: 1,
});

const middleCodingUnit = (classroom: string): TargetUnit => ({
  gradeId: middleGradeId(classroom),
  unitNo: classroom === 'ม.3' ? 1 : 2,
});

const middleBinaryUnit = (classroom: string): TargetUnit => ({
  gradeId: middleGradeId(classroom),
  unitNo: classroom === 'ม.2' ? 3 : classroom === 'ม.3' ? 2 : 1,
});

const middleDataUnit = (classroom: string): TargetUnit => ({
  gradeId: middleGradeId(classroom),
  unitNo: classroom === 'ม.3' ? 1 : classroom === 'ม.2' ? 3 : 1,
});

const middleDesignUnit = (classroom: string): TargetUnit => ({
  gradeId: `m${classroom.replace('ม.', '')}-design`,
  unitNo: 1,
});

const normalizeGameId = (gameId: GameProgressId): GameProgressId => {
  if (gameId === 'maze') return 'coding-maze';
  if (gameId === 'bug') return 'bug-catcher';
  return gameId;
};

export const getGameTargetUnits = (gameId: GameProgressId, classroom: string): TargetUnit[] => {
  const classroomMatch = classroom.trim().match(/^(ป\.[1-6]|ม\.[1-3])(?:\/[1-9]\d*)?$/);
  if (!classroomMatch) return [];
  classroom = classroomMatch[1];
  const normalizedGameId = normalizeGameId(gameId);
  const isPrimary = classroom.startsWith('ป.');
  const isMiddle = classroom.startsWith('ม.');
  if (!isPrimary && !isMiddle) return [];

  if (normalizedGameId === 'mouse' || normalizedGameId === 'keyboard' || normalizedGameId === 'memory') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleAlgorithmUnit(classroom)];
  }

  if (
    normalizedGameId === 'algorithm'
    || normalizedGameId === 'pattern'
    || normalizedGameId === 'algorithm-runner-3d'
  ) {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }

  if (
    normalizedGameId === 'coding-maze'
    || normalizedGameId === 'coding-studio'
    || normalizedGameId === 'snake'
    || normalizedGameId === 'bug-catcher'
  ) {
    return [isPrimary ? primaryCodingUnit(classroom) : middleCodingUnit(classroom)];
  }

  if (normalizedGameId === 'binary') {
    return isMiddle ? [middleBinaryUnit(classroom)] : [];
  }

  // เกมเสริมย้ำเนื้อหา (เด็กเล็ก)
  if (normalizedGameId === 'device-match') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  if (normalizedGameId === 'step-sort') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  if (normalizedGameId === 'safety') {
    // ความปลอดภัยดิจิทัล — ป.ใช้หน่วยดิจิทัลพื้นฐาน, ม.ใช้หน่วยที่มี ม.1/4
    return [isPrimary ? primaryDigitalUnit(classroom) : middleCodingUnit(classroom)];
  }
  // การแทนข้อมูล/เลขฐานสอง (บิต→พิกเซล→รูปภาพ)
  if (normalizedGameId === 'pixel-art' || normalizedGameId === 'color-code-pixel') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleBinaryUnit(classroom)];
  }
  // ตรรกะบูลีน AND/OR/NOT — แนวคิดเชิงคำนวณ
  if (normalizedGameId === 'logic-gates') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  if (normalizedGameId === 'file-organizer') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleDataUnit(classroom)];
  }
  if (normalizedGameId === 'circuit-lab') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  if (normalizedGameId === 'robot-maker') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleDesignUnit(classroom)];
  }
  // ระบบทางเทคโนโลยี (Input–Process–Output) — การออกแบบและเทคโนโลยี
  if (normalizedGameId === 'tech-system') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleDesignUnit(classroom)];
  }
  // เกมเศรษฐีวิทยาการคำนวณ — บอร์ดเกมเศรษฐศาสตร์ + แนวคิดเชิงคำนวณ
  if (normalizedGameId === 'tycoon' || normalizedGameId === 'digital-city-quest') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // บอร์ดเกมแนวคิดเชิงคำนวณ — ครอบทั้ง 4 ทักษะ
  if (normalizedGameId === 'ct-board') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // ค้นหา/คัดเลือกข้อมูลอย่างมีประสิทธิภาพ — ตามผลลัพธ์การเรียนรู้ข้อ 5
  if (normalizedGameId === 'search-smart') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleCodingUnit(classroom)];
  }
  // Cyber Shield: ป้อมปราการไซเบอร์ — ความปลอดภัยไซเบอร์และเครือข่าย
  if (normalizedGameId === 'cyber-shield') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // คัดแยกด่วน: การจำแนกประเภทข้อมูล
  if (normalizedGameId === 'sorting-dash') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // เก็บชิปหลบระเบิด: การควบคุมตัวแปรและอัลกอริทึม
  if (normalizedGameId === 'bomb-collector') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // หลบสิ่งกีดขวาง: อัลกอริทึมการเคลื่อนที่
  if (normalizedGameId === 'obstacle-dodge') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // ไหวพริบตัดสินใจ: จิตสำนึกดิจิทัลและความปลอดภัย
  if (normalizedGameId === 'situation-reaction') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleCodingUnit(classroom)];
  }
  // ประกอบคอมพิวเตอร์: ฮาร์ดแวร์และระบบคอมพิวเตอร์
  if (normalizedGameId === 'pc-builder') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleDesignUnit(classroom)];
  }
  // สีลวงสมอง: การประมวลผลข้อมูลและสมาธิ
  if (normalizedGameId === 'stroop-color') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // ล่าสมบัติอวกาศ: การเขียนโค้ดและผังงานตรรกะ
  if (normalizedGameId === 'space-treasure') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleCodingUnit(classroom)];
  }
  // สายลับไอที: ความปลอดภัยไซเบอร์และ พ.ร.บ.คอมพิวเตอร์
  if (normalizedGameId === 'cyber-cop') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleCodingUnit(classroom)];
  }
  // ไขภาพลับพิกเซล: ให้เหตุผลเชิงตรรกะจากตัวเลขใบ้ + ภาพคือข้อมูล 0/1 (ป.5–ป.6 หน่วย 1 เหตุผลเชิงตรรกะ)
  if (normalizedGameId === 'pixel-logic') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // วางแผนเทสี: วางแผนขั้นตอนก่อนลงมือ นับจำนวนขั้น และย้อนแก้ (หน่วยการแก้ปัญหา/อัลกอริทึม)
  if (normalizedGameId === 'pour-sort') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // นักสืบจับผิด: ป.1 เปรียบเทียบ (หน่วย 2) / ป.2 ขึ้นไป เทียบโปรแกรมหาบั๊ก (หน่วยเขียนโปรแกรม)
  if (normalizedGameId === 'spot-diff') {
    if (classroom === 'ป.1') return [primaryAlgorithmUnit(classroom)];
    return [isPrimary ? primaryCodingUnit(classroom) : middleCodingUnit(classroom)];
  }
  // บิงโกสัญลักษณ์ผังงาน
  if (normalizedGameId === 'flowchart-bingo') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // ขับรถซิ่งตอบคำถาม: การตัดสินใจและความเร็ว
  if (normalizedGameId === 'cyber-racer') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  // Claw Empire ตะลุยด่านกู้เซิร์ฟเวอร์ (2D Platformer)
  if (normalizedGameId === 'claw-platformer') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }

  // ห้องปฏิบัติการอิเล็กทรอนิกส์ 3D — วงจรไฟฟ้า/อุปกรณ์อิเล็กทรอนิกส์ (การออกแบบและเทคโนโลยี)
  if (normalizedGameId === 'electronics-101') {
    return [isPrimary ? primaryDigitalUnit(classroom) : middleDesignUnit(classroom)];
  }
  // 4 เกมโซนอาร์เคด 3D / สไตล์ Poki (ผูกคะแนนตามทักษะหลัก)
  if (normalizedGameId === 'cyber-duel-2p' || normalizedGameId === 'tunnel-rush-3d') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleAlgorithmUnit(classroom)];
  }
  if (normalizedGameId === 'cyber-2048') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleBinaryUnit(classroom)];
  }
  if (normalizedGameId === 'hook-swing') {
    return [isPrimary ? primaryAlgorithmUnit(classroom) : middleDesignUnit(classroom)];
  }
  if (normalizedGameId === 'quick-answer') {
    if (isPrimary) {
      return [
        classroom === 'ป.1' || classroom === 'ป.2' || classroom === 'ป.3'
          ? primaryDigitalUnit(classroom)
          : primaryAlgorithmUnit(classroom),
      ];
    }
    return [middleAlgorithmUnit(classroom), middleDesignUnit(classroom)];
  }

  return [];
};

const subjectsForClassroom = (
  classroom: string,
  settings: CourseAccessSettings = getCourseAccessSettings(),
): Subject[] => {
  return getActiveSubjectsForClassroom(classroom, settings);
};


export const buildGameProgressDedupKey = (gameTitle: string, activityKey?: string): string => {
  const normalizedActivityKey = activityKey?.trim().replace(/\s+/g, '-').slice(0, 120);
  return normalizedActivityKey
    ? `[Game] ${gameTitle}:${normalizedActivityKey}`
    : `[Game] ${gameTitle}`;
};

/** อัปเดต K/P/A ในกระดาษเกรดจาก progress ของนักเรียน (ใช้ทุกครั้งหลังบันทึกกิจกรรม) */
export const syncStudentGradesFromProgress = async (
  student: StudentLike,
  settings: CourseAccessSettings = getCourseAccessSettings(),
): Promise<void> => {
  await Promise.all(subjectsForClassroom(student.classroom, settings).map(async (subject) => {
    const rosterStudent = loadRoster(student.classroom).find((entry) => (
      entry.no === Number(student.studentNumber) && entry.name.replace(/\s/g, '') === student.name.replace(/\s/g, '')
    ));
    const grade = ensureStudentGrade(student.classroom, {
      studentCode: rosterStudent?.studentCode || student.id,
      studentNo: Number(student.studentNumber),
      name: student.name,
      emoji: rosterStudent?.emoji || '👤',
    }, subject);

    syncFromProgress(
      student.classroom,
      grade.studentCode,
      student.id,
      subject,
      'local',
    );
    // Progress and learningEvidence have already been acknowledged by Firebase.
    // Official grade documents are teacher-only; this is a local preview.

  }));
};

export const clampGameScore = (score?: number, maxScore?: number): number | undefined => {
  if (score === undefined || !Number.isFinite(score)) return score;
  const nonNegative = Math.max(0, score);
  if (maxScore !== undefined && Number.isFinite(maxScore) && maxScore > 0) {
    return Math.min(nonNegative, maxScore);
  }
  return nonNegative;
};

export const recordGameProgress = async (
  gameId: GameProgressId,
  gameTitle: string,
  students: Array<StudentLike | null | undefined>,
  score?: number,
  activityKey?: string,
  maxScore?: number,
) => {
  if (score !== undefined && (!Number.isFinite(score) || score < 0)) {
    throw new RangeError('Invalid game score');
  }
  if (maxScore !== undefined && (!Number.isFinite(maxScore) || maxScore <= 0 || score === undefined || score > maxScore)) {
    throw new RangeError('Invalid game maximum');
  }
  let saved = 0;
  let savedStudents = 0;
  const seen = new Set<string>();
  const activeStudents: StudentLike[] = [];
  const courseAccessSettings = await fetchCourseAccessSettings().catch(() => getCourseAccessSettings());
  const unlockedUnits = await loadUnlockedUnitsForScoring();

  students.forEach((student) => {
    if (!isScoreEligibleUser(student) || seen.has(student.id)) return;
    seen.add(student.id);
    activeStudents.push(student);
  });

  for (const student of activeStudents) {
    // นับคะแนนเฉพาะวิชาที่เปิดให้ห้องนี้ และหน่วยที่ครูปลดล็อกแล้ว
    const targets = filterUnlockedTargetUnits(
      filterTargetUnitsForCourseAccess(
        student.classroom,
        getGameTargetUnits(gameId, student.classroom),
        courseAccessSettings,
      ),
      unlockedUnits,
    );
    if (targets.length === 0) continue;
    for (const target of targets) {
      const scoreText = typeof score === 'number' ? ` score=${score}` : '';
      const normalizedActivityKey = activityKey?.trim().replace(/\s+/g, '-').slice(0, 120);
      const activityText = normalizedActivityKey ? ` activity=${normalizedActivityKey}` : '';
      const dedupKey = buildGameProgressDedupKey(gameTitle, activityKey);
      // กันซ้ำด้วยชื่อเกม (คงที่) ไม่รวมคะแนน — ไม่งั้นเล่นซ้ำแล้วได้คะแนนต่างกัน
      // จะกลายเป็นคนละรายการ ทำให้ปั๊มคะแนน P ได้เรื่อย ๆ
      const stored = await trackMediaClick(
        student.id,
        target.gradeId,
        target.unitNo,
        'fun',
        `[Game] ${gameTitle}${activityText}${scoreText}`,
        dedupKey,
      );
      if (!stored) {
        throw new Error(`บันทึกผลเกมของ ${student.name} ลง Firebase ไม่สำเร็จ`);
      }
      const inClass = isInClassTime(Date.now(), student.classroom, loadSchedule());
      const activeSubjects = subjectsForClassroom(student.classroom, courseAccessSettings);
      for (const subject of activeSubjects) {
        const linkedIndicator = getLinkedUnitsForSubject(student.classroom, subject)
          .find((entry) => entry.units.some((unit) => (
            unit.gradeId === target.gradeId && unit.unitNo === target.unitNo
          )))?.indicator;
        if (!linkedIndicator) continue;
        const evidenceKey = `${normalizeGameId(gameId)}-${subject}-${target.gradeId}-${target.unitNo}-${normalizedActivityKey || 'complete'}`;
        const evidenceBase = {
          studentId: student.id,
          studentCode: loadRoster(student.classroom).find((entry) => (
            entry.no === Number(student.studentNumber) && entry.name.replace(/\s/g, '') === student.name.replace(/\s/g, '')
          ))?.studentCode,
          studentName: student.name,
          classroom: student.classroom,
          subject,
          indicatorId: linkedIndicator?.id,
          indicatorCode: linkedIndicator?.code,
          source: 'game' as const,
          title: gameTitle,
          detail: `เกม ${gameTitle} หน่วย ${target.unitNo}${typeof score === 'number' ? ` คะแนน ${score}` : ''}`,
          score,
          maxScore,
          inClass,
          occurredAt: Date.now(),
        };
        await Promise.all([
          recordLearningEvidence({
            ...evidenceBase,
            domain: 'K',
            dedupKey: `${evidenceKey}-k`,
          }),
          recordLearningEvidence({
            ...evidenceBase,
            domain: 'P',
            dedupKey: `${evidenceKey}-p`,
          }),
        ]);
      }
      saved += 1;
    }
    await syncStudentGradesFromProgress(student, courseAccessSettings);
    savedStudents += 1;
  }

  return { saved, students: savedStudents };
};
