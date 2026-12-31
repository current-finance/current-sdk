import { Decimal } from '../decimal';

describe('Decimal.fromString', () => {
  it('keeps the sign on negative values', () => {
    expect(Decimal.fromString('-1.5').toString()).toBe('-1.5');
    expect(Decimal.fromString('-0.5').toString()).toBe('-0.5');
    expect(Decimal.fromString('-0.000001').raw).toBe(-1_000_000_000_000n);
  });

  it('parses scientific notation, as produced by Number#toString for small prices', () => {
    expect(Decimal.fromString('1e-7').toString()).toBe('0.0000001');
    expect(Decimal.fromString((0.0000001).toString()).toString()).toBe('0.0000001');
    expect(Decimal.fromString('1.5e3').toString()).toBe('1500');
    expect(Decimal.fromString('-2.5E-3').toString()).toBe('-0.0025');
  });

  it('still parses plain values', () => {
    expect(Decimal.fromString('0').toString()).toBe('0');
    expect(Decimal.fromString('.5').toString()).toBe('0.5');
    expect(Decimal.fromString('5.').toString()).toBe('5');
    expect(Decimal.fromString('1000000').toString()).toBe('1000000');
    expect(Decimal.fromString(' 1.5 ').toString()).toBe('1.5');
  });

  it('truncates beyond 18 decimal places', () => {
    expect(Decimal.fromString('0.1234567890123456789').toString()).toBe(
      '0.123456789012345678',
    );
  });

  it('rejects malformed values instead of silently misparsing them', () => {
    for (const bad of ['', 'abc', '1.2.3', '1e', '--1', 'NaN', 'Infinity']) {
      expect(() => Decimal.fromString(bad)).toThrow('Invalid decimal string');
    }
  });
});

describe('Decimal.fromNumber', () => {
  it('does not lose precision by scaling the float', () => {
    expect(Decimal.fromNumber(123456789.123456789).toString()).toBe(
      '123456789.12345679',
    );
    expect(Decimal.fromNumber(0.0000001).toString()).toBe('0.0000001');
    expect(Decimal.fromNumber(-1.5).toString()).toBe('-1.5');
  });

  it('rejects non-finite values', () => {
    expect(() => Decimal.fromNumber(Number.NaN)).toThrow('Invalid decimal number');
    expect(() => Decimal.fromNumber(Number.POSITIVE_INFINITY)).toThrow(
      'Invalid decimal number',
    );
  });
});

describe('Decimal.floor', () => {
  it('floors negative values away from zero', () => {
    expect(Decimal.fromString('-1.5').floor()).toBe(-2n);
    expect(Decimal.fromString('-0.5').floor()).toBe(-1n);
    expect(Decimal.fromString('-2').floor()).toBe(-2n);
    expect(Decimal.fromString('1.5').floor()).toBe(1n);
  });
});
