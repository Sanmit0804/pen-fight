/** Safe alphabet omitting ambiguous characters 0, O, 1, I */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(existing: ReadonlySet<string> = new Set()): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(6);
      crypto.getRandomValues(buf);
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[(buf[i] ?? 0) % ROOM_CODE_ALPHABET.length];
      }
    } else {
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
      }
    }
    if (!existing.has(code)) return code;
  }
  return 'K7M4PX';
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // If user pasted a full invite link containing ?room=XXXXXX or ?watch=XXXXXX
  const roomMatch = /[?&](?:room|watch)=([A-Za-z0-9]{4,8})/i.exec(raw);
  if (roomMatch?.[1]) {
    return roomMatch[1].toUpperCase().slice(0, 6);
  }
  return cleaned.slice(0, 6);
}

export function isValidRoomCode(raw: string): boolean {
  const norm = normalizeRoomCode(raw);
  return norm.length === 6 && /^[A-Z2-9]{6}$/.test(norm);
}

export function formatRoomCode(code: string): string {
  const norm = normalizeRoomCode(code);
  if (norm.length <= 3) return norm;
  return `${norm.slice(0, 3)}-${norm.slice(3)}`;
}

export function buildInviteUrl(code: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/?room=${normalizeRoomCode(code)}`;
}

export function buildWatchUrl(code: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/?watch=${normalizeRoomCode(code)}`;
}

export function buildInviteMessage(hostName: string, code: string, origin?: string): string {
  const norm = normalizeRoomCode(code);
  const url = buildInviteUrl(norm, origin);
  return `Sit at the last bench! Play Pen Fight with ${hostName}:\n${url}\nOr enter Room Code: ${norm}`;
}

export function buildWatchMessage(hostName: string, code: string, origin?: string): string {
  const norm = normalizeRoomCode(code);
  const url = buildWatchUrl(norm, origin);
  return `Whose side are you on? Watch ${hostName}'s Pen Fight live:\n${url}`;
}

export interface ParsedEntryQuery {
  roomCode: string | null;
  watchCode: string | null;
}

export function parseEntryQuery(search: string): ParsedEntryQuery {
  const params = new URLSearchParams(search);
  const room = params.get('room');
  const watch = params.get('watch');
  return {
    roomCode: room && isValidRoomCode(room) ? normalizeRoomCode(room) : null,
    watchCode: watch && isValidRoomCode(watch) ? normalizeRoomCode(watch) : null,
  };
}
