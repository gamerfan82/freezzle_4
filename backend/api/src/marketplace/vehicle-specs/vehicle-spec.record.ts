/**
 * Minimal backend-owned reference record for the single approved mapping.
 *
 * This is a deliberate small copy of the Peugeot 2008 source entry, not the
 * frontend `carSpecs.ts` dataset. The contract test in
 * `tests/vehicle-specs/backendContract.test.ts` compares the projected values
 * with the frontend source and fails if either side changes independently.
 */

export interface VehicleSpecReferenceRecord {
  readonly engine: string;
  readonly cylinders: string;
  readonly hp: string;
  readonly torque: string;
  readonly fuel: string;
  readonly gear: string;
  readonly drive: string;
  readonly doors: string;
  readonly seating: string;
  readonly bodyType: string;
  readonly trims: readonly string[];
  readonly dimensions?: string;
  readonly wheelbase?: string;
  readonly weight?: string;
  readonly trunk?: string;
  readonly consumption?: string;
  readonly features?: readonly string[];
}

export const VEHICLE_SPEC_REFERENCE_RECORDS: Readonly<
  Record<string, VehicleSpecReferenceRecord>
> = Object.freeze({
  'پژو|۲۰۰۸': Object.freeze<VehicleSpecReferenceRecord>({
    engine: '۱.۲ لیتر توربو',
    cylinders: '۳',
    hp: '۱۳۰',
    torque: '۲۳۰',
    fuel: 'بنزین',
    gear: 'اتوماتیک',
    drive: 'جلو',
    doors: '۵',
    seating: '۵',
    bodyType: 'crossover',
    trims: Object.freeze(['Active', 'Allure', 'GT']),
    dimensions: '۴۳۰۰×۱۷۷۰×۱۵۵۰',
    wheelbase: '۲۶۰۵',
    weight: '۱۲۵۰',
    trunk: '۴۳۴',
    consumption: '۶.۰',
  }),
});

/** Exact source-key lookup; never fuzzy, never inferred. */
export function getVehicleSpecReferenceRecord(
  sourceKey: string,
): VehicleSpecReferenceRecord | null {
  return Object.prototype.hasOwnProperty.call(VEHICLE_SPEC_REFERENCE_RECORDS, sourceKey)
    ? (VEHICLE_SPEC_REFERENCE_RECORDS[sourceKey] as VehicleSpecReferenceRecord)
    : null;
}
