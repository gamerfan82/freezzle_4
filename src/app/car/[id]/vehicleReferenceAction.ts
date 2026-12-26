"use server";

/**
 * Server action boundary for the public `/car/[id]` technical reference.
 *
 * The client sends only the listing's backend taxonomy slugs. The adapter is
 * called on the server, and the client receives only the minimal display
 * fields or a hidden result. Internal mapping keys and errors never leave the
 * server.
 */
import { lookupVehicleSpecReference } from "@/lib/vehicleSpecs/reference";
import { toVehicleSpecReferenceView } from "@/lib/vehicleSpecs/referenceProjection";
import type { VehicleSpecReferenceResult } from "@/lib/vehicleReferenceView";

export async function loadVehicleSpecReferenceView(input: {
  categorySlug: string;
  makeSlug: string;
  modelSlug: string;
}): Promise<VehicleSpecReferenceResult> {
  if (
    !input ||
    typeof input.categorySlug !== "string" ||
    typeof input.makeSlug !== "string" ||
    typeof input.modelSlug !== "string"
  ) {
    return { status: "hidden" };
  }

  const result = lookupVehicleSpecReference({
    categorySlug: input.categorySlug,
    makeSlug: input.makeSlug,
    modelSlug: input.modelSlug,
  });

  if (result.status !== "matched") return { status: "hidden" };
  return toVehicleSpecReferenceView(result.record);
}
