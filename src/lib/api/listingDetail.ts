/**
 * Typed reader for one public listing detail (P4-05.4).
 *
 * Mirrors `ListingDetailDto` in
 * `apps/api/src/marketplace/http/dto/listing-response.dto.ts` exactly:
 * `GET /api/v1/listings/:slug` returns the same public listing shape as the
 * feed plus `seller: { displayName: string | null }`. The endpoint is addressed
 * by the listing's public `slug` only — the backend UUID is never a path
 * parameter — and any listing that is not currently public (unknown, draft,
 * expired, sold, deleted) returns the identical 404.
 *
 * Reuses the feed's per-field validators, so a detail payload can never be
 * accepted with a shape the feed would reject. Failures reject: a 404 arrives
 * as `ApiError` with `status: 404`, a malformed body as `CatalogResponseError`.
 */
import { apiRequest } from "./client";
import { CatalogResponseError } from "./catalogErrors";
import { isPublicListing, type PublicListing } from "./listings";

/** The only seller field the backend publishes. */
export interface PublicListingSeller {
  displayName: string | null;
}

export interface PublicListingDetail extends PublicListing {
  cylinders: string | null;
  regional: string | null;
  bodyCondition: string | null;
  seller: PublicListingSeller;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSeller(value: unknown): value is PublicListingSeller {
  if (!isRecord(value)) return false;
  return value.displayName === null || typeof value.displayName === "string";
}

/** `/listings/<slug>` — the only documented detail path. */
export function listingDetailPath(slug: string): string {
  return `/listings/${encodeURIComponent(slug)}`;
}

/** Validates one detail payload against the documented public contract. */
export function readListingDetail(path: string, body: unknown): PublicListingDetail {
  if (!isPublicListing(body)) {
    throw new CatalogResponseError(path, "body is not a public listing detail");
  }

  const row = body as unknown as Record<string, unknown>;
  const seller = row.seller;
  if (!isSeller(seller)) {
    throw new CatalogResponseError(path, "`seller` is missing or malformed");
  }
  for (const field of ["cylinders", "regional", "bodyCondition"] as const) {
    const value = row[field];
    if (value !== null && typeof value !== "string") {
      throw new CatalogResponseError(path, `\`${field}\` is missing or malformed`);
    }
  }

  return {
    ...body,
    cylinders: row.cylinders as string | null,
    regional: row.regional as string | null,
    bodyCondition: row.bodyCondition as string | null,
    seller: { displayName: seller.displayName },
  };
}

/**
 * Fetches one public listing detail by slug.
 *
 * Public route: `auth: false` keeps access tokens out of the request and stops
 * a 401 from triggering a session refresh.
 */
export async function fetchListingDetail(slug: string): Promise<PublicListingDetail> {
  const path = listingDetailPath(slug);
  const trimmed = slug.trim();
  if (!trimmed) throw new CatalogResponseError(path, "slug is empty");

  const body = await apiRequest<unknown>(path, { auth: false });
  return readListingDetail(path, body);
}
