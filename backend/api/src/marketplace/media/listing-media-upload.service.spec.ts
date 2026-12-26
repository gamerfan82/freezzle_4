import type { ListingMedia } from '@prisma/client';

import type { ListingMediaService } from '../listings/listing-media.service';
import { ListingMediaUploadService } from './listing-media-upload.service';
import type { ListingMediaStorageService } from './listing-media-storage.service';
import type { MediaVariantQueue } from './media-variant.queue';

/**
 * Upload-path tests with in-memory doubles: no database, no filesystem, no
 * Sharp. The image bytes are a minimal PNG header, which is all the existing
 * validation reads.
 */

const LISTING_ID = '6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60';
const SELLER_ID = '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b';

function pngHeader(width: number, height: number): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = Buffer.alloc(25);
  chunk.writeUInt32BE(13, 0);
  chunk.write('IHDR', 4, 'ascii');
  chunk.writeUInt32BE(width, 8);
  chunk.writeUInt32BE(height, 12);
  chunk[16] = 8;
  chunk[17] = 6;
  return Buffer.concat([signature, chunk]);
}

function mediaRow(overrides: Partial<ListingMedia> = {}): ListingMedia {
  return {
    id: '0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80',
    listingId: LISTING_ID,
    storageKey: `listings/${LISTING_ID}/0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80.png`,
    mimeType: 'image/png',
    byteSize: 41,
    width: 320,
    height: 240,
    sortOrder: 0,
    isPrimary: true,
    status: 'PENDING',
    uploadedAt: new Date(),
    purgedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as ListingMedia;
}

function build(options: { addMedia?: jest.Mock; enqueue?: jest.Mock } = {}) {
  const events: string[] = [];

  const addMedia =
    options.addMedia ??
    jest.fn(async () => {
      events.push('db');
      return mediaRow();
    });

  const storage = {
    buildStorageKey: jest.fn(
      (listingId: string, extension: string) =>
        `listings/${listingId}/0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80.${extension}`,
    ),
    save: jest.fn(async () => {
      events.push('file');
    }),
    remove: jest.fn(async () => {
      events.push('cleanup');
      return true;
    }),
  };

  const queue = options.enqueue
    ? { enqueue: options.enqueue }
    : {
        enqueue: jest.fn((job: { mediaId: string }) => {
          events.push(`queue:${job.mediaId}`);
          return 'accepted';
        }),
      };

  const service = new ListingMediaUploadService(
    { addMedia } as unknown as ListingMediaService,
    storage as unknown as ListingMediaStorageService,
    queue as unknown as MediaVariantQueue,
  );

  return { service, addMedia, storage, queue, events };
}

describe('ListingMediaUploadService — variant scheduling', () => {
  it('schedules optimization only after the file and the row exist', async () => {
    const { service, events } = build();

    await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(events).toEqual(['file', 'db', 'queue:0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80']);
  });

  it('does not schedule anything when the database insert fails', async () => {
    const addMedia = jest.fn(async () => {
      throw new Error('listing is SOLD');
    });
    const { service, storage, queue, events } = build({ addMedia });

    await expect(
      service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) }),
    ).rejects.toThrow('listing is SOLD');

    expect(events).toEqual(['file', 'cleanup']);
    expect(storage.remove).toHaveBeenCalledWith(
      `listings/${LISTING_ID}/0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80.png`,
    );
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('does not schedule anything when validation rejects the file', async () => {
    const { service, storage, queue } = build();

    await expect(
      service.upload(LISTING_ID, SELLER_ID, { buffer: Buffer.from('not an image') }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });

    expect(storage.save).not.toHaveBeenCalled();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('returns the media row when the queue reports overflow', async () => {
    const enqueue = jest.fn(() => 'overflow');
    const { service } = build({ enqueue });

    const media = await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(media.id).toBe('0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80');
    expect(media.status).toBe('PENDING');
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('returns the media row when the queue throws', async () => {
    const enqueue = jest.fn(() => {
      throw new Error('queue is broken');
    });
    const { service } = build({ enqueue });

    const media = await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(media.id).toBe('0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80');
  });

  it('returns the media row when the queue reports disabled', async () => {
    const enqueue = jest.fn(() => 'disabled');
    const { service } = build({ enqueue });

    const media = await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(media.id).toBe('0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80');
  });

  it('works without a queue at all', async () => {
    const addMedia = jest.fn(async () => mediaRow());
    const storage = {
      buildStorageKey: jest.fn(
        (listingId: string, extension: string) =>
          `listings/${listingId}/0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80.${extension}`,
      ),
      save: jest.fn(async () => undefined),
      remove: jest.fn(async () => true),
    };

    const service = new ListingMediaUploadService(
      { addMedia } as unknown as ListingMediaService,
      storage as unknown as ListingMediaStorageService,
    );

    const media = await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(media.id).toBe('0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80');
  });

  it('does not schedule a row without a storage key', async () => {
    const addMedia = jest.fn(async () => mediaRow({ storageKey: null }));
    const { service, queue } = build({ addMedia });

    await service.upload(LISTING_ID, SELLER_ID, { buffer: pngHeader(320, 240) });

    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
