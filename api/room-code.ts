// Optional Vercel serverless route for collision-free room code creation + Turnstile verification.
// Deploy with TURNSTILE_SECRET_KEY if you want bot protection on public room creation.

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createCode(): string {
  let out = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) {
    const b = bytes[i] ?? 0;
    out += CODE_CHARS[b % CODE_CHARS.length];
  }
  return out;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw
    .replace(/[<>&"'`]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : 'Player';
}

export default async function handler(
  req: { method?: string; body?: { name?: unknown; turnstileToken?: unknown } },
  res: { status: (code: number) => { json: (body: Record<string, unknown>) => void } },
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (secret) {
    const token = typeof req.body?.turnstileToken === 'string' ? req.body.turnstileToken : '';
    if (!token) {
      res.status(400).json({ error: 'Verification required' });
      return;
    }
    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }),
    });
    const verifyData = (await verifyRes.json()) as { success?: boolean };
    if (!verifyData.success) {
      res.status(403).json({ error: 'Verification failed' });
      return;
    }
  }

  res.status(200).json({
    code: createCode(),
    hostName: sanitizeName(req.body?.name),
    expiresInSeconds: 1800,
  });
}
