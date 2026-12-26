/**
 * Client-safe presentation types and copy for the public technical reference
 * section. This module must not import the technical dataset or the server
 * adapter.
 */
export interface VehicleSpecReferenceField {
  readonly label: string;
  readonly value: string;
}

export interface VehicleSpecReferenceView {
  readonly status: "matched";
  readonly fields: readonly VehicleSpecReferenceField[];
}

export type VehicleSpecReferenceResult =
  | VehicleSpecReferenceView
  | { readonly status: "hidden" };

export const VEHICLE_SPEC_REFERENCE_HEADING = "مشخصات فنی مرجع خودرو";

export const VEHICLE_SPEC_REFERENCE_NOTE =
  "این مقادیر از پایگاه داده مرجع فنی خودرو آمده‌اند؛ مشخصات ثبت‌شده توسط فروشنده یا تأییدشده برای همین خودرو نیستند و ممکن است با خودروی آگهی‌شده تفاوت داشته باشند.";

/** Client-safe values accepted by the active create form for reference suggestions. */
export const VEHICLE_SPEC_WIZARD_FUEL_VALUES = Object.freeze([
  "بنزین",
  "دیزل",
  "هیبرید",
  "برقی",
] as const);

export const VEHICLE_SPEC_WIZARD_GEAR_VALUES = Object.freeze([
  "دستی",
  "اتوماتیک",
] as const);

export const VEHICLE_SPEC_WIZARD_BODY_TYPE_SLUGS = Object.freeze([
  "sedan",
  "hatchback",
  "suv",
  "crossover",
  "coupe",
  "convertible",
  "wagon",
  "mpv",
] as const);

export interface VehicleSpecWizardFill {
  readonly fuel?: string;
  readonly gear?: string;
  readonly bodyType?: string;
}

export interface VehicleSpecWizardSuggestionView {
  readonly status: "matched";
  readonly fill: VehicleSpecWizardFill;
  readonly informational: readonly VehicleSpecReferenceField[];
}

export type VehicleSpecWizardSuggestionResult =
  | VehicleSpecWizardSuggestionView
  | { readonly status: "hidden" };

export const VEHICLE_SPEC_WIZARD_REQUEST_LABEL = "نمایش مشخصات فنی مرجع";
export const VEHICLE_SPEC_WIZARD_LOADING_LABEL = "در حال دریافت مشخصات مرجع...";
export const VEHICLE_SPEC_WIZARD_APPLY_LABEL = "درج در فیلدهای خالی";
export const VEHICLE_SPEC_WIZARD_PERSISTABLE_LABEL =
  "پیشنهادهای قابل درج در فیلدهای آگهی";
export const VEHICLE_SPEC_WIZARD_INFO_LABEL =
  "فقط اطلاعات مرجع — در آگهی ذخیره نمی‌شود";
export const VEHICLE_SPEC_WIZARD_DRAFT_LOCK_NOTE =
  "پس از ساخت پیش‌نویس در سرور، امکان درج پیشنهاد در این فرم وجود ندارد. تغییرات محتوا از صفحه آگهی در پنل انجام می‌شود.";
export const VEHICLE_SPEC_WIZARD_APPLIED_NOTE =
  "پیشنهادهای مرجع در فیلدهای خالی درج شدند.";
export const VEHICLE_SPEC_WIZARD_EMPTY_APPLY_NOTE =
  "فیلد خالی برای درج پیشنهاد وجود ندارد؛ مقادیر فعلی حفظ شدند.";

export const VEHICLE_SPEC_WIZARD_FILL_LABELS = Object.freeze({
  fuel: "نوع سوخت",
  gear: "گیربکس",
  bodyType: "نوع بدنه",
});
