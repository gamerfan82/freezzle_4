"use client";

import { useState, useCallback, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Header from "@/components/Header";
import Stories from "@/components/Stories";
import Hero from "@/components/Hero";
import SearchBar, {
  type FilterState,
  initialFilters,
  normalizeCityNames,
} from "@/components/SearchBar";
import ResultsHeader from "@/components/ResultsHeader";
import BrandPills from "@/components/BrandPills";
import PublicListingsFeed from "@/components/PublicListingsFeed";
import Footer from "@/components/Footer";
import { brandCatalog } from "@/lib/listings";
import { HOME_SCROLL_KEY, RESTORE_SCROLL_FLAG } from "@/lib/goBack";
import {
  FEED_SORT_OPTIONS,
  feedSortHref,
  isFeedSort,
  normalizeFeedSort,
} from "@/lib/feed/feedSort";
import { adaptPublicListingPage } from "@/lib/listingsAdapter";
import type { ListingSort } from "@/lib/api/listings";
import {
  buildFeedQuery,
  hasActiveFeedFilters,
  type FeedCatalogData,
} from "@/lib/feed/feedQuery";
import { usePublicListingFeed, useFeedCatalog } from "@/lib/feed/usePublicListingFeed";

const SAVED_SEARCH_KEY = "freezzle_saved_search";
/** فیلتر فعال جلسه — تا بعد از ورود به آگهی / صفحه بعد نپرد */
const ACTIVE_FILTERS_KEY = "freezzle_active_filters";

/** نرمال‌سازی حروف فارسی برای جستجوی انعطاف‌پذیر (آ/ا، ی/ي، ک/ك، فاصله، نیم‌فاصله و ...) */
function normalizeFa(str: string): string {
  return String(str)
    .toLowerCase()
    .replace(/[آأإٱ]/g, "ا")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/[\u200c\u200b\u200d\ufeff]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

/** آیا دو نام برند بعد از نرمال‌سازی یکی هستند؟ */
function brandsEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  return normalizeFa(a) === normalizeFa(b);
}

/** پیدا کردن برند از روی متن جستجو (بنز، بی ام و، bmw، ...) */
function matchBrandFromQuery(qRaw: string): { id: string; name: string } | null {
  const q = normalizeFa(qRaw);
  if (!q || q.length < 2) return null;

  // نام‌های مستعار رایج
  const aliases: Record<string, string> = {
    بنز: "mercedes",
    مرسدس: "mercedes",
    مرسدسبنز: "mercedes",
    بیامو: "bmw",
    بیمو: "bmw",
    bmw: "bmw",
    تویوتا: "toyota",
    toyota: "toyota",
  };
  if (aliases[q]) {
    const id = aliases[q];
    const found = brandCatalog.find((b) => b.id === id);
    if (found) return found;
  }

  // مچ با نام کاتالوگ
  for (const b of brandCatalog) {
    const nameNorm = normalizeFa(b.name);
    if (!nameNorm) continue;
    if (nameNorm === q || nameNorm.includes(q) || q.includes(nameNorm)) {
      return b;
    }
  }
  return null;
}

function loadSavedSearch(): {
  filters: FilterState;
  cityLabel: string;
  /** `null` when the saved search has no valid sort of its own. */
  sort: ListingSort | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SAVED_SEARCH_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data) return null;

    const rawFilters = data.filters ?? {};
    const filters: FilterState = {
      ...initialFilters,
      ...rawFilters,
      cityNames: normalizeCityNames(
        rawFilters.cityNames ?? (rawFilters as { cityName?: string }).cityName
      ),
    };

    return {
      filters,
      cityLabel: data.cityLabel ?? "همه مناطق",
      sort: isFeedSort(data.sort) ? data.sort : null,
    };
  } catch {
    return null;
  }
}

function clearSavedSearch() {
  try {
    localStorage.removeItem(SAVED_SEARCH_KEY);
  } catch {
    // ignore
  }
}

type ActiveFiltersPayload = {
  filters: FilterState;
  cityLabel: string;
  selectedBrand: string;
};

function loadActiveFilters(): ActiveFiltersPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(ACTIVE_FILTERS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<ActiveFiltersPayload>;
    if (!data || !data.filters) return null;
    const rawFilters = data.filters ?? {};
    return {
      filters: {
        ...initialFilters,
        ...rawFilters,
        cityNames: normalizeCityNames(
          rawFilters.cityNames ?? (rawFilters as { cityName?: string }).cityName
        ),
      },
      cityLabel: data.cityLabel ?? "همه مناطق",
      selectedBrand: data.selectedBrand ?? "all",
    };
  } catch {
    return null;
  }
}

function saveActiveFilters(payload: ActiveFiltersPayload) {
  try {
    sessionStorage.setItem(ACTIVE_FILTERS_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

export default function HomePage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [cityLabel, setCityLabel] = useState("همه مناطق");
  const [filters, setFilters] = useState<FilterState>(initialFilters);
  const [restored, setRestored] = useState(false);
  const [ready, setReady] = useState(false);
  const [searchKey, setSearchKey] = useState(0);

  const isRestoringRef = useRef(false);
  const scrollSaveEnabledRef = useRef(false);
  const scrollTargetRef = useRef<number | null>(null);

  // مرتب‌سازی فقط از URL می‌آید (`?sort=`) تا دو منبع وضعیت نداشته باشیم.
  const sort = normalizeFeedSort(searchParams.get("sort"));
  const sortRef = useRef<ListingSort>(sort);
  const paramsRef = useRef(searchParams);
  const routerRef = useRef(router);

  // آینه‌های URL برای افکت بازیابی، تا با هر تغییر مرتب‌سازی افکت دوباره اجرا نشود.
  useEffect(() => {
    sortRef.current = sort;
    paramsRef.current = searchParams;
    routerRef.current = router;
  });

  const catalog = useFeedCatalog();

  // ذخیره موقعیت اسکرول صفحه اصلی (برای بازگشت از درباره/تماس/شکایات/فوتر)
  // نکته: فقط وقتی هنوز روی "/" هستیم ذخیره می‌کنیم، تا اسکرول‌های بعد از شروع
  // رفتن به صفحه دیگر (پرش به بالا / کوتاه شدن صفحه) مقدار ذخیره‌شده را صفر نکنند.
  useEffect(() => {
    const save = (y: number) => {
      if (!scrollSaveEnabledRef.current) return;
      if (window.location.pathname !== "/") return;
      try {
        sessionStorage.setItem(HOME_SCROLL_KEY, String(Math.round(y)));
      } catch {
        /* ignore */
      }
    };

    const onScroll = () => save(window.scrollY);

    // لحظه کلیک: اسکرول را ذخیره کن + اگر لینک داخلی به صفحه دیگر است پرچم بازگشت را بگذار
    const onClick = (e: MouseEvent) => {
      save(window.scrollY);

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      try {
        const url = new URL(anchor.href, window.location.origin);
        const leavingHome =
          url.origin === window.location.origin &&
          url.pathname !== "/" &&
          url.pathname !== "";
        if (leavingHome) {
          sessionStorage.setItem(RESTORE_SCROLL_FLAG, String(Date.now()));
        }
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  // بازگردانی اسکرول: وقتی با دکمه «بازگشت» داخل صفحه یا دکمه back مرورگر برگشته باشد
  useLayoutEffect(() => {
    if (!ready) return;

    if (scrollTargetRef.current === null) {
      let target = 0;
      try {
        const flag = Number(sessionStorage.getItem(RESTORE_SCROLL_FLAG) || 0);
        sessionStorage.removeItem(RESTORE_SCROLL_FLAG);

        const fromAppBack = !!(flag && Date.now() - flag < 15000);

        let fromBrowserBack = false;
        try {
          const nav = performance.getEntriesByType?.(
            "navigation"
          )?.[0] as PerformanceNavigationTiming | undefined;
          fromBrowserBack = nav?.type === "back_forward";
        } catch {
          /* ignore */
        }

        if (fromAppBack || fromBrowserBack) {
          target = Number(sessionStorage.getItem(HOME_SCROLL_KEY) || 0) || 0;
        }
      } catch {
        /* ignore */
      }
      scrollTargetRef.current = target;
    }
    const target = scrollTargetRef.current;

    if (!target) {
      scrollSaveEnabledRef.current = true;
      try {
        if (sessionStorage.getItem(HOME_SCROLL_KEY) === null) {
          sessionStorage.setItem(HOME_SCROLL_KEY, "0");
        }
      } catch {
        /* ignore */
      }
      return;
    }

    const jump = () =>
      window.scrollTo({ top: target, left: 0, behavior: "instant" as ScrollBehavior });
    const reveal = () => {
      document.body.style.visibility = "";
    };

    document.body.style.visibility = "hidden";
    jump();

    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      jump();
      tries += 1;
      if ((Math.abs(window.scrollY - target) > 2 || tries < 2) && tries < 20) {
        timer = setTimeout(attempt, 50);
      } else {
        scrollSaveEnabledRef.current = true;
        reveal();
      }
    };
    timer = setTimeout(attempt, 0);
    return () => {
      clearTimeout(timer);
      reveal();
    };
  }, [ready]);

  // فقط به q و city وابسته باش — عوض شدن ?page= فیلتر را ریست نکند
  const urlQ = searchParams.get("q")?.trim() || "";
  const urlCity = searchParams.get("city")?.trim() || "";

  useEffect(() => {
    const q = urlQ || undefined;
    const cityParam = urlCity || undefined;

    const cityMap: Record<string, string> = {
      qeshm: "قشم",
      kish: "کیش",
      aras: "ارس",
      arvand: "اروند",
      maku: "ماکو",
      anzali: "انزلی",
      chabahar: "چابهار",
      mazandaran: "مازندران",
      incheborun: "اینچه‌برون",
      bushehr: "بوشهر",
      qasreshirin: "قصر شیرین",
      other: "سایر مناطق",
    };

    if (q || cityParam) {
      isRestoringRef.current = true;

      const matchedBrand = q ? matchBrandFromQuery(q) : null;
      const validCity = cityParam && cityMap[cityParam] ? cityParam : "All";
      const nextCityLabel =
        validCity !== "All" ? cityMap[validCity] : "همه مناطق";

      const nextFilters: FilterState = {
        ...initialFilters,
        keyword: matchedBrand ? "" : q || "",
        brand: matchedBrand ? matchedBrand.name : "",
        model: "",
        city: validCity,
      };

      setFilters(nextFilters);
      setCityLabel(nextCityLabel);
      setRestored(false);
      setSearchKey((k) => k + 1);
      clearSavedSearch();
      saveActiveFilters({
        filters: nextFilters,
        cityLabel: nextCityLabel,
        selectedBrand: "all",
      });

      const t = setTimeout(() => {
        isRestoringRef.current = false;
      }, 400);
      setReady(true);
      return () => clearTimeout(t);
    }

    // فیلتر فعال جلسه (بعد از ورود به آگهی یا صفحه‌بندی)
    const active = loadActiveFilters();
    if (active) {
      isRestoringRef.current = true;
      setFilters(active.filters);
      setCityLabel(active.cityLabel);
      setRestored(false);
      setSearchKey((k) => k + 1);

      const t = setTimeout(() => {
        isRestoringRef.current = false;
      }, 400);
      setReady(true);
      return () => clearTimeout(t);
    }

    // جستجوی ذخیره‌شده کاربر (دکمه ذخیره جستجو)
    const saved = loadSavedSearch();
    if (saved) {
      isRestoringRef.current = true;
      setFilters(saved.filters);
      setCityLabel(saved.cityLabel);
      setRestored(true);
      setSearchKey((k) => k + 1);
      saveActiveFilters({
        filters: saved.filters,
        cityLabel: saved.cityLabel,
        selectedBrand: "all",
      });

      // فقط اگر خود جستجوی ذخیره‌شده مرتب‌سازی معتبر داشته باشد، همان را در URL بگذار.
      if (saved.sort && saved.sort !== sortRef.current) {
        routerRef.current.replace(feedSortHref(paramsRef.current, saved.sort), {
          scroll: false,
        });
      }

      const t = setTimeout(() => {
        isRestoringRef.current = false;
      }, 400);
      setReady(true);
      return () => clearTimeout(t);
    }

    isRestoringRef.current = true;
    setFilters(initialFilters);
    setCityLabel("همه مناطق");
    setRestored(false);
    setSearchKey((k) => k + 1);

    const t = setTimeout(() => {
      isRestoringRef.current = false;
    }, 400);
    setReady(true);
    return () => clearTimeout(t);
  }, [urlQ, urlCity]);

  const handleFiltersChange = useCallback((next: FilterState) => {
    if (isRestoringRef.current) return;

    setFilters(next);
    setRestored(false);
    clearSavedSearch();
  }, []);

  // ذخیره فیلتر فعال — بعد از آگهی / صفحه‌بندی بازیابی می‌شود
  useEffect(() => {
    if (!ready || isRestoringRef.current) return;
    saveActiveFilters({
      filters,
      cityLabel,
      selectedBrand: "all",
    });
  }, [filters, cityLabel, sort, ready]);

  const handleCityChange = useCallback((_value: string, label: string) => {
    if (isRestoringRef.current) return;

    setCityLabel(label);
    setRestored(false);
    clearSavedSearch();
  }, []);

  const handleBrandChange = useCallback((brandId: string, brandName: string) => {
    if (isRestoringRef.current) return;

    setFilters((prev) => ({
      ...prev,
      brand: brandId === "all" ? "" : brandName,
      // با عوض شدن برند، مدل قبلی پاک شود تا نتیجه صفر جعلی ندهد
      model: "",
      // با انتخاب برند از قرص‌ها، keyword هدر را پاک کن تا تداخل نکند
      keyword: brandId === "all" ? prev.keyword : "",
    }));
    setRestored(false);
    clearSavedSearch();
  }, []);

  const handleSortChange = useCallback((value: string) => {
    const next = normalizeFeedSort(value);
    if (next === sortRef.current) return;

    setRestored(false);
    clearSavedSearch();
    // push تا Back/Forward همان مرتب‌سازی قبلی را برگرداند؛ فقط sort عوض می‌شود.
    routerRef.current.push(feedSortHref(paramsRef.current, next), { scroll: false });

    // اگر کاربر پایین فید است، به بالای نتایج برگرد تا ترتیب جدید از ابتدا دیده شود.
    const header = document.getElementById("results-header");
    if (header) {
      const top = header.getBoundingClientRect().top;
      if (top < 0) {
        window.scrollTo({ top: top + window.scrollY - 72, behavior: "smooth" });
      }
    }
  }, []);

  /** برند فعال بین قرص‌ها = سازندهٔ سرور با همان نام/UUID */
  const selectedBrand = useMemo(() => {
    const brand = (filters.brand || "").trim();
    if (!brand) return "all";
    const make = catalog.makes.find(
      (row) =>
        row.id === brand ||
        row.slug === brand ||
        brandsEqual(row.name, brand)
    );
    return make?.id ?? "all";
  }, [filters.brand, catalog.makes]);

  const catalogForQuery: FeedCatalogData = useMemo(
    () => ({
      makes: catalog.makes,
      modelsByMake: catalog.modelsByMake,
      bodyTypes: catalog.bodyTypes,
      cities: catalog.cities,
    }),
    [catalog],
  );

  const feedInput = useMemo(
    () => ({ filters, sort, selectedBrand }),
    [filters, sort, selectedBrand],
  );

  const feedQuery = useMemo(
    () => buildFeedQuery(feedInput, catalogForQuery),
    [feedInput, catalogForQuery],
  );

  const feed = usePublicListingFeed(catalog.ready ? feedQuery.query : null);

  const lookups = useMemo(() => {
    const makeById = new Map(catalog.makes.map((row) => [row.id, row.name]));
    const modelById = new Map(
      Object.values(catalog.modelsByMake)
        .flat()
        .map((row) => [row.id, row.name]),
    );
    const cityById = new Map(catalog.cities.map((row) => [row.id, row.name]));
    const bodyTypeById = new Map(catalog.bodyTypes.map((row) => [row.id, row.name]));

    return {
      makeName: (id: string) => makeById.get(id),
      modelName: (id: string) => modelById.get(id),
      cityName: (id: string | null) => (id ? cityById.get(id) : undefined),
      bodyTypeName: (id: string | null) => (id ? bodyTypeById.get(id) : undefined),
    };
  }, [catalog]);

  const adaptedPages = useMemo(
    () => feed.pages.map((page) => adaptPublicListingPage(page, lookups)),
    [feed.pages, lookups],
  );

  if (!ready) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="max-w-[1180px] mx-auto px-6 py-20 text-center text-[var(--muted)]">
          در حال بارگذاری...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Header />
      <Stories />
      <Hero />
      <SearchBar
        key={searchKey}
        defaultFilters={filters}
        onCityChange={handleCityChange}
        onFiltersChange={handleFiltersChange}
      />
      <ResultsHeader
        totalCount={feed.items.length}
        partialCount={!!feed.nextCursor}
        countPending={feed.status !== "ready"}
        cityLabel={cityLabel}
        filters={filters}
        sort={sort}
        onSortChange={handleSortChange}
        restored={restored}
        title="خودروهای موجود"
        sortOptions={FEED_SORT_OPTIONS}
      />
      <BrandPills
        selectedBrand={selectedBrand}
        onBrandChange={handleBrandChange}
        brands={catalog.ready ? catalog.makes.map((make) => ({ id: make.id, name: make.name })) : []}
      />
      <PublicListingsFeed
        pages={adaptedPages}
        status={feed.status}
        error={feed.error}
        nextCursor={feed.nextCursor}
        loadingMore={feed.loadingMore}
        hasFilters={hasActiveFeedFilters(feedInput)}
        notes={feedQuery.notes}
        cityZone={filters.city || "All"}
        onLoadMore={feed.loadMore}
        onRetry={feed.retry}
      />
      <Footer />
    </div>
  );
}
