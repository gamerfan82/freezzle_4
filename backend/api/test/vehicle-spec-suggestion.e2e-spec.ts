import { RequestMethod, ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AppConfigService } from '../src/config/app-config.service';
import { PrismaService } from '../src/database/prisma.service';
import { VehicleSpecSuggestionService } from '../src/marketplace/vehicle-specs/vehicle-spec.service';
import { MarketplaceFixtures } from './marketplace.fixtures';

/**
 * Authenticated vehicle-spec suggestion (Phase 04.2.4).
 *
 * Runs the real identity stack (register → access token → `JwtAuthGuard` →
 * `RolesGuard`) against the dedicated test database. Fixture rows use the
 * approved catalog slugs and are removed after each test.
 */
describe('Vehicle spec suggestion API (e2e)', () => {
  const PASSWORD = 'Str0ng-Passw0rd!';
  const RUN_ID = randomUUID().slice(0, 8);
  const SUGGESTION_PATH = '/seller/vehicle-spec-suggestion';

  interface Account {
    id: string;
    token: string;
    email: string;
  }

  interface TaxonomyFixture {
    category: { id: string };
    otherCategory: { id: string };
    make: { id: string };
    model: { id: string };
    bodyType: { id: string };
  }

  let app: INestApplication;
  let prisma: PrismaService;
  let base: string;
  let fixtures: MarketplaceFixtures;
  let taxonomy: TaxonomyFixture;
  let user: Account;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const config = app.get(AppConfigService);

    const databaseName = decodeURIComponent(
      new URL(config.databaseUrl).pathname.replace(/^\//, ''),
    );
    if (!databaseName.endsWith('_test')) {
      throw new Error(
        `Vehicle spec e2e must run against a *_test database (got "${databaseName}")`,
      );
    }

    base = `/${config.apiPrefix}`;

    app.setGlobalPrefix(config.apiPrefix, {
      exclude: [{ path: 'health', method: RequestMethod.GET }],
    });
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        forbidUnknownValues: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  async function registerAccount(label: string): Promise<Account> {
    const email = `spec-${RUN_ID}-${label}-${randomUUID().slice(0, 6)}@example.test`;
    const response = await request(app.getHttpServer())
      .post(`${base}/auth/register`)
      .send({ email, password: PASSWORD })
      .expect(201);

    const id = response.body.user.id as string;
    fixtures.userIds.push(id);

    return { id, token: response.body.accessToken as string, email };
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  function suggestionGet(query: Record<string, string> = {}) {
    const params = new URLSearchParams(query);
    const search = params.toString();
    return request(app.getHttpServer()).get(
      `${base}${SUGGESTION_PATH}${search ? `?${search}` : ''}`,
    );
  }

  const validQuery = (): Record<string, string> => ({
    categorySlug: 'passenger-car',
    makeSlug: 'peugeot',
    modelSlug: '2008',
  });

  beforeEach(async () => {
    fixtures = new MarketplaceFixtures(prisma);

    const category = await prisma.vehicleCategory.create({
      data: { slug: 'passenger-car', name: 'سواری' },
      select: { id: true },
    });
    const otherCategory = await prisma.vehicleCategory.create({
      data: { slug: `other-${RUN_ID}`, name: 'Other' },
      select: { id: true },
    });
    const make = await prisma.vehicleMake.create({
      data: { slug: 'peugeot', name: 'پژو' },
      select: { id: true },
    });
    const model = await prisma.vehicleModel.create({
      data: {
        makeId: make.id,
        categoryId: category.id,
        slug: '2008',
        name: '2008',
      },
      select: { id: true },
    });
    const bodyType = await prisma.vehicleBodyType.create({
      data: { slug: 'crossover', name: 'کراس‌اوور' },
      select: { id: true },
    });

    fixtures.categoryIds.push(category.id, otherCategory.id);
    fixtures.makeIds.push(make.id);
    fixtures.modelIds.push(model.id);
    fixtures.bodyTypeIds.push(bodyType.id);

    taxonomy = { category, otherCategory, make, model, bodyType };
    user = await registerAccount('user');
  });

  afterEach(async () => {
    await fixtures.cleanup();
  });

  // -------------------------------------------------------------------------
  // Authorization
  // -------------------------------------------------------------------------

  describe('authorization', () => {
    it('rejects guests with 401 and never invokes projection', async () => {
      const spy = jest.spyOn(app.get(VehicleSpecSuggestionService), 'suggest');

      const response = await suggestionGet(validQuery()).expect(401);
      expect(response.body.statusCode).toBe(401);
      expect(spy).not.toHaveBeenCalled();

      spy.mockRestore();
    });

    it('rejects ADMIN with 403 and never invokes projection', async () => {
      await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
      const spy = jest.spyOn(app.get(VehicleSpecSuggestionService), 'suggest');

      const response = await suggestionGet(validQuery())
        .set(auth(user.token))
        .expect(403);
      expect(response.body.code).toBe('FORBIDDEN');
      expect(spy).not.toHaveBeenCalled();

      spy.mockRestore();
    });

    it('rejects a suspended USER according to existing auth behavior', async () => {
      await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
      const spy = jest.spyOn(app.get(VehicleSpecSuggestionService), 'suggest');

      const response = await suggestionGet(validQuery())
        .set(auth(user.token))
        .expect(401);
      expect(response.body.statusCode).toBe(401);
      expect(spy).not.toHaveBeenCalled();

      spy.mockRestore();
    });

    it('rejects role, user id and year supplied as query parameters', async () => {
      const extras: Record<string, string>[] = [
        { year: '2025' },
        { role: 'ADMIN' },
        { userId: user.id },
      ];
      for (const extra of extras) {
        await suggestionGet({ ...validQuery(), ...extra })
          .set(auth(user.token))
          .expect(400);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Successful lookup
  // -------------------------------------------------------------------------

  describe('lookup', () => {
    it('returns the approved Peugeot 2008 projection to an active USER', async () => {
      const response = await suggestionGet(validQuery())
        .set(auth(user.token))
        .expect(200);

      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body.status).toBe('matched');
      expect(response.body.fill).toEqual({
        fuel: 'بنزین',
        gear: 'اتوماتیک',
        bodyType: 'crossover',
      });
      expect(response.body.informational.map((field: { label: string }) => field.label)).toEqual([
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

      const serialized = JSON.stringify(response.body);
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

    it('returns hidden for unknown slugs and malformed slugs are rejected', async () => {
      const unknown = await suggestionGet({
        categorySlug: 'passenger-car',
        makeSlug: 'peugeot',
        modelSlug: '206',
      })
        .set(auth(user.token))
        .expect(200);
      expect(unknown.body).toEqual({ status: 'hidden' });

      const malformedQueries: Record<string, string>[] = [
        { ...validQuery(), categorySlug: '' },
        { ...validQuery(), makeSlug: 'Peugeot' },
        { ...validQuery(), modelSlug: '2008 ' },
        { categorySlug: 'passenger-car', makeSlug: 'peugeot' },
      ];
      for (const malformed of malformedQueries) {
        await suggestionGet(malformed).set(auth(user.token)).expect(400);
      }
    });

    it('returns hidden when the category, make or model is inactive or mismatched', async () => {
      await prisma.vehicleCategory.update({
        where: { id: taxonomy.category.id },
        data: { isActive: false },
      });
      expect((await suggestionGet(validQuery()).set(auth(user.token)).expect(200)).body).toEqual({
        status: 'hidden',
      });

      await prisma.vehicleCategory.update({
        where: { id: taxonomy.category.id },
        data: { isActive: true },
      });
      await prisma.vehicleMake.update({
        where: { id: taxonomy.make.id },
        data: { isActive: false },
      });
      expect((await suggestionGet(validQuery()).set(auth(user.token)).expect(200)).body).toEqual({
        status: 'hidden',
      });

      await prisma.vehicleMake.update({
        where: { id: taxonomy.make.id },
        data: { isActive: true },
      });
      await prisma.vehicleModel.update({
        where: { id: taxonomy.model.id },
        data: { isActive: false },
      });
      expect((await suggestionGet(validQuery()).set(auth(user.token)).expect(200)).body).toEqual({
        status: 'hidden',
      });

      await prisma.vehicleModel.update({
        where: { id: taxonomy.model.id },
        data: { isActive: true, categoryId: taxonomy.otherCategory.id },
      });
      expect((await suggestionGet(validQuery()).set(auth(user.token)).expect(200)).body).toEqual({
        status: 'hidden',
      });
    });

    it('omits only bodyType when the exact active body type is unavailable', async () => {
      await prisma.vehicleBodyType.update({
        where: { id: taxonomy.bodyType.id },
        data: { isActive: false },
      });
      const inactive = await suggestionGet(validQuery()).set(auth(user.token)).expect(200);
      expect(inactive.body.status).toBe('matched');
      expect(inactive.body.fill).toEqual({ fuel: 'بنزین', gear: 'اتوماتیک' });
      expect(inactive.body.informational.length).toBeGreaterThan(0);

      await prisma.vehicleBodyType.update({
        where: { id: taxonomy.bodyType.id },
        data: { isActive: true, categoryId: taxonomy.otherCategory.id },
      });
      const otherCategory = await suggestionGet(validQuery()).set(auth(user.token)).expect(200);
      expect(otherCategory.body.status).toBe('matched');
      expect(otherCategory.body.fill).toEqual({ fuel: 'بنزین', gear: 'اتوماتیک' });

      await prisma.vehicleBodyType.delete({ where: { id: taxonomy.bodyType.id } });
      const missing = await suggestionGet(validQuery()).set(auth(user.token)).expect(200);
      expect(missing.body.fill).toEqual({ fuel: 'بنزین', gear: 'اتوماتیک' });
    });
  });
});
