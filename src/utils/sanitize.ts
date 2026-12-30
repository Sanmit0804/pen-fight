const BLOCKED_WORDS = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'dick',
  'cunt',
  'nigger',
  'faggot',
  'slut',
  'whore',
  'chutiya',
  'madarchod',
  'bhenchod',
  'harami',
  'kamina',
];

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s\-().]?){8,}/;

export interface NameValidationResult {
  ok: boolean;
  sanitized: string;
  error?: string;
}

/**
 * Strip HTML/control characters, normalize whitespace, and clamp to 16 chars.
 */
export function sanitizeDisplayName(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[<>&"'`]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

/**
 * Validate a player Display Name for local or online room use.
 */
export function validateDisplayName(raw: string, fallback = 'Player'): NameValidationResult {
  const sanitized = sanitizeDisplayName(raw);
  if (sanitized.length < 2) {
    return { ok: false, sanitized: sanitized || fallback, error: 'Name must be 2–16 characters.' };
  }
  if (EMAIL_PATTERN.test(raw)) {
    return { ok: false, sanitized, error: 'Please skip email addresses.' };
  }
  if (PHONE_PATTERN.test(raw)) {
    return { ok: false, sanitized, error: 'Please skip phone numbers.' };
  }
  const lower = sanitized.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (BLOCKED_WORDS.some((word) => lower.includes(word))) {
    return { ok: false, sanitized, error: 'Pick a classroom-friendly name.' };
  }
  return { ok: true, sanitized };
}

export function sanitizeNameOrFallback(raw: string, fallback: string): string {
  const check = validateDisplayName(raw, fallback);
  return check.ok ? check.sanitized : fallback;
}
