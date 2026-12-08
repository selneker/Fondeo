import { MobileOperator } from '@prisma/client';

/**
 * Phase-1 SMS parser for the dedicated phone. Formats confirmed by the founder on real
 * messages (numbers masked there):
 * - Orange: "Vous avez recu un transfert de 42000Ar venant du 034… Nouveau Solde: …Ar.
 *   Trans Id: PP261207.0744.1234."
 * - MVola: "65 900 Ar recu de <nom> 034… le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar.
 *   Ref 1217721001"
 * It extracts the first amount in Ar/MGA/Ariary and the first phone number; anything that
 * does not carry the documented markers is UNKNOWN, never guessed.
 */
export type SmsParseStatus = 'PARSED' | 'UNKNOWN' | 'IGNORED';

export interface SmsParseResult {
  status: SmsParseStatus;
  operator?: MobileOperator;
  payerNumber?: string;
  amount?: string;
  transactionRef?: string;
  reason?: string;
}

const SENDER_WHITELIST: Record<string, MobileOperator> = {
  mvola: 'MVOLA',
  orangemoney: 'ORANGE_MONEY',
};

/** Whitelist lookup on a whitespace-free, lowercase sender. Only the two operators match. */
export function normalizeSender(sender: string): MobileOperator | null {
  return SENDER_WHITELIST[sender.replace(/\s+/g, '').toLowerCase()] ?? null;
}

/** Digits-only MSISDN; a `+261` international prefix is folded to the local `0` form. */
export function normalizeMsisdn(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('261') && digits.length === 12) return `0${digits.slice(3)}`;
  return digits;
}

/** First amount followed by a Malagasy currency marker; thousands separators are dropped. */
function extractAmount(message: string): string | null {
  const match = /(\d[\d\s.,]*)\s*(?:ar\b|mga\b|ariary\b)/i.exec(message);
  if (!match) return null;
  const digits = match[1].replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

/** First local or +261 phone number in the message. */
function extractPhone(message: string): string | null {
  const match = /(?:\+?261|0)\d(?:[\s.-]?\d){7,9}/.exec(message);
  return match ? normalizeMsisdn(match[0]) : null;
}

function extractTransId(message: string): string | null {
  const match = /trans\s*id\s*[:#]?\s*([A-Za-z0-9._-]{4,40})/i.exec(message);
  return match ? cleanRef(match[1]) : null;
}

/** MVola ends with "Ref 1217721001"; a sentence period may follow the reference. */
function extractRef(message: string): string | null {
  const match = /\bref\b\s*[:#]?\s*([A-Za-z0-9._-]{4,40})/i.exec(message);
  return match ? cleanRef(match[1]) : null;
}

/** Dots inside a reference are meaningful; only a trailing sentence punctuation is dropped. */
function cleanRef(value: string): string {
  return value.replace(/[._-]+$/, '');
}

function fold(message: string): string {
  return message.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function parseSms(input: { sender: string; message: string }): SmsParseResult {
  const operator = normalizeSender(input.sender);
  if (!operator) return { status: 'IGNORED', reason: 'SENDER_NOT_ALLOWED' };

  const payerNumber = extractPhone(input.message) ?? undefined;
  const amount = extractAmount(input.message) ?? undefined;
  const unparsed: SmsParseResult = { status: 'UNKNOWN', operator, payerNumber, amount, reason: 'UNPARSED_BODY' };
  if (!payerNumber || !amount) return unparsed;

  if (operator === 'ORANGE_MONEY') {
    const transactionRef = extractTransId(input.message);
    if (!transactionRef) return unparsed;
    return { status: 'PARSED', operator, payerNumber, amount, transactionRef };
  }

  // MVola: the documented receipt and deposit wordings, reference after "Ref".
  if (!/recu|depot/.test(fold(input.message))) return unparsed;
  const transactionRef = extractRef(input.message) ?? undefined;
  return { status: 'PARSED', operator, payerNumber, amount, transactionRef };
}
