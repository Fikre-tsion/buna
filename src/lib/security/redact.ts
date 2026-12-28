const REDACTED = '<REDACTED>';

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|passwd|authorization|cookie|set-cookie|api[_-]?key|private[_-]?key|webhook[_-]?secret|signature|phone|e164|email|tin[_-]?number|mt103|swift|iban|account[_-]?num|proof[_-]?object[_-]?key|contact[_-]?target|card|cvv|pan)/i;

const INLINE_SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\bsk_(live|test)_[A-Za-z0-9]+/g,
  /\bwhsec_[A-Za-z0-9]+/g,
  /\bCHASECK(_TEST)?-[A-Za-z0-9]+/g,
  /\bSECK(_TEST)?-[A-Za-z0-9]+/g,
  /\bpostgres(ql)?:\/\/[^\s"'`]+/gi,
  /\+251[0-9]{9}\b/g,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
];

export function redactString(input: string): string {
  let out = input;
  for (const rx of INLINE_SECRET_PATTERNS) {
    out = out.replace(rx, REDACTED);
  }
  return out;
}

export function redactForLog(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactForLog(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redactForLog(v, depth + 1);
      }
    }
    return out;
  }
  return REDACTED;
}
