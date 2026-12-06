import { FakeNeferbyte, FakeShop2Topup } from './fake.providers';

describe('fake upstreams (INTEGRATIONS_MODE=fake)', () => {
  const shop = new FakeShop2Topup();
  const neferbyte = new FakeNeferbyte();

  it('exposes a deterministic product catalog', async () => {
    const products = await shop.listProducts();
    expect(products.length).toBeGreaterThan(0);
    expect(products.every((product) => product.upstream === 'SHOP2TOPUP')).toBe(true);
    expect(products.some((product) => product.gameCode === 'FREE_FIRE')).toBe(true);
  });

  it('resolves valid player IDs through both lookup providers', async () => {
    await expect(neferbyte.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '12345678' })).resolves.toEqual({
      found: true,
      nickname: 'Player 5678',
      provider: 'NEFERBYTE',
    });
    await expect(shop.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '12345678' })).resolves.toEqual({
      found: true,
      nickname: 'Player 5678',
      provider: 'SHOP2TOPUP',
    });
  });

  it('rejects invalid or too-short player IDs', async () => {
    await expect(neferbyte.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: 'invalid-id' })).resolves.toMatchObject({
      found: false,
    });
    await expect(shop.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '123' })).resolves.toMatchObject({
      found: false,
    });
  });

  it('returns success, pending or failed deterministically', async () => {
    const base = {
      gameCode: 'FREE_FIRE',
      productExternalId: 'ff-100',
      quantity: 1,
      idempotencyKey: 'idem',
    };
    await expect(shop.createTopup({ ...base, orderId: 'o1', playerId: '12345678' })).resolves.toMatchObject({
      status: 'success',
      upstreamOrderId: 'fake_o1',
    });
    await expect(shop.createTopup({ ...base, orderId: 'o2', playerId: 'pending-1' })).resolves.toMatchObject({
      status: 'pending',
    });
    await expect(shop.createTopup({ ...base, orderId: 'o3', playerId: 'fail-1' })).resolves.toMatchObject({
      status: 'failed',
      failureCode: 'PLAYER_NOT_FOUND',
    });
  });
});
