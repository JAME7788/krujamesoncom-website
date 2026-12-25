import {
  doc,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore';
import type { CTQuestion } from '../data/ctBoardGame';
import type { ChanceCard } from '../data/tycoonGame';
import { db } from './firebase';

export type TycoonRoomStatus = 'lobby' | 'playing' | 'finished';
export type TycoonRoomSyncMode = 'connecting' | 'firebase' | 'local';
export type TycoonGamePhase = 'roll' | 'question' | 'buy' | 'chance' | 'info' | 'over';
export type TycoonGameVariant = 'classic' | 'digital-city';
export type DigitalCitySupport = 'time' | 'shield' | 'encourage';

export interface TycoonRoomPlayer {
  id: string;
  name: string;
  characterId: string;
  ready: boolean;
  joinedAt: number;
  lastSeenAt: number;
  lastSupportSerial?: number;
}

export interface TycoonPlayerState {
  idx: number;
  name: string;
  characterId: string;
  pos: number;
  money: number;
  owned: number[];
  levels: Record<number, number>;
  skip: number;
  out: boolean;
  correct: number;
  answered: number;
  mastery?: Record<string, number>;
  missionProgress?: Record<string, number>;
  evidenceScore?: number;
  strategyScore?: number;
  collaborationScore?: number;
  efficiencyScore?: number;
  advancedMissions?: number;
  recoveryCount?: number;
  shielded?: boolean;
}

export interface TycoonGameSnapshot {
  version: number;
  updatedBy: string;
  phase: TycoonGamePhase;
  players: TycoonPlayerState[];
  turn: number;
  dice: number | null;
  isRolling: boolean;
  question: CTQuestion | null;
  picked: number | null;
  chance: ChanceCard | null;
  message: string;
  buyTile: number | null;
  rentTile: number | null;
  rentOwner: number | null;
  pendingRent: number;
  upgradeTile: number | null;
  finishReason: string;
  endsAt: number;
  questionEndsAt: number;
  variant?: TycoonGameVariant;
  turnSerial?: number;
  supportMessage?: string;
  usedQuestionIds?: string[];
}

export interface TycoonRoom {
  code: string;
  name: string;
  passwordHash: string;
  hostId: string;
  status: TycoonRoomStatus;
  minutes: 5 | 10 | 15;
  players: TycoonRoomPlayer[];
  game: TycoonGameSnapshot | null;
  createdAt: number;
  updatedAt: number;
  variant?: TycoonGameVariant;
}

export interface TycoonRoomResult {
  ok: boolean;
  room?: TycoonRoom;
  error?: string;
}

const COLLECTION = 'tycoonRooms';
const ROOM_PREFIX = 'kj_tycoon_room_';
const CHANNEL_PREFIX = 'kj-tycoon-room-';
const MAX_PLAYERS = 4;
const ONLINE_CONNECTION_ERROR = 'เชื่อมต่อห้องออนไลน์ไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง';

const localKey = (code: string) => `${ROOM_PREFIX}${code}`;
const channelName = (code: string) => `${CHANNEL_PREFIX}${code}`;

const readLocalRoom = (code: string): TycoonRoom | null => {
  try {
    const raw = localStorage.getItem(localKey(code));
    return raw ? normalizeRoom(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

const writeLocalRoom = (room: TycoonRoom) => {
  try {
    localStorage.setItem(localKey(room.code), JSON.stringify(room));
  } catch {
    // The Firebase copy remains authoritative when local storage is unavailable.
  }
};

const removeLocalRoom = (code: string) => {
  try {
    localStorage.removeItem(localKey(code));
  } catch {
    // Local cleanup is best effort.
  }
};

const openChannel = (name: string): BroadcastChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
};

const safeCloseChannel = (channel: BroadcastChannel | null) => {
  if (!channel) return;
  try {
    channel.close();
  } catch {
    // ignore close error
  }
};

const emitRoom = (code: string) => {
  const channel = openChannel(channelName(code));
  if (!channel) return;
  try {
    channel.postMessage({ type: 'changed', at: Date.now() });
  } catch {
    // Same-device synchronization is optional when BroadcastChannel is unavailable.
  } finally {
    safeCloseChannel(channel);
  }
};

const normalizePlayer = (value: Partial<TycoonRoomPlayer>): TycoonRoomPlayer => ({
  id: String(value.id || '').slice(0, 300),
  name: String(value.name || 'ผู้เล่น').slice(0, 80),
  characterId: String(value.characterId || 'neo').slice(0, 40),
  ready: Boolean(value.ready),
  joinedAt: Number(value.joinedAt) || Date.now(),
  lastSeenAt: Number(value.lastSeenAt) || Date.now(),
  lastSupportSerial: value.lastSupportSerial == null ? -1 : Number(value.lastSupportSerial),
});

export const serializeTycoonGameQuestion = (value: unknown): unknown => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const question = value as Record<string, unknown>;
  const table = question.table;
  if (!table || typeof table !== 'object' || Array.isArray(table)) return value;
  const tableRecord = table as Record<string, unknown>;
  if (!Array.isArray(tableRecord.rows)) return value;
  return {
    ...question,
    table: {
      ...tableRecord,
      rows: tableRecord.rows.map((row) => (
        Array.isArray(row) ? { cells: row } : row
      )),
    },
  };
};

export const deserializeTycoonGameQuestion = (value: unknown): TycoonGameSnapshot['question'] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return (value || null) as TycoonGameSnapshot['question'];
  }
  const question = value as Record<string, unknown>;
  const table = question.table;
  if (!table || typeof table !== 'object' || Array.isArray(table)) {
    return value as TycoonGameSnapshot['question'];
  }
  const tableRecord = table as Record<string, unknown>;
  if (!Array.isArray(tableRecord.rows)) return value as TycoonGameSnapshot['question'];
  return {
    ...question,
    table: {
      ...tableRecord,
      rows: tableRecord.rows.map((row) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
        const cells = (row as Record<string, unknown>).cells;
        return Array.isArray(cells) ? cells : row;
      }),
    },
  } as unknown as TycoonGameSnapshot['question'];
};

const normalizeGame = (value: unknown): TycoonGameSnapshot | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Partial<TycoonGameSnapshot>;
  if (!Array.isArray(source.players) || typeof source.phase !== 'string') return null;
  return {
    version: Number(source.version) || 0,
    updatedBy: String(source.updatedBy || ''),
    phase: source.phase,
    players: source.players.map((player) => ({
      ...player,
      characterId: String(player.characterId || 'neo'),
      owned: Array.isArray(player.owned) ? player.owned.map(Number) : [],
      levels: player.levels && typeof player.levels === 'object' ? player.levels : {},
    })),
    turn: Number(source.turn) || 0,
    dice: source.dice == null ? null : Number(source.dice),
    isRolling: Boolean(source.isRolling),
    question: deserializeTycoonGameQuestion(source.question),
    picked: source.picked == null ? null : Number(source.picked),
    chance: source.chance || null,
    message: String(source.message || ''),
    buyTile: source.buyTile == null ? null : Number(source.buyTile),
    rentTile: source.rentTile == null ? null : Number(source.rentTile),
    rentOwner: source.rentOwner == null ? null : Number(source.rentOwner),
    pendingRent: Number(source.pendingRent) || 0,
    upgradeTile: source.upgradeTile == null ? null : Number(source.upgradeTile),
    finishReason: String(source.finishReason || ''),
    endsAt: Number(source.endsAt) || 0,
    questionEndsAt: Number(source.questionEndsAt) || 0,
    variant: source.variant === 'digital-city' ? 'digital-city' : 'classic',
    turnSerial: Number(source.turnSerial) || 0,
    supportMessage: String(source.supportMessage || ''),
    usedQuestionIds: Array.isArray(source.usedQuestionIds)
      ? [...new Set(source.usedQuestionIds.map((id) => String(id)).filter(Boolean))].slice(0, 300)
      : [],
  };
};

const normalizeRoom = (value: Partial<TycoonRoom>): TycoonRoom => ({
  code: String(value.code || '').replace(/\D/g, '').slice(0, 6),
  name: String(value.name || 'ห้องเกมวิทยาการคำนวณ').slice(0, 80),
  passwordHash: String(value.passwordHash || '').slice(0, 100),
  hostId: String(value.hostId || '').slice(0, 300),
  status: value.status === 'playing' || value.status === 'finished' ? value.status : 'lobby',
  minutes: value.minutes === 5 || value.minutes === 15 ? value.minutes : 10,
  players: Array.isArray(value.players)
    ? value.players.map(normalizePlayer).filter((player) => player.id).slice(0, MAX_PLAYERS)
    : [],
  game: normalizeGame(value.game),
  createdAt: Number(value.createdAt) || Date.now(),
  updatedAt: Number(value.updatedAt) || Date.now(),
  variant: value.variant === 'digital-city' ? 'digital-city' : 'classic',
});

const serializeRoomForFirestore = (room: TycoonRoom) => (
  room.game
    ? {
      ...room,
      game: {
        ...room.game,
        question: serializeTycoonGameQuestion(room.game.question),
      },
    }
    : room
);

const hashText = async (value: string): Promise<string> => {
  const bytes = new TextEncoder().encode(value.trim());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
};

const passwordHash = (code: string, password: string) => (
  password.trim() ? hashText(`${code}:${password.trim()}`) : Promise.resolve('')
);

const cacheRoom = (room: TycoonRoom) => {
  writeLocalRoom(room);
  emitRoom(room.code);
  return room;
};

export const mergeDigitalCitySupportPlayers = (
  localPlayers: TycoonPlayerState[],
  supportPlayers: TycoonPlayerState[],
  activeSeat: number,
): TycoonPlayerState[] => {
  const supportBySeat = new Map(supportPlayers.map((player) => [player.idx, player]));
  return localPlayers.map((player) => {
    const supportPlayer = supportBySeat.get(player.idx);
    if (!supportPlayer) return player;
    return {
      ...player,
      collaborationScore: Math.max(
        player.collaborationScore || 0,
        supportPlayer.collaborationScore || 0,
      ),
      ...(player.idx === activeSeat ? {
        strategyScore: Math.max(player.strategyScore || 0, supportPlayer.strategyScore || 0),
        shielded: Boolean(player.shielded || supportPlayer.shielded),
      } : {}),
    };
  });
};

export const mergeDigitalCitySupportSnapshot = (
  activeSnapshot: TycoonGameSnapshot,
  supportSnapshot: TycoonGameSnapshot,
): TycoonGameSnapshot => ({
  ...activeSnapshot,
  players: mergeDigitalCitySupportPlayers(
    activeSnapshot.players,
    supportSnapshot.players,
    supportSnapshot.turn,
  ),
  supportMessage: supportSnapshot.supportMessage || activeSnapshot.supportMessage || '',
  questionEndsAt: activeSnapshot.phase === 'question' && activeSnapshot.picked === null
    ? Math.max(activeSnapshot.questionEndsAt, supportSnapshot.questionEndsAt)
    : activeSnapshot.questionEndsAt,
  version: Math.max(activeSnapshot.version, supportSnapshot.version + 1),
});

export const generateTycoonRoomCode = () => (
  Math.floor(100000 + Math.random() * 900000).toString()
);

export const orderedTycoonRoomPlayers = (room: TycoonRoom) => (
  [...room.players].sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
);

export const canStartTycoonRoom = (room: TycoonRoom) => {
  const players = orderedTycoonRoomPlayers(room);
  const characters = new Set(players.map((player) => player.characterId));
  return room.status === 'lobby'
    && players.length >= 2
    && players.length <= MAX_PLAYERS
    && players.every((player) => player.ready)
    && characters.size === players.length;
};

export const createTycoonRoom = async (input: {
  name: string;
  password: string;
  minutes: 5 | 10 | 15;
  host: Pick<TycoonRoomPlayer, 'id' | 'name' | 'characterId'>;
  variant?: TycoonGameVariant;
}): Promise<TycoonRoomResult> => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateTycoonRoomCode();
    const now = Date.now();
    const room = normalizeRoom({
      code,
      name: input.name.trim() || 'ห้องเกมวิทยาการคำนวณ',
      passwordHash: await passwordHash(code, input.password),
      hostId: input.host.id,
      status: 'lobby',
      minutes: input.minutes,
      players: [{
        ...input.host,
        ready: false,
        joinedAt: now,
        lastSeenAt: now,
      }],
      game: null,
      createdAt: now,
      updatedAt: now,
      variant: input.variant || 'classic',
    });
    try {
      await runTransaction(db, async (transaction) => {
        const ref = doc(db, COLLECTION, code);
        const snapshot = await transaction.get(ref);
        if (snapshot.exists()) throw new Error('room-code-collision');
        transaction.set(ref, serializeRoomForFirestore(room), { merge: false });
      });
      return { ok: true, room: cacheRoom(room) };
    } catch (error) {
      if (error instanceof Error && error.message === 'room-code-collision') continue;
      console.warn('Tycoon room creation failed', error);
      return { ok: false, error: ONLINE_CONNECTION_ERROR };
    }
  }
  return { ok: false, error: 'สร้างรหัสห้องไม่สำเร็จ กรุณาลองอีกครั้ง' };
};

export const joinTycoonRoom = async (
  code: string,
  password: string,
  player: Pick<TycoonRoomPlayer, 'id' | 'name' | 'characterId'>,
  expectedVariant: TycoonGameVariant = 'classic',
): Promise<TycoonRoomResult> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) return { ok: false, error: 'กรุณาตรวจรหัสห้อง 6 หลัก' };
  const expectedPasswordHash = await passwordHash(cleanCode, password);
  const now = Date.now();
  const addPlayer = (room: TycoonRoom) => {
    const existing = room.players.find((member) => member.id === player.id);
    if (!existing && room.players.length >= MAX_PLAYERS) return room;
    const players = existing
      ? room.players.map((member) => (
        member.id === player.id
          ? { ...member, ...player, lastSeenAt: now }
          : member
      ))
      : [...room.players, {
        ...player,
        ready: false,
        joinedAt: now,
        lastSeenAt: now,
      }];
    return normalizeRoom({ ...room, players, updatedAt: now });
  };

  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (room.variant !== expectedVariant) throw new Error('wrong-game');
      if (room.status !== 'lobby') throw new Error('room-started');
      if (room.passwordHash !== expectedPasswordHash) throw new Error('wrong-password');
      if (!room.players.some((member) => member.id === player.id) && room.players.length >= MAX_PLAYERS) {
        throw new Error('room-full');
      }
      if (room.players.some(
        (member) => member.id !== player.id && member.characterId === player.characterId,
      )) {
        throw new Error('character-taken');
      }
      const updated = addPlayer(room);
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    return { ok: true, room: cacheRoom(next) };
  } catch (error) {
    if (error instanceof Error && error.message === 'room-not-found') {
      return { ok: false, error: 'ไม่พบห้อง กรุณาตรวจรหัส 6 หลัก' };
    }
    if (error instanceof Error && error.message === 'room-started') {
      return { ok: false, error: 'ห้องนี้เริ่มเล่นแล้ว' };
    }
    if (error instanceof Error && error.message === 'wrong-game') {
      return { ok: false, error: 'รหัสนี้เป็นห้องของเกมอื่น กรุณาใช้รหัสจากหน้าเกมนี้' };
    }
    if (error instanceof Error && error.message === 'wrong-password') {
      return { ok: false, error: 'รหัสผ่านห้องไม่ถูกต้อง' };
    }
    if (error instanceof Error && error.message === 'room-full') {
      return { ok: false, error: 'ห้องเต็มแล้ว รองรับสูงสุด 4 คน' };
    }
    if (error instanceof Error && error.message === 'character-taken') {
      return { ok: false, error: 'ตัวละครนี้มีเพื่อนเลือกแล้ว กรุณาเลือกตัวอื่น' };
    }
    console.warn('Tycoon room join failed', error);
    return { ok: false, error: ONLINE_CONNECTION_ERROR };
  }
};

export const updateTycoonRoomPlayer = async (
  code: string,
  playerId: string,
  patch: Partial<Pick<TycoonRoomPlayer, 'name' | 'characterId' | 'ready'>>,
): Promise<TycoonRoomResult> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);

  const applyPatch = (room: TycoonRoom) => {
    const nextCharacter = patch.characterId;
    if (
      nextCharacter
      && room.players.some(
        (member) => member.id !== playerId && member.characterId === nextCharacter,
      )
    ) return null;
    return normalizeRoom({
      ...room,
      players: room.players.map((member) => (
        member.id === playerId
          ? {
            ...member,
            ...patch,
            name: patch.name?.trim() || member.name,
            lastSeenAt: Date.now(),
          }
          : member
      )),
      updatedAt: Date.now(),
    });
  };

  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (room.status !== 'lobby') throw new Error('room-started');
      if (!room.players.some((member) => member.id === playerId)) throw new Error('player-not-found');
      const updated = applyPatch(room);
      if (!updated) throw new Error('character-taken');
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    return { ok: true, room: cacheRoom(next) };
  } catch (error) {
    if (error instanceof Error && error.message === 'room-not-found') {
      return { ok: false, error: 'ไม่พบห้อง' };
    }
    if (error instanceof Error && error.message === 'room-started') {
      return { ok: false, error: 'เปลี่ยนข้อมูลไม่ได้หลังเริ่มเกม' };
    }
    if (error instanceof Error && error.message === 'player-not-found') {
      return { ok: false, error: 'ไม่พบผู้เล่นในห้อง กรุณาเข้าห้องใหม่' };
    }
    if (error instanceof Error && error.message === 'character-taken') {
      return { ok: false, error: 'ตัวละครนี้มีเพื่อนเลือกแล้ว' };
    }
    console.warn('Tycoon player update failed', error);
    return { ok: false, error: ONLINE_CONNECTION_ERROR };
  }
};

export const startTycoonMultiplayerRoom = async (
  code: string,
  hostId: string,
  game: TycoonGameSnapshot,
): Promise<TycoonRoomResult> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (room.hostId !== hostId) throw new Error('host-only');
      if (!canStartTycoonRoom(room)) throw new Error('players-not-ready');
      const updated = normalizeRoom({
        ...room,
        status: 'playing',
        game,
        updatedAt: Date.now(),
      });
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    return { ok: true, room: cacheRoom(next) };
  } catch (error) {
    if (error instanceof Error && error.message === 'room-not-found') {
      return { ok: false, error: 'ไม่พบห้อง' };
    }
    if (error instanceof Error && error.message === 'host-only') {
      return { ok: false, error: 'เฉพาะเจ้าของห้องเท่านั้นที่เริ่มเกมได้' };
    }
    if (error instanceof Error && error.message === 'players-not-ready') {
      return { ok: false, error: 'ต้องมีอย่างน้อย 2 คน และทุกคนต้องกดพร้อม' };
    }
    console.warn('Tycoon game start failed', error);
    return { ok: false, error: ONLINE_CONNECTION_ERROR };
  }
};

export const publishTycoonGame = async (
  code: string,
  actorId: string,
  game: TycoonGameSnapshot,
): Promise<boolean> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (!room.players.some((player) => player.id === actorId)) throw new Error('player-not-found');
      let supportUpdateCanMerge = false;
      if (room.variant === 'digital-city' && room.game && game.phase !== 'over') {
        const activeMember = orderedTycoonRoomPlayers(room)[room.game.turn];
        if (!activeMember || activeMember.id !== actorId) throw new Error('turn-owner-only');
        supportUpdateCanMerge = Boolean(
          room.game.phase === 'question'
          && room.game.picked === null
          && room.game.updatedBy
          && room.game.updatedBy !== activeMember.id
          && (room.game.turnSerial || 0) === (game.turnSerial || 0),
        );
      }
      if (room.game && room.game.version >= game.version && !supportUpdateCanMerge) {
        throw new Error('stale-version');
      }
      const mergedGame = room.game && supportUpdateCanMerge
        ? mergeDigitalCitySupportSnapshot(game, room.game)
        : game;
      const authoritativeGame = {
        ...mergedGame,
        version: Math.max(Date.now(), mergedGame.version, (room.game?.version || 0) + 1),
        updatedBy: actorId,
      };
      const updated = normalizeRoom({
        ...room,
        status: authoritativeGame.phase === 'over' ? 'finished' : 'playing',
        game: authoritativeGame,
        updatedAt: Date.now(),
      });
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    cacheRoom(next);
    return true;
  } catch (error) {
    if (
      error instanceof Error
      && (error.message === 'stale-version' || error.message === 'turn-owner-only')
    ) return false;
    console.warn('Tycoon turn sync failed', error);
    return false;
  }
};

export const cancelTycoonRoom = async (
  code: string,
  hostId: string,
): Promise<TycoonRoomResult> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (room.hostId !== hostId) throw new Error('host-only');
      if (!room.game) throw new Error('game-not-started');
      const updated = normalizeRoom({
        ...room,
        status: 'finished',
        game: {
          ...room.game,
          phase: 'over',
          isRolling: false,
          question: null,
          picked: null,
          chance: null,
          questionEndsAt: 0,
          finishReason: 'เจ้าของห้องยกเลิกการแข่งขัน',
          message: 'การแข่งขันถูกยกเลิกโดยเจ้าของห้อง',
          version: Math.max(Date.now(), room.game.version + 1),
          updatedBy: hostId,
        },
        updatedAt: Date.now(),
      });
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    return { ok: true, room: cacheRoom(next) };
  } catch (error) {
    if (error instanceof Error && error.message === 'room-not-found') {
      return { ok: false, error: 'ไม่พบห้องแข่งขัน' };
    }
    if (error instanceof Error && error.message === 'host-only') {
      return { ok: false, error: 'เฉพาะเจ้าของห้องเท่านั้นที่ยกเลิกเกมได้' };
    }
    if (error instanceof Error && error.message === 'game-not-started') {
      return { ok: false, error: 'เกมยังไม่เริ่ม' };
    }
    console.warn('Tycoon room cancellation failed', error);
    return { ok: false, error: ONLINE_CONNECTION_ERROR };
  }
};

export const supportDigitalCityTurn = async (
  code: string,
  actorId: string,
  support: DigitalCitySupport,
): Promise<TycoonRoomResult> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  const labels: Record<DigitalCitySupport, string> = {
    time: 'ส่งเวลาเพิ่ม 5 วินาที',
    shield: 'ส่งเกราะป้องกันงบ',
    encourage: 'ส่งกำลังใจให้วางแผน',
  };

  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('room-not-found');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      if (room.variant !== 'digital-city' || room.status !== 'playing' || !room.game) {
        throw new Error('support-room-unavailable');
      }
      const ordered = orderedTycoonRoomPlayers(room);
      const actorSeat = ordered.findIndex((player) => player.id === actorId);
      const actor = ordered[actorSeat];
      const turnSerial = room.game.turnSerial || 0;
      if (!actor || actorSeat === room.game.turn) throw new Error('support-actor-unavailable');
      if ((actor.lastSupportSerial ?? -1) === turnSerial) throw new Error('already-supported');
      if (
        room.game.phase !== 'question'
        || !room.game.question
        || room.game.picked !== null
        || room.game.questionEndsAt <= Date.now()
      ) throw new Error('support-question-unavailable');

      const activeSeat = room.game.turn;
      const players = room.game.players.map((player) => {
        if (player.idx === actorSeat) {
          return {
            ...player,
            collaborationScore: Math.min(10, (player.collaborationScore || 0) + (support === 'time' ? 3 : 2)),
          };
        }
        if (player.idx !== activeSeat) return player;
        if (support === 'shield') return { ...player, shielded: true };
        if (support === 'encourage') {
          return { ...player, strategyScore: Math.min(25, (player.strategyScore || 0) + 1) };
        }
        return player;
      });
      const updated = normalizeRoom({
        ...room,
        players: room.players.map((player) => (
          player.id === actorId ? { ...player, lastSupportSerial: turnSerial } : player
        )),
        game: {
          ...room.game,
          players,
          questionEndsAt: support === 'time'
            ? room.game.questionEndsAt + 5_000
            : room.game.questionEndsAt,
          supportMessage: `${actor.name} ${labels[support]}`,
          version: Math.max(Date.now(), room.game.version + 1),
          updatedBy: actorId,
        },
        updatedAt: Date.now(),
      });
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });
    return { ok: true, room: cacheRoom(next) };
  } catch (error) {
    if (error instanceof Error && error.message === 'already-supported') {
      return { ok: false, error: 'คุณช่วยทีมในตานี้แล้ว รอตาถัดไป' };
    }
    if (error instanceof Error && error.message === 'room-not-found') {
      return { ok: false, error: 'ไม่พบห้องแข่งขัน' };
    }
    return { ok: false, error: 'ใช้การช่วยนี้ไม่ได้ในช่วงนี้' };
  }
};

export const leaveTycoonRoom = async (code: string, playerId: string): Promise<void> => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  try {
    const next = await runTransaction(db, async (transaction) => {
      const ref = doc(db, COLLECTION, cleanCode);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) return null;
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      const players = room.players.filter((player) => player.id !== playerId);
      if (players.length === 0) {
        transaction.delete(ref);
        return null;
      }
      const updated = normalizeRoom({
        ...room,
        hostId: room.hostId === playerId
          ? orderedTycoonRoomPlayers({ ...room, players })[0].id
          : room.hostId,
        players,
        updatedAt: Date.now(),
      });
      transaction.set(ref, serializeRoomForFirestore(updated), { merge: false });
      return updated;
    });

    if (next) {
      cacheRoom(next);
      return;
    }
    removeLocalRoom(cleanCode);
    emitRoom(cleanCode);
  } catch (error) {
    console.warn('Tycoon room leave failed', error);
  }
};

export const subscribeTycoonRoom = (
  code: string,
  onChange: (room: TycoonRoom | null) => void,
  onSyncMode?: (mode: TycoonRoomSyncMode) => void,
): (() => void) => {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  onChange(readLocalRoom(cleanCode));
  onSyncMode?.('connecting');

  const channel = openChannel(channelName(cleanCode));
  if (channel) {
    channel.onmessage = () => onChange(readLocalRoom(cleanCode));
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === localKey(cleanCode)) onChange(readLocalRoom(cleanCode));
  };
  window.addEventListener('storage', onStorage);
  const unsubscribe = onSnapshot(
    doc(db, COLLECTION, cleanCode),
    (snapshot) => {
      if (!snapshot.exists()) {
        removeLocalRoom(cleanCode);
        onSyncMode?.('firebase');
        onChange(null);
        return;
      }
      onSyncMode?.('firebase');
      const room = normalizeRoom(snapshot.data() as Partial<TycoonRoom>);
      writeLocalRoom(room);
      onChange(room);
    },
    (error) => {
      onSyncMode?.('local');
      console.warn('Tycoon multiplayer sync unavailable; using same-device mode', error);
    },
  );

  return () => {
    safeCloseChannel(channel);
    window.removeEventListener('storage', onStorage);
    unsubscribe();
  };
};
