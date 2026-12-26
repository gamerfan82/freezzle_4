/**
 * Server-only, read-only technical reference adapter.
 *
 * This module never writes to storage, never uses fuzzy matching, never infers
 * values, and never uses a year to choose a generation. It returns only a
 * cloned record for a reviewed exact mapping.
 */
import {
  getCarSpecByExactKey,
  type CarSpec,
  type EngineVariant,
} from "../carSpecs";
import {
  VEHICLE_SPEC_MAPPINGS,
  type VehicleSpecMapping,
} from "./mapping";

export interface VehicleSpecLookupInput {
  readonly categorySlug: string;
  readonly makeSlug: string;
  readonly modelSlug: string;
}

export interface VehicleSpecVariantReference {
  readonly match: string;
  readonly cylinders: string;
  readonly engine: string;
  readonly hp?: string;
  readonly torque?: string;
  readonly fuel?: string;
  readonly weight?: string;
  readonly consumption?: string;
  readonly drive?: string;
}

export interface VehicleSpecReference {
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
  readonly cylinderOptions?: readonly string[];
  readonly engineOptions?: readonly string[];
  readonly variants?: readonly VehicleSpecVariantReference[];
  readonly dimensions?: string;
  readonly wheelbase?: string;
  readonly weight?: string;
  readonly trunk?: string;
  readonly consumption?: string;
  readonly features?: readonly string[];
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly generation?: string;
}

export type VehicleSpecLookupResult =
  | {
      readonly status: "matched";
      readonly mapping: VehicleSpecMapping;
      readonly record: VehicleSpecReference;
    }
  | { readonly status: "none" }
  | { readonly status: "needs_review"; readonly mapping: VehicleSpecMapping }
  | {
      readonly status: "error";
      readonly code: "SOURCE_RECORD_MISSING";
      readonly mapping: VehicleSpecMapping;
    };

const NONE_RESULT: VehicleSpecLookupResult = Object.freeze({ status: "none" as const });

function cloneMapping(mapping: VehicleSpecMapping): VehicleSpecMapping {
  return Object.freeze({ ...mapping });
}

function cloneVariant(variant: EngineVariant): VehicleSpecVariantReference {
  return Object.freeze({ ...variant });
}

function cloneReference(spec: CarSpec): VehicleSpecReference {
  const record: VehicleSpecReference = {
    engine: spec.engine,
    cylinders: spec.cylinders,
    hp: spec.hp,
    torque: spec.torque,
    fuel: spec.fuel,
    gear: spec.gear,
    drive: spec.drive,
    doors: spec.doors,
    seating: spec.seating,
    bodyType: spec.bodyType,
    trims: Object.freeze([...spec.trims]),
    ...(spec.cylinderOptions
      ? { cylinderOptions: Object.freeze([...spec.cylinderOptions]) }
      : {}),
    ...(spec.engineOptions
      ? { engineOptions: Object.freeze([...spec.engineOptions]) }
      : {}),
    ...(spec.variants
      ? { variants: Object.freeze(spec.variants.map(cloneVariant)) }
      : {}),
    ...(spec.dimensions !== undefined ? { dimensions: spec.dimensions } : {}),
    ...(spec.wheelbase !== undefined ? { wheelbase: spec.wheelbase } : {}),
    ...(spec.weight !== undefined ? { weight: spec.weight } : {}),
    ...(spec.trunk !== undefined ? { trunk: spec.trunk } : {}),
    ...(spec.consumption !== undefined ? { consumption: spec.consumption } : {}),
    ...(spec.features ? { features: Object.freeze([...spec.features]) } : {}),
    ...(spec.yearFrom !== undefined ? { yearFrom: spec.yearFrom } : {}),
    ...(spec.yearTo !== undefined ? { yearTo: spec.yearTo } : {}),
    ...(spec.generation !== undefined ? { generation: spec.generation } : {}),
  };
  return Object.freeze(record);
}

function findMapping(
  input: VehicleSpecLookupInput,
  mappings: readonly VehicleSpecMapping[],
): VehicleSpecMapping | undefined {
  return mappings.find(
    (mapping) =>
      mapping.categorySlug === input.categorySlug &&
      mapping.makeSlug === input.makeSlug &&
      mapping.modelSlug === input.modelSlug,
  );
}

export function lookupVehicleSpecReferenceFromRegistry(
  input: VehicleSpecLookupInput,
  mappings: readonly VehicleSpecMapping[],
): VehicleSpecLookupResult {
  const mapping = findMapping(input, mappings);
  if (!mapping) return NONE_RESULT;

  const mappingCopy = cloneMapping(mapping);
  if (mapping.reviewStatus !== "approved") {
    return Object.freeze({ status: "needs_review" as const, mapping: mappingCopy });
  }

  const spec = getCarSpecByExactKey(mapping.sourceKey);
  if (!spec) {
    console.error(
      `[vehicleSpecs] Reviewed mapping points to a missing source key: ${mapping.sourceKey}`,
    );
    return Object.freeze({
      status: "error" as const,
      code: "SOURCE_RECORD_MISSING" as const,
      mapping: mappingCopy,
    });
  }

  return Object.freeze({
    status: "matched" as const,
    mapping: mappingCopy,
    record: cloneReference(spec),
  });
}

export function lookupVehicleSpecReference(
  input: VehicleSpecLookupInput,
): VehicleSpecLookupResult {
  return lookupVehicleSpecReferenceFromRegistry(input, VEHICLE_SPEC_MAPPINGS);
}
