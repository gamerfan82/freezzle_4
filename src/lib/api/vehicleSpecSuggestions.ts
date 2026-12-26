/**
 * Authenticated client for the backend listing-wizard vehicle-spec suggestion.
 *
 * Uses the shared `apiRequest` transport, so the in-memory access token is
 * attached as a Bearer header and recovery uses the existing refresh flow.
 * Tokens are never added to the URL or stored separately.
 *
 * Every failure (invalid payload, 400/401/403, transport error) resolves to
 * `{ status: "hidden" }`, so the wizard never shows internal backend errors.
 */
import { apiRequest } from "./client";
import {
  VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS,
  VEHICLE_SPEC_WIZARD_FUEL_VALUES,
  VEHICLE_SPEC_WIZARD_GEAR_VALUES,
  type VehicleSpecReferenceField,
  type VehicleSpecWizardFill,
  type VehicleSpecWizardSuggestionResult,
  type VehicleSpecWizardSuggestionView,
} from "../vehicleReferenceView";

export interface VehicleSpecSuggestionQuery {
  categorySlug: string;
  makeSlug: string;
  modelSlug: string;
}

export const VEHICLE_SPEC_SUGGESTION_PATH = "/seller/vehicle-spec-suggestion";

const FUEL_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_FUEL_VALUES);
const GEAR_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_GEAR_VALUES);
const BODY_TYPE_SLUGS = new Set<string>(VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS);

const HIDDEN: VehicleSpecWizardSuggestionResult = Object.freeze({ status: "hidden" as const });

/** Builds the path with URL-encoded exact slug query parameters. */
export function buildVehicleSpecSuggestionPath(input: VehicleSpecSuggestionQuery): string {
  const params = new URLSearchParams();
  params.set("categorySlug", input.categorySlug);
  params.set("makeSlug", input.makeSlug);
  params.set("modelSlug", input.modelSlug);
  return `${VEHICLE_SPEC_SUGGESTION_PATH}?${params.toString()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAllowedString(value: unknown, allowed: ReadonlySet<string>): value is string {
  return typeof value === "string" && allowed.has(value);
}

function parseFill(value: unknown): VehicleSpecWizardFill | null {
  if (!isRecord(value)) return null;

  const fill: { fuel?: string; gear?: string; bodyType?: string } = {};
  for (const key of Object.keys(value)) {
    if (key !== "fuel" && key !== "gear" && key !== "bodyType") return null;
  }

  if ("fuel" in value) {
    if (!isAllowedString(value.fuel, FUEL_VALUES)) return null;
    fill.fuel = value.fuel;
  }
  if ("gear" in value) {
    if (!isAllowedString(value.gear, GEAR_VALUES)) return null;
    fill.gear = value.gear;
  }
  if ("bodyType" in value) {
    if (!isAllowedString(value.bodyType, BODY_TYPE_SLUGS)) return null;
    fill.bodyType = value.bodyType;
  }

  return fill;
}

function parseInformational(value: unknown): VehicleSpecReferenceField[] | null {
  if (!Array.isArray(value)) return null;

  const fields: VehicleSpecReferenceField[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    if (typeof item.label !== "string" || typeof item.value !== "string") return null;
    fields.push({ label: item.label, value: item.value });
  }
  return fields;
}

/** Validates the backend payload at runtime and hides any unexpected shape. */
export function parseVehicleSpecSuggestionResponse(
  body: unknown,
): VehicleSpecWizardSuggestionResult {
  if (!isRecord(body)) return HIDDEN;

  if (body.status === "hidden") return HIDDEN;
  if (body.status !== "matched") return HIDDEN;

  const fill = parseFill(body.fill);
  const informational = parseInformational(body.informational);
  if (!fill || !informational) return HIDDEN;
  if (Object.keys(fill).length === 0 && informational.length === 0) return HIDDEN;

  const view: VehicleSpecWizardSuggestionView = {
    status: "matched",
    fill,
    informational,
  };
  return view;
}

/**
 * `GET /seller/vehicle-spec-suggestion` for the authenticated USER.
 *
 * Any API error or malformed response becomes `{ status: "hidden" }`.
 */
export async function fetchVehicleSpecSuggestion(
  input: VehicleSpecSuggestionQuery,
): Promise<VehicleSpecWizardSuggestionResult> {
  try {
    const body = await apiRequest<unknown>(buildVehicleSpecSuggestionPath(input));
    return parseVehicleSpecSuggestionResponse(body);
  } catch {
    return HIDDEN;
  }
}
