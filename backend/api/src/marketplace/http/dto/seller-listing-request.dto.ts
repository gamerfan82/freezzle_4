import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Currency, FuelType, ListingCondition, Transmission } from '@prisma/client';

import type {
  CreateListingInput,
  UpdateCommercialInput,
  UpdateContentInput,
} from '../../listings/listing.service';
import { MaxCodePoints } from '../../../common/validation/max-code-points.decorator';
import { ListingInputError } from '../../marketplace.errors';
import { parseAtomicAmount } from '../../money/money';
import {
  LISTING_BODY_CONDITION_MAX_LENGTH,
  LISTING_COLOR_MAX_LENGTH,
  LISTING_CYLINDERS_MAX_LENGTH,
  LISTING_REGIONAL_MAX_LENGTH,
  LISTING_SLUG_MAX_LENGTH,
} from '../../listings/listing.constants';
import {
  DEFAULT_SELLER_PAGE_SIZE,
  MAX_SELLER_PAGE_SIZE,
  SELLER_STATUS_FILTERS,
  type SellerStatusFilter,
} from '../../listings/seller-listing-query.service';
import { LISTING_TITLE_MAX_CODE_POINTS } from '../../search/persian-normalizer';
import { parseStrictInteger } from './query-transforms';

/** Longest description the API accepts (the column itself is unbounded `text`). */
export const LISTING_DESCRIPTION_MAX_LENGTH = 5000;

/** `int4` upper bound, which is what `mileageKm` is stored in. */
const INT4_MAX = 2_147_483_647;
export const CUSTOM_MAKE_NAME_MAX_CODE_POINTS = 80;
export const CUSTOM_MODEL_NAME_MAX_CODE_POINTS = 100;

/** Explicit optional technical fields; unknown nested keys are rejected upstream. */
export class ListingTechnicalSpecsDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) engine?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) cylinders?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) hp?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) torque?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) fuelType?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) transmission?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) drive?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) doors?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) seating?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) bodyType?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) trim?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) variant?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) dimensions?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) wheelbase?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) weight?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) trunkCapacity?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) fuelConsumption?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxCodePoints(80) generation?: string;

  @ApiPropertyOptional({ type: [String], maxItems: 30 })
  @IsOptional()
  @IsArray({ message: 'technicalSpecs.features must be an array' })
  @ArrayMaxSize(30, { message: 'technicalSpecs.features may have at most 30 items' })
  @IsString({ each: true, message: 'technicalSpecs.features items must be strings' })
  @MaxLength(80, { each: true, message: 'technicalSpecs.features items must be at most 80 characters' })
  features?: string[];
}

/**
 * Price as an integer number of atomic units plus its currency.
 *
 * The pair is always both-or-neither: the DTO cannot express "amount without
 * currency" (both fields are required inside `price`), and the service plus the
 * database CHECK reject any inconsistency. The server never defaults a currency
 * and never converts amounts.
 */
export class ListingPriceInputDto {
  @ApiProperty({
    type: String,
    example: '12500000',
    description:
      'INTEGER number of atomic units as a decimal string (IRR/TOMAN: whole units, ' +
      'USD/AED: cents/fils). No separators, decimals, signs or exponents.',
  })
  @IsString({ message: 'price.amount must be a decimal string' })
  @Matches(/^(0|[1-9]\d*)$/, {
    message: 'price.amount must be a whole number of atomic units as a decimal string',
  })
  @MaxLength(16, { message: 'price.amount is out of range' })
  amount!: string;

  @ApiProperty({ enum: Currency, example: Currency.TOMAN })
  @IsEnum(Currency, { message: 'price.currency must be one of IRR, TOMAN, USD, AED' })
  currency!: Currency;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean({ message: 'price.negotiable must be true or false' })
  negotiable?: boolean;
}

class ListingSpecFieldsDto {
  @ApiProperty({ enum: ListingCondition })
  @IsEnum(ListingCondition, { message: 'condition must be NEW or USED' })
  condition!: ListingCondition;

  @ApiProperty({ type: 'integer', minimum: 1300, maximum: 2100, example: 1402 })
  @IsInt({ message: 'year must be an integer' })
  @Min(1300, { message: 'year must be at least 1300' })
  @Max(2100, { message: 'year must be at most 2100' })
  year!: number;
}

/** Body of `POST /seller/listings`. `sellerId` is never accepted. */
export class CreateListingDraftDto extends ListingSpecFieldsDto {
  @ApiProperty({
    example: 'peugeot-206-1402',
    description: 'Unique URL slug: lowercase letters, digits and single hyphens.',
  })
  @IsString({ message: 'slug must be a string' })
  @MinLength(1, { message: 'slug is required' })
  @MaxLength(LISTING_SLUG_MAX_LENGTH, {
    message: `slug must be at most ${LISTING_SLUG_MAX_LENGTH} characters`,
  })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug may only contain lowercase letters, digits and single hyphens',
  })
  slug!: string;

  @ApiProperty({ example: 'پژو 206 مدل 1402' })
  @IsString({ message: 'title must be a string' })
  @MinLength(1, { message: 'title is required' })
  @MaxCodePoints(LISTING_TITLE_MAX_CODE_POINTS, {
    message: `title must be at most ${LISTING_TITLE_MAX_CODE_POINTS} characters`,
  })
  title!: string;

  @ApiProperty({ example: 'خودرو در حد نو، بدون رنگ‌شدگی.' })
  @IsString({ message: 'description must be a string' })
  @MinLength(1, { message: 'description is required' })
  @MaxCodePoints(LISTING_DESCRIPTION_MAX_LENGTH, {
    message: `description must be at most ${LISTING_DESCRIPTION_MAX_LENGTH} characters`,
  })
  description!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'categoryId must be a UUID' })
  categoryId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'typeId must be a UUID' })
  typeId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Catalog make; omit for a custom make name' })
  @IsOptional()
  @IsUUID('all', { message: 'makeId must be a UUID' })
  makeId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Catalog model; omit for a custom model name' })
  @IsOptional()
  @IsUUID('all', { message: 'modelId must be a UUID' })
  modelId?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 80, example: 'تسلا' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'customMakeName must be a string' })
  @MinLength(1, { message: 'customMakeName must not be empty' })
  @MaxCodePoints(CUSTOM_MAKE_NAME_MAX_CODE_POINTS, { message: 'customMakeName must be at most 80 characters' })
  customMakeName?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 100, example: 'Model Y' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'customModelName must be a string' })
  @MinLength(1, { message: 'customModelName must not be empty' })
  @MaxCodePoints(CUSTOM_MODEL_NAME_MAX_CODE_POINTS, { message: 'customModelName must be at most 100 characters' })
  customModelName?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'bodyTypeId must be a UUID' })
  bodyTypeId?: string | null;

  @ApiPropertyOptional({ type: 'integer', minimum: 0, nullable: true, example: 40000 })
  @IsOptional()
  @IsInt({ message: 'mileageKm must be an integer' })
  @Min(0, { message: 'mileageKm must not be negative' })
  @Max(INT4_MAX, { message: 'mileageKm is out of range' })
  mileageKm?: number | null;

  @ApiPropertyOptional({ enum: Transmission, nullable: true })
  @IsOptional()
  @IsEnum(Transmission, { message: 'transmission must be MANUAL or AUTOMATIC' })
  transmission?: Transmission | null;

  @ApiPropertyOptional({ enum: FuelType, nullable: true })
  @IsOptional()
  @IsEnum(FuelType, { message: 'fuelType is not supported' })
  fuelType?: FuelType | null;

  @ApiPropertyOptional({ nullable: true, example: 'سفید' })
  @IsOptional()
  @IsString({ message: 'color must be a string' })
  @MaxCodePoints(LISTING_COLOR_MAX_LENGTH, { message: 'color must be at most 40 characters' })
  color?: string | null;

  @ApiProperty({
    example: '۴',
    description: 'Required. Cylinder count as supplied (Persian digits and custom text preserved).',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'cylinders must be a string' })
  @MinLength(1, { message: 'cylinders is required' })
  @MaxCodePoints(LISTING_CYLINDERS_MAX_LENGTH, {
    message: `cylinders must be at most ${LISTING_CYLINDERS_MAX_LENGTH} characters`,
  })
  cylinders!: string;

  @ApiProperty({
    example: 'خلیجی (GCC)',
    description: 'Required. Regional specification as supplied, preserved exactly after trimming.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'regional must be a string' })
  @MinLength(1, { message: 'regional is required' })
  @MaxCodePoints(LISTING_REGIONAL_MAX_LENGTH, {
    message: `regional must be at most ${LISTING_REGIONAL_MAX_LENGTH} characters`,
  })
  regional!: string;

  @ApiProperty({
    example: 'سالم و بدون رنگ',
    description: 'Required. Body condition as supplied, preserved exactly after trimming.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'bodyCondition must be a string' })
  @MinLength(1, { message: 'bodyCondition is required' })
  @MaxCodePoints(LISTING_BODY_CONDITION_MAX_LENGTH, {
    message: `bodyCondition must be at most ${LISTING_BODY_CONDITION_MAX_LENGTH} characters`,
  })
  bodyCondition!: string;

  @ApiPropertyOptional({
    type: ListingPriceInputDto,
    description: 'Omit it entirely for a listing without a price (no default currency).',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ListingPriceInputDto)
  price?: ListingPriceInputDto;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional city reference (no default)' })
  @IsOptional()
  @IsUUID('all', { message: 'cityId must be a UUID' })
  cityId?: string | null;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', { message: 'freeZoneId must be a UUID' })
  freeZoneId?: string | null;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Attribute bag keyed by definition key; validated against the taxonomy catalog.',
  })
  @IsOptional()
  @IsObject({ message: 'attributes must be an object' })
  attributes?: Record<string, unknown>;

  @ApiPropertyOptional({ type: ListingTechnicalSpecsDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ListingTechnicalSpecsDto)
  technicalSpecs?: ListingTechnicalSpecsDto | null;

  /**
   * Builds the domain input. The seller comes from the access token, and every
   * review/status/audit column is left out by construction: the DTO has no
   * property for it and unknown properties are rejected upstream.
   */
  toInput(sellerId: string): CreateListingInput {
    const price = this.price;
    const amount = price ? parseAtomicAmount(price.amount) : null;
    const currency = price ? price.currency : null;

    if ((amount === null) !== (currency === null)) {
      throw new ListingInputError(
        'PRICE_CURRENCY_REQUIRED',
        'A price and its currency must be provided together',
      );
    }

    return {
      sellerId,
      slug: this.slug,
      title: this.title,
      description: this.description,
      condition: this.condition,
      categoryId: this.categoryId,
      typeId: this.typeId ?? null,
      makeId: this.makeId ?? null,
      modelId: this.modelId ?? null,
      customMakeName: this.customMakeName ?? null,
      customModelName: this.customModelName ?? null,
      bodyTypeId: this.bodyTypeId ?? null,
      year: this.year,
      mileageKm: this.mileageKm ?? null,
      transmission: this.transmission ?? null,
      fuelType: this.fuelType ?? null,
      color: this.color ?? null,
      cylinders: this.cylinders,
      regional: this.regional,
      bodyCondition: this.bodyCondition,
      priceAtomicUnits: amount,
      priceCurrency: currency,
      priceNegotiable: price?.negotiable ?? false,
      cityId: this.cityId ?? null,
      freeZoneId: this.freeZoneId ?? null,
      attributes: this.attributes ?? {},
      technicalSpecs: (this.technicalSpecs ?? null) as CreateListingInput['technicalSpecs'],
    };
  }
}

/** Body of `PATCH /seller/listings/:id/content` — every field is optional. */
export class UpdateListingContentDto {
  @ApiPropertyOptional({ example: 'پژو 206 مدل 1402' })
  @IsOptional()
  @IsString({ message: 'title must be a string' })
  @MinLength(1, { message: 'title must not be empty' })
  @MaxCodePoints(LISTING_TITLE_MAX_CODE_POINTS, {
    message: `title must be at most ${LISTING_TITLE_MAX_CODE_POINTS} characters`,
  })
  title?: string;

  @ApiPropertyOptional({ example: 'توضیحات تازه' })
  @IsOptional()
  @IsString({ message: 'description must be a string' })
  @MinLength(1, { message: 'description must not be empty' })
  @MaxCodePoints(LISTING_DESCRIPTION_MAX_LENGTH, {
    message: `description must be at most ${LISTING_DESCRIPTION_MAX_LENGTH} characters`,
  })
  description?: string;

  @ApiPropertyOptional({ enum: ListingCondition })
  @IsOptional()
  @IsEnum(ListingCondition, { message: 'condition must be NEW or USED' })
  condition?: ListingCondition;

  @ApiPropertyOptional({ type: 'integer', minimum: 1300, maximum: 2100 })
  @IsOptional()
  @IsInt({ message: 'year must be an integer' })
  @Min(1300, { message: 'year must be at least 1300' })
  @Max(2100, { message: 'year must be at most 2100' })
  year?: number;

  @ApiPropertyOptional({ enum: Transmission, nullable: true })
  @IsOptional()
  @IsEnum(Transmission, { message: 'transmission must be MANUAL or AUTOMATIC' })
  transmission?: Transmission | null;

  @ApiPropertyOptional({ enum: FuelType, nullable: true })
  @IsOptional()
  @IsEnum(FuelType, { message: 'fuelType is not supported' })
  fuelType?: FuelType | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString({ message: 'color must be a string' })
  @MaxCodePoints(LISTING_COLOR_MAX_LENGTH, { message: 'color must be at most 40 characters' })
  color?: string | null;

  @ApiPropertyOptional({
    description: 'Omit to keep unchanged. Supplied values must be non-blank strings.',
  })
  @ValidateIf((_object: UpdateListingContentDto, value: unknown) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'cylinders must be a string' })
  @MinLength(1, { message: 'cylinders must not be empty' })
  @MaxCodePoints(LISTING_CYLINDERS_MAX_LENGTH, {
    message: `cylinders must be at most ${LISTING_CYLINDERS_MAX_LENGTH} characters`,
  })
  cylinders?: string;

  @ApiPropertyOptional({
    description: 'Omit to keep unchanged. Supplied values must be non-blank strings.',
  })
  @ValidateIf((_object: UpdateListingContentDto, value: unknown) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'regional must be a string' })
  @MinLength(1, { message: 'regional must not be empty' })
  @MaxCodePoints(LISTING_REGIONAL_MAX_LENGTH, {
    message: `regional must be at most ${LISTING_REGIONAL_MAX_LENGTH} characters`,
  })
  regional?: string;

  @ApiPropertyOptional({
    description: 'Omit to keep unchanged. Supplied values must be non-blank strings.',
  })
  @ValidateIf((_object: UpdateListingContentDto, value: unknown) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'bodyCondition must be a string' })
  @MinLength(1, { message: 'bodyCondition must not be empty' })
  @MaxCodePoints(LISTING_BODY_CONDITION_MAX_LENGTH, {
    message: `bodyCondition must be at most ${LISTING_BODY_CONDITION_MAX_LENGTH} characters`,
  })
  bodyCondition?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', { message: 'categoryId must be a UUID' })
  categoryId?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'typeId must be a UUID' })
  typeId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'makeId must be a UUID' })
  makeId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'modelId must be a UUID' })
  modelId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'customMakeName must be a string' })
  @MinLength(1, { message: 'customMakeName must not be empty' })
  @MaxCodePoints(CUSTOM_MAKE_NAME_MAX_CODE_POINTS, { message: 'customMakeName must be at most 80 characters' })
  customMakeName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'customModelName must be a string' })
  @MinLength(1, { message: 'customModelName must not be empty' })
  @MaxCodePoints(CUSTOM_MODEL_NAME_MAX_CODE_POINTS, { message: 'customModelName must be at most 100 characters' })
  customModelName?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', { message: 'bodyTypeId must be a UUID' })
  bodyTypeId?: string | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject({ message: 'attributes must be an object' })
  attributes?: Record<string, unknown>;

  @ApiPropertyOptional({ type: ListingTechnicalSpecsDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ListingTechnicalSpecsDto)
  technicalSpecs?: ListingTechnicalSpecsDto | null;

  toInput(): UpdateContentInput {
    const input: UpdateContentInput = {};

    // Only present keys are forwarded, so `null` clears an optional field while
    // an absent field is left untouched by the service.
    if (this.title !== undefined) input.title = this.title;
    if (this.description !== undefined) input.description = this.description;
    if (this.condition !== undefined) input.condition = this.condition;
    if (this.year !== undefined) input.year = this.year;
    if (this.transmission !== undefined) input.transmission = this.transmission;
    if (this.fuelType !== undefined) input.fuelType = this.fuelType;
    if (this.color !== undefined) input.color = this.color;
    if (this.cylinders !== undefined) input.cylinders = this.cylinders;
    if (this.regional !== undefined) input.regional = this.regional;
    if (this.bodyCondition !== undefined) input.bodyCondition = this.bodyCondition;
    if (this.categoryId !== undefined) input.categoryId = this.categoryId;
    if (this.typeId !== undefined) input.typeId = this.typeId;
    if (this.makeId !== undefined) input.makeId = this.makeId;
    if (this.modelId !== undefined) input.modelId = this.modelId;
    if (this.customMakeName !== undefined) input.customMakeName = this.customMakeName;
    if (this.customModelName !== undefined) input.customModelName = this.customModelName;
    if (this.bodyTypeId !== undefined) input.bodyTypeId = this.bodyTypeId;
    if (this.attributes !== undefined) input.attributes = this.attributes;
    if (this.technicalSpecs !== undefined) input.technicalSpecs = this.technicalSpecs as UpdateContentInput['technicalSpecs'];

    return input;
  }
}

/** Body of `PATCH /seller/listings/:id/commercial`. */
export class UpdateListingCommercialDto {
  @ApiPropertyOptional({
    type: ListingPriceInputDto,
    nullable: true,
    description: 'Omit to keep the price, send `null` to remove it, or send the pair.',
  })
  @ValidateIf(
    (object: UpdateListingCommercialDto) => object.price !== undefined && object.price !== null,
  )
  @IsOptional()
  @ValidateNested()
  @Type(() => ListingPriceInputDto)
  price?: ListingPriceInputDto | null;

  @ApiPropertyOptional({ description: 'Negotiable flag; does not affect review state' })
  @IsOptional()
  @IsBoolean({ message: 'priceNegotiable must be true or false' })
  priceNegotiable?: boolean;

  @ApiPropertyOptional({ type: 'integer', minimum: 0, nullable: true })
  @IsOptional()
  @IsInt({ message: 'mileageKm must be an integer' })
  @Min(0, { message: 'mileageKm must not be negative' })
  @Max(INT4_MAX, { message: 'mileageKm is out of range' })
  mileageKm?: number | null;

  toInput(): UpdateCommercialInput {
    const input: UpdateCommercialInput = {};

    if (this.price === null) {
      input.priceAtomicUnits = null;
      input.priceCurrency = null;
    } else if (this.price !== undefined) {
      input.priceAtomicUnits = parseAtomicAmount(this.price.amount);
      input.priceCurrency = this.price.currency;
      // The nested flag is the specific one; the top-level flag stays for
      // flag-only updates and must not override an explicit nested value.
      if (this.price.negotiable !== undefined) input.priceNegotiable = this.price.negotiable;
    }
    if (this.priceNegotiable !== undefined) input.priceNegotiable = this.priceNegotiable;
    if (this.mileageKm !== undefined) input.mileageKm = this.mileageKm;

    return input;
  }
}

/** Query contract of `GET /seller/listings`. */
export class SellerListingsQueryDto {
  @ApiPropertyOptional({ enum: SELLER_STATUS_FILTERS })
  @IsOptional()
  @IsIn(SELLER_STATUS_FILTERS, { message: 'status is not a listing status' })
  status?: SellerStatusFilter;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_SELLER_PAGE_SIZE,
    default: DEFAULT_SELLER_PAGE_SIZE,
  })
  @IsOptional()
  @Transform(parseStrictInteger)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(MAX_SELLER_PAGE_SIZE, { message: `limit must be at most ${MAX_SELLER_PAGE_SIZE}` })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from a previous page' })
  @IsOptional()
  @IsString({ message: 'cursor must be a string' })
  @MaxLength(1024, { message: 'cursor is too long' })
  cursor?: string;
}

export class SellerListingIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'id must be a UUID' })
  id!: string;
}

export class SellerListingMediaParamDto extends SellerListingIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'mediaId must be a UUID' })
  mediaId!: string;
}
