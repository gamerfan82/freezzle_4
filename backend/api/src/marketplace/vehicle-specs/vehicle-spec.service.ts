import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { findVehicleSpecMapping, type VehicleSpecLookupInput } from './vehicle-spec.mapping';
import {
  getVehicleSpecReferenceRecord,
  type VehicleSpecReferenceRecord,
} from './vehicle-spec.record';
import {
  toVehicleSpecSuggestion,
  type VehicleSpecSuggestionResponse,
} from './vehicle-spec.projection';

const HIDDEN: VehicleSpecSuggestionResponse = Object.freeze({ status: 'hidden' as const });

interface ActiveCategoryRow {
  id: string;
  isActive: boolean;
}

/**
 * Resolves the wizard technical reference suggestion for one exact catalog
 * slug triple.
 *
 * Authorization is enforced by the controller guards before this service runs.
 * This service never writes to the database and never returns source keys,
 * mapping internals or failure details.
 */
@Injectable()
export class VehicleSpecSuggestionService {
  constructor(private readonly prisma: PrismaService) {}

  async suggest(input: VehicleSpecLookupInput): Promise<VehicleSpecSuggestionResponse> {
    const mapping = findVehicleSpecMapping(input);
    if (!mapping || mapping.reviewStatus !== 'approved') {
      return HIDDEN;
    }

    const record = getVehicleSpecReferenceRecord(mapping.sourceKey);
    if (!record) {
      console.error('[vehicleSpecs] Approved mapping points to a missing reference record');
      return HIDDEN;
    }

    const category = await this.findActiveCategory(mapping.categorySlug);
    if (!category) return HIDDEN;

    const taxonomyActive = await this.isActiveTaxonomyForCategory(
      category.id,
      mapping.makeSlug,
      mapping.modelSlug,
    );
    if (!taxonomyActive) return HIDDEN;

    const activeBodyTypeSlug = await this.resolveActiveBodyType(record.bodyType, category.id);

    return toVehicleSpecSuggestion(record, { activeBodyTypeSlug });
  }

  private findActiveCategory(slug: string): Promise<ActiveCategoryRow | null> {
    return this.prisma.vehicleCategory.findUnique({
      where: { slug },
      select: { id: true, isActive: true },
    }).then((category) => (category && category.isActive ? category : null));
  }

  /**
   * Checks the exact make and model slugs. The model must belong to the make
   * and must be applicable to the category: either a global model
   * (`categoryId: null`) or scoped to the requested category.
   */
  private async isActiveTaxonomyForCategory(
    categoryId: string,
    makeSlug: string,
    modelSlug: string,
  ): Promise<boolean> {
    const make = await this.prisma.vehicleMake.findUnique({
      where: { slug: makeSlug },
      select: { id: true, isActive: true },
    });
    if (!make || !make.isActive) return false;

    const model = await this.prisma.vehicleModel.findUnique({
      where: { makeId_slug: { makeId: make.id, slug: modelSlug } },
      select: { isActive: true, categoryId: true },
    });
    if (!model || !model.isActive) return false;

    return model.categoryId === null || model.categoryId === categoryId;
  }

  /**
   * Returns the exact record body-type slug only when an active row with that
   * slug exists and applies to the category (global or category-scoped).
   */
  private async resolveActiveBodyType(
    bodyTypeSlug: string,
    categoryId: string,
  ): Promise<string | null> {
    const bodyType = await this.prisma.vehicleBodyType.findUnique({
      where: { slug: bodyTypeSlug },
      select: { slug: true, isActive: true, categoryId: true },
    });
    if (!bodyType || !bodyType.isActive) return null;
    if (bodyType.categoryId !== null && bodyType.categoryId !== categoryId) return null;

    return bodyType.slug;
  }
}
