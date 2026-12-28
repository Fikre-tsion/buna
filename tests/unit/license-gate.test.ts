import { describe, expect, it } from 'vitest';
import { assertCanPublishLot, canPublishLot, type LicenseGateInput } from '@/lib/domain/license-gate';
import { AppError } from '@/lib/domain/errors';

const now = new Date('2026-12-28T00:00:00.000Z');
const future = new Date('2028-01-01T00:00:00.000Z');
const past = new Date('2026-01-01T00:00:00.000Z');

const validCorp: LicenseGateInput = {
  licenseType: 'CORPORATE_EXPORTER',
  status: 'VERIFIED',
  expiresAt: future,
  paidCapitalEtbMinor: 2_000_000_000n,
  hasEctaCertifiedLab: true,
  ectaLabCertId: 'LAB-ECTA-AA-019',
  assignedQGraderId: 'QGR-ET-0412',
  exemptionVerifiedByOps: false,
  farmDeedRef: null,
  verifiedFarmAreaX100: null,
};

describe('Directive 1106/2025 license gate', () => {
  it('allows valid verified corporate exporter with capital & lab', () => {
    expect(canPublishLot(validCorp, now)).toEqual({ allowed: true });
    expect(() => assertCanPublishLot(validCorp, now)).not.toThrow();
  });

  it('blocks expired license with 422 LICENSE_GATE_BLOCKED', () => {
    const res = canPublishLot({ ...validCorp, expiresAt: past }, now);
    expect(res).toEqual({ allowed: false, reasons: ['LICENSE_EXPIRED'] });
    try {
      assertCanPublishLot({ ...validCorp, expiresAt: past }, now);
      throw new Error('expected throw');
    } catch (e) {
      expect((e as AppError).status).toBe(422);
      expect((e as AppError).code).toBe('LICENSE_GATE_BLOCKED');
    }
  });

  it('blocks corporate exporter missing certified lab', () => {
    const res = canPublishLot({ ...validCorp, hasEctaCertifiedLab: false, ectaLabCertId: null }, now);
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.reasons).toContain('MISSING_ECTA_LAB');
      expect(res.reasons).toContain('MISSING_LAB_CERT_ID');
    }
  });

  it('allows ops-verified >=2ha farmer-exporter exemption without own lab', () => {
    const exempt: LicenseGateInput = {
      ...validCorp,
      licenseType: 'FARMER_EXPORTER_2HA_EXEMPT',
      paidCapitalEtbMinor: 0n,
      hasEctaCertifiedLab: false,
      ectaLabCertId: null,
      assignedQGraderId: null,
      exemptionVerifiedByOps: true,
      farmDeedRef: 'ORM-GUJ-HMB-2024-882',
      verifiedFarmAreaX100: 275,
    };
    expect(canPublishLot(exempt, now)).toEqual({ allowed: true });
  });

  it('blocks unverified or <2ha farmer-exporter exemption', () => {
    const badExempt: LicenseGateInput = {
      ...validCorp,
      licenseType: 'FARMER_EXPORTER_2HA_EXEMPT',
      paidCapitalEtbMinor: 0n,
      hasEctaCertifiedLab: false,
      exemptionVerifiedByOps: false,
      farmDeedRef: 'ORM-1',
      verifiedFarmAreaX100: 150,
    };
    const res = canPublishLot(badExempt, now);
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.reasons).toContain('EXEMPTION_NOT_OPS_VERIFIED');
      expect(res.reasons).toContain('FARM_AREA_BELOW_2HA');
    }
  });
});
