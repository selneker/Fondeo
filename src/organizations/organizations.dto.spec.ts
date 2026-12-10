import { AppZodValidationPipe } from '../common/zod-validation.pipe';
import { AppError } from '../common/errors';
import { isValidTimezone, safeTimezone } from '../common/timezone';
import { UpdateOrganizationDto } from './organizations.dto';

const pipe = new AppZodValidationPipe();

function validate(timezone: string) {
  return pipe.transform({ timezone }, { type: 'body', metatype: UpdateOrganizationDto });
}

describe('UpdateOrganizationDto.timezone', () => {
  it('rejects a zone the runtime does not know with a 422', () => {
    let error: unknown;
    try {
      validate('Mars/Olympus');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(422);
  });

  it('accepts an IANA zone and UTC', () => {
    expect(validate('Europe/Paris')).toEqual({ timezone: 'Europe/Paris' });
    expect(validate('Indian/Antananarivo')).toEqual({ timezone: 'Indian/Antananarivo' });
    expect(validate('UTC')).toEqual({ timezone: 'UTC' });
  });
});

describe('safeTimezone', () => {
  it('falls back to UTC for a value PostgreSQL would reject', () => {
    expect(safeTimezone('Mars/Olympus')).toBe('UTC');
    expect(safeTimezone('')).toBe('UTC');
    expect(safeTimezone(null)).toBe('UTC');
  });

  it('keeps a valid zone', () => {
    expect(safeTimezone('Indian/Antananarivo')).toBe('Indian/Antananarivo');
  });

  it('agrees with Intl for the schema default', () => {
    expect(isValidTimezone('Indian/Antananarivo')).toBe(true);
  });
});
