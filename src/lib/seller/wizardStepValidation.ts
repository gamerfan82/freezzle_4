/**
 * Phase 02 — required-field validation for the New Listing Wizard steps.
 *
 * Pure and deterministic: no React, storage, network or mutation. It covers
 * the wizard's own step rules and intentionally does NOT duplicate the server
 * contract (`wizardPreflight.ts` / `listingMapper.ts`) such as catalog UUIDs,
 * unsupported gear/fuel values or the slug blocker.
 */
import { looksLikeUuid } from "../catalogMapping";
import {
  LISTING_MIN_YEAR,
  LISTING_MAX_YEAR,
} from "./listingMapper";
import {
  LISTING_COLOR_MAX_CODE_POINTS,
  LISTING_DESCRIPTION_MAX_CODE_POINTS,
  LISTING_TITLE_MAX_CODE_POINTS,
  codePointLength,
} from "./wizardPreflight";

export const WIZARD_MIN_TITLE_CODE_POINTS = 5;

export type WizardStep = 1 | 2 | 3 | 4 | 5;

export type WizardValidationField =
  | "images"
  | "brand"
  | "model"
  | "year"
  | "condition"
  | "fuel"
  | "cylinders"
  | "regional"
  | "color"
  | "title"
  | "price"
  | "km"
  | "bodyCondition"
  | "city"
  | "description";

export type WizardValidationErrorCode = "REQUIRED" | "OUT_OF_RANGE" | "INVALID_NUMBER";

export interface WizardStepError {
  field: WizardValidationField;
  code: WizardValidationErrorCode;
  message: string;
}

/** The wizard form fields needed by step validation. */
export interface WizardStepValidationForm {
  images: readonly string[];
  brand: string;
  model: string;
  year: string;
  condition: string;
  fuel: string;
  cylinders: string;
  regional: string;
  color: string;
  title: string;
  priceCurrency: string;
  priceInput: string;
  km: string;
  bodyCondition: string;
  city: string;
  /** Selected catalog city UUID; a typed label alone is never valid. */
  cityId?: string | null;
  description: string;
}

/** Stable DOM ids used for error focus and `aria-describedby`. */
export const WIZARD_FIELD_IDS: Readonly<Record<WizardValidationField, string>> = Object.freeze({
  images: "wizard-images",
  brand: "wizard-brand",
  model: "wizard-model",
  year: "wizard-year",
  condition: "wizard-condition",
  fuel: "wizard-fuel",
  cylinders: "wizard-cylinders",
  regional: "wizard-regional",
  color: "wizard-color",
  title: "wizard-title",
  price: "wizard-price",
  km: "wizard-km",
  bodyCondition: "wizard-bodyCondition",
  city: "wizard-city",
  description: "wizard-description",
});

/** The mobile city picker is a separate control rendered alongside the desktop input. */
export const WIZARD_CITY_MOBILE_ID = "wizard-city-mobile";

export function wizardFieldErrorId(field: WizardValidationField): string {
  return `${WIZARD_FIELD_IDS[field]}-error`;
}

function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function isBlank(value: string | null | undefined): boolean {
  return (value ?? "").trim() === "";
}

function requiredError(field: WizardValidationField, message: string): WizardStepError {
  return { field, code: "REQUIRED", message };
}

function validateStep1(_form: WizardStepValidationForm): WizardStepError[] {
  // R2.3.1 — the server flow has no free-zone step. Geography is the catalog
  // province/city on step 4; legacy local records never gate the flow.
  return [];
}

function validateStep2(form: WizardStepValidationForm): WizardStepError[] {
  const errors: WizardStepError[] = [];
  if (!Array.isArray(form.images) || form.images.length < 1) {
    errors.push(requiredError("images", "حداقل یک تصویر انتخاب کنید."));
  }
  return errors;
}

function validateStep3(form: WizardStepValidationForm): WizardStepError[] {
  const errors: WizardStepError[] = [];

  if (isBlank(form.brand)) errors.push(requiredError("brand", "برند را وارد کنید."));
  if (isBlank(form.model)) errors.push(requiredError("model", "مدل را وارد کنید."));

  const year = normalizeDigits(form.year ?? "").trim();
  if (year === "") {
    errors.push(requiredError("year", "سال ساخت را وارد کنید."));
  } else if (!/^\d+$/.test(year)) {
    errors.push({ field: "year", code: "INVALID_NUMBER", message: "سال ساخت باید یک عدد صحیح باشد." });
  } else {
    const yearNumber = Number(year);
    if (yearNumber < LISTING_MIN_YEAR || yearNumber > LISTING_MAX_YEAR) {
      errors.push({
        field: "year",
        code: "OUT_OF_RANGE",
        message: "سال ساخت باید بین ۱۳۰۰ تا ۲۱۰۰ باشد.",
      });
    }
  }

  if (isBlank(form.condition)) {
    errors.push(requiredError("condition", "وضعیت خودرو را انتخاب کنید."));
  }
  if (isBlank(form.fuel)) errors.push(requiredError("fuel", "نوع سوخت را انتخاب کنید."));
  if (isBlank(form.cylinders)) {
    errors.push(requiredError("cylinders", "تعداد سیلندر را انتخاب کنید."));
  }
  if (isBlank(form.regional)) {
    errors.push(requiredError("regional", "استاندارد منطقه‌ای را انتخاب کنید."));
  }

  const color = (form.color ?? "").trim();
  if (color === "") {
    errors.push(requiredError("color", "رنگ بدنه را انتخاب کنید."));
  } else if (codePointLength(color) > LISTING_COLOR_MAX_CODE_POINTS) {
    errors.push({
      field: "color",
      code: "OUT_OF_RANGE",
      message: "رنگ بدنه حداکثر ۴۰ کاراکتر است.",
    });
  }

  return errors;
}

function validateStep4(form: WizardStepValidationForm): WizardStepError[] {
  const errors: WizardStepError[] = [];

  const title = (form.title ?? "").trim();
  const titleLength = codePointLength(title);
  if (title === "") {
    errors.push(requiredError("title", "عنوان آگهی را وارد کنید."));
  } else if (titleLength < WIZARD_MIN_TITLE_CODE_POINTS) {
    errors.push({
      field: "title",
      code: "OUT_OF_RANGE",
      message: "عنوان باید حداقل ۵ کاراکتر باشد",
    });
  } else if (titleLength > LISTING_TITLE_MAX_CODE_POINTS) {
    errors.push({
      field: "title",
      code: "OUT_OF_RANGE",
      message: "عنوان آگهی حداکثر ۱۴۰ کاراکتر است",
    });
  }

  if (
    form.priceCurrency !== "negotiable" &&
    isBlank(form.priceInput)
  ) {
    errors.push({
      field: "price",
      code: "REQUIRED",
      message: "قیمت را وارد کنید یا «توافقی» را انتخاب کنید.",
    });
  }

  if (isBlank(form.km)) errors.push(requiredError("km", "کارکرد را وارد کنید."));
  if (isBlank(form.bodyCondition)) {
    errors.push(requiredError("bodyCondition", "وضعیت بدنه را انتخاب کنید."));
  }
  if (isBlank(form.city) || !looksLikeUuid(form.cityId ?? "")) {
    errors.push(requiredError("city", "شهر را از فهرست انتخاب کنید."));
  }

  const description = (form.description ?? "").trim();
  if (description === "") {
    errors.push(requiredError("description", "توضیحات آگهی را وارد کنید."));
  } else if (codePointLength(description) > LISTING_DESCRIPTION_MAX_CODE_POINTS) {
    errors.push({
      field: "description",
      code: "OUT_OF_RANGE",
      message: "توضیحات آگهی حداکثر ۵۰۰۰ کاراکتر است",
    });
  }

  return errors;
}

/** Returns the field-keyed errors for one wizard step, in visual order. */
export function validateWizardStep(step: number, form: WizardStepValidationForm): WizardStepError[] {
  switch (step) {
    case 1:
      return validateStep1(form);
    case 2:
      return validateStep2(form);
    case 3:
      return validateStep3(form);
    case 4:
      return validateStep4(form);
    case 5:
    default:
      return [];
  }
}

export function isValidWizardStep(step: number, form: WizardStepValidationForm): boolean {
  return validateWizardStep(step, form).length === 0;
}

export interface WizardSaveValidation {
  ok: boolean;
  step: WizardStep | null;
  errors: WizardStepError[];
}

/**
 * Full check before a legacy local save or legacy edit save.
 * Returns the first invalid step so the wizard can send the seller there.
 */
export function validateWizardForSave(form: WizardStepValidationForm): WizardSaveValidation {
  for (const step of [1, 2, 3, 4] as const) {
    const errors = validateWizardStep(step, form);
    if (errors.length > 0) {
      return { ok: false, step, errors };
    }
  }
  return { ok: true, step: null, errors: [] };
}
