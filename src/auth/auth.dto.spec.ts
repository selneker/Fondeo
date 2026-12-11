import { AppZodValidationPipe } from '../common/zod-validation.pipe';
import { AppError } from '../common/errors';
import { UpdateProfileDto } from './auth.dto';

const pipe = new AppZodValidationPipe();

function validate(avatarUrl: unknown) {
  return pipe.transform({ avatarUrl }, { type: 'body', metatype: UpdateProfileDto });
}

describe('UpdateProfileDto.avatarUrl', () => {
  it.each(['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '//evil.example'])(
    'rejects %s with a 422',
    (payload) => {
      let error: unknown;
      try {
        validate(payload);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(422);
    },
  );

  it('accepts an https URL', () => {
    expect(validate('https://cdn.example.com/avatar.png')).toEqual({ avatarUrl: 'https://cdn.example.com/avatar.png' });
  });
});
