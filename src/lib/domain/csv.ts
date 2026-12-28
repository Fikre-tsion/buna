/**
 * SEC-09: Formula-injection safe CSV serializer.
 * Prefixes cells beginning with =, +, -, @, \t, or \r with a single quote (').
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(raw: string | number | bigint | boolean | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  if (FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSafeCsv(
  headers: string[],
  rows: Array<Array<string | number | bigint | boolean | null | undefined>>,
): string {
  const headerLine = headers.map((h) => escapeCsvCell(h)).join(',');
  const bodyLines = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(','));
  return [headerLine, ...bodyLines].join('\r\n') + '\r\n';
}
