import { Body, Controller, Get, Param, Patch, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@prisma/client';
import { Auth, MinRole, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { OrganizationsService } from './organizations.service';
import { SetGamesDto, UpdateMemberRoleDto, UpdateOrganizationDto } from './organizations.dto';

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @SessionOnly()
  @Get()
  @ApiOperation({ summary: 'Organizations the current user belongs to' })
  list(@Auth() auth: AuthContext) {
    return this.organizations.listForUser(auth.userId!);
  }

  @SessionOnly()
  @Get('current')
  @ApiOperation({ summary: 'Current organization (from the x-organization-id header)' })
  current(@Auth() auth: AuthContext) {
    return this.organizations.current(auth.orgId);
  }

  @SessionOnly()
  @MinRole(MembershipRole.ADMIN)
  @Patch('current')
  @ApiOperation({ summary: 'Update organization name or timezone' })
  update(@Auth() auth: AuthContext, @Body() body: UpdateOrganizationDto) {
    return this.organizations.update(auth.orgId, body, auth.userId!);
  }

  @SessionOnly()
  @Get('current/members')
  @ApiOperation({ summary: 'List organization members' })
  members(@Auth() auth: AuthContext) {
    return this.organizations.members(auth.orgId);
  }

  @SessionOnly()
  @MinRole(MembershipRole.OWNER)
  @Patch('current/members/:userId')
  @ApiOperation({ summary: 'Change a member role (owner only)' })
  async updateMember(
    @Auth() auth: AuthContext,
    @Param('userId') userId: string,
    @Body() body: UpdateMemberRoleDto,
  ): Promise<{ updated: true }> {
    await this.organizations.updateMemberRole(auth.orgId, userId, body.role, { userId: auth.userId! });
    return { updated: true };
  }

  @SessionOnly()
  @Get('current/games')
  @ApiOperation({ summary: 'Games available to the organization' })
  games(@Auth() auth: AuthContext) {
    return this.organizations.current(auth.orgId).then((org) => org.games);
  }

  @SessionOnly()
  @MinRole(MembershipRole.ADMIN)
  @Put('current/games')
  @ApiOperation({ summary: 'Select the games enabled for this organization (quota applied)' })
  setGames(@Auth() auth: AuthContext, @Body() body: SetGamesDto) {
    return this.organizations.setGames(auth.orgId, body.gameCodes, auth.userId!);
  }
}
