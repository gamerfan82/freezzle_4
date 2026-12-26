/**
 * Catalog display names for one public listing detail (P4-05.4.1).
 *
 * The detail response carries taxonomy and location UUIDs, never names. Those
 * names already exist in the catalog caches the homepage feed loads
 * (`catalogData.ts`), so this reads the same cached collections instead of
 * issuing its own duplicate requests: a catalog already fetched by the feed is
 * answered from cache, and a second call here shares one in-flight request.
 *
 * Resolution is best-effort and never rejects: a failing or empty collection
 * leaves that name `undefined`, so the detail page omits the field rather than
 * inventing a brand, model, city or body type.
 */
import type { PublicListingDetail } from "./api/listingDetail";
import type { SellerListing } from "./api/sellerListings";
import {
  getAllCities,
  getBodyTypes,
  getCategories,
  getFreeZones,
  getMakes,
  getModels,
} from "./catalogData";

export interface ResolvedListingNames {
  makeName?: string;
  modelName?: string;
  cityName?: string;
  bodyTypeName?: string;
}

async function safe<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    return [];
  }
}

/** Resolves the names of one detail's ids from the shared catalog caches. */
export async function resolveListingNames(
  dto: Pick<PublicListingDetail, "makeId" | "modelId" | "categoryId" | "cityId" | "bodyTypeId">,
): Promise<ResolvedListingNames> {
  const [makes, models, cities, bodyTypes] = await Promise.all([
    safe(getMakes),
    dto.makeId ? safe(() => getModels(dto.makeId as string)) : Promise.resolve([]),
    dto.cityId ? safe(getAllCities) : Promise.resolve([]),
    dto.bodyTypeId ? safe(() => getBodyTypes(dto.categoryId)) : Promise.resolve([]),
  ]);

  const makeName = makes.find((row) => row.id === dto.makeId)?.name;
  const modelName = models.find((row) => row.id === dto.modelId)?.name;
  const cityName = dto.cityId ? cities.find((row) => row.id === dto.cityId)?.name : undefined;
  const bodyTypeName = dto.bodyTypeId
    ? bodyTypes.find((row) => row.id === dto.bodyTypeId)?.name
    : undefined;

  return { makeName, modelName, cityName, bodyTypeName };
}

export interface ResolvedListingTaxonomySlugs {
  categorySlug?: string;
  makeSlug?: string;
  modelSlug?: string;
}

/**
 * Resolves the backend taxonomy slugs of one public listing from its ids.
 * Slugs are read from the same shared catalog caches as the display names;
 * a missing or failing collection leaves that slug undefined.
 */
export async function resolveListingTaxonomySlugs(
  dto: Pick<PublicListingDetail, "categoryId" | "makeId" | "modelId">,
): Promise<ResolvedListingTaxonomySlugs> {
  const [categories, makes, models] = await Promise.all([
    dto.categoryId ? safe(getCategories) : Promise.resolve([]),
    dto.makeId ? safe(getMakes) : Promise.resolve([]),
    dto.makeId && dto.modelId ? safe(() => getModels(dto.makeId as string)) : Promise.resolve([]),
  ]);

  return {
    categorySlug: categories.find((row) => row.id === dto.categoryId)?.slug,
    makeSlug: makes.find((row) => row.id === dto.makeId)?.slug,
    modelSlug: models.find((row) => row.id === dto.modelId)?.slug,
  };
}

export interface ResolvedSellerListingNames {
  categoryName?: string;
  makeName?: string;
  modelName?: string;
  bodyTypeName?: string;
  cityName?: string;
  freeZoneName?: string;
}

/**
 * Resolves the names of one seller detail's ids from the same shared caches
 * (P4-06.8.3), including the category and free-zone labels the public detail
 * does not need.
 *
 * The lookup is best-effort exactly like `resolveListingNames`: a failing or
 * empty collection only leaves that name `undefined`, so the page shows an
 * "unavailable" label instead of inventing a taxonomy name or a UUID. Only ids
 * that are actually set are looked up, so no request is issued for a field the
 * listing does not have.
 */
export async function resolveSellerListingNames(
  dto: Pick<
    SellerListing,
    "categoryId" | "makeId" | "modelId" | "bodyTypeId" | "cityId" | "freeZoneId"
  >,
): Promise<ResolvedSellerListingNames> {
  const [categories, makes, models, bodyTypes, cities, freeZones] = await Promise.all([
    dto.categoryId ? safe(getCategories) : Promise.resolve([]),
    safe(getMakes),
    dto.makeId ? safe(() => getModels(dto.makeId as string)) : Promise.resolve([]),
    dto.bodyTypeId && dto.categoryId ? safe(() => getBodyTypes(dto.categoryId)) : Promise.resolve([]),
    dto.cityId ? safe(getAllCities) : Promise.resolve([]),
    dto.freeZoneId ? safe(getFreeZones) : Promise.resolve([]),
  ]);

  return {
    categoryName: categories.find((row) => row.id === dto.categoryId)?.name,
    makeName: makes.find((row) => row.id === dto.makeId)?.name,
    modelName: models.find((row) => row.id === dto.modelId)?.name,
    bodyTypeName: bodyTypes.find((row) => row.id === dto.bodyTypeId)?.name,
    cityName: dto.cityId ? cities.find((row) => row.id === dto.cityId)?.name : undefined,
    freeZoneName: dto.freeZoneId
      ? freeZones.find((row) => row.id === dto.freeZoneId)?.name
      : undefined,
  };
}
