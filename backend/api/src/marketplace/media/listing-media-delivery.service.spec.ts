import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppConfigService } from '../../config/app-config.service';
import type { PrismaService } from '../../database/prisma.service';
import {
  ListingMediaDeliveryService,
  ORIGINAL_CACHE_CONTROL,
  VARIANT_CACHE_CONTROL,
  parsePublicMediaVariant,
} from './listing-media-delivery.service';
import { ListingMediaStorageService } from './listing-media-storage.service';

/**
 * Synthetic files only: the originals below are written into a temp directory
 * by these tests. No stored upload is read, written or deleted.
 */

const SLUG = 'peugeot-206-1402';
const LISTING_ID = '6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60';
const MEDIA_ID = '0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80';

let root: string;
let storage: ListingMediaStorageService;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'freezzle-media-delivery-'));
  storage = new ListingMediaStorageService({ mediaStorageDir: root } as AppConfigService);
  await storage.onModuleInit();
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Fake Prisma that answers with the given row (or null). */
function deliveryWith(row: unknown) {
  const findFirst = jest.fn(async () => row);
  const prisma = { listingMedia: { findFirst } } as unknown as PrismaService;
  return { delivery: new ListingMediaDeliveryService(prisma, storage), findFirst };
}

function approvedRow(storageKey: string | null = storage.buildStorageKey(LISTING_ID, 'jpg')) {
  return { id: MEDIA_ID, storageKey, mimeType: 'image/jpeg' };
}

async function freshOriginal(bytes = Buffer.from('original-jpeg-bytes')) {
  const key = storage.buildStorageKey(LISTING_ID, 'jpg');
  await storage.save(key, bytes);
  return key;
}

function hash(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('findServableMedia — original requests', () => {
  it('serves the original with the previous MIME, cache policy and ETag', async () => {
    const key = await freshOriginal();
    const { delivery } = deliveryWith(approvedRow(key));

    const media = await delivery.findServableMedia(SLUG, MEDIA_ID);

    expect(media).not.toBeNull();
    expect(media?.mimeType).toBe('image/jpeg');
    expect(media?.variant).toBeNull();
    expect(media?.fallback).toBe(false);
    expect(media?.etag).toBe(`"media-${MEDIA_ID}"`);
    expect(media?.cacheControl).toBe(ORIGINAL_CACHE_CONTROL);
    expect(media?.cacheControl).toBe('public, max-age=60');
    expect(media?.byteSize).toBe(Buffer.from('original-jpeg-bytes').length);
    expect(media?.absolutePath.endsWith('.jpg')).toBe(true);
    expect(media?.absolutePath).toContain(`${LISTING_ID}`);
  });

  it('returns 404-equivalent null for every non-public row', async () => {
    const { delivery } = deliveryWith(null);

    await expect(delivery.findServableMedia(SLUG, MEDIA_ID)).resolves.toBeNull();
  });

  it('returns null when the stored file has disappeared', async () => {
    const key = storage.buildStorageKey(LISTING_ID, 'png');
    const { delivery } = deliveryWith(approvedRow(key));

    await expect(delivery.findServableMedia(SLUG, MEDIA_ID)).resolves.toBeNull();
  });
});

describe('findServableMedia — variants', () => {
  it.each(['thumb', 'medium', 'large'] as const)(
    'serves the %s variant as immutable WebP with its own ETag',
    async (variant) => {
      const key = await freshOriginal();
      const variantKey = storage.buildVariantStorageKey(key, variant);
      await storage.save(variantKey, Buffer.from(`webp-${variant}`));

      const { delivery } = deliveryWith(approvedRow(key));
      const media = await delivery.findServableMedia(SLUG, MEDIA_ID, variant);

      expect(media?.mimeType).toBe('image/webp');
      expect(media?.variant).toBe(variant);
      expect(media?.fallback).toBe(false);
      expect(media?.etag).toBe(`"media-${MEDIA_ID}-${variant}"`);
      expect(media?.cacheControl).toBe(VARIANT_CACHE_CONTROL);
      expect(media?.cacheControl).toContain('immutable');
      expect(media?.byteSize).toBe(Buffer.from(`webp-${variant}`).length);
      expect(media?.absolutePath.endsWith(`.${variant}.webp`)).toBe(true);
      expect(media?.fileName).toBe(`${MEDIA_ID}.${variant}.webp`);
    },
  );

  it('falls back to the original when the variant does not exist', async () => {
    const key = await freshOriginal();
    const { delivery } = deliveryWith(approvedRow(key));

    const media = await delivery.findServableMedia(SLUG, MEDIA_ID, 'medium');

    expect(media?.mimeType).toBe('image/jpeg');
    expect(media?.variant).toBeNull();
    expect(media?.fallback).toBe(true);
    expect(media?.etag).toBe(`"media-${MEDIA_ID}"`);
    expect(media?.cacheControl).toBe(ORIGINAL_CACHE_CONTROL);
    expect(media?.cacheControl).not.toContain('immutable');
    expect(media?.byteSize).toBe(Buffer.from('original-jpeg-bytes').length);
  });

  it('gives the fallback, the original and every variant a distinct ETag', async () => {
    const key = await freshOriginal();
    for (const name of ['thumb', 'medium'] as const) {
      await storage.save(storage.buildVariantStorageKey(key, name), Buffer.from(name));
    }
    const { delivery } = deliveryWith(approvedRow(key));

    const fallback = await delivery.findServableMedia(SLUG, MEDIA_ID, 'large');
    const original = await delivery.findServableMedia(SLUG, MEDIA_ID);
    const thumb = await delivery.findServableMedia(SLUG, MEDIA_ID, 'thumb');
    const medium = await delivery.findServableMedia(SLUG, MEDIA_ID, 'medium');

    // The fallback is the original, so it shares its ETag; no variant may.
    expect(fallback?.etag).toBe(original?.etag);
    const unique = new Set([fallback?.etag, original?.etag, thumb?.etag, medium?.etag]);
    expect(unique.size).toBe(3);
    expect(thumb?.etag).not.toBe(original?.etag);
    expect(medium?.etag).not.toBe(thumb?.etag);
  });

  it('serves the original when the row holds no storage key', async () => {
    const { delivery } = deliveryWith({ id: MEDIA_ID, storageKey: null, mimeType: 'image/jpeg' });

    await expect(delivery.findServableMedia(SLUG, MEDIA_ID, 'thumb')).resolves.toBeNull();
  });

  it('never reads a file for an unapproved MIME type', async () => {
    const key = await freshOriginal();
    await storage.save(storage.buildVariantStorageKey(key, 'thumb'), Buffer.from('t'));
    const { delivery } = deliveryWith({ ...approvedRow(key), mimeType: 'image/gif' });

    await expect(delivery.findServableMedia(SLUG, MEDIA_ID, 'thumb')).resolves.toBeNull();
  });

  it('keeps the original bytes unchanged after serving a variant', async () => {
    const bytes = Buffer.from('original-bytes-immutable');
    const key = await freshOriginal(bytes);
    await storage.save(storage.buildVariantStorageKey(key, 'large'), Buffer.from('webp'));
    const { delivery } = deliveryWith(approvedRow(key));

    await delivery.findServableMedia(SLUG, MEDIA_ID, 'large');

    expect(hash(await readFile(join(root, ...key.split('/'))))).toBe(hash(bytes));
  });
});

describe('parsePublicMediaVariant', () => {
  it('treats an absent or empty value as "no variant"', () => {
    expect(parsePublicMediaVariant(undefined)).toBeNull();
    expect(parsePublicMediaVariant(null)).toBeNull();
    expect(parsePublicMediaVariant('')).toBeNull();
  });

  it('accepts exactly the three known names', () => {
    expect(parsePublicMediaVariant('thumb')).toBe('thumb');
    expect(parsePublicMediaVariant('medium')).toBe('medium');
    expect(parsePublicMediaVariant('large')).toBe('large');
  });

  it('rejects everything else, including path fragments', () => {
    for (const value of [
      'original',
      'huge',
      'THUMB',
      '../thumb',
      'thumb/../..',
      'listings/6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60/x.jpg',
      'thumb.webp',
      ' thumb',
    ]) {
      expect(() => parsePublicMediaVariant(value)).toThrow(/v must be one of/);
    }
  });

  it('rejects a repeated parameter that arrives as an array', () => {
    expect(() => parsePublicMediaVariant(['thumb', 'medium'])).toThrow(/v must be one of/);
  });
});
