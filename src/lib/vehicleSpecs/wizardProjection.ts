/**
 * Server-side projection from one matched technical reference record to the
 * minimal data the listing wizard may show.
 *
 * Only exact values accepted by the active create form are persistable. Every
 * other present field is informational only. Missing values and placeholders
 * are omitted. No generation, year, variant or inference data is returned.
 */
import type { VehicleSpecReference } from "./reference";
import {
  VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS,
  VEHICLE_SPEC_WIZARD_FUEL_VALUES,
  VEHICLE_SPEC_WIZARD_GEAR_VALUES,
  type VehicleSpecReferenceField,
  type VehicleSpecWizardFill,
  type VehicleSpecWizardSuggestionResult,
} from "../vehicleReferenceView";

const EMPTY_MARKERS = new Set(["", "—", "-", "–"]);
const FUEL_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_FUEL_VALUES);
const GEAR_VALUES = new Set<string>(VEHICLE_SPEC_WIZARD_GEAR_VALUES);
const BODY_TYPE_SLUGS = new Set<string>(VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS);

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "" || EMPTY_MARKERS.has(trimmed)) return null;
  return trimmed;
}

function addField(
  fields: VehicleSpecReferenceField[],
  label: string,
  value: string | undefined,
): void {
  const cleaned = clean(value);
  if (cleaned) fields.push({ label, value: cleaned });
}

function addListField(
  fields: VehicleSpecReferenceField[],
  label: string,
  values: readonly string[] | undefined,
): void {
  if (!values || values.length === 0) return;
  const cleaned = values
    .map((value) => clean(value))
    .filter((value): value is string => value !== null);
  if (cleaned.length > 0) fields.push({ label, value: cleaned.join("، ") });
}

export function toVehicleSpecWizardSuggestion(
  record: VehicleSpecReference,
): VehicleSpecWizardSuggestionResult {
  const fill: VehicleSpecWizardFill = {
    ...(FUEL_VALUES.has(record.fuel) ? { fuel: record.fuel } : {}),
    ...(GEAR_VALUES.has(record.gear) ? { gear: record.gear } : {}),
    ...(BODY_TYPE_SLUGS.has(record.bodyType) ? { bodyType: record.bodyType } : {}),
  };

  const informational: VehicleSpecReferenceField[] = [];
  addField(informational, "موتور", record.engine);
  addField(informational, "تعداد سیلندر", record.cylinders);
  addField(informational, "قدرت موتور", record.hp);
  addField(informational, "گشتاور", record.torque);
  addField(informational, "سیستم رانش", record.drive);
  addField(informational, "تعداد درب", record.doors);
  addField(informational, "ظرفیت سرنشین", record.seating);
  addListField(informational, "تریم‌ها", record.trims);
  addField(informational, "ابعاد", record.dimensions);
  addField(informational, "فاصله محوری", record.wheelbase);
  addField(informational, "وزن", record.weight);
  addField(informational, "حجم صندوق", record.trunk);
  addField(informational, "مصرف ترکیبی", record.consumption);
  addListField(informational, "امکانات مرجع", record.features);

  if (Object.keys(fill).length === 0 && informational.length === 0) {
    return { status: "hidden" };
  }

  return { status: "matched", fill, informational };
}
