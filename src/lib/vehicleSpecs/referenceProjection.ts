/**
 * Server-side projection from one matched technical reference record to the
 * minimal fields the public detail section displays.
 *
 * Only fields that are explicitly present and non-empty in the source record
 * are included. Placeholder markers such as "—" are treated as missing.
 */
import type { VehicleSpecReference } from "./reference";
import type {
  VehicleSpecReferenceField,
  VehicleSpecReferenceResult,
} from "../vehicleReferenceView";

const EMPTY_MARKERS = new Set(["", "—", "-", "–"]);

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

export function toVehicleSpecReferenceView(
  record: VehicleSpecReference,
): VehicleSpecReferenceResult {
  const fields: VehicleSpecReferenceField[] = [];

  addField(fields, "موتور", record.engine);
  addField(fields, "تعداد سیلندر", record.cylinders);
  addField(fields, "قدرت موتور", record.hp);
  addField(fields, "گشتاور", record.torque);
  addField(fields, "نوع سوخت", record.fuel);
  addField(fields, "گیربکس", record.gear);
  addField(fields, "سیستم رانش", record.drive);
  addField(fields, "تعداد درب", record.doors);
  addField(fields, "ظرفیت سرنشین", record.seating);
  addListField(fields, "تریم‌ها", record.trims);
  addField(fields, "ابعاد", record.dimensions);
  addField(fields, "فاصله محوری", record.wheelbase);
  addField(fields, "وزن", record.weight);
  addField(fields, "حجم صندوق", record.trunk);
  addField(fields, "مصرف ترکیبی", record.consumption);
  addListField(fields, "امکانات مرجع", record.features);

  if (fields.length === 0) return { status: "hidden" };
  return { status: "matched", fields };
}
