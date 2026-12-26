/**
 * The homepage sort contract (SORT-02).
 *
 * The URL is the canonical source of the selected sort: `?sort=` is read on
 * load and written on every change, so a refresh, a back/forward step and a
 * shared link all show the same order.
 *
 * Only the sorts the public feed applies honestly are listed here:
 * - price sorts wait for an approved mixed-currency solution;
 * - the server has no `year_asc` and no `km_desc`;
 * - `popular` is not a product decision yet.
 *
 * `SUPPORTED_FEED_SORTS` in `../api/listings` is the single accepted set; the
 * options below never introduce a value the API client would reject.
 */
import { SUPPORTED_FEED_SORTS, type ListingSort } from "../api/listings";

export const DEFAULT_FEED_SORT: ListingSort = "newest";

/** The sort menu of the homepage. */
export const FEED_SORT_OPTIONS: readonly { v: ListingSort; label: string }[] = [
  { v: "newest", label: "جدیدترین آگهی" },
  { v: "year_desc", label: "جدیدترین سال ساخت" },
  { v: "km_asc", label: "کم‌کارکردترین" },
];

/** True for a value the feed can send to the API unchanged. */
export function isFeedSort(value: unknown): value is ListingSort {
  return (
    typeof value === "string" && (SUPPORTED_FEED_SORTS as readonly string[]).includes(value)
  );
}

/**
 * A sort read from the URL. A missing, empty or unknown value becomes
 * `newest`; a supported value is returned unchanged and never replaced.
 */
export function normalizeFeedSort(value: string | null | undefined): ListingSort {
  return isFeedSort(value) ? value : DEFAULT_FEED_SORT;
}

/**
 * The homepage href for one sort. Every other parameter (`q`, `city`, …) is
 * kept as-is and `sort` appears exactly once, so the URL never carries two
 * conflicting sorts.
 */
export function feedSortHref(current: URLSearchParams, sort: ListingSort): string {
  const params = new URLSearchParams(current.toString());
  params.set("sort", sort);
  const search = params.toString();
  return search ? `/?${search}` : "/";
}
