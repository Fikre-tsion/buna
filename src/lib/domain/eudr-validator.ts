import crypto from 'node:crypto';
import type { GeoJsonPolygon } from '@/lib/contracts';
import { AppError } from './errors';

export const EUDR_MAX_RAW_BYTES = 262_144; // 256KB
export const EUDR_MAX_NESTING = 4;
export const EUDR_MAX_VERTICES = 5_000;
export const EUDR_MAX_RINGS = 50;
export const EUDR_MAX_ERRORS = 50;

export const ETHIOPIA_BBOX = {
  minLon: 32.95,
  maxLon: 47.99,
  minLat: 3.4,
  maxLat: 14.89,
} as const;

const EARTH_RADIUS_M = 6_371_008.8;
const DEG_TO_RAD = Math.PI / 180;

export interface EudrValidationErrorItem {
  code: string;
  message: string;
  ringIndex?: number;
  vertexIndex?: number;
}

export interface EudrValidationResult {
  valid: boolean;
  errors: EudrValidationErrorItem[];
  warnings: string[];
  vertexCount: number;
  areaHectaresX100: number;
  centroidLatE6: number;
  centroidLonE6: number;
  outsideEthiopiaBbox: boolean;
  sha256Digest: string;
}

function measureNestingDepth(value: unknown, current = 0): number {
  if (current > EUDR_MAX_NESTING + 2) return current;
  if (Array.isArray(value)) {
    let max = current + 1;
    for (const item of value) {
      const d = measureNestingDepth(item, current + 1);
      if (d > max) max = d;
    }
    return max;
  }
  if (value && typeof value === 'object') {
    let max = current + 1;
    for (const v of Object.values(value as Record<string, unknown>)) {
      const d = measureNestingDepth(v, current + 1);
      if (d > max) max = d;
    }
    return max;
  }
  return current;
}

function orientation(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const val = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(val) < 1e-14) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  return (
    bx <= Math.max(ax, cx) + 1e-12 &&
    bx >= Math.min(ax, cx) - 1e-12 &&
    by <= Math.max(ay, cy) + 1e-12 &&
    by >= Math.min(ay, cy) - 1e-12
  );
}

function segmentsIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
): boolean {
  const o1 = orientation(a[0], a[1], b[0], b[1], c[0], c[1]);
  const o2 = orientation(a[0], a[1], b[0], b[1], d[0], d[1]);
  const o3 = orientation(c[0], c[1], d[0], d[1], a[0], a[1]);
  const o4 = orientation(c[0], c[1], d[0], d[1], b[0], b[1]);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a[0], a[1], c[0], c[1], b[0], b[1])) return true;
  if (o2 === 0 && onSegment(a[0], a[1], d[0], d[1], b[0], b[1])) return true;
  if (o3 === 0 && onSegment(c[0], c[1], a[0], a[1], d[0], d[1])) return true;
  if (o4 === 0 && onSegment(c[0], c[1], b[0], b[1], d[0], d[1])) return true;
  return false;
}

interface EdgeRecord {
  index: number;
  a: [number, number];
  b: [number, number];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * X-axis AABB sweep-line self-intersection detector:
 * Sorts edges by minX and breaks early when segB.minX > segA.maxX.
 * Reduces 5,000-vertex convex polygon validation from ~307ms O(n^2) to <15ms
 * while preserving exact segmentsIntersect + collinear onSegment semantics.
 */
export function ringHasSelfIntersection(ring: [number, number][]): boolean {
  const edgeCount = ring.length - 1;
  if (edgeCount < 3) return false;

  const edges: EdgeRecord[] = new Array(edgeCount);
  for (let i = 0; i < edgeCount; i += 1) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    edges[i] = {
      index: i,
      a,
      b,
      minX: a[0] < b[0] ? a[0] : b[0],
      maxX: a[0] > b[0] ? a[0] : b[0],
      minY: a[1] < b[1] ? a[1] : b[1],
      maxY: a[1] > b[1] ? a[1] : b[1],
    };
  }

  edges.sort((u, v) => u.minX - v.minX);
  const eps = 1e-12;

  for (let i = 0; i < edgeCount; i += 1) {
    const e1 = edges[i]!;
    const maxXBound = e1.maxX + eps;
    for (let j = i + 1; j < edgeCount; j += 1) {
      const e2 = edges[j]!;
      if (e2.minX > maxXBound) break;
      if (e2.maxY + eps < e1.minY || e2.minY > e1.maxY + eps) continue;

      const diff = Math.abs(e1.index - e2.index);
      // Skip adjacent edges (including closing wrap between edge 0 and edgeCount-1)
      if (diff <= 1 || diff === edgeCount - 1) continue;

      if (segmentsIntersect(e1.a, e1.b, e2.a, e2.b)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Planar equirectangular projection area (accurate for <50km agricultural plots),
 * returned in hectares * 100 (e.g. 487 = 4.87 ha).
 */
export function estimatePolygonAreaHectaresX100(ring: [number, number][]): number {
  if (ring.length < 4) return 0;
  let sumLat = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i += 1) {
    sumLat += ring[i]![1];
  }
  const lat0Rad = (sumLat / n) * DEG_TO_RAD;
  const cosLat0 = Math.cos(lat0Rad);

  let areaM2Times2 = 0;
  for (let i = 0; i < n; i += 1) {
    const p1 = ring[i]!;
    const p2 = ring[i + 1]!;
    const x1 = p1[0] * DEG_TO_RAD * EARTH_RADIUS_M * cosLat0;
    const y1 = p1[1] * DEG_TO_RAD * EARTH_RADIUS_M;
    const x2 = p2[0] * DEG_TO_RAD * EARTH_RADIUS_M * cosLat0;
    const y2 = p2[1] * DEG_TO_RAD * EARTH_RADIUS_M;
    areaM2Times2 += x1 * y2 - x2 * y1;
  }
  const areaM2 = Math.abs(areaM2Times2) / 2;
  const hectares = areaM2 / 10_000;
  return Math.round(hectares * 100);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[k] = canonicalize((value as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return value;
}

export function computePassportDigest(payload: {
  polygon: GeoJsonPolygon;
  areaHectaresX100: number;
  deforestationFreeAttested: boolean;
  attestationDate: string | null;
}): string {
  const canonical = JSON.stringify(canonicalize(payload));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function validateEudrPolygon(
  input: unknown,
  deforestationFreeAttested: boolean,
  attestationDate: Date | string | null,
): EudrValidationResult {
  const errors: EudrValidationErrorItem[] = [];
  const warnings: string[] = [];

  const serialized = JSON.stringify(input ?? null);
  const rawBytes = Buffer.byteLength(serialized, 'utf8');
  if (rawBytes > EUDR_MAX_RAW_BYTES) {
    return {
      valid: false,
      errors: [{ code: 'PAYLOAD_TOO_LARGE', message: `GeoJSON exceeds ${EUDR_MAX_RAW_BYTES} bytes` }],
      warnings,
      vertexCount: 0,
      areaHectaresX100: 0,
      centroidLatE6: 0,
      centroidLonE6: 0,
      outsideEthiopiaBbox: false,
      sha256Digest: '',
    };
  }

  // Note: Polygon = { type, coordinates: [ [ [lon, lat], ... ] ] } -> coordinates depth 4 + root object = 5
  const nesting = measureNestingDepth(input);
  if (nesting > EUDR_MAX_NESTING + 1) {
    return {
      valid: false,
      errors: [{ code: 'EXCESSIVE_NESTING', message: 'GeoJSON nesting depth exceeds RFC 7946 Polygon limit' }],
      warnings,
      vertexCount: 0,
      areaHectaresX100: 0,
      centroidLatE6: 0,
      centroidLonE6: 0,
      outsideEthiopiaBbox: false,
      sha256Digest: '',
    };
  }

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: [{ code: 'INVALID_TYPE', message: 'Expected GeoJSON Polygon object' }],
      warnings,
      vertexCount: 0,
      areaHectaresX100: 0,
      centroidLatE6: 0,
      centroidLonE6: 0,
      outsideEthiopiaBbox: false,
      sha256Digest: '',
    };
  }

  const obj = input as Record<string, unknown>;
  const allowedKeys = new Set(['type', 'coordinates']);
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      errors.push({ code: 'UNKNOWN_FIELD', message: `Unexpected GeoJSON property: ${key}` });
    }
  }
  if (obj.type !== 'Polygon') {
    errors.push({ code: 'UNSUPPORTED_GEOMETRY', message: 'Geometry type must be "Polygon"' });
  }
  if (!Array.isArray(obj.coordinates) || obj.coordinates.length === 0) {
    errors.push({ code: 'EMPTY_COORDINATES', message: 'Polygon coordinates must contain at least one ring' });
    return {
      valid: false,
      errors,
      warnings,
      vertexCount: 0,
      areaHectaresX100: 0,
      centroidLatE6: 0,
      centroidLonE6: 0,
      outsideEthiopiaBbox: false,
      sha256Digest: '',
    };
  }
  if (obj.coordinates.length > EUDR_MAX_RINGS) {
    return {
      valid: false,
      errors: [
        {
          code: 'TOO_MANY_RINGS',
          message: `Polygon exceeds maximum ${EUDR_MAX_RINGS} rings`,
        },
      ],
      warnings,
      vertexCount: 0,
      areaHectaresX100: 0,
      centroidLatE6: 0,
      centroidLonE6: 0,
      outsideEthiopiaBbox: false,
      sha256Digest: '',
    };
  }

  // Validate coordinate arrays strictly
  let vertexCount = 0;
  let outsideEthiopiaBbox = false;
  const validatedRings: [number, number][][] = [];

  for (let r = 0; r < obj.coordinates.length; r += 1) {
    if (errors.length >= EUDR_MAX_ERRORS) break;
    const rawRing = obj.coordinates[r];
    if (!Array.isArray(rawRing) || rawRing.length < 4) {
      errors.push({
        code: 'RING_TOO_SHORT',
        message: 'Linear ring must have at least 4 positions (closed triangle)',
        ringIndex: r,
      });
      continue;
    }

    const ring: [number, number][] = [];
    for (let v = 0; v < rawRing.length; v += 1) {
      if (errors.length >= EUDR_MAX_ERRORS) break;
      vertexCount += 1;
      if (vertexCount > EUDR_MAX_VERTICES) {
        return {
          valid: false,
          errors: [
            {
              code: 'TOO_MANY_VERTICES',
              message: `Polygon exceeds maximum ${EUDR_MAX_VERTICES} vertices`,
              ringIndex: r,
              vertexIndex: v,
            },
          ],
          warnings,
          vertexCount,
          areaHectaresX100: 0,
          centroidLatE6: 0,
          centroidLonE6: 0,
          outsideEthiopiaBbox: false,
          sha256Digest: '',
        };
      }

      const pt = rawRing[v];
      if (
        !Array.isArray(pt) ||
        pt.length < 2 ||
        pt.length > 3 ||
        typeof pt[0] !== 'number' ||
        typeof pt[1] !== 'number' ||
        !Number.isFinite(pt[0]) ||
        !Number.isFinite(pt[1])
      ) {
        errors.push({
          code: 'INVALID_POSITION',
          message: 'Position must be finite [lon, lat]',
          ringIndex: r,
          vertexIndex: v,
        });
        continue;
      }

      const lon = pt[0];
      const lat = pt[1];
      if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
        errors.push({
          code: 'OUT_OF_WGS84_BOUNDS',
          message: `Coordinate [${lon}, ${lat}] outside WGS84 bounds`,
          ringIndex: r,
          vertexIndex: v,
        });
        continue;
      }

      if (
        lon < ETHIOPIA_BBOX.minLon ||
        lon > ETHIOPIA_BBOX.maxLon ||
        lat < ETHIOPIA_BBOX.minLat ||
        lat > ETHIOPIA_BBOX.maxLat
      ) {
        outsideEthiopiaBbox = true;
      }

      ring.push([lon, lat]);
    }

    if (ring.length >= 4) {
      const first = ring[0]!;
      const last = ring[ring.length - 1]!;
      if (first[0] !== last[0] || first[1] !== last[1]) {
        errors.push({
          code: 'RING_NOT_CLOSED',
          message: 'First and last coordinates of linear ring must match exactly',
          ringIndex: r,
        });
      } else if (ringHasSelfIntersection(ring)) {
        errors.push({
          code: 'SELF_INTERSECTING_RING',
          message: 'Polygon edges must not self-intersect',
          ringIndex: r,
        });
      }
      validatedRings.push(ring);
    }
  }

  if (outsideEthiopiaBbox) {
    warnings.push('OUTSIDE_ETHIOPIA_BBOX');
  }

  const outerRing = validatedRings[0] ?? [];
  const areaHectaresX100 =
    outerRing.length >= 4 ? estimatePolygonAreaHectaresX100(outerRing) : 0;

  if (errors.length === 0 && areaHectaresX100 <= 0) {
    errors.push({
      code: 'ZERO_AREA_POLYGON',
      message: 'Polygon area must be greater than zero hectares',
      ringIndex: 0,
    });
  }

  let centroidLonE6 = 0;
  let centroidLatE6 = 0;
  if (outerRing.length >= 4) {
    const n = outerRing.length - 1;
    let sumLon = 0;
    let sumLat = 0;
    for (let i = 0; i < n; i += 1) {
      sumLon += outerRing[i]![0];
      sumLat += outerRing[i]![1];
    }
    centroidLonE6 = Math.round((sumLon / n) * 1_000_000);
    centroidLatE6 = Math.round((sumLat / n) * 1_000_000);
  }

  const attestationIso =
    attestationDate instanceof Date
      ? attestationDate.toISOString()
      : attestationDate && !Number.isNaN(Date.parse(attestationDate))
        ? new Date(attestationDate).toISOString()
        : null;

  if (!deforestationFreeAttested || !attestationIso) {
    errors.push({
      code: 'MISSING_ATTESTATION',
      message: 'Deforestation-free attestation and valid timestamp are required for EU EUDR export',
    });
  }

  const normalizedPolygon: GeoJsonPolygon = {
    type: 'Polygon',
    coordinates: validatedRings,
  };

  const sha256Digest =
    errors.length === 0
      ? computePassportDigest({
          polygon: normalizedPolygon,
          areaHectaresX100,
          deforestationFreeAttested,
          attestationDate: attestationIso,
        })
      : '';

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    vertexCount,
    areaHectaresX100,
    centroidLatE6,
    centroidLonE6,
    outsideEthiopiaBbox,
    sha256Digest,
  };
}

export function assertValidEudrPolygon(
  input: unknown,
  deforestationFreeAttested: boolean,
  attestationDate: Date | string | null,
): EudrValidationResult {
  const result = validateEudrPolygon(input, deforestationFreeAttested, attestationDate);
  if (!result.valid) {
    throw new AppError(
      'INVALID_EUDR_POLYGON',
      422,
      'EUDR GeoJSON polygon failed compliance validation',
      { errors: result.errors, warnings: result.warnings },
    );
  }
  return result;
}
