import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

import {
  VEHICLE_SPEC_CATEGORY_SLUG_MAX_LENGTH,
  VEHICLE_SPEC_MAKE_SLUG_MAX_LENGTH,
  VEHICLE_SPEC_MODEL_SLUG_MAX_LENGTH,
  VEHICLE_SPEC_SLUG_PATTERN,
} from '../../vehicle-specs/vehicle-spec.constants';

const SLUG_MESSAGE = 'must contain only lowercase letters, digits and single hyphens';

/**
 * Query contract of `GET /seller/vehicle-spec-suggestion`.
 *
 * Only the three exact catalog slugs are accepted. The global validation pipe
 * rejects any other parameter, so `year`, display names, identifiers and role
 * or authorization flags can never reach the lookup.
 */
export class VehicleSpecSuggestionQueryDto {
  @ApiProperty({
    example: 'passenger-car',
    maxLength: VEHICLE_SPEC_CATEGORY_SLUG_MAX_LENGTH,
    description: `Exact active category slug; ${SLUG_MESSAGE}.`,
  })
  @IsString({ message: `categorySlug must be a string and ${SLUG_MESSAGE}` })
  @MinLength(1, { message: 'categorySlug is required' })
  @MaxLength(VEHICLE_SPEC_CATEGORY_SLUG_MAX_LENGTH, {
    message: `categorySlug must be at most ${VEHICLE_SPEC_CATEGORY_SLUG_MAX_LENGTH} characters`,
  })
  @Matches(VEHICLE_SPEC_SLUG_PATTERN, {
    message: `categorySlug ${SLUG_MESSAGE}`,
  })
  categorySlug!: string;

  @ApiProperty({
    example: 'peugeot',
    maxLength: VEHICLE_SPEC_MAKE_SLUG_MAX_LENGTH,
    description: `Exact active make slug; ${SLUG_MESSAGE}.`,
  })
  @IsString({ message: `makeSlug must be a string and ${SLUG_MESSAGE}` })
  @MinLength(1, { message: 'makeSlug is required' })
  @MaxLength(VEHICLE_SPEC_MAKE_SLUG_MAX_LENGTH, {
    message: `makeSlug must be at most ${VEHICLE_SPEC_MAKE_SLUG_MAX_LENGTH} characters`,
  })
  @Matches(VEHICLE_SPEC_SLUG_PATTERN, {
    message: `makeSlug ${SLUG_MESSAGE}`,
  })
  makeSlug!: string;

  @ApiProperty({
    example: '2008',
    maxLength: VEHICLE_SPEC_MODEL_SLUG_MAX_LENGTH,
    description: `Exact active model slug; ${SLUG_MESSAGE}.`,
  })
  @IsString({ message: `modelSlug must be a string and ${SLUG_MESSAGE}` })
  @MinLength(1, { message: 'modelSlug is required' })
  @MaxLength(VEHICLE_SPEC_MODEL_SLUG_MAX_LENGTH, {
    message: `modelSlug must be at most ${VEHICLE_SPEC_MODEL_SLUG_MAX_LENGTH} characters`,
  })
  @Matches(VEHICLE_SPEC_SLUG_PATTERN, {
    message: `modelSlug ${SLUG_MESSAGE}`,
  })
  modelSlug!: string;
}

export class VehicleSpecSuggestionFillDto {
  @ApiPropertyOptional({ example: 'بنزین', description: 'Exact supported fuel value' })
  fuel?: string;

  @ApiPropertyOptional({ example: 'اتوماتیک', description: 'Exact supported gear value' })
  gear?: string;

  @ApiPropertyOptional({
    example: 'crossover',
    description: 'Exact active body-type slug; omitted when unavailable',
  })
  bodyType?: string;
}

export class VehicleSpecSuggestionFieldDto {
  @ApiProperty({ example: 'موتور' })
  label!: string;

  @ApiProperty({ example: '۱.۲ لیتر توربو' })
  value!: string;
}

/**
 * Response contract. `hidden` has only `status`; `matched` adds the
 * persistable `fill` and the informational-only `informational` list.
 */
export class VehicleSpecSuggestionResponseDto {
  @ApiProperty({ enum: ['matched', 'hidden'], example: 'matched' })
  status!: 'matched' | 'hidden';

  @ApiPropertyOptional({ type: VehicleSpecSuggestionFillDto })
  fill?: VehicleSpecSuggestionFillDto;

  @ApiPropertyOptional({
    type: [VehicleSpecSuggestionFieldDto],
    description: 'Informational reference fields; never stored on a listing',
  })
  informational?: VehicleSpecSuggestionFieldDto[];
}
