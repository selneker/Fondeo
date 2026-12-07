import { hashPassword, TIMING_SAFE_DUMMY_HASH, verifyPassword } from './password';

describe('password hashing', () => {
  it('hashes a password with scrypt and verifies it', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(hash.split('$')).toHaveLength(6);
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('wrong password', hash)).resolves.toBe(false);
  });

  it('produces a unique salt for each hash', async () => {
    const [a, b] = await Promise.all([hashPassword('same-password'), hashPassword('same-password')]);
    expect(a).not.toBe(b);
  });

  it('returns false for missing or malformed hashes instead of throwing', async () => {
    await expect(verifyPassword('secret', null)).resolves.toBe(false);
    await expect(verifyPassword('secret', '')).resolves.toBe(false);
    await expect(verifyPassword('secret', 'bcrypt$1$2$3')).resolves.toBe(false);
    await expect(verifyPassword('secret', 'scrypt$x$8$1$c2FsdA$aGFzaA')).resolves.toBe(false);
  });

  it('verifies against the timing-safe dummy hash (scrypt runs for unknown accounts)', async () => {
    await expect(verifyPassword('anything', TIMING_SAFE_DUMMY_HASH)).resolves.toBe(false);
    expect(TIMING_SAFE_DUMMY_HASH.split('$')).toHaveLength(6);
  });

  it('normalizes unicode passwords consistently', async () => {
    const hash = await hashPassword('caf\u00e9-123456');
    await expect(verifyPassword('cafe\u0301-123456', hash)).resolves.toBe(true);
  });
});
