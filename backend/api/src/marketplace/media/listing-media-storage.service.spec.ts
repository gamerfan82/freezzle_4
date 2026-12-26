import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppConfigService } from '../../config/app-config.service';
import {
  ListingMediaStorageService,
  MEDIA_STORAGE_KEY_PATTERN,
  isVariantStorageKey,
  mediaStorageStem,
  variantNameOfStorageKey,
} from './listing-media-storage.service';

const LISTING_ID = '6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60';
const MEDIA_ID = '0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80';

describe('ListingMediaStorageService', () => {
  let root: string;
  let storage: ListingMediaStorageService;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'freezzle-media-storage-'));
    storage = new ListingMediaStorageService({ mediaStorageDir: root } as AppConfigService);
    await storage.onModuleInit();
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const validKey = (): string => `listings/${LISTING_ID}/${MEDIA_ID}.jpg`;

  describe('buildStorageKey', () => {
    it('creates an unpredictable per-listing relative key', () => {
      const first = storage.buildStorageKey(LISTING_ID, 'png');
      const second = storage.buildStorageKey(LISTING_ID, 'png');

      expect(first).not.toBe(second);
      expect(first.startsWith(`listings/${LISTING_ID}/`)).toBe(true);
      expect(first.endsWith('.png')).toBe(true);
      expect(MEDIA_STORAGE_KEY_PATTERN.test(first)).toBe(true);
    });

    it('refuses a non-UUID listing id or an unsupported extension', () => {
      expect(() => storage.buildStorageKey('../../etc', 'jpg')).toThrow(
        expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }),
      );
      expect(() => storage.buildStorageKey(LISTING_ID, 'svg')).toThrow(
        expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }),
      );
    });
  });

  describe('resolvePath', () => {
    it('resolves a canonical key inside the storage root', () => {
      const resolved = storage.resolvePath(validKey());

      expect(resolved.startsWith(root)).toBe(true);
      expect(resolved).toContain(MEDIA_ID);
    });

    it.each([
      ['an absolute POSIX path', '/etc/passwd'],
      ['an absolute Windows path', 'C:\\Windows\\win.ini'],
      ['a drive-relative path', 'C:media\\x.jpg'],
      ['a backslash key', `listings\\${LISTING_ID}\\${MEDIA_ID}.jpg`],
      ['a traversal segment', `listings/${LISTING_ID}/../../${MEDIA_ID}.jpg`],
      ['a NUL byte', `listings/${LISTING_ID}/${MEDIA_ID}.jpg\0.png`],
      ['another prefix', `test/${LISTING_ID}/${MEDIA_ID}.jpg`],
      ['an unexpected extension', `listings/${LISTING_ID}/${MEDIA_ID}.gif`],
      ['a non-UUID filename', `listings/${LISTING_ID}/photo.jpg`],
      ['a non-UUID listing id', `listings/not-a-uuid/${MEDIA_ID}.jpg`],
      ['an empty key', ''],
    ])('rejects %s', (_label, key) => {
      expect(() => storage.resolvePath(key)).toThrow(
        expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }),
      );
    });
  });

  describe('variant keys (P6-IMAGE-04)', () => {
    it('derives a variant key next to the original, keeping its stem', () => {
      const thumb = storage.buildVariantStorageKey(validKey(), 'thumb');
      const medium = storage.buildVariantStorageKey(validKey(), 'medium');
      const large = storage.buildVariantStorageKey(validKey(), 'large');

      expect(thumb).toBe(`listings/${LISTING_ID}/${MEDIA_ID}.thumb.webp`);
      expect(medium).toBe(`listings/${LISTING_ID}/${MEDIA_ID}.medium.webp`);
      expect(large).toBe(`listings/${LISTING_ID}/${MEDIA_ID}.large.webp`);
      for (const key of [thumb, medium, large]) {
        expect(MEDIA_STORAGE_KEY_PATTERN.test(key)).toBe(true);
        expect(storage.resolvePath(key).startsWith(root)).toBe(true);
      }
    });

    it('accepts a variant of a png and webp original too', () => {
      expect(
        storage.buildVariantStorageKey(`listings/${LISTING_ID}/${MEDIA_ID}.png`, 'thumb'),
      ).toBe(`listings/${LISTING_ID}/${MEDIA_ID}.thumb.webp`);
      expect(
        storage.buildVariantStorageKey(`listings/${LISTING_ID}/${MEDIA_ID}.webp`, 'large'),
      ).toBe(`listings/${LISTING_ID}/${MEDIA_ID}.large.webp`);
    });

    it('refuses an unknown name, a variant of a variant and a bad original key', () => {
      expect(() =>
        storage.buildVariantStorageKey(validKey(), 'huge' as unknown as 'thumb'),
      ).toThrow(expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }));

      expect(() =>
        storage.buildVariantStorageKey(`listings/${LISTING_ID}/${MEDIA_ID}.thumb.webp`, 'medium'),
      ).toThrow(expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }));

      expect(() => storage.buildVariantStorageKey('../../etc/passwd', 'thumb')).toThrow(
        expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }),
      );
    });

    it('rejects variant-shaped keys outside the layout', () => {
      for (const key of [
        `listings/${LISTING_ID}/${MEDIA_ID}.huge.webp`,
        `listings/${LISTING_ID}/${MEDIA_ID}.thumb.png`,
        `listings/${LISTING_ID}/../${MEDIA_ID}.thumb.webp`,
        `listings/${LISTING_ID}/${MEDIA_ID}.thumb.webp.jpg`,
        `other/${LISTING_ID}/${MEDIA_ID}.thumb.webp`,
      ]) {
        expect(MEDIA_STORAGE_KEY_PATTERN.test(key)).toBe(false);
        expect(() => storage.resolvePath(key)).toThrow(
          expect.objectContaining({ code: 'INVALID_STORAGE_KEY' }),
        );
      }
    });

    it('recognises variant keys and reports their stem', () => {
      const variantKey = `listings/${LISTING_ID}/${MEDIA_ID}.medium.webp`;

      expect(isVariantStorageKey(variantKey)).toBe(true);
      expect(isVariantStorageKey(validKey())).toBe(false);
      expect(variantNameOfStorageKey(variantKey)).toBe('medium');
      expect(variantNameOfStorageKey(validKey())).toBeNull();
      expect(mediaStorageStem(variantKey)).toBe(`listings/${LISTING_ID}/${MEDIA_ID}`);
      expect(mediaStorageStem(validKey())).toBe(`listings/${LISTING_ID}/${MEDIA_ID}`);
    });

    it('writes and removes a variant without touching the original', async () => {
      const key = storage.buildStorageKey(LISTING_ID, 'jpg');
      await storage.save(key, Buffer.from('original'));

      const variantKey = storage.buildVariantStorageKey(key, 'thumb');
      await storage.save(variantKey, Buffer.from('webp'));

      await expect(storage.stat(variantKey)).resolves.toMatchObject({ byteSize: 4 });
      await expect(storage.stat(key)).resolves.toMatchObject({ byteSize: 8 });

      await storage.remove(variantKey);
      await expect(storage.stat(variantKey)).resolves.toBeNull();
      await expect(storage.stat(key)).resolves.not.toBeNull();

      await storage.remove(key);
    });
  });

  describe('save / stat / remove', () => {
    it('writes the bytes and reports them back', async () => {
      const key = storage.buildStorageKey(LISTING_ID, 'jpg');
      const bytes = Buffer.from('image-bytes');

      await storage.save(key, bytes);
      const info = await storage.stat(key);

      expect(info).not.toBeNull();
      expect(info?.byteSize).toBe(bytes.length);
      expect(info?.absolutePath.startsWith(root)).toBe(true);
    });

    it('treats a missing file as a successful removal', async () => {
      const key = storage.buildStorageKey(LISTING_ID, 'jpg');

      await expect(storage.remove(key)).resolves.toBe(true);
    });

    it('removes a stored file', async () => {
      const key = storage.buildStorageKey(LISTING_ID, 'png');
      await storage.save(key, Buffer.from('image-bytes'));

      await expect(storage.remove(key)).resolves.toBe(true);
      await expect(storage.stat(key)).resolves.toBeNull();
    });

    it('refuses to remove an unsafe key', async () => {
      await expect(storage.remove('../../../etc/passwd')).resolves.toBe(false);
    });

    it('returns null when the stored file has disappeared', async () => {
      const key = storage.buildStorageKey(LISTING_ID, 'webp');
      await storage.save(key, Buffer.from('image-bytes'));
      await storage.remove(key);

      await expect(storage.stat(key)).resolves.toBeNull();
    });
  });
});
