import { isArenaId } from '@/data/arenas';
import type { PenId } from '@/data/pens';
import { DEFAULT_HOUSE_RULES, type HouseRules } from '@/data/rules';
import type { ArenaId } from '@/engine/physics/types';
import { sanitizeDisplayName } from './sanitize';

export interface AudioPrefs {
  roomVolume: number;
  roomMuted: boolean;
  gameVolume: number;
  gameMuted: boolean;
  crowdVolume: number;
  crowdMuted: boolean;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  roomVolume: 0.35,
  roomMuted: false,
  gameVolume: 0.8,
  gameMuted: false,
  crowdVolume: 0.45,
  crowdMuted: false,
};

export interface SavedPartySeat {
  name: string;
  penId: PenId;
  seriesWins: number;
}

export interface SavedLocalParty {
  playerCount: number;
  seats: SavedPartySeat[];
  matchesPlayed: number;
  rules: HouseRules;
  arenaId?: ArenaId;
  updatedAt: number;
}

const KEYS = {
  playerId: 'penfight:playerId',
  displayName: 'penfight:displayName',
  localNames: 'penfight:localNames',
  audio: 'penfight:audio',
  savedParty: 'penfight:savedParty',
} as const;

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage full or unavailable in restricted WebView
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'p-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
}

export function getOrCreatePlayerId(): string {
  const existing = safeGet(KEYS.playerId);
  if (existing && existing.length >= 6) return existing;
  const fresh = generateUuid();
  safeSet(KEYS.playerId, fresh);
  return fresh;
}

export function loadDisplayName(): string {
  const raw = safeGet(KEYS.displayName);
  return raw ? sanitizeDisplayName(raw) : '';
}

export function saveDisplayName(name: string): void {
  const cleaned = sanitizeDisplayName(name);
  if (cleaned) {
    safeSet(KEYS.displayName, cleaned);
  }
}

export function loadLocalNames(): string[] {
  const raw = safeGet(KEYS.localNames);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 6).map((item) => (typeof item === 'string' ? sanitizeDisplayName(item) : ''));
  } catch {
    return [];
  }
}

export function saveLocalNames(names: string[]): void {
  const cleaned = names.slice(0, 6).map((n) => sanitizeDisplayName(n));
  safeSet(KEYS.localNames, JSON.stringify(cleaned));
}

export function loadAudioPrefs(): AudioPrefs {
  const raw = safeGet(KEYS.audio);
  if (!raw) return { ...DEFAULT_AUDIO_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      roomVolume: typeof parsed.roomVolume === 'number' ? clamp01(parsed.roomVolume) : DEFAULT_AUDIO_PREFS.roomVolume,
      roomMuted: Boolean(parsed.roomMuted),
      gameVolume: typeof parsed.gameVolume === 'number' ? clamp01(parsed.gameVolume) : DEFAULT_AUDIO_PREFS.gameVolume,
      gameMuted: Boolean(parsed.gameMuted),
      crowdVolume: typeof parsed.crowdVolume === 'number' ? clamp01(parsed.crowdVolume) : DEFAULT_AUDIO_PREFS.crowdVolume,
      crowdMuted: Boolean(parsed.crowdMuted),
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  safeSet(KEYS.audio, JSON.stringify(prefs));
}

export function loadSavedLocalParty(): SavedLocalParty | null {
  const raw = safeGet(KEYS.savedParty);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedLocalParty>;
    if (
      typeof parsed.playerCount !== 'number' ||
      parsed.playerCount < 4 ||
      parsed.playerCount > 6 ||
      !Array.isArray(parsed.seats) ||
      parsed.seats.length !== parsed.playerCount
    ) {
      return null;
    }
    return {
      playerCount: parsed.playerCount,
      seats: parsed.seats.map((s) => ({
        name: sanitizeDisplayName(String(s.name ?? 'Player')) || 'Player',
        penId: s.penId as PenId,
        seriesWins: typeof s.seriesWins === 'number' && s.seriesWins >= 0 ? Math.floor(s.seriesWins) : 0,
      })),
      matchesPlayed: typeof parsed.matchesPlayed === 'number' ? Math.floor(parsed.matchesPlayed) : 0,
      rules: parsed.rules ?? { ...DEFAULT_HOUSE_RULES },
      arenaId: isArenaId(parsed.arenaId) ? parsed.arenaId : 'classic-wood',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveLocalParty(party: SavedLocalParty): void {
  safeSet(KEYS.savedParty, JSON.stringify(party));
}

export function clearSavedLocalParty(): void {
  safeRemove(KEYS.savedParty);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
