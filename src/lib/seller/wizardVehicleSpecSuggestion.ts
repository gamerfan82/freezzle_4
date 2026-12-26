/**
 * Client-safe state and apply helpers for wizard technical reference
 * suggestions.
 *
 * This module must not import the technical dataset or the server adapter.
 * Applying a suggestion only writes exact supported values into genuinely
 * empty form fields. Informational-only fields are not part of the fill type.
 */
import {
  VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS,
  VEHICLE_SPEC_WIZARD_FUEL_VALUES,
  VEHICLE_SPEC_WIZARD_GEAR_VALUES,
  type VehicleSpecWizardFill,
  type VehicleSpecWizardSuggestionResult,
  type VehicleSpecWizardSuggestionView,
} from "../vehicleReferenceView";

const FUEL_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_FUEL_VALUES);
const GEAR_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_GEAR_VALUES);
const BODY_TYPE_SLUGS = new Set<string>(VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS);

export type WizardSuggestionField = keyof VehicleSpecWizardFill;

export interface WizardSuggestionSelection {
  readonly categorySlug: string | null;
  readonly makeSlug: string | null;
  readonly modelSlug: string | null;
}

export function wizardSuggestionSelectionKey(
  selection: WizardSuggestionSelection,
): string | null {
  if (!selection.categorySlug || !selection.makeSlug || !selection.modelSlug) {
    return null;
  }
  return `${selection.categorySlug}\u0000${selection.makeSlug}\u0000${selection.modelSlug}`;
}

export interface WizardSuggestionState {
  readonly requestId: number;
  readonly selectionKey: string | null;
  readonly status: "idle" | "loading" | "matched" | "hidden";
  readonly result: VehicleSpecWizardSuggestionView | null;
}

export function resetWizardSuggestionForSelection(
  selectionKey: string | null,
  requestId: number,
): WizardSuggestionState {
  return { requestId, selectionKey, status: "idle", result: null };
}

export function beginWizardSuggestionRequest(
  selectionKey: string,
  requestId: number,
): WizardSuggestionState {
  return { requestId, selectionKey, status: "loading", result: null };
}

export function resolveWizardSuggestionRequest(
  state: WizardSuggestionState,
  requestId: number,
  selectionKey: string,
  result: VehicleSpecWizardSuggestionResult,
): WizardSuggestionState {
  if (
    state.status !== "loading" ||
    state.requestId !== requestId ||
    state.selectionKey !== selectionKey
  ) {
    return state;
  }
  if (result.status !== "matched") {
    return { ...state, status: "hidden", result: null };
  }
  return { ...state, status: "matched", result };
}

export interface VehicleSpecWizardApplyForm {
  fuel: string;
  gear: string;
  bodyType: string;
}

export interface ApplyWizardSuggestionOptions {
  readonly serverDraftExists: boolean;
  readonly activeBodyTypeSlugs: readonly string[];
}

export interface ApplyWizardSuggestionOutcome<T extends VehicleSpecWizardApplyForm> {
  readonly form: T;
  readonly applied: readonly WizardSuggestionField[];
}

function isEmptyField(value: string): boolean {
  return value.trim() === "";
}

export function applyVehicleSpecSuggestionToEmptyFields<
  T extends VehicleSpecWizardApplyForm,
>(
  form: T,
  fill: VehicleSpecWizardFill | null | undefined,
  options: ApplyWizardSuggestionOptions,
): ApplyWizardSuggestionOutcome<T> {
  if (!fill || options.serverDraftExists) return { form, applied: [] };

  const patch: Partial<VehicleSpecWizardApplyForm> = {};
  const applied: WizardSuggestionField[] = [];

  if (
    fill.fuel &&
    FUEL_VALUES.has(fill.fuel) &&
    isEmptyField(form.fuel)
  ) {
    patch.fuel = fill.fuel;
    applied.push("fuel");
  }

  if (
    fill.gear &&
    GEAR_VALUES.has(fill.gear) &&
    isEmptyField(form.gear)
  ) {
    patch.gear = fill.gear;
    applied.push("gear");
  }

  if (
    fill.bodyType &&
    BODY_TYPE_SLUGS.has(fill.bodyType) &&
    options.activeBodyTypeSlugs.includes(fill.bodyType) &&
    isEmptyField(form.bodyType)
  ) {
    patch.bodyType = fill.bodyType;
    applied.push("bodyType");
  }

  if (applied.length === 0) return { form, applied };
  return { form: { ...form, ...patch }, applied };
}
