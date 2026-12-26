import { ListingInputError } from '../marketplace.errors';

/** Exact keys accepted in `Listing.technicalSpecs`; anything else is rejected. */
export const TECHNICAL_SPEC_STRING_KEYS = [
  'engine',
  'cylinders',
  'hp',
  'torque',
  'fuelType',
  'transmission',
  'drive',
  'doors',
  'seating',
  'bodyType',
  'trim',
  'variant',
  'dimensions',
  'wheelbase',
  'weight',
  'trunkCapacity',
  'fuelConsumption',
  'generation',
] as const;

export type TechnicalSpecStringKey = (typeof TECHNICAL_SPEC_STRING_KEYS)[number];

export interface ListingTechnicalSpecs {
  engine?: string;
  cylinders?: string;
  hp?: string;
  torque?: string;
  fuelType?: string;
  transmission?: string;
  drive?: string;
  doors?: string;
  seating?: string;
  bodyType?: string;
  trim?: string;
  variant?: string;
  dimensions?: string;
  wheelbase?: string;
  weight?: string;
  trunkCapacity?: string;
  fuelConsumption?: string;
  generation?: string;
  features?: string[];
}

export const TECHNICAL_SPEC_STRING_MAX_CODE_POINTS = 80;
export const TECHNICAL_SPEC_FEATURES_MAX_ITEMS = 30;
export const TECHNICAL_SPEC_FEATURE_MAX_CODE_POINTS = 80;

const STRING_KEY_SET = new Set<string>(TECHNICAL_SPEC_STRING_KEYS);
const KNOWN_KEYS = new Set<string>([...TECHNICAL_SPEC_STRING_KEYS, 'features']);

function codePoints(value: string): number {
  return Array.from(value).length;
}

function invalid(message: string): never {
  throw new ListingInputError('TECHNICAL_SPECS_INVALID', message);
}

/**
 * Validates and normalizes the optional structured technical specification bag.
 *
 * The input is never accepted as arbitrary JSON: only the fixed key set is
 * allowed, every string field is trimmed and bounded, and `features` is a
 * bounded string array. Empty values are omitted; an empty bag normalizes to
 * `null`.
 */
export function normalizeTechnicalSpecs(value: unknown): ListingTechnicalSpecs | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    invalid('technicalSpecs must be an object');
  }

  const input = value as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!KNOWN_KEYS.has(key)) invalid(`Unknown technical specification field "${key}"`);
  }

  const result: ListingTechnicalSpecs = {};
  for (const key of TECHNICAL_SPEC_STRING_KEYS) {
    const raw = input[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') invalid(`technicalSpecs.${key} must be a string`);
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    if (codePoints(trimmed) > TECHNICAL_SPEC_STRING_MAX_CODE_POINTS) {
      invalid(
        `technicalSpecs.${key} must be at most ${TECHNICAL_SPEC_STRING_MAX_CODE_POINTS} characters`,
      );
    }
    result[key] = trimmed;
  }

  const rawFeatures = input.features;
  if (rawFeatures !== undefined && rawFeatures !== null) {
    if (!Array.isArray(rawFeatures)) invalid('technicalSpecs.features must be an array');
    if (rawFeatures.length > TECHNICAL_SPEC_FEATURES_MAX_ITEMS) {
      invalid(
        `technicalSpecs.features may have at most ${TECHNICAL_SPEC_FEATURES_MAX_ITEMS} items`,
      );
    }
    const features: string[] = [];
    for (const raw of rawFeatures) {
      if (typeof raw !== 'string') invalid('technicalSpecs.features items must be strings');
      const trimmed = raw.trim();
      if (trimmed === '') invalid('technicalSpecs.features items must not be blank');
      if (codePoints(trimmed) > TECHNICAL_SPEC_FEATURE_MAX_CODE_POINTS) {
        invalid(
          `technicalSpecs.features items must be at most ${TECHNICAL_SPEC_FEATURE_MAX_CODE_POINTS} characters`,
        );
      }
      if (!features.includes(trimmed)) features.push(trimmed);
    }
    if (features.length > 0) result.features = features;
  }

  return Object.keys(result).length > 0 ? result : null;
}

/** Serializes the validated bag into the JSON value stored on the listing. */
export function technicalSpecsToJson(specs: ListingTechnicalSpecs | null): Record<string, unknown> | null {
  return specs ? (specs as Record<string, unknown>) : null;
}
