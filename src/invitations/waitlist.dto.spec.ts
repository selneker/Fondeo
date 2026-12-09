import { waitlistSchema } from './waitlist.dto';

describe('waitlistSchema', () => {
  it('accepts an email-only signup with explicit consent', () => {
    expect(waitlistSchema.safeParse({
      email: 'beta@example.com',
      consent: true,
    }).success).toBe(true);
  });

  it('rejects an invalid email address', () => {
    expect(waitlistSchema.safeParse({
      email: 'not-an-email',
      consent: true,
    }).success).toBe(false);
  });

  it('requires explicit consent', () => {
    expect(waitlistSchema.safeParse({
      email: 'beta@example.com',
    }).success).toBe(false);
  });

  it('continues accepting legacy signups with contact details', () => {
    expect(waitlistSchema.safeParse({
      name: 'Alex',
      whatsapp: '+261340000000',
      email: 'beta@example.com',
      consent: true,
    }).success).toBe(true);
  });
});
