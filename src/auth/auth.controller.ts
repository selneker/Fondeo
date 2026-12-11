import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  UpdateProfileDto,
  VerifyEmailDto,
} from './auth.dto';
import { Auth, NoOrgRequired, Public, RateLimit, SessionOnly } from '../common/decorators';
import type { AuthContext } from './auth-context';
import { clientIp, userAgent } from '../common/request';
import { UsersService } from '../users/users.service';
import { InjectConfig } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';

@ApiTags('Auth')
// Every route here acts on the user, not on a tenant: a super admin without a
// membership can still read their profile and manage their sessions.
@NoOrgRequired()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  @Public()
  @RateLimit({ points: 5, windowSeconds: 3600, by: 'ip' })
  @Post('register')
  @ApiOperation({ summary: 'Create a user, organization and 7-day trial' })
  async register(@Body() body: RegisterDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.register(body, { ip: clientIp(request), userAgent: userAgent(request) });
    this.setSessionCookie(response, result.session.sessionToken, result.session.expiresAt);
    // The session token never travels in the body: the httpOnly cookie is the only channel.
    const { session: _session, ...payload } = result;
    return payload;
  }

  @Public()
  @RateLimit({ points: 10, windowSeconds: 900, by: 'ip' })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  async login(@Body() body: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(body.email, body.password, {
      ip: clientIp(request),
      userAgent: userAgent(request),
    });
    this.setSessionCookie(response, result.session.sessionToken, result.session.expiresAt);
    // The session token never travels in the body: the httpOnly cookie is the only channel.
    const { session: _session, ...payload } = result;
    return payload;
  }

  @SessionOnly()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke the current session' })
  async logout(
    @Auth() auth: AuthContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(auth.sessionId!, { ip: clientIp(request), userAgent: userAgent(request) });
    response.clearCookie(this.config.sessionCookieName, { path: '/' });
  }

  @SessionOnly()
  @Get('me')
  @ApiOperation({ summary: 'Current user with organization memberships' })
  me(@Auth() auth: AuthContext) {
    return this.users.me(auth.userId!);
  }

  @Public()
  @Post('email/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify an email address with the token sent by email' })
  verifyEmail(@Body() body: VerifyEmailDto) {
    return this.auth.verifyEmail(body.token);
  }

  @SessionOnly()
  @RateLimit({ points: 3, windowSeconds: 600, by: 'principal' })
  @Post('email/resend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resend the verification email' })
  resendVerification(@Auth() auth: AuthContext) {
    return this.auth.resendVerification(auth.userId!);
  }

  @Public()
  @RateLimit({ points: 5, windowSeconds: 900, by: 'ip' })
  @Post('password/forgot')
  @HttpCode(204)
  @ApiOperation({ summary: 'Request a password reset link (always 204)' })
  async forgotPassword(@Body() body: ForgotPasswordDto): Promise<void> {
    await this.auth.forgotPassword(body.email);
  }

  @Public()
  @RateLimit({ points: 10, windowSeconds: 900, by: 'ip' })
  @Post('password/reset')
  @HttpCode(204)
  @ApiOperation({ summary: 'Reset the password and revoke every session' })
  async resetPassword(@Body() body: ResetPasswordDto): Promise<void> {
    await this.auth.resetPassword(body.token, body.password);
  }

  @SessionOnly()
  @Get('sessions')
  @ApiOperation({ summary: 'List active sessions' })
  sessions(@Auth() auth: AuthContext) {
    return this.auth.listSessions(auth.userId!);
  }

  @SessionOnly()
  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke one of your sessions' })
  async revokeSession(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    await this.auth.revokeSession(auth.userId!, id);
  }

  @SessionOnly()
  @Patch('me')
  @ApiOperation({ summary: 'Update your profile' })
  updateProfile(@Auth() auth: AuthContext, @Body() body: UpdateProfileDto) {
    return this.users.updateProfile(auth.userId!, body);
  }

  @SessionOnly()
  @Post('password/change')
  @HttpCode(204)
  @ApiOperation({ summary: 'Change your password (revokes all sessions)' })
  async changePassword(@Auth() auth: AuthContext, @Body() body: ChangePasswordDto): Promise<void> {
    await this.users.changePassword(auth.userId!, body.currentPassword, body.newPassword);
  }

  private setSessionCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(this.config.sessionCookieName, token, {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'lax',
      expires: expiresAt,
      path: '/',
    });
  }
}
