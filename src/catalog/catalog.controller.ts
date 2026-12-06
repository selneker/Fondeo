import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Auth, Scopes } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { GamesService } from './games.service';
import { CatalogService } from './catalog.service';
import { ProductQueryDto } from './catalog.dto';

@ApiTags('Catalog')
@ApiSecurity('api-key')
@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly games: GamesService,
    private readonly catalog: CatalogService,
  ) {}

  @Get('games')
  @ApiOperation({ summary: 'Games enabled for the current organization and plan' })
  async listGames(@Auth() auth: AuthContext) {
    const entitlements = await this.entitlements.get(auth.orgId);
    return this.games.listForOrg(auth.orgId, entitlements);
  }

  @Get('products')
  @Scopes('READ')
  @ApiOperation({ summary: 'Product catalog (cached from the upstream provider)' })
  async listProducts(@Auth() auth: AuthContext, @Query() query: ProductQueryDto) {
    const entitlements = await this.entitlements.get(auth.orgId);
    const allowed = await this.games.allowedCodes(auth.orgId, entitlements);
    return this.catalog.listProducts(allowed, query);
  }
}
