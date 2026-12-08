import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { InvitationsModule } from '../invitations/invitations.module';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { SessionAuthService } from './session-auth.service';
import { SuperAdminGuard } from './super-admin.guard';

@Module({
  imports: [ApiKeysModule, UsersModule, InvitationsModule],
  providers: [AuthService, SessionAuthService, AuthGuard, SuperAdminGuard],
  controllers: [AuthController],
  exports: [AuthService, SessionAuthService, AuthGuard, SuperAdminGuard],
})
export class AuthModule {}
