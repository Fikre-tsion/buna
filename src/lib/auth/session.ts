import crypto from 'node:crypto';
import type { UserRole } from '@/lib/contracts';

export const SESSION_COOKIE_NAME = 'kf_session';
export const SESSION_TTL_SEC = 7 * 24 * 3600; // 7 days

export interface SessionClaims {
  sub: string;
  orgId: string;
  role: UserRole;
  tv: number; // token_version
  iat: number;
  exp: number;
}

const g = globalThis as unknown as { __kaffaDevSessionSecret?: string };

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 32 && !envSecret.includes('<REDACTED>')) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET (>=32 chars) must be configured in production');
  }
  // Ephemeral non-production helper (never used in production)
  if (!g.__kaffaDevSessionSecret) {
    g.__kaffaDevSessionSecret = crypto
      .createHash('sha256')
      .update(`kaffaflow-dev-session:${process.cwd()}`)
      .digest('hex');
  }
  return g.__kaffaDevSessionSecret;
}

function signPayload(b64Payload: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`v1.${b64Payload}`, 'utf8')
    .digest('base64url');
}

export function signSessionToken(
  input: Omit<SessionClaims, 'iat' | 'exp'>,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  const claims: SessionClaims = {
    ...input,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  const b64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = signPayload(b64);
  return `v1.${b64}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  nowSec: number = Math.floor(Date.now() / 1000),
): SessionClaims | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const b64 = parts[1];
  const sig = parts[2];
  if (!b64 || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = signPayload(b64);
  } catch {
    return null;
  }

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as Partial<SessionClaims>;
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.orgId !== 'string' ||
      typeof parsed.role !== 'string' ||
      typeof parsed.tv !== 'number' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= nowSec || parsed.iat > nowSec + 60) {
      return null;
    }
    return parsed as SessionClaims;
  } catch {
    return null;
  }
}

export function buildSessionCookieHeader(token: string, maxAge = SESSION_TTL_SEC): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export function buildClearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

export function extractSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.get('cookie');
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
