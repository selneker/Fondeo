import { normalizeMsisdn, normalizeSender, parseSms } from './sms-parser';

// Fictional numbers, names and references: the layouts mirror the real operator SMS.
const MVOLA = '65 900 Ar recu de Rina 0340000001 le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar. Ref 1217721001';
const ORANGE =
  'Vous avez recu un transfert de 42000Ar venant du 0340000001 Nouveau Solde: 44402Ar. Trans Id: PP261207.0744.1234. Orange Money vous remercie.';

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

  it('parses a MVola receipt with its reference', () => {
    const result = parseSms({ sender: 'Mvola', message: MVOLA });
    expect(result).toMatchObject({
      status: 'PARSED',
      operator: 'MVOLA',
      payerNumber: '0340000001',
      amount: '65900',
      transactionRef: '1217721001',
    });
  });

  it('parses the MVola deposit wording without a reference', () => {
    const result = parseSms({ sender: 'Mvola', message: 'Depot de 10 000 Ar envoye par 034 00 000 01.' });
    expect(result).toMatchObject({ status: 'PARSED', operator: 'MVOLA', amount: '10000' });
    expect(result.transactionRef).toBeUndefined();
  });

  it('parses an Orange receipt with its Trans Id and drops the sentence period', () => {
    const result = parseSms({ sender: 'OrangeMoney', message: ORANGE });
    expect(result).toMatchObject({
      status: 'PARSED',
      operator: 'ORANGE_MONEY',
      payerNumber: '0340000001',
      amount: '42000',
      transactionRef: 'PP261207.0744.1234',
    });
  });

  it('refuses to guess an Orange receipt without a Trans Id', () => {
    const result = parseSms({
      sender: 'OrangeMoney',
      message: 'Vous avez recu un transfert de 42000Ar venant du 0340000001. Nouveau Solde: 44402Ar.',
    });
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