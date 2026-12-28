import type { VerificationStatus } from '@/lib/contracts';
import { AppError } from './errors';

export const CORPORATE_MIN_CAPITAL_ETB_MINOR = 1_500_000_000n; // 15,000,000.00 ETB
export const FARMER_EXEMPT_MIN_AREA_X100 = 200; // 2.00 ha

export type LicenseFailureCode =
  | 'LICENSE_NOT_VERIFIED'
  | 'LICENSE_EXPIRED'
  | 'DOMESTIC_ROASTER_CANNOT_EXPORT'
  | 'INSUFFICIENT_PAID_CAPITAL'
  | 'MISSING_ECTA_LAB'
  | 'MISSING_LAB_CERT_ID'
  | 'MISSING_Q_GRADER_ID'
  | 'EXEMPTION_NOT_OPS_VERIFIED'
  | 'MISSING_FARM_DEED_REF'
  | 'FARM_AREA_BELOW_2HA';

export interface LicenseGateInput {
  licenseType: 'CORPORATE_EXPORTER' | 'FARMER_EXPORTER_2HA_EXEMPT' | 'DOMESTIC_ROASTER';
  status: VerificationStatus;
  expiresAt: Date;
  paidCapitalEtbMinor: bigint;
  hasEctaCertifiedLab: boolean;
  ectaLabCertId: string | null;
  assignedQGraderId: string | null;
  exemptionVerifiedByOps: boolean;
  farmDeedRef: string | null;
  verifiedFarmAreaX100: number | null;
}

export type LicenseGateResult =
  | { allowed: true }
  | { allowed: false; reasons: LicenseFailureCode[] };

export function canPublishLot(
  license: LicenseGateInput,
  now: Date = new Date(),
): LicenseGateResult {
  const reasons: LicenseFailureCode[] = [];

  if (license.status !== 'VERIFIED') {
    reasons.push('LICENSE_NOT_VERIFIED');
  }
  if (license.expiresAt.getTime() <= now.getTime()) {
    reasons.push('LICENSE_EXPIRED');
  }

  if (license.licenseType === 'CORPORATE_EXPORTER') {
    if (license.paidCapitalEtbMinor < CORPORATE_MIN_CAPITAL_ETB_MINOR) {
      reasons.push('INSUFFICIENT_PAID_CAPITAL');
    }
    if (!license.hasEctaCertifiedLab) {
      reasons.push('MISSING_ECTA_LAB');
    }
    if (!license.ectaLabCertId || license.ectaLabCertId.trim().length < 3) {
      reasons.push('MISSING_LAB_CERT_ID');
    }
    if (!license.assignedQGraderId || license.assignedQGraderId.trim().length < 3) {
      reasons.push('MISSING_Q_GRADER_ID');
    }
  } else if (license.licenseType === 'FARMER_EXPORTER_2HA_EXEMPT') {
    if (!license.exemptionVerifiedByOps) {
      reasons.push('EXEMPTION_NOT_OPS_VERIFIED');
    }
    if (!license.farmDeedRef || license.farmDeedRef.trim().length < 3) {
      reasons.push('MISSING_FARM_DEED_REF');
    }
    if (
      license.verifiedFarmAreaX100 === null ||
      license.verifiedFarmAreaX100 < FARMER_EXEMPT_MIN_AREA_X100
    ) {
      reasons.push('FARM_AREA_BELOW_2HA');
    }
  } else {
    reasons.push('DOMESTIC_ROASTER_CANNOT_EXPORT');
  }

  if (reasons.length > 0) {
    return { allowed: false, reasons };
  }
  return { allowed: true };
}

export function assertCanPublishLot(
  license: LicenseGateInput,
  now: Date = new Date(),
): void {
  const res = canPublishLot(license, now);
  if (!res.allowed) {
    throw new AppError(
      'LICENSE_GATE_BLOCKED',
      422,
      'Directive 1106/2025 exporter compliance check failed',
      { reasons: res.reasons },
    );
  }
}
