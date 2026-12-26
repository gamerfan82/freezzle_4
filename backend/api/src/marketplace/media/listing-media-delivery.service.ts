import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { ALLOWED_MEDIA_MIME_TYPES } from '../listings/listing.constants';
import { extensionForMimeType } from './media-image';
import {
  ListingMediaStorageService,
  MEDIA_VARIANT_KEY_NAMES,
  type MediaVariantKeyName,
} from './listing-media-storage.service';

/** Variant names a public request may ask for. */
export type PublicMediaVariant = MediaVariantKeyName;

export const PUBLIC_MEDIA_VARIANTS: readonly PublicMediaVariant[] = MEDIA_VARIANT_KEY_NAMES;

/** Query parameter that selects a variant (`?v=thumb`). */
export const MEDIA_VARIANT_QUERY_PARAM = 'v';

/**
 * Cache policy of an existing generated variant: the bytes never change.
 */
export const VARIANT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Cache policy of an original image (and of a fallback).
 *
 * Deliberately short: a fallback must be revalidated soon, so a variant that is
 * generated later can replace the original bytes instead of being hidden behind
 * a year-long cached response.
 */
export const ORIGINAL_CACHE_CONTROL = 'public, max-age=60';

/**
 * Reads the `v` query value.
 *
 * Absent or empty means "no variant" (the original image, unchanged). An
 * unknown non-empty value is rejected with 400: it is never treated as a path
 * segment, a file name or a storage key.
 */
export function parsePublicMediaVariant(value: unknown): PublicMediaVariant | null {
  if (value === undefined || value === null || value === '') return null;

  if (typeof value === 'string' && (PUBLIC_MEDIA_VARIANTS as readonly string[]).includes(value)) {
    return value as PublicMediaVariant;
  }

  throw new BadRequestException(`v must be one of: ${PUBLIC_MEDIA_VARIANTS.join(', ')}`);
}

export interface ServableMedia {
  absolutePath: string;
  mimeType: string;
  byteSize: number;
  fileName: string;
  etag: string;
  /** The variant actually served, or `null` for an original image. */
  variant: PublicMediaVariant | null;
  /** True when a variant was requested but does not exist (original served). */
  fallback: boolean;
  cacheControl: string;
}

/**
 * Decides whether one image may be served publicly.
 *
 * The single query enforces every condition at once — media identity, approval,
 * not purged, a stored object, the listing slug, published status, no soft
 * delete, not expired — so no caller can serve a pending, rejected, purged or
 * hidden image, and every refusal is indistinguishable from a missing one.
 */
@Injectable()
export class ListingMediaDeliveryService {
  private readonly logger = new Logger(ListingMediaDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ListingMediaStorageService,
  ) {}

  async findServableMedia(
    slug: string,
    mediaId: string,
    variant: PublicMediaVariant | null = null,
  ): Promise<ServableMedia | null> {
    const media = await this.prisma.listingMedia.findFirst({
      where: {
        id: mediaId,
        status: 'APPROVED',
        purgedAt: null,
        storageKey: { not: null },
        listing: {
          slug,
          status: 'PUBLISHED',
          deletedAt: null,
          expiresAt: { gt: new Date() },
        },
      },
      select: { id: true, storageKey: true, mimeType: true },
    });

    const storageKey = media?.storageKey;
    if (!media || !storageKey) return null;

    // A row whose stored MIME is outside the accepted set is never served.
    const extension = extensionForMimeType(media.mimeType);
    if (!ALLOWED_MEDIA_MIME_TYPES.includes(media.mimeType) || !extension) {
      this.logger.warn(`Refusing to serve media ${media.id} with type ${media.mimeType}`);
      return null;
    }

    // 1. A requested variant is served only when its file really exists.
    if (variant) {
      const variantFile = await this.inspect(
        this.storage.buildVariantStorageKey(storageKey, variant),
      );

      if (variantFile) {
        return {
          absolutePath: variantFile.absolutePath,
          mimeType: 'image/webp',
          byteSize: variantFile.byteSize,
          fileName: `${media.id}.${variant}.webp`,
          // Distinct from every other variant and from the original.
          etag: `"media-${media.id}-${variant}"`,
          variant,
          fallback: false,
          cacheControl: VARIANT_CACHE_CONTROL,
        };
      }
    }

    // 2. Otherwise the original: for `?v=` this is the documented fallback.
    const file = await this.inspect(storageKey);
    if (!file) {
      this.logger.warn(`Media file is missing for ${media.id} (${storageKey})`);
      return null;
    }

    return {
      absolutePath: file.absolutePath,
      mimeType: media.mimeType,
      byteSize: file.byteSize,
      fileName: `${media.id}.${extension}`,
      // Stable across restarts and independent of the storage location. It can
      // never equal a variant ETag, so a client that cached this fallback is
      // revalidated into the new WebP bytes once the variant exists.
      etag: `"media-${media.id}"`,
      variant: null,
      fallback: variant !== null,
      cacheControl: ORIGINAL_CACHE_CONTROL,
    };
  }

  /** File metadata, or `null` when the file is absent or unreadable. */
  private async inspect(storageKey: string) {
    return this.storage.stat(storageKey).catch((error: unknown) => {
      this.logger.warn(
        `Could not inspect media file ${storageKey}: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    });
  }
}
