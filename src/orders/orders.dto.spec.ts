import { AppZodValidationPipe } from '../common/zod-validation.pipe';
import { AppError } from '../common/errors';
import { CreateOrderDto } from './orders.dto';

const pipe = new AppZodValidationPipe();

function validate(metadata: unknown) {
  return pipe.transform(
    { gameCode: 'freefire', productExternalId: 'prod_1', playerId: 'player-1', metadata },
    { type: 'body', metatype: CreateOrderDto },
  );
}

function expect422(metadata: unknown): void {
  let error: unknown;
  try {
    validate(metadata);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).status).toBe(422);
}

describe('CreateOrderDto.metadata', () => {
  it('accepts a small object (the panel sends customerRef)', () => {
    expect(validate({ customerRef: 'shop-42' })).toMatchObject({ metadata: { customerRef: 'shop-42' } });
  });

  it('rejects more than 20 keys', () => {
    const metadata = Object.fromEntries(Array.from({ length: 21 }, (_unused, index) => [`k${index}`, index]));
    expect422(metadata);
  });

  it('rejects a payload over 4 KB once serialized', () => {
    expect422({ note: 'x'.repeat(5000) });
  });
});
