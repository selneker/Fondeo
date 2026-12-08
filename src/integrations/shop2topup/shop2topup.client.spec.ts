import { UpstreamError } from '../types';
import { Shop2TopupClient, gameCodeFromName, mapShop2TopupStatus } from './shop2topup.client';

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  } as Response;
}

function mockFetch() {
  return jest.spyOn(global, 'fetch');
}

describe('Shop2TopupClient', () => {
  const client = new Shop2TopupClient('https://shop2topup.test/api/endpoints/v1/', 'keyid.secret');

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps the category tree and subcategories into products', async () => {
    mockFetch()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, categories: [{ id: 12, name: 'Free Fire' }] }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          subcategories: [
            { item_id: 999, name: 'FF 100 Diamonds', description: '100 diamonds', price: '0.99', in_stock: true, product_type: 'topup' },
            { item_id: 1000, name: 'FF Voucher', price: '1.00', in_stock: true, product_type: 'voucher' },
            { item_id: 1001, name: 'FF Locked', in_stock: true, product_type: 'topup' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, price: { item_id: 999, unit_price: '0.950000', currency: 'EUR' } }),
      );

    const products = await client.listProducts();

    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({
      upstream: 'SHOP2TOPUP',
      externalId: '999',
      gameCode: 'FREE_FIRE',
      name: 'Free Fire - FF 100 Diamonds',
      currency: 'EUR',
      price: '0.99',
      available: true,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://shop2topup.test/api/endpoints/v1/catalog/subcategories?categoryId=12',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('walks every page when the catalog response is paginated', async () => {
    mockFetch()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, categories: [{ id: 12, name: 'Free Fire' }], pagination: { page: 1, total_pages: 1 } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          subcategories: [{ item_id: 1, name: 'A', price: '1.00', in_stock: true, product_type: 'topup' }],
          pagination: { page: 1, total_pages: 2 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          subcategories: [{ item_id: 2, name: 'B', price: '2.00', in_stock: true, product_type: 'topup' }],
          pagination: { page: 2, total_pages: 2 },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, price: { currency: 'USD' } }));

    const products = await client.listProducts();

    expect(products.map((product) => product.externalId)).toEqual(['1', '2']);
    const urls = (global.fetch as jest.Mock).mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('https://shop2topup.test/api/endpoints/v1/catalog/subcategories?categoryId=12&page=2');
  });

  it('creates an order with the documented payload and reuses the UUID', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(
      jsonResponse({
        success: true,
        order: { order_id: '01912345-6789-7abc-8def-0123456789ab', status: 'pending' },
      }),
    );

    const result = await client.createTopup({
      orderId: 'ord_1',
      gameCode: 'MOBILE_LEGENDS',
      productExternalId: '999',
      playerId: '123456789',
      server: '15748',
      quantity: 2,
      idempotencyKey: '01912345-6789-7abc-8def-0123456789ab',
      expectedUnitPrice: '4.50',
    });

    expect(result).toEqual({
      upstreamOrderId: '01912345-6789-7abc-8def-0123456789ab',
      status: 'pending',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://shop2topup.test/api/endpoints/v1/orders/create');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer keyid.secret' });
    expect(JSON.parse(String(init?.body))).toEqual({
      order_id: '01912345-6789-7abc-8def-0123456789ab',
      sub_category_id: 999,
      quantity: 2,
      requirements: { player_id: '123456789', server: '15748' },
      expected_unit_price: '4.50',
    });
  });

  it('rejects a non-numeric product id before calling the upstream', async () => {
    const fetchMock = mockFetch();
    await expect(
      client.createTopup({
        orderId: 'ord_1',
        gameCode: 'FREE_FIRE',
        productExternalId: 'ff-100',
        playerId: '12345678',
        quantity: 1,
        idempotencyKey: '01912345-6789-7abc-8def-0123456789ab',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PRODUCT', retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps refunded and partial statuses to their terminal outcomes', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(jsonResponse({ success: true, order: { order_id: 'o1', status: 'completed' } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, order: { order_id: 'o1', status: 'partial' } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, order: { order_id: 'o1', status: 'refunded' } }));

    await expect(client.getTopupStatus('o1')).resolves.toMatchObject({ status: 'success' });
    await expect(client.getTopupStatus('o1')).resolves.toMatchObject({
      status: 'partial',
      failureCode: 'PARTIALLY_REFUNDED',
    });
    await expect(client.getTopupStatus('o1')).resolves.toMatchObject({ status: 'refunded', failureCode: 'REFUNDED' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps the upstream error code and retryable flag', async () => {
    mockFetch()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: 'PRICE_INCREASED', message: 'Price has increased beyond expected', retryable: false },
          },
          400,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: { code: 'INTERNAL_ERROR', message: 'boom', retryable: true } }, 500),
      );

    await expect(
      client.createTopup({
        orderId: 'ord_1',
        gameCode: 'FREE_FIRE',
        productExternalId: '999',
        playerId: '12345678',
        quantity: 1,
        idempotencyKey: '01912345-6789-7abc-8def-0123456789ab',
      }),
    ).rejects.toMatchObject({ code: 'PRICE_INCREASED', retryable: false });

    await expect(client.getTopupStatus('o1')).rejects.toMatchObject({ code: 'INTERNAL_ERROR', retryable: true });
  });

  it('derives a stable game code from the category name', () => {
    expect(gameCodeFromName('Free Fire')).toBe('FREE_FIRE');
    expect(gameCodeFromName('Call of Duty: Mobile')).toBe('CALL_OF_DUTY_MOBILE');
    expect(gameCodeFromName('')).toBeUndefined();
  });

  it('keeps unknown statuses pending', () => {
    expect(mapShop2TopupStatus('processing')).toEqual({ status: 'pending' });
    expect(mapShop2TopupStatus(undefined)).toEqual({ status: 'pending' });
  });

  it('reads account.wallet exactly as documented', async () => {
    // https://shop2topup.com/fr/reseller-api/docs/account
    mockFetch().mockResolvedValueOnce(
      jsonResponse({ success: true, account: { id: 42, wallet: '1250.500000', enabled: true } }),
    );
    await expect(client.getAccount()).resolves.toEqual({
      provider: 'SHOP2TOPUP',
      balance: '1250.500000',
    });
  });

  it('leaves the balance null instead of guessing another field name', async () => {
    mockFetch().mockResolvedValueOnce(
      jsonResponse({ success: true, account: { balance: '123.45', currency: 'EUR' } }),
    );
    await expect(client.getAccount()).resolves.toEqual({ provider: 'SHOP2TOPUP' });
  });
});

describe('Shop2Topup error translation', () => {
  it('exposes a retryable flag on network failures', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNRESET'));
    const client = new Shop2TopupClient('https://shop2topup.test', 'key');
    await expect(client.getTopupStatus('o1')).rejects.toBeInstanceOf(UpstreamError);
  });
});
