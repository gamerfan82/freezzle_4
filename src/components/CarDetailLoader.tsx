"use client";

/**
 * `/car/[id]` — the primary vehicle detail page (P4-VEHICLE-VIEW-02).
 *
 * The route segment is the backend's public `slug`, and the listing is read
 * from `GET /api/v1/listings/:slug`. States:
 * - loading;
 * - ready, rendered through the legacy `ListingDetail` UI in API data mode;
 * - not-found — the backend's uniform 404 for unknown/draft/expired/sold/
 *   deleted listings, with no local fallback of any kind;
 * - a retryable network/server failure, never shown as "آگهی پیدا نشد".
 *
 * A request is ignored when the slug changes before it settles, so a slow
 * response can never replace the page with another listing's data.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import ListingDetail from "@/components/ListingDetail";
import { loadVehicleSpecReferenceView } from "@/app/car/[id]/vehicleReferenceAction";
import { fetchListingDetail } from "@/lib/api/listingDetail";
import {
  resolveListingTaxonomySlugs,
  resolveSellerListingNames,
} from "@/lib/listingCatalog";
import { classifyDetailFailure, type DetailFailure } from "@/lib/listingDetailModel";
import type { VehicleSpecReferenceResult } from "@/lib/vehicleReferenceView";
import {
  adaptLegacyCarDetail,
  legacyCarDetailToListing,
  type LegacyCarDetail,
} from "@/lib/legacyCarDetailModel";
import { isLegacyLocalListingId } from "@/lib/detailRoute";

type Props = {
  /** Public listing slug from the route segment (already percent-decoded). */
  slug: string;
  backHref?: string;
  backLabel?: string;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; listing: LegacyCarDetail; reference: VehicleSpecReferenceResult }
  | { status: "failure"; reason: DetailFailure }
  | { status: "legacy-local" };

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div dir="rtl" className="max-w-[1180px] mx-auto px-6 py-24 min-h-[50vh] text-center">
    {children}
  </div>
);

export default function CarDetailLoader({
  slug,
  backHref = "/",
  backLabel = "بازگشت به آگهی‌ها",
}: Props) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    // P5-C2.1 — a legacy `my-…` id is local-only and never a public API slug.
    if (isLegacyLocalListingId(slug)) {
      setState({ status: "legacy-local" });
      return () => {
        cancelled = true;
      };
    }

    fetchListingDetail(slug)
      .then(async (dto) => {
        // Names and taxonomy slugs come from the catalog caches the feed already
        // loads; a catalog failure only costs a label and never fails the listing.
        const [names, slugs] = await Promise.all([
          resolveSellerListingNames({
            categoryId: dto.categoryId,
            makeId: dto.makeId,
            modelId: dto.modelId,
            bodyTypeId: dto.bodyTypeId,
            cityId: dto.cityId,
            freeZoneId: dto.freeZoneId,
          }),
          resolveListingTaxonomySlugs({
            categoryId: dto.categoryId,
            makeId: dto.makeId,
            modelId: dto.modelId,
          }),
        ]);

        let reference: VehicleSpecReferenceResult = { status: "hidden" };
        if (slugs.categorySlug && slugs.makeSlug && slugs.modelSlug) {
          try {
            reference = await loadVehicleSpecReferenceView({
              categorySlug: slugs.categorySlug,
              makeSlug: slugs.makeSlug,
              modelSlug: slugs.modelSlug,
            });
          } catch {
            // Reference data is optional; a failure never blocks the listing.
            reference = { status: "hidden" };
          }
        }

        if (!cancelled) {
          setState({
            status: "ready",
            listing: adaptLegacyCarDetail(dto, names),
            reference,
          });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "failure", reason: classifyDetailFailure(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  if (state.status === "loading") {
    return (
      <Shell>
        <p data-testid="legacy-car-loading" className="text-[14px] text-[var(--muted)]">
          در حال بارگذاری آگهی…
        </p>
      </Shell>
    );
  }

  if (state.status === "legacy-local") {
    return (
      <Shell>
        <div data-testid="legacy-car-unavailable" data-reason="legacy-local">
          <h1 className="text-[24px] font-bold text-[var(--text)] mb-3">آگهی پیدا نشد</h1>
          <p className="text-[14.5px] text-[var(--muted)] mb-8">
            این آگهی فقط در مرورگر قبلی ذخیره شده بود و در سرور فری‌زل ثبت نشده است.
          </p>
          <Link
            href={backHref}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[var(--green)] text-white text-[14px] font-semibold hover:bg-[var(--green-light)]"
          >
            {backLabel}
          </Link>
        </div>
      </Shell>
    );
  }

  if (state.status === "failure") {
    // The same Persian not-found page `car/[id]/not-found.tsx` shows.
    if (state.reason === "not-found") {
      return (
        <Shell>
          <div data-testid="legacy-car-not-found">
            <h1 className="text-[24px] font-bold text-[var(--text)] mb-3">آگهی پیدا نشد</h1>
            <p className="text-[14.5px] text-[var(--muted)] mb-8">
              این آگهی حذف شده یا آدرس اشتباه است.
            </p>
            <Link
              href={backHref}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[var(--green)] text-white text-[14px] font-semibold hover:bg-[var(--green-light)]"
            >
              {backLabel}
            </Link>
          </div>
        </Shell>
      );
    }

    return (
      <Shell>
        <div data-testid="legacy-car-error" data-reason={state.reason}>
          <h1 className="text-[22px] font-bold text-[var(--text)] mb-3">
            بارگذاری آگهی ناموفق بود
          </h1>
          <p className="text-[14.5px] text-[var(--muted)] mb-8">
            {state.reason === "server"
              ? "سرور نتوانست این آگهی را برگرداند. لطفاً دوباره تلاش کنید."
              : "ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید و دوباره تلاش کنید."}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              data-testid="legacy-car-retry"
              onClick={retry}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[var(--green)] text-white text-[14px] font-semibold hover:bg-[var(--green-light)]"
            >
              تلاش دوباره
            </button>
            <Link
              href={backHref}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-[var(--line)] text-[var(--text)] text-[14px] font-semibold"
            >
              {backLabel}
            </Link>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <ListingDetail
      listing={legacyCarDetailToListing(state.listing)}
      api={state.listing}
      vehicleSpecReference={state.reference.status === "matched" ? state.reference : undefined}
      backHref={backHref}
      backLabel={backLabel}
    />
  );
}
