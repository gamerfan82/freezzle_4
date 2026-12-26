/**
 * P6-VEHICLE-SPECS-02 — exact wizard vehicle selection and safe resolution.
 *
 * Brand and base-model options come only from carSpecs. Generation and variant
 * selection are explicit; this module never selects the first variant or the
 * first trim automatically, never infers values, and never invents backend identifiers.
 */
import {
  getAllSpecBrands,
  getExactModelRecords,
  getModelsForBrand,
  type CarSpec,
  type CarSpecModelRecord,
  type EngineVariant,
} from "./carSpecs";
import { VEHICLE_SPEC_MAPPINGS } from "./vehicleSpecs/mapping";

export type WizardVehicleSpecField =
  | "engine"
  | "cylinders"
  | "hp"
  | "torque"
  | "fuel"
  | "gear"
  | "drive"
  | "doors"
  | "seating"
  | "bodyType"
  | "trims"
  | "cylinderOptions"
  | "engineOptions"
  | "dimensions"
  | "wheelbase"
  | "weight"
  | "trunk"
  | "consumption"
  | "features";

export const WIZARD_VEHICLE_SPEC_FIELDS: readonly WizardVehicleSpecField[] = Object.freeze([
  "engine",
  "cylinders",
  "hp",
  "torque",
  "fuel",
  "gear",
  "drive",
  "doors",
  "seating",
  "bodyType",
  "trims",
  "cylinderOptions",
  "engineOptions",
  "dimensions",
  "wheelbase",
  "weight",
  "trunk",
  "consumption",
  "features",
]);

export const WIZARD_VARIANT_DEPENDENT_FIELDS = Object.freeze([
  "engine",
  "cylinders",
  "hp",
  "torque",
  "fuel",
  "drive",
  "weight",
  "consumption",
] as const satisfies readonly WizardVehicleSpecField[]);

type VariantSpecField = (typeof WIZARD_VARIANT_DEPENDENT_FIELDS)[number];
const VARIANT_FIELD_SET = new Set<WizardVehicleSpecField>(WIZARD_VARIANT_DEPENDENT_FIELDS);

export type WizardVehicleSpecValues = {
  engine?: string;
  cylinders?: string;
  hp?: string;
  torque?: string;
  fuel?: string;
  gear?: string;
  drive?: string;
  doors?: string;
  seating?: string;
  bodyType?: string;
  trims?: string[];
  cylinderOptions?: string[];
  engineOptions?: string[];
  dimensions?: string;
  wheelbase?: string;
  weight?: string;
  trunk?: string;
  consumption?: string;
  features?: string[];
};

export type WizardVehicleSelectionState = {
  readonly brand: string;
  readonly baseModel: string;
  readonly generationKey: string | null;
  readonly variantMatch: string | null;
};

export const EMPTY_WIZARD_VEHICLE_SELECTION: WizardVehicleSelectionState = Object.freeze({
  brand: "",
  baseModel: "",
  generationKey: null,
  variantMatch: null,
});

export type WizardGenerationOption = {
  readonly key: string;
  readonly label: string;
  readonly modelKey: string;
  readonly generation: string | null;
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
};

export type WizardSelectedRecord = {
  readonly key: string;
  readonly modelKey: string;
  readonly generation: string | null;
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
};

export type WizardBackendAvailability =
  | { readonly status: "incomplete" }
  | { readonly status: "unmapped" }
  | {
      readonly status: "mapped";
      readonly categorySlug: string;
      readonly makeSlug: string;
      readonly modelSlug: string;
      readonly sourceKey: string;
    };

export type WizardVehicleResolutionStatus =
  | "empty"
  | "needs_generation"
  | "needs_variant"
  | "resolved";

export type WizardVehicleResolution = {
  readonly status: WizardVehicleResolutionStatus;
  readonly brand: string;
  readonly baseModel: string;
  readonly generationOptions: readonly WizardGenerationOption[];
  readonly selectedRecord: WizardSelectedRecord | null;
  readonly selectedTrim: string | null;
  readonly trimOptions: readonly string[];
  readonly variantOptions: readonly string[];
  readonly selectedVariant: string | null;
  readonly variantRequired: boolean;
  readonly availableSpecs: WizardVehicleSpecValues;
  readonly ambiguousFields: readonly WizardVehicleSpecField[];
  readonly unavailableFields: readonly WizardVehicleSpecField[];
  readonly backend: WizardBackendAvailability;
};

const EMPTY_VALUE_MARKERS = new Set(["", "—", "–", "-"]);

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (EMPTY_VALUE_MARKERS.has(text)) return null;
  return text;
}

function cleanList(values: readonly string[] | undefined): string[] | null {
  if (!Array.isArray(values)) return null;
  const result = values
    .map((value) => cleanText(value))
    .filter((value): value is string => value !== null);
  return result.length > 0 ? result : null;
}

function toGenerationOption(record: CarSpecModelRecord): WizardGenerationOption {
  const spec = record.spec;
  return {
    key: record.key,
    label: record.modelKey,
    modelKey: record.modelKey,
    generation: cleanText(spec.generation),
    yearFrom: typeof spec.yearFrom === "number" ? spec.yearFrom : null,
    yearTo: typeof spec.yearTo === "number" ? spec.yearTo : null,
  };
}

function toSelectedRecord(record: CarSpecModelRecord): WizardSelectedRecord {
  const spec = record.spec;
  return {
    key: record.key,
    modelKey: record.modelKey,
    generation: cleanText(spec.generation),
    yearFrom: typeof spec.yearFrom === "number" ? spec.yearFrom : null,
    yearTo: typeof spec.yearTo === "number" ? spec.yearTo : null,
  };
}

function approvedBackendForSourceKey(sourceKey: string): WizardBackendAvailability {
  const mapping = VEHICLE_SPEC_MAPPINGS.find(
    (entry) => entry.reviewStatus === "approved" && entry.sourceKey === sourceKey,
  );
  if (!mapping) return { status: "unmapped" };
  return {
    status: "mapped",
    categorySlug: mapping.categorySlug,
    makeSlug: mapping.makeSlug,
    modelSlug: mapping.modelSlug,
    sourceKey: mapping.sourceKey,
  };
}

function getBaseSpecValue(
  spec: CarSpec,
  field: WizardVehicleSpecField,
): string | string[] | null {
  switch (field) {
    case "engine":
      return cleanText(spec.engine);
    case "cylinders":
      return cleanText(spec.cylinders);
    case "hp":
      return cleanText(spec.hp);
    case "torque":
      return cleanText(spec.torque);
    case "fuel":
      return cleanText(spec.fuel);
    case "gear":
      return cleanText(spec.gear);
    case "drive":
      return cleanText(spec.drive);
    case "doors":
      return cleanText(spec.doors);
    case "seating":
      return cleanText(spec.seating);
    case "bodyType":
      return cleanText(spec.bodyType);
    case "trims":
      return cleanList(spec.trims);
    case "cylinderOptions":
      return cleanList(spec.cylinderOptions);
    case "engineOptions":
      return cleanList(spec.engineOptions);
    case "dimensions":
      return cleanText(spec.dimensions);
    case "wheelbase":
      return cleanText(spec.wheelbase);
    case "weight":
      return cleanText(spec.weight);
    case "trunk":
      return cleanText(spec.trunk);
    case "consumption":
      return cleanText(spec.consumption);
    case "features":
      return cleanList(spec.features);
  }
}

function getVariantSpecValue(
  variant: EngineVariant,
  field: VariantSpecField,
): string | null {
  switch (field) {
    case "engine":
      return cleanText(variant.engine);
    case "cylinders":
      return cleanText(variant.cylinders);
    case "hp":
      return cleanText(variant.hp);
    case "torque":
      return cleanText(variant.torque);
    case "fuel":
      return cleanText(variant.fuel);
    case "drive":
      return cleanText(variant.drive);
    case "weight":
      return cleanText(variant.weight);
    case "consumption":
      return cleanText(variant.consumption);
  }
}

function assignSpecValue(
  target: WizardVehicleSpecValues,
  field: WizardVehicleSpecField,
  value: string | string[],
): void {
  (target as Record<string, string | string[]>)[field] = value;
}

function variantDependentSignature(variant: EngineVariant): string {
  return WIZARD_VARIANT_DEPENDENT_FIELDS.map(
    (field) => getVariantSpecValue(variant, field) ?? "\u0000",
  ).join("\u0001");
}

/** True only when there are two or more variant rows with different explicit values. */
export function hasMaterialVariantDifferences(spec: CarSpec): boolean {
  const variants = spec.variants ?? [];
  if (variants.length < 2) return false;
  const firstSignature = variantDependentSignature(variants[0]!);
  return variants
    .slice(1)
    .some((variant) => variantDependentSignature(variant) !== firstSignature);
}

function resolveSpecs(
  spec: CarSpec,
  variant: EngineVariant | null,
): {
  availableSpecs: WizardVehicleSpecValues;
  ambiguousFields: WizardVehicleSpecField[];
  unavailableFields: WizardVehicleSpecField[];
} {
  const availableSpecs: WizardVehicleSpecValues = {};
  const ambiguousFields: WizardVehicleSpecField[] = [];
  const unavailableFields: WizardVehicleSpecField[] = [];

  for (const field of WIZARD_VEHICLE_SPEC_FIELDS) {
    const baseValue = getBaseSpecValue(spec, field);
    if (variant && VARIANT_FIELD_SET.has(field)) {
      const variantValue = getVariantSpecValue(variant, field as VariantSpecField);
      if (variantValue !== null) {
        assignSpecValue(availableSpecs, field, variantValue);
      } else if (baseValue !== null) {
        ambiguousFields.push(field);
      } else {
        unavailableFields.push(field);
      }
      continue;
    }
    if (baseValue !== null) {
      assignSpecValue(availableSpecs, field, baseValue);
    } else {
      unavailableFields.push(field);
    }
  }

  return { availableSpecs, ambiguousFields, unavailableFields };
}

function resolveNonVariantSpecs(spec: CarSpec): {
  availableSpecs: WizardVehicleSpecValues;
  ambiguousFields: WizardVehicleSpecField[];
  unavailableFields: WizardVehicleSpecField[];
} {
  const availableSpecs: WizardVehicleSpecValues = {};
  const ambiguousFields: WizardVehicleSpecField[] = [];
  const unavailableFields: WizardVehicleSpecField[] = [];

  for (const field of WIZARD_VEHICLE_SPEC_FIELDS) {
    if (VARIANT_FIELD_SET.has(field)) {
      ambiguousFields.push(field);
      continue;
    }
    const baseValue = getBaseSpecValue(spec, field);
    if (baseValue !== null) {
      assignSpecValue(availableSpecs, field, baseValue);
    } else {
      unavailableFields.push(field);
    }
  }

  return { availableSpecs, ambiguousFields, unavailableFields };
}

export function getWizardBrandOptions(): string[] {
  return getAllSpecBrands();
}

export function getWizardBaseModelOptions(brand: string): string[] {
  return getModelsForBrand(brand);
}

export function selectWizardBrand(
  previous: WizardVehicleSelectionState,
  brand: string,
): WizardVehicleSelectionState {
  if (previous.brand === brand) return previous;
  return { brand, baseModel: "", generationKey: null, variantMatch: null };
}

export function selectWizardModel(
  previous: WizardVehicleSelectionState,
  baseModel: string,
): WizardVehicleSelectionState {
  if (previous.baseModel === baseModel) return previous;
  return { ...previous, baseModel, generationKey: null, variantMatch: null };
}

export function selectWizardGeneration(
  previous: WizardVehicleSelectionState,
  generationKey: string | null,
): WizardVehicleSelectionState {
  const nextKey = generationKey || null;
  if (previous.generationKey === nextKey) return previous;
  return { ...previous, generationKey: nextKey, variantMatch: null };
}

export function selectWizardVariant(
  previous: WizardVehicleSelectionState,
  variantMatch: string | null,
): WizardVehicleSelectionState {
  const nextMatch = variantMatch || null;
  if (previous.variantMatch === nextMatch) return previous;
  return { ...previous, variantMatch: nextMatch };
}

export function resolveWizardVehicleSelection(
  selection: WizardVehicleSelectionState,
  selectedTrimInput?: string | null,
): WizardVehicleResolution {
  const { brand, baseModel } = selection;
  const selectedTrim = cleanText(selectedTrimInput);
  const records = brand && baseModel ? getExactModelRecords(brand, baseModel) : [];
  const generationOptions = records.map(toGenerationOption);

  if (!brand || !baseModel || records.length === 0) {
    return {
      status: "empty",
      brand,
      baseModel,
      generationOptions: [],
      selectedRecord: null,
      selectedTrim,
      trimOptions: [],
      variantOptions: [],
      selectedVariant: null,
      variantRequired: false,
      availableSpecs: {},
      ambiguousFields: [],
      unavailableFields: [...WIZARD_VEHICLE_SPEC_FIELDS],
      backend: brand && baseModel ? { status: "unmapped" } : { status: "incomplete" },
    };
  }

  let record: CarSpecModelRecord | null = null;
  if (records.length === 1) {
    record = records[0]!;
  } else if (selection.generationKey) {
    record = records.find((entry) => entry.key === selection.generationKey) ?? null;
  }

  if (!record) {
    const hasApprovedGeneration = records.some(
      (entry) => approvedBackendForSourceKey(entry.key).status === "mapped",
    );
    return {
      status: "needs_generation",
      brand,
      baseModel,
      generationOptions,
      selectedRecord: null,
      selectedTrim,
      trimOptions: [],
      variantOptions: [],
      selectedVariant: null,
      variantRequired: false,
      availableSpecs: {},
      ambiguousFields: [],
      unavailableFields: [...WIZARD_VEHICLE_SPEC_FIELDS],
      backend: hasApprovedGeneration ? { status: "incomplete" } : { status: "unmapped" },
    };
  }

  const spec = record.spec;
  const backend = approvedBackendForSourceKey(record.key);
  const trimOptions = cleanList(spec.trims) ?? [];
  const variantOptions = Array.from(
    new Set(
      (spec.variants ?? [])
        .map((variant) => variant.match)
        .filter((match): match is string => typeof match === "string" && match.length > 0),
    ),
  );
  const variantRequired = hasMaterialVariantDifferences(spec);
  const selectedVariantRow = selection.variantMatch
    ? (spec.variants ?? []).find((variant) => variant.match === selection.variantMatch) ?? null
    : null;

  if (variantRequired && !selectedVariantRow) {
    const nonVariant = resolveNonVariantSpecs(spec);
    return {
      status: "needs_variant",
      brand,
      baseModel,
      generationOptions,
      selectedRecord: toSelectedRecord(record),
      selectedTrim,
      trimOptions,
      variantOptions,
      selectedVariant: null,
      variantRequired,
      availableSpecs: nonVariant.availableSpecs,
      ambiguousFields: nonVariant.ambiguousFields,
      unavailableFields: nonVariant.unavailableFields,
      backend,
    };
  }

  const resolved = resolveSpecs(spec, selectedVariantRow);
  return {
    status: "resolved",
    brand,
    baseModel,
    generationOptions,
    selectedRecord: toSelectedRecord(record),
    selectedTrim,
    trimOptions,
    variantOptions,
    selectedVariant: selectedVariantRow?.match ?? null,
    variantRequired,
    availableSpecs: resolved.availableSpecs,
    ambiguousFields: resolved.ambiguousFields,
    unavailableFields: resolved.unavailableFields,
    backend,
  };
}
