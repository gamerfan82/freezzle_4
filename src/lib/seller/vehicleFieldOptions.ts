/**
 * Shared option lists and limits for the three persisted vehicle fields
 * (R2.4.2). Strings are kept verbatim: Persian digits, manual entries and `—`
 * are stored as supplied, never converted to numbers or enums.
 */
export const LISTING_CYLINDERS_MAX_CODE_POINTS = 10;
export const LISTING_REGIONAL_MAX_CODE_POINTS = 30;
export const LISTING_BODY_CONDITION_MAX_CODE_POINTS = 30;

export const VEHICLE_CYLINDER_FALLBACK_OPTIONS: readonly string[] = Object.freeze([
  "۳",
  "۴",
  "۶",
  "۸",
  "۱۰",
  "۱۲",
  "—",
]);

export const VEHICLE_REGIONAL_OPTIONS: readonly string[] = Object.freeze([
  "خلیجی (GCC)",
  "آمریکایی",
  "اروپایی",
  "ژاپنی",
  "کره‌ای",
  "چینی",
  "سایر",
]);

export const VEHICLE_BODY_CONDITION_OPTIONS: readonly string[] = Object.freeze([
  "سالم و بدون رنگ",
  "صافکاری بدون رنگ",
  "یک لکه رنگ",
  "دو لکه رنگ",
  "چند لکه رنگ",
  "یک درب رنگ",
  "دو درب رنگ",
  "درب تعویضی",
  "کاپوت رنگ",
  "کاپوت تعویضی",
  "دوررنگ",
  "کامل رنگ",
  "تصادفی",
  "خط و خش جزئی",
]);

export const VEHICLE_FIELD_LABELS = Object.freeze({
  cylinders: "تعداد سیلندر",
  regional: "استاندارد منطقه‌ای",
  bodyCondition: "وضعیت بدنه",
});
