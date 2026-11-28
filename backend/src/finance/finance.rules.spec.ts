import { createHash } from 'node:crypto';
import { formatInvoiceNumber, hashesMatch, payuRequestHash, payuResponseHash } from './finance.service';

const sha512 = (s: string) => createHash('sha512').update(s).digest('hex');
const fields = { txnid: 'TXN1', amount: '2598.00', productinfo: 'Desk Lamp', firstname: 'Pooja Patel', email: 'pooja@acme.com', udf1: 'order-1' };

describe('PayU hashes', () => {
  it('request hash matches the string PayU documents (built by hand here)', () => {
    // key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5|udf6|udf7|udf8|udf9|udf10|salt
    const expected = sha512('KEY|TXN1|2598.00|Desk Lamp|Pooja Patel|pooja@acme.com|order-1||||||||||SALT');
    expect(payuRequestHash('KEY', 'SALT', fields)).toBe(expected);
  });

  it('response (reverse) hash matches the documented order', () => {
    // salt|status|udf10|udf9|udf8|udf7|udf6|udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
    const expected = sha512('SALT|success||||||||||order-1|pooja@acme.com|Pooja Patel|Desk Lamp|2598.00|TXN1|KEY');
    expect(payuResponseHash('KEY', 'SALT', { ...fields, status: 'success' })).toBe(expected);
  });

  it('any tampered field breaks the callback hash', () => {
    const genuine = payuResponseHash('KEY', 'SALT', { ...fields, status: 'success' });
    expect(payuResponseHash('KEY', 'SALT', { ...fields, status: 'success', amount: '1.00' })).not.toBe(genuine); // cheaper amount
    expect(payuResponseHash('KEY', 'SALT', { ...fields, status: 'success', udf1: 'order-2' })).not.toBe(genuine); // another order
    expect(payuResponseHash('KEY', 'SALT', { ...fields, status: 'failure' })).not.toBe(genuine);
    expect(payuResponseHash('KEY', 'OTHER-SALT', { ...fields, status: 'success' })).not.toBe(genuine); // forger without the salt
  });

  it('hashesMatch is exact and copes with different lengths', () => {
    const h = payuRequestHash('KEY', 'SALT', fields);
    expect(hashesMatch(h, h)).toBe(true);
    expect(hashesMatch(h, h.slice(0, -1) + (h.endsWith('0') ? '1' : '0'))).toBe(false);
    expect(hashesMatch(h, 'short')).toBe(false); // timingSafeEqual would throw on unequal lengths
    expect(hashesMatch('', h)).toBe(false);
  });
});

describe('invoice numbers', () => {
  it('formats INV-<year>-<6 digits> and keeps growing past 6 digits', () => {
    expect(formatInvoiceNumber(1, 2026)).toBe('INV-2026-000001');
    expect(formatInvoiceNumber(BigInt(42), 2027)).toBe('INV-2027-000042');
    expect(formatInvoiceNumber(1234567, 2026)).toBe('INV-2026-1234567');
  });

  it('sorts correctly as text within a year (fixed width)', () => {
    const list = [12, 3, 100, 9].map((n) => formatInvoiceNumber(n, 2026));
    expect([...list].sort()).toEqual(['INV-2026-000003', 'INV-2026-000009', 'INV-2026-000012', 'INV-2026-000100']);
  });
});
