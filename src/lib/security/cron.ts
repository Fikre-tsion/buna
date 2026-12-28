import crypto from 'node:crypto';
import { AppError } from '@/lib/domain/errors';

/**
 * SEC-11: Verify `Authorization: Bearer <CRON_SECRET>` using timingSafeEqual.
 * Fails closed (401) if CRON_SECRET is unset, blank, placeholder, or mismatched.
 */
export function assertCronAuthorized(req: Request): void {
  const expected = process.env.CRON_SECRET;
  if (!expected || expected.length < 16 || expected.includes('<REDACTED>')) {
    throw new AppError('UNAUTHORIZED', 401, 'Cron endpoint unavailable');
  }

  const header = req.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', 401, 'Missing cron authorization');
  }

  const token = header.slice('Bearer '.length).trim();
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid cron authorization');
  }
}
