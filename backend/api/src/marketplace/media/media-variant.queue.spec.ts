import type { AppConfigService } from '../../config/app-config.service';
import type { ListingMediaStorageService } from './listing-media-storage.service';
import {
  MEDIA_VARIANT_DRAIN_MS,
  MediaVariantQueue,
  type MediaVariantGenerator,
} from './media-variant.queue';
import type { VariantGenerationResult } from './media-variants';

/**
 * These tests never call Sharp: the generator is injected as a fake, so no real
 * image is decoded and no file is written.
 */

const STORAGE_KEY =
  'listings/6f1c2f7a-1c4f-4a5c-9c3f-2b7a9d1e4f60/0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80.jpg';

const generated: VariantGenerationResult = {
  status: 'generated',
  source: { width: 1200, height: 800, orientation: 1, pixels: 960_000 },
  variants: [],
};

function config(
  overrides: Partial<{ enabled: boolean; concurrency: number; queueLimit: number }> = {},
) {
  return {
    mediaVariants: { enabled: true, concurrency: 1, queueLimit: 200, ...overrides },
  } as unknown as AppConfigService;
}

function storage(
  stat: (key: string) => Promise<unknown> = async (key) => ({
    absolutePath: `/media/${key}`,
    byteSize: 10,
    modifiedAt: new Date(),
  }),
) {
  return { stat: jest.fn(stat) } as unknown as ListingMediaStorageService;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets pending microtasks and immediates settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function job(mediaId: string) {
  return { mediaId, storageKey: STORAGE_KEY };
}

describe('MediaVariantQueue — limits', () => {
  it('never runs more than one job at a time with the default config', async () => {
    const gates: Deferred<VariantGenerationResult>[] = [];
    let running = 0;
    let peak = 0;

    const generate: MediaVariantGenerator = async () => {
      running += 1;
      peak = Math.max(peak, running);
      const gate = deferred<VariantGenerationResult>();
      gates.push(gate);
      const result = await gate.promise;
      running -= 1;
      return result;
    };

    const queue = new MediaVariantQueue(config(), storage(), generate);

    expect(queue.enqueue(job('m1'))).toBe('accepted');
    expect(queue.enqueue(job('m2'))).toBe('accepted');
    expect(queue.enqueue(job('m3'))).toBe('accepted');

    await settle();
    expect(peak).toBe(1);
    expect(gates).toHaveLength(1);
    expect(queue.stats).toEqual({ pending: 2, running: 1, stopped: false });

    gates[0]?.resolve(generated);
    await settle();
    expect(peak).toBe(1);
    expect(gates).toHaveLength(2);

    gates[1]?.resolve(generated);
    await settle();
    expect(gates).toHaveLength(3);

    gates[2]?.resolve(generated);
    await settle();
    expect(peak).toBe(1);
    expect(queue.stats).toEqual({ pending: 0, running: 0, stopped: false });
  });

  it('drops the job when the waiting list is full', async () => {
    const gate = deferred<VariantGenerationResult>();
    const generate: MediaVariantGenerator = () => gate.promise;

    const queue = new MediaVariantQueue(
      config({ concurrency: 1, queueLimit: 2 }),
      storage(),
      generate,
    );

    expect(queue.enqueue(job('m1'))).toBe('accepted'); // starts
    expect(queue.enqueue(job('m2'))).toBe('accepted'); // waits
    expect(queue.enqueue(job('m3'))).toBe('accepted'); // waits
    expect(queue.enqueue(job('m4'))).toBe('overflow'); // dropped

    expect(queue.stats.pending).toBe(2);

    gate.resolve(generated);
    await settle();
    expect(queue.stats).toEqual({ pending: 0, running: 0, stopped: false });
  });

  it('rejects a malformed job without touching the queue', () => {
    const generate = jest.fn(async () => generated);
    const queue = new MediaVariantQueue(config(), storage(), generate);

    expect(queue.enqueue({ mediaId: '', storageKey: STORAGE_KEY })).toBe('invalid');
    expect(queue.enqueue({ mediaId: 'm1', storageKey: '' })).toBe('invalid');
    expect(queue.stats.pending).toBe(0);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('MediaVariantQueue — feature flag', () => {
  it('does nothing when disabled', async () => {
    const generate = jest.fn(async () => generated);
    const stat = jest.fn();
    const queue = new MediaVariantQueue(
      config({ enabled: false }),
      storage(stat as never),
      generate,
    );

    expect(queue.enqueue(job('m1'))).toBe('disabled');
    await settle();

    expect(generate).not.toHaveBeenCalled();
    expect(stat).not.toHaveBeenCalled();
    expect(queue.stats).toEqual({ pending: 0, running: 0, stopped: false });
  });
});

describe('MediaVariantQueue — failure isolation', () => {
  it('keeps processing after a failing job', async () => {
    const seen: string[] = [];
    const generate: MediaVariantGenerator = async ({ sourcePath }) => {
      seen.push(sourcePath);
      if (seen.length === 1) throw new Error('sharp exploded');
      return generated;
    };

    const queue = new MediaVariantQueue(config(), storage(), generate);

    queue.enqueue(job('m1'));
    queue.enqueue(job('m2'));
    await settle();

    expect(seen).toHaveLength(2);
    expect(queue.stats).toEqual({ pending: 0, running: 0, stopped: false });
  });

  it('keeps processing after a skipped or failed result', async () => {
    const results: VariantGenerationResult[] = [
      { status: 'skipped', code: 'PIXEL_LIMIT_EXCEEDED', pixels: 30_000_000, limit: 24_000_000 },
      { status: 'failed', code: 'INVALID_IMAGE', reason: 'bad bytes' },
      generated,
    ];
    const generate = jest.fn(async () => results.shift() as VariantGenerationResult);

    const queue = new MediaVariantQueue(config(), storage(), generate);
    queue.enqueue(job('m1'));
    queue.enqueue(job('m2'));
    queue.enqueue(job('m3'));
    await settle();

    expect(generate).toHaveBeenCalledTimes(3);
    expect(queue.stats.running).toBe(0);
  });

  it('treats a missing source file as a skipped job', async () => {
    const generate = jest.fn(async () => generated);
    const queue = new MediaVariantQueue(
      config(),
      storage(async () => null),
      generate,
    );

    queue.enqueue(job('m1'));
    await settle();

    expect(generate).not.toHaveBeenCalled();
    expect(queue.stats).toEqual({ pending: 0, running: 0, stopped: false });
  });

  it('catches a storage error for an unsafe key', async () => {
    const generate = jest.fn(async () => generated);
    const queue = new MediaVariantQueue(
      config(),
      storage(async () => {
        throw new Error('Storage key resolves outside the storage root');
      }),
      generate,
    );

    queue.enqueue(job('m1'));
    await settle();

    expect(generate).not.toHaveBeenCalled();
    expect(queue.stats.running).toBe(0);
  });

  it('produces no unhandled rejection when jobs fail', async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);

    try {
      const generate: MediaVariantGenerator = async () => {
        throw new Error('boom');
      };
      const queue = new MediaVariantQueue(config(), storage(), generate);

      queue.enqueue(job('m1'));
      queue.enqueue(job('m2'));
      await settle();
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off('unhandledRejection', onRejection);
    }

    expect(rejections).toEqual([]);
  });
});

describe('MediaVariantQueue — shutdown', () => {
  it('stops accepting, drops waiting jobs and lets the running job finish', async () => {
    const gate = deferred<VariantGenerationResult>();
    const generate: MediaVariantGenerator = () => gate.promise;

    const queue = new MediaVariantQueue(
      config({ concurrency: 1, queueLimit: 10 }),
      storage(),
      generate,
    );
    queue.enqueue(job('m1'));
    queue.enqueue(job('m2'));
    await settle();
    expect(queue.stats).toEqual({ pending: 1, running: 1, stopped: false });

    const destroying = queue.onModuleDestroy();
    expect(queue.stats.stopped).toBe(true);
    expect(queue.stats.pending).toBe(0);
    expect(queue.enqueue(job('m3'))).toBe('stopped');

    gate.resolve(generated);
    await destroying;

    expect(queue.stats.running).toBe(0);
  });

  it('does not hang when a job never finishes', async () => {
    jest.useFakeTimers();
    try {
      const generate: MediaVariantGenerator = () => new Promise<VariantGenerationResult>(() => {});
      const queue = new MediaVariantQueue(config(), storage(), generate);

      queue.enqueue(job('m1'));
      await jest.advanceTimersByTimeAsync(0);

      const destroying = queue.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(MEDIA_VARIANT_DRAIN_MS);
      await destroying;

      expect(queue.stats.stopped).toBe(true);
      expect(queue.stats.running).toBe(1); // still stuck, but shutdown returned
    } finally {
      jest.useRealTimers();
    }
  });
});
