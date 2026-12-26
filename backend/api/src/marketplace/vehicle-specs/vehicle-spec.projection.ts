/**
 * Projection from one matched reference record to the minimal data the listing
 * wizard may show.
 *
 * Only exact values accepted by the active create form are persistable.
 * Body type is included only when the caller verified that the exact record
 * slug is active for the requested category. Every other present field is
 * informational only. Missing values and placeholders are omitted. No source
 * key, generation, year or variant data is projected.
 */
import {
  VEHICLE_SPEC_BODY_TYPE_SLUGS,
  VEHICLE_SPEC_FUEL_VALUES,
  VEHICLE_SPEC_GEAR_VALUES,
} from './vehicle-spec.constants';
import type { VehicleSpecReferenceRecord } from './vehicle-spec.record';

const EMPTY_MARKERS = new Set(['', '—', '-', '–']);
const FUEL_VALUES = new Set<string>(VEHICLE_SPEC_FUEL_VALUES);
const GEAR_VALUES = new Set<string>(VEHICLE_SPEC_GEAR_VALUES);
const BODY_TYPE_SLUGS = new Set<string>(VEHICLE_SPEC_BODY_TYPE_SLUGS);

export interface VehicleSpecSuggestionFill {
  readonly fuel?: string;
  readonly gear?: string;
  readonly bodyType?: string;
}

export interface VehicleSpecSuggestionField {
  readonly label: string;
  readonly value: string;
}

export type VehicleSpecSuggestionResponse =
  | {
      readonly status: 'matched';
      readonly fill: VehicleSpecSuggestionFill;
      readonly informational: VehicleSpecSuggestionField[];
    }
  | { readonly status: 'hidden' };

export interface VehicleSpecProjectionOptions {
  /**
   * The exact record body-type slug verified as an active body type for the
   * requested category, or `null` when that verification failed.
   */
  readonly activeBodyTypeSlug: string | null;
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '' || EMPTY_MARKERS.has(trimmed)) return null;
  return trimmed;
}

function addField(
  fields: VehicleSpecSuggestionField[],
  label: string,
  value: string | undefined,
): void {
  const cleaned = clean(value);
  if (cleaned) fields.push({ label, value: cleaned });
}

function addListField(
  fields: VehicleSpecSuggestionField[],
  label: string,
  values: readonly string[] | undefined,
): void {
  if (!values || values.length === 0) return;
  const cleaned = values
    .map((value) => clean(value))
    .filter((value): value is string => value !== null);
  if (cleaned.length > 0) fields.push({ label, value: cleaned.join('، ') });
}

/**
 * `record` body type is kept only when the exact slug is allowlisted and the
 * service verified it as an active body type for the category.
 */
export function toVehicleSpecSuggestion(
  record: VehicleSpecReferenceRecord,
  options: VehicleSpecProjectionOptions,
): VehicleSpecSuggestionResponse {
  const bodyTypeAllowed =
    record.bodyType !== undefined &&
    BODY_TYPE_SLUGS.has(record.bodyType) &&
    options.activeBodyTypeSlug !== null &&
    record.bodyType === options.activeBodyTypeSlug;

  const fill: VehicleSpecSuggestionFill = {
    ...(FUEL_VALUES.has(record.fuel) ? { fuel: record.fuel } : {}),
    ...(GEAR_VALUES.has(record.gear) ? { gear: record.gear } : {}),
    ...(bodyTypeAllowed ? { bodyType: record.bodyType } : {}),
  };

  const informational: VehicleSpecSuggestionField[] = [];
  addField(informational, 'موتور', record.engine);
  addField(informational, 'تعداد سیلندر', record.cylinders);
  addField(informational, 'قدرت موتور', record.hp);
  addField(informational, 'گشتاور', record.torque);
  addField(informational, 'سیستم رانش', record.drive);
  addField(informational, 'تعداد درب', record.doors);
  addField(informational, 'ظرفیت سرنشین', record.seating);
  addListField(informational, 'تریم‌ها', record.trims);
  addField(informational, 'ابعاد', record.dimensions);
  addField(informational, 'فاصله محوری', record.wheelbase);
  addField(informational, 'وزن', record.weight);
  addField(informational, 'حجم صندوق', record.trunk);
  addField(informational, 'مصرف ترکیبی', record.consumption);
  addListField(informational, 'امکانات مرجع', record.features);

  if (Object.keys(fill).length === 0 && informational.length === 0) {
    return { status: 'hidden' };
  }

  return { status: 'matched', fill, informational };
}
