import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Dices,
  Flame,
  Gamepad2,
  Play,
  Search,
  SlidersHorizontal,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isAdminPortalUser } from '../../services/userAccessService';
import { isSfxMuted, playWinSound, setSfxMuted } from '../../utils/celebrate';
import { getGameTrack, type GameTrack } from '../../data/gamesCatalog';
import { getGameBlenderAsset } from '../../data/gameBlenderAssets';
import {
  CT_PILLARS,
  type CtPillar,
} from '../../services/computationalThinkingService';
import {
  fetchGameCustomConfigsFromCloud,
  getAllUnifiedGames,
  getUnifiedStudentLearningSnapshot,
} from '../../services/unifiedDatabaseService';
import BloomTaxonomyBadge from '../../components/BloomTaxonomyBadge';
import { getActivityBloomLevel } from '../../services/bloomTaxonomyService';
import './Games.css';
import './GameStyles.css';

type ArcadeMood = 'hot' | 'multiplayer' | 'action' | 'puzzle' | 'build' | 'all';
type GradeFilter = 'all' | 'lower-primary' | 'upper-primary' | 'secondary';
type CtFilter = 'all' | CtPillar;
type PlayStatusFilter = 'all' | 'played' | 'unplayed';
type TrackFilter = 'all' | GameTrack;

/** รายชื่อเกมที่มีภาพปก .webp จริงอยู่ใน public/media/reports/games/ (กัน 404 ในคอนโซล) */
const GAMES_WITH_COVER_ART = new Set<string>([
  'algorithm-runner-3d',
  'algorithm',
  'binary',
  'bomb-collector',
  'bug',
  'claw-platformer',
  'coding-studio',
  'color-code-pixel',
  'ct-board',
  'cyber-cop',
  'cyber-racer',
  'cyber-shield',
  'device-match',
  'digital-city-quest',
  'electronics-101',
  'file-organizer',
  'flowchart-bingo',
  'keyboard',
  'logic-gates',
  'maze',
  'memory',
  'mouse',
  'obstacle-dodge',
  'pattern',
  'pc-builder',
  'pixel-art',
  'quick-answer',
  'robot-maker',
  'safety',
  'search-smart',
  'situation-reaction',
  'snake',
  'sorting-dash',
  'space-treasure',
  'step-sort',
  'stroop-color',
  'tech-system',
  'tycoon',
]);

/** ลำดับความมันส์บนหน้า "ฮิตสุด" (เอาเกมแอ็กชัน 2P 3D เกมดังขึ้นแถวแรกทันทีเหมือน Poki) */
const HOT_PRIORITY: string[] = [
  'cyber-duel-2p',
  'tunnel-rush-3d',
  'hook-swing',
  'cyber-2048',
  'cyber-racer',
  'claw-platformer',
  'algorithm-runner-3d',
  'bomb-collector',
  'obstacle-dodge',
  'snake',
  'tycoon',
  'electronics-101',
  'cyber-shield',
  'bug',
  'sorting-dash',
  'stroop-color',
  'digital-city-quest',
  'robot-maker',
  'pc-builder',
  'space-treasure',
  'cyber-cop',
  'pour-sort',
  'pixel-logic',
  'coding-studio',
  'maze',
  'quick-answer',
  'ct-board',
];

const MULTIPLAYER_IDS = new Set(['cyber-duel-2p', 'tycoon', 'ct-board', 'quick-answer', 'flowchart-bingo']);
const ACTION_IDS = new Set([
  'cyber-duel-2p',
  'tunnel-rush-3d',
  'hook-swing',
  'cyber-racer',
  'claw-platformer',
  'bomb-collector',
  'obstacle-dodge',
  'snake',
  'bug',
  'sorting-dash',
  'stroop-color',
  'situation-reaction',
  'mouse',
  'keyboard',
]);
const PUZZLE_IDS = new Set([
  'cyber-2048',
  'cyber-shield',
  'cyber-cop',
  'pour-sort',
  'pixel-logic',
  'spot-diff',
  'memory',
  'pattern',
  'safety',
  'search-smart',
  'flowchart-bingo',
  'logic-gates',
  'binary',
]);
const BUILD_IDS = new Set([
  'algorithm-runner-3d',
  'electronics-101',
  'coding-studio',
  'robot-maker',
  'pc-builder',
  'digital-city-quest',
  'maze',
  'space-treasure',
  'pixel-art',
  'color-code-pixel',
  'file-organizer',
  'algorithm',
  'device-match',
  'step-sort',
  'tech-system',
]);

/** แท็กสั้นสนุกแบบเกมจริง (ไม่ใช้คำวิชาการ) */
const FUN_TAG: Record<string, { label: string; tone: 'hot' | 'new' | 'p2' | 'd3' }> = {
  'cyber-duel-2p': { label: '⚔️ 2 คน · ใหม่!', tone: 'p2' },
  'tunnel-rush-3d': { label: '🚀 3D ใหม่!', tone: 'd3' },
  'hook-swing': { label: '⚓ ฟิสิกส์ใหม่!', tone: 'hot' },
  'cyber-2048': { label: '💎 2048 ใหม่!', tone: 'new' },
  'cyber-racer': { label: '🔥 ซิ่งฮิต', tone: 'hot' },
  'claw-platformer': { label: '🔥 แอ็กชัน 2D', tone: 'hot' },
  'algorithm-runner-3d': { label: '3D', tone: 'd3' },
  'electronics-101': { label: '3D แล็บ', tone: 'd3' },
  tycoon: { label: '👥 2-4 คน', tone: 'p2' },
  'ct-board': { label: '👥 2-4 คน', tone: 'p2' },
  'bomb-collector': { label: '🔥 หลบระเบิด', tone: 'hot' },
  'obstacle-dodge': { label: '🔥 สปีดไว', tone: 'hot' },
  snake: { label: '🔥 คลาสสิก', tone: 'hot' },
  'pour-sort': { label: '🆕 ปริศนา', tone: 'new' },
  'pixel-logic': { label: '🆕 ลับสมอง', tone: 'new' },
  'spot-diff': { label: '🆕 จับผิด', tone: 'new' },
};

/** ขนาดแผ่นเกมแบบ Poki Mosaic (เฉพาะตอนอยู่หน้าหลักไม่ได้ค้นหา) */
const TILE_SIZE: Record<string, 'big' | 'wide'> = {
  'cyber-duel-2p': 'big',
  'tunnel-rush-3d': 'wide',
  'hook-swing': 'wide',
  'cyber-2048': 'wide',
  'cyber-racer': 'wide',
  'claw-platformer': 'wide',
};

const MOOD_TABS: Array<{ id: ArcadeMood; label: string; emoji: string }> = [
  { id: 'hot', label: 'ฮิตสุด', emoji: '🔥' },
  { id: 'multiplayer', label: 'เล่น 2 คน / แข่งเพื่อน', emoji: '⚔️' },
  { id: 'action', label: 'แอ็กชัน & ความเร็ว', emoji: '🏎️' },
  { id: 'puzzle', label: 'ปริศนา & เอาตัวรอด', emoji: '🧠' },
  { id: 'build', label: 'สร้างของ & โค้ด', emoji: '💻' },
  { id: 'all', label: 'ทั้งหมด', emoji: '🎮' },
];

const gradeFilters: { id: GradeFilter; label: string; range: [number, number] }[] = [
  { id: 'all', label: 'ทั้งหมด', range: [1, 9] },
  { id: 'lower-primary', label: 'ป.1-3', range: [1, 3] },
  { id: 'upper-primary', label: 'ป.4-6', range: [4, 6] },
  { id: 'secondary', label: 'ม.1-3', range: [7, 9] },
];

const ctFilterOptions: { id: CtFilter; label: string; emoji: string }[] = [
  { id: 'all', label: 'ทุกทักษะ CT', emoji: '🌟' },
  { id: 'decomposition', label: 'การแยกย่อยปัญหา', emoji: CT_PILLARS.decomposition.emoji },
  { id: 'pattern', label: 'การหารูปแบบ', emoji: CT_PILLARS.pattern.emoji },
  { id: 'abstraction', label: 'การคิดเชิงนามธรรม', emoji: CT_PILLARS.abstraction.emoji },
  { id: 'algorithm', label: 'การออกแบบอัลกอริทึม', emoji: CT_PILLARS.algorithm.emoji },
];

const gameLevelRange = (level: string): [number, number] => {
  if (level.includes('ทุกระดับ')) return [1, 9];
  const crossLevel = level.match(/ป\.(\d)-ม\.(\d)/);
  if (crossLevel) return [Number(crossLevel[1]), 6 + Number(crossLevel[2])];
  const primaryLevel = level.match(/ป\.(\d)-(\d)/);
  if (primaryLevel) return [Number(primaryLevel[1]), Number(primaryLevel[2])];
  const secondaryLevel = level.match(/ม\.(\d)-(\d)/);
  if (secondaryLevel) return [6 + Number(secondaryLevel[1]), 6 + Number(secondaryLevel[2])];
  return [1, 9];
};

const gameMatchesGrade = (level: string, filter: GradeFilter): boolean => {
  if (filter === 'all') return true;
  const selected = gradeFilters.find((item) => item.id === filter)?.range || [1, 9];
  const gameRange = gameLevelRange(level);
  return gameRange[0] <= selected[1] && gameRange[1] >= selected[0];
};

/** ตัดอีโมจิซ้ำต้นชื่อและวงเล็บยาว ๆ ให้ชื่อเกมบนการ์ดอ่านปุ๊บเก็ตปั๊บ */
const cleanArcadeTitle = (title: string): string =>
  title
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u2600-\u27BF]+\s*/u, '')
    .replace(/\s*\(บอร์ดเกม\)/g, '')
    .trim();

const Games: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isTeacher = isAdminPortalUser(user);
  const [muted, setMuted] = useState<boolean>(isSfxMuted());
  const [mood, setMood] = useState<ArcadeMood>('hot');
  const [query, setQuery] = useState('');
  const [teacherMode, setTeacherMode] = useState(false);

  // ตัวกรองละเอียด (แสดงเฉพาะตอนครูเปิดโหมดครู)
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('all');
  const [ctFilter, setCtFilter] = useState<CtFilter>('all');
  const [playStatusFilter, setPlayStatusFilter] = useState<PlayStatusFilter>('all');
  const [trackFilter, setTrackFilter] = useState<TrackFilter>('all');
  const [configVersion, setConfigVersion] = useState(0);

  useEffect(() => {
    void fetchGameCustomConfigsFromCloud().then(() => {
      setConfigVersion((v) => v + 1);
    });
    const onConfigUpdate = () => setConfigVersion((v) => v + 1);
    window.addEventListener('unified-game-config-updated', onConfigUpdate);
    return () => {
      window.removeEventListener('unified-game-config-updated', onConfigUpdate);
    };
  }, []);

  const classroom = user?.classroom || 'ป.4';

  const unifiedSnapshot = useMemo(() => {
    void configVersion;
    return getUnifiedStudentLearningSnapshot(user?.id || 'guest', classroom);
  }, [user?.id, classroom, configVersion]);

  const unifiedGamesMap = useMemo(() => {
    void configVersion;
    const map = new Map<string, (typeof unifiedSnapshot.games)[number]>();
    unifiedSnapshot.games.forEach((entry) => {
      map.set(entry.record.id, entry);
      map.set(entry.record.rawId, entry);
    });
    return map;
  }, [unifiedSnapshot, configVersion]);

  const allUnifiedRecords = useMemo(() => {
    void configVersion;
    return getAllUnifiedGames(classroom);
  }, [classroom, configVersion]);

  const totalEarnedStars = useMemo(
    () => unifiedSnapshot.games.reduce((sum, g) => sum + g.earnedStars, 0),
    [unifiedSnapshot],
  );

  const visibleGames = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('th');
    const filtered = allUnifiedRecords.filter((rec) => {
      const game = rec.catalog;
      const snapEntry = unifiedGamesMap.get(rec.id);
      const matchesQuery =
        !normalizedQuery ||
        [rec.effectiveTitle, rec.effectiveDesc, game.skill, game.level, rec.ctPillar.name]
          .some((value) => value.toLocaleLowerCase('th').includes(normalizedQuery));
      if (!matchesQuery) return false;

      if (teacherMode) {
        if (!gameMatchesGrade(game.level, gradeFilter)) return false;
        if (ctFilter !== 'all' && rec.ctPillar.id !== ctFilter) return false;
        if (trackFilter !== 'all' && getGameTrack(game.id) !== trackFilter) return false;
        const isPlayed = Boolean(snapEntry?.played);
        if (playStatusFilter === 'played' && !isPlayed) return false;
        if (playStatusFilter === 'unplayed' && isPlayed) return false;
        return true;
      }

      if (normalizedQuery) return true;
      if (mood === 'multiplayer') return MULTIPLAYER_IDS.has(game.id);
      if (mood === 'action') return ACTION_IDS.has(game.id);
      if (mood === 'puzzle') return PUZZLE_IDS.has(game.id);
      if (mood === 'build') return BUILD_IDS.has(game.id);
      return true;
    });

    // เรียงความมันส์ขึ้นหน้าสุดในแท็บ "ฮิตสุด" และ "ทั้งหมด"
    if (!teacherMode && (mood === 'hot' || mood === 'all')) {
      const rankOf = (id: string) => {
        const idx = HOT_PRIORITY.indexOf(id);
        return idx === -1 ? 999 : idx;
      };
      return [...filtered].sort((a, b) => rankOf(a.catalog.id) - rankOf(b.catalog.id));
    }
    return filtered;
  }, [allUnifiedRecords, unifiedGamesMap, query, mood, teacherMode, gradeFilter, ctFilter, trackFilter, playStatusFilter]);

  const handleRandomGame = () => {
    const pool = visibleGames.length > 0 ? visibleGames : allUnifiedRecords;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) navigate(pick.catalog.path);
  };

  const useMosaicSizing = !teacherMode && !query.trim() && (mood === 'hot' || mood === 'all');

  return (
    <div className="poki-hub">
      <div className="poki-container">
        {/* แถบอาร์เคดด้านบน 1 แถว — เข้าเกมได้ทันทีไม่มีป้ายภารกิจมาคั่น */}
        <header className="poki-topbar">
          <div className="poki-brand">
            <span className="poki-brand-icon"><Gamepad2 size={22} /></span>
            <div>
              <h1>สนามเกมครูเจมส์</h1>
              <div className="poki-wallet">
                <span>💰 {unifiedSnapshot.coins.toLocaleString()}</span>
                <span>⭐ {totalEarnedStars}</span>
              </div>
            </div>
          </div>

          <label className="poki-search">
            <Search size={17} />
            <span className="sr-only">ค้นหาเกม</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาเกม..."
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="ล้างคำค้นหา">
                <X size={15} />
              </button>
            )}
          </label>

          <div className="poki-quick-actions">
            <Link to="/games/cyber-duel-2p" className="poki-btn-duel">
              <Swords size={16} /> ดวล 2 คน!
            </Link>
            <button type="button" className="poki-btn-lucky" onClick={handleRandomGame}>
              <Dices size={16} /> สุ่มเกม
            </button>
            <Link to="/world" className="poki-btn-ghost">
              🏫 โลก 3D
            </Link>
            <button
              type="button"
              className="poki-btn-icon"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                setSfxMuted(next);
                if (!next) playWinSound();
              }}
              aria-label={muted ? 'เปิดเสียงเกม' : 'ปิดเสียงเกม'}
              title={muted ? 'เปิดเสียงเกม' : 'ปิดเสียงเกม'}
            >
              {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            {isTeacher && (
              <button
                type="button"
                className={`poki-btn-teacher ${teacherMode ? 'active' : ''}`}
                onClick={() => setTeacherMode((v) => !v)}
              >
                <SlidersHorizontal size={15} /> {teacherMode ? 'มุมมองเด็ก' : 'มุมมองครู'}
              </button>
            )}
          </div>
        </header>

        {/* แถบหมวดอารมณ์แบบ Poki (ภาษาเด็ก 100%) */}
        {!teacherMode && (
          <nav className="poki-mood-bar" aria-label="หมวดเกม">
            {MOOD_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`poki-mood-pill ${mood === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setMood(tab.id);
                  setQuery('');
                }}
              >
                <span>{tab.emoji}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        )}

        {/* แผงตัวกรองวิชาการ (แสดงเฉพาะครูที่กดเปิด "มุมมองครู") */}
        {isTeacher && teacherMode && (
          <section className="poki-teacher-filters" aria-label="ตัวกรองมุมมองครู">
            <div className="ptf-group">
              <span>โซน:</span>
              {([
                ['all', 'ทั้งหมด'],
                ['curriculum', '🎯 หลักสูตร'],
                ['arcade', '🕹️ อาร์เคด'],
              ] as Array<[TrackFilter, string]>).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={trackFilter === val ? 'active' : ''}
                  onClick={() => setTrackFilter(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="ptf-group">
              <span>ระดับชั้น:</span>
              {gradeFilters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={gradeFilter === f.id ? 'active' : ''}
                  onClick={() => setGradeFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="ptf-group">
              <span>ทักษะ CT:</span>
              {ctFilterOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={ctFilter === opt.id ? 'active' : ''}
                  onClick={() => setCtFilter(opt.id)}
                >
                  {opt.emoji} {opt.label}
                </button>
              ))}
            </div>
            <div className="ptf-group">
              <span>สถานะ:</span>
              {([
                ['all', 'ทั้งหมด'],
                ['played', '✅ เล่นแล้ว'],
                ['unplayed', '🆕 ยังไม่เล่น'],
              ] as Array<[PlayStatusFilter, string]>).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={playStatusFilter === val ? 'active' : ''}
                  onClick={() => setPlayStatusFilter(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* POKI-STYLE VISUAL MOSAIC WALL (เปิดหน้ามาเห็นภาพเกมเต็มตาเลย!) */}
        {visibleGames.length > 0 ? (
          <section className={`poki-wall ${teacherMode ? 'is-teacher' : ''}`} aria-label="รายการเกมทั้งหมด">
            {visibleGames.map((rec) => {
              const game = rec.catalog;
              const snapEntry = unifiedGamesMap.get(rec.id);
              const blenderAsset = getGameBlenderAsset(game.id);
              const coverSrc = blenderAsset.blenderCover
                || (GAMES_WITH_COVER_ART.has(game.id) ? `/media/reports/games/${game.id}.webp` : null);
              const tag = FUN_TAG[game.id];
              const sizeClass = useMosaicSizing ? (TILE_SIZE[game.id] ? `tile-${TILE_SIZE[game.id]}` : '') : '';
              const shortTitle = cleanArcadeTitle(rec.effectiveTitle);

              return (
                <Link
                  key={game.id}
                  to={game.path}
                  className={`poki-tile ${sizeClass}`}
                  style={{ '--tile-accent': game.color } as React.CSSProperties}
                >
                  <div className="poki-tile-media">
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={shortTitle}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="poki-tile-fallback" aria-hidden="true">
                        <img src={blenderAsset.emblem} alt="" className="poki-fallback-3d" />
                      </div>
                    )}

                    {/* เหรียญ 3D จาก Blender 5.2 มุมล่างซ้ายเหนือชื่อเกม (สำหรับทุกเกม) */}
                    <img
                      src={blenderAsset.emblem}
                      alt=""
                      className="poki-blender-orb"
                      loading="lazy"
                      aria-hidden="true"
                    />

                    {/* แท็กสนุกสั้น ๆ มุมบนซ้าย */}
                    {tag && (
                      <span className={`poki-tag tone-${tag.tone}`}>
                        {tag.label}
                      </span>
                    )}

                    {/* ดาวสะสม (ขึ้นเฉพาะตอนเล่นแล้ว) */}
                    {snapEntry?.played && (
                      <span className="poki-stars-pill" title={`เล่นแล้ว ${snapEntry.playCount} ครั้ง`}>
                        {'⭐'.repeat(Math.max(1, snapEntry.earnedStars))}
                      </span>
                    )}

                    {/* ปุ่ม Play เด้งขึ้นมาตอน Hover */}
                    <span className="poki-hover-play" aria-hidden="true">
                      <Play size={22} fill="currentColor" />
                    </span>

                    {/* ชื่อเกมสั้นคมบนแถบเงาด้านล่าง */}
                    <div className="poki-tile-caption">
                      <strong>{shortTitle}</strong>
                      {sizeClass === 'big' && (
                        <small>เล่น 2 คน 1 คีย์บอร์ด หรือปะทะบอท AI 3 โหมดในเกมเดียว!</small>
                      )}
                    </div>
                  </div>

                  {/* แถบข้อมูลวิชาการ (แสดงเฉพาะตอนครูเปิดโหมดครูเท่านั้น) */}
                  {teacherMode && (
                    <div className="poki-teacher-meta">
                      <span>{rec.ctPillar.emoji} {rec.ctPillar.name}</span>
                      <span>{game.level}</span>
                      <BloomTaxonomyBadge level={getActivityBloomLevel('fun', game.id)} size="sm" />
                      {rec.targetUnits.length > 0 && (
                        <span>📚 หน่วย {Array.from(new Set(rec.targetUnits.map((u) => u.unitNo))).join(', ')}</span>
                      )}
                    </div>
                  )}
                </Link>
              );
            })}
          </section>
        ) : (
          <div className="poki-empty">
            <Flame size={32} />
            <h3>ไม่เจอเกมที่ค้นหา</h3>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setMood('hot');
                setGradeFilter('all');
                setCtFilter('all');
                setTrackFilter('all');
                setPlayStatusFilter('all');
              }}
            >
              ดูเกมฮิตทั้งหมด
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default Games;
