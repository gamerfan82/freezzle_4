/**
 * P6-CITY-OPTIONS-01 — shared city and zone options for the homepage SearchBar
 * and the New Listing Wizard.
 *
 * This module is the only place that defines the free-zone/city offer lists.
 * Both interfaces consume the same data:
 * - `CITY_FILTER_ZONES` is the SearchBar zone list (`All` + zones);
 * - `FREE_ZONES` is the wizard's free-zone card metadata;
 * - `ZONE_CITIES` is the exact SearchBar zone -> city list (with the
 *   "همه شهرها" control entry);
 * - `WIZARD_ZONE_CITY_OPTIONS` is the same list derived for the wizard's
 *   single-city selector (without the "همه شهرها" control entry).
 *
 * Resolution is deliberately small and strict:
 * - it never treats a city name as globally unique; a province/zone context is
 *   required and every city row must belong to that active province;
 * - it compares normalized names exactly (no substring or fuzzy matching);
 * - spacing, ZWNJ and Persian orthography differences work only through the
 *   explicit, reviewed alias table below;
 * - a missing or ambiguous name stays unresolved and never gets a made-up ID;
 * - UI zone IDs are never sent as backend free-zone IDs.
 */
import type { City, Province } from "./api/locations";

export interface CityZoneDefinition {
  id: string;
  name: string;
  nameEn: string;
  province: string;
  /** Verified province slug in the active backend catalog; null when no unique province exists. */
  provinceSlug: string | null;
  color: string;
  accent: string;
}

/** Rich metadata shared by the wizard zone cards and the SearchBar zone list. */
const ZONE_DEFINITIONS: Record<string, CityZoneDefinition> = {
  qeshm: {
    id: "qeshm",
    name: "قشم",
    nameEn: "Qeshm",
    province: "هرمزگان",
    provinceSlug: "hormozgan",
    color: "#0C6F6A",
    accent: "#E0B458",
  },
  kish: {
    id: "kish",
    name: "کیش",
    nameEn: "Kish",
    province: "هرمزگان",
    provinceSlug: "hormozgan",
    color: "#155FA0",
    accent: "#F2A71B",
  },
  arvand: {
    id: "arvand",
    name: "اروند",
    nameEn: "Arvand",
    province: "خوزستان",
    provinceSlug: "khuzestan",
    color: "#1C4FA1",
    accent: "#D64F43",
  },
  maku: {
    id: "maku",
    name: "ماکو",
    nameEn: "Maku",
    province: "آذربایجان غربی",
    provinceSlug: "west-azerbaijan",
    color: "#2E6B8C",
    accent: "#CFE3EC",
  },
  aras: {
    id: "aras",
    name: "ارس",
    nameEn: "Aras",
    province: "آذربایجان شرقی",
    provinceSlug: "east-azerbaijan",
    color: "#0E6E4E",
    accent: "#CDECD9",
  },
  anzali: {
    id: "anzali",
    name: "انزلی",
    nameEn: "Anzali",
    province: "گیلان",
    provinceSlug: "gilan",
    color: "#1652A8",
    accent: "#5AB6D9",
  },
  chabahar: {
    id: "chabahar",
    name: "چابهار",
    nameEn: "Chabahar",
    province: "سیستان و بلوچستان",
    provinceSlug: "sistan-and-baluchestan",
    color: "#0A4D68",
    accent: "#F2C14E",
  },
  mazandaran: {
    id: "mazandaran",
    name: "مازندران",
    nameEn: "Mazandaran",
    province: "مازندران",
    provinceSlug: "mazandaran",
    color: "#0F6B3C",
    accent: "#BFE3C9",
  },
  incheborun: {
    id: "incheborun",
    name: "اینچه‌برون",
    nameEn: "Incheh Borun",
    province: "گلستان",
    provinceSlug: "golestan",
    color: "#1A6B5A",
    accent: "#E8C547",
  },
  bushehr: {
    id: "bushehr",
    name: "بوشهر",
    nameEn: "Bushehr",
    province: "بوشهر",
    provinceSlug: "bushehr",
    color: "#0B5E8A",
    accent: "#F0A030",
  },
  qasreshirin: {
    id: "qasreshirin",
    name: "قصر شیرین",
    nameEn: "Qasre Shirin",
    province: "کرمانشاه",
    provinceSlug: "kermanshah",
    color: "#0E7A7A",
    accent: "#B5E8E8",
  },
  other: {
    id: "other",
    name: "سایر",
    nameEn: "Other",
    province: "سایر مناطق",
    provinceSlug: null,
    color: "#2B313B",
    accent: "#C08A3E",
  },
};

/** SearchBar zone order is kept exactly as before. */
const CITY_FILTER_ZONE_IDS = [
  "qeshm",
  "kish",
  "aras",
  "arvand",
  "maku",
  "anzali",
  "chabahar",
  "mazandaran",
  "bushehr",
  "incheborun",
  "qasreshirin",
  "other",
] as const;

/** Wizard zone-card order is kept exactly as before. */
const WIZARD_ZONE_IDS = [
  "qeshm",
  "kish",
  "arvand",
  "maku",
  "aras",
  "anzali",
  "chabahar",
  "mazandaran",
  "incheborun",
  "bushehr",
  "qasreshirin",
  "other",
] as const;

export const CITY_FILTER_ZONES: { v: string; label: string }[] = [
  { v: "All", label: "همه مناطق" },
  ...CITY_FILTER_ZONE_IDS.map((id) => ({
    v: id,
    label: id === "other" ? "سایر مناطق" : ZONE_DEFINITIONS[id].name,
  })),
];

export const FREE_ZONES: CityZoneDefinition[] = WIZARD_ZONE_IDS.map(
  (id) => ZONE_DEFINITIONS[id],
);

/**
 * Exact SearchBar zone -> city option lists. "همه شهرها" is a season control
 * entry and "سایر" is the manual-entry option; both are preserved verbatim.
 */
export const ZONE_CITIES: Record<string, string[]> = {
  qeshm: [
    "همه شهرها",
    "قشم",
    "بندرعباس",
    "میناب",
    "بندرلنگه",
    "رودان",
    "حاجی‌آباد",
    "پارسیان",
    "بندرخمیر",
    "سیریک",
    "جاسک",
    "بستک",
    "درگهان",
    "کنگ",
    "سایر",
  ],
  kish: [
    "همه شهرها",
    "کیش",
    "بندرعباس",
    "میناب",
    "بندرلنگه",
    "رودان",
    "حاجی‌آباد",
    "پارسیان",
    "بندرخمیر",
    "سیریک",
    "جاسک",
    "بستک",
    "کنگ",
    "سایر",
  ],
  arvand: [
    "همه شهرها",
    "آبادان",
    "خرمشهر",
    "اهواز",
    "ماهشهر",
    "بندر امام",
    "شادگان",
    "سوسنگرد",
    "سایر",
  ],
  anzali: [
    "همه شهرها",
    "بندرانزلی",
    "رشت",
    "لاهیجان",
    "لنگرود",
    "رودسر",
    "آستانه اشرفیه",
    "فومن",
    "صومعه‌سرا",
    "تالش",
    "آستارا",
    "سیاهکل",
    "خمام",
    "ماسال",
    "رودبار",
    "سایر",
  ],
  aras: [
    "همه شهرها",
    "جلفا",
    "هادیشهر",
    "تبریز",
    "مرند",
    "اهر",
    "شبستر",
    "آذرشهر",
    "بستان‌آباد",
    "اسکو",
    "سهند",
    "کلیبر",
    "ورزقان",
    "سایر",
  ],
  maku: [
    "همه شهرها",
    "ماکو",
    "بازرگان",
    "شوط",
    "پلدشت",
    "چالدران",
    "سایر",
  ],
  chabahar: ["همه شهرها", "چابهار", "کنارک", "سایر"],
  incheborun: ["همه شهرها", "اینچه‌برون", "گنبدکاووس", "سایر"],
  bushehr: ["همه شهرها", "بوشهر", "سایر"],
  mazandaran: [
    "همه شهرها",
    "ساری",
    "آمل",
    "بابل",
    "قائم‌شهر",
    "بابلسر",
    "نوشهر",
    "چالوس",
    "محمودآباد",
    "فریدونکنار",
    "تنکابن",
    "سایر",
  ],
  qasreshirin: ["همه شهرها", "قصر شیرین", "سایر"],
  other: ["همه شهرها", "سایر"],
};

export function getZoneCities(zoneId: string): string[] {
  return ZONE_CITIES[zoneId] ?? [];
}

/**
 * Wizard single-city options derived from the same `ZONE_CITIES` map:
 * - no "همه شهرها" entry (the wizard selects one city, not a multi-select);
 * - "other" stays empty so the user types a city in the province selector flow.
 */
export const WIZARD_ZONE_CITY_OPTIONS: Record<string, string[]> = Object.fromEntries(
  Object.entries(ZONE_CITIES).map(([zoneId, list]) => [
    zoneId,
    zoneId === "other" ? [] : list.filter((city) => city !== "همه شهرها"),
  ]),
);

/** Backwards-compatible name for the wizard option map. */
export const ZONE_CITY_OPTIONS = WIZARD_ZONE_CITY_OPTIONS;

/** Normalizes old/SearchBar `cityNames` storage values into a string array. */
export function normalizeCityNames(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((x) => typeof x === "string" && x && x !== "All" && x !== "همه شهرها");
  }
  if (typeof raw === "string" && raw && raw !== "All" && raw !== "همه شهرها") {
    return [raw];
  }
  return [];
}

/**
 * Normalization for UI search filtering (SearchBar and wizard suggestion
 * filtering). It is intentionally the existing loose search normalization:
 * removes ZWNJ/zero-width characters and spaces and folds Arabic/Persian
 * letter variants so typing finds an option.
 */
export function normalizeCitySearchText(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[\u200c\u200b\u200d\ufeff]/g, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/أ|إ|آ/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/\s+/g, "");
}

/**
 * Conservative normalization for city *identity* matching. It folds standard
 * Persian/Arabic letter forms and repeated spaces, but keeps ZWNJ and word
 * spacing distinct so those differences require a reviewed alias.
 */
export function normalizeCityName(s: string): string {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/أ|إ|آ/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/\s+/g, " ");
}

/**
 * Reviewed aliases only. Each entry is an explicit spelling, spacing or ZWNJ
 * difference between an existing UI option and the official active catalog
 * name. Do not add approximations, shortened names or unrelated cities here.
 */
export const REVIEWED_CITY_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  // spacing: attached vs detached "بندر"
  "بندرعباس": "بندر عباس",
  "بندرلنگه": "بندر لنگه",
  "بندر انزلی": "بندرانزلی",
  // ZWNJ vs space
  "حاجی‌آباد": "حاجی آباد",
  "صومعه‌سرا": "صومعه سرا",
  "بستان‌آباد": "بستان آباد",
  "اینچه‌برون": "اینچه برون",
  // Persian orthography (ئ/ی) + spacing
  "قائم‌شهر": "قایم شهر",
  // spacing
  "قصر شیرین": "قصرشیرین",
});

/** Discoverable alias for the same reviewed table. */
export const CITY_NAME_ALIASES = REVIEWED_CITY_ALIASES;

export function getReviewedCityAliasTarget(label: string): string | null {
  const trimmed = String(label ?? "").trim();
  if (!trimmed) return null;
  if (Object.prototype.hasOwnProperty.call(REVIEWED_CITY_ALIASES, trimmed)) {
    return REVIEWED_CITY_ALIASES[trimmed] ?? null;
  }
  const normalized = normalizeCityName(trimmed);
  for (const [from, to] of Object.entries(REVIEWED_CITY_ALIASES)) {
    if (normalizeCityName(from) === normalized) return to;
  }
  return null;
}

/** Returns the reviewed alias target when one exists, otherwise the trimmed label. */
export function applyReviewedCityAlias(label: string): string {
  return getReviewedCityAliasTarget(label) ?? String(label ?? "").trim();
}

export type CityResolutionReason =
  | "needs_province"
  | "province_not_found"
  | "city_not_found"
  | "ambiguous"
  | "catalog_error";

export type CitySelectionResolution =
  | { status: "empty" }
  | { status: "loading" }
  | {
      status: "resolved";
      city: City;
      province: Province;
      matchedBy: "exact" | "reviewed_alias";
      label: string;
    }
  | {
      status: "unavailable";
      reason: CityResolutionReason;
      label: string;
    };

type LookupProvince = Province & { isActive?: boolean };
type LookupCity = City & { isActive?: boolean };

function isActive(row: { isActive?: boolean }): boolean {
  return row.isActive !== false;
}

/**
 * Resolves the active province for a UI zone ID. The shared zone definition
 * carries both the province slug and its display name; the active catalog is
 * still the authority for the province ID.
 */
export function resolveProvinceForZone(
  zoneId: string | null | undefined,
  provinces: readonly LookupProvince[],
): Province | null {
  if (!zoneId) return null;
  const definition = ZONE_DEFINITIONS[zoneId];
  if (!definition?.provinceSlug) return null;
  const active = provinces.filter(isActive);
  const bySlug = active.find((province) => province.slug === definition.provinceSlug);
  if (bySlug) return bySlug;
  const wantedName = normalizeCityName(definition.province);
  const byName = active.filter((province) => normalizeCityName(province.name) === wantedName);
  return byName.length === 1 ? byName[0] : null;
}

function unavailable(
  label: string,
  reason: CityResolutionReason,
): CitySelectionResolution {
  return { status: "unavailable", reason, label };
}

/**
 * Resolves one city label inside one verified active province.
 *
 * Exact normalized matches win. If none exist, only an explicit reviewed alias
 * is tried. More than one matching active city in the same province is an
 * ambiguity and stays unresolved.
 */
export function resolveCityInProvince(
  label: string,
  province: LookupProvince,
  cities: readonly LookupCity[],
): CitySelectionResolution {
  const trimmed = String(label ?? "").trim();
  if (!trimmed) return { status: "empty" };
  if (!isActive(province)) return unavailable(trimmed, "province_not_found");

  const scoped = cities.filter(
    (city) => isActive(city) && city.provinceId === province.id,
  );

  const exactTarget = normalizeCityName(trimmed);
  const exactMatches = scoped.filter((city) => normalizeCityName(city.name) === exactTarget);
  if (exactMatches.length === 1) {
    return {
      status: "resolved",
      city: exactMatches[0],
      province,
      matchedBy: "exact",
      label: trimmed,
    };
  }
  if (exactMatches.length > 1) return unavailable(trimmed, "ambiguous");

  const aliasTarget = getReviewedCityAliasTarget(trimmed);
  if (!aliasTarget) return unavailable(trimmed, "city_not_found");
  const aliasNormalized = normalizeCityName(aliasTarget);
  if (aliasNormalized === exactTarget) return unavailable(trimmed, "city_not_found");

  const aliasMatches = scoped.filter(
    (city) => normalizeCityName(city.name) === aliasNormalized,
  );
  if (aliasMatches.length === 1) {
    return {
      status: "resolved",
      city: aliasMatches[0],
      province,
      matchedBy: "reviewed_alias",
      label: trimmed,
    };
  }
  if (aliasMatches.length > 1) return unavailable(trimmed, "ambiguous");
  return unavailable(trimmed, "city_not_found");
}

/**
 * Resolves a wizard city selection through either an explicit active province
 * or the verified province of the selected UI zone. A city name by itself is
 * never resolved globally, and the returned city always belongs to the chosen
 * active province.
 */
export function resolveCitySelection(input: {
  label: string;
  selectedProvinceId?: string | null;
  zoneId?: string | null;
  provinces: readonly LookupProvince[];
  cities: readonly LookupCity[];
}): CitySelectionResolution {
  const trimmed = String(input.label ?? "").trim();
  if (!trimmed) return { status: "empty" };

  const activeProvinces = input.provinces.filter(isActive);
  let province: LookupProvince | undefined;

  if (input.selectedProvinceId) {
    province = activeProvinces.find((row) => row.id === input.selectedProvinceId);
    if (!province) return unavailable(trimmed, "province_not_found");
  } else if (input.zoneId) {
    const definition = ZONE_DEFINITIONS[input.zoneId];
    if (!definition) return unavailable(trimmed, "needs_province");
    if (!definition.provinceSlug) return unavailable(trimmed, "needs_province");
    province = activeProvinces.find((row) => row.slug === definition.provinceSlug);
    if (!province) {
      const wantedName = normalizeCityName(definition.province);
      const byName = activeProvinces.filter(
        (row) => normalizeCityName(row.name) === wantedName,
      );
      province = byName.length === 1 ? byName[0] : undefined;
    }
    if (!province) return unavailable(trimmed, "province_not_found");
  } else {
    return unavailable(trimmed, "needs_province");
  }

  return resolveCityInProvince(trimmed, province, input.cities);
}
