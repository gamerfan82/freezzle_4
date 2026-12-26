/**
 * P6-VEHICLE-SPECS-03 — safe auto-fill for the New Listing Wizard.
 *
 * Only four backend-supported fields are auto-filled, and only from the exact
 * selected carSpecs record: gear, fuel, bodyType and cylinders. Unsupported,
 * placeholder, missing or ambiguous values are skipped. User-edited values are
 * preserved and never overwritten.
 */
import {
  VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS,
  VEHICLE_SPEC_WIZARD_FUEL_VALUES,
  VEHICLE_SPEC_WIZARD_GEAR_VALUES,
} from "./vehicleReferenceView";
import { LISTING_CYLINDERS_MAX_CODE_POINTS } from "./seller/vehicleFieldOptions";
import type {
  WizardSelectedRecord,
  WizardVehicleResolution,
  WizardVehicleSpecField,
} from "./wizardVehicleSelection";

export const WIZARD_AUTO_FILL_FIELDS = Object.freeze([
  "gear",
  "fuel",
  "bodyType",
  "cylinders",
] as const);

export type WizardAutoFillField = (typeof WIZARD_AUTO_FILL_FIELDS)[number];

export const WIZARD_AUTO_FILL_FIELD_LABELS: Readonly<Record<WizardAutoFillField, string>> =
  Object.freeze({
    gear: "گیربکس",
    fuel: "نوع سوخت",
    bodyType: "نوع بدنه",
    cylinders: "تعداد سیلندر",
  });

export type WizardAutoFillValues = Record<WizardAutoFillField, string>;

export type WizardAutoFillOwner = "empty" | "auto" | "manual";

export interface WizardAutoFillFieldTracking {
  readonly owner: WizardAutoFillOwner;
  readonly autoValue: string;
}

export type WizardAutoFillTracking = Readonly<
  Record<WizardAutoFillField, WizardAutoFillFieldTracking>
>;

export type WizardAutoFillSkipReason =
  | "not-selected"
  | "needs-generation"
  | "needs-variant"
  | "unavailable"
  | "ambiguous"
  | "unsupported"
  | "inactive-body-type";

export interface WizardAutoFillSkip {
  readonly field: WizardAutoFillField;
  readonly reason: WizardAutoFillSkipReason;
  readonly sourceValue?: string;
}

export interface WizardAutoFillPlan {
  /** Changes only when the exact source selection or usable source values change. */
  readonly key: string;
  readonly status: WizardVehicleResolution["status"];
  readonly values: Readonly<Record<WizardAutoFillField, string | null>>;
  readonly sourceValues: Readonly<Partial<Record<WizardAutoFillField, string>>>;
  readonly skipped: readonly WizardAutoFillSkip[];
}

export interface ReconcileWizardAutoFillInput {
  readonly plan: WizardAutoFillPlan;
  readonly values: WizardAutoFillValues;
  readonly tracking: WizardAutoFillTracking;
}

export interface ReconcileWizardAutoFillResult {
  readonly values: WizardAutoFillValues;
  readonly tracking: WizardAutoFillTracking;
  readonly changedFields: readonly WizardAutoFillField[];
  readonly trackingChanged: boolean;
}

export interface WizardVehicleInformationalRow {
  readonly field: WizardVehicleSpecField;
  readonly label: string;
  readonly value: string;
}

export interface WizardYearRangeWarning {
  readonly year: number;
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
  readonly message: string;
}

const ALLOWED_GEAR = new Set<string>(VEHICLE_SPEC_WIZARD_GEAR_VALUES);
const ALLOWED_FUEL = new Set<string>(VEHICLE_SPEC_WIZARD_FUEL_VALUES);
const ALLOWED_BODY_TYPES = new Set<string>(VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS);

const INFORMATIONAL_FIELDS: ReadonlyArray<{
  readonly field: WizardVehicleSpecField;
  readonly label: string;
}> = Object.freeze([
  { field: "engine", label: "حجم موتور" },
  { field: "hp", label: "قدرت موتور" },
  { field: "torque", label: "گشتاور" },
  { field: "drive", label: "سیستم رانش" },
  { field: "doors", label: "تعداد در" },
  { field: "seating", label: "ظرفیت سرنشین" },
  { field: "dimensions", label: "ابعاد" },
  { field: "wheelbase", label: "فاصله محوری" },
  { field: "weight", label: "وزن" },
  { field: "trunk", label: "حجم صندوق" },
  { field: "consumption", label: "مصرف ترکیبی" },
]);

function createEmptyTracking(): WizardAutoFillTracking {
  const tracking: Partial<Record<WizardAutoFillField, WizardAutoFillFieldTracking>> = {};
  for (const field of WIZARD_AUTO_FILL_FIELDS) {
    tracking[field] = { owner: "empty", autoValue: "" };
  }
  return tracking as WizardAutoFillTracking;
}

export const EMPTY_WIZARD_AUTO_FILL_TRACKING: WizardAutoFillTracking =
  Object.freeze(createEmptyTracking());

export function pickWizardAutoFillValues(source: {
  readonly gear: string;
  readonly fuel: string;
  readonly bodyType: string;
  readonly cylinders: string;
}): WizardAutoFillValues {
  return {
    gear: source.gear,
    fuel: source.fuel,
    bodyType: source.bodyType,
    cylinders: source.cylinders,
  };
}

/**
 * Fields with an existing non-empty value start as user-owned. Empty fields
 * start eligible for exact auto-fill.
 */
export function createWizardAutoFillTracking(
  values: Partial<WizardAutoFillValues> = {},
): WizardAutoFillTracking {
  const tracking: Partial<Record<WizardAutoFillField, WizardAutoFillFieldTracking>> = {};
  for (const field of WIZARD_AUTO_FILL_FIELDS) {
    const value = values[field] ?? "";
    tracking[field] = value.trim()
      ? { owner: "manual", autoValue: "" }
      : { owner: "empty", autoValue: "" };
  }
  return tracking as WizardAutoFillTracking;
}

export function markWizardAutoFillFieldManual(
  tracking: WizardAutoFillTracking,
  field: WizardAutoFillField,
): WizardAutoFillTracking {
  if (tracking[field].owner === "manual" && tracking[field].autoValue === "") return tracking;
  return {
    ...tracking,
    [field]: { owner: "manual", autoValue: "" },
  };
}

export function markWizardAutoFillFieldsManual(
  tracking: WizardAutoFillTracking,
  fields: readonly WizardAutoFillField[],
): WizardAutoFillTracking {
  let next = tracking;
  for (const field of fields) next = markWizardAutoFillFieldManual(next, field);
  return next;
}

function skipReasonForUnresolved(
  status: WizardVehicleResolution["status"],
): WizardAutoFillSkipReason {
  if (status === "needs_generation") return "needs-generation";
  if (status === "needs_variant") return "needs-variant";
  return "not-selected";
}

export function buildWizardAutoFillPlan(
  resolution: WizardVehicleResolution,
  activeBodyTypeSlugs: readonly string[],
): WizardAutoFillPlan {
  const values: Record<WizardAutoFillField, string | null> = {
    gear: null,
    fuel: null,
    bodyType: null,
    cylinders: null,
  };
  const sourceValues: Partial<Record<WizardAutoFillField, string>> = {};
  const skipped: WizardAutoFillSkip[] = [];

  if (resolution.status !== "resolved") {
    const reason = skipReasonForUnresolved(resolution.status);
    for (const field of WIZARD_AUTO_FILL_FIELDS) skipped.push({ field, reason });
    return {
      key: JSON.stringify([
        resolution.status,
        resolution.selectedRecord?.key ?? null,
        resolution.selectedVariant,
      ]),
      status: resolution.status,
      values,
      sourceValues,
      skipped,
    };
  }

  const activeBodyTypes = new Set(activeBodyTypeSlugs);
  const specs = resolution.availableSpecs;

  const sourceGear = typeof specs.gear === "string" ? specs.gear : null;
  const sourceFuel = typeof specs.fuel === "string" ? specs.fuel : null;
  const sourceBodyType = typeof specs.bodyType === "string" ? specs.bodyType : null;
  const sourceCylinders = typeof specs.cylinders === "string" ? specs.cylinders : null;

  if (sourceGear) sourceValues.gear = sourceGear;
  if (sourceFuel) sourceValues.fuel = sourceFuel;
  if (sourceBodyType) sourceValues.bodyType = sourceBodyType;
  if (sourceCylinders) sourceValues.cylinders = sourceCylinders;

  if (!sourceGear) {
    skipped.push({
      field: "gear",
      reason: resolution.ambiguousFields.includes("gear") ? "ambiguous" : "unavailable",
    });
  } else if (ALLOWED_GEAR.has(sourceGear)) {
    values.gear = sourceGear;
  } else {
    skipped.push({ field: "gear", reason: "unsupported", sourceValue: sourceGear });
  }

  if (!sourceFuel) {
    skipped.push({
      field: "fuel",
      reason: resolution.ambiguousFields.includes("fuel") ? "ambiguous" : "unavailable",
    });
  } else if (ALLOWED_FUEL.has(sourceFuel)) {
    values.fuel = sourceFuel;
  } else {
    skipped.push({ field: "fuel", reason: "unsupported", sourceValue: sourceFuel });
  }

  if (!sourceBodyType) {
    skipped.push({
      field: "bodyType",
      reason: resolution.ambiguousFields.includes("bodyType") ? "ambiguous" : "unavailable",
    });
  } else if (!ALLOWED_BODY_TYPES.has(sourceBodyType)) {
    skipped.push({ field: "bodyType", reason: "unsupported", sourceValue: sourceBodyType });
  } else if (!activeBodyTypes.has(sourceBodyType)) {
    skipped.push({
      field: "bodyType",
      reason: "inactive-body-type",
      sourceValue: sourceBodyType,
    });
  } else {
    values.bodyType = sourceBodyType;
  }

  if (!sourceCylinders) {
    skipped.push({
      field: "cylinders",
      reason: resolution.ambiguousFields.includes("cylinders") ? "ambiguous" : "unavailable",
    });
  } else if ([...sourceCylinders].length > LISTING_CYLINDERS_MAX_CODE_POINTS) {
    skipped.push({ field: "cylinders", reason: "unsupported", sourceValue: sourceCylinders });
  } else {
    values.cylinders = sourceCylinders;
  }

  return {
    key: JSON.stringify([
      resolution.status,
      resolution.selectedRecord?.key ?? null,
      resolution.selectedVariant,
      values.gear,
      values.fuel,
      values.bodyType,
      values.cylinders,
    ]),
    status: resolution.status,
    values,
    sourceValues,
    skipped,
  };
}

export function reconcileWizardAutoFill(
  input: ReconcileWizardAutoFillInput,
): ReconcileWizardAutoFillResult {
  const nextValues: WizardAutoFillValues = { ...input.values };
  const nextTracking: Record<WizardAutoFillField, WizardAutoFillFieldTracking> = {
    ...input.tracking,
  };
  const changedFields: WizardAutoFillField[] = [];
  let trackingChanged = false;

  for (const field of WIZARD_AUTO_FILL_FIELDS) {
    const current = input.values[field];
    const desired = input.plan.values[field];
    const state = input.tracking[field];
    let owner = state.owner;
    let autoValue = state.autoValue;

    // A form value changed outside the managed handler is user-owned.
    if (owner === "auto" && current !== autoValue) {
      owner = "manual";
      autoValue = "";
    } else if (owner === "empty" && current.trim() !== "") {
      owner = "manual";
      autoValue = "";
    }

    if (owner === "manual") {
      // Preserve the user value exactly, including an explicit empty value.
    } else if (owner === "auto") {
      if (desired !== null) {
        if (current !== desired) {
          nextValues[field] = desired;
          changedFields.push(field);
        }
        autoValue = desired;
      } else {
        // Clear only fields that are still auto-managed.
        if (current !== "") {
          nextValues[field] = "";
          changedFields.push(field);
        }
        owner = "empty";
        autoValue = "";
      }
    } else if (desired !== null) {
      nextValues[field] = desired;
      if (current !== desired) changedFields.push(field);
      owner = "auto";
      autoValue = desired;
    }

    nextTracking[field] = { owner, autoValue };
    if (owner !== state.owner || autoValue !== state.autoValue) trackingChanged = true;
  }

  const valuesChanged = changedFields.length > 0;
  return {
    values: valuesChanged ? nextValues : input.values,
    tracking: trackingChanged ? nextTracking : input.tracking,
    changedFields,
    trackingChanged,
  };
}

/** Non-empty manual values that differ from the exact resolved source value. */
export function getWizardAutoFillConflicts(
  plan: WizardAutoFillPlan,
  values: WizardAutoFillValues,
  tracking: WizardAutoFillTracking,
): WizardAutoFillField[] {
  const conflicts: WizardAutoFillField[] = [];
  for (const field of WIZARD_AUTO_FILL_FIELDS) {
    const desired = plan.values[field];
    if (desired === null) continue;
    const current = values[field];
    if (current.trim() === "" || current === desired) continue;
    const state = tracking[field];
    const isManualOwned =
      state.owner === "manual" ||
      state.owner === "empty" ||
      (state.owner === "auto" && current !== state.autoValue);
    if (isManualOwned) conflicts.push(field);
  }
  return conflicts;
}

/** Resolved fields intentionally left alone because their source is not usable. */
export function getWizardAutoFillUnavailableFields(
  plan: WizardAutoFillPlan,
): WizardAutoFillSkip[] {
  if (plan.status !== "resolved") return [];
  return plan.skipped.filter(
    (entry) =>
      entry.reason === "unavailable" ||
      entry.reason === "ambiguous" ||
      entry.reason === "unsupported" ||
      entry.reason === "inactive-body-type",
  );
}

export function getWizardVehicleInformationalRows(
  resolution: WizardVehicleResolution,
): WizardVehicleInformationalRow[] {
  if (resolution.status !== "resolved") return [];
  const rows: WizardVehicleInformationalRow[] = [];
  for (const { field, label } of INFORMATIONAL_FIELDS) {
    const value = resolution.availableSpecs[field];
    if (typeof value === "string" && value.trim() !== "") {
      rows.push({ field, label, value });
    }
  }
  return rows;
}

function parseYearInput(value: string): number | null {
  const normalized = value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .trim();
  if (!/^\d+$/.test(normalized)) return null;
  const year = Number(normalized);
  return Number.isSafeInteger(year) ? year : null;
}

function toPersianDigits(value: number): string {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)] ?? digit);
}

export function getWizardYearRangeWarning(
  record: WizardSelectedRecord | null,
  yearInput: string,
): WizardYearRangeWarning | null {
  if (!record) return null;
  const { yearFrom, yearTo } = record;
  if (yearFrom === null && yearTo === null) return null;
  const year = parseYearInput(yearInput);
  if (year === null) return null;
  const below = yearFrom !== null && year < yearFrom;
  const above = yearTo !== null && year > yearTo;
  if (!below && !above) return null;

  const range =
    yearFrom !== null && yearTo !== null
      ? `${toPersianDigits(yearFrom)} تا ${toPersianDigits(yearTo)}`
      : yearFrom !== null
        ? `${toPersianDigits(yearFrom)} به بعد`
        : `تا ${toPersianDigits(yearTo as number)}`;
  return {
    year,
    yearFrom,
    yearTo,
    message: `سال ساخت واردشده خارج از بازه نسل انتخاب‌شده است (${range}). نسل به‌صورت خودکار تغییر نمی‌کند.`,
  };
}
