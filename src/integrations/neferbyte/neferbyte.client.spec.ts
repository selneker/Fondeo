import { NeferbyteClient } from './neferbyte.client';

function jsonResponse(payload: unknown): Response {
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response;
}

function mockFetch(payload: unknown) {
  return jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(payload));
}

describe('NeferbyteClient', () => {
  const client = new NeferbyteClient('https://api.neferbyte.test/', 'test-key');

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calls the documented path with the x-api-key header', async () => {
    const fetchMock = mockFetch({
      success: true,
      data: { game: 'Free Fire', userId: '1958604115', username: 'Rina' },
    });

    await expect(client.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '1958604115' })).resolves.toEqual({
      found: true,
      nickname: 'Rina',
      provider: 'NEFERBYTE',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.neferbyte.test/game-id-checker/ff-global/1958604115');
    expect(init?.headers).toMatchObject({ 'x-api-key': 'test-key' });
  });

  it('appends the server segment for Mobile Legends', async () => {
    const fetchMock = mockFetch({ success: true, data: { username: 'NeferKing' } });

    await client.lookupPlayer({ gameCode: 'MOBILE_LEGENDS', playerId: '1393323764', server: '15748' });

    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.neferbyte.test/game-id-checker/mobile-legends/1393323764/15748',
    );
  });

  it('refuses Mobile Legends without a server instead of returning not found', async () => {
    const fetchMock = mockFetch({});
    await expect(client.lookupPlayer({ gameCode: 'MOBILE_LEGENDS', playerId: '1393323764' })).rejects.toMatchObject({
      code: 'MISSING_SERVER',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats a documented "cannot find" error as a miss', async () => {
    mockFetch({ error: true, msg: 'Can\'t find a username for "User ID: 99999".' });
    await expect(client.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '99999' })).resolves.toMatchObject({
      found: false,
    });
  });

  it('does not report an exhausted quota as a missing player', async () => {
    mockFetch({ error: true, msg: 'You have reached your daily limit today.' });
    await expect(client.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '12345678' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
    });
  });

  it('does not report an auth failure as a missing player', async () => {
    mockFetch({ error: true, msg: 'Enter a valid X-Api-Key.' });
    await expect(client.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '12345678' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      retryable: false,
    });
  });

  it('fails over for a game this API does not cover', async () => {
    const fetchMock = mockFetch({});
    await expect(client.lookupPlayer({ gameCode: 'ROBLOX', playerId: '12345678' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_GAME',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never turns an unknown error payload into a hit', async () => {
    mockFetch({ success: false, message: 'player service unavailable' });
    await expect(client.lookupPlayer({ gameCode: 'FREE_FIRE', playerId: '12345678' })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      retryable: true,
    });
  });
});
