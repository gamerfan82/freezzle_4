import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { CreateListingDraftDto, UpdateListingContentDto } from './seller-listing-request.dto';

/**
 * Code-point length contract for the seller text fields (P4-06.6.1).
 *
 * The limits are validated through the same `ValidationPipe` configuration the
 * HTTP layer uses, so these assertions describe the real request behaviour
 * (400 and the DTO message) without a database.
 */
const UUID = '0f7c1d3a-1111-4111-8111-111111111111';
const TITLE_MAX = 140;
const DESCRIPTION_MAX = 5000;
const COLOR_MAX = 40;
const CYLINDERS_MAX = 10;
const REGIONAL_MAX = 30;
const BODY_CONDITION_MAX = 30;

const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  forbidUnknownValues: true,
});

type Metatype = new () => object;

async function transform<T extends object>(
  metatype: Metatype,
  body: Record<string, unknown>,
): Promise<T> {
  return (await pipe.transform(body, { type: 'body', metatype })) as T;
}

/** Returns the DTO messages, or an empty list when the body is accepted. */
async function rejections(
  metatype: Metatype,
  body: Record<string, unknown>,
): Promise<string[]> {
  try {
    await transform(metatype, body);
    return [];
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    const response = error.getResponse() as { message?: string | string[] };
    const message = response.message;
    if (Array.isArray(message)) return message;
    return message ? [message] : [];
  }
}

function draftBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slug: 'code-point-boundary',
    title: 'پژو 206 مدل 1402',
    description: 'خودرو در حد نو، بدون رنگ‌شدگی.',
    condition: 'USED',
    categoryId: UUID,
    makeId: UUID,
    modelId: UUID,
    year: 1402,
    cylinders: '۴',
    regional: 'خلیجی (GCC)',
    bodyCondition: 'سالم و بدون رنگ',
    ...overrides,
  };
}

/** ASCII, Persian and supplementary-plane (emoji) text at the same limit. */
const VARIANTS: ReadonlyArray<readonly [string, (size: number) => string]> = [
  ['ASCII', (size) => 'a'.repeat(size)],
  ['Persian', (size) => 'خ'.repeat(size)],
  ['emoji', (size) => '🚗'.repeat(size)],
];

describe('CreateListingDraftDto — code-point length limits', () => {
  it('accepts UTF-16 length above the limit when code points fit (title)', async () => {
    const title = '🚗'.repeat(TITLE_MAX);
    // 280 UTF-16 units would fail a @MaxLength(140); 140 code points must pass.
    expect(title.length).toBeGreaterThan(TITLE_MAX);

    const accepted = await transform<CreateListingDraftDto>(
      CreateListingDraftDto,
      draftBody({ title }),
    );

    expect(accepted.title).toBe(title);
    expect(Array.from(accepted.title)).toHaveLength(TITLE_MAX);
  });

  it.each(VARIANTS)('title boundary is exact for %s text', async (_label, make) => {
    expect(await rejections(CreateListingDraftDto, draftBody({ title: make(TITLE_MAX) }))).toEqual(
      [],
    );

    expect(
      await rejections(CreateListingDraftDto, draftBody({ title: make(TITLE_MAX + 1) })),
    ).toContain(`title must be at most ${TITLE_MAX} characters`);
  });

  it.each(VARIANTS)('description boundary is exact for %s text', async (_label, make) => {
    expect(
      await rejections(
        CreateListingDraftDto,
        draftBody({ description: make(DESCRIPTION_MAX) }),
      ),
    ).toEqual([]);

    expect(
      await rejections(
        CreateListingDraftDto,
        draftBody({ description: make(DESCRIPTION_MAX + 1) }),
      ),
    ).toContain(`description must be at most ${DESCRIPTION_MAX} characters`);
  });

  it.each(VARIANTS)('colour boundary is exact for %s text', async (_label, make) => {
    expect(await rejections(CreateListingDraftDto, draftBody({ color: make(COLOR_MAX) }))).toEqual(
      [],
    );

    expect(
      await rejections(CreateListingDraftDto, draftBody({ color: make(COLOR_MAX + 1) })),
    ).toContain(`color must be at most ${COLOR_MAX} characters`);
  });

  it('does not normalize or truncate accepted text, and trims only vehicle fields', async () => {
    const title = `پژو ۲۰۶ 🚗 ${'خ'.repeat(120)}`;
    const description = `خودرو\u200Cی تمیز 🚗 ${'م'.repeat(4000)}`;
    const color = `سفید مرواریدی 🚗 ${'ر'.repeat(20)}`;

    const accepted = await transform<CreateListingDraftDto>(
      CreateListingDraftDto,
      draftBody({
        title,
        description,
        color,
        cylinders: '  ۱۲  ',
        regional: '  خلیجی (GCC)  ',
        bodyCondition: '  سالم و بدون رنگ  ',
      }),
    );

    expect(accepted.title).toBe(title);
    expect(accepted.description).toBe(description);
    expect(accepted.color).toBe(color);
    expect(accepted.cylinders).toBe('۱۲');
    expect(accepted.regional).toBe('خلیجی (GCC)');
    expect(accepted.bodyCondition).toBe('سالم و بدون رنگ');
  });

  it('requires all three vehicle fields on create and rejects null, blank, non-string and over-limit values', async () => {
    for (const field of ['cylinders', 'regional', 'bodyCondition'] as const) {
      const missing = draftBody();
      delete missing[field];
      expect(await rejections(CreateListingDraftDto, missing)).toContain(
        `${field} must be a string`,
      );
      expect(await rejections(CreateListingDraftDto, draftBody({ [field]: null }))).toEqual(
        expect.arrayContaining([`${field} must be a string`]),
      );
      expect(await rejections(CreateListingDraftDto, draftBody({ [field]: '   ' }))).toContain(
        `${field} is required`,
      );
      expect(await rejections(CreateListingDraftDto, draftBody({ [field]: 4 }))).toContain(
        `${field} must be a string`,
      );
    }

    expect(
      await rejections(CreateListingDraftDto, draftBody({ cylinders: '🚗'.repeat(CYLINDERS_MAX + 1) })),
    ).toContain(`cylinders must be at most ${CYLINDERS_MAX} characters`);
    expect(
      await rejections(CreateListingDraftDto, draftBody({ regional: 'خ'.repeat(REGIONAL_MAX + 1) })),
    ).toContain(`regional must be at most ${REGIONAL_MAX} characters`);
    expect(
      await rejections(
        CreateListingDraftDto,
        draftBody({ bodyCondition: 'ب'.repeat(BODY_CONDITION_MAX + 1) }),
      ),
    ).toContain(`bodyCondition must be at most ${BODY_CONDITION_MAX} characters`);

    // Exact code-point boundaries accept Persian digits, custom text and emoji, and `—` stays a value.
    const accepted = await transform<CreateListingDraftDto>(
      CreateListingDraftDto,
      draftBody({
        cylinders: '🚗'.repeat(CYLINDERS_MAX),
        regional: 'خ'.repeat(REGIONAL_MAX),
        bodyCondition: '—',
      }),
    );
    expect(accepted.cylinders).toBe('🚗'.repeat(CYLINDERS_MAX));
    expect(accepted.regional).toBe('خ'.repeat(REGIONAL_MAX));
    expect(accepted.bodyCondition).toBe('—');
  });

  it('still rejects a non-string and an empty title', async () => {
    expect(await rejections(CreateListingDraftDto, draftBody({ title: 12345 }))).toContain(
      'title must be a string',
    );
    expect(await rejections(CreateListingDraftDto, draftBody({ title: '' }))).toContain(
      'title is required',
    );
  });
});

describe('UpdateListingContentDto — code-point length limits', () => {
  it.each(VARIANTS)('title boundary is exact for %s text', async (_label, make) => {
    expect(await rejections(UpdateListingContentDto, { title: make(TITLE_MAX) })).toEqual([]);
    expect(await rejections(UpdateListingContentDto, { title: make(TITLE_MAX + 1) })).toContain(
      `title must be at most ${TITLE_MAX} characters`,
    );
  });

  it.each(VARIANTS)('description boundary is exact for %s text', async (_label, make) => {
    expect(
      await rejections(UpdateListingContentDto, { description: make(DESCRIPTION_MAX) }),
    ).toEqual([]);
    expect(
      await rejections(UpdateListingContentDto, { description: make(DESCRIPTION_MAX + 1) }),
    ).toContain(`description must be at most ${DESCRIPTION_MAX} characters`);
  });

  it.each(VARIANTS)('colour boundary is exact for %s text', async (_label, make) => {
    expect(await rejections(UpdateListingContentDto, { color: make(COLOR_MAX) })).toEqual([]);
    expect(await rejections(UpdateListingContentDto, { color: make(COLOR_MAX + 1) })).toContain(
      `color must be at most ${COLOR_MAX} characters`,
    );
  });

  it('keeps null and absent optional text fields untouched', async () => {
    const cleared = await transform<UpdateListingContentDto>(UpdateListingContentDto, {
      color: null,
    });
    expect(cleared.color).toBeNull();
    expect(cleared.title).toBeUndefined();

    expect(await rejections(UpdateListingContentDto, {})).toEqual([]);
  });

  it('accepts partial vehicle-field updates and rejects null, blank, non-string and over-limit values', async () => {
    const partial = await transform<UpdateListingContentDto>(UpdateListingContentDto, {
      cylinders: '  V8  ',
    });
    expect(partial.toInput()).toEqual({ cylinders: 'V8' });
    expect(partial.regional).toBeUndefined();
    expect(partial.bodyCondition).toBeUndefined();

    for (const [field, max] of [
      ['cylinders', CYLINDERS_MAX],
      ['regional', REGIONAL_MAX],
      ['bodyCondition', BODY_CONDITION_MAX],
    ] as const) {
      expect(await rejections(UpdateListingContentDto, { [field]: null })).toContain(
        `${field} must be a string`,
      );
      expect(await rejections(UpdateListingContentDto, { [field]: '  ' })).toContain(
        `${field} must not be empty`,
      );
      expect(await rejections(UpdateListingContentDto, { [field]: 7 })).toContain(
        `${field} must be a string`,
      );
      expect(await rejections(UpdateListingContentDto, { [field]: 'خ'.repeat(max + 1) })).toContain(
        `${field} must be at most ${max} characters`,
      );
      expect(await rejections(UpdateListingContentDto, { [field]: 'خ'.repeat(max) })).toEqual([]);
    }
  });
});
