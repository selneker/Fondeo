import { normalizeMsisdn, normalizeSender, parseSms } from './sms-parser';

describe('SMS parser', () => {
  it('whitelists only the two operators, normalized', () => {
    expect(normalizeSender('Mvola')).toBe('MVOLA');
    expect(normalizeSender('Orange Money')).toBe('ORANGE_MONEY');
    expect(normalizeSender('OrangeMoney')).toBe('ORANGE_MONEY');
    expect(normalizeSender('Orange')).toBeNull();
    expect(normalizeSender('Promo')).toBeNull();
  });

  it('normalizes a +261 MSISDN to the local form', () => {
    expect(normalizeMsisdn('+261 34 00 000 01')).toBe('0340000001');
    expect(normalizeMsisdn('034 00 000 01')).toBe('0340000001');
    expect(normalizeMsisdn(null)).toBeNull();
    expect(normalizeMsisdn('n/a')).toBeNull();
  });

  it('parses a MVola receipt', () => {
    const result = parseSms({ sender: 'Mvola', message: 'Vous avez recu 45 000 Ar de 034 00 000 01.' });
    expect(result).toMatchObject({ status: 'PARSED', operator: 'MVOLA', payerNumber: '0340000001', amount: '45000' });
  });

  it('parses the MVola deposit wording', () => {
    const result = parseSms({ sender: 'Mvola', message: 'Depot de 10 000 Ar envoye par 034 00 000 01.' });
    expect(result).toMatchObject({ status: 'PARSED', operator: 'MVOLA', amount: '10000' });
  });

  it('parses an Orange receipt with its Trans Id', () => {
    const result = parseSms({
      sender: 'OrangeMoney',
      message: 'Reception de 20.000 Ar du 034 00 000 01. Trans Id: MP240108.1234',
    });
    expect(result).toMatchObject({
      status: 'PARSED',
      operator: 'ORANGE_MONEY',
      amount: '20000',
      transactionRef: 'MP240108.1234',
    });
  });

  it('refuses to guess an Orange receipt without a Trans Id', () => {
    const result = parseSms({ sender: 'OrangeMoney', message: 'Reception de 20.000 Ar du 034 00 000 01.' });
    expect(result.status).toBe('UNKNOWN');
  });

  it('marks a message without an amount as UNKNOWN', () => {
    const result = parseSms({ sender: 'Mvola', message: 'Vous avez recu un paiement de 034 00 000 01.' });
    expect(result).toMatchObject({ status: 'UNKNOWN', reason: 'UNPARSED_BODY' });
  });

  it('ignores a non-whitelisted sender without parsing it', () => {
    expect(parseSms({ sender: 'Promo', message: 'Gagnez 100000 Ar en cliquant ici' })).toEqual({
      status: 'IGNORED',
      reason: 'SENDER_NOT_ALLOWED',
    });
  });
});