import { Injectable } from '@nestjs/common';
import { AppError, ERROR_CODES } from '../../common/errors';
import {
  BillingProviderPort,
  CheckoutResult,
  NormalizedBillingEvent,
} from '../billing.types';

/**
 * Manual billing (BILLING_PROVIDER=manual): no payment provider is contacted.
 * An administrator activates the plan by hand through
 * PATCH /v1/admin/organizations/:id/subscription, which records the payment reference.
 */
@Injectable()
export class ManualBillingProvider implements BillingProviderPort {
  readonly code = 'MANUAL' as const;

  async createCheckout(): Promise<CheckoutResult> {
    throw new AppError(
      ERROR_CODES.CONFLICT,
      'Manual billing is enabled: an administrator activates subscriptions, there is no online checkout.',
    );
  }

  async cancelSubscription(): Promise<void> {
    // Manual subscriptions are cancelled locally by the admin action.
  }

  async resumeSubscription(): Promise<void> {
    // Nothing to revert at a provider.
  }

  verifyWebhook(): void {
    throw new AppError(ERROR_CODES.BILLING_ERROR, 'Manual billing does not accept webhooks');
  }

  parseEvent(): NormalizedBillingEvent | null {
    return null;
  }
}
