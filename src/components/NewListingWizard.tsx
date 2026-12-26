"use client";

import { useState, useCallback, useRef, useMemo, useEffect, Suspense } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FREE_SILVER_LIMIT, type MyListing } from "@/lib/panelStore";
import AuthModal, {
  getStoredPhone,
  getStoredDealer,
  updateDealerSubscription,
  isFreeZoneCoreCity,
  resolveDealerLocation,
} from "@/components/AuthModal";
import {
  canDealerPostListing,
  hasUpgradeCredit,
  consumeUpgradeCredit,
  DEALER_PLANS,
  isOnTrial,
  isSubscriptionActive,
  daysLeft,
  TRIAL_DAYS,
  TRIAL_FEATURED_CREDITS,
  TRIAL_VIP_CREDITS,
  TRIAL_LISTING_DURATION_DAYS,
  formatToman,
  getDealerPlan,
} from "@/lib/dealerPlans";
import { getCylinderOptions, getEngineOptions } from "@/lib/carSpecs";
import {
  FREE_ZONES,
  WIZARD_ZONE_CITY_OPTIONS,
  normalizeCitySearchText as normalizeFa,
  type CityResolutionReason,
} from "@/lib/cityZones";
import {
  EMPTY_WIZARD_VEHICLE_SELECTION,
  getWizardBaseModelOptions,
  getWizardBrandOptions,
  resolveWizardVehicleSelection,
  selectWizardBrand,
  selectWizardGeneration,
  selectWizardModel,
  selectWizardVariant,
  type WizardVehicleSelectionState,
} from "@/lib/wizardVehicleSelection";
import {
  WIZARD_AUTO_FILL_FIELD_LABELS,
  buildWizardAutoFillPlan,
  createWizardAutoFillTracking,
  getWizardAutoFillConflicts,
  getWizardAutoFillUnavailableFields,
  getWizardYearRangeWarning,
  markWizardAutoFillFieldManual,
  markWizardAutoFillFieldsManual,
  pickWizardAutoFillValues,
  reconcileWizardAutoFill,
  type WizardAutoFillField,
  type WizardAutoFillTracking,
} from "@/lib/wizardVehicleAutoFill";
import { VEHICLE_BODY_CONDITION_OPTIONS, VEHICLE_REGIONAL_OPTIONS } from "@/lib/seller/vehicleFieldOptions";
import CatalogPickerStatus, { LegacyCatalogHint } from "@/components/CatalogPickerStatus";
import { useWizardCatalog } from "@/lib/useWizardCatalog";
import { pickCatalogOptions } from "@/lib/catalogSelection";
import {
  buildWizardTechnicalPlan,
  createWizardTechnicalTracking,
  markWizardTechnicalFieldManual,
  pickWizardTechnicalValues,
  reconcileWizardTechnicalAutoFill,
  type WizardTechnicalAutoFillField,
  type WizardTechnicalTracking,
} from "@/lib/wizardTechnicalSpecsAutoFill";
import { BODY_TYPE_OPTIONS } from "@/lib/bodyTypes";
import ConditionSelector from "@/components/ConditionSelector";
import SellerImageUploadField from "@/components/seller/SellerImageUploadField";
import SellerPreflightPanel from "@/components/SellerPreflightPanel";
import SellerServerSubmitPanel from "@/components/SellerServerSubmitPanel";
import { useSession } from "@/components/SessionProvider";
import {
  isImageSelectionLocked,
  localImageRecoveryState,
  resolveSellerFlow,
  resolveSellerSessionState,
  sellerListingDetailPath,
  sellerSessionAllowsServerActions,
  withSellerDraftImageCount,
  type SellerDraftWorkflowRecord,
} from "@/lib/seller/draftWorkflow";
import {
  clearDraftWorkflow,
  createDraftWorkflowContext,
  loadDraftWorkflow,
} from "@/lib/seller/draftWorkflowStore";
import {
  LISTING_COLOR_MAX_CODE_POINTS,
  LISTING_DESCRIPTION_MAX_CODE_POINTS,
  LISTING_TITLE_MAX_CODE_POINTS,
  codePointLength,
  conditionForStorage,
  preflightSellerListing,
  readStoredCondition,
  type ListingConditionValue,
  type SellerPreflightForm,
  type SellerPreflightResolvedIds,
} from "@/lib/seller/wizardPreflight";
import {
  WIZARD_CITY_MOBILE_ID,
  WIZARD_FIELD_IDS,
  validateWizardForSave,
  validateWizardStep,
  wizardFieldErrorId,
  type WizardSaveValidation,
  type WizardStepValidationForm,
  type WizardValidationField,
} from "@/lib/seller/wizardStepValidation";

/**
 * فشرده‌سازی با کیفیت بالا (نزدیک Dubicars):
 * - رزولوشن بالاتر، بدون افت کیفیت محسوس
 * - نسبت اصلی حفظ می‌شود (بدون برش هنگام فشرده‌سازی)
 */
function compressImage(file: File, maxW = 1600, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) {
        reject(new Error("size"));
        return;
      }

      // کوچک‌سازی بدون برش — فقط اگر بزرگ‌تر از سقف باشد
      let outW = srcW;
      let outH = srcH;
      if (outW > maxW) {
        outH = Math.round((outH * maxW) / outW);
        outW = maxW;
      }
      const maxH = Math.round(maxW * 0.85);
      if (outH > maxH) {
        outW = Math.round((outW * maxH) / outH);
        outH = maxH;
      }

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("canvas"));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, outW, outH);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("load"));
    };
    img.src = url;
  });
}

const toFa = (n: string | number) =>
  String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

const toFaGrouped = (n: string | number) => {
  const raw = String(n).replace(/[^\d.]/g, "");
  const num = Number(raw);
  if (!Number.isFinite(num)) return toFa(n);
  return toFa(Math.round(num).toLocaleString("en-US"));
};

function formatKmLabel(km: string | number): string {
  const n = Number(String(km).replace(/[^\d]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "صفر کیلومتر";
  return `${toFaGrouped(n)} کیلومتر`;
}

const onlyDigits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString())
    .replace(/[^\d]/g, "");

/**
 * موبایل کسی که الان آگهی را ثبت می‌کند:
 * - کاربر عادی → شماره OTP
 * - کارمند نمایشگاه → sessionPhone همان کارمند
 * - مدیر نمایشگاه → sessionPhone (اگر با OTP وارد شده) یا mobile مدیر
 */
function resolvePosterPhone(): string {
  if (typeof window === "undefined") return "";
  try {
    const personal = getStoredPhone();
    if (personal) {
      const p = onlyDigits(personal);
      if (/^09\d{9}$/.test(p)) return p;
    }
    const dealer = getStoredDealer();
    if (dealer) {
      const session = dealer.sessionPhone
        ? onlyDigits(String(dealer.sessionPhone))
        : "";
      if (/^09\d{9}$/.test(session)) return session;
      const manager = dealer.mobile ? onlyDigits(String(dealer.mobile)) : "";
      if (/^09\d{9}$/.test(manager)) return manager;
    }
  } catch {
    /* ignore */
  }
  return "";
}

function roundToman(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n / 1_000_000) * 1_000_000;
}

function tomanToFaWords(n: number): string {
  const v = Math.round(Math.abs(n));
  if (v === 0) return "صفر";
  const billion = Math.floor(v / 1_000_000_000);
  const million = Math.floor((v % 1_000_000_000) / 1_000_000);
  const parts: string[] = [];
  if (billion > 0) parts.push(`${toFaGrouped(billion)} میلیارد`);
  if (million > 0) parts.push(`${toFaGrouped(million)} میلیون`);
  if (parts.length === 0) return toFaGrouped(v);
  return parts.join(" و ");
}

const CURRENT_YEAR = new Date().getFullYear();
/** حداکثر سال ساخت = امسال + ۱ (مثلاً ۲۰۲۷) */
const MAX_YEAR = CURRENT_YEAR + 1;
const YEARS = Array.from({ length: MAX_YEAR - 1999 }, (_, i) => MAX_YEAR - i);

const BODY_TYPES = BODY_TYPE_OPTIONS;

const COLORS = [
  "مشکی", "سفید", "نقره‌ای", "خاکستری", "آبی", "قرمز", "سفید صدفی",
  "آبی تیره", "قهوه‌ای", "بژ", "سبز", "نارنجی", "زرد", "طلایی",
];

const INTERIOR_COLORS = [
  "مشکی چرم", "بژ چرم", "طوسی پارچه", "قهوه‌ای چرم", "مشکی پارچه", "کرم چرم", "قرمز چرم",
];

const REGIONAL_SPECS = [...VEHICLE_REGIONAL_OPTIONS];

const ALL_FEATURES = [
  "کروز کنترل",
  "کروز کنترل تطبیقی",
  "دوربین دنده عقب",
  "دوربین ۳۶۰ درجه",
  "سنسور پارک جلو و عقب",
  "صندلی چرم",
  "صندلی حافظه‌دار",
  "گرم‌کن صندلی",
  "تهویه صندلی",
  "سردکن صندلی",
  "سانروف",
  "سانروف پانوراما",
  "رینگ آلومینیومی",
  "Android Auto / CarPlay",
  "کلید هوشمند و استارت دکمه‌ای",
  "ایربگ (جلو + جانبی)",
  "کنترل پایداری ESP",
  "گیربکس اتوماتیک",
  "شارژر وایرلس",
  "صفحه نمایش لمسی",
  "هشدار نقطه کور",
  "ترمز اضطراری خودکار",
  "آینه برقی تاشو",
  "سنسور باران / نور",
  "سیستم صوتی پریمیوم",
  "هدآپ دیسپلی",
  "رادار بین خطوط",
  "تشخیص عابر پیاده",
  "کنترل تهویه اتوماتیک",
  "چهارچرخ‌محرک",
  "صندوق عقب برقی",
];


/** بسته‌های آماده امکانات — بر اساس استاندارد جهانی (Mid / Full Option) */
const FEATURE_PACK_NONE: string[] = [];
const FEATURE_PACK_SEMI: string[] = [
  "ایربگ (جلو + جانبی)",
  "کنترل پایداری ESP",
  "کنترل تهویه اتوماتیک",
  "رینگ آلومینیومی",
  "دوربین دنده عقب",
  "سنسور پارک جلو و عقب",
  "کلید هوشمند و استارت دکمه‌ای",
  "کروز کنترل",
  "صندلی چرم",
  "Android Auto / CarPlay",
  "آینه برقی تاشو",
  "گیربکس اتوماتیک",
  "صفحه نمایش لمسی",
  "سنسور باران / نور",
  "سانروف",
];
const FEATURE_PACK_FULL: string[] = [
  ...FEATURE_PACK_SEMI,
  "سانروف پانوراما",
  "صندلی حافظه‌دار",
  "گرم‌کن صندلی",
  "تهویه صندلی",
  "سردکن صندلی",
  "سیستم صوتی پریمیوم",
  "کروز کنترل تطبیقی",
  "هشدار نقطه کور",
  "دوربین ۳۶۰ درجه",
  "شارژر وایرلس",
  "هدآپ دیسپلی",
  "ترمز اضطراری خودکار",
  "رادار بین خطوط",
  "تشخیص عابر پیاده",
  "صندوق عقب برقی",
];

type FeaturePackId = "semi" | "full" | "custom";

/** بسته‌های انتشار آگهی */
type PublishPackId = "silver" | "gold" | "diamond";

type PublishPack = {
  id: PublishPackId;
  name: string;
  price: number;
  badge?: string;
  color: string;
  accent: string;
  popular?: boolean;
  features: string[];
};

const PUBLISH_PACKS: PublishPack[] = [
  {
    id: "silver",
    name: "استاندارد",
    price: 99_000,
    color: "#94a3b8",
    accent: "#f1f5f9",
    features: [
      "انتشار عادی در لیست",
      "آمار بازدید",
      "اولویت کمتر از پلن‌های پولی",
      "اعتبار ۳۰ روزه",
      "۲ آگهی اول هر شماره رایگان",
    ],
  },
  {
    id: "gold",
    name: "حرفه‌ای",
    price: 229_000,
    color: "#d4a84b",
    accent: "#fef9ef",
    popular: true,
    features: [
      "برچسب «ویژه» روی آگهی",
      "اولویت بالاتر در نتایج جستجو",
      "۳ بار بالا آمدن خودکار در هر هفته",
      "آمار بازدید",
      "اعتبار ۴۵ روزه",
    ],
  },
  {
    id: "diamond",
    name: "پرمیوم",
    price: 349_000,
    color: "#5b9bb8",
    accent: "#f0f7fb",
    features: [
      "برچسب VIP روی آگهی",
      "بالاترین اولویت در نتایج جستجو",
      "بالا آمدن روزانه ۷ روز + هفتگی تا پایان",
      "آمار بازدید",
      "اعتبار ۶۰ روزه",
    ],
  },
];

function detectFeaturePack(features: string[]): FeaturePackId {
  if (!features.length) return "custom";
  const sorted = [...features].sort().join("|");
  if (sorted === [...FEATURE_PACK_FULL].sort().join("|")) return "full";
  if (sorted === [...FEATURE_PACK_SEMI].sort().join("|")) return "semi";
  if (features.length >= FEATURE_PACK_FULL.length - 2) return "full";
  if (features.length >= 6) return "semi";
  return "custom";
}

const STEP_LABELS = [
  "منطقه آزاد",
  "تصاویر",
  "مشخصات خودرو",
  "جزئیات آگهی",
  "بازبینی و ثبت",
];

const BODY_CONDITIONS = [...VEHICLE_BODY_CONDITION_OPTIONS];

type PriceCurrency = "toman" | "usd" | "aed" | "negotiable";

const DEFAULT_RATES = { usd: 192_000, aed: 53_000 } as const;
const RATES_KEY = "freezzle_exchange_rates_v2";

type ExchangeRates = { usd: number; aed: number; updatedAt?: string };

function loadStoredRates(): ExchangeRates {
  const rates: ExchangeRates = {
    usd: DEFAULT_RATES.usd,
    aed: DEFAULT_RATES.aed,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(RATES_KEY, JSON.stringify(rates));
      localStorage.removeItem("freezzle_exchange_rates");
    } catch {
      /* ignore */
    }
  }
  return rates;
}

type FormData = {
  zoneId: string;
  plateType: "permanent" | "temporary" | "none";
  images: string[];
  brand: string;
  model: string;
  year: string;
  km: string;
  priceInput: string;
  priceCurrency: PriceCurrency;
  price: string;
  bodyType: string;
  bodyCondition: string;
  condition: ListingConditionValue | "";
  title: string;
  fuel: string;
  gear: string;
  color: string;
  trim: string;
  city: string;
  address: string;
  plateLocation: string;
  description: string;
  engine: string;
  cylinders: string;
  hp: string;
  torque: string;
  drive: string;
  doors: string;
  seating: string;
  dimensions: string;
  wheelbase: string;
  weight: string;
  trunk: string;
  consumption: string;
  generation: string;
  regional: string;
  features: string[];
  chatEnabled: boolean;
};

const initialForm: FormData = {
  zoneId: "",
  plateType: "permanent",
  images: [],
  brand: "",
  model: "",
  year: "",
  km: "",
  priceInput: "",
  priceCurrency: "toman",
  price: "",
  bodyType: "",
  bodyCondition: "",
  condition: "",
  title: "",
  fuel: "",
  gear: "",
  color: "",
  trim: "",
  city: "",
  address: "",
  plateLocation: "",
  description: "",
  engine: "",
  cylinders: "",
  hp: "",
  torque: "",
  drive: "",
  doors: "",
  seating: "",
  dimensions: "",
  wheelbase: "",
  weight: "",
  trunk: "",
  consumption: "",
  generation: "",
  regional: "خلیجی (GCC)",
  features: [],
  chatEnabled: true,
};

function PlateMini({
  name,
  color,
  accent,
  selected,
}: {
  name: string;
  color: string;
  accent: string;
  selected?: boolean;
}) {
  return (
    <div
      className="mx-auto w-full max-w-[140px] h-[52px] rounded-md overflow-hidden flex border-2 transition-colors"
      style={{ borderColor: selected ? color : "#1b1e24", direction: "ltr" }}
    >
      <div
        className="w-[42px] shrink-0 flex flex-col items-center text-white"
        style={{ background: color }}
      >
        <span className="text-[5px] font-bold mt-1 tracking-wide opacity-90">IRAN</span>
        <div className="flex-1 flex items-center justify-center">
          <span
            className="w-3.5 h-3.5 rounded-full border border-white/40"
            style={{ background: accent }}
          />
        </div>
        <span className="text-[8px] font-extrabold pb-0.5 leading-none">{name}</span>
      </div>
      <div className="flex-1 flex flex-col bg-white">
        <div className="flex-1 flex items-center justify-center text-[13px] font-bold tracking-widest border-b border-[#1b1e24] text-[#14171c]">
          ×××××
        </div>
        <div className="flex-1 flex items-center justify-center text-[11px] font-mono tracking-widest text-[#14171c]">
          ×××××
        </div>
      </div>
    </div>
  );
}

/** تبدیل آگهی ذخیره‌شده به فرم ویزارد (برای ویرایش) */
function listingToForm(l: MyListing): FormData {
  const descRaw = (l.description || "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter(
      (s) =>
        !s.startsWith("عنوان:") &&
        !s.startsWith("وضعیت بدنه:") &&
        !s.startsWith("قیمت:")
    )
    .join("\n");
  const currency = (l.priceCurrency as PriceCurrency) || "toman";
  // Negotiable is only restored from an explicit selection; old listings with
  // no price/currency are left for the seller to complete.
  const isNeg = currency === "negotiable";
  return {
    ...initialForm,
    zoneId: l.zoneId || "",
    plateType: l.plateType || "permanent",
    images: Array.isArray(l.images) ? l.images.filter(Boolean) : [],
    brand: l.brand || "",
    model: l.model || "",
    year: l.year ? toFa(l.year) : "",
    km: l.km != null ? String(l.km) : "",
    priceInput: isNeg
      ? ""
      : currency === "toman"
        ? String(l.priceOriginal || l.price || "")
        : String(l.priceOriginal ?? ""),
    priceCurrency: isNeg ? "negotiable" : currency,
    price: isNeg ? "0" : String(l.price || 0),
    bodyType: l.bodyType || "",
    bodyCondition: l.bodyCondition || "",
    condition: readStoredCondition(l.condition),
    title: (l.title || "").trim(),
    fuel: l.fuel || "",
    gear: l.gear || "",
    color: l.color || "",
    trim: l.trim || "",
    city: l.cityLabel || "",
    address: l.address || "",
    plateLocation: l.zoneId === "other" ? l.plateNo || "" : "",
    description: descRaw,
    engine: l.engine || "",
    cylinders: l.cylinders || "",
    hp: l.hp || "",
    torque: l.torque || "",
    drive: l.drive || "",
    doors: l.doors || "",
    seating: l.seating || "",
    dimensions: (l as { dimensions?: string }).dimensions || "",
    wheelbase: (l as { wheelbase?: string }).wheelbase || "",
    weight: (l as { weight?: string }).weight || "",
    trunk: (l as { trunk?: string }).trunk || "",
    consumption: (l as { consumption?: string }).consumption || "",
    generation: (l as { generation?: string }).generation || "",
    regional: l.regional || "",
    features: Array.isArray(l.features) ? l.features : [],
    chatEnabled:
      (l as { chatEnabled?: boolean }).chatEnabled === false ||
      l.whatsapp === false
        ? false
        : true,
  };
}

function NewListingWizardInner() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(initialForm);
  const [vehicleSelection, setVehicleSelection] = useState<WizardVehicleSelectionState>(
    EMPTY_WIZARD_VEHICLE_SELECTION,
  );
  const [autoFillTracking, setAutoFillTracking] = useState<WizardAutoFillTracking>(() =>
    createWizardAutoFillTracking(pickWizardAutoFillValues(form)),
  );
  const [technicalAutoFillTracking, setTechnicalAutoFillTracking] =
    useState<WizardTechnicalTracking>(() =>
      createWizardTechnicalTracking(pickWizardTechnicalValues(form)),
    );
  const [featuresAutoTracking, setFeaturesAutoTracking] = useState<{
    owner: "empty" | "auto" | "manual";
    autoValue: string[];
  }>(() => ({ owner: form.features.length > 0 ? "manual" : "empty", autoValue: [] }));
  const [attemptedSteps, setAttemptedSteps] = useState<Set<number>>(() => new Set());
  const [dragImgIdx, setDragImgIdx] = useState<number | null>(null);
  const [submitting] = useState(false);
  const [showPackages, setShowPackages] = useState(false);
  const [selectedPack, setSelectedPack] = useState<PublishPackId>("gold");
  const [customFeature, setCustomFeature] = useState("");
  const [rates, setRates] = useState<ExchangeRates>({
    usd: DEFAULT_RATES.usd,
    aed: DEFAULT_RATES.aed,
  });
  const [showRates, setShowRates] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(0);
  const [descExpanded, setDescExpanded] = useState(false);
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  const [specsExpanded, setSpecsExpanded] = useState(false);
  const [cityFocused, setCityFocused] = useState(false);
  /** نمایشگاه‌دار بودن */
  const [isDealerPoster] = useState(false);
  /**
   * «بدون پلاک» فقط اگر شهر نمایشگاه داخل خود منطقه آزاد باشد
   * (ماشین بدون پلاک از منطقه آزاد خارج نمی‌شود)
   */
  const [canPostUnplated] = useState(false);
  const [freeRemaining] = useState(FREE_SILVER_LIMIT);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const previewScrollRef = useRef<HTMLDivElement>(null);
  const previewDragRef = useRef<{ x: number; left: number } | null>(null);
  /** درگ با لمس (موبایل): نگه داشتن عکس و کشیدن روی عکس دیگر */
  const [isCoarse, setIsCoarse] = useState(false);
  const [touchOver, setTouchOver] = useState<number | null>(null);
  const [touchPos, setTouchPos] = useState<{ x: number; y: number } | null>(null);
  const touchDrag = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    active: boolean;
    from: number;
    sx: number;
    sy: number;
  } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const sync = () => setIsCoarse(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (touchDrag.current?.active) e.preventDefault();
    };
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  const touchOverRef = useRef<number | null>(null);
  const moveImageRef = useRef<(from: number, to: number) => void>(() => {});

  const ghostRef = useRef<HTMLImageElement | null>(null);
  const lastPtrY = useRef(0);
  const lastPtrX = useRef(0);
  const rafRef = useRef<number | null>(null);

  const tileIdxAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const tile = el?.closest("[data-img-idx]") as HTMLElement | null;
    if (!tile) return null;
    const idx = Number(tile.dataset.imgIdx);
    return Number.isNaN(idx) ? null : idx;
  };

  /** اسکرول نرم خودکار نزدیک لبه‌های صفحه هنگام کشیدن */
  const autoScrollLoop = () => {
    if (!touchDrag.current?.active) {
      rafRef.current = null;
      return;
    }
    const y = lastPtrY.current;
    const over = tileIdxAt(lastPtrX.current, y);
    if (over !== touchOverRef.current) {
      touchOverRef.current = over;
      setTouchOver(over);
    }
    const vh = window.innerHeight;
    if (y < 110) window.scrollBy(0, -Math.min(14, (110 - y) / 5 + 2));
    else if (y > vh - 170) window.scrollBy(0, Math.min(14, (y - (vh - 170)) / 5 + 2));
    rafRef.current = requestAnimationFrame(autoScrollLoop);
  };

  /** موبایل: دستگیره زیر هر عکس (نه روی عکس) — بلافاصله با انگشت کشیده می‌شود */
  const onHandleDown = (e: React.PointerEvent<HTMLElement>, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    touchDrag.current = { timer: null, active: true, from: i, sx: e.clientX, sy: e.clientY };
    touchOverRef.current = i;
    lastPtrY.current = e.clientY;
    setDragImgIdx(i);
    setTouchOver(i);
    setTouchPos({ x: e.clientX, y: e.clientY }); // فقط برای نمایش اولیه سایه
    try { navigator.vibrate?.(10); } catch { /* ignore */ }
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(autoScrollLoop);
  };

  const onHandleMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!touchDrag.current?.active) return;
    e.preventDefault();
    lastPtrY.current = e.clientY;
    lastPtrX.current = e.clientX;
    // حرکت سایه مستقیم روی DOM (بدون رندر مجدد) → نرم
    const g = ghostRef.current;
    if (g) g.style.transform = `translate3d(${e.clientX - 44}px, ${e.clientY - 80}px, 0) scale(1.04)`;
  };

  /** موبایل: درگ بلافاصله با لمس خود عکس شروع می‌شود */
  const onTilePointerDown = (e: React.PointerEvent<HTMLElement>, i: number) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = e.currentTarget;
    const pid = e.pointerId;
    lastPtrY.current = e.clientY;
    lastPtrX.current = e.clientX;
    touchDrag.current = { timer: null, active: true, from: i, sx: e.clientX, sy: e.clientY };
    touchOverRef.current = i;
    try { el.setPointerCapture(pid); } catch { /* ignore */ }
    setDragImgIdx(i);
    setTouchOver(i);
    setTouchPos({ x: e.clientX, y: e.clientY });
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(autoScrollLoop);
  };

  const onTilePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = touchDrag.current;
    if (!st) return;
    if (!st.active) {
      if (Math.hypot(e.clientX - st.sx, e.clientY - st.sy) > 10) {
        if (st.timer) clearTimeout(st.timer);
        touchDrag.current = null;
      }
      return;
    }
    onHandleMove(e);
  };

  const endHandleDrag = (commit: boolean) => {
    const st = touchDrag.current;
    if (!st) return;
    if (st.timer) clearTimeout(st.timer);
    const over = touchOverRef.current;
    if (commit && st.active && over !== null && over !== st.from) {
      moveImageRef.current(st.from, over);
    }
    touchDrag.current = null;
    touchOverRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setTouchOver(null);
    setTouchPos(null);
    setDragImgIdx(null);
  };
  const plateTypeRef = useRef<HTMLDivElement>(null);
  const accountPhone = resolvePosterPhone();
  // P5-C2.1 — local edit mode is removed; seller edits live on /panel/listings/:id.
  const isEditMode = false;

  /**
   * P4-06.7 — server flow for an authenticated regular USER only.
   */
  const session = useSession();
  const sellerFlow = resolveSellerFlow({
    sessionStatus: session.status,
    role: session.user?.role ?? null,
    isEditMode: false,
    hasDealerSession: false,
  });
  /**
   * P4-10.4.2-C — a server-eligible session publishes only through the backend,
   * whether or not it has already persisted a workflow record.
   */
  const serverFlowOnly = sellerFlow.mode === "SERVER";
  const titleCodePoints = codePointLength(form.title);
  const titleTooShort =
    form.title.trim().length > 0 && form.title.trim().length < 5;
  const titleTooLong = titleCodePoints > LISTING_TITLE_MAX_CODE_POINTS;
  const descriptionCodePoints = codePointLength(form.description);
  const descriptionTooLong =
    descriptionCodePoints > LISTING_DESCRIPTION_MAX_CODE_POINTS;
  const colorCodePoints = codePointLength(form.color);
  const colorTooLong = colorCodePoints > LISTING_COLOR_MAX_CODE_POINTS;
  const freeAllowed = freeRemaining > 0;

  const markStepAttempted = useCallback((targetStep: number) => {
    setAttemptedSteps((previous) => {
      if (previous.has(targetStep)) return previous;
      const next = new Set(previous);
      next.add(targetStep);
      return next;
    });
  }, []);

  const clearStepAttempted = useCallback((targetStep: number) => {
    setAttemptedSteps((previous) => {
      if (!previous.has(targetStep)) return previous;
      const next = new Set(previous);
      next.delete(targetStep);
      return next;
    });
  }, []);

  const focusField = useCallback((field: WizardValidationField) => {
    if (typeof window === "undefined") return;
    window.setTimeout(() => {
      let isMobile = false;
      try {
        isMobile =
          typeof window.matchMedia === "function" &&
          window.matchMedia("(max-width: 767px)").matches;
      } catch {
        isMobile = false;
      }
      const id =
        field === "city" && isMobile ? WIZARD_CITY_MOBILE_ID : WIZARD_FIELD_IDS[field];
      const element = document.getElementById(id);
      if (!element) return;
      if (typeof (element as HTMLElement).focus === "function") {
        (element as HTMLElement).focus({ preventScroll: true });
      }
      if (typeof element.scrollIntoView === "function") {
        element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      }
      // The message must stay visible above the fixed bottom bar too.
      const errorElement = document.getElementById(wizardFieldErrorId(field));
      if (errorElement && typeof errorElement.scrollIntoView === "function") {
        errorElement.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      }
    }, 0);
  }, []);

  const showSaveValidationError = useCallback(
    (result: WizardSaveValidation): boolean => {
      if (result.ok || !result.step || result.errors.length === 0) return false;
      const targetStep = result.step;
      markStepAttempted(targetStep);
      setStep((current) => (current === targetStep ? current : targetStep));
      focusField(result.errors[0].field);
      return true;
    },
    [focusField, markStepAttempted],
  );

  // R2.3.1 — the server flow never reads a legacy free-zone selection.
  const zone = serverFlowOnly ? undefined : FREE_ZONES.find((z) => z.id === form.zoneId);

  // The server flow has no free-zone step: start at images (step 2).
  useEffect(() => {
    if (serverFlowOnly) setStep((current) => (current === 1 ? 2 : current));
  }, [serverFlowOnly]);

  const brandOptions = useMemo(() => getWizardBrandOptions(), []);
  const modelsForBrand = useMemo(() => getWizardBaseModelOptions(form.brand), [form.brand]);
  const vehicleResolution = useMemo(
    () => resolveWizardVehicleSelection(vehicleSelection, form.trim),
    [vehicleSelection, form.trim],
  );

  const set = useCallback(<K extends keyof FormData>(key: K, value: FormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  useEffect(() => {
    setRates(loadStoredRates());
  }, []);

  // P5-C2.1 — browser-local listings are not loaded into the wizard for edit.
  useEffect(() => {
    setForm((prev) =>
      prev.plateType === "none" ? { ...prev, plateType: "permanent" } : prev
    );
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [step]);

  const toToman = useCallback(
    (amount: string, currency: PriceCurrency, r: ExchangeRates = rates): string => {
      if (currency === "negotiable") return "0";
      const n = Number(onlyDigits(amount));
      if (!n) return "";
      if (currency === "toman") return String(roundToman(n));
      if (currency === "usd") return String(roundToman(n * r.usd));
      return String(roundToman(n * r.aed));
    },
    [rates]
  );

  const setPriceInput = useCallback(
    (raw: string) => {
      const cleaned = onlyDigits(raw).slice(0, 12);
      setForm((prev) => {
        if (!cleaned) {
          return { ...prev, priceInput: "", price: "" };
        }
        const tomanStr = toToman(cleaned, prev.priceCurrency);
        return {
          ...prev,
          priceInput: cleaned,
          price: tomanStr,
        };
      });
    },
    [toToman]
  );

  /**
   * Phase 02 — leaving the price field only refreshes the toman equivalent.
   * It never changes the selected currency or turns an empty/low price into
   * negotiable; negotiable is only the explicit currency selection.
   */
  const commitPrice = useCallback(() => {
    setForm((prev) => {
      if (prev.priceCurrency === "negotiable") return prev;
      const tomanStr = prev.priceInput ? toToman(prev.priceInput, prev.priceCurrency) : "";
      if (prev.price === tomanStr) return prev;
      return { ...prev, price: tomanStr };
    });
  }, [toToman]);

  const setPriceCurrency = useCallback(
    (currency: PriceCurrency) => {
      setForm((prev) => {
        if (currency === "negotiable") {
          return { ...prev, priceCurrency: currency, priceInput: "", price: "0" };
        }
        const tomanStr = prev.priceInput ? toToman(prev.priceInput, currency) : "";
        return {
          ...prev,
          priceCurrency: currency,
          price: tomanStr,
        };
      });
    },
    [toToman]
  );

  useEffect(() => {
    setForm((prev) => {
      if (prev.priceCurrency === "negotiable") return prev;
      if (!prev.priceInput) return prev;
      const tomanStr = toToman(prev.priceInput, prev.priceCurrency);
      if (prev.price === tomanStr) return prev;
      return { ...prev, price: tomanStr };
    });
  }, [rates, toToman]);

  /** انتخاب برند/مدل/تریم را در فرم اعمال می‌کند؛ خودکارسازی فقط از مسیر مدل دقیق انجام می‌شود. */
  const applyAutoFill = useCallback((patch: Partial<FormData>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  const setAutoFillManagedField = useCallback(
    (field: "gear" | "fuel" | "cylinders", value: string) => {
      setForm((prev) => ({ ...prev, [field]: value }));
      setAutoFillTracking((prev) => markWizardAutoFillFieldManual(prev, field));
    },
    [],
  );

  const setTechnicalManagedField = useCallback(
    (field: WizardTechnicalAutoFillField, value: string) => {
      setForm((prev) => ({ ...prev, [field]: value }));
      setTechnicalAutoFillTracking((prev) => markWizardTechnicalFieldManual(prev, field));
    },
    [],
  );

  const setCityValue = useCallback((value: string) => set("city", value), [set]);
  const setBodyTypeValue = useCallback(
    (value: string) => {
      set("bodyType", value);
      setAutoFillTracking((prev) => markWizardAutoFillFieldManual(prev, "bodyType"));
    },
    [set],
  );

  /** فهرست‌های عمومی API — فقط برای گزینه‌های همین فرم؛ UUIDها ذخیره نمی‌شوند */
  const catalog = useWizardCatalog({
    values: { brand: form.brand, model: form.model, city: form.city, bodyType: form.bodyType },
    legacyBodyTypes: BODY_TYPES,
    zoneId: zone?.id ?? "",
    zoneProvince: zone?.province ?? "",
    zoneName: zone?.name ?? "",
    isEditMode,
    applyAutoFill,
    setCity: setCityValue,
    setBodyType: setBodyTypeValue,
  });

  const activeBodyTypeSlugs = useMemo(
    () => catalog.resources.bodyTypes.data.map((row) => row.slug),
    [catalog.resources.bodyTypes.data],
  );
  const autoFillPlan = useMemo(
    () => buildWizardAutoFillPlan(vehicleResolution, activeBodyTypeSlugs),
    [vehicleResolution, activeBodyTypeSlugs],
  );
  const autoFillValues = pickWizardAutoFillValues(form);
  const autoFillConflicts = getWizardAutoFillConflicts(
    autoFillPlan,
    autoFillValues,
    autoFillTracking,
  );
  const autoFillUnavailable = getWizardAutoFillUnavailableFields(autoFillPlan);
  const yearRangeWarning = getWizardYearRangeWarning(
    vehicleResolution.selectedRecord,
    form.year,
  );
  const technicalPlan = useMemo(
    () => buildWizardTechnicalPlan(vehicleResolution),
    [vehicleResolution],
  );
  const formRef = useRef(form);
  formRef.current = form;
  const autoFillTrackingRef = useRef(autoFillTracking);
  autoFillTrackingRef.current = autoFillTracking;
  const technicalAutoFillTrackingRef = useRef(technicalAutoFillTracking);
  technicalAutoFillTrackingRef.current = technicalAutoFillTracking;
  const featuresAutoTrackingRef = useRef(featuresAutoTracking);
  featuresAutoTrackingRef.current = featuresAutoTracking;

  useEffect(() => {
    const currentValues = pickWizardAutoFillValues(formRef.current);
    const outcome = reconcileWizardAutoFill({
      plan: autoFillPlan,
      values: currentValues,
      tracking: autoFillTrackingRef.current,
    });
    if (outcome.changedFields.length > 0) {
      setForm((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const field of outcome.changedFields) {
          if (prev[field] === currentValues[field]) {
            next[field] = outcome.values[field];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    if (outcome.trackingChanged) setAutoFillTracking(outcome.tracking);
    // Only the exact source selection / usable source values trigger this.
    // Manual edits and year changes must not re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFillPlan.key]);

  useEffect(() => {
    const currentValues = pickWizardTechnicalValues(formRef.current);
    const outcome = reconcileWizardTechnicalAutoFill({
      plan: technicalPlan,
      values: currentValues,
      tracking: technicalAutoFillTrackingRef.current,
    });
    if (outcome.changedFields.length > 0) {
      setForm((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const field of outcome.changedFields) {
          if (prev[field] === currentValues[field]) {
            next[field] = outcome.values[field];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    if (outcome.trackingChanged) setTechnicalAutoFillTracking(outcome.tracking);
    // Exact selection / source values only; manual edits and year changes do
    // not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technicalPlan.key]);

  useEffect(() => {
    const current = formRef.current.features;
    const state = featuresAutoTrackingRef.current;
    const source = vehicleResolution.status === "resolved" ? vehicleResolution.availableSpecs.features : null;
    const desired = Array.isArray(source)
      ? Array.from(new Set(source.map((item) => item.trim()).filter(Boolean))).slice(0, 30)
      : [];
    let owner = state.owner;
    let autoValue = state.autoValue;
    if (owner === "auto" && current.join("|") !== autoValue.join("|")) {
      owner = "manual";
      autoValue = [];
    } else if (owner === "empty" && current.length > 0) {
      owner = "manual";
      autoValue = [];
    }
    let nextFeatures: string[] | null = null;
    if (owner === "auto") {
      if (desired.length > 0) {
        if (current.join("|") !== desired.join("|")) nextFeatures = desired;
        autoValue = desired;
      } else {
        if (current.length > 0) nextFeatures = [];
        owner = "empty";
        autoValue = [];
      }
    } else if (owner === "empty" && desired.length > 0) {
      nextFeatures = desired;
      owner = "auto";
      autoValue = desired;
    }
    if (nextFeatures) setForm((prev) => ({ ...prev, features: nextFeatures as string[] }));
    if (owner !== state.owner || autoValue !== state.autoValue) {
      setFeaturesAutoTracking({ owner, autoValue });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technicalPlan.key]);

  /** فرم اعتبارسنجی: مقادیر فرم به‌همراه شناسه شهر انتخاب‌شده از کاتالوگ. */
  const validationForm = useMemo<WizardStepValidationForm>(
    () => ({ ...form, cityId: catalog.selection.cityId }),
    [form, catalog.selection.cityId],
  );

  // Phase 02 / R2.2 — step validation is derived from form and catalog city
  // state so each error clears as soon as its field becomes valid. Errors are
  // only shown after the seller tries to continue from that step.
  const stepErrors = useMemo(
    () => validateWizardStep(step, validationForm),
    [step, validationForm],
  );
  const showStepErrors = attemptedSteps.has(step);
  const visibleStepErrors = showStepErrors ? stepErrors : [];
  const stepErrorFor = (field: WizardValidationField) =>
    visibleStepErrors.find((error) => error.field === field);

  /** همان فیلدهای فرم که مپر P4-06.5 می‌خواند — بدون UUID و بدون slug. */
  const sellerServerForm = useMemo<SellerPreflightForm>(
    () => ({
      title: form.title,
      description: form.description,
      condition: form.condition,
      year: form.year,
      km: form.km,
      gear: form.gear,
      fuel: form.fuel,
      color: form.color,
      cylinders: form.cylinders,
      regional: form.regional,
      bodyCondition: form.bodyCondition,
      priceInput: form.priceInput,
      priceCurrency: form.priceCurrency,
      brand: form.brand,
      model: form.model,
      trim: form.trim,
      variant: vehicleSelection.variantMatch ?? "",
      engine: form.engine,
      hp: form.hp,
      torque: form.torque,
      drive: form.drive,
      doors: form.doors,
      seating: form.seating,
      dimensions: form.dimensions,
      wheelbase: form.wheelbase,
      weight: form.weight,
      trunk: form.trunk,
      consumption: form.consumption,
      generation: form.generation,
      features: form.features,
    }),
    [
      form.title,
      form.description,
      form.condition,
      form.year,
      form.km,
      form.gear,
      form.fuel,
      form.color,
      form.cylinders,
      form.regional,
      form.bodyCondition,
      form.priceInput,
      form.priceCurrency,
      form.brand,
      form.model,
      form.trim,
      vehicleSelection.variantMatch,
      form.engine,
      form.hp,
      form.torque,
      form.drive,
      form.doors,
      form.seating,
      form.dimensions,
      form.wheelbase,
      form.weight,
      form.trunk,
      form.consumption,
      form.generation,
      form.features,
    ],
  );

  /** UUIDهایی که کاتالوگ سرور برای انتخاب‌های همین فرم داده است. */
  const sellerServerResolved = useMemo<SellerPreflightResolvedIds>(
    () => ({
      categoryId: catalog.selection.categoryId,
      makeId: catalog.selection.makeId,
      modelId: catalog.selection.modelId,
      bodyType: form.bodyType,
      bodyTypeId:
        catalog.resources.bodyTypes.data.find((bodyType) => bodyType.slug === form.bodyType)?.id ??
        null,
      cityId: catalog.selection.cityId,
    }),
    [
      form.bodyType,
      catalog.selection.categoryId,
      catalog.selection.makeId,
      catalog.selection.modelId,
      catalog.selection.cityId,
      catalog.resources.bodyTypes.data,
    ],
  );

  /**
   * پیش‌بررسی فروشنده (P4-06.6): فقط اعتبارسنجی خالص روی همان مپر P4-06.5.
   * هیچ درخواستی ارسال نمی‌شود و هیچ UUID یا slug ساخته نمی‌شود.
   */
  const sellerPreflight = useMemo(
    () => preflightSellerListing(sellerServerForm, sellerServerResolved),
    [sellerServerForm, sellerServerResolved],
  );

  /**
   * P4-06.7.2 — پس از شروع گردش‌کار سرور، تصاویر قفل می‌شوند.
   * تنها شناسه پایدار موجود، ترتیب همان آرایه است؛ تغییر ترتیب/تعداد، اتصال
   * تصویرهای تأییدشده را جابه‌جا می‌کند. وضعیت در هر ورود به مرحله خوانده می‌شود.
   */
  const [serverImageLocked, setServerImageLocked] = useState(false);
  /**
   * P4-07.2 — the persisted workflow now decides two things for the whole
   * wizard: the image-selection lock and whether the legacy local publication
   * may run at all. It is re-read from storage on every step and on every
   * `freezzle-store` event, so a draft created while this step is open (or in
   * another tab) closes the local path immediately.
   */
  const [serverWorkflow, setServerWorkflow] = useState<SellerDraftWorkflowRecord | null>(null);
  /** P4-10.4.2-G — the confirmed «start a new listing» action is open. */
  const [discardingServerWorkflow, setDiscardingServerWorkflow] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  useEffect(() => {
    /**
     * P4-10.4.2-G — while no image index is bound to server media, the draft's
     * `imageCount` follows this wizard's selection, so adding or removing a
     * photo before the first upload never looks like lost media or a count
     * mismatch at the upload step. A bound index keeps the record as it is.
     */
    const syncLocalImageCount = () => {
      const stored = loadDraftWorkflow();
      if (!stored) return stored;
      const synced = withSellerDraftImageCount(
        stored,
        form.images.length,
        createDraftWorkflowContext(),
      );
      return synced.persisted ? synced.record : stored;
    };
    const refreshServerWorkflow = () => {
      const stored = syncLocalImageCount();
      setServerWorkflow(stored);
      setServerImageLocked(isImageSelectionLocked(stored));
    };
    refreshServerWorkflow();
    window.addEventListener("freezzle-store", refreshServerWorkflow);
    return () => window.removeEventListener("freezzle-store", refreshServerWorkflow);
  }, [step, session.status, session.verification, form.images.length]);

  const serverImagesLocked = () => isImageSelectionLocked(loadDraftWorkflow());

  /**
   * P4-10.4.2-G — starts a new listing: only this browser's link to the
   * stored draft is dropped. No request is made, the server draft and its media
   * are neither deleted nor archived, and the wizard's own form stays as it is.
   */
  const confirmDiscardServerWorkflow = () => {
    clearDraftWorkflow();
    setServerWorkflow(null);
    setServerImageLocked(false);
    setDiscardingServerWorkflow(false);
  };

  /** The record survived a reload; the selected image bytes did not. */
  const serverImagesMissing =
    sellerFlow.mode === "SERVER" &&
    localImageRecoveryState(serverWorkflow, form.images.length) === "MISSING";

  /**
   * P4-07.2.1 — why the server flow is unavailable right now. `EXPIRED` is used
   * only when the backend actually rejected the session; an inconclusive check
   * stays `UNVERIFIED` and never claims expiry.
   */
  const sellerSessionState = resolveSellerSessionState({
    sessionStatus: session.status,
    sessionVerification: session.verification,
    role: session.user?.role ?? null,
    isEditMode: false,
    hasDealerSession: false,
  });
  const sessionNotice =
    sellerSessionState === "EXPIRED"
      ? {
          key: "expired" as const,
          title: "نشست شما منقضی شده است",
          body: "پیش‌نویس سرور شما و شناسه تصاویر تأییدشده حفظ شده‌اند، اما تا ورود دوباره، ثبت محلی و همچنین بارگذاری یا ارسال در سرور انجام نمی‌شود. پس از ورود، وضعیت پیش‌نویس دوباره از سرور خوانده می‌شود.",
        }
      : sellerSessionState === "UNVERIFIED"
        ? {
            key: "unverified" as const,
            title: "وضعیت نشست تأیید نشد",
            body: "ارتباط با سرور برقرار نشد و وضعیت نشست شما قابل بررسی نبود؛ این به معنی انقضای نشست نیست. تا بررسی دوباره، ثبت محلی و اقدام‌های سرور انجام نمی‌شوند و هیچ درخواستی ارسال نمی‌شود. پیش‌نویس سرور شما دست‌نخورده می‌ماند.",
          }
        : sellerSessionState === "INITIALIZING"
          ? {
              key: "initializing" as const,
              title: "در حال بررسی وضعیت نشست",
              body: "تا پایان بررسی نشست، ثبت محلی و اقدام‌های سرور انجام نمی‌شوند. پیش‌نویس سرور شما دست‌نخورده می‌ماند.",
            }
          : null;

  /**
   * P4-10.4.2-F — receives the files the picker already validated (format,
   * size, per-listing count) and compresses them into the wizard's images.
   * Rejections and their messages belong to `SellerImageUploadField` now, so
   * no selected file is dropped without feedback.
   */
  const handleFiles = (files: File[]) => {
    if (files.length === 0) return;
    // Once a server workflow exists, adding/removing/reordering images would
    // re-point confirmed media links; the selection is frozen instead.
    if (serverImagesLocked()) return;
    files.forEach((file) => {
      compressImage(file)
        .then((dataUrl) => {
          setForm((prev) => {
            if (prev.images.length >= 12) return prev;
            return { ...prev, images: [...prev.images, dataUrl] };
          });
        })
        .catch(() => {
          // fallback اگر فشرده‌سازی شکست خورد
          const reader = new FileReader();
          reader.onload = () => {
            setForm((prev) => {
              if (prev.images.length >= 12) return prev;
              return { ...prev, images: [...prev.images, String(reader.result)] };
            });
          };
          reader.readAsDataURL(file);
        });
    });
  };

  const removeImage = (idx: number) => {
    if (serverImagesLocked()) return;
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx),
    }));
  };

  /** تصویر idx را تصویر اصلی (اول) می‌کند */
  const setPrimaryImage = (idx: number) => {
    if (idx === 0) return;
    if (serverImagesLocked()) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [item] = next.splice(idx, 1);
      next.unshift(item);
      return { ...prev, images: next };
    });
  };

  /** جابه‌جایی دو تصویر */
  const moveImage = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    if (serverImagesLocked()) return;
    setForm((prev) => {
      if (to >= prev.images.length) return prev;
      const next = [...prev.images];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return { ...prev, images: next };
    });
  };

  moveImageRef.current = moveImage;

  const toggleFeature = (f: string) => {
    setFeaturesAutoTracking({ owner: "manual", autoValue: [] });
    setForm((prev) => {
      const has = prev.features.includes(f);
      return {
        ...prev,
        features: has ? prev.features.filter((x) => x !== f) : [...prev.features, f],
      };
    });
  };

  const submitListing = async (_packId: PublishPackId) => {
    // P5-C2.1 — browser-local listing creation and payment publication are disabled.
    setShowPackages(false);
  };

  const scrollToTop = () => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  const goNext = async () => {
    if (step === 5) {
      // P5-C2.1 — the server submit panel above the preview owns publication.
      // No local listing is created or published from this step.
      scrollToTop();
      return;
    }

    const errors = validateWizardStep(step, validationForm);
    if (errors.length > 0) {
      markStepAttempted(step);
      focusField(errors[0].field);
      return;
    }
    clearStepAttempted(step);
    setStep((s) => s + 1);
  };

  const goPrev = () => {
    if (step <= firstVisibleStep) return;
    setStep((s) => s - 1);
  };

  const imagesError = stepErrorFor("images");
  const brandError = stepErrorFor("brand");
  const modelError = stepErrorFor("model");
  const yearError = stepErrorFor("year");
  const conditionError = stepErrorFor("condition");
  const fuelError = stepErrorFor("fuel");
  const cylindersError = stepErrorFor("cylinders");
  const regionalError = stepErrorFor("regional");
  const colorError = stepErrorFor("color");
  const titleError = stepErrorFor("title");
  const priceError = stepErrorFor("price");
  const kmError = stepErrorFor("km");
  const bodyConditionError = stepErrorFor("bodyCondition");
  const cityError = stepErrorFor("city");
  const cityUnavailableMessageText =
    catalog.cityResolution.status === "unavailable"
      ? getCityUnavailableMessage(catalog.cityResolution.reason)
      : null;
  const descriptionError = stepErrorFor("description");

  const visibleSteps = serverFlowOnly ? [2, 3, 4, 5] : [1, 2, 3, 4, 5];
  const firstVisibleStep = visibleSteps[0];
  const visibleStepPosition = Math.max(visibleSteps.indexOf(step) + 1, 1);

  return (
    <div className="min-h-screen bg-[var(--paper)] pb-28" dir="rtl">
      <HeaderBar isEdit={isEditMode} />

      {/* Stepper */}
      <div className="bg-[var(--card)] border-b border-[var(--line)] sticky top-[57px] z-20">
        <div className="max-w-[920px] mx-auto px-4 md:px-6 py-3.5 flex gap-1 overflow-x-auto scrollbar-hide max-sm:hidden">
          {visibleSteps.map((stepNumber, index) => {
            const label = STEP_LABELS[stepNumber - 1];
            const n = index + 1;
            const doneStep = stepNumber < step;
            const current = stepNumber === step;
            return (
              <div key={label} className="flex items-center gap-2 shrink-0 pe-4 last:pe-0 max-sm:flex-1 max-sm:pe-0 max-sm:last:flex-none">
                <div
                  className={`w-[26px] h-[26px] rounded-full text-[12px] font-bold flex items-center justify-center shrink-0 border-[1.5px] transition-colors ${
                    doneStep
                      ? "bg-[var(--green)] border-[var(--green)] text-white"
                      : current
                        ? "bg-[var(--ink)] border-[var(--ink)] text-white"
                        : "bg-[var(--paper)] border-[var(--line)] text-[var(--muted)]"
                  }`}
                >
                  {doneStep ? "✓" : toFa(n)}
                </div>
                <span
                  className={`text-[12.5px] font-semibold whitespace-nowrap ${
                    current || doneStep ? "text-[var(--text)]" : "text-[var(--muted)]"
                  } max-sm:hidden`}
                >
                  {label}
                </span>
                {n < visibleSteps.length && (
                  <span className={`w-5 h-px bg-[var(--line)] ms-1 hidden sm:block max-sm:block max-sm:flex-1 max-sm:w-auto max-sm:mx-1 ${doneStep ? "max-sm:bg-[var(--green)]" : ""}`} />
                )}
              </div>
            );
          })}
        </div>
        <div className="sm:hidden px-4 pt-3 pb-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13.5px] font-bold text-[var(--text)]">
              مرحله {toFa(visibleStepPosition)} از {toFa(visibleSteps.length)}: {STEP_LABELS[step - 1]}
            </span>
            <span className="text-[12px] font-semibold text-[var(--muted)] tabular-nums">
              ٪{toFa(Math.round((visibleStepPosition / visibleSteps.length) * 100))}
            </span>
          </div>
          <div
            className="h-1.5 w-full rounded-full bg-[var(--line)] overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={visibleSteps.length}
            aria-valuenow={visibleStepPosition}
          >
            <div
              className="h-full rounded-full bg-[var(--green)] transition-all duration-300 ease-out"
              style={{ width: `${(visibleStepPosition / visibleSteps.length) * 100}%` }}
            />
          </div>
        </div>
      </div>

      <main className="max-w-[920px] mx-auto px-4 md:px-6 pt-7">
        <div
          className="sr-only"
          role="status"
          aria-live="assertive"
          data-wizard-validation-announcer
        >
          {visibleStepErrors.length > 0
            ? visibleStepErrors.length === 1
              ? visibleStepErrors[0].message
              : `${toFa(visibleStepErrors.length)} مورد نیاز به اصلاح دارد. ${visibleStepErrors[0].message}`
            : ""}
        </div>
        {/* P4-07.2.1 — a persisted server workflow plus an unusable session. */}
        {serverWorkflow && sessionNotice && (
          <div
            role="status"
            data-seller-session-state={sessionNotice.key}
            className="mb-5 rounded-[12px] border border-[#e8c99a] bg-[#fbf6ee] px-4 py-3 text-[13px] leading-relaxed text-[#6b4e2e]"
          >
            <p className="font-bold">{sessionNotice.title}</p>
            <p className="mt-1">{sessionNotice.body}</p>
            {sessionNotice.key === "expired" && (
              <button
                type="button"
                onClick={() => setSignInOpen(true)}
                data-action="seller-sign-in"
                className="mt-2 rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-[12.5px] font-bold"
              >
                ورود دوباره
              </button>
            )}
            {sessionNotice.key === "unverified" && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                data-action="seller-session-recheck"
                className="mt-2 rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-[12.5px] font-bold"
              >
                بررسی دوباره نشست
              </button>
            )}
          </div>
        )}

        {/* P4-07.2 — the server draft survives, the browser's image selection does not. */}
        {serverImagesMissing && serverWorkflow?.serverListingId && (
          <div
            role="status"
            data-server-images-missing
            className="mb-5 flex flex-wrap items-center gap-2 rounded-[12px] border border-[#e8c99a] bg-[#fbf6ee] px-4 py-3 text-[13px] leading-relaxed text-[#6b4e2e]"
          >
            <p className="min-w-0 flex-1">
              پیش‌نویس این آگهی در سرور موجود است، اما تصاویر انتخاب‌شده در این مرورگر ذخیره نشده‌اند و فرم خالی است. هیچ تصویری بارگذاری نمی‌شود و شناسه‌های تأییدشده سرور دست‌نخورده می‌مانند؛ برای ادامه، آگهی را در پنل باز کنید.
            </p>
            <Link
              href={sellerListingDetailPath(serverWorkflow.serverListingId)}
              data-detail-link
              className="rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-[12.5px] font-bold"
            >
              باز کردن آگهی در پنل
            </Link>
          </div>
        )}

        {/* STEP 1 — legacy local flow only; the server flow starts at images */}
        {step === 1 && !serverFlowOnly && (
          <section className="animate-[fadein_0.2s_ease]">
            <div className="mb-5">
              <h2 className="text-[21px] font-extrabold text-[var(--text)]">
                منطقه آزاد پلاک خودرو را انتخاب کنید
              </h2>
              <p className="text-[13.5px] text-[var(--muted)] mt-1.5">
                {isEditMode
                  ? "منطقه آزاد پس از ثبت آگهی قابل تغییر نیست."
                  : "شهر یا منطقه‌ای که پلاک خودروی شما مربوط به آن است را مشخص کنید."}
              </p>
            </div>
            {isEditMode && (
              <div className="mb-4 rounded-xl border border-[var(--brass)]/25 bg-[var(--brass-pale)] px-4 py-3 text-[13px] text-[var(--text)] leading-7">
                <strong className="text-[var(--brass)]">ویرایش:</strong> منطقه آزاد، برند، مدل و سال ساخت قفل هستند و نمی‌توان آن‌ها را عوض کرد.
              </div>
            )}
            <div
              id="wizard-zone"
              tabIndex={-1}
              role="group"
              aria-label="منطقه آزاد"
              className="grid grid-cols-1 max-sm:grid-cols-2 max-sm:gap-2.5 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
            >
              {FREE_ZONES.map((z) => {
                const selected = form.zoneId === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    disabled={isEditMode}
                    onClick={() => {
                      if (isEditMode) return;
                      const zoneChanged = z.id !== form.zoneId;
                      set("zoneId", z.id);
                      // با عوض شدن منطقه، استان و شهر انتخاب‌شده از کاتالوگ پاک می‌شوند
                      if (zoneChanged) catalog.handlers.clearLocation();
                      setTimeout(() => {
                        plateTypeRef.current?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        });
                      }, 80);
                    }}
                    className={`relative bg-[var(--card)] rounded-2xl p-4 text-center border-[1.5px] transition-all ${
                      isEditMode
                        ? selected
                          ? "border-[var(--green)] opacity-90 cursor-not-allowed"
                          : "border-[var(--line)] opacity-40 cursor-not-allowed"
                        : selected
                          ? "border-[var(--green)] shadow-[0_0_0_3px_var(--green-pale)] hover:shadow-md max-sm:bg-[var(--green-pale)]"
                          : "border-[var(--line)] hover:border-[var(--brass-light)] hover:shadow-md"
                    }`}
                  >
                    <div
                      className={`absolute top-3 start-3 w-5 h-5 rounded-full border-[1.5px] flex items-center justify-center transition-colors max-sm:hidden ${
                        selected
                          ? "bg-[var(--green)] border-[var(--green)]"
                          : "bg-white border-[var(--line)]"
                      }`}
                    >
                      {selected && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3">
                          <path d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                    {z.id === "other" ? (
                      <div
                        className="mx-auto w-full max-w-[140px] h-[52px] rounded-md overflow-hidden flex border-2"
                        style={{ borderColor: selected ? z.color : "#1b1e24", direction: "ltr" }}
                      >
                        <div
                          className="w-[42px] shrink-0 flex flex-col items-center justify-center text-white gap-0.5"
                          style={{ background: z.color }}
                        >
                          <span className="text-[5px] font-bold tracking-wide opacity-90">IRAN</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-90">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
                          </svg>
                        </div>
                        <div className="flex-1 flex flex-col bg-white">
                          <div className="flex-1 flex items-center justify-center text-[11px] font-bold tracking-wide text-[#14171c]">OTHER</div>
                          <div className="flex-1 flex items-center justify-center text-[9px] font-medium tracking-wide text-[#6b7280] border-t border-[#1b1e24]">Free Zones</div>
                        </div>
                      </div>
                    ) : (
                      <PlateMini name={z.nameEn} color={z.color} accent={z.accent} selected={selected} />
                    )}
                    <div className="mt-3 font-bold text-[14.5px] text-[var(--text)]">{z.name}</div>
                    <div className="text-[12px] text-[var(--muted)] mt-0.5 font-medium">{z.province}</div>
                  </button>
                );
              })}
            </div>

            {/* نوع پلاک — دائم / موقت / فاقد (فقط نمایشگاه) */}
            {form.zoneId && (
              <div className="mt-7" ref={plateTypeRef}>
                <h3 className="text-[15px] font-bold text-[var(--text)] mb-3">نوع پلاک</h3>
                <div
                  className={`grid gap-3 max-w-xl ${
                    canPostUnplated
                      ? "grid-cols-1 sm:grid-cols-3"
                      : "grid-cols-2 max-w-md"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => set("plateType", "permanent")}
                    className={`relative flex items-center justify-center gap-2 rounded-xl border-[1.5px] py-3.5 px-4 text-[14px] font-bold transition-all ${
                      form.plateType === "permanent"
                        ? "border-[var(--green)] bg-[var(--green-pale)] text-[var(--green-text)] shadow-[0_0_0_3px_var(--green-pale)]"
                        : "border-[var(--line)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--brass-light)]"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        form.plateType === "permanent"
                          ? "border-[var(--green)] bg-[var(--green)]"
                          : "border-[var(--line)] bg-white"
                      }`}
                    >
                      {form.plateType === "permanent" && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
                          <path d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </span>
                    پلاک دائم
                  </button>
                  <button
                    type="button"
                    onClick={() => set("plateType", "temporary")}
                    className={`relative flex items-center justify-center gap-2 rounded-xl border-[1.5px] py-3.5 px-4 text-[14px] font-bold transition-all ${
                      form.plateType === "temporary"
                        ? "border-[var(--green)] bg-[var(--green-pale)] text-[var(--green-text)] shadow-[0_0_0_3px_var(--green-pale)]"
                        : "border-[var(--line)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--brass-light)]"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        form.plateType === "temporary"
                          ? "border-[var(--green)] bg-[var(--green)]"
                          : "border-[var(--line)] bg-white"
                      }`}
                    >
                      {form.plateType === "temporary" && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
                          <path d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </span>
                    پلاک موقت
                  </button>
                  {canPostUnplated ? (
                    <button
                      type="button"
                      onClick={() => set("plateType", "none")}
                      className={`relative flex items-center justify-center gap-2 rounded-xl border-[1.5px] py-3.5 px-4 text-[14px] font-bold transition-all ${
                        form.plateType === "none"
                          ? "border-[var(--green)] bg-[var(--green-pale)] text-[var(--green-text)] shadow-[0_0_0_3px_var(--green-pale)]"
                          : "border-[var(--line)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--brass-light)]"
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          form.plateType === "none"
                            ? "border-[var(--green)] bg-[var(--green)]"
                            : "border-[var(--line)] bg-white"
                        }`}
                      >
                        {form.plateType === "none" && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
                            <path d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </span>
                      بدون پلاک
                    </button>
                  ) : null}
                </div>
                <p className="text-[12.5px] text-[var(--muted)] mt-2.5">
                  {canPostUnplated
                    ? "نمایشگاه‌های داخل منطقه آزاد می‌توانند پلاک دائم، موقت یا بدون پلاک ثبت کنند."
                    : isDealerPoster
                    ? "گزینه بدون پلاک فقط برای نمایشگاه‌های داخل خود منطقه آزاد فعال است."
                    : "در مناطق آزاد، خودروها می‌توانند پلاک دائم یا پلاک موقت داشته باشند."}
                </p>
              </div>
            )}
          </section>
        )}

        {/* STEP 2 — تصاویر */}
        {step === 2 && (
          <section className="animate-[fadein_0.2s_ease]">
            <div className="mb-5">
              <h2 className="text-[21px] font-extrabold text-[var(--text)]">تصاویر خودرو</h2>
              <p className="text-[13.5px] text-[var(--muted)] mt-1.5">
                حداقل ۱ و حداکثر ۱۲ عکس. اولین عکس به‌عنوان تصویر اصلی آگهی نمایش داده می‌شود.
              </p>
              {serverImageLocked && (
                <div
                  role="status"
                  data-images-locked
                  className="mt-3 rounded-lg border border-[#e8c99a] bg-[#fbf6ee] px-3 py-2 text-[12.5px] text-[#6b4e2e]"
                >
                  {discardingServerWorkflow ? (
                    <div role="alertdialog" aria-label="تأیید شروع آگهی جدید" className="mt-2">
                      <p data-discard-confirm-note>
                        با شروع آگهی جدید، فقط ارتباط این مرورگر با پیش‌نویس سرور قطع می‌شود؛ نه پیش‌نویس و
                        نه تصاویر سرور حذف یا بایگانی نمی‌شوند و از پنل قابل مدیریت می‌مانند.
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-action="discard-workflow-confirm"
                          onClick={confirmDiscardServerWorkflow}
                          className="rounded-lg bg-[var(--red-text)] px-3 py-1.5 text-[12px] font-bold text-white"
                        >
                          بله، آگهی جدید شروع شود
                        </button>
                        <button
                          type="button"
                          data-action="discard-workflow-cancel"
                          onClick={() => setDiscardingServerWorkflow(false)}
                          className="rounded-lg border border-[#6b4e2e] bg-white px-3 py-1.5 text-[12px] font-bold text-[#6b4e2e]"
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-action="discard-workflow"
                      onClick={() => setDiscardingServerWorkflow(true)}
                      className="mt-2 rounded-lg border border-[#6b4e2e] bg-white px-3 py-1.5 text-[12px] font-bold text-[#6b4e2e]"
                    >
                      شروع آگهی جدید
                    </button>
                  )}
                </div>
              )}
            </div>
            <SellerImageUploadField
              id={WIZARD_FIELD_IDS.images}
              ariaInvalid={Boolean(imagesError)}
              ariaDescribedBy={
                imagesError ? wizardFieldErrorId("images") : undefined
              }
              imageCount={form.images.length}
              onFiles={handleFiles}
              disabled={serverImageLocked}
            />
            {imagesError && (
              <p
                id={wizardFieldErrorId("images")}
                role="alert"
                data-error-field="images"
                data-error-code={imagesError.code}
                className="mt-2 text-[12px] font-semibold text-[var(--red-text)] leading-relaxed"
              >
                {imagesError.message}
              </p>
            )}
            {form.images.length > 1 && (
              <p className="md:hidden mt-3 text-[12.5px] text-[var(--muted)] text-center">
                برای جابه‌جایی، روی عکس انگشت را نگه دارید، سپس روی عکس دیگر بکشید و رها کنید.
              </p>
            )}
            {touchPos && dragImgIdx !== null && form.images[dragImgIdx] && typeof document !== "undefined" &&
              createPortal(
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={ghostRef}
                  src={form.images[dragImgIdx]}
                  alt=""
                  className="fixed left-0 top-0 pointer-events-none z-[10000] w-[88px] h-[66px] object-cover rounded-xl shadow-[0_10px_28px_rgba(0,0,0,0.35)] opacity-90"
                  style={{
                    transform: `translate3d(${touchPos.x - 44}px, ${touchPos.y - 80}px, 0) scale(1.04)`,
                    willChange: "transform",
                  }}
                />,
                document.body
              )}
            {form.images.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 mt-4">
                {form.images.map((src, i) => (
                  <div
                    key={`${i}-${src.slice(0, 32)}`}
                    data-img-idx={i}
                    draggable={!isCoarse}
                    onContextMenu={(e) => { if (isCoarse) e.preventDefault(); }}
                    onDragStart={() => setDragImgIdx(i)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragImgIdx !== null) moveImage(dragImgIdx, i);
                      setDragImgIdx(null);
                    }}
                    onDragEnd={() => setDragImgIdx(null)}
                    onPointerDown={(e) => { if (isCoarse && form.images.length > 1) onTilePointerDown(e, i); }}
                    onPointerMove={(e) => { if (isCoarse) onTilePointerMove(e); }}
                    onPointerUp={() => { if (isCoarse) endHandleDrag(true); }}
                    onPointerCancel={() => { if (isCoarse) endHandleDrag(false); }}
                    className="group relative flex flex-col select-none [-webkit-touch-callout:none] max-md:[touch-action:none]"
                  >
                    <div
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border bg-[var(--paper)] cursor-grab active:cursor-grabbing transition-all duration-200 max-md:duration-75 ${
                        dragImgIdx === i
                          ? "border-[var(--green)] opacity-60 scale-[0.97]"
                          : touchOver === i
                            ? "border-[var(--green)] ring-2 ring-[var(--green)]/40 scale-[1.03]"
                            : "border-[var(--line)]"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="w-full h-full object-cover pointer-events-none" />
                      {i === 0 && (
                        <span className="absolute top-1.5 end-1.5 bg-[var(--brass)] text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                          تصویر اصلی
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeImage(i)}
                        className="absolute top-1.5 start-1.5 w-[22px] h-[22px] rounded-full bg-black/65 text-white items-center justify-center hover:bg-[var(--red-text)] hidden group-hover:flex max-md:flex max-md:w-[18px] max-md:h-[18px]"
                        aria-label="حذف"
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="max-md:w-[8px] max-md:h-[8px]">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* STEP 3 — مشخصات + فنی + امکانات */}
        {step === 3 && (
          <section className="animate-[fadein_0.2s_ease] space-y-8">
            <div>
              <h2 className="text-[21px] font-extrabold text-[var(--text)]">مشخصات خودرو</h2>
              <p className="text-[13.5px] text-[var(--muted)] mt-1.5">
                {isEditMode
                  ? "برند، مدل و سال ساخت قفل‌اند. بقیه مشخصات را می‌توانید ویرایش کنید."
                  : "برند و مدل را از فهرست انتخاب کنید. با انتخاب کامل نسل و واریانت، نوع سوخت، گیربکس، نوع بدنه و تعداد سیلندر فقط در صورت تطابق دقیق پر می‌شوند؛ بقیه موارد را خودتان وارد کنید."}
              </p>
            </div>

            {/* فیلدهای اصلی که کاربر پر می‌کند */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field
                label="برند"
                required
                htmlFor={WIZARD_FIELD_IDS.brand}
                error={brandError?.message}
                errorId={wizardFieldErrorId("brand")}
                errorField="brand"
                errorCode={brandError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.brand}
                  ariaLabel="برند"
                  invalid={Boolean(brandError)}
                  describedBy={brandError ? wizardFieldErrorId("brand") : undefined}
                  value={form.brand}
                  options={brandOptions}
                  placeholder="انتخاب برند"
                  inputPlaceholder="نام برند را بنویسید..."
                  searchable
                  maxLength={80}
                  allowCustom
                  disabled={isEditMode}
                  onChange={(brand) => {
                    if (isEditMode) return;
                    setVehicleSelection((prev) => selectWizardBrand(prev, brand));
                    catalog.handlers.selectMake(brand);
                  }}
                />
              </Field>
              <Field
                label="مدل"
                required
                htmlFor={WIZARD_FIELD_IDS.model}
                error={modelError?.message}
                errorId={wizardFieldErrorId("model")}
                errorField="model"
                errorCode={modelError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.model}
                  ariaLabel="مدل"
                  invalid={Boolean(modelError)}
                  describedBy={modelError ? wizardFieldErrorId("model") : undefined}
                  value={form.model}
                  options={modelsForBrand}
                  disabled={isEditMode || !form.brand}
                  placeholder={form.brand ? "انتخاب مدل" : "ابتدا برند را انتخاب کنید"}
                  inputPlaceholder="نام مدل را بنویسید..."
                  searchable
                  maxLength={100}
                  allowCustom
                  onChange={(model) => {
                    if (isEditMode) return;
                    setVehicleSelection((prev) => selectWizardModel(prev, model));
                    catalog.handlers.selectModel(model);
                  }}
                />
              </Field>
              {form.brand && form.model && vehicleResolution.backend.status === "mapped" && (
                <p
                  role="status"
                  data-testid="wizard-vehicle-mapped"
                  className="sm:col-span-2 rounded-[10px] border border-[var(--green)]/30 bg-[var(--green-pale)] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[var(--green-text)]"
                >
                  این خودرو در کاتالوگ سرور پشتیبانی می‌شود.
                </p>
              )}
              {autoFillConflicts.length > 0 && (
                <p
                  role="status"
                  data-testid="wizard-auto-fill-conflict-warning"
                  className="sm:col-span-2 rounded-[10px] border border-[var(--brass)]/40 bg-[var(--paper)] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[var(--text)]"
                >
                  مقادیر دستی شما با مشخصات مرجع انتخابی متفاوت است:{" "}
                  {autoFillConflicts
                    .map((field) => WIZARD_AUTO_FILL_FIELD_LABELS[field])
                    .join("، ")}
                  . مقدار دستی شما حفظ شد.
                </p>
              )}
              {vehicleResolution.status === "resolved" && autoFillUnavailable.length > 0 && (
                <p
                  role="status"
                  data-testid="wizard-auto-fill-unavailable"
                  className="sm:col-span-2 rounded-[10px] border border-[var(--line)] bg-[var(--paper)] px-3.5 py-3 text-[12.5px] font-medium leading-relaxed text-[var(--muted)]"
                >
                  برای این فیلدها مقدار مرجع قابل استفاده وجود ندارد و مقدار فعلی حفظ می‌شود:{" "}
                  {autoFillUnavailable
                    .map((entry) => WIZARD_AUTO_FILL_FIELD_LABELS[entry.field])
                    .join("، ")}
                </p>
              )}
              {!isEditMode && vehicleResolution.generationOptions.length > 1 && (
                <Field label="نسل خودرو" hint="بازه سال / نسل" required htmlFor="wizard-generation">
                  <SelectOrCustom
                    id="wizard-generation"
                    ariaLabel="نسل خودرو"
                    value={vehicleResolution.selectedRecord?.modelKey ?? ""}
                    options={vehicleResolution.generationOptions.map((option) => option.label)}
                    placeholder="انتخاب نسل"
                    inputPlaceholder="نام نسل را بنویسید..."
                    searchable
                    maxLength={80}
                    allowCustom={false}
                    onChange={(label) => {
                      const generation = vehicleResolution.generationOptions.find(
                        (option) => option.label === label,
                      );
                      if (!generation) return;
                      setVehicleSelection((prev) =>
                        selectWizardGeneration(prev, generation.key),
                      );
                      setForm((prev) => (prev.trim ? { ...prev, trim: "" } : prev));
                    }}
                  />
                </Field>
              )}
              {!isEditMode &&
                vehicleResolution.selectedRecord &&
                vehicleResolution.variantOptions.length > 0 && (
                  <Field
                    label="واریانت موتور"
                    required={vehicleResolution.variantRequired}
                    htmlFor="wizard-variant"
                  >
                    <SelectOrCustom
                      id="wizard-variant"
                      ariaLabel="واریانت موتور"
                      value={vehicleSelection.variantMatch ?? ""}
                      options={[...vehicleResolution.variantOptions]}
                      disabled={!vehicleResolution.selectedRecord}
                      placeholder={
                        vehicleResolution.variantRequired
                          ? "انتخاب واریانت الزامی است"
                          : "انتخاب واریانت"
                      }
                      inputPlaceholder="نام واریانت را بنویسید..."
                      searchable
                      maxLength={60}
                      allowCustom={false}
                      onChange={(variant) => {
                        setVehicleSelection((prev) => selectWizardVariant(prev, variant));
                      }}
                    />
                  </Field>
                )}
              <Field label="تریم">
                <SelectOrCustom
                  value={form.trim}
                  options={[...vehicleResolution.trimOptions]}
                  disabled={isEditMode ? !form.model : !vehicleResolution.selectedRecord}
                  placeholder={
                    isEditMode
                      ? "انتخاب تریم"
                      : vehicleResolution.selectedRecord
                        ? "انتخاب تریم"
                        : vehicleResolution.status === "needs_generation"
                          ? "ابتدا نسل را انتخاب کنید"
                          : "ابتدا مدل را انتخاب کنید"
                  }
                  inputPlaceholder="نام تریم را بنویسید..."
                  searchable
                  maxLength={20}
                  onChange={(trim) => set("trim", trim)}
                />
              </Field>
              <Field
                label="سال ساخت"
                required
                htmlFor={WIZARD_FIELD_IDS.year}
                error={yearError?.message}
                errorId={wizardFieldErrorId("year")}
                errorField="year"
                errorCode={yearError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.year}
                  ariaLabel="سال ساخت"
                  invalid={Boolean(yearError)}
                  describedBy={yearError ? wizardFieldErrorId("year") : undefined}
                  value={form.year}
                  options={Array.from({ length: 31 }, (_, i) => toFa(MAX_YEAR - i))}
                  placeholder="سال ساخت"
                  inputPlaceholder="سال را بنویسید..."
                  disabled={isEditMode}
                  onChange={(year) => {
                    if (isEditMode) return;
                    set("year", year);
                  }}
                />
              </Field>
              {yearRangeWarning && (
                <p
                  role="status"
                  data-testid="wizard-year-range-warning"
                  className="sm:col-span-2 rounded-[10px] border border-[var(--brass)]/40 bg-[var(--paper)] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[var(--text)]"
                >
                  {yearRangeWarning.message}
                </p>
              )}
              <Field label="وضعیت خودرو" required htmlFor={WIZARD_FIELD_IDS.condition}>
                <ConditionSelector
                  id={WIZARD_FIELD_IDS.condition}
                  errorId={wizardFieldErrorId("condition")}
                  value={form.condition}
                  onChange={(condition) => set("condition", condition)}
                  error={conditionError?.message}
                  errorCode={conditionError?.code}
                />
              </Field>
              <Field
                label="نوع سوخت"
                required
                htmlFor={WIZARD_FIELD_IDS.fuel}
                error={fuelError?.message}
                errorId={wizardFieldErrorId("fuel")}
                errorField="fuel"
                errorCode={fuelError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.fuel}
                  ariaLabel="نوع سوخت"
                  invalid={Boolean(fuelError)}
                  describedBy={fuelError ? wizardFieldErrorId("fuel") : undefined}
                  value={form.fuel}
                  options={["بنزین", "هیبرید", "پلاگین هیبرید", "دیزل", "برقی"]}
                  placeholder="انتخاب کنید"
                  inputPlaceholder="نوع سوخت را بنویسید..."
                  maxLength={20}
                  onChange={(fuel) => setAutoFillManagedField("fuel", fuel)}
                />
                <AutoFillFieldHint
                  field="fuel"
                  owner={autoFillTracking.fuel.owner}
                  conflict={autoFillConflicts.includes("fuel")}
                />
              </Field>
              <Field
                label="تعداد سیلندر"
                required
                htmlFor={WIZARD_FIELD_IDS.cylinders}
                error={cylindersError?.message}
                errorId={wizardFieldErrorId("cylinders")}
                errorField="cylinders"
                errorCode={cylindersError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.cylinders}
                  ariaLabel="تعداد سیلندر"
                  invalid={Boolean(cylindersError)}
                  describedBy={cylindersError ? wizardFieldErrorId("cylinders") : undefined}
                  value={form.cylinders}
                  options={getCylinderOptions(form.brand, form.model)}
                  placeholder="انتخاب کنید"
                  inputPlaceholder="تعداد سیلندر را بنویسید..."
                  maxLength={10}
                  onChange={(cylinders) => setAutoFillManagedField("cylinders", cylinders)}
                />
                <AutoFillFieldHint
                  field="cylinders"
                  owner={autoFillTracking.cylinders.owner}
                  conflict={autoFillConflicts.includes("cylinders")}
                />
              </Field>
              <Field
                label="استاندارد منطقه‌ای"
                required
                htmlFor={WIZARD_FIELD_IDS.regional}
                error={regionalError?.message}
                errorId={wizardFieldErrorId("regional")}
                errorField="regional"
                errorCode={regionalError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.regional}
                  ariaLabel="استاندارد منطقه‌ای"
                  invalid={Boolean(regionalError)}
                  describedBy={regionalError ? wizardFieldErrorId("regional") : undefined}
                  value={form.regional}
                  options={[...REGIONAL_SPECS]}
                  placeholder="استاندارد منطقه‌ای"
                  inputPlaceholder="بنویسید..."
                  forceDown
                  onChange={(regional) => set("regional", regional)}
                />
              </Field>
              <Field
                label="رنگ بدنه"
                required
                htmlFor={WIZARD_FIELD_IDS.color}
                error={colorError?.message}
                errorId={wizardFieldErrorId("color")}
                errorField="color"
                errorCode={colorError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.color}
                  ariaLabel="رنگ بدنه"
                  invalid={Boolean(colorError)}
                  describedBy={colorError ? wizardFieldErrorId("color") : undefined}
                  value={form.color}
                  options={[...COLORS]}
                  placeholder="رنگ را انتخاب کنید"
                  inputPlaceholder="رنگ را بنویسید..."
                  showColor
                  maxLength={LISTING_COLOR_MAX_CODE_POINTS}
                  forceDown
                  onChange={(color) => set("color", color)}
                />
                <div className="flex justify-end mt-1">
                  <span
                    className={`text-[11.5px] tabular-nums ${
                      colorTooLong
                        ? "text-[var(--red-text)] font-semibold"
                        : "text-[var(--muted)]"
                    }`}
                  >
                    {toFa(colorCodePoints)} / {toFa(LISTING_COLOR_MAX_CODE_POINTS)}
                  </span>
                </div>
              </Field>
            </div>

            {/* مشخصات فنی — همان استایل فیلدهای بالا */}
            <div data-testid="wizard-technical-fields">
              <h3 className="text-[18px] font-extrabold text-[var(--text)]">
                مشخصات فنی{" "}
                <span className="text-[14px] font-semibold text-[var(--muted)]">(اختیاری)</span>
              </h3>
              <p className="text-[12.5px] text-[var(--muted)] font-medium mt-1 mb-4">
                اختیاری — این مشخصات در آگهی ذخیره می‌شوند. مقادیر خودکار فقط از رکورد دقیق انتخاب‌شده پر می‌شوند و قابل ویرایش‌اند؛ مقدار دستی شما حفظ می‌شود.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Field label="حجم موتور">
                  <SelectOrCustom
                    value={form.engine}
                    options={
                      getEngineOptions(form.brand, form.model).length > 0
                        ? getEngineOptions(form.brand, form.model)
                        : ["۱.۰ لیتر", "۱.۵ لیتر توربو", "۲.۰ لیتر توربو", "۲.۵ لیتر", "۳.۰ لیتر توربو", "۳.۵ لیتر V6", "۴.۰ لیتر V8", "برقی"]
                    }
                    placeholder="انتخاب کنید"
                    inputPlaceholder="مثلاً ۲.۰ لیتر توربو"
                    maxLength={20}
                    onChange={(engine) => setTechnicalManagedField("engine", engine)}
                  />
                </Field>
                <Field label="گیربکس">
                  <SelectOrCustom
                    value={form.gear}
                    options={["اتوماتیک", "اتوماتیک دوکلاچه", "دستی", "CVT"]}
                    placeholder="انتخاب کنید"
                    inputPlaceholder="نوع گیربکس را بنویسید..."
                    maxLength={20}
                    onChange={(gear) => setAutoFillManagedField("gear", gear)}
                  />
                  <AutoFillFieldHint
                    field="gear"
                    owner={autoFillTracking.gear.owner}
                    conflict={autoFillConflicts.includes("gear")}
                  />
                </Field>
                <Field label="قدرت موتور">
                  <input
                    value={form.hp}
                    onChange={(e) =>
                      setTechnicalManagedField("hp", onlyDigits(e.target.value).slice(0, 4))
                    }
                    placeholder="مثلاً ۲۵۵"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={4}
                    className={inputCls}
                  />
                </Field>
                <Field label="سیستم رانش">
                  <SelectOrCustom
                    value={form.drive}
                    options={["جلو", "عقب", "چهارچرخ‌محرک", "دو دیفرانسیل"]}
                    placeholder="انتخاب کنید"
                    inputPlaceholder="سیستم رانش را بنویسید..."
                    maxLength={20}
                    onChange={(drive) => setTechnicalManagedField("drive", drive)}
                  />
                </Field>
                <Field label="گشتاور">
                  <input
                    value={form.torque}
                    onChange={(e) =>
                      setTechnicalManagedField("torque", onlyDigits(e.target.value).slice(0, 4))
                    }
                    placeholder="مثلاً ۳۷۰"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={4}
                    className={inputCls}
                  />
                </Field>
                <Field label="تعداد در">
                  <SelectOrCustom
                    value={form.doors}
                    options={["۲", "۳", "۴", "۵"]}
                    placeholder="تعداد در"
                    inputPlaceholder="بنویسید..."
                    onChange={(doors) => setTechnicalManagedField("doors", doors)}
                  />
                </Field>
                <Field label="ظرفیت سرنشین">
                  <SelectOrCustom
                    value={form.seating}
                    options={["۲", "۴", "۵", "۶", "۷", "۸", "۹"]}
                    placeholder="ظرفیت سرنشین"
                    inputPlaceholder="بنویسید..."
                    onChange={(seating) => setTechnicalManagedField("seating", seating)}
                  />
                </Field>
                <Field label="نوع بدنه">
                  <SelectOrCustom
                    value={catalog.bodyTypeDisplay.label}
                    options={pickCatalogOptions(
                      catalog.resources.bodyTypes.status,
                      catalog.options.bodyTypes,
                      BODY_TYPES.map((b) => b.label),
                    )}
                    placeholder="نوع بدنه"
                    inputPlaceholder="بنویسید..."
                    disabled={catalog.resources.bodyTypes.status === "loading"}
                    onChange={(label) => catalog.handlers.selectBodyType(label)}
                  />
                  <CatalogPickerStatus
                    count={catalog.resources.bodyTypes.data.length}
                    status={catalog.resources.bodyTypes.status}
                    onRetry={catalog.resources.bodyTypes.retry}
                    emptyText="نوع بدنه‌ای برای این دسته ثبت نشده است؛ می‌توانید دستی بنویسید."
                  />
                  {catalog.legacy.bodyType && (
                    <LegacyCatalogHint value={catalog.bodyTypeDisplay.label} />
                  )}
                  <AutoFillFieldHint
                    field="bodyType"
                    owner={autoFillTracking.bodyType.owner}
                    conflict={autoFillConflicts.includes("bodyType")}
                  />
                </Field>
                <Field label="ابعاد (طول×عرض×ارتفاع)">
                  <input
                    value={form.dimensions}
                    onChange={(e) => setTechnicalManagedField("dimensions", e.target.value)}
                    placeholder="مثلاً ۴۵۰۰×۱۸۰۰×۱۴۵۰ میلی‌متر"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
                <Field label="فاصله محوری">
                  <input
                    value={form.wheelbase}
                    onChange={(e) => setTechnicalManagedField("wheelbase", e.target.value)}
                    placeholder="مثلاً ۲۷۰۰ میلی‌متر"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
                <Field label="وزن">
                  <input
                    value={form.weight}
                    onChange={(e) => setTechnicalManagedField("weight", e.target.value)}
                    placeholder="مثلاً ۱۳۰۰ کیلوگرم"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
                <Field label="حجم صندوق">
                  <input
                    value={form.trunk}
                    onChange={(e) => setTechnicalManagedField("trunk", e.target.value)}
                    placeholder="مثلاً ۴۳۰ لیتر"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
                <Field label="مصرف سوخت">
                  <input
                    value={form.consumption}
                    onChange={(e) => setTechnicalManagedField("consumption", e.target.value)}
                    placeholder="مثلاً ۶.۵ لیتر در ۱۰۰ کیلومتر"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
                <Field label="نسل">
                  <input
                    value={form.generation}
                    onChange={(e) => setTechnicalManagedField("generation", e.target.value)}
                    placeholder="مثلاً نسل دوم"
                    maxLength={80}
                    className={inputCls}
                  />
                </Field>
              </div>
            </div>

            {/* پیشنهادهای فنی مرجع — فقط مسیر ساخت سرور کاربر عادی */}
            {/* امکانات */}
            <div>
              <div className="mb-1">
                <h3 className="text-[18px] font-extrabold text-[var(--text)]">
                  امکانات{" "}
                  <span className="text-[14px] font-semibold text-[var(--muted)]">(اختیاری)</span>
                </h3>
                <p className="text-[12.5px] text-[var(--muted)] font-medium mt-1">
                  اختیاری — امکانات انتخاب‌شده همراه آگهی ذخیره می‌شوند.
                </p>
                <p className="text-[12.5px] text-[var(--muted)] mt-1">
                  نیمه‌فول یا فول را بزنید، یا هر مورد را جدا انتخاب کنید — دوباره بزنید تا برداشته شود
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 mt-4">
                {([
                  { id: "semi" as const, label: "نیمه‌فول", desc: `${toFa(FEATURE_PACK_SEMI.length)} مورد رایج`, features: FEATURE_PACK_SEMI },
                  { id: "full" as const, label: "فول آپشن", desc: `${toFa(FEATURE_PACK_FULL.length)} مورد کامل`, features: FEATURE_PACK_FULL },
                ]).map((pack) => {
                  const active = detectFeaturePack(form.features) === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => {
                        setFeaturesAutoTracking({ owner: "manual", autoValue: [] });
                        setForm((p) => ({
                          ...p,
                          features: active ? [] : [...pack.features],
                        }));
                      }}
                      className={`text-right rounded-2xl border px-4 py-3.5 transition-all ${
                        active
                          ? "border-[var(--green)] bg-[var(--green-pale)] shadow-sm"
                          : "border-[var(--line)] bg-white hover:border-[var(--muted)]"
                      }`}
                    >
                      <div className={`text-[14.5px] font-extrabold ${active ? "text-[var(--green)]" : "text-[var(--text)]"}`}>
                        {pack.label}
                      </div>
                      <div className="text-[12px] text-[var(--muted)] mt-1">{pack.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 mt-4">
                {ALL_FEATURES.map((f) => {
                  const active = form.features.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFeature(f)}
                      className={`px-3.5 py-2 rounded-full border text-[13px] font-medium transition-colors ${
                        active
                          ? "border-[var(--green)] bg-[var(--green-pale)] text-[var(--green)] font-bold"
                          : "border-[var(--line)] bg-white hover:border-[var(--muted)] text-[var(--text)]"
                      }`}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>

              {/* نوشتن دستی */}
              <div className="flex gap-2 mt-4">
                <input
                  value={customFeature}
                  onChange={(e) => setCustomFeature(e.target.value.slice(0, 30))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const v = customFeature.trim().slice(0, 30);
                      if (!v) return;
                      setFeaturesAutoTracking({ owner: "manual", autoValue: [] });
                      setForm((p) =>
                        p.features.includes(v)
                          ? p
                          : { ...p, features: [...p.features, v] }
                      );
                      setCustomFeature("");
                    }
                  }}
                  placeholder="امکانات دیگر را بنویسید..."
                  maxLength={30}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = customFeature.trim();
                    if (!v) return;
                    setFeaturesAutoTracking({ owner: "manual", autoValue: [] });
                    setForm((p) =>
                      p.features.includes(v)
                        ? p
                        : { ...p, features: [...p.features, v] }
                    );
                    setCustomFeature("");
                  }}
                  className="shrink-0 px-4 rounded-[10px] bg-[var(--green)] text-white text-[13px] font-bold hover:bg-[var(--green-light)]"
                >
                  افزودن
                </button>
              </div>

              {form.features.some((f) => !ALL_FEATURES.includes(f)) && (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {form.features
                    .filter((f) => !ALL_FEATURES.includes(f))
                    .map((f) => (
                      <span
                        key={f}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--green-pale)] border border-[var(--green)]/30 text-[12px] text-[var(--green)] font-semibold"
                      >
                        {f}
                        <button
                          type="button"
                          onClick={() => toggleFeature(f)}
                          className="text-[var(--muted)] hover:text-[var(--red-text)] text-[14px] leading-none"
                          aria-label="حذف"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* STEP 4 — جزئیات آگهی */}
        {step === 4 && (
          <section className="animate-[fadein_0.2s_ease] space-y-6 step4-labels">
            <div>
              <h2 className="text-[21px] font-extrabold text-[var(--text)]">جزئیات آگهی</h2>
              <p className="text-[13.5px] text-[var(--muted)] mt-1.5">
                قیمت، کارکرد، وضعیت و متن آگهی را وارد کنید.
              </p>
            </div>

            <Field label="عنوان آگهی" required htmlFor={WIZARD_FIELD_IDS.title}>
              <input
                id={WIZARD_FIELD_IDS.title}
                value={form.title}
                onChange={(e) => set("title", toFa(e.target.value))}
                placeholder="مثلاً لندکروزر GXR ۲۰۲۳ صفر"
                data-max-code-points={LISTING_TITLE_MAX_CODE_POINTS}
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? wizardFieldErrorId("title") : undefined}
                className={`${inputCls} text-right placeholder:text-right ${
                  titleTooShort || titleTooLong
                    ? "border-[var(--red-text)] focus:border-[var(--red-text)]"
                    : ""
                }`}
              />
              <div className="flex items-center justify-between mt-1 gap-2">
                {titleError ? (
                  <span
                    id={wizardFieldErrorId("title")}
                    role="alert"
                    data-error-field="title"
                    data-error-code={titleError.code}
                    className="text-[12px] font-semibold text-[var(--red-text)]"
                  >
                    {titleError.message}
                  </span>
                ) : (
                  <span />
                )}
                <span
                  className={`text-[11.5px] tabular-nums shrink-0 ${
                    titleTooLong
                      ? "text-[var(--red-text)] font-semibold"
                      : titleTooShort
                        ? "text-[var(--red-text)] font-semibold"
                        : "text-[var(--muted)]"
                  }`}
                >
                  {toFa(titleCodePoints)} / {toFa(LISTING_TITLE_MAX_CODE_POINTS)}
                </span>
              </div>
            </Field>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor={WIZARD_FIELD_IDS.price}
                  className="text-[14px] font-bold text-[var(--text)]"
                >
                  قیمت <span className="text-[var(--red-text)]">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowRates((v) => !v)}
                  className="text-[12.5px] font-semibold text-[var(--green)] hover:underline"
                >
                  نرخ ارز
                </button>
              </div>

              {showRates && (
                <div className="mb-3 rounded-xl border border-[var(--line)] bg-[var(--card)] overflow-hidden shadow-sm">
                  <div className="px-4 py-2.5 bg-[var(--paper)] border-b border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)]">
                    نرخ تبدیل به تومان
                  </div>
                  <div className="divide-y divide-[var(--line)]">
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-[13.5px] text-[var(--text)]">دلار آمریکا</span>
                      <span className="text-[15px] font-medium text-[var(--ink)] tracking-wide tabular-nums inline-flex flex-row-reverse items-baseline gap-1.5" dir="ltr">
                        {toFaGrouped(rates.usd)}{" "}
                        <span className="text-[12px] text-[var(--muted)]">تومان</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-[13.5px] text-[var(--text)]">درهم امارات</span>
                      <span className="text-[15px] font-medium text-[var(--ink)] tracking-wide tabular-nums inline-flex flex-row-reverse items-baseline gap-1.5" dir="ltr">
                        {toFaGrouped(rates.aed)}{" "}
                        <span className="text-[12px] text-[var(--muted)]">تومان</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 mb-2">
                {(
                  [
                    { id: "toman" as const, label: "تومان" },
                    { id: "usd" as const, label: "دلار" },
                    { id: "aed" as const, label: "درهم" },
                    { id: "negotiable" as const, label: "توافقی" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPriceCurrency(c.id)}
                    className={`px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors ${
                      form.priceCurrency === c.id
                        ? "bg-[var(--green)] border-[var(--green)] text-white"
                        : "bg-white border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {form.priceCurrency !== "negotiable" ? (
                <>
                  <label
                    className={`flex items-center px-3.5 py-[11px] border-[1.5px] rounded-[10px] bg-[var(--card)] focus-within:border-[var(--green)] transition-colors cursor-text ${
                      priceError ? "border-[var(--red-text)]" : "border-[var(--line)]"
                    }`}
                  >
                    <input
                      id={WIZARD_FIELD_IDS.price}
                      type="text"
                      inputMode="numeric"
                      value={form.priceInput ? toFaGrouped(form.priceInput) : ""}
                      onChange={(e) => setPriceInput(e.target.value)}
                      onBlur={commitPrice}
                      aria-invalid={priceError ? true : undefined}
                      aria-describedby={priceError ? wizardFieldErrorId("price") : undefined}
                      placeholder={
                        form.priceCurrency === "toman"
                          ? "مثلاً ۴٬۲۰۰٬۰۰۰٬۰۰۰"
                          : form.priceCurrency === "usd"
                            ? "مثلاً ۵۰٬۰۰۰"
                            : "مثلاً ۱۸۰٬۰۰۰"
                      }
                      className="w-full min-w-0 p-0 text-[13.5px] max-md:text-[16px] outline-none bg-transparent text-[var(--text)] text-right placeholder:text-right placeholder:text-[var(--muted)]"
                    />
                  </label>

                  {form.priceCurrency !== "toman" && (
                    <>
                      {form.priceInput && form.price && (
                        <p className="mt-2 text-[13.5px] font-medium text-[var(--ink)] text-right tracking-wide">
                          {toFaGrouped(form.priceInput)}{" "}
                          {form.priceCurrency === "usd" ? "دلار" : "درهم"} معادل{" "}
                          <span className="text-[var(--green-text)]">
                            {tomanToFaWords(Number(form.price))} تومان
                          </span>
                        </p>
                      )}
                      <p className="mt-1.5 text-[12px] text-[var(--muted)] leading-relaxed text-right">
                        (قیمت نهایی آگهی همیشه به تومان ثبت و نمایش داده می‌شود و با به‌روزرسانی نرخ ارز، معادل آن خودکار تغییر می‌کند)
                      </p>
                    </>
                  )}
                  {form.priceCurrency === "toman" && form.priceInput && form.price && (
                    <p className="mt-1.5 text-[13.5px] font-medium text-[var(--ink)] text-right tracking-wide">
                      {tomanToFaWords(Number(form.price))} تومان
                    </p>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-3 space-y-1.5">
                  <p className="text-[13px] text-[var(--text)]">
                    قیمت این آگهی به‌صورت <span className="font-semibold">توافقی</span> ثبت می‌شود.
                  </p>
                  <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                    آگهی‌هایی که قیمت مشخص دارند معمولاً بازدید و تماس بیشتری می‌گیرند؛ اگر ممکن است، قیمت پیشنهادی وارد کنید.
                  </p>
                </div>
              )}
              {priceError && (
                <p
                  id={wizardFieldErrorId("price")}
                  role="alert"
                  data-error-field="price"
                  data-error-code={priceError.code}
                  className="mt-2 text-[12px] font-semibold text-[var(--red-text)] leading-relaxed"
                >
                  {priceError.message}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field
                label="کارکرد (کیلومتر)"
                required
                htmlFor={WIZARD_FIELD_IDS.km}
                error={kmError?.message}
                errorId={wizardFieldErrorId("km")}
                errorField="km"
                errorCode={kmError?.code}
              >
                <input
                  id={WIZARD_FIELD_IDS.km}
                  type="text"
                  inputMode="numeric"
                  aria-invalid={kmError ? true : undefined}
                  aria-describedby={kmError ? wizardFieldErrorId("km") : undefined}
                  value={form.km === "" ? "" : form.km === "0" ? toFa("0") : toFaGrouped(form.km)}
                  onChange={(e) => {
                    const digits = onlyDigits(e.target.value).slice(0, 7);
                    const n = Number(digits);
                    set("km", Number.isFinite(n) && n > 1_000_000 ? "1000000" : digits);
                  }}
                  placeholder="مثلاً ۴۵٬۰۰۰"
                  maxLength={9}
                  className={`${inputCls} text-right placeholder:text-right`}
                />
              </Field>
              <Field
                label="وضعیت بدنه"
                required
                htmlFor={WIZARD_FIELD_IDS.bodyCondition}
                error={bodyConditionError?.message}
                errorId={wizardFieldErrorId("bodyCondition")}
                errorField="bodyCondition"
                errorCode={bodyConditionError?.code}
              >
                <SelectOrCustom
                  id={WIZARD_FIELD_IDS.bodyCondition}
                  ariaLabel="وضعیت بدنه"
                  invalid={Boolean(bodyConditionError)}
                  describedBy={
                    bodyConditionError ? wizardFieldErrorId("bodyCondition") : undefined
                  }
                  value={form.bodyCondition}
                  options={[...BODY_CONDITIONS]}
                  placeholder="انتخاب کنید"
                  inputPlaceholder="وضعیت را بنویسید..."
                  forceDown
                  onChange={(v) => set("bodyCondition", v)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field
                label="شهر"
                required
                htmlFor={WIZARD_FIELD_IDS.city}
                error={cityError?.message}
                errorId={wizardFieldErrorId("city")}
                errorField="city"
                errorCode={cityError?.code}
              >
                {/* استان از کاتالوگ عمومی؛ اختیاری تا رفتار قبلی حفظ شود */}
                {catalog.resources.provinces.status === "ready" &&
                  catalog.resources.provinces.data.length > 0 && (
                    <select
                      value={
                        catalog.resources.provinces.data.find(
                          (province) => province.id === catalog.selection.provinceId,
                        )?.name ?? ""
                      }
                      onChange={(e) => catalog.handlers.selectProvince(e.target.value)}
                      aria-label="استان"
                      className={`${inputCls} mb-2 text-right placeholder:text-right`}
                    >
                      <option value="">استان (اختیاری)</option>
                      {catalog.resources.provinces.data.map((province) => (
                        <option key={province.id} value={province.name}>
                          {province.name}
                        </option>
                      ))}
                    </select>
                  )}
                {catalog.resources.provinces.status === "ready" &&
                  catalog.resources.provinces.data.length === 0 && (
                    <p className="mb-1.5 text-[11.5px] text-[var(--muted)]">
                      استانی در سرور ثبت نشده است.
                    </p>
                  )}
                <CatalogPickerStatus
                  count={catalog.resources.provinces.data.length}
                  status={catalog.resources.provinces.status}
                  onRetry={catalog.resources.provinces.retry}
                  errorText="فهرست استان‌ها از سرور دریافت نشد؛ پیشنهادهای منطقه آزاد نمایش داده می‌شوند."
                  emptyText=""
                />
                {/* فقط موبایل: انتخاب شهر با شیت پایین */}
                <div className="md:hidden">
                  <MobileCitySheet
                    id={WIZARD_CITY_MOBILE_ID}
                    invalid={Boolean(cityError)}
                    describedBy={cityError ? wizardFieldErrorId("city") : undefined}
                    value={form.city}
                    options={
                      catalog.selection.provinceId &&
                      catalog.resources.cities.status === "ready"
                        ? catalog.options.cities
                        : WIZARD_ZONE_CITY_OPTIONS[form.zoneId] || []
                    }
                    onChange={(c) => catalog.handlers.pickCity(c)}
                    maxLength={15}
                  />
                </div>
                <div className="relative max-md:hidden">
                  <input
                    id={WIZARD_FIELD_IDS.city}
                    value={form.city}
                    aria-invalid={cityError ? true : undefined}
                    aria-describedby={cityError ? wizardFieldErrorId("city") : undefined}
                    onChange={(e) => catalog.handlers.typeCity(e.target.value.slice(0, 15))}
                    onFocus={() => setCityFocused(true)}
                    onBlur={() => setCityFocused(false)}
                    placeholder={
                      form.zoneId === "qeshm"
                        ? "مثلاً بندرعباس"
                        : form.zoneId === "kish"
                          ? "مثلاً کیش"
                          : form.zoneId === "anzali"
                            ? "مثلاً بندرانزلی"
                            : "مثلاً بندرعباس"
                    }
                    maxLength={15}
                    autoComplete="off"
                    className={`${inputCls} text-right placeholder:text-right ${
                      cityError ? "border-[var(--red-text)]" : ""
                    }`}
                  />
                  {(() => {
                    if (!cityFocused) return null;
                    const options =
                      catalog.selection.provinceId &&
                      catalog.resources.cities.status === "ready"
                        ? catalog.options.cities
                        : WIZARD_ZONE_CITY_OPTIONS[form.zoneId] || [];
                    if (options.length === 0) return null;
                    const q = normalizeFa(form.city);
                    const list = (
                      q
                        ? options.filter(
                            (c) =>
                              normalizeFa(c).includes(q) &&
                              normalizeFa(c) !== q
                          )
                        : options
                    ).slice(0, 10);
                    if (list.length === 0) return null;
                    return (
                      <div className="absolute inset-x-0 top-full mt-1 z-30 rounded-[10px] border border-[var(--line)] bg-[var(--card)] shadow-[0_8px_24px_rgba(0,0,0,0.12)] overflow-hidden max-h-[240px] overflow-y-auto">
                        {list.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              if (c === "سایر") {
                                catalog.handlers.typeCity("");
                                setCityFocused(true);
                              } else {
                                catalog.handlers.pickCity(c);
                                setCityFocused(false);
                              }
                            }}
                            className="w-full px-3.5 py-2.5 text-right text-[13.5px] text-[var(--text)] hover:bg-[var(--paper)] border-b border-[var(--line)]/60 last:border-b-0"
                          >
                            {c === "سایر" ? "سایر (دستی بنویسید)" : c}
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
                {catalog.selection.provinceId && (
                  <CatalogPickerStatus
                    count={catalog.resources.cities.data.length}
                    status={catalog.resources.cities.status}
                    onRetry={catalog.resources.cities.retry}
                    emptyText="شهری برای این استان ثبت نشده است."
                  />
                )}
                {cityUnavailableMessageText && (
                  <p
                    role="status"
                    data-testid="wizard-city-unavailable"
                    className="mt-1.5 text-[11.5px] font-medium leading-relaxed text-[var(--brass)]"
                  >
                    {cityUnavailableMessageText}
                  </p>
                )}
              </Field>
              <Field label="آدرس" hint="اختیاری">
                <input
                  value={form.address}
                  onChange={(e) => set("address", e.target.value.slice(0, 15))}
                  placeholder="محله یا منطقه"
                  maxLength={15}
                  className={`${inputCls} text-right placeholder:text-right`}
                />
              </Field>
            </div>

            {/* Legacy local/edit only — never part of the server flow */}
            {!serverFlowOnly && form.zoneId === "other" && (
              <Field
                label="پلاک خودرو شما مربوط به کدام شهر است؟"
                htmlFor="wizard-plateLocation"
              >
                <input
                  id="wizard-plateLocation"
                  value={form.plateLocation}
                  onChange={(e) => set("plateLocation", e.target.value.slice(0, 20))}
                  placeholder="مثلاً قصر شیرین"
                  maxLength={20}
                  className={`${inputCls} text-right placeholder:text-right`}
                />
              </Field>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={form.chatEnabled}
              onClick={() => set("chatEnabled", !form.chatEnabled)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-3.5 flex items-center justify-between gap-3 text-right hover:border-[var(--muted)] transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[var(--text)]">چت با خریدار</div>
                <p className="text-[12px] text-[var(--muted)] mt-0.5 leading-relaxed">
                  اگر فعال باشد، دکمه چت روی آگهی نمایش داده می‌شود.
                </p>
              </div>
              <span
                className={`relative shrink-0 w-[48px] h-[28px] rounded-full transition-colors ${
                  form.chatEnabled ? "bg-[var(--green)]" : "bg-[var(--line)]"
                }`}
              >
                <span
                  className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-all ${
                    form.chatEnabled ? "start-[23px]" : "start-[3px]"
                  }`}
                />
              </span>
            </button>

            <div>
              <label
                htmlFor={WIZARD_FIELD_IDS.description}
                className="block text-[14px] font-bold mb-1.5 text-[var(--text)]"
              >
                توضیحات آگهی <span className="text-[var(--red-text)]">*</span>
              </label>
              <textarea
                id={WIZARD_FIELD_IDS.description}
                value={form.description}
                aria-required="true"
                aria-invalid={descriptionError ? true : undefined}
                aria-describedby={
                  descriptionError ? wizardFieldErrorId("description") : undefined
                }
                onChange={(e) => set("description", e.target.value)}
                placeholder="وضعیت فنی، بیمه، سرویس‌ها، مدارک و هر نکته‌ای که خریدار باید بداند..."
                rows={4}
                data-max-code-points={LISTING_DESCRIPTION_MAX_CODE_POINTS}
                className={`${inputCls} resize-y min-h-[110px] text-right placeholder:text-right ${
                  descriptionError ? "border-[var(--red-text)]" : ""
                }`}
              />
              <div className="flex items-center justify-between mt-1 gap-2">
                {descriptionError ? (
                  <span
                    id={wizardFieldErrorId("description")}
                    role="alert"
                    data-error-field="description"
                    data-error-code={descriptionError.code}
                    className="text-[12px] font-semibold text-[var(--red-text)]"
                  >
                    {descriptionError.message}
                  </span>
                ) : (
                  <span />
                )}
                <span className={`text-[11.5px] tabular-nums shrink-0 ${descriptionTooLong ? "text-[var(--red-text)] font-semibold" : "text-[var(--muted)]"}`}>
                  {toFa(descriptionCodePoints)} / {toFa(LISTING_DESCRIPTION_MAX_CODE_POINTS)}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* STEP 5 — بازبینی: فقط کارت آگهی دقیقاً مثل لیست */}
        {step === 5 && (() => {
          const photoCount = Math.max(form.images.length, 1);
          const safeIdx = form.images.length
            ? Math.min(previewPhoto, form.images.length - 1)
            : 0;
          const cityLabel = form.city || zone?.name || "—";
          const addr = form.address?.trim() || "";
          const kmNum = Number(onlyDigits(form.km)) || 0;
          const regionalShort =
            form.regional?.includes("خلیج") || form.regional === "خلیجی (GCC)"
              ? "سفارش خلیج"
              : form.regional || "سفارش خلیج";
          const subtitle =
            form.title?.trim() ||
            `${form.brand} ${form.model} مدل ${form.year ? toFa(form.year) : "—"}`;
          const priceDisplay =
            form.priceCurrency === "negotiable"
              ? "توافقی"
              : form.price
                ? toFa(Number(form.price).toLocaleString("en-US"))
                : "—";
          const maxDots = Math.min(photoCount, 6);

          const formatPhone = (p: string) => {
            const d = onlyDigits(p).slice(0, 11);
            if (!d) return "—";
            if (d.length <= 4) return toFa(d);
            if (d.length <= 7) return toFa(`${d.slice(0, 4)} ${d.slice(4)}`);
            return toFa(`${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`);
          };
          const phoneLabel = formatPhone(accountPhone);

          const scrollToPhoto = (i: number) => {
            const el = previewScrollRef.current;
            if (!el) return;
            const sign = getComputedStyle(el).direction === "rtl" ? -1 : 1;
            el.scrollTo({ left: sign * i * el.clientWidth, behavior: "smooth" });
          };
          const goPrev = () => {
            if (form.images.length <= 1) return;
            scrollToPhoto((safeIdx - 1 + form.images.length) % form.images.length);
          };
          const goNext = () => {
            if (form.images.length <= 1) return;
            scrollToPhoto((safeIdx + 1) % form.images.length);
          };

          return (
            <div className="animate-[fadein_0.2s_ease] pb-4">
              {/* هشدار بازبینی */}
              <div
                role="alert"
                className="mb-5 flex gap-2.5 items-center rounded-[12px] border border-[#e8c99a] bg-[#fbf6ee] px-4 py-3 text-[13.5px] leading-relaxed text-[#6b4e2e]"
              >
                <span className="shrink-0 text-[#c08a3e]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L12.7 3.9a2 2 0 00-3.4 0z" />
                  </svg>
                </span>
                <p className="min-w-0">
                  {/* محدودیت تأیید مدیر موقتاً غیرفعال است.
                      بعداً این متن را به «پس از ثبت، آگهی شما ابتدا برای تأیید بررسی می‌شود و سپس منتشر خواهد شد.» برگردانید. */}
                 پس از ثبت، آگهی شما ابتدا برای تأیید بررسی می‌شود و سپس منتشر خواهد شد. با زدن «قبلی» همه اطلاعات پرشده حفظ می‌مانند.
                </p>
              </div>

              {/* پیش‌بررسی فروشنده — فقط نمایش خطاهای مپر؛ بدون ثبت در سرور */}
              <div className="mb-5">
                <SellerPreflightPanel result={sellerPreflight} />
              </div>

              {/* P4-06.7 — ساخت پیش‌نویس و بارگذاری تصاویر در سرور (فقط نشست کاربر عادی) */}
              {sellerFlow.mode === "SERVER" &&
                sellerSessionAllowsServerActions(sellerSessionState) && (
                <div className="mb-5">
                  <SellerServerSubmitPanel
                    key={`${session.status}:${session.verification}`}
                    form={sellerServerForm}
                    resolved={sellerServerResolved}
                    images={form.images}
                    preflight={sellerPreflight}
                    enabled
                    requireFreshStatus
                  />
                </div>
              )}

              {/* کارت آگهی — بدون تغییر */}
              <section>
              <div className="bg-[var(--card)] border border-[var(--line)] rounded-[14px] overflow-hidden flex flex-col sm:flex-row items-stretch">
                <div
                  className="w-full sm:w-[280px] md:w-[300px] shrink-0 relative flex items-center justify-center select-none min-h-[200px] sm:min-h-0 group max-sm:aspect-[4/3]"
                  style={{
                    background: form.images[safeIdx]
                      ? undefined
                      : "linear-gradient(160deg, #2B313B 0%, #14171C 75%)",
                  }}
                >
                  {form.images.length > 0 && (
                    <div
                      ref={previewScrollRef}
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        if (!el.clientWidth) return;
                        const idx = Math.round(Math.abs(el.scrollLeft) / el.clientWidth);
                        const clamped = Math.min(Math.max(idx, 0), form.images.length - 1);
                        if (clamped !== previewPhoto) setPreviewPhoto(clamped);
                      }}
                      onPointerDown={(e) => {
                        if (e.pointerType !== "mouse" || e.button !== 0) return;
                        const el = e.currentTarget;
                        previewDragRef.current = { x: e.clientX, left: el.scrollLeft };
                        el.style.scrollSnapType = "none";
                        try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                      }}
                      onPointerMove={(e) => {
                        const d = previewDragRef.current;
                        if (!d) return;
                        e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
                      }}
                      onPointerUp={(e) => {
                        const d = previewDragRef.current;
                        if (!d) return;
                        previewDragRef.current = null;
                        const el = e.currentTarget;
                        const w = el.clientWidth || 1;
                        const dx = e.clientX - d.x;
                        const startIdx = Math.round(Math.abs(d.left) / w);
                        let target = startIdx;
                        if (Math.abs(dx) > w * 0.12) target = dx > 0 ? startIdx + 1 : startIdx - 1;
                        target = Math.min(Math.max(target, 0), form.images.length - 1);
                        scrollToPhoto(target);
                        setTimeout(() => { el.style.scrollSnapType = ""; }, 400);
                      }}
                      onPointerCancel={(e) => {
                        if (!previewDragRef.current) return;
                        previewDragRef.current = null;
                        e.currentTarget.style.scrollSnapType = "";
                      }}
                      className="flex absolute inset-0 md:cursor-grab md:active:cursor-grabbing overflow-x-auto snap-x snap-mandatory overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      style={{ WebkitOverflowScrolling: "touch" }}
                    >
                      {form.images.map((src, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={`pv-${i}`}
                          src={src}
                          alt=""
                          draggable={false}
                          className="w-full h-full shrink-0 snap-center snap-always object-cover select-none"
                        />
                      ))}
                    </div>
                  )}
                  {form.images[safeIdx] ? null : (
                    <svg
                      viewBox="0 0 200 100"
                      className="w-[70%] max-w-[200px] opacity-90"
                      fill="none"
                      stroke="#C08A3E"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 68h160" />
                      <path d="M30 68V48l20-22h70l30 18 20 4v20" />
                      <path d="M50 46h60l18 14H55z" />
                      <circle cx="55" cy="70" r="12" />
                      <circle cx="55" cy="70" r="5" fill="#C08A3E" stroke="none" opacity="0.35" />
                      <circle cx="145" cy="70" r="12" />
                      <circle cx="145" cy="70" r="5" fill="#C08A3E" stroke="none" opacity="0.35" />
                    </svg>
                  )}

                  <div className="absolute top-3 start-3 z-10 flex flex-row items-center gap-1.5 hidden">
                    <span className="w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
                      </svg>
                    </span>
                    <span className="w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6 3h12a1 1 0 011 1v17l-7-4-7 4V4a1 1 0 011-1z" />
                      </svg>
                    </span>
                  </div>

                  {/* بج تصویر اصلی — گوشه بالا سمت چپ عکس */}
                  {form.images.length > 0 && (
                    <div className="absolute top-3 end-3 z-10">
                      {safeIdx === 0 ? (
                        <span className="bg-[var(--green)] text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-sm">
                          تصویر اصلی
                        </span>
                      ) : (
                        <span className="bg-black/55 text-white text-[11px] font-medium px-2.5 py-1 rounded-md">
                          عکس {toFa(safeIdx + 1)}
                        </span>
                      )}
                    </div>
                  )}

                  {form.images.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={goPrev}
                        className="absolute start-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/40 text-white flex items-center justify-center max-md:hidden transition-opacity hover:bg-black/60"
                        aria-label="عکس قبلی"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={goNext}
                        className="absolute end-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/40 text-white flex items-center justify-center max-md:hidden transition-opacity hover:bg-black/60"
                        aria-label="عکس بعدی"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <path d="M15 6l-6 6 6 6" />
                        </svg>
                      </button>
                      <div className="absolute inset-0 z-[1] hidden">
                        <div className="flex-1 h-full cursor-pointer" onClick={goPrev} />
                        <div className="flex-1 h-full cursor-pointer" onClick={goNext} />
                      </div>
                    </>
                  )}

                  <div className="absolute bottom-3 start-3 z-10 hidden">
                    <span className="bg-black/65 text-white text-[11px] font-medium px-2 py-1 rounded-md flex items-center gap-1">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                      {toFa(photoCount)}
                    </span>
                  </div>
                  {form.images.length > 0 && (
                    <div className="absolute bottom-3 start-3 z-10">
                      <span className="bg-black/65 text-white text-[11px] font-semibold px-2 py-1 rounded-md tabular-nums">
                        {toFa(safeIdx + 1)} / {toFa(photoCount)}
                      </span>
                    </div>
                  )}

                  {form.images.length > 1 && (
                    <div className="absolute bottom-3 inset-x-0 z-10 flex justify-center gap-1 max-md:pointer-events-none">
                      {Array.from({ length: maxDots }).map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => scrollToPhoto(i)}
                          className={`w-1.5 h-1.5 rounded-full transition-colors ${
                            i === safeIdx % maxDots ? "bg-white" : "bg-white/40"
                          }`}
                          aria-label={i === 0 ? "تصویر اصلی" : `عکس ${toFa(i + 1)}`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 px-5 py-[18px] flex flex-col justify-center gap-[9px]">
                  <div className="flex items-baseline gap-[7px] max-sm:flex-wrap">
                    <span className="text-[23px] max-sm:text-[19px] max-sm:break-all font-bold tracking-tight text-[var(--text)] leading-none">
                      {priceDisplay}
                    </span>
                    {form.priceCurrency !== "negotiable" && (
                      <span className="text-[13px] text-[var(--muted)] font-medium">تومان</span>
                    )}
                  </div>

                  <div className="text-[14.5px] font-semibold text-[var(--text)] flex items-center gap-2 flex-wrap leading-snug">
                    <span>{form.brand || "—"}</span>
                    <span className="w-[3px] h-[3px] rounded-full bg-[var(--muted)] shrink-0" />
                    <span>{form.model || "—"}</span>
                  </div>

                  <p className="text-[14px] text-[var(--muted)] font-normal truncate leading-snug">
                    {subtitle}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] font-medium text-[var(--text)]">
                    <span className="flex items-center gap-1.5">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-60 shrink-0">
                        <rect x="3" y="5" width="18" height="16" rx="2" />
                        <path d="M3 10h18M8 3v4M16 3v4" />
                      </svg>
                      {form.year ? toFa(form.year) : "—"}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-60 shrink-0">
                        <path d="M4 15a8 8 0 1 1 16 0" />
                        <path d="M12 15l3-4" />
                      </svg>
                      {kmNum <= 0
                        ? "صفر کیلومتر"
                        : `${toFa(kmNum.toLocaleString("en-US"))} کیلومتر`}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-60 shrink-0">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20" />
                      </svg>
                      {regionalShort}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-60 shrink-0">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    لحظاتی پیش
                  </div>

                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)] flex-wrap">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-60 shrink-0">
                      <path d="M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z" />
                      <circle cx="12" cy="10" r="2.5" />
                    </svg>
                    <span>{cityLabel}</span>
                    {addr ? (
                      <>
                        <span className="w-[3px] h-[3px] rounded-full bg-[var(--muted)] shrink-0" />
                        <span>{addr}</span>
                      </>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2.5 mt-1 flex-wrap max-sm:flex-nowrap">
                    <div className="flex items-center gap-1.5 px-[18px] py-2.5 rounded-[9px] text-[13px] font-semibold bg-[var(--green-pale)] text-[var(--green-text)] max-sm:flex-1 max-sm:justify-center max-sm:px-3">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
                        <path d="M22 16.92v3a2 2 0 01-2.18 2 19.8 19.8 0 01-8.63-3.07 19.5 19.5 0 01-6-6A19.8 19.8 0 012.12 4.18 2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.36 1.9.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0122 16.92z" />
                      </svg>
                      <span dir="ltr" className="tabular-nums tracking-wide">
                        {phoneLabel}
                      </span>
                    </div>
                    {form.chatEnabled && (
                      <button
                        type="button"
                        className="flex items-center gap-1.5 px-[18px] py-2.5 rounded-[9px] text-[13px] font-semibold bg-[var(--red-pale)] text-[var(--red-text)] pointer-events-none max-sm:px-4"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
                        </svg>
                        چت
                      </button>
                    )}
                  </div>
                </div>
              </div>
              </section>

              {/* مشخصات کلی — دقیقاً مثل صفحه آگهی */}
              <section className="py-7 border-b border-[var(--line)]">
                <h2 className="text-[19px] font-bold text-[var(--text)] mb-4.5">مشخصات کلی</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 gap-3">
                  {[
                    {
                      label: "موقعیت مکانی",
                      value: (() => {
                        const city = form.city || zone?.name || "—";
                        const addr = form.address?.trim() || "";
                        const base = addr ? (
                          <>
                            {city}
                            <span className="mx-1.5 text-[6px] text-[var(--text)] opacity-70 align-middle">●</span>
                            {addr}
                          </>
                        ) : city;
                        const plateName =
                          zone && zone.id !== "other"
                            ? zone.name
                            : form.plateLocation.trim() || "";
                        if (!plateName) return base;
                        const plateLabel =
                          form.plateType === "none"
                            ? "بدون پلاک"
                            : form.plateType === "temporary"
                              ? `پلاک موقت ${plateName}`
                              : `پلاک ${plateName}`;
                        return (
                          <>
                            {base}
                            <span className="block text-[12px] font-medium text-[var(--muted)] mt-0.5">
                              ({plateLabel})
                            </span>
                          </>
                        );
                      })(),
                      icon: (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--text)] opacity-45">
                          <path d="M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z" />
                          <circle cx="12" cy="10" r="2.5" />
                        </svg>
                      ),
                    },
                    {
                      label: "سال ساخت",
                      value: form.year ? toFa(form.year) : "—",
                      icon: (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--text)] opacity-45">
                          <rect x="3" y="5" width="18" height="16" rx="2" />
                          <path d="M3 10h18M8 3v4M16 3v4" />
                        </svg>
                      ),
                    },
                    {
                      label: "کیلومتر",
                      value:
                        form.km === ""
                          ? "—"
                          : Number(onlyDigits(form.km)) <= 0
                            ? "صفر کیلومتر"
                            : `${toFa(Number(onlyDigits(form.km)).toLocaleString("en-US"))} کیلومتر`,
                      icon: (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--text)] opacity-45">
                          <path d="M4 15a8 8 0 1 1 16 0" />
                          <path d="M12 15l3-4" />
                        </svg>
                      ),
                    },
                    {
                      label: "وضعیت بدنه",
                      value: form.bodyCondition || "—",
                      icon: (
                        <svg width="28" height="28" viewBox="0 0 80 100" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" className="text-[var(--text)] opacity-55">
                          {/* بدنه — کاپوت و صندوق بسته */}
                          <path d="M28 8h24c3.5 0 7 2 9 6l3 6H16l3-6c2-4 5.5-6 9-6z" />
                          <path d="M19 20h42v12H19z" />
                          <path d="M26 20v12M54 20v12M40 20v12" opacity="0.28" />
                          <rect x="24" y="32" width="32" height="26" rx="1.5" />
                          <path d="M26 58h28l4 7H22l4-7z" />
                          <path d="M19 65h42v11H19z" />
                          <path d="M15 76h50c2.5 0 5 1.2 6 3.5v4.5H9v-4.5c1-2.3 3.5-3.5 6-3.5z" />
                          {/* خط بستن کاپوت و صندوق */}
                          <path d="M22 20h36" opacity="0.45" />
                          <path d="M22 65h36" opacity="0.45" />

                          {/* فقط ۴ در باز */}
                          <path d="M19 22H6c-2.2 0-4.5 1.8-4.5 4.5v13c0 2.7 2.3 4.5 4.5 4.5h13" />
                          <path d="M19 48H6c-2.2 0-4.5 1.8-4.5 4.5v13c0 2.7 2.3 4.5 4.5 4.5h13" />
                          <path d="M61 22h13c2.2 0 4.5 1.8 4.5 4.5v13c0 2.7-2.3 4.5-4.5 4.5H61" />
                          <path d="M61 48h13c2.2 0 4.5 1.8 4.5 4.5v13c0 2.7-2.3 4.5-4.5 4.5H61" />

                          {/* پنجره روی درهای باز */}
                          <circle cx="7" cy="32" r="4" />
                          <circle cx="7" cy="58" r="4" />
                          <circle cx="73" cy="32" r="4" />
                          <circle cx="73" cy="58" r="4" />
                          <circle cx="7" cy="32" r="1.4" opacity="0.35" />
                          <circle cx="7" cy="58" r="1.4" opacity="0.35" />
                          <circle cx="73" cy="32" r="1.4" opacity="0.35" />
                          <circle cx="73" cy="58" r="1.4" opacity="0.35" />
                        </svg>
                      ),
                    },
                    {
                      label: "رنگ بدنه",
                      value: form.color || "—",
                      icon: (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--text)] opacity-45">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
                        </svg>
                      ),
                    },
                    {
                      label: "سفارش",
                      value:
                        form.regional?.includes("خلیج") || form.regional === "خلیجی (GCC)"
                          ? "سفارش خلیج"
                          : form.regional || "—",
                      icon: (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--text)] opacity-45">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20" />
                        </svg>
                      ),
                    },
                  ].map((h) => (
                    <div
                      key={h.label}
                      className="rounded-2xl px-3.5 py-4 text-center flex flex-col items-center gap-2 border border-[var(--line)] bg-white"
                    >
                      {h.icon}
                      <div className="text-[12px] text-[var(--muted)] font-medium">{h.label}</div>
                      <div className="text-[14px] font-bold text-[var(--text)] leading-snug">{h.value}</div>
                    </div>
                  ))}
                </div>
              </section>

              {/* توضیحات فروشنده — مثل صفحه آگهی */}
              <section className="py-7 border-b border-[var(--line)] min-w-0 overflow-hidden">
                <h2 className="text-[19px] font-bold text-[var(--text)] mb-4">توضیحات فروشنده</h2>
                {(() => {
                  const fullText = (form.description || "").trim();
                  const paragraphs = fullText
                    .split(/\n+/)
                    .map((p) => p.trim())
                    .filter(Boolean);
                  // توضیحات خالی → عنوان را اینجا نشان نده (عنوان فیلد جداست)
                  if (paragraphs.length === 0) {
                    return (
                      <p className="text-[14px] leading-[1.85] text-[var(--muted)]">
                        توضیحی ثبت نشده است.
                      </p>
                    );
                  }

                  const DESC_PREVIEW_CHARS = 220;
                  const needsMore =
                    paragraphs.length > 2 || fullText.length > DESC_PREVIEW_CHARS;

                  let visibleParagraphs = paragraphs;
                  if (!descExpanded && needsMore) {
                    if (paragraphs.length > 2) {
                      visibleParagraphs = paragraphs.slice(0, 2);
                    } else {
                      // یک یا دو پاراگراف بلند → کوتاه‌سازی متن
                      const joined = paragraphs.join("\n");
                      if (joined.length > DESC_PREVIEW_CHARS) {
                        visibleParagraphs = [joined.slice(0, DESC_PREVIEW_CHARS).trimEnd() + "…"];
                      }
                    }
                  }

                  return (
                    <>
                      <div className="space-y-3 min-w-0 max-w-full overflow-hidden">
                        {visibleParagraphs.map((p, i) => (
                          <p
                            key={i}
                            className="text-[14px] leading-[1.85] text-[var(--text)]/90 break-words [overflow-wrap:anywhere] max-w-full"
                          >
                            {p}
                          </p>
                        ))}
                      </div>
                      {needsMore && (
                        <button
                          type="button"
                          onClick={() => setDescExpanded((v) => !v)}
                          className="mt-4 text-[13.5px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                        >
                          {descExpanded ? "نمایش کمتر" : "نمایش بیشتر"}
                        </button>
                      )}
                    </>
                  );
                })()}
              </section>

              {/* امکانات — مثل صفحه آگهی */}
              <section className="py-7 border-b border-[var(--line)]">
                <h2 className="text-[19px] font-bold text-[var(--text)] mb-4">امکانات</h2>
                {form.features.length === 0 ? (
                  <p className="text-[14px] text-[var(--muted)]">امکاناتی ثبت نشده است.</p>
                ) : (
                  <>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(featuresExpanded
                        ? form.features
                        : form.features.slice(0, 6)
                      ).map((f) => (
                        <li
                          key={f}
                          className="flex items-center gap-2.5 text-[13.5px] text-[var(--text)]"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--green)] shrink-0" />
                          {f}
                        </li>
                      ))}
                    </ul>
                    {form.features.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setFeaturesExpanded((v) => !v)}
                        className="mt-4 text-[13.5px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                      >
                        {featuresExpanded
                          ? "نمایش کمتر"
                          : `نمایش بیشتر (${toFa(form.features.length - 6)} مورد دیگر)`}
                      </button>
                    )}
                  </>
                )}
              </section>

              {/* مشخصات فنی — چیدمان دوستونه مثل صفحه آگهی */}
              <section className="py-7 border-b border-[var(--line)]">
                <h2 className="text-[19px] font-bold text-[var(--text)] mb-1">مشخصات فنی</h2>
                {(() => {
                  const bodyLabel =
                    BODY_TYPES.find((b) => b.id === form.bodyType)?.label ||
                    form.bodyType ||
                    "—";
                  const engineShort = form.engine
                    ? form.engine.replace(/\s*\/.*$/, "").trim()
                    : "—";
                  const specsLeft: [string, string][] = [
                    ["برند", form.brand || "—"],
                    ["تریم", form.trim || form.model || "—"],
                    ["تعداد سیلندر", form.cylinders || "—"],
                    ["گیربکس", form.gear || "—"],
                    ["نوع خودرو", bodyLabel],
                    ["ظرفیت سرنشین", form.seating || "—"],
                    ["نوع سوخت", form.fuel || "—"],
                  ];
                  const specsRight: [string, string][] = [
                    ["مدل", form.model || "—"],
                    ["رنگ بدنه", form.color || "—"],
                    ["حجم موتور", engineShort],
                    [
                      "گشتاور",
                      form.torque
                        ? /نیوتن/.test(form.torque)
                          ? form.torque
                          : `${toFa(form.torque)} نیوتن‌متر`
                        : "—",
                    ],
                    [
                      "قدرت موتور",
                      form.hp
                        ? /اسب/.test(form.hp)
                          ? form.hp
                          : `${toFa(form.hp)} اسب بخار`
                        : "—",
                    ],
                    ["سیستم رانش", form.drive || "—"],
                    ["تعداد درب", form.doors || "—"],
                  ];
                  return (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12">
                      <div className="divide-y divide-[var(--line)]">
                        {specsLeft.map(([k, v], i) => (
                          <div
                            key={k}
                            className={`flex items-center justify-between gap-3 py-3.5 text-[14px] ${
                              !specsExpanded && i >= 3 ? "max-md:hidden" : ""
                            }`}
                          >
                            <span className="text-[var(--muted)] font-medium">{k}</span>
                            <span className="font-semibold text-[var(--text)] text-end">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="divide-y divide-[var(--line)]">
                        {specsRight.map(([k, v], i) => (
                          <div
                            key={k}
                            className={`flex items-center justify-between gap-3 py-3.5 text-[14px] ${
                              !specsExpanded && i >= 3 ? "max-md:hidden" : ""
                            }`}
                          >
                            <span className="text-[var(--muted)] font-medium">{k}</span>
                            <span className="font-semibold text-[var(--text)] text-end">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setSpecsExpanded((v) => !v)}
                  className="md:hidden mt-4 text-[13.5px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                >
                  {specsExpanded ? "نمایش کمتر" : "نمایش بیشتر"}
                </button>
              </section>
            </div>
          );
        })()}

      </main>

      {/* بسته‌های انتشار — کاربر عادی */}
      {showPackages && !serverFlowOnly && !isDealerPoster && !getStoredDealer() && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px] p-3 sm:p-6">
          <div
            className="w-full max-w-[880px] max-h-[94vh] max-md:max-h-[92dvh] overflow-y-auto bg-white rounded-[20px] shadow-[0_20px_60px_rgba(0,0,0,0.2)] animate-[fadein_0.2s_ease]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pack-title"
          >
            <div className="relative px-6 pt-8 pb-4 text-center">
              <button
                type="button"
                onClick={() => setShowPackages(false)}
                className="absolute top-5 start-5 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                aria-label="بستن"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <h2 id="pack-title" className="text-[22px] font-extrabold text-slate-900">
                انتخاب پلن انتشار
              </h2>
              <p className="mt-2 text-[13.5px] text-slate-500 max-w-lg mx-auto leading-relaxed">
                پلن مناسب را انتخاب کنید تا آگهی شما سریع‌تر دیده شود و فروش بهتری داشته باشید.
              </p>
            </div>

            <div className="px-5 sm:px-6 pb-5">
              {!freeAllowed && (
                <p className="mb-3 text-center text-[12.5px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5 leading-relaxed">
                  سقف {toFa(FREE_SILVER_LIMIT)} آگهی رایگان این شماره تکمیل شده. پلن استاندارد از این پس {toFaGrouped(99_000)} تومان است.
                </p>
              )}
              {freeAllowed && (
                <p className="mb-3 text-center text-[12.5px] text-slate-500">
                  {toFa(freeRemaining)} آگهی رایگان از {toFa(FREE_SILVER_LIMIT)} سهمیه باقی مانده است.
                </p>
              )}
              {paymentError && (
                <p className="mb-3 text-center text-[12.5px] text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5 leading-relaxed">
                  {paymentError}
                </p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {PUBLISH_PACKS.map((pack) => {
                  const active = selectedPack === pack.id;
                  const isGold = pack.id === "gold";
                  const isDiamond = pack.id === "diamond";
                  const isSilver = pack.id === "silver";
                  const effectivePrice = isSilver && freeAllowed ? 0 : pack.price;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => {
                        setSelectedPack(pack.id);
                        setPaymentError(null);
                      }}
                      className={`relative flex flex-col text-right rounded-2xl border p-5 pt-6 transition-all duration-200 ${
                        active
                          ? isGold
                            ? "border-[var(--brass)] bg-[#fffbf3] shadow-[0_4px_18px_rgba(192,138,62,0.12)]"
                            : isDiamond
                              ? "border-[#5b9bb8] bg-[#f3f9fc] shadow-[0_4px_18px_rgba(91,155,184,0.12)]"
                              : "border-[var(--green)] bg-[var(--green-pale)]/70 shadow-[0_4px_18px_rgba(0,0,0,0.06)]"
                          : isGold
                            ? "border-amber-100/80 bg-[#fffdf7] hover:border-amber-200"
                            : isDiamond
                              ? "border-sky-100/80 bg-[#fafcfe] hover:border-sky-200"
                              : "border-slate-100 bg-[#fbfcfd] hover:border-slate-200"
                      }`}
                    >
                      {pack.popular && (
                        <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-slate-900 text-white text-[11px] font-bold px-3 py-1 rounded-full">
                          پیشنهاد ویژه
                        </span>
                      )}

                      <div className="flex items-center justify-between mb-5">
                        <span
                          className={`w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            active
                              ? "bg-[var(--green)] border-[var(--green)]"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {active && (
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3">
                              <path d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </span>
                        <span className={`text-[20px] font-extrabold transition-colors ${active ? "text-[var(--ink)]" : "text-slate-900"}`}>
                          {pack.name}
                        </span>
                      </div>

                      <div className="mb-5 flex items-baseline gap-1.5 justify-end">
                        {effectivePrice === 0 ? (
                          <span className={`text-[28px] font-black tracking-tight leading-none transition-colors ${active ? "text-[var(--green)]" : "text-[var(--green)]"}`}>
                            رایگان
                          </span>
                        ) : (
                          <>
                            <span className={`text-[28px] font-black tracking-tight leading-none tabular-nums transition-colors ${active ? "text-[var(--ink)]" : "text-slate-900"}`}>
                              {toFaGrouped(effectivePrice)}
                            </span>
                            <span className={`text-[13px] font-medium ${active ? "text-[var(--text)]" : "text-slate-500"}`}>تومان</span>
                          </>
                        )}
                      </div>

                      <ul className="flex-1 space-y-3">
                        {pack.features.map((f) => (
                          <li key={f} className={`flex items-center justify-between gap-2 text-[13px] transition-colors ${active ? "text-[var(--text)] font-medium" : "text-slate-600"}`}>
                            <span className="text-end flex-1 leading-snug">{f}</span>
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                isGold
                                  ? "text-amber-500"
                                  : isDiamond
                                    ? "text-sky-500"
                                    : "text-slate-400"
                              }`}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                                <path d="M5 13l4 4L19 7" />
                              </svg>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-5 sm:px-6 pb-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowPackages(false)}
                className="sm:w-[120px] py-3.5 rounded-xl border border-slate-200 bg-white text-[14px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitListing(selectedPack)}
                className="flex-1 py-3.5 rounded-xl bg-[var(--green)] text-white text-[15px] font-bold hover:bg-[var(--green-light)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {submitting
                  ? "در حال ثبت..."
                  : (() => {
                      const pack = PUBLISH_PACKS.find((p) => p.id === selectedPack);
                      const price =
                        selectedPack === "silver" && freeAllowed
                          ? 0
                          : pack?.price || 0;
                      return price === 0
                        ? "ثبت رایگان آگهی"
                        : `ادامه و پرداخت — ${toFaGrouped(price)} تومان`;
                    })()}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* پلن اشتراک نمایشگاه — هنگام ثبت آگهی */}
      {showPackages && (isDealerPoster || !!getStoredDealer()) && (() => {
        const dealer = getStoredDealer();
        const sub = dealer?.subscription;
        const onTrial = isOnTrial(sub);
        const active = isSubscriptionActive(sub);
        const left = daysLeft(sub);
        const trialFeatures = [
          `آگهی نامحدود تا ${TRIAL_DAYS} روز`,
          `مدت انتشار هر آگهی: ${TRIAL_LISTING_DURATION_DAYS} روز`,
          `${TRIAL_FEATURED_CREDITS} ارتقای ویژه`,
          `${TRIAL_VIP_CREDITS} ارتقای VIP`,
          "صفحه اختصاصی نمایشگاه",
          "برچسب نمایشگاه تأییدشده",
        ];
        const canPost = active;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px] p-3 sm:p-6">
            <div
              className="w-full max-w-[960px] max-h-[94vh] max-md:max-h-[92dvh] overflow-y-auto bg-white rounded-[20px] shadow-[0_20px_60px_rgba(0,0,0,0.2)] animate-[fadein_0.2s_ease]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="dealer-pack-title"
            >
              <div className="relative px-6 pt-8 pb-4 text-center">
                <button
                  type="button"
                  onClick={() => setShowPackages(false)}
                  className="absolute top-5 start-5 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
                  aria-label="بستن"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <h2 id="dealer-pack-title" className="text-[22px] font-extrabold text-slate-900">
                  پلن اشتراک نمایشگاه
                </h2>
                <p className="mt-2 text-[13.5px] text-slate-500 max-w-lg mx-auto leading-relaxed">
                  {onTrial
                    ? `دوره رایگان ${TRIAL_DAYS} روزه فعال است — ${left} روز باقی مانده. آگهی داخل این دوره بدون پرداخت ثبت می‌شود.`
                    : active
                      ? `اشتراک فعال: ${getDealerPlan(sub!.planId).name}. آگهی داخل سقف پلن ثبت می‌شود.`
                      : "اشتراک فعالی ندارید. برای ثبت آگهی یکی از پلن‌ها را از بخش اشتراک فعال کنید."}
                </p>
              </div>

              <div className="px-5 sm:px-6 pb-5">
                {paymentError && (
                  <p className="mb-3 text-center text-[12.5px] text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5 leading-relaxed">
                    {paymentError}
                  </p>
                )}

                <div className={`grid grid-cols-1 gap-3.5 ${onTrial ? "md:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-3"}`}>
                  {/* کارت دوره رایگان — فقط وقتی trial فعال است */}
                  {onTrial && (
                    <div className="relative flex flex-col text-right rounded-2xl border p-5 pt-6 border-[var(--green)] bg-[var(--green-pale)]/70 shadow-[0_4px_18px_rgba(0,0,0,0.06)]">
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[var(--green)] text-white text-[11px] font-bold px-3 py-1 rounded-full">
                        فعال — {left} روز مانده
                      </span>
                      <div className="flex items-center justify-between mb-4">
                        <span className="w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center shrink-0 bg-[var(--green)] border-[var(--green)]">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3">
                            <path d="M5 13l4 4L19 7" />
                          </svg>
                        </span>
                        <span className="text-[18px] font-extrabold text-[var(--ink)]">دوره رایگان</span>
                      </div>
                      <div className="mb-4 flex items-baseline gap-1.5 justify-end">
                        <span className="text-[26px] font-black tracking-tight leading-none text-[var(--green)]">
                          رایگان
                        </span>
                      </div>
                      <ul className="flex-1 space-y-2.5">
                        {trialFeatures.map((f) => (
                          <li key={f} className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text)] font-medium">
                            <span className="text-end flex-1 leading-snug">{f}</span>
                            <span className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 text-[var(--green)]">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                                <path d="M5 13l4 4L19 7" />
                              </svg>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* سه پلن پولی — در trial قفل */}
                  {DEALER_PLANS.map((p) => {
                    const locked = onTrial;
                    const isCurrent = active && !onTrial && sub?.planId === p.id;
                    const isPro = p.id === "pro";
                    const isPremium = p.id === "premium";
                    return (
                      <div
                        key={p.id}
                        className={`relative flex flex-col text-right rounded-2xl border p-5 pt-6 transition-all ${
                          locked
                            ? "opacity-55 border-slate-100 bg-slate-50"
                            : isCurrent
                              ? isPro
                                ? "border-[var(--brass)] bg-[#fffbf3] shadow-[0_4px_18px_rgba(192,138,62,0.12)]"
                                : isPremium
                                  ? "border-[#5b9bb8] bg-[#f3f9fc] shadow-[0_4px_18px_rgba(91,155,184,0.12)]"
                                  : "border-[var(--green)] bg-[var(--green-pale)]/70 shadow-[0_4px_18px_rgba(0,0,0,0.06)]"
                              : isPro
                                ? "border-amber-100/80 bg-[#fffdf7]"
                                : isPremium
                                  ? "border-sky-100/80 bg-[#fafcfe]"
                                  : "border-slate-100 bg-[#fbfcfd]"
                        }`}
                      >
                        {locked && (
                          <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-slate-500 text-white text-[11px] font-bold px-3 py-1 rounded-full">
                            قفل تا پایان دوره رایگان
                          </span>
                        )}
                        {isCurrent && (
                          <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-slate-900 text-white text-[11px] font-bold px-3 py-1 rounded-full">
                            پلن فعال شما
                          </span>
                        )}
                        {p.popular && !locked && !isCurrent && (
                          <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-slate-900 text-white text-[11px] font-bold px-3 py-1 rounded-full">
                            پیشنهاد ویژه
                          </span>
                        )}
                        <div className="flex items-center justify-between mb-4">
                          <span
                            className={`w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center shrink-0 ${
                              isCurrent ? "bg-[var(--green)] border-[var(--green)]" : "border-slate-300 bg-white"
                            }`}
                          >
                            {isCurrent && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3">
                                <path d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </span>
                          <span className="text-[18px] font-extrabold text-slate-900">{p.name}</span>
                        </div>
                        <div className="mb-4 flex items-baseline gap-1.5 justify-end">
                          <span className="text-[22px] font-black tracking-tight leading-none tabular-nums text-slate-900">
                            {formatToman(p.monthlyPrice)}
                          </span>
                          <span className="text-[12px] font-medium text-slate-500">تومان / ماه</span>
                        </div>
                        <ul className="flex-1 space-y-2.5">
                          {p.features.slice(0, 5).map((f) => (
                            <li key={f} className="flex items-center justify-between gap-2 text-[12.5px] text-slate-600">
                              <span className="text-end flex-1 leading-snug">{f}</span>
                              <span className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                isPro ? "text-amber-500" : isPremium ? "text-sky-500" : "text-slate-400"
                              }`}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                                  <path d="M5 13l4 4L19 7" />
                                </svg>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="px-5 sm:px-6 pb-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowPackages(false)}
                  className="sm:w-[120px] py-3.5 rounded-xl border border-slate-200 bg-white text-[14px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                >
                  انصراف
                </button>
                {canPost ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitListing("silver")}
                    className="flex-1 py-3.5 rounded-xl bg-[var(--green)] text-white text-[15px] font-bold hover:bg-[var(--green-light)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    {submitting ? "در حال ثبت..." : onTrial ? "ثبت رایگان آگهی در دوره آزمایشی" : "ثبت آگهی در سقف اشتراک"}
                  </button>
                ) : (
                  <a
                    href="/panel/dealer?tab=subscription"
                    className="flex-1 py-3.5 rounded-xl bg-[var(--green)] text-white text-[15px] font-bold text-center hover:bg-[var(--green-light)] transition-colors"
                  >
                    فعال‌سازی اشتراک نمایشگاه
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bottom nav */}
      <div className="fixed bottom-0 inset-x-0 bg-[var(--card)] border-t border-[var(--line)] z-40 max-md:pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-[920px] mx-auto px-4 md:px-6 py-3.5 flex gap-3">
          <button
            type="button"
            onClick={goPrev}
            disabled={step === firstVisibleStep}
            className="w-[110px] py-3.5 rounded-xl border border-[var(--line)] text-[14px] font-bold text-[var(--text)] hover:bg-[var(--paper)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            قبلی
          </button>
          {step < 5 && (
            <button
              type="button"
              onClick={goNext}
              disabled={submitting}
              className="flex-1 py-3.5 rounded-xl bg-[var(--green)] text-white text-[14.5px] font-bold hover:bg-[var(--green-light)] disabled:bg-[var(--line)] disabled:text-[var(--muted)] disabled:cursor-not-allowed transition-colors"
            >
              مرحله بعد
            </button>
          )}
        </div>
      </div>

      <style>{`
        @keyframes fadein {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .step4-labels label {
          font-size: 14px !important;
          font-weight: 700 !important;
        }
      `}</style>

      {/* P4-07.2.1 — the existing seller sign-in flow, opened in place. */}
      <AuthModal
        open={signInOpen}
        onClose={() => setSignInOpen(false)}
        variant="sell"
        redirectTo="/panel/new"
        onSuccess={() => setSignInOpen(false)}
      />
    </div>
  );
}


export default function NewListingWizard() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center" dir="rtl">
          <div className="text-center px-6">
            <div className="w-10 h-10 mx-auto mb-3 rounded-full border-2 border-[var(--line)] border-t-[var(--green)] animate-spin" />
            <p className="text-[14px] text-[var(--muted)] font-medium">در حال آماده‌سازی فرم...</p>
          </div>
        </div>
      }
    >
      <NewListingWizardInner />
    </Suspense>
  );
}

function HeaderBar({ isEdit = false }: { isEdit?: boolean }) {
  return (
    <header className="bg-[var(--card)] border-b border-[var(--line)] sticky top-0 z-30">
      <div className="max-w-[920px] mx-auto px-4 md:px-6 py-3.5 flex items-center justify-between">
        <Link href="/" className="font-extrabold text-[20px] flex items-baseline gap-0.5 text-[var(--text)]">
          فری‌زل<span className="text-[var(--brass)]">.</span>
        </Link>
        <span className="text-[13px] font-semibold text-[var(--muted)]">
          {isEdit ? "ویرایش آگهی" : "ثبت آگهی جدید"}
        </span>
        <Link
          href={typeof window !== "undefined" && getStoredDealer() ? "/panel/dealer" : "/panel"}
          className="w-9 h-9 rounded-full border border-[var(--red-pale)] flex items-center justify-center text-[var(--red-text)] bg-[var(--red-pale)]/40 hover:bg-[var(--red-pale)]"
          aria-label="بستن"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </Link>
      </div>
    </header>
  );
}


/** نقشه رنگ برای نمایش دایره کنار نام */
const COLOR_SWATCH: Record<string, string> = {
  "مشکی": "#111111",
  "سفید": "#f5f5f5",
  "نقره‌ای": "#c0c0c0",
  "خاکستری": "#8a8a8a",
  "آبی": "#2563eb",
  "قرمز": "#dc2626",
  "سفید صدفی": "#f3efe6",
  "آبی تیره": "#1e3a5f",
  "قهوه‌ای": "#7c4a2d",
  "بژ": "#d4c4a8",
  "سبز": "#16a34a",
  "نارنجی": "#ea580c",
  "زرد": "#eab308",
  "طلایی": "#c9a227",
};

/** انتخاب از لیست + گزینه «سایر» — منو همیشه زیر فیلد باز می‌شود */
/** پیام وضعیت شهر نامشخص یا غیرفعال برای ثبت */
function getCityUnavailableMessage(reason: CityResolutionReason): string {
  switch (reason) {
    case "needs_province":
      return "برای ثبت این شهر، ابتدا استان (یا منطقه) را انتخاب کنید؛ این شهر در حال حاضر برای ثبت در دسترس نیست.";
    case "province_not_found":
      return "استان یا منطقه انتخاب‌شده در فهرست فعال سرور نیست؛ این شهر برای ثبت در دسترس نیست.";
    case "ambiguous":
      return "چند شهر فعال با این نام در این استان وجود دارد؛ این شهر به‌طور یکتا قابل تشخیص نیست و برای ثبت در دسترس نیست.";
    case "catalog_error":
      return "فهرست شهرهای سرور دریافت نشد؛ این شهر تا دریافت فهرست فعال، برای ثبت در دسترس نیست.";
    case "city_not_found":
    default:
      return "این شهر در فهرست فعال سرور برای استان انتخابی پیدا نشد؛ برای ثبت، شهر را از فهرست انتخاب کنید.";
  }
}

function valuesMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const da = onlyDigits(a);
  const db = onlyDigits(b);
  // اگر هر دو عدد خالص‌اند (مثل سال)، با ارقام مقایسه کن
  if (da && db && da === onlyDigits(a) && db === onlyDigits(b) && da === db) {
    return true;
  }
  return normalizeFa(a) === normalizeFa(b);
}

function SelectOrCustom({
  value,
  options,
  onChange,
  placeholder = "انتخاب کنید",
  disabled,
  inputPlaceholder = "بنویسید...",
  showColor = false,
  searchable = false,
  maxLength = 30,
  forceDown = false,
  allowCustom = true,
  id,
  ariaLabel,
  invalid = false,
  describedBy,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  inputPlaceholder?: string;
  showColor?: boolean;
  searchable?: boolean;
  maxLength?: number;
  forceDown?: boolean;
  allowCustom?: boolean;
  id?: string;
  ariaLabel?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  // حالت دستی فقط وقتی کاربر «سایر (نوشتن دستی)» را بزند — نه وقتی مقدار ذخیره‌شده در لیست نبود
  const [mode, setMode] = useState<"list" | "manual">("list");
  const showInput = allowCustom && mode === "manual";

  const matchedOption = useMemo(() => {
    if (!value) return "";
    if (options.includes(value)) return value;
    return options.find((o) => valuesMatch(o, value)) || "";
  }, [value, options]);

  const displayValue = matchedOption || value;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuStyle, setMenuStyle] = useState<Record<string, string | number>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [isMobile, setIsMobile] = useState(false);
  const [sheetBox, setSheetBox] = useState({ bottom: 0, height: 0 });

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // فقط موبایل: قفل اسکرول + هماهنگی با کیبورد
  useEffect(() => {
    if (!open || !isMobile) return;
    const vv = window.visualViewport;
    const update = () => {
      const h = vv ? vv.height : window.innerHeight;
      const bottom = vv
        ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
        : 0;
      setSheetBox({ bottom, height: Math.floor(h * 0.7) });
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isMobile]);

  // اگر مقدار با یکی از گزینه‌ها جور شد، به حالت لیست برگرد
  useEffect(() => {
    if (matchedOption) setMode("list");
  }, [matchedOption]);

  useEffect(() => {
    if (showInput) {
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [showInput]);

  // محاسبه موقعیت fixed منو بر اساس دکمه
  const updateMenuPosition = useCallback(() => {
    if (!rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const maxH = Math.min(280, Math.floor(window.innerHeight * 0.55));
    const openUp = !forceDown && spaceBelow < 180 && spaceAbove > spaceBelow;

    setMenuStyle({
      position: "fixed",
      left: rect.left,
      width: rect.width,
      zIndex: 9999,
      maxHeight: maxH,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
    });
  }, [forceDown]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    if (isMobile) return;
    updateMenuPosition();

    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };

    // فقط اسکرول صفحه (نه اسکرول خود منو) منو را ببندد
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if (window.innerWidth < 768 && document.activeElement === searchRef.current) return;
      setOpen(false);
    };

    const onResize = () => updateMenuPosition();

    document.addEventListener("mousedown", onDoc);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    if (searchable) {
      setTimeout(() => searchRef.current?.focus(), 30);
    }
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, searchable, updateMenuPosition, isMobile]);

  const filtered = (() => {
    if (!searchable || !query.trim()) return options;
    const q = normalizeFa(query);
    const starts: string[] = [];
    const includes: string[] = [];
    for (const o of options) {
      const n = normalizeFa(o);
      if (n.startsWith(q)) starts.push(o);
      else if (q.length >= 2 && n.includes(q)) includes.push(o);
    }
    return [...starts, ...includes];
  })();

  if (showInput) {
    return (
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          placeholder={inputPlaceholder}
          aria-label={ariaLabel}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? describedBy : undefined}
          maxLength={maxLength}
          className={inputCls}
          disabled={disabled}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setMode("list")}
          className="shrink-0 px-3 rounded-[10px] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--muted)] hover:border-[var(--muted)] hover:text-[var(--text)]"
        >
          لیست
        </button>
      </div>
    );
  }

  const swatch = showColor && displayValue ? COLOR_SWATCH[displayValue] : undefined;

  const menu = open && !isMobile && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={menuRef}
          dir="rtl"
          className="rounded-[12px] border border-[var(--line)] bg-[var(--card)] shadow-[0_8px_28px_rgba(0,0,0,0.14)] flex flex-col overflow-hidden"
          style={{ ...menuStyle, overscrollBehavior: "contain" }}
        >
          {searchable && (
            <div className="shrink-0 bg-[var(--card)] border-b border-[var(--line)] p-2">
              <div className="relative">
                <svg
                  className="absolute start-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)] pointer-events-none"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3-3" strokeLinecap="round" />
                </svg>
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="جستجو با حرف اول..."
                  className="w-full border border-[var(--line)] rounded-lg ps-8 pe-3 py-2 text-[13px] max-md:text-[16px] outline-none bg-[var(--paper)] text-[var(--text)] focus:border-[var(--green)]"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setOpen(false);
                    } else if (e.key === "Enter" && filtered.length > 0) {
                      onChange(filtered[0]);
                      setOpen(false);
                    }
                  }}
                />
              </div>
            </div>
          )}
          <div className="overflow-y-auto flex-1 min-h-0 py-1" style={{ WebkitOverflowScrolling: "touch" }}>
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[13px] text-[var(--muted)]">
                موردی پیدا نشد
              </div>
            ) : (
              filtered.map((o) => {
                const c = showColor ? COLOR_SWATCH[o] : undefined;
                const active = valuesMatch(value, o);
                return (
                  <button
                    key={o}
                    type="button"
                    onClick={() => {
                      setMode("list");
                      onChange(o);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-[13.5px] text-right transition-colors ${
                      active
                        ? "bg-[var(--green-pale)] text-[var(--green-text)] font-bold"
                        : "text-[var(--text)] hover:bg-[var(--paper)]"
                    }`}
                  >
                    {c && (
                      <span
                        className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                        style={{ backgroundColor: c }}
                      />
                    )}
                    <span className="flex-1">{o}</span>
                  </button>
                );
              })
            )}
            {allowCustom && (
              <button
                type="button"
                onClick={() => {
                  setMode("manual");
                  onChange("");
                  setOpen(false);
                }}
                className="w-full px-3 py-2.5 text-[13.5px] text-right text-[var(--green-text)] font-semibold hover:bg-[var(--green-pale)] border-t border-[var(--line)] mt-0.5"
              >
                سایر (نوشتن دستی)
              </button>
            )}
          </div>
        </div>,
        document.body
      )
    : null;

  const mobileSheet =
    open && isMobile && typeof document !== "undefined"
      ? createPortal(
          <div className="fixed inset-0 z-[9999]" dir="rtl">
            <div
              className="absolute inset-0 bg-black/45"
              onClick={() => setOpen(false)}
            />
            <div
              ref={menuRef}
              className="absolute inset-x-0 flex flex-col overflow-hidden rounded-t-[20px] bg-[var(--card)] shadow-[0_-8px_30px_rgba(0,0,0,0.18)] animate-[fadein_0.18s_ease]"
              style={{
                bottom: sheetBox.bottom,
                height: sheetBox.height || "60dvh",
                overscrollBehavior: "contain",
              }}
            >
              <div className="shrink-0 pt-2.5 pb-1 flex justify-center">
                <span className="w-10 h-1 rounded-full bg-[var(--line)]" />
              </div>
              <div className="shrink-0 flex items-center justify-between px-4 pb-2">
                <span className="text-[14px] font-bold text-[var(--text)]">
                  {placeholder}
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 rounded-full bg-[var(--paper)] text-[var(--muted)] flex items-center justify-center"
                  aria-label="بستن"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              {searchable && (
                <div className="shrink-0 px-3 pb-2">
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="جستجو..."
                    className="w-full border border-[var(--line)] rounded-xl px-3.5 py-2.5 text-[16px] outline-none bg-[var(--paper)] text-[var(--text)] focus:border-[var(--green)]"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && filtered.length > 0) {
                        onChange(filtered[0]);
                        setOpen(false);
                      }
                    }}
                  />
                </div>
              )}
              <div
                className="flex-1 min-h-0 overflow-y-auto border-t border-[var(--line)]"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {filtered.length === 0 ? (
                  <div className="px-3 py-6 text-center text-[13px] text-[var(--muted)]">
                    موردی پیدا نشد
                  </div>
                ) : (
                  filtered.map((o) => {
                    const c = showColor ? COLOR_SWATCH[o] : undefined;
                    const active = valuesMatch(value, o);
                    return (
                      <button
                        key={o}
                        type="button"
                        onClick={() => {
                          setMode("list");
                          onChange(o);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-4 py-3.5 text-[15px] text-right border-b border-[var(--line)]/60 ${
                          active
                            ? "bg-[var(--green-pale)] text-[var(--green-text)] font-bold"
                            : "text-[var(--text)] active:bg-[var(--paper)]"
                        }`}
                      >
                        {c && (
                          <span
                            className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                            style={{ backgroundColor: c }}
                          />
                        )}
                        <span className="flex-1">{o}</span>
                      </button>
                    );
                  })
                )}
                {allowCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("manual");
                      onChange("");
                      setOpen(false);
                    }}
                    className="w-full px-4 py-3.5 text-[15px] text-right text-[var(--green-text)] font-semibold"
                  >
                    سایر (نوشتن دستی)
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative" ref={rootRef}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? describedBy : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`${inputCls} flex items-center justify-between gap-2 text-right ${open ? "border-[var(--green)] ring-2 ring-[var(--green)]/15" : ""} ${invalid ? "border-[var(--red-text)]" : ""}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {swatch && (
            <span
              className="w-4 h-4 rounded-full border border-black/10 shrink-0"
              style={{ backgroundColor: swatch }}
            />
          )}
          <span className={`truncate ${displayValue ? "text-[var(--text)]" : "text-[var(--muted)]"}`}>
            {displayValue || placeholder}
          </span>
        </span>
        <svg
          className={`w-4 h-4 shrink-0 text-[var(--muted)] transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {menu}
      {mobileSheet}
    </div>
  );
}

/** فقط موبایل: فیلد شهر با شیت پایین (جستجو + لیست شهرهای منطقه + نوشتن دستی) */
function MobileCitySheet({
  value,
  options,
  onChange,
  maxLength = 15,
  id,
  invalid = false,
  describedBy,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  maxLength?: number;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [box, setBox] = useState({ bottom: 0, height: 0 });
  const searchRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => options.filter((o) => o !== "سایر"), [options]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const vv = window.visualViewport;
    const update = () => {
      const h = vv ? vv.height : window.innerHeight;
      const bottom = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      setBox({ bottom, height: Math.floor(h * 0.7) });
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // منطقه «سایر» لیست ندارد → مستقیم کیبورد باز شود
    const t = list.length === 0 ? setTimeout(() => searchRef.current?.focus(), 60) : null;
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      document.body.style.overflow = prev;
      if (t) clearTimeout(t);
    };
  }, [open, list.length]);

  const q = normalizeFa(query);
  const filtered = useMemo(() => {
    if (!q) return list;
    const starts: string[] = [];
    const includes: string[] = [];
    for (const o of list) {
      const n = normalizeFa(o);
      if (n.startsWith(q)) starts.push(o);
      else if (n.includes(q)) includes.push(o);
    }
    return [...starts, ...includes];
  }, [list, q]);

  const typed = query.trim();
  const exact = !!typed && list.some((o) => normalizeFa(o) === q);

  const pick = (v: string) => {
    onChange(v.trim().slice(0, maxLength));
    setOpen(false);
  };

  const sheet =
    open && typeof document !== "undefined"
      ? createPortal(
          <div className="fixed inset-0 z-[9999]" dir="rtl">
            <div className="absolute inset-0 bg-black/45" onClick={() => setOpen(false)} />
            <div
              className="absolute inset-x-0 flex flex-col overflow-hidden rounded-t-[20px] bg-[var(--card)] shadow-[0_-8px_30px_rgba(0,0,0,0.18)] animate-[fadein_0.18s_ease]"
              style={{
                bottom: box.bottom,
                height: box.height || "60dvh",
                overscrollBehavior: "contain",
              }}
            >
              <div className="shrink-0 pt-2.5 pb-1 flex justify-center">
                <span className="w-10 h-1 rounded-full bg-[var(--line)]" />
              </div>
              <div className="shrink-0 flex items-center justify-between px-4 pb-2">
                <span className="text-[14px] font-bold text-[var(--text)]">شهر</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 rounded-full bg-[var(--paper)] text-[var(--muted)] flex items-center justify-center"
                  aria-label="بستن"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <div className="shrink-0 px-3 pb-2">
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  maxLength={maxLength}
                  onChange={(e) => setQuery(e.target.value.slice(0, maxLength))}
                  placeholder={list.length ? "جستجو یا نوشتن نام شهر..." : "نام شهر را بنویسید..."}
                  className="w-full border border-[var(--line)] rounded-xl px-3.5 py-2.5 text-[16px] outline-none bg-[var(--paper)] text-[var(--text)] focus:border-[var(--green)]"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (filtered.length > 0 && !exact && !typed) return;
                    if (exact) pick(list.find((o) => normalizeFa(o) === q)!);
                    else if (typed) pick(typed);
                  }}
                />
              </div>
              <div
                className="flex-1 min-h-0 overflow-y-auto border-t border-[var(--line)]"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {filtered.map((o) => {
                  const active = !!value && normalizeFa(value) === normalizeFa(o);
                  return (
                    <button
                      key={o}
                      type="button"
                      onClick={() => pick(o)}
                      className={`w-full flex items-center gap-2.5 px-4 py-3.5 text-[15px] text-right border-b border-[var(--line)]/60 ${
                        active
                          ? "bg-[var(--green-pale)] text-[var(--green-text)] font-bold"
                          : "text-[var(--text)] active:bg-[var(--paper)]"
                      }`}
                    >
                      <span className="flex-1">{o}</span>
                    </button>
                  );
                })}
                {!typed && list.length === 0 && (
                  <div className="px-4 py-6 text-center text-[13px] text-[var(--muted)]">
                    نام شهر را بنویسید
                  </div>
                )}
                {typed && !exact && filtered.length === 0 && (
                  <div className="px-4 py-6 text-center text-[13px] text-[var(--muted)] leading-7">
                    «{typed}» در لیست نیست.
                    <br />
                    نام شهر را کامل بنویسید و «افزودن شهر» را بزنید.
                  </div>
                )}
              </div>
              {typed && !exact && (
                <div className="shrink-0 border-t border-[var(--line)] p-3 bg-[var(--card)]">
                  <button
                    type="button"
                    onClick={() => pick(typed)}
                    className="w-full py-3.5 rounded-xl bg-[var(--green)] text-white text-[14.5px] font-bold"
                  >
                    افزودن شهر «{typed}»
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        id={id}
        type="button"
        aria-label="شهر"
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? describedBy : undefined}
        onClick={() => setOpen(true)}
        className={`${inputCls} flex items-center justify-between gap-2 text-right ${
          open ? "border-[var(--green)] ring-2 ring-[var(--green)]/15" : ""
        } ${invalid ? "border-[var(--red-text)]" : ""}`}
      >
        <span className={`truncate ${value ? "text-[var(--text)]" : "text-[var(--muted)]"}`}>
          {value || "انتخاب شهر"}
        </span>
        <svg
          className={`w-4 h-4 shrink-0 text-[var(--muted)] transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {sheet}
    </>
  );
}

function AutoFillFieldHint({
  field,
  owner,
  conflict,
}: {
  field: WizardAutoFillField;
  owner: "empty" | "auto" | "manual";
  conflict: boolean;
}) {
  if (conflict) {
    return (
      <p
        role="status"
        data-testid={`wizard-auto-fill-conflict-${field}`}
        className="text-[11.5px] font-semibold leading-relaxed text-[#6b4e2e]"
      >
        مقدار دستی شما با مقدار مرجع متفاوت است؛ مقدار شما حفظ شد.
      </p>
    );
  }
  if (owner === "auto") {
    return (
      <p
        data-testid={`wizard-auto-fill-${field}`}
        className="text-[11.5px] font-semibold text-[var(--green-text)]"
      >
        پر شده خودکار — قابل ویرایش
      </p>
    );
  }
  return null;
}

function Field({
  label,
  hint,
  children,
  full,
  required,
  htmlFor,
  error,
  errorId,
  errorField,
  errorCode,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  full?: boolean;
  required?: boolean;
  htmlFor?: string;
  error?: string;
  errorId?: string;
  errorField?: string;
  errorCode?: string;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${full ? "sm:col-span-2" : ""}`}>
      <label htmlFor={htmlFor} className="text-[13px] font-bold text-[var(--text)]">
        {label}
        {required && <span className="text-[var(--red-text)] ms-0.5">*</span>}
        {hint && (
          <span className="font-medium text-[var(--muted)] text-[11.5px] ms-1">({hint})</span>
        )}
      </label>
      {children}
      {error && (
        <p
          id={errorId}
          role="alert"
          data-error-field={errorField}
          data-error-code={errorCode}
          className="text-[12px] font-semibold text-[var(--red-text)] leading-relaxed"
        >
          {error}
        </p>
      )}
    </div>
  );
}

const inputCls =
  "w-full border-[1.5px] border-[var(--line)] rounded-[10px] px-3.5 py-[11px] text-[13.5px] max-md:text-[16px] outline-none bg-[var(--card)] text-[var(--text)] focus:border-[var(--green)] transition-colors";
