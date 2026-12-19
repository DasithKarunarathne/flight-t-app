import { readFileSync } from 'fs';
import { join } from 'path';

export interface Policy {
  version: string;
  currency: string;
  holdMinutes: number;
  holdExtensionMinutes: number;
  maxTravellersPerBooking: number;
  minConnectionMinutes: number;
  cancellationFeePerTraveller: Record<string, number>;
  changeFeePerTraveller: Record<string, number>;
  managerApprovalAbove: number;
  checkInOpensHoursBefore: number;
  checkInClosesMinutesBefore: number;
  freeBagsPerTraveller: number;
  extraBagFee: number;
  maxBagsPerTraveller: number;
}

/** Read on every use, so editing docs/policy.json changes the app without a restart. */
export function loadPolicy(): Policy {
  return JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'policy.json'), 'utf8')) as Policy;
}
