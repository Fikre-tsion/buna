import { AppError } from '@/lib/domain/errors';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const candidates = [
    process.env.APP_ORIGIN,
    process.env.NEXT_PUBLIC_APP_URL,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      allowed.add(parsed.origin);
    } catch {
      // Ignore malformed env origin; fail-closed below
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

/**
 * SEC-07: Enforce exact Origin match against allowlisted APP_ORIGIN on all
 * cookie-authenticated state-changing requests.
 */
export function assertCsrfOrigin(req: Request): void {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) return;

  const originHeader = req.headers.get('origin');
  const secFetchSite = req.headers.get('sec-fetch-site');

  if (!originHeader) {
    // Allow non-browser same-origin test calls ONLY if no cookie is sent and not cross-site.
    // Cookie-authenticated mutations require an explicit matching Origin header.
    const hasCookie = Boolean(req.headers.get('cookie'));
    if (hasCookie || secFetchSite === 'cross-site') {
      throw new AppError(
        'CSRF_ORIGIN_MISMATCH',
        403,
        'Missing Origin header on cookie-authenticated mutation',
      );
    }
    return;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    throw new AppError('CSRF_ORIGIN_MISMATCH', 403, 'Malformed Origin header');
  }

  const allowed = getAllowedOrigins();
  // Also allow exact match to the request's own host origin in non-production
  try {
    const reqOrigin = new URL(req.url).origin;
    if (process.env.NODE_ENV !== 'production' && reqOrigin === parsedOrigin) {
      return;
    }
  } catch {
    // Fall through to strict allowlist
  }

  if (!allowed.has(parsedOrigin)) {
    throw new AppError(
      'CSRF_ORIGIN_MISMATCH',
      403,
      'Request Origin is not allowlisted for mutations',
    );
  }
}
