import { generateApiKey, hmacSha256, parseApiKey, safeEqual, sha256 } from './token';

describe('tokens and API keys', () => {
  const pepper = 'test-pepper-at-least-32-characters-long';

  it('generates an API key with a readable prefix and verifies it', () => {
    const generated = generateApiKey(pepper);
    expect(generated.key).toMatch(/^fk_[a-f0-9]{12}_[A-Za-z0-9_-]{20,}$/);
    expect(generated.prefix).toHaveLength(12);

    const parsed = parseApiKey(generated.key);
    expect(parsed?.prefix).toBe(generated.prefix);
    expect(parsed?.hashOf(pepper)).toBe(generated.hash);
  });

  it('stores only an HMAC hash, never the plaintext key', () => {
    const generated = generateApiKey(pepper);
    expect(generated.hash).not.toContain(generated.key);
    expect(generated.hash).toHaveLength(64);
    expect(generated.hash).not.toBe(hmacSha256('another-pepper', generated.key));
  });

  it('rejects malformed API keys', () => {
    expect(parseApiKey('not-an-api-key')).toBeNull();
    expect(parseApiKey('fk_short_secret')).toBeNull();
    expect(parseApiKey('fk_zzzzzzzzzzzz_abcdefghijklmnopqrstuvwx')).toBeNull();
  });

  it('hashes session tokens deterministically without storing the token', () => {
    const token = 'session-token-value';
    expect(sha256(token)).toBe(sha256(token));
    expect(sha256(token)).not.toBe(token);
    expect(sha256(token)).toHaveLength(64);
  });

  it('compares strings in constant time safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
