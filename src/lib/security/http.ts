import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError, isAppError } from '@/lib/domain/errors';
import { redactForLog } from './redact';

export const ALLOWLISTED_OUTBOUND_HOSTS = new Set<string>([
  'api.chapa.co',
  'api.stripe.com',
  'developerportal.ethiotelecom.et',
  'superapp.ethiomobilemoney.et',
  'us.i.posthog.com',
  'eu.i.posthog.com',
]);

export function getRequestId(req?: Request): string {
  const incoming = req?.headers.get('x-request-id')?.trim();
  if (incoming && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown>,
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(redactForLog(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function jsonOk<T>(
  data: T,
  init?: { status?: number; requestId?: string; headers?: Record<string, string> },
): NextResponse {
  const requestId = init?.requestId ?? crypto.randomUUID();
  const headers = new Headers(init?.headers);
  headers.set('x-request-id', requestId);
  headers.set('X-Content-Type-Options', 'nosniff');
  return NextResponse.json(data, { status: init?.status ?? 200, headers });
}

export function jsonError(err: unknown, requestId: string, route?: string): NextResponse {
  let code = 'INTERNAL_ERROR';
  let status = 500;
  let message = 'An unexpected error occurred';
  let details: unknown = undefined;

  if (isAppError(err)) {
    code = err.code;
    status = err.status;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    code = 'VALIDATION_ERROR';
    status = 422;
    message = 'Request validation failed';
    details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code }));
  } else if (err instanceof SyntaxError) {
    code = 'VALIDATION_ERROR';
    status = 400;
    message = 'Malformed JSON payload';
  }

  logStructured(status >= 500 ? 'error' : 'warn', 'api_error', {
    requestId,
    route,
    code,
    status,
    error: err instanceof Error ? err.message : String(err),
  });

  const headers = new Headers();
  headers.set('x-request-id', requestId);
  headers.set('X-Content-Type-Options', 'nosniff');

  return NextResponse.json(
    {
      error: {
        code,
        message,
        requestId,
        ...(details !== undefined ? { details: redactForLog(details) } : {}),
      },
    },
    { status, headers },
  );
}

export function toJsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as T;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_CHECKOUT_HOSTS = new Set(['checkout.chapa.co', 'checkout.stripe.com']);

export function assertUuidParam(id: string, resourceName = 'Resource'): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError('NOT_FOUND', 404, `${resourceName} not found`);
  }
}

export function isSafeCheckoutUrl(urlString: string, allowLocalAppOrigin = false): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:' && ALLOWED_CHECKOUT_HOSTS.has(parsed.hostname)) {
    return true;
  }
  if (allowLocalAppOrigin && process.env.NODE_ENV !== 'production') {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    try {
      const appOrigin = new URL(appUrl).origin;
      if (parsed.origin === appOrigin && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function assertNoForbiddenKeysRecursive(value: unknown, depth = 0): void {
  if (depth > 16) {
    throw new AppError('VALIDATION_ERROR', 422, 'JSON payload nesting exceeds limit');
  }
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoForbiddenKeysRecursive(item, depth + 1);
    }
    return;
  }
  for (const k of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) {
      throw new AppError('VALIDATION_ERROR', 422, 'Forbidden object key in payload');
    }
    assertNoForbiddenKeysRecursive((value as Record<string, unknown>)[k], depth + 1);
  }
}

/**
 * SEC-05 / SEC-09: Reads exact raw request body bytes with a hard byte cap
 * (checks Content-Length upfront and enforces stream byte count while reading).
 */
export async function readRawBodyCapped(req: Request, maxBytes = 262_144): Promise<Buffer> {
  const lenHeader = req.headers.get('content-length');
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new AppError('VALIDATION_ERROR', 413, `Request payload exceeds ${maxBytes} bytes`);
    }
  }
  if (!req.body) {
    return Buffer.alloc(0);
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new AppError('VALIDATION_ERROR', 413, `Request payload exceeds ${maxBytes} bytes`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export async function parseStrictJsonBody(req: Request, maxBytes = 262_144): Promise<unknown> {
  const buf = await readRawBodyCapped(req, maxBytes);
  const raw = buf.toString('utf8');
  if (!raw.trim()) {
    throw new AppError('VALIDATION_ERROR', 400, 'Request body is required');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid JSON body');
  }
  assertNoForbiddenKeysRecursive(parsed);
  return parsed;
}

/**
 * SEC-12: Allowlisted HTTPS outbound fetch helper with 8s timeout and redirect: 'error'.
 */
export async function safeOutboundFetch(
  urlString: string,
  init: RequestInit & { timeoutMs?: number; extraAllowedHosts?: string[] } = {},
): Promise<Response> {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new AppError('DISALLOWED_OUTBOUND_HOST', 400, 'Invalid outbound URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('DISALLOWED_OUTBOUND_HOST', 400, 'Outbound requests must use HTTPS');
  }
  const extra = new Set(init.extraAllowedHosts ?? []);
  if (!ALLOWLISTED_OUTBOUND_HOSTS.has(parsed.hostname) && !extra.has(parsed.hostname)) {
    throw new AppError(
      'DISALLOWED_OUTBOUND_HOST',
      400,
      `Outbound host is not allowlisted: ${parsed.hostname}`,
    );
  }

  const { timeoutMs = 8_000, extraAllowedHosts: _ignored, ...rest } = init;
  void _ignored;

  try {
    return await fetch(parsed.toString(), {
      ...rest,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new AppError('OUTBOUND_TIMEOUT', 504, 'Upstream provider timed out');
    }
    throw new AppError('PROVIDER_ERROR', 502, 'Upstream provider request failed');
  }
}

export async function withRetryGet<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastErr: unknown;
  const delays = [200, 600, 1800];
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts - 1) {
        const base = delays[attempt] ?? 1800;
        const jitter = Math.floor(Math.random() * 120);
        await new Promise((resolve) => setTimeout(resolve, base + jitter));
      }
    }
  }
  throw lastErr;
}
