import { Injectable, Logger, Optional } from '@nestjs/common';
import type { ListingMedia } from '@prisma/client';

import { ListingMediaService } from '../listings/listing-media.service';
import { MediaPolicyViolationError } from '../marketplace.errors';
import { ListingMediaStorageService } from './listing-media-storage.service';
import { validateImageBuffer } from './media-image';
import { MediaVariantQueue } from './media-variant.queue';

/**
 * Multipart file shape this service needs.
 *
 * Multer's `Express.Multer.File` satisfies it structurally; a narrow interface
 * keeps the service testable without an HTTP layer.
 */
export interface UploadedImageFile {
  buffer: Buffer;
  mimetype?: string;
  originalname?: string;
  size?: number;
}

/**
 * Orchestrates one seller upload: validate the bytes, write the file, then let
 * the domain create the row.
 *
 * The file is written before the database insert so a row never references a
 * missing object; if the insert fails for any reason (ownership, listing state,
 * image-count limit, database error) the file is removed again and the original
 * domain error is rethrown so the HTTP status stays correct.
 *
 * Background variant generation (P6-IMAGE-03) is scheduled only after the row
 * is committed. Scheduling never throws and is never awaited, so a full queue,
 * a disabled feature or a Sharp failure cannot change this response.
 */
@Injectable()
export class ListingMediaUploadService {
  private readonly logger = new Logger(ListingMediaUploadService.name);

  constructor(
    private readonly media: ListingMediaService,
    private readonly storage: ListingMediaStorageService,
    @Optional() private readonly variants?: MediaVariantQueue,
  ) {}

  async upload(
    listingId: string,
    sellerId: string,
    file?: UploadedImageFile | null,
  ): Promise<ListingMedia> {
    if (!file?.buffer || file.buffer.length === 0) {
      throw new MediaPolicyViolationError('MEDIA_FILE_REQUIRED', 'An image file is required');
    }

    // Content decides everything: filename and declared MIME are ignored.
    const image = validateImageBuffer(file.buffer);
    const storageKey = this.storage.buildStorageKey(listingId, image.extension);

    await this.storage.save(storageKey, file.buffer);

    let media: ListingMedia;

    try {
      media = await this.media.addMedia(listingId, sellerId, {
        storageKey,
        mimeType: image.mimeType,
        byteSize: image.byteSize,
        width: image.width,
        height: image.height,
      });
    } catch (error) {
      const cleaned = await this.storage.remove(storageKey);
      if (!cleaned) {
        this.logger.error(
          `Upload failed after the file was written; the file could not be removed: ${storageKey}`,
        );
      }
      throw error;
    }

    // Only a committed row is worth optimizing, and only its own storage key
    // is used. Nothing below can reach the HTTP response.
    this.scheduleVariants(media);

    return media;
  }

  /** Fire-and-forget by design: appends to a bounded in-memory queue. */
  private scheduleVariants(media: ListingMedia): void {
    if (!this.variants || !media.storageKey) return;

    try {
      this.variants.enqueue({ mediaId: media.id, storageKey: media.storageKey });
    } catch {
      // A scheduling bug must never fail an upload that already succeeded.
      this.logger.warn(`Could not schedule image optimization for media ${media.id}`);
    }
  }
}
