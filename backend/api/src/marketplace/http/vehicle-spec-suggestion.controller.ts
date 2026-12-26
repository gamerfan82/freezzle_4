import { Controller, Get, Header, Query, UseFilters, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { Roles } from '../../auth/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { VehicleSpecSuggestionService } from '../vehicle-specs/vehicle-spec.service';
import {
  VehicleSpecSuggestionQueryDto,
  VehicleSpecSuggestionResponseDto,
} from './dto/vehicle-spec-suggestion.dto';
import { MarketplaceExceptionFilter } from './marketplace-exception.filter';

/**
 * Authenticated technical-reference suggestion for the listing wizard.
 *
 * The global `JwtAuthGuard` authenticates every request and re-checks the
 * session and account status. `RolesGuard` then requires the database role
 * `USER`: guests get 401, `ADMIN` gets 403. No identity, role or year is
 * accepted from the request. The lookup runs only after both guards pass.
 */
@ApiTags('seller vehicle specs')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or revoked access token' })
@ApiForbiddenResponse({ description: 'Authenticated, but not a regular USER account' })
@ApiBadRequestResponse({ description: 'Invalid or unknown query parameters' })
@UseGuards(RolesGuard)
@Roles(UserRole.USER)
@UseFilters(MarketplaceExceptionFilter)
@Controller('seller/vehicle-spec-suggestion')
export class VehicleSpecSuggestionController {
  constructor(private readonly suggestions: VehicleSpecSuggestionService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Get the approved technical reference suggestion for a vehicle selection',
    description:
      'Accepts only exact catalog slugs (`categorySlug`, `makeSlug`, `modelSlug`). Returns the ' +
      'minimal wizard projection for the single approved mapping, or `{ "status": "hidden" }` ' +
      'when the mapping or any required active taxonomy row is unavailable. Informational ' +
      'fields are reference-only and never part of a listing payload.',
  })
  @ApiOkResponse({ type: VehicleSpecSuggestionResponseDto })
  async get(
    @Query() query: VehicleSpecSuggestionQueryDto,
  ): Promise<VehicleSpecSuggestionResponseDto> {
    return this.suggestions.suggest({
      categorySlug: query.categorySlug,
      makeSlug: query.makeSlug,
      modelSlug: query.modelSlug,
    });
  }
}
