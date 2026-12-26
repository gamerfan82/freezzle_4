/**
 * Backend-owned approved mapping registry for the listing-wizard technical
 * reference suggestion.
 *
 * Only exact slug triples with an approved review status are active. The
 * owner-approved Phase 04.2 mapping for Peugeot 2008 is the only entry; do
 * not add another mapping without an explicit review.
 */

export type VehicleSpecReviewStatus = 'unreviewed' | 'approved';

export interface VehicleSpecMapping {
  readonly categorySlug: string;
  readonly makeSlug: string;
  readonly modelSlug: string;
  readonly sourceKey: string;
  readonly reviewStatus: VehicleSpecReviewStatus;
  readonly note?: string;
}

export interface VehicleSpecLookupInput {
  readonly categorySlug: string;
  readonly makeSlug: string;
  readonly modelSlug: string;
}

export const VEHICLE_SPEC_MAPPINGS: readonly VehicleSpecMapping[] = Object.freeze([
  Object.freeze<VehicleSpecMapping>({
    categorySlug: 'passenger-car',
    makeSlug: 'peugeot',
    modelSlug: '2008',
    sourceKey: 'پژو|۲۰۰۸',
    reviewStatus: 'approved',
    note: 'Owner-approved Phase 04.2 mapping for marketplace model Peugeot 2008. Reference data only; not verified for a specific vehicle.',
  }),
]);

/** Exact equality on all three slugs; no trimming, casing or fuzzy matching. */
export function findVehicleSpecMapping(
  input: VehicleSpecLookupInput,
  mappings: readonly VehicleSpecMapping[] = VEHICLE_SPEC_MAPPINGS,
): VehicleSpecMapping | undefined {
  return mappings.find(
    (mapping) =>
      mapping.categorySlug === input.categorySlug &&
      mapping.makeSlug === input.makeSlug &&
      mapping.modelSlug === input.modelSlug,
  );
}
