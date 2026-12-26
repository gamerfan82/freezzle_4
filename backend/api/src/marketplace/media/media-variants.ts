import { randomUUID } from 'node:crypto';
import { rename, unlink } from 'node:fs/promises';
import { basename, resolve, sep } from 'node:path';
import sharp from 'sharp';

/**
 * WebP variant generation for one already validated original image.
 *
 * This module is deliberately isolated: it knows nothing about storage keys,
 * HTTP, the database or the upload flow. It takes an absolute path that the
 * caller has already validated, writes deterministic sibling files and returns
 * a structured outcome. The original is only ever read.
 *
 * Nothing here deletes, moves or rewrites the original, and no global Sharp
 * setting is changed (`sharp.concurrency` / `sharp.cache` are left alone).
 */

/** Variant names in ascending size order. */
export const MEDIA_VARIANT_NAMES = ['thumb', 'medium', 'large'] as const;

export type MediaVariantName = (typeof MEDIA_VARIANT_NAMES)[number];

/** Maximum side, in pixels, of each variant. */
export const MEDIA_VARIANT_MAX_SIDES: Readonly<Record<MediaVariantName, number>> = Object.freeze({
  thumb: 320,
  medium: 800,
  large: 1600,
});

/** Initial WebP quality. Revisit only with measured output. */
export const MEDIA_VARIANT_QUALITY = 82;

/**
 * Conservative processing limit (24 MP).
 *
 * Sharper than the upload validation ceiling (`MEDIA_MAX_PIXELS`, 40 MP) on
 * purpose: decoding 40 MP costs roughly 160 MB of RGBA memory. An image over
 * this limit is skipped, not rejected — the stored original stays untouched and
 * keeps being served.
 */
export const MEDIA_VARIANT_MAX_INPUT_PIXELS = 24_000_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface VariantRequest {
  /** Absolute path of an original the caller has already validated. */
  sourcePath: string;
  /** Trusted absolute directory that holds the original. */
  outputDir: string;
  /**
   * Trusted file stem for the variants: the original's UUID file name without
   * its extension. Only a canonical UUID is accepted, so a caller (or a stored
   * key) can never steer output outside `outputDir`.
   */
  baseName: string;
  /** Defaults to {@link MEDIA_VARIANT_MAX_INPUT_PIXELS}. */
  maxInputPixels?: number;
}

export interface GeneratedVariant {
  name: MediaVariantName;
  /** Deterministic file name, e.g. `<uuid>.thumb.webp`. */
  fileName: string;
  /** Absolute path of the written file. */
  path: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface VariantSourceInfo {
  /** Display dimensions after EXIF orientation is applied. */
  width: number;
  height: number;
  /** Raw EXIF orientation value (1 when absent). */
  orientation: number;
  pixels: number;
}

export type VariantGenerationResult =
  | {
      status: 'generated';
      source: VariantSourceInfo;
      variants: GeneratedVariant[];
    }
  | {
      status: 'skipped';
      code: 'PIXEL_LIMIT_EXCEEDED';
      pixels: number;
      limit: number;
    }
  | {
      status: 'failed';
      code: 'INVALID_IMAGE' | 'PROCESSING_FAILED';
      reason: string;
    };

/** Deterministic variant file name for one trusted stem. */
export function variantFileName(baseName: string, name: MediaVariantName): string {
  assertBaseName(baseName);
  return `${baseName}.${name}.webp`;
}

/** Target side for a variant: never larger than the original's longest side. */
export function variantMaxSide(name: MediaVariantName, longestSourceSide: number): number {
  return Math.min(MEDIA_VARIANT_MAX_SIDES[name], Math.max(1, Math.trunc(longestSourceSide)));
}

/**
 * Generates the three WebP variants of one original.
 *
 * Never throws for image content: unreadable input and processing errors come
 * back as `failed`, an oversized input as `skipped`. Only a programming error
 * (an unusable request, such as a path-traversing base name) throws.
 */
export async function generateMediaVariants(
  request: VariantRequest,
): Promise<VariantGenerationResult> {
  const outputDir = resolve(request.outputDir);
  const sourcePath = resolve(request.sourcePath);
  const baseName = request.baseName;

  assertBaseName(baseName);
  if (sourcePath === outputDir || !sourcePath.startsWith(outputDir + sep)) {
    throw new Error('The source image must live inside the output directory');
  }

  const limit = request.maxInputPixels ?? MEDIA_VARIANT_MAX_INPUT_PIXELS;
  // The probe reads headers only (no pixels), so it runs without the pixel
  // limit. That way an oversized image is reported with its real dimensions
  // instead of an opaque Sharp "pixel limit" error.
  const probe = sharp(sourcePath, { sequentialRead: true, failOn: 'error' });

  let metadata: Awaited<ReturnType<typeof probe.metadata>>;
  try {
    metadata = await probe.metadata();
  } catch (error) {
    if (isPixelLimitError(error)) {
      return { status: 'skipped', code: 'PIXEL_LIMIT_EXCEEDED', pixels: 0, limit };
    }
    return { status: 'failed', code: 'INVALID_IMAGE', reason: errorMessage(error) };
  }

  const rawWidth = metadata.width ?? 0;
  const rawHeight = metadata.height ?? 0;
  if (rawWidth <= 0 || rawHeight <= 0) {
    return {
      status: 'failed',
      code: 'INVALID_IMAGE',
      reason: 'The image has no usable dimensions',
    };
  }

  const pixels = rawWidth * rawHeight;
  if (pixels > limit) {
    return { status: 'skipped', code: 'PIXEL_LIMIT_EXCEEDED', pixels, limit };
  }

  const orientation = metadata.orientation ?? 1;
  const swapped = orientation >= 5 && orientation <= 8;
  const source: VariantSourceInfo = {
    width: swapped ? rawHeight : rawWidth,
    height: swapped ? rawWidth : rawHeight,
    orientation,
    pixels,
  };
  const longestSide = Math.max(source.width, source.height);

  const variants: GeneratedVariant[] = [];

  try {
    for (const name of MEDIA_VARIANT_NAMES) {
      const fileName = variantFileName(baseName, name);
      const targetPath = resolve(outputDir, fileName);
      if (!targetPath.startsWith(outputDir + sep)) {
        throw new Error(`Variant path escapes the output directory: ${fileName}`);
      }

      const side = variantMaxSide(name, longestSide);
      const temporaryPath = resolve(outputDir, `.${fileName}.${randomUUID()}.part`);

      try {
        // `rotate()` with no argument applies EXIF orientation, then the
        // resize keeps the aspect ratio and refuses to enlarge.
        const info = await sharp(sourcePath, {
          limitInputPixels: limit,
          sequentialRead: true,
          failOn: 'error',
        })
          .rotate()
          .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: MEDIA_VARIANT_QUALITY })
          .toFile(temporaryPath);

        await rename(temporaryPath, targetPath);

        variants.push({
          name,
          fileName,
          path: targetPath,
          width: info.width,
          height: info.height,
          byteSize: info.size,
        });
      } catch (error) {
        await removeQuietly(temporaryPath);
        throw error;
      }
    }
  } catch (error) {
    // A half-written set is worse than none: remove only what this run created.
    await Promise.all(variants.map((variant) => removeQuietly(variant.path)));
    return { status: 'failed', code: 'PROCESSING_FAILED', reason: errorMessage(error) };
  }

  return { status: 'generated', source, variants };
}

function assertBaseName(baseName: string): void {
  if (typeof baseName !== 'string' || !UUID_PATTERN.test(baseName)) {
    throw new Error('The variant base name must be a canonical UUID');
  }
}

function isPixelLimitError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes('pixel limit') || message.includes('exceeds pixel');
}

async function removeQuietly(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch {
    // Already gone, or never created: nothing to clean up.
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** True when the value is a canonical UUID usable as a variant stem. */
export function isSafeVariantBaseName(value: string): boolean {
  return UUID_PATTERN.test(value) && basename(value) === value;
}
