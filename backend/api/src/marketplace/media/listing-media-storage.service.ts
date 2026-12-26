import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants, type Stats } from 'node:fs';
import { access, mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve, sep } from 'node:path';

import { AppConfigService } from '../../config/app-config.service';
import { MediaStorageError } from '../marketplace.errors';

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * Variant names of a generated WebP file (P6-IMAGE-04).
 *
 * They mirror `MEDIA_VARIANT_NAMES` in `media-variants.ts`: the generator names
 * its output `<uuid>.<name>.webp` next to the original.
 */
export type MediaVariantKeyName = 'thumb' | 'medium' | 'large';

export const MEDIA_VARIANT_KEY_NAMES: readonly MediaVariantKeyName[] = Object.freeze([
  'thumb',
  'medium',
  'large',
]);

const VARIANT_SUFFIX_PATTERN = /\.(?:thumb|medium|large)\.webp$/;

/**
 * The only storage-key shapes ever produced or accepted:
 * - original: `listings/<listingId>/<uuid>.<jpg|png|webp>`
 * - variant:  `listings/<listingId>/<uuid>.<thumb|medium|large>.webp`
 *
 * Everything else — absolute paths, drive letters, `..`, backslashes, NUL
 * bytes, other prefixes, unexpected filenames — is rejected before it reaches
 * the filesystem.
 */
export const MEDIA_STORAGE_KEY_PATTERN = new RegExp(
  `^listings/${UUID_PATTERN}/${UUID_PATTERN}` +
    `(?:\\.(?:thumb|medium|large)\\.webp|\\.(?:jpg|png|webp))$`,
);

const LISTING_ID_PATTERN = new RegExp(`^${UUID_PATTERN}$`);
const EXTENSIONS = ['jpg', 'png', 'webp'] as const;

export interface StoredFileInfo {
  /** Absolute path, only ever handed to `createReadStream` inside the API. */
  absolutePath: string;
  byteSize: number;
  modifiedAt: Date;
}

/**
 * Permanent local image storage.
 *
 * Files live outside any statically served directory, under a configurable
 * root, in one subdirectory per listing. Writes go through a uniquely named
 * `.part` file and an atomic rename on the same volume, so a crash can never
 * leave a truncated file under a key that the database already references.
 */
@Injectable()
export class ListingMediaStorageService implements OnModuleInit {
  private readonly logger = new Logger(ListingMediaStorageService.name);
  private readonly storageRoot: string;

  constructor(config: AppConfigService) {
    this.storageRoot = resolve(config.mediaStorageDir);
  }

  /** Absolute storage root. Exposed for diagnostics and the orphan utility. */
  get root(): string {
    return this.storageRoot;
  }

  /**
   * Creates the root and proves it is writable. A misconfigured directory must
   * fail at startup, not on the first seller upload.
   */
  async onModuleInit(): Promise<void> {
    const probePath = resolve(this.storageRoot, `.write-probe-${randomUUID()}`);

    try {
      await mkdir(this.storageRoot, { recursive: true });
      await access(this.storageRoot, fsConstants.W_OK);
      await writeFile(probePath, 'ok', { flag: 'wx' });
      await unlink(probePath);
    } catch (error) {
      throw new Error(
        `Media storage directory is not usable (${this.storageRoot}): ` +
          `${error instanceof Error ? error.message : String(error)}. ` +
          'Set MEDIA_STORAGE_DIR to a writable directory.',
      );
    }
  }

  /**
   * Derives the variant key of one trusted original key.
   *
   * The result always lives in the original's directory and keeps its UUID
   * stem, so a caller can never steer a variant outside the storage root.
   * Throws `MediaStorageError('INVALID_STORAGE_KEY')` for an unknown variant
   * name, a key that is already a variant, or an invalid original key.
   */
  buildVariantStorageKey(originalKey: string, variant: MediaVariantKeyName): string {
    if (!(MEDIA_VARIANT_KEY_NAMES as readonly string[]).includes(variant)) {
      throw new MediaStorageError('INVALID_STORAGE_KEY', 'Invalid media variant name');
    }
    if (VARIANT_SUFFIX_PATTERN.test(originalKey)) {
      throw new MediaStorageError('INVALID_STORAGE_KEY', 'A variant of a variant is not allowed');
    }
    if (!MEDIA_STORAGE_KEY_PATTERN.test(originalKey)) {
      throw invalidKey('Storage key does not match the expected layout');
    }

    return originalKey.replace(/\.(?:jpg|png|webp)$/, `.${variant}.webp`);
  }

  /** Builds a new unpredictable key for one listing and file extension. */
  buildStorageKey(listingId: string, extension: string): string {
    if (!LISTING_ID_PATTERN.test(listingId)) {
      throw new MediaStorageError('INVALID_STORAGE_KEY', 'Invalid listing id for media storage');
    }
    if (!(EXTENSIONS as readonly string[]).includes(extension)) {
      throw new MediaStorageError('INVALID_STORAGE_KEY', 'Invalid media file extension');
    }

    return `listings/${listingId}/${randomUUID()}.${extension}`;
  }

  /**
   * Validates a database-held key and resolves it inside the storage root.
   *
   * Throws `MediaStorageError('INVALID_STORAGE_KEY')` for anything that is not
   * a canonical relative key, including values that would escape the root.
   */
  resolvePath(storageKey: string): string {
    if (typeof storageKey !== 'string' || storageKey.length === 0) {
      throw invalidKey('Storage key is empty');
    }
    if (isAbsolute(storageKey) || /^[a-zA-Z]:/.test(storageKey)) {
      throw invalidKey('Storage key must be relative');
    }
    if (storageKey.includes('\\')) {
      throw invalidKey('Storage key must use forward slashes');
    }
    if (storageKey.includes('\0')) {
      throw invalidKey('Storage key must not contain NUL bytes');
    }
    if (
      storageKey.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
    ) {
      throw invalidKey('Storage key must not contain empty or relative segments');
    }
    if (!MEDIA_STORAGE_KEY_PATTERN.test(storageKey)) {
      throw invalidKey('Storage key does not match the expected layout');
    }

    const absolutePath = resolve(this.storageRoot, ...storageKey.split('/'));
    if (!absolutePath.startsWith(this.storageRoot + sep)) {
      throw invalidKey('Storage key resolves outside the storage root');
    }

    return absolutePath;
  }

  /** Writes the validated bytes for `storageKey`. Throws on any filesystem error. */
  async save(storageKey: string, bytes: Buffer): Promise<void> {
    const absolutePath = this.resolvePath(storageKey);
    const directory = dirname(absolutePath);
    const temporaryPath = resolve(directory, `.${basename(absolutePath)}.part`);

    try {
      await mkdir(directory, { recursive: true });
      await writeFile(temporaryPath, bytes, { flag: 'wx' });
      await rename(temporaryPath, absolutePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined);
      throw new MediaStorageError('STORAGE_FAILURE', 'Could not store the uploaded image', error);
    }
  }

  /**
   * Deletes the file for a key.
   *
   * Returns `true` when the file is gone (including a missing file, which is a
   * successful outcome), `false` when the key was unsafe or the deletion failed.
   * Never throws, so a cleanup problem cannot mask an already committed
   * database change.
   */
  async remove(storageKey: string): Promise<boolean> {
    let absolutePath: string;

    try {
      absolutePath = this.resolvePath(storageKey);
    } catch (error) {
      this.logger.warn(
        `Refusing to delete an unsafe media storage key: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }

    try {
      await unlink(absolutePath);
      return true;
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) return true;

      this.logger.error(
        `Could not delete media file "${storageKey}": ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /** File metadata, or `null` when the file is missing. Throws for unsafe keys. */
  async stat(storageKey: string): Promise<StoredFileInfo | null> {
    const absolutePath = this.resolvePath(storageKey);

    let stats: Stats;
    try {
      stats = await stat(absolutePath);
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) return null;
      throw new MediaStorageError('STORAGE_FAILURE', 'Could not read the stored image', error);
    }

    if (!stats.isFile()) return null;

    return { absolutePath, byteSize: stats.size, modifiedAt: stats.mtime };
  }
}

/** True when the key names a generated WebP variant, not an original. */
export function isVariantStorageKey(storageKey: string): boolean {
  return MEDIA_STORAGE_KEY_PATTERN.test(storageKey) && VARIANT_SUFFIX_PATTERN.test(storageKey);
}

/** The variant name of a variant key, or `null` for an original or bad key. */
export function variantNameOfStorageKey(storageKey: string): MediaVariantKeyName | null {
  if (!isVariantStorageKey(storageKey)) return null;
  const match = /\.(thumb|medium|large)\.webp$/.exec(storageKey);
  return (match?.[1] as MediaVariantKeyName | undefined) ?? null;
}

/**
 * Key without its extension(s): `listings/<listingId>/<uuid>`.
 *
 * A variant replaces the original's extension, so this stem is the only part
 * both files share. The orphan report groups disk files by stem, which makes a
 * generated variant belong to its original's row instead of looking like an
 * extra upload.
 */
export function mediaStorageStem(storageKey: string): string {
  return storageKey.replace(/(?:\.[a-z0-9]+)+$/i, '');
}

function invalidKey(message: string): MediaStorageError {
  return new MediaStorageError('INVALID_STORAGE_KEY', message);
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === code
  );
}
