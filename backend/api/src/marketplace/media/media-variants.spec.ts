import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

import {
  MEDIA_VARIANT_MAX_INPUT_PIXELS,
  MEDIA_VARIANT_MAX_SIDES,
  MEDIA_VARIANT_QUALITY,
  generateMediaVariants,
  isSafeVariantBaseName,
  variantFileName,
  variantMaxSide,
} from './media-variants';

/**
 * Synthetic fixtures only: every image below is created by Sharp in a temp
 * directory. No stored upload is read, written or deleted by these tests.
 */

let root: string;

const BASE_NAME = '6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'freezzle-media-variants-'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Creates a fresh per-test directory so tests never share files. */
async function workDir(): Promise<string> {
  const dir = join(root, randomUUID());
  await mkdir(dir, { recursive: true });
  return dir;
}

async function solidImage(
  path: string,
  width: number,
  height: number,
  format: 'jpeg' | 'png' | 'webp',
  options: { orientation?: number } = {},
): Promise<void> {
  let pipeline = sharp({
    create: { width, height, channels: 3, background: { r: 40, g: 90, b: 160 } },
  });

  if (options.orientation) pipeline = pipeline.withMetadata({ orientation: options.orientation });

  if (format === 'jpeg') await pipeline.jpeg({ quality: 90 }).toFile(path);
  else if (format === 'png') await pipeline.png().toFile(path);
  else await pipeline.webp({ quality: 90 }).toFile(path);
}

async function sha256(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
}

async function metadataOf(path: string) {
  const meta = await sharp(path).metadata();
  return { format: meta.format, width: meta.width, height: meta.height };
}

describe('constants', () => {
  it('uses the agreed variant sizes, quality and processing limit', () => {
    expect(MEDIA_VARIANT_MAX_SIDES).toEqual({ thumb: 320, medium: 800, large: 1600 });
    expect(MEDIA_VARIANT_QUALITY).toBe(82);
    expect(MEDIA_VARIANT_MAX_INPUT_PIXELS).toBe(24_000_000);
  });

  it('never asks for a side larger than the original', () => {
    expect(variantMaxSide('thumb', 200)).toBe(200);
    expect(variantMaxSide('large', 1200)).toBe(1200);
    expect(variantMaxSide('medium', 4000)).toBe(800);
  });

  it('builds deterministic file names', () => {
    expect(variantFileName(BASE_NAME, 'thumb')).toBe(`${BASE_NAME}.thumb.webp`);
    expect(variantFileName(BASE_NAME, 'large')).toBe(`${BASE_NAME}.large.webp`);
  });
});

describe('generateMediaVariants — formats', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'writes three WebP variants for a %s original',
    async (format) => {
      const dir = await workDir();
      const ext = format === 'jpeg' ? 'jpg' : format;
      const sourcePath = join(dir, `${BASE_NAME}.${ext}`);
      await solidImage(sourcePath, 1200, 800, format);

      const result = await generateMediaVariants({
        sourcePath,
        outputDir: dir,
        baseName: BASE_NAME,
      });

      expect(result.status).toBe('generated');
      if (result.status !== 'generated') return;

      expect(result.source).toMatchObject({ width: 1200, height: 800 });
      expect(result.variants.map((item) => item.name)).toEqual(['thumb', 'medium', 'large']);

      for (const variant of result.variants) {
        const meta = await metadataOf(variant.path);
        expect(meta.format).toBe('webp');
        expect(meta.width).toBe(variant.width);
        expect(meta.height).toBe(variant.height);
        expect(variant.byteSize).toBeGreaterThan(0);
      }

      expect(result.variants.map((item) => [item.width, item.height])).toEqual([
        [320, 213],
        [800, 533],
        [1200, 800],
      ]);
    },
  );
});

describe('generateMediaVariants — geometry', () => {
  it('caps the longest side and keeps the aspect ratio for a portrait image', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.png`);
    await solidImage(sourcePath, 900, 1500, 'png');

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    if (result.status !== 'generated') throw new Error('expected generated variants');

    expect(result.variants.map((item) => [item.width, item.height])).toEqual([
      [192, 320],
      [480, 800],
      [900, 1500],
    ]);

    const sourceRatio = 900 / 1500;
    for (const variant of result.variants) {
      expect(Math.abs(variant.width / variant.height - sourceRatio)).toBeLessThan(0.01);
    }
  });

  it('never upscales a small original', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 100, 80, 'jpeg');

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    if (result.status !== 'generated') throw new Error('expected generated variants');

    expect(result.variants.map((item) => [item.width, item.height])).toEqual([
      [100, 80],
      [100, 80],
      [100, 80],
    ]);
  });

  it('applies EXIF orientation before sizing', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 1200, 800, 'jpeg', { orientation: 6 });

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    if (result.status !== 'generated') throw new Error('expected generated variants');

    expect(result.source).toMatchObject({ width: 800, height: 1200, orientation: 6 });
    expect(result.variants.map((item) => [item.width, item.height])).toEqual([
      [213, 320],
      [533, 800],
      [800, 1200],
    ]);
  });
});

describe('generateMediaVariants — resource limits', () => {
  it('skips an image above the processing pixel limit without touching it', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.png`);
    await solidImage(sourcePath, 400, 400, 'png');
    const before = await sha256(sourcePath);

    const result = await generateMediaVariants({
      sourcePath,
      outputDir: dir,
      baseName: BASE_NAME,
      maxInputPixels: 100_000,
    });

    expect(result).toEqual({
      status: 'skipped',
      code: 'PIXEL_LIMIT_EXCEEDED',
      pixels: 160_000,
      limit: 100_000,
    });
    expect(await sha256(sourcePath)).toBe(before);
    expect(await readdir(dir)).toEqual([`${BASE_NAME}.png`]);
  });

  it('processes the same image when it is inside the limit', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.png`);
    await solidImage(sourcePath, 200, 200, 'png');

    const result = await generateMediaVariants({
      sourcePath,
      outputDir: dir,
      baseName: BASE_NAME,
      maxInputPixels: 100_000,
    });

    expect(result.status).toBe('generated');
  });
});

describe('generateMediaVariants — failures', () => {
  it('fails cleanly for a truncated image', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 800, 600, 'jpeg');
    const bytes = await readFile(sourcePath);
    await writeFile(sourcePath, bytes.subarray(0, Math.floor(bytes.length / 3)));

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    // The header still parses, so the failure appears while decoding: no
    // variants are reported and nothing is left behind.
    expect(result).toMatchObject({ status: 'failed' });
    if (result.status !== 'failed') return;
    expect(['INVALID_IMAGE', 'PROCESSING_FAILED']).toContain(result.code);
    expect((await readdir(dir)).filter((name) => name.endsWith('.webp'))).toEqual([]);
  });

  it('fails cleanly for a file that is not an image', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.png`);
    await writeFile(sourcePath, Buffer.from('not an image at all', 'utf8'));

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    expect(result).toMatchObject({ status: 'failed', code: 'INVALID_IMAGE' });
  });

  it('removes earlier variants and temporary files when a later variant fails', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 1200, 800, 'jpeg');

    // A directory on the medium output path makes its rename fail. The thumb
    // is generated first, so this proves the set is rolled back.
    await mkdir(join(dir, `${BASE_NAME}.medium.webp`));

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    expect(result).toMatchObject({ status: 'failed', code: 'PROCESSING_FAILED' });

    const entries = await readdir(dir);
    expect(entries).not.toContain(`${BASE_NAME}.thumb.webp`);
    expect(entries.filter((name) => name.endsWith('.part'))).toEqual([]);
    // The original is still there, untouched.
    expect(entries).toContain(`${BASE_NAME}.jpg`);
  });

  it('leaves no temporary files after a successful run', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 640, 480, 'jpeg');

    await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    const entries = await readdir(dir);
    expect(entries.filter((name) => name.endsWith('.part'))).toEqual([]);
  });
});

describe('generateMediaVariants — original safety', () => {
  it('never changes the original bytes', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 1600, 900, 'jpeg');
    const before = await sha256(sourcePath);

    const result = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });
    expect(result.status).toBe('generated');

    expect(await sha256(sourcePath)).toBe(before);
  });

  it('writes identical names and sizes when run twice', async () => {
    const dir = await workDir();
    const sourcePath = join(dir, `${BASE_NAME}.png`);
    await solidImage(sourcePath, 1000, 1000, 'png');

    const first = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });
    const second = await generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME });

    if (first.status !== 'generated' || second.status !== 'generated') {
      throw new Error('expected generated variants');
    }

    expect(second.variants.map((item) => item.fileName)).toEqual(
      first.variants.map((item) => item.fileName),
    );
    expect(second.variants.map((item) => [item.width, item.height, item.byteSize])).toEqual(
      first.variants.map((item) => [item.width, item.height, item.byteSize]),
    );

    const entries = await readdir(dir);
    expect(entries.sort()).toEqual(
      [
        `${BASE_NAME}.png`,
        `${BASE_NAME}.thumb.webp`,
        `${BASE_NAME}.medium.webp`,
        `${BASE_NAME}.large.webp`,
      ].sort(),
    );
  });
});

describe('generateMediaVariants — path safety', () => {
  it.each(['../evil', 'a/b', '..', '', '.', `${BASE_NAME}/x`, 'C:\\evil'])(
    'refuses the base name %p',
    async (baseName) => {
      const dir = await workDir();
      const sourcePath = join(dir, `${BASE_NAME}.jpg`);
      await solidImage(sourcePath, 320, 240, 'jpeg');

      await expect(generateMediaVariants({ sourcePath, outputDir: dir, baseName })).rejects.toThrow(
        /canonical UUID/,
      );
    },
  );

  it('refuses a source outside the output directory', async () => {
    const dir = await workDir();
    const outside = await workDir();
    const sourcePath = join(outside, `${BASE_NAME}.jpg`);
    await solidImage(sourcePath, 320, 240, 'jpeg');

    await expect(
      generateMediaVariants({ sourcePath, outputDir: dir, baseName: BASE_NAME }),
    ).rejects.toThrow(/inside the output directory/);
  });

  it('recognises only plain UUID stems', () => {
    expect(isSafeVariantBaseName(BASE_NAME)).toBe(true);
    expect(isSafeVariantBaseName('../x')).toBe(false);
    expect(isSafeVariantBaseName('photo')).toBe(false);
  });
});
