import { describe, expect, it } from 'vitest';
import {
  computePassportDigest,
  EUDR_MAX_VERTICES,
  validateEudrPolygon,
} from '@/lib/domain/eudr-validator';
import { SEED_POLYGONS } from '@/db/seed';

describe('EUDR GeoJSON validator', () => {
  const attested = '2025-11-15T08:00:00.000Z';

  it('accepts all 3 Ethiopian seed polygons with accurate areas and inside-Ethiopia bbox', () => {
    const gedeb = validateEudrPolygon(SEED_POLYGONS.gedeb, true, attested);
    expect(gedeb.valid).toBe(true);
    expect(gedeb.outsideEthiopiaBbox).toBe(false);
    expect(gedeb.areaHectaresX100).toBeGreaterThanOrEqual(450);
    expect(gedeb.areaHectaresX100).toBeLessThanOrEqual(520);
    expect(gedeb.sha256Digest).toMatch(/^[0-9a-f]{64}$/);

    const bensa = validateEudrPolygon(SEED_POLYGONS.bensa, true, attested);
    expect(bensa.valid).toBe(true);
    expect(bensa.outsideEthiopiaBbox).toBe(false);
    expect(bensa.areaHectaresX100).toBeGreaterThanOrEqual(320);
    expect(bensa.areaHectaresX100).toBeLessThanOrEqual(380);

    const hambela = validateEudrPolygon(SEED_POLYGONS.hambela, true, attested);
    expect(hambela.valid).toBe(true);
    expect(hambela.outsideEthiopiaBbox).toBe(false);
    expect(hambela.areaHectaresX100).toBeGreaterThanOrEqual(250);
    expect(hambela.areaHectaresX100).toBeLessThanOrEqual(300);
  });

  it('rejects unclosed rings, non-WGS84 coordinates, and bowtie self-intersections', () => {
    const unclosed = {
      type: 'Polygon',
      coordinates: [
        [
          [38.248, 5.915],
          [38.25, 5.915],
          [38.25, 5.916],
          [38.248, 5.916],
        ],
      ],
    };
    const r1 = validateEudrPolygon(unclosed, true, attested);
    expect(r1.valid).toBe(false);
    expect(r1.errors.some((e) => e.code === 'RING_NOT_CLOSED')).toBe(true);

    const outOfWgs = {
      type: 'Polygon',
      coordinates: [
        [
          [200, 5.915],
          [200.01, 5.915],
          [200.01, 95],
          [200, 5.915],
        ],
      ],
    };
    const r2 = validateEudrPolygon(outOfWgs, true, attested);
    expect(r2.valid).toBe(false);
    expect(r2.errors.some((e) => e.code === 'OUT_OF_WGS84_BOUNDS')).toBe(true);

    const bowtie = {
      type: 'Polygon',
      coordinates: [
        [
          [38.248, 5.915],
          [38.25, 5.917],
          [38.25, 5.915],
          [38.248, 5.917],
          [38.248, 5.915],
        ],
      ],
    };
    const r3 = validateEudrPolygon(bowtie, true, attested);
    expect(r3.valid).toBe(false);
    expect(r3.errors.some((e) => e.code === 'SELF_INTERSECTING_RING')).toBe(true);
  });

  it('enforces >256KB payload cap and >5000 vertices DoS cap', () => {
    const hugeVertices: [number, number][] = [];
    for (let i = 0; i < EUDR_MAX_VERTICES + 10; i += 1) {
      const angle = (i / (EUDR_MAX_VERTICES + 10)) * Math.PI * 2;
      hugeVertices.push([
        38.25 + Math.cos(angle) * 0.001,
        5.916 + Math.sin(angle) * 0.001,
      ]);
    }
    hugeVertices.push(hugeVertices[0]!);
    const res = validateEudrPolygon(
      { type: 'Polygon', coordinates: [hugeVertices] },
      true,
      attested,
    );
    expect(res.valid).toBe(false);
    expect(res.errors[0]?.code).toMatch(/PAYLOAD_TOO_LARGE|TOO_MANY_VERTICES/);

    // Explicit >256KB test
    const big = {
      type: 'Polygon',
      coordinates: [SEED_POLYGONS.gedeb.coordinates[0]],
      junk: 'x'.repeat(270_000),
    };
    const resBig = validateEudrPolygon(big, true, attested);
    expect(resBig.valid).toBe(false);
    expect(resBig.errors[0]?.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('flags non-blocking OUTSIDE_ETHIOPIA_BBOX warning and computes deterministic SHA-256 digest', () => {
    const colombia = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-75.5, 6.2],
          [-75.499, 6.2],
          [-75.499, 6.201],
          [-75.5, 6.201],
          [-75.5, 6.2],
        ],
      ] as [number, number][][],
    };
    const res = validateEudrPolygon(colombia, true, attested);
    expect(res.valid).toBe(true);
    expect(res.outsideEthiopiaBbox).toBe(true);
    expect(res.warnings).toContain('OUTSIDE_ETHIOPIA_BBOX');

    const d1 = computePassportDigest({
      polygon: SEED_POLYGONS.gedeb,
      areaHectaresX100: 487,
      deforestationFreeAttested: true,
      attestationDate: attested,
    });
    const d2 = computePassportDigest({
      attestationDate: attested,
      deforestationFreeAttested: true,
      areaHectaresX100: 487,
      polygon: SEED_POLYGONS.gedeb,
    });
    expect(d1).toBe(d2);
  });
});
