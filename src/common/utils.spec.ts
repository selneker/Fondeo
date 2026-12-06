import { uuidFromSeed } from './utils';

describe('uuidFromSeed', () => {
  it('is deterministic and version-4 shaped', () => {
    const uuid = uuidFromSeed('fondeo:order:ord_1');

    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidFromSeed('fondeo:order:ord_1')).toBe(uuid);
    expect(uuidFromSeed('fondeo:order:ord_2')).not.toBe(uuid);
  });
});
