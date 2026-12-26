import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';

import type {
  ListingMediaDeliveryService,
  ServableMedia,
} from '../media/listing-media-delivery.service';
import { ListingsController, etagMatches } from './listings.controller';

/**
 * Controller-level tests with a fake delivery service and a fake response: no
 * database, no filesystem, no HTTP server.
 */

function servable(overrides: Partial<ServableMedia> = {}): ServableMedia {
  return {
    absolutePath: '/tmp/media/example.webp',
    mimeType: 'image/webp',
    byteSize: 1234,
    fileName: 'media.webp',
    etag: '"media-1-thumb"',
    variant: 'thumb',
    fallback: false,
    cacheControl: 'public, max-age=31536000, immutable',
    ...overrides,
  };
}

function build(media: ServableMedia | null) {
  const findServableMedia = jest.fn(async () => media);
  const controller = new ListingsController(
    {} as never,
    { findServableMedia } as unknown as ListingMediaDeliveryService,
  );
  return { controller, findServableMedia };
}

function res() {
  const headers: Record<string, string> = {};
  const response = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    status: jest.fn(),
  };
  return { response: response as unknown as Response, headers, status: response.status };
}

function req(ifNoneMatch?: string): Request {
  return { headers: ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {} } as Request;
}

const PARAMS = {
  slug: 'peugeot-206-1402',
  mediaId: '0d9b7c55-2a4e-4f61-8a3d-5c1e2b7f9a80',
};

describe('GET /listings/:slug/media/:mediaId', () => {
  it('serves the original with the short cache policy when no variant is asked for', async () => {
    const original = servable({
      variant: null,
      fallback: false,
      mimeType: 'image/jpeg',
      etag: '"media-1"',
      cacheControl: 'public, max-age=60',
    });
    const { controller, findServableMedia } = build(original);
    const { response, headers } = res();

    const file = await controller.serveMedia(PARAMS, undefined, req(), response);

    expect(findServableMedia).toHaveBeenCalledWith(PARAMS.slug, PARAMS.mediaId, null);
    expect(headers['Cache-Control']).toBe('public, max-age=60');
    expect(headers['ETag']).toBe('"media-1"');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(file).toBeDefined();
  });

  it('serves an immutable generated variant', async () => {
    const { controller, findServableMedia } = build(servable());
    const { response, headers } = res();

    await controller.serveMedia(PARAMS, 'thumb', req(), response);

    expect(findServableMedia).toHaveBeenCalledWith(PARAMS.slug, PARAMS.mediaId, 'thumb');
    expect(headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(headers['ETag']).toBe('"media-1-thumb"');
  });

  it('uses the short cache policy for a fallback', async () => {
    const fallback = servable({
      variant: null,
      fallback: true,
      mimeType: 'image/png',
      etag: '"media-1"',
      cacheControl: 'public, max-age=60',
    });
    const { controller } = build(fallback);
    const { response, headers } = res();

    await controller.serveMedia(PARAMS, 'large', req(), response);

    expect(headers['Cache-Control']).toBe('public, max-age=60');
    expect(headers['ETag']).toBe('"media-1"');
  });

  it('answers a matching If-None-Match with 304 and no body', async () => {
    const { controller } = build(servable());
    const { response, status } = res();

    const file = await controller.serveMedia(PARAMS, 'thumb', req('"media-1-thumb"'), response);

    expect(status).toHaveBeenCalledWith(304);
    expect(file).toBeUndefined();
  });

  it('does not answer 304 for a different ETag', async () => {
    const { controller } = build(servable());
    const { response, status } = res();

    const file = await controller.serveMedia(PARAMS, 'thumb', req('"media-1"'), response);

    expect(status).not.toHaveBeenCalled();
    expect(file).toBeDefined();
  });

  it('rejects an unknown variant with 400 before any lookup', async () => {
    const { controller, findServableMedia } = build(servable());
    const { response } = res();

    await expect(controller.serveMedia(PARAMS, 'huge', req(), response)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(findServableMedia).not.toHaveBeenCalled();
  });

  it('rejects a path-like variant value', async () => {
    const { controller } = build(servable());
    const { response } = res();

    await expect(
      controller.serveMedia(PARAMS, '../../listings/x/y.jpg', req(), response),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns the same 404 when the media is not public', async () => {
    const { controller } = build(null);
    const { response } = res();

    await expect(controller.serveMedia(PARAMS, 'thumb', req(), response)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('etagMatches', () => {
  it('matches an exact tag, a weak tag and the wildcard', () => {
    expect(etagMatches('"media-1-thumb"', '"media-1-thumb"')).toBe(true);
    expect(etagMatches('W/"media-1-thumb"', '"media-1-thumb"')).toBe(true);
    expect(etagMatches('"other", "media-1-thumb"', '"media-1-thumb"')).toBe(true);
    expect(etagMatches('*', '"media-1-thumb"')).toBe(true);
  });

  it('does not match another variant or a missing header', () => {
    expect(etagMatches('"media-1"', '"media-1-thumb"')).toBe(false);
    expect(etagMatches(undefined, '"media-1-thumb"')).toBe(false);
  });
});
