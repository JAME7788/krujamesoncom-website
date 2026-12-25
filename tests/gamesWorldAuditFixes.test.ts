import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allAchievements } from '../src/services/achievementService';
import { clampGameScore } from '../src/services/gameProgressService';
import { isSfxMuted, setSfxMuted, SFX_MUTE_STORAGE_KEY } from '../src/utils/celebrate';
import { isGameAudioMuted, setGameAudioMuted } from '../src/utils/gameAudio';
import { gameMissions } from '../src/data/gameMissions';

const readRepoFile = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');

const makeMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
};

describe('Games & /world P0/P1/P2 audit regression fixes', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
    vi.stubGlobal('sessionStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('P0-6: Games data integrity & shared-PC storage', () => {
    it('Electronics101Game disables double-click save farming and namespaces completed lessons by user', () => {
      const src = readRepoFile('src/pages/games/Electronics101Game.tsx');
      expect(src).not.toContain('recordOnce: false');
      expect(src).toContain('getElectronicsCompletedStorageKey');
      expect(src).toContain('disabled={isCurrentCompleted || savingLesson}');
      expect(src).toContain('if (savingLessonRef.current || completedLessons.has(currentLesson.id)) return');
      expect(src).toContain('useAuth()');
      expect(src).toContain('isSfxMuted()');
    });

    it('RobotMakerGame hydrates progress/theme safely when storage key changes without overwriting with {}', () => {
      const src = readRepoFile('src/pages/games/RobotMakerGame.tsx');
      expect(src).toContain('hydratedProgressKeyRef');
      expect(src).toContain('hydratedThemeKeyRef');
      expect(src).toMatch(/if\s*\(hydratedProgressKeyRef\.current\s*!==\s*progressStorageKey\)/);
      // Every localStorage.setItem call must be inside try/catch (no bare top-level statements)
      const setItemLines = src.split('\n').filter((line) => line.includes('localStorage.setItem('));
      expect(setItemLines.length).toBeGreaterThanOrEqual(3);
      for (const line of setItemLines) {
        const idx = src.indexOf(line);
        const before = src.slice(Math.max(0, idx - 80), idx);
        expect(before).toContain('try {');
      }
    });

    it('SpaceTreasureGame tracks unique cleared levels and clampGameScore bounds finite scores safely', () => {
      expect(clampGameScore(40, 30)).toBe(30);
      expect(clampGameScore(20, 30)).toBe(20);
      expect(clampGameScore(-5, 30)).toBe(0);
      expect(clampGameScore(undefined, 30)).toBeUndefined();
      expect(Number.isNaN(clampGameScore(NaN, 30))).toBe(true);

      const src = readRepoFile('src/pages/games/SpaceTreasureGame.tsx');
      expect(src).toContain('clearedLevelsRef');
      expect(src).toContain('nextCleared.add(currentLevel.levelNum)');
      expect(src).toContain('Math.min(maxScore, nextCleared.size * 10)');
    });
  });

  describe('P1-1: /world presence heartbeat quota protection', () => {
    it('VirtualClassroom uses non-forced heartbeat at 15-20s instead of force=true every 3.5s', () => {
      const src = readRepoFile('src/pages/VirtualClassroom.tsx');
      const intervalMatch = src.match(/WORLD_HEARTBEAT_INTERVAL_MS\s*=\s*(\d[\d_]*)/);
      expect(intervalMatch).not.toBeNull();
      const intervalMs = Number(intervalMatch![1].replace(/_/g, ''));
      expect(intervalMs).toBeGreaterThanOrEqual(15_000);
      expect(intervalMs).toBeLessThanOrEqual(20_000);
      expect(src).toMatch(/presenceHeartbeatTimer\s*=\s*window\.setInterval\(\(\)\s*=>\s*\{\s*publishPresence\(false,\s*'idle'\);/);
      expect(src).not.toMatch(/setInterval\(\(\)\s*=>\s*\{\s*publishPresence\(true/);
    });
  });

  describe('P1-7: /world keyboard input, WebGL fallback, and TycoonGame turn ownership', () => {
    it('VirtualClassroom ignores editable targets on keydown and clears keys on window blur', () => {
      const src = readRepoFile('src/pages/VirtualClassroom.tsx');
      expect(src).toContain('isEditableKeyboardTarget');
      expect(src).toContain("tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable");
      expect(src).toContain('if (isEditableKeyboardTarget(event.target)) return;');
      expect(src).toContain("window.addEventListener('blur', onWindowBlur)");
      expect(src).toContain("window.removeEventListener('blur', onWindowBlur)");
      expect(src).toContain('keysRef.current.clear()');
    });

    it('VirtualClassroom and AlgorithmRunner3D wrap THREE.WebGLRenderer in try/catch with fallback UI', () => {
      for (const rel of ['src/pages/VirtualClassroom.tsx', 'src/pages/games/AlgorithmRunner3D.tsx']) {
        const src = readRepoFile(rel);
        expect(src, `${rel} should track webglError state`).toContain('webglError');
        expect(src, `${rel} should wrap WebGLRenderer in try/catch`).toMatch(
          /try\s*\{\s*renderer\s*=\s*new\s+THREE\.WebGLRenderer/,
        );
        expect(src, `${rel} should render alert fallback UI`).toContain('role="alert"');
        expect(src, `${rel} should listen for webglcontextlost`).toContain('webglcontextlost');
      }
    });

    it('TycoonGame guards online publish by active turn ownership (or host finishing game)', () => {
      const src = readRepoFile('src/pages/games/TycoonGame.tsx');
      expect(src).toContain('onlineTurnOwnerId');
      expect(src).toContain('canPublishTurn');
      expect(src).toContain("(!canPublishTurn && !(isRoomHost && phase === 'over'))");
    });
  });

  describe('P1-9: Pair Mode coins & pair-learner achievement', () => {
    it('unlocks pair-learner badge when current_partner is stored in sessionStorage', () => {
      const pairBadge = allAchievements.find((item) => item.id === 'pair-learner');
      expect(pairBadge).toBeDefined();
      const dummyStats = {
        totalSlidesViewed: 0,
        totalQuizzesPassed: 0,
        totalActivities: 0,
        perfectQuizzes: 0,
        unitsCompleted: 0,
        totalScore: 0,
        recentAttempts: [],
      } as Parameters<NonNullable<typeof pairBadge>['check']>[0];

      expect(pairBadge!.check(dummyStats)).toBe(false);
      sessionStorage.setItem('current_partner', JSON.stringify({ id: 'ป.4_2_เพื่อน' }));
      expect(pairBadge!.check(dummyStats)).toBe(true);
    });

    it('pair-learner badge stays safe if storage throws SecurityError', () => {
      vi.stubGlobal('sessionStorage', {
        getItem: () => { throw new Error('blocked'); },
      });
      vi.stubGlobal('localStorage', {
        getItem: () => { throw new Error('blocked'); },
      });
      const pairBadge = allAchievements.find((item) => item.id === 'pair-learner')!;
      expect(() => pairBadge.check({} as never)).not.toThrow();
      expect(pairBadge.check({} as never)).toBe(false);
    });

    it('useGameProgress awards coins to both student and eligible partner in Pair Mode', () => {
      const src = readRepoFile('src/hooks/useGameProgress.ts');
      expect(src).toContain('addCoins(earned, user.id)');
      expect(src).toContain('addCoins(earned, scoringPartner.id)');
      expect(src).toContain('clampGameScore(score, maxScore)');
    });
  });

  describe('P1-10: Unified mute key & AudioContext leak fix', () => {
    it('unifies mute state between celebrate.ts (/games toggle) and gameAudio.ts', () => {
      expect(isSfxMuted()).toBe(false);
      expect(isGameAudioMuted()).toBe(false);

      setSfxMuted(true);
      expect(localStorage.getItem(SFX_MUTE_STORAGE_KEY)).toBe('1');
      expect(isSfxMuted()).toBe(true);
      expect(isGameAudioMuted()).toBe(true);

      setGameAudioMuted(false);
      expect(localStorage.getItem(SFX_MUTE_STORAGE_KEY)).toBe('0');
      expect(isSfxMuted()).toBe(false);
      expect(isGameAudioMuted()).toBe(false);
    });

    it('PCBuilderGame reuses singleton playGameTone instead of constructing AudioContext per click', () => {
      const src = readRepoFile('src/pages/games/PCBuilderGame.tsx');
      expect(src).toContain('playGameTone');
      expect(src).not.toMatch(/new\s+(AudioCtx|AudioContext)\s*\(/);
    });
  });

  describe('P1-11: GameLearningJourney teacher gate & reflection integrity', () => {
    it('hides game customizer from students and computes real stars without double-submit', () => {
      const src = readRepoFile('src/components/GameLearningJourney.tsx');
      expect(src).toContain('isAdminPortalUser(user)');
      expect(src).toContain('{isTeacher && (');
      expect(src).toContain('{isTeacher && customizerOpen && (');
      expect(src).toContain('disabled={savingReflection || reviewed || answer !== 0 || !reflection.trim()}');
      expect(src).toContain('learningStars: earnedStars');
      expect(src).not.toContain('learningStars: 3');
    });
  });

  describe('P2-3: Gameplay, Mobile HUD, Leaks & Storage Isolation', () => {
    it('VirtualClassroom disposes RoomEnvironment, keeps Obby side effects out of state updaters, adds Drive fallback, and avoids HUD overlap', () => {
      const src = readRepoFile('src/pages/VirtualClassroom.tsx');
      expect(src).toContain('const roomEnv = new RoomEnvironment()');
      expect(src).toContain('roomEnv.dispose()');
      expect(src).toContain('obbyBestStageRef');
      expect(src).not.toMatch(/setObbyBestStage\(\(prev\)\s*=>\s*\{[\s\S]*?celebrate\(\)/);
      expect(src).toContain('referrerPolicy="no-referrer"');
      expect(src).toContain('getNextDriveImageFallbackUrl');
      expect(src).toContain('topNavRef');
      expect(src).toContain('ResizeObserver');
      expect(src).toContain('kj_world_build_mission_${playerId}');
    });

    it('ColorCodePixelGame supports touch drag-painting with elementFromPoint and touch-action none', () => {
      const src = readRepoFile('src/pages/games/ColorCodePixelGame.tsx');
      expect(src).toContain("touchAction: 'none'");
      expect(src).toContain('data-cell={`${rowIndex},${colIndex}`}');
      expect(src).toContain('releasePointerCapture');
      expect(src).toContain('document');
      expect(src).toContain('elementFromPoint');
      expect(src).toContain('onPointerCancel');
    });

    it('stops awarding coins on 0 score in FileOrganizer, ClawPlatformer, CyberCop, and CyberRacer', () => {
      expect(readRepoFile('src/pages/games/FileOrganizerGame.tsx')).toContain('if (completed && score > 0) void recordGame(score)');
      expect(readRepoFile('src/pages/games/ClawPlatformerGame.tsx')).toContain('if (currScore > 0) void recordGame(currScore)');
      expect(readRepoFile('src/pages/games/CyberCopGame.tsx')).toContain('if (finalScore > 0) void recordGame(finalScore, undefined, CASES.length * 3)');
      expect(readRepoFile('src/pages/games/CyberRacerGame.tsx')).toContain('if (finalScore > 0) void recordGame(finalScore)');
    });

    it('ClawPlatformerGame varies quiz correctIndex, shuffles choices, and shows 4 hearts for ceo-lobster', () => {
      const src = readRepoFile('src/pages/games/ClawPlatformerGame.tsx');
      const quizBlockMatch = src.match(/const TERMINAL_QUIZZES[\s\S]*?=\s*\[([\s\S]*?)\];/);
      expect(quizBlockMatch).not.toBeNull();
      const indices = Array.from(quizBlockMatch![1].matchAll(/correctIndex:\s*(\d+)/g), (m) => Number(m[1]));
      expect(indices.length).toBe(6);
      expect(new Set(indices).size).toBeGreaterThanOrEqual(3);
      expect(src).toContain('moveCorrectTo');
      expect(src).toContain('maxLives');
      expect(src).not.toContain('Array.from({ length: 3 })');
    });

    it('SortingDashGame waits for explicit start and pauses when instructions modal or theme select is open', () => {
      const src = readRepoFile('src/pages/games/SortingDashGame.tsx');
      expect(src).toContain('const [started, setStarted] = useState(false)');
      expect(src).toContain('if (!started || gameOver) return');
      expect(src).toContain("document.querySelector('dialog[open], .glc-overlay')");
      expect(src).toContain("document.activeElement?.tagName === 'SELECT'");
    });

    it('BombCollectorGame and ObstacleDodgeGame avoid unconditional per-frame setState calls', () => {
      const bombSrc = readRepoFile('src/pages/games/BombCollectorGame.tsx');
      expect(bombSrc).not.toContain('setElapsedTime((prev) => prev + dt / 1000)');
      expect(bombSrc).toContain('wholeSec !== lastDisplayedSec');

      const dodgeSrc = readRepoFile('src/pages/games/ObstacleDodgeGame.tsx');
      expect(dodgeSrc).toContain('flushHud');
      expect(dodgeSrc).toContain('timestamp - lastHudSyncAt >= 120');
    });

    it('gameMissions stroop-color matches StroopColorGame English word meaning rule', () => {
      const stroop = gameMissions['stroop-color'];
      expect(stroop.challenge).toContain('ความหมาย');
      expect(stroop.options[0]).toContain('ความหมาย');
      expect(stroop.options[0]).not.toContain('สีของตัวอักษร');
    });

    it('BugCatcher, MousePractice, and QuickAnswerComputing namespace localStorage by user id safely', () => {
      const bugSrc = readRepoFile('src/pages/games/BugCatcher.tsx');
      expect(bugSrc).toContain('`kj_bug_best_${user?.id || \'guest\'}`');
      expect(bugSrc).toContain('readBugBestScore');

      const mouseSrc = readRepoFile('src/pages/games/MousePractice.tsx');
      expect(mouseSrc).toContain('`kj_mouse_best_${playerStorageId}`');
      expect(mouseSrc).toContain('`kj_mouse_assessment_history_${playerStorageId}`');

      const quickSrc = readRepoFile('src/pages/games/QuickAnswerComputing.tsx');
      expect(quickSrc).toContain('`${RESULT_KEY}_${result.studentId || \'guest\'}`');
    });
  });
});
