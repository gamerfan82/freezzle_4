import { ServiceUnavailableException } from '@nestjs/common';

import type { PrismaService } from '../../database/prisma.service';
import { toVehicleSpecSuggestion } from './vehicle-spec.projection';
import type { VehicleSpecReferenceRecord } from './vehicle-spec.record';
import { VehicleSpecSuggestionService } from './vehicle-spec.service';

const INPUT_2008 = {
  categorySlug: 'passenger-car',
  makeSlug: 'peugeot',
  modelSlug: '2008',
};

const HIDDEN = { status: 'hidden' };

function record(overrides: Partial<VehicleSpecReferenceRecord> = {}): VehicleSpecReferenceRecord {
  return {
    engine: '',
    cylinders: '',
    hp: '',
    torque: '',
    fuel: '',
    gear: '',
    drive: '',
    doors: '',
    seating: '',
    bodyType: '',
    trims: [],
    ...overrides,
  };
}

interface PrismaMock {
  vehicleCategory: { findUnique: jest.Mock };
  vehicleMake: { findUnique: jest.Mock };
  vehicleModel: { findUnique: jest.Mock };
  vehicleBodyType: { findUnique: jest.Mock };
}

function setup() {
  const prisma: PrismaMock = {
    vehicleCategory: { findUnique: jest.fn() },
    vehicleMake: { findUnique: jest.fn() },
    vehicleModel: { findUnique: jest.fn() },
    vehicleBodyType: { findUnique: jest.fn() },
  };
  const service = new VehicleSpecSuggestionService(prisma as unknown as PrismaService);
  return { prisma, service };
}

function allowActiveTaxonomy(prisma: PrismaMock): void {
  prisma.vehicleCategory.findUnique.mockResolvedValue({ id: 'cat-1', isActive: true });
  prisma.vehicleMake.findUnique.mockResolvedValue({ id: 'make-1', isActive: true });
  prisma.vehicleModel.findUnique.mockResolvedValue({ isActive: true, categoryId: null });
  prisma.vehicleBodyType.findUnique.mockResolvedValue({
    slug: 'crossover',
    isActive: true,
    categoryId: null,
  });
}

describe('VehicleSpecSuggestionService', () => {
  it('returns the exact approved projection for the active Peugeot 2008 mapping', async () => {
    const { prisma, service } = setup();
    allowActiveTaxonomy(prisma);

    const result = await service.suggest(INPUT_2008);

    expect(result.status).toBe('matched');
    if (result.status !== 'matched') return;
    expect(result.fill).toEqual({ fuel: 'بنزین', gear: 'اتوماتیک', bodyType: 'crossover' });
    expect(result.informational.map((field) => field.label)).toEqual([
      'موتور',
      'تعداد سیلندر',
      'قدرت موتور',
      'گشتاور',
      'سیستم رانش',
      'تعداد درب',
      'ظرفیت سرنشین',
      'تریم‌ها',
      'ابعاد',
      'فاصله محوری',
      'وزن',
      'حجم صندوق',
      'مصرف ترکیبی',
    ]);
    const serialized = JSON.stringify(result);
    for (const forbidden of [
      'پژو|۲۰۰۸',
      'sourceKey',
      'reviewStatus',
      'mapping',
      'variant',
      'generation',
      'yearFrom',
      'yearTo',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('returns hidden for unknown or altered slugs without touching the database', async () => {
    const { prisma, service } = setup();

    for (const input of [
      { ...INPUT_2008, categorySlug: 'truck' },
      { ...INPUT_2008, makeSlug: 'Peugeot' },
      { ...INPUT_2008, modelSlug: '206' },
      { ...INPUT_2008, modelSlug: '2008 ' },
      { ...INPUT_2008, modelSlug: 'peugeot-2008' },
    ]) {
      expect(await service.suggest(input)).toEqual(HIDDEN);
    }

    expect(prisma.vehicleCategory.findUnique).not.toHaveBeenCalled();
    expect(prisma.vehicleMake.findUnique).not.toHaveBeenCalled();
    expect(prisma.vehicleModel.findUnique).not.toHaveBeenCalled();
    expect(prisma.vehicleBodyType.findUnique).not.toHaveBeenCalled();
  });

  it('returns hidden when the category is missing or inactive', async () => {
    const missing = setup();
    missing.prisma.vehicleCategory.findUnique.mockResolvedValue(null);
    expect(await missing.service.suggest(INPUT_2008)).toEqual(HIDDEN);

    const inactive = setup();
    allowActiveTaxonomy(inactive.prisma);
    inactive.prisma.vehicleCategory.findUnique.mockResolvedValue({
      id: 'cat-1',
      isActive: false,
    });
    expect(await inactive.service.suggest(INPUT_2008)).toEqual(HIDDEN);
    expect(inactive.prisma.vehicleMake.findUnique).not.toHaveBeenCalled();
  });

  it('returns hidden when the make is missing or inactive', async () => {
    const missing = setup();
    allowActiveTaxonomy(missing.prisma);
    missing.prisma.vehicleMake.findUnique.mockResolvedValue(null);
    expect(await missing.service.suggest(INPUT_2008)).toEqual(HIDDEN);

    const inactive = setup();
    allowActiveTaxonomy(inactive.prisma);
    inactive.prisma.vehicleMake.findUnique.mockResolvedValue({ id: 'make-1', isActive: false });
    expect(await inactive.service.suggest(INPUT_2008)).toEqual(HIDDEN);
    expect(inactive.prisma.vehicleModel.findUnique).not.toHaveBeenCalled();
  });

  it('returns hidden when the model is missing, inactive or scoped to another category', async () => {
    const missing = setup();
    allowActiveTaxonomy(missing.prisma);
    missing.prisma.vehicleModel.findUnique.mockResolvedValue(null);
    expect(await missing.service.suggest(INPUT_2008)).toEqual(HIDDEN);

    const inactive = setup();
    allowActiveTaxonomy(inactive.prisma);
    inactive.prisma.vehicleModel.findUnique.mockResolvedValue({
      isActive: false,
      categoryId: null,
    });
    expect(await inactive.service.suggest(INPUT_2008)).toEqual(HIDDEN);

    const otherCategory = setup();
    allowActiveTaxonomy(otherCategory.prisma);
    otherCategory.prisma.vehicleModel.findUnique.mockResolvedValue({
      isActive: true,
      categoryId: 'other-category',
    });
    expect(await otherCategory.service.suggest(INPUT_2008)).toEqual(HIDDEN);
    expect(otherCategory.prisma.vehicleBodyType.findUnique).not.toHaveBeenCalled();
  });

  it('allows a model scoped to the requested category', async () => {
    const { prisma, service } = setup();
    allowActiveTaxonomy(prisma);
    prisma.vehicleModel.findUnique.mockResolvedValue({ isActive: true, categoryId: 'cat-1' });

    const result = await service.suggest(INPUT_2008);
    expect(result.status).toBe('matched');
  });

  it('omits only bodyType when the exact active body type is unavailable', async () => {
    for (const unavailable of [
      null,
      { slug: 'crossover', isActive: false, categoryId: null },
      { slug: 'crossover', isActive: true, categoryId: 'other-category' },
      { slug: 'suv', isActive: true, categoryId: null },
    ]) {
      const { prisma, service } = setup();
      allowActiveTaxonomy(prisma);
      prisma.vehicleBodyType.findUnique.mockResolvedValue(unavailable);

      const result = await service.suggest(INPUT_2008);
      expect(result.status).toBe('matched');
      if (result.status !== 'matched') continue;
      expect(result.fill).toEqual({ fuel: 'بنزین', gear: 'اتوماتیک' });
      expect(result.informational.length).toBeGreaterThan(0);
    }
  });

  it('allows a body type scoped to the requested category', async () => {
    const { prisma, service } = setup();
    allowActiveTaxonomy(prisma);
    prisma.vehicleBodyType.findUnique.mockResolvedValue({
      slug: 'crossover',
      isActive: true,
      categoryId: 'cat-1',
    });

    const result = await service.suggest(INPUT_2008);
    expect(result.status).toBe('matched');
    if (result.status !== 'matched') return;
    expect(result.fill.bodyType).toBe('crossover');
  });

  it('passes database failures through as errors without leaking details', async () => {
    const { prisma, service } = setup();
    allowActiveTaxonomy(prisma);
    prisma.vehicleCategory.findUnique.mockRejectedValue(
      new ServiceUnavailableException('internal database host'),
    );

    await expect(service.suggest(INPUT_2008)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('toVehicleSpecSuggestion', () => {
  it('omits unsupported fuel, gear and body-type values', () => {
    const result = toVehicleSpecSuggestion(
      record({
        engine: '۱.۲ لیتر توربو',
        fuel: 'هیبرید پلاگین',
        gear: 'CVT',
        bodyType: 'pickup',
      }),
      { activeBodyTypeSlug: 'pickup' },
    );
    expect(result.status).toBe('matched');
    if (result.status !== 'matched') return;
    expect(result.fill).toEqual({});
    expect(result.informational).toEqual([{ label: 'موتور', value: '۱.۲ لیتر توربو' }]);
  });

  it('never converts whitespace or near values', () => {
    const result = toVehicleSpecSuggestion(
      record({
        engine: '۲.۰',
        fuel: ' بنزین ',
        gear: ' اتوماتیک',
        bodyType: ' crossover ',
      }),
      { activeBodyTypeSlug: ' crossover ' },
    );
    expect(result.status).toBe('matched');
    if (result.status !== 'matched') return;
    expect(result.fill).toEqual({});
    expect(result.informational).toEqual([{ label: 'موتور', value: '۲.۰' }]);
  });

  it('omits missing and placeholder values and hides an empty record', () => {
    expect(toVehicleSpecSuggestion(record(), { activeBodyTypeSlug: null })).toEqual(HIDDEN);

    const placeholder = toVehicleSpecSuggestion(
      record({ engine: '—', cylinders: '-', hp: ' ', trunk: '–', trims: ['', '—'], drive: 'جلو' }),
      { activeBodyTypeSlug: null },
    );
    expect(placeholder).toEqual({
      status: 'matched',
      fill: {},
      informational: [{ label: 'سیستم رانش', value: 'جلو' }],
    });
  });
});
