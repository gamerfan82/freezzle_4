/**
 * Reviewed mapping registry between active marketplace taxonomy slugs and
 * technical-reference source keys.
 *
 * A mapping is not active until its reviewStatus is "approved". The owner
 * approved the Peugeot 2008 reference mapping in Phase 04.2. This approval is
 * for reference data only; it does not verify any specific advertised vehicle.
 */
export type VehicleSpecReviewStatus = "unreviewed" | "approved";

export interface VehicleSpecMapping {
  readonly categorySlug: string;
  readonly makeSlug: string;
  readonly modelSlug: string;
  readonly sourceKey: string;
  readonly reviewStatus: VehicleSpecReviewStatus;
  readonly note?: string;
}

export const VEHICLE_SPEC_MAPPINGS: readonly VehicleSpecMapping[] = Object.freeze([
  Object.freeze<VehicleSpecMapping>({
    categorySlug: "passenger-car",
    makeSlug: "peugeot",
    modelSlug: "2008",
    sourceKey: "پژو|۲۰۰۸",
    reviewStatus: "approved",
    note: "Owner-approved Phase 04.2 mapping for marketplace model Peugeot 2008. Reference data only; not verified for a specific vehicle.",
  }),
]);
