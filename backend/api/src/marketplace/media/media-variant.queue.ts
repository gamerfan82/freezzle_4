import { Injectable, Logger, Optional, type OnModuleDestroy } from '@nestjs/common';
import { basename, dirname } from 'node:path';

import { AppConfigService } from '../../config/app-config.service';
import { ListingMediaStorageService } from './listing-media-storage.service';
import { generateMediaVariants, type VariantGenerationResult } from './media-variants';

/**
 * Bounded, in-memory queue for background WebP variant generation (P6-IMAGE-03).
 *
 * Design rules:
 * - the upload request only appends to a plain array — it never awaits Sharp;
 * - at most `concurrency` jobs run at the same time (1 by default);
 * - at most `queueLimit` jobs wait (200 by default);
 * - overflow drops the job (the original image is still served);
 * - every job failure is caught and logged, so one bad image never stops the
 *   queue and no promise rejection escapes.
 *
 * This queue is NOT durable. A process restart loses pending jobs. The original
 * images are untouched, so a future backfill can regenerate the missing
 * variants.
 */

/** How long shutdown waits for running jobs before it gives up. */
export const MEDIA_VARIANT_DRAIN_MS = 5_000;

export interface MediaVariantJob {
  /** Committed `ListingMedia.id`, used only for logs. */
  mediaId: string;
  /** Committed `ListingMedia.storageKey` from the database. */
  storageKey: string;
}

export type MediaVariantEnqueueResult =
  'accepted' | 'disabled' | 'overflow' | 'stopped' | 'invalid';

export interface MediaVariantQueueStats {
  pending: number;
  running: number;
  stopped: boolean;
}

/** The generator's signature, so tests can inject a fake without Sharp. */
export type MediaVariantGenerator = (request: {
  sourcePath: string;
  outputDir: string;
  baseName: string;
}) => Promise<VariantGenerationResult>;

@Injectable()
export class MediaVariantQueue implements OnModuleDestroy {
  private readonly logger = new Logger(MediaVariantQueue.name);
  private readonly waiting: MediaVariantJob[] = [];
  private readonly runningTasks = new Set<Promise<void>>();
  private running = 0;
  private stopped = false;

  constructor(
    private readonly config: AppConfigService,
    private readonly storage: ListingMediaStorageService,
    @Optional() private readonly generate: MediaVariantGenerator = generateMediaVariants,
  ) {}

  get stats(): MediaVariantQueueStats {
    return { pending: this.waiting.length, running: this.running, stopped: this.stopped };
  }

  /**
   * Appends one job. Never throws and never waits for processing.
   *
   * Returns why a job was not accepted, so the caller can log it; the upload
   * path treats every outcome except `accepted` as "no optimization, image is
   * still fine".
   */
  enqueue(job: MediaVariantJob): MediaVariantEnqueueResult {
    const { enabled, queueLimit } = this.config.mediaVariants;

    if (!enabled) return 'disabled';

    if (this.stopped) {
      this.logger.warn(`[media-variant] stopped, job not queued media=${safeId(job.mediaId)}`);
      return 'stopped';
    }

    if (!isUsableJob(job)) {
      this.logger.warn('[media-variant] rejected a malformed job');
      return 'invalid';
    }

    if (this.waiting.length >= queueLimit) {
      this.logger.warn(
        `[media-variant] queue full, dropped media=${job.mediaId} ` +
          `pending=${this.waiting.length} limit=${queueLimit}`,
      );
      return 'overflow';
    }

    this.waiting.push({ mediaId: job.mediaId, storageKey: job.storageKey });
    this.logger.log(
      `[media-variant] queued media=${job.mediaId} pending=${this.waiting.length} ` +
        `running=${this.running}`,
    );
    this.pump();

    return 'accepted';
  }

  /**
   * Stops accepting jobs and waits a bounded time for the running ones.
   *
   * Waiting jobs are dropped on purpose: they have no committed variant yet and
   * the originals stay valid, so a restart only costs a future regeneration.
   * Nothing on disk is deleted here.
   */
  async onModuleDestroy(): Promise<void> {
    this.stopped = true;

    const dropped = this.waiting.length;
    this.waiting.length = 0;
    if (dropped > 0) {
      this.logger.warn(
        `[media-variant] shutdown dropped ${dropped} pending job(s); originals remain intact`,
      );
    }

    if (this.runningTasks.size === 0) return;

    const drained = Promise.allSettled([...this.runningTasks]);
    await Promise.race([drained, boundedDelay(MEDIA_VARIANT_DRAIN_MS)]);

    if (this.running > 0) {
      this.logger.warn(
        `[media-variant] shutdown drain timed out with ${this.running} job(s) running`,
      );
    }
  }

  /** Starts jobs until the worker slots or the waiting list run out. */
  private pump(): void {
    const { concurrency } = this.config.mediaVariants;

    while (!this.stopped && this.running < concurrency && this.waiting.length > 0) {
      const job = this.waiting.shift();
      if (!job) return;

      this.running += 1;

      // `run` never rejects; the extra catch is a guard against a future edit
      // that lets one through, so an unhandled rejection is impossible.
      const task: Promise<void> = this.run(job)
        .catch(() => {
          this.logger.error(`[media-variant] unexpected failure media=${job.mediaId}`);
        })
        .finally(() => {
          this.running -= 1;
          this.runningTasks.delete(task);
          this.pump();
        });

      this.runningTasks.add(task);
    }
  }

  /** One job, fully isolated: every error stays inside this function. */
  private async run(job: MediaVariantJob): Promise<void> {
    try {
      // The path comes from the committed storage key, never from HTTP input.
      const stored = await this.storage.stat(job.storageKey);
      if (!stored) {
        this.logger.warn(`[media-variant] source missing media=${job.mediaId}`);
        return;
      }

      const extension = /\.[^./\\]+$/.exec(stored.absolutePath);
      const baseName = basename(stored.absolutePath).slice(
        0,
        extension ? -extension[0].length : undefined,
      );

      const result = await this.generate({
        sourcePath: stored.absolutePath,
        outputDir: dirname(stored.absolutePath),
        baseName,
      });

      if (result.status === 'generated') {
        this.logger.log(
          `[media-variant] generated media=${job.mediaId} variants=${result.variants.length}`,
        );
        return;
      }

      if (result.status === 'skipped') {
        this.logger.warn(
          `[media-variant] skipped media=${job.mediaId} code=${result.code} ` +
            `pixels=${result.pixels} limit=${result.limit}`,
        );
        return;
      }

      this.logger.error(`[media-variant] failed media=${job.mediaId} code=${result.code}`);
    } catch {
      // No message, no path: the generator can fail with filesystem errors that
      // contain absolute paths, and this log is about the media id alone.
      this.logger.error(`[media-variant] failed media=${job.mediaId} code=PROCESSING_ERROR`);
    }
  }
}

function isUsableJob(job: MediaVariantJob | null | undefined): job is MediaVariantJob {
  return (
    typeof job?.mediaId === 'string' &&
    job.mediaId.length > 0 &&
    typeof job.storageKey === 'string' &&
    job.storageKey.length > 0
  );
}

function safeId(value: unknown): string {
  return typeof value === 'string' && value.length > 0 ? value : 'unknown';
}

/** A timer that never keeps the process alive on its own. */
function boundedDelay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}
