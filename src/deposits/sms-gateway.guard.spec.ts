import type { ExecutionContext } from '@nestjs/common';
import type { AppConfig } from '../config/app-config';
import { AppError } from '../common/errors';
import { SmsGatewayGuard } from './sms-gateway.guard';

function contextWith(headers: Record<string, string> = {}): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers, socket: { remoteAddress: '127.0.0.1' } }) }),
  } as unknown as ExecutionContext;
}

function config(secret: string | undefined): AppConfig {
  return { smsGatewaySecret: secret, smsGatewayIpAllowlist: [] } as unknown as AppConfig;
}

function caught(guard: SmsGatewayGuard, context: ExecutionContext): AppError {
  try {
    guard.canActivate(context);
  } catch (error) {
    return error as AppError;
  }
  throw new Error('expected the guard to refuse the request');
}

describe('SmsGatewayGuard', () => {
  it('answers the same refusal when the deployment has no secret configured', () => {
    const error = caught(new SmsGatewayGuard(config(undefined)), contextWith());
    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(401);
    expect(error.message).not.toMatch(/configured/i);
  });

  it('does not tell a wrong secret apart from an unconfigured gateway', () => {
    const unconfigured = caught(new SmsGatewayGuard(config(undefined)), contextWith({ 'x-sms-gateway-secret': 'nope' }));
    const wrong = caught(new SmsGatewayGuard(config('right')), contextWith({ 'x-sms-gateway-secret': 'nope' }));
    expect(wrong.status).toBe(unconfigured.status);
    expect(wrong.message).toBe(unconfigured.message);
  });

  it('lets the forwarder through with the right secret', () => {
    expect(new SmsGatewayGuard(config('right')).canActivate(contextWith({ 'x-sms-gateway-secret': 'right' }))).toBe(true);
  });
});
