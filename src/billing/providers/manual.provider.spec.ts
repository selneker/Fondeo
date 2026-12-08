import { ManualBillingProvider } from './manual.provider';

describe('ManualBillingProvider', () => {
  const provider = new ManualBillingProvider();

  it('reports the MANUAL code', () => {
    expect(provider.code).toBe('MANUAL');
  });

  it('refuses a checkout with a clear conflict instead of a provider URL', async () => {
    await expect(provider.createCheckout()).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects every webhook and ignores every event', () => {
    expect(() => provider.verifyWebhook()).toThrow(/webhook/i);
    expect(provider.parseEvent()).toBeNull();
  });
});
