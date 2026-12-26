/**
 * Allowed values for the listing-wizard suggestion projection.
 *
 * These constants mirror the client-safe create-form values in
 * `src/lib/vehicleReferenceView.ts`. The contract test in
 * `tests/vehicle-specs/backendContract.test.ts` checks that both stay in sync.
 */

export const VEHICLE_SPEC_FUEL_VALUES = Object.freeze([
  'بنزین',
  'دیزل',
  'هیبرید',
  'برقی',
] as const);

export const VEHICLE_SPEC_GEAR_VALUES = Object.freeze(['دستی', 'اتوماتیک'] as const);

export const VEHICLE_SPEC_BODY_TYPE_SLUGS = Object.freeze([
  'sedan',
  'hatchback',
  'suv',
  'crossover',
  'coupe',
  'convertible',
  'wagon',
  'mpv',
] as const);

/** Longest slug lengths accepted by the taxonomy schema (VarChar bounds). */
export const VEHICLE_SPEC_CATEGORY_SLUG_MAX_LENGTH = 60;
export const VEHICLE_SPEC_MAKE_SLUG_MAX_LENGTH = 60;
export const VEHICLE_SPEC_MODEL_SLUG_MAX_LENGTH = 80;

/** Strict catalog slug syntax, identical to the seller DTO slug rule. */
export const VEHICLE_SPEC_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
