import { WalletService, convertToUsd, floorAmount } from './wallet.service';

describe('floorAmount', () => {
  it('floors to 6 decimals instead of rounding up', () => {
    expect(floorAmount('1.0000009').toFixed(6)).toBe('1.000000');
    expect(floorAmount('0.9999999').toFixed(6)).toBe('0.999999');
    expect(floorAmount('10').toFixed(6)).toBe('10.000000');
    expect(floorAmount('0.0000015').toFixed(6)).toBe('0.000001');
  });
});

describe('convertToUsd', () => {
  it('divides by the recorded rate and floors the result', () => {
    expect(convertToUsd('45000', '4500').toFixed(6)).toBe('10.000000');
    expect(convertToUsd('45001', '4500').toFixed(6)).toBe('10.000222');
    expect(convertToUsd('10', '1').toFixed(6)).toBe('10.000000');
  });

  it('refuses a non-positive rate', () => {
    expect(() => convertToUsd('10', '0')).toThrow(/rate/i);
  });
});

describe('WalletService guards', () => {
  const service = new WalletService({} as never, {} as never);

  it('refuses a debit of zero or a negative amount before touching the database', async () => {
    await expect(
      service.debit('org_1', { type: 'ORDER_DEBIT', amount: '0', refType: 'order', refId: 'o_1' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.credit('org_1', { type: 'DEPOSIT', amount: '-5', refType: 'deposit', refId: 'd_1' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('requires a reference type and id', async () => {
    await expect(
      service.credit('org_1', { type: 'DEPOSIT', amount: '5', refType: '', refId: '' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
