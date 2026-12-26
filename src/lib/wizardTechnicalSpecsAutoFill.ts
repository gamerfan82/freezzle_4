/**
 * Optional technical-field auto-fill for the New Listing Wizard.
 *
 * Uses only the exact selected carSpecs record and explicitly selected
 * generation/variant. Values that are missing or ambiguous are skipped. A
 * manual value is never overwritten; auto-managed values clear when the exact
 * source selection no longer provides them.
 */
import type { WizardVehicleResolution } from "./wizardVehicleSelection";

export const WIZARD_TECHNICAL_AUTO_FILL_FIELDS = Object.freeze([
  "engine",
  "hp",
  "torque",
  "drive",
  "doors",
  "seating",
  "dimensions",
  "wheelbase",
  "weight",
  "trunk",
  "consumption",
  "generation",
] as const);

export type WizardTechnicalAutoFillField =
  (typeof WIZARD_TECHNICAL_AUTO_FILL_FIELDS)[number];

export type WizardTechnicalOwner = "empty" | "auto" | "manual";

export interface WizardTechnicalFieldTracking {
  readonly owner: WizardTechnicalOwner;
  readonly autoValue: string;
}

export type WizardTechnicalTracking = Readonly<
  Record<WizardTechnicalAutoFillField, WizardTechnicalFieldTracking>
>;

export interface WizardTechnicalPlan {
  readonly key: string;
  readonly status: WizardVehicleResolution["status"];
  readonly values: Readonly<Record<WizardTechnicalAutoFillField, string | null>>;
}

export interface WizardTechnicalReconcileResult {
  readonly values: Record<WizardTechnicalAutoFillField, string>;
  readonly tracking: WizardTechnicalTracking;
  readonly changedFields: readonly WizardTechnicalAutoFillField[];
  readonly trackingChanged: boolean;
}

function optionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "—" || trimmed === "-" || trimmed === "–"
    ? null
    : trimmed;
}

export function pickWizardTechnicalValues(source: {
  readonly engine: string;
  readonly hp: string;
  readonly torque: string;
  readonly drive: string;
  readonly doors: string;
  readonly seating: string;
  readonly dimensions: string;
  readonly wheelbase: string;
  readonly weight: string;
  readonly trunk: string;
  readonly consumption: string;
  readonly generation: string;
}): Record<WizardTechnicalAutoFillField, string> {
  const values = {} as Record<WizardTechnicalAutoFillField, string>;
  for (const field of WIZARD_TECHNICAL_AUTO_FILL_FIELDS) values[field] = source[field];
  return values;
}

export function createWizardTechnicalTracking(
  values: Partial<Record<WizardTechnicalAutoFillField, string>> = {},
): WizardTechnicalTracking {
  const tracking = {} as Record<WizardTechnicalAutoFillField, WizardTechnicalFieldTracking>;
  for (const field of WIZARD_TECHNICAL_AUTO_FILL_FIELDS) {
    const value = values[field] ?? "";
    tracking[field] = value.trim()
      ? { owner: "manual", autoValue: "" }
      : { owner: "empty", autoValue: "" };
  }
  return tracking as WizardTechnicalTracking;
}

export const EMPTY_WIZARD_TECHNICAL_TRACKING = Object.freeze(createWizardTechnicalTracking());

export function markWizardTechnicalFieldManual(
  tracking: WizardTechnicalTracking,
  field: WizardTechnicalAutoFillField,
): WizardTechnicalTracking {
  if (tracking[field].owner === "manual" && tracking[field].autoValue === "") return tracking;
  return { ...tracking, [field]: { owner: "manual", autoValue: "" } };
}

export function buildWizardTechnicalPlan(
  resolution: WizardVehicleResolution,
): WizardTechnicalPlan {
  const values = {} as Record<WizardTechnicalAutoFillField, string | null>;
  for (const field of WIZARD_TECHNICAL_AUTO_FILL_FIELDS) values[field] = null;

  if (resolution.status !== "resolved") {
    return {
      key: JSON.stringify([
        resolution.status,
        resolution.selectedRecord?.key ?? null,
        resolution.selectedVariant,
        null,
      ]),
      status: resolution.status,
      values,
    };
  }

  const specs = resolution.availableSpecs as Record<string, unknown>;
  for (const field of WIZARD_TECHNICAL_AUTO_FILL_FIELDS) {
    values[field] = optionalString(specs[field]);
  }
  values.generation = optionalString(resolution.selectedRecord?.generation) ?? values.generation;

  return {
    key: JSON.stringify([
      resolution.status,
      resolution.selectedRecord?.key ?? null,
      resolution.selectedVariant,
      WIZARD_TECHNICAL_AUTO_FILL_FIELDS.map((field) => values[field]),
    ]),
    status: resolution.status,
    values,
  };
}

export function reconcileWizardTechnicalAutoFill(input: {
  readonly plan: WizardTechnicalPlan;
  readonly values: Record<WizardTechnicalAutoFillField, string>;
  readonly tracking: WizardTechnicalTracking;
}): WizardTechnicalReconcileResult {
  const nextValues = { ...input.values };
  const nextTracking = { ...input.tracking } as Record<
    WizardTechnicalAutoFillField,
    WizardTechnicalFieldTracking
  >;
  const changedFields: WizardTechnicalAutoFillField[] = [];
  let trackingChanged = false;

  for (const field of WIZARD_TECHNICAL_AUTO_FILL_FIELDS) {
    const current = input.values[field];
    const desired = input.plan.values[field];
    const state = input.tracking[field];
    let owner = state.owner;
    let autoValue = state.autoValue;

    if (owner === "auto" && current !== autoValue) {
      owner = "manual";
      autoValue = "";
    } else if (owner === "empty" && current.trim() !== "") {
      owner = "manual";
      autoValue = "";
    }

    if (owner === "manual") {
      // Preserve the seller-entered value untouched.
    } else if (owner === "auto") {
      if (desired !== null) {
        if (current !== desired) {
          nextValues[field] = desired;
          changedFields.push(field);
        }
        autoValue = desired;
      } else {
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

  return {
    values: changedFields.length > 0 ? nextValues : input.values,
    tracking: trackingChanged ? nextTracking : input.tracking,
    changedFields,
    trackingChanged,
  };
}
