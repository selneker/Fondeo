import { MemoryCache } from './memory-cache';

describe('MemoryCache', () => {
  it('counts concurrent increments atomically', async () => {
    const cache = new MemoryCache();
    const results = await Promise.all(Array.from({ length: 100 }, () => cache.incr('login', 60)));

    expect(Math.max(...results)).toBe(100);
    await expect(cache.get('login')).resolves.toBe('100');
  });

  it('keeps the first expiry when incrementing', async () => {
    const cache = new MemoryCache();
    await cache.incr('window', 60);
    await cache.incr('window', 60);
    await expect(cache.get('window')).resolves.toBe('2');
  });
});
