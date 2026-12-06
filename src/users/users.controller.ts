import { Body, Controller, Patch, Post, HttpCode } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { UsersService } from './users.service';
import { ChangePasswordDto, UpdateProfileDto } from '../auth/auth.dto';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @SessionOnly()
  @Patch('me')
  @ApiOperation({ summary: 'Update the current user profile' })
  updateProfile(@Auth() auth: AuthContext, @Body() body: UpdateProfileDto) {
    return this.users.updateProfile(auth.userId!, body);
  }

  @SessionOnly()
  @Post('me/password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Change the current user password' })
  async changePassword(@Auth() auth: AuthContext, @Body() body: ChangePasswordDto): Promise<void> {
    await this.users.changePassword(auth.userId!, body.currentPassword, body.newPassword);
  }
}
