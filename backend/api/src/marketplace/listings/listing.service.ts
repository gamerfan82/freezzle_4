import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  Currency,
  FuelType,
  Listing,
  ListingCondition,
  ListingStatus,
  Transmission,
} from '@prisma/client';

import { countCodePoints } from '../../common/utils/code-points';
import { PrismaService } from '../../database/prisma.service';
import { LocationService } from '../locations/location.service';
import { ListingInputError, ListingStateError } from '../marketplace.errors';
import { buildSearchTitle, LISTING_TITLE_MAX_CODE_POINTS } from '../search/persian-normalizer';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import {
  normalizeTechnicalSpecs,
  type ListingTechnicalSpecs,
} from './listing-technical-specs';
import {
  LISTING_BODY_CONDITION_MAX_LENGTH,
  LISTING_COLOR_MAX_LENGTH,
  LISTING_CYLINDERS_MAX_LENGTH,
  LISTING_REGIONAL_MAX_LENGTH,
  LISTING_SLUG_MAX_LENGTH,
} from './listing.constants';

export const CUSTOM_VEHICLE_MAKE_MAX_CODE_POINTS = 80;
export const CUSTOM_VEHICLE_MODEL_MAX_CODE_POINTS = 100;

export interface ListingTaxonomyFields {
  categoryId: string;
  typeId?: string | null;
  makeId?: string | null;
  modelId?: string | null;
  bodyTypeId?: string | null;
}

export interface CreateListingInput extends ListingTaxonomyFields {
  sellerId: string;
  slug: string;
  title: string;
  description: string;
  condition: ListingCondition;
  year: number;
  mileageKm?: number | null;
  transmission?: Transmission | null;
  fuelType?: FuelType | null;
  color?: string | null;
  cylinders: string;
  regional: string;
  bodyCondition: string;
  priceAtomicUnits?: bigint | null;
  /// Must be supplied together with `priceAtomicUnits` (both set or both null).
  priceCurrency?: Currency | null;
  priceNegotiable?: boolean;
  cityId?: string | null;
  freeZoneId?: string | null;
  attributes?: Record<string, unknown>;
  customMakeName?: string | null;
  customModelName?: string | null;
  technicalSpecs?: ListingTechnicalSpecs | null;
}

export interface UpdateContentInput extends Partial<Omit<CreateListingInput, 'sellerId' | 'slug'>> {
  title?: string;
  description?: string;
  condition?: ListingCondition;
  year?: number;
  attributes?: Record<string, unknown>;
}

export interface UpdateCommercialInput {
  priceAtomicUnits?: bigint | null;
  priceCurrency?: Currency | null;
  priceNegotiable?: boolean;
  mileageKm?: number | null;
}

/**
 * Statuses in which review-gated content may still be changed.
 *
 * `ARCHIVED` is deliberately absent: an archived listing is immutable. Editing
 * it back into review would silently relist a listing the seller deliberately
 * removed, and would erase the archive provenance (`archivedAt`,
 * `archiveReason`). Relisting must be an explicit domain operation.
 */
const EDITABLE_STATUSES: readonly ListingStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'REJECTED',
];

/**
 * Statuses in which only commercial fields may change.
 *
 * `SOLD` and `ARCHIVED` are frozen: a sold listing's price and mileage are part
 * of the sale record, and an archived listing is immutable until an explicit
 * relist. Neither has a post-sale correction path.
 */
const COMMERCIALLY_EDITABLE_STATUSES: readonly ListingStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'REJECTED',
];

/**
 * Listing writes.
 *
 * Content changes (title, description, taxonomy, year, condition and vehicle
 * specifications) bump `contentUpdatedAt` and, on a published listing, move it
 * back to `PENDING_REVIEW` so reviewed content is never silently replaced.
 * Price, negotiable flag and mileage are commercial fields: they never bump the
 * content marker and never trigger re-review.
 */
@Injectable()
export class ListingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taxonomy: TaxonomyService,
    private readonly locations: LocationService,
  ) {}

  async createDraft(input: CreateListingInput): Promise<Listing> {
    assertInputLengths(input);
    const identity = normalizeVehicleIdentity({
      makeId: input.makeId ?? null,
      modelId: input.modelId ?? null,
      customMakeName: input.customMakeName ?? null,
      customModelName: input.customModelName ?? null,
    });
    const technicalSpecs = normalizeTechnicalSpecs(input.technicalSpecs);
    const cylinders = normalizeRequiredVehicleField(
      input.cylinders,
      'cylinders',
      LISTING_CYLINDERS_MAX_LENGTH,
    );
    const regional = normalizeRequiredVehicleField(
      input.regional,
      'regional',
      LISTING_REGIONAL_MAX_LENGTH,
    );
    const bodyCondition = normalizeRequiredVehicleField(
      input.bodyCondition,
      'bodyCondition',
      LISTING_BODY_CONDITION_MAX_LENGTH,
    );
    assertPriceCurrencyPair(input.priceAtomicUnits ?? null, input.priceCurrency ?? null);

    const searchTitle = buildSearchTitle(input.title);

    return this.prisma.$transaction(async (tx) => {
      await this.taxonomy.assertListingTaxonomy(tx, {
        ...input,
        makeId: identity.makeId,
        modelId: identity.modelId,
      });
      // Locations are optional, but a supplied city/free zone must exist and be
      // active. The share locks serialize this against location deactivation.
      await this.locations.assertListingLocations(tx, input);

      const now = new Date();
      return tx.listing.create({
        data: {
          sellerId: input.sellerId,
          slug: input.slug,
          title: input.title,
          searchTitle: searchTitle.value,
          description: input.description,
          status: 'DRAFT',
          condition: input.condition,
          categoryId: input.categoryId,
          typeId: input.typeId ?? null,
          makeId: identity.makeId,
          modelId: identity.modelId,
          customMakeName: identity.customMakeName,
          customModelName: identity.customModelName,
          bodyTypeId: input.bodyTypeId ?? null,
          year: input.year,
          mileageKm: input.mileageKm ?? null,
          transmission: input.transmission ?? null,
          fuelType: input.fuelType ?? null,
          color: input.color ?? null,
          cylinders,
          regional,
          bodyCondition,
          priceAtomicUnits: input.priceAtomicUnits ?? null,
          priceCurrency: input.priceCurrency ?? null,
          priceNegotiable: input.priceNegotiable ?? false,
          cityId: input.cityId ?? null,
          freeZoneId: input.freeZoneId ?? null,
          attributes: (input.attributes ?? {}) as Prisma.InputJsonValue,
          ...(technicalSpecs
            ? { technicalSpecs: technicalSpecs as Prisma.InputJsonValue }
            : {}),
          contentUpdatedAt: now,
        },
      });
    });
  }

  /**
   * Applies review-gated content changes.
   *
   * A published listing returns to `PENDING_REVIEW`; `contentUpdatedAt` is
   * stamped, which is what blocks renewal until a moderator approves again.
   * Archived listings are immutable: their content cannot be edited, so no edit
   * can act as an implicit relist.
   */
  async updateContent(
    listingId: string,
    sellerId: string,
    input: UpdateContentInput,
  ): Promise<Listing> {
    if (input.title !== undefined) {
      if (countCodePoints(input.title) > LISTING_TITLE_MAX_CODE_POINTS) {
        throw new ListingInputError(
          'TITLE_TOO_LONG',
          `Titles may not exceed ${LISTING_TITLE_MAX_CODE_POINTS} characters`,
        );
      }
    }
    if (input.color != null && countCodePoints(input.color) > LISTING_COLOR_MAX_LENGTH) {
      throw new ListingInputError(
        'COLOR_TOO_LONG',
        `Colors may not exceed ${LISTING_COLOR_MAX_LENGTH} characters`,
      );
    }
    const cylinders =
      input.cylinders === undefined
        ? undefined
        : normalizeRequiredVehicleField(
            input.cylinders,
            'cylinders',
            LISTING_CYLINDERS_MAX_LENGTH,
          );
    const regional =
      input.regional === undefined
        ? undefined
        : normalizeRequiredVehicleField(
            input.regional,
            'regional',
            LISTING_REGIONAL_MAX_LENGTH,
          );
    const bodyCondition =
      input.bodyCondition === undefined
        ? undefined
        : normalizeRequiredVehicleField(
            input.bodyCondition,
            'bodyCondition',
            LISTING_BODY_CONDITION_MAX_LENGTH,
          );

    const searchTitle = input.title === undefined ? null : buildSearchTitle(input.title);

    return this.prisma.$transaction(async (tx) => {
      const listing = await lockOwnedListing(tx, listingId, sellerId);

      if (!EDITABLE_STATUSES.includes(listing.status)) {
        throw new ListingStateError(
          'INVALID_TRANSITION',
          `Listing in status ${listing.status} cannot be edited`,
        );
      }

      const identity = normalizeVehicleIdentity({
        makeId: input.makeId !== undefined ? input.makeId : listing.makeId,
        modelId: input.modelId !== undefined ? input.modelId : listing.modelId,
        customMakeName:
          input.customMakeName !== undefined ? input.customMakeName : listing.customMakeName,
        customModelName:
          input.customModelName !== undefined ? input.customModelName : listing.customModelName,
      });
      const technicalSpecs =
        input.technicalSpecs === undefined
          ? undefined
          : normalizeTechnicalSpecs(input.technicalSpecs);

      const taxonomyFields: ListingTaxonomyFields = {
        categoryId: input.categoryId ?? listing.categoryId,
        typeId: input.typeId === undefined ? listing.typeId : input.typeId,
        makeId: identity.makeId,
        modelId: identity.modelId,
        bodyTypeId: input.bodyTypeId === undefined ? listing.bodyTypeId : input.bodyTypeId,
      };

      // Referencing a deactivated entry is only allowed while the listing keeps
      // the value it already has; new selections must be active.
      const allowInactive = new Set<string>(
        [
          listing.categoryId,
          listing.typeId,
          listing.makeId,
          listing.modelId,
          listing.bodyTypeId,
        ].filter((value): value is string => typeof value === 'string'),
      );

      await this.taxonomy.assertListingTaxonomy(
        tx,
        {
          ...taxonomyFields,
          attributes: input.attributes ?? (listing.attributes as Record<string, unknown>),
        },
        {
          allowInactive,
          // Retired attribute definitions stay valid for the exact values the
          // listing already stores; new keys or changed values are rejected.
          preserveInactiveAttributes: (listing.attributes ?? {}) as Record<string, unknown>,
        },
      );

      const now = new Date();
      return tx.listing.update({
        where: { id: listing.id },
        data: {
          ...taxonomyFields,
          customMakeName: identity.customMakeName,
          customModelName: identity.customModelName,
          title: input.title,
          ...(searchTitle ? { searchTitle: searchTitle.value } : {}),
          description: input.description,
          condition: input.condition,
          year: input.year,
          // Vehicle specifications are public content, so editing them takes
          // the same re-review path as the title and description.
          transmission: input.transmission,
          fuelType: input.fuelType,
          color: input.color,
          ...(cylinders === undefined ? {} : { cylinders }),
          ...(regional === undefined ? {} : { regional }),
          ...(bodyCondition === undefined ? {} : { bodyCondition }),
          attributes: input.attributes ? (input.attributes as Prisma.InputJsonValue) : undefined,
          ...(technicalSpecs === undefined
            ? {}
            : {
                technicalSpecs:
                  technicalSpecs === null
                    ? Prisma.DbNull
                    : (technicalSpecs as Prisma.InputJsonValue),
              }),
          contentUpdatedAt: now,
          // Only a live listing has to leave the public feed; an archived one
          // never reaches this point (it is not editable).
          ...(listing.status === 'PUBLISHED' ? { status: 'PENDING_REVIEW' as ListingStatus } : {}),
        },
      });
    });
  }

  /**
   * Applies commercial changes (price, currency, negotiable flag, mileage).
   * Deliberately does not touch `contentUpdatedAt`.
   */
  async updateCommercial(
    listingId: string,
    sellerId: string,
    input: UpdateCommercialInput,
  ): Promise<Listing> {
    return this.prisma.$transaction(async (tx) => {
      const listing = await lockOwnedListing(tx, listingId, sellerId);

      if (!COMMERCIALLY_EDITABLE_STATUSES.includes(listing.status)) {
        throw new ListingStateError(
          'INVALID_TRANSITION',
          `Listing in status ${listing.status} cannot be edited`,
        );
      }

      // The stored pair is validated, not just the submitted fields: clearing a
      // price without its currency (or the reverse) is rejected.
      const nextPrice =
        input.priceAtomicUnits === undefined ? listing.priceAtomicUnits : input.priceAtomicUnits;
      const nextCurrency =
        input.priceCurrency === undefined ? listing.priceCurrency : input.priceCurrency;
      assertPriceCurrencyPair(nextPrice, nextCurrency);

      return tx.listing.update({
        where: { id: listing.id },
        data: {
          priceAtomicUnits: input.priceAtomicUnits,
          priceCurrency: input.priceCurrency,
          priceNegotiable: input.priceNegotiable,
          mileageKm: input.mileageKm,
        },
      });
    });
  }
}

async function lockOwnedListing(
  tx: Prisma.TransactionClient,
  listingId: string,
  sellerId: string,
): Promise<Listing> {
  await tx.$queryRaw`SELECT "id" FROM "Listing" WHERE "id" = ${listingId}::uuid FOR UPDATE`;
  const listing = await tx.listing.findUnique({ where: { id: listingId } });

  if (!listing || listing.deletedAt !== null) {
    throw new ListingStateError('NOT_FOUND', 'Listing not found');
  }
  if (listing.sellerId !== sellerId) {
    throw new ListingStateError('NOT_OWNED', 'Listing belongs to another seller');
  }
  return listing;
}

function normalizeCustomVehicleName(
  value: unknown,
  label: string,
  maxCodePoints: number,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new ListingInputError('VEHICLE_NAME_INVALID', `${label} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (countCodePoints(trimmed) > maxCodePoints) {
    throw new ListingInputError(
      'VEHICLE_NAME_TOO_LONG',
      `${label} must be at most ${maxCodePoints} characters`,
    );
  }
  return trimmed;
}

interface VehicleIdentityInput {
  makeId: string | null;
  modelId: string | null;
  customMakeName: string | null;
  customModelName: string | null;
}

interface NormalizedVehicleIdentity {
  makeId: string | null;
  modelId: string | null;
  customMakeName: string | null;
  customModelName: string | null;
}

/**
 * Each vehicle identity is either one catalog reference or one explicit custom
 * name, never both and never neither. A catalog model always needs a catalog
 * make; a custom model can follow either kind of make.
 */
function normalizeVehicleIdentity(input: VehicleIdentityInput): NormalizedVehicleIdentity {
  const makeId = input.makeId ?? null;
  const modelId = input.modelId ?? null;
  const customMakeName = normalizeCustomVehicleName(
    input.customMakeName,
    'customMakeName',
    CUSTOM_VEHICLE_MAKE_MAX_CODE_POINTS,
  );
  const customModelName = normalizeCustomVehicleName(
    input.customModelName,
    'customModelName',
    CUSTOM_VEHICLE_MODEL_MAX_CODE_POINTS,
  );

  if (makeId && customMakeName) {
    throw new ListingInputError(
      'VEHICLE_MAKE_AMBIGUOUS',
      'Provide either makeId or customMakeName, not both',
    );
  }
  if (!makeId && !customMakeName) {
    throw new ListingInputError(
      'VEHICLE_MAKE_REQUIRED',
      'A catalog makeId or a customMakeName is required',
    );
  }
  if (modelId && customModelName) {
    throw new ListingInputError(
      'VEHICLE_MODEL_AMBIGUOUS',
      'Provide either modelId or customModelName, not both',
    );
  }
  if (!modelId && !customModelName) {
    throw new ListingInputError(
      'VEHICLE_MODEL_REQUIRED',
      'A catalog modelId or a customModelName is required',
    );
  }
  if (modelId && !makeId) {
    throw new ListingInputError(
      'VEHICLE_MODEL_REQUIRES_MAKE',
      'A catalog modelId requires a catalog makeId',
    );
  }

  return { makeId, modelId, customMakeName, customModelName };
}

function normalizeRequiredVehicleField(
  value: unknown,
  field: 'cylinders' | 'regional' | 'bodyCondition',
  maxCodePoints: number,
): string {
  if (typeof value !== 'string') {
    throw new ListingInputError('VEHICLE_FIELD_INVALID', `${field} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ListingInputError('VEHICLE_FIELD_REQUIRED', `${field} is required`);
  }
  if (countCodePoints(trimmed) > maxCodePoints) {
    throw new ListingInputError(
      'VEHICLE_FIELD_TOO_LONG',
      `${field} must be at most ${maxCodePoints} characters`,
    );
  }
  return trimmed;
}

function assertInputLengths(input: CreateListingInput): void {
  if (countCodePoints(input.title) > LISTING_TITLE_MAX_CODE_POINTS) {
    throw new ListingInputError(
      'TITLE_TOO_LONG',
      `Titles may not exceed ${LISTING_TITLE_MAX_CODE_POINTS} characters`,
    );
  }
  if (input.slug.length > LISTING_SLUG_MAX_LENGTH) {
    throw new ListingInputError(
      'SLUG_TOO_LONG',
      `Slugs may not exceed ${LISTING_SLUG_MAX_LENGTH} characters`,
    );
  }
  if (input.color != null && countCodePoints(input.color) > LISTING_COLOR_MAX_LENGTH) {
    throw new ListingInputError(
      'COLOR_TOO_LONG',
      `Colors may not exceed ${LISTING_COLOR_MAX_LENGTH} characters`,
    );
  }
}

/**
 * A listing has either a price and its currency, or neither.
 * The database enforces the same invariant with `Listing_price_and_currency_pair`.
 */
function assertPriceCurrencyPair(amount: bigint | null, currency: Currency | null): void {
  if ((amount === null) !== (currency === null)) {
    throw new ListingInputError(
      'PRICE_CURRENCY_REQUIRED',
      'A price and its currency must be provided together',
    );
  }
}
