import { describe, expect, it } from 'vitest';
import { convertRating, formatRating, isValidRating } from './convert';
import { LocalizedError, msg } from './i18n';
import { SCALES } from './scales';

const { halfStarsOf5, integersOf10, halfPointsOf10 } = SCALES;

describe('convertRating', () => {
  it('convertit 3,5/5 en 7/10 exactement', () => {
    expect(convertRating(3.5, halfStarsOf5, integersOf10)).toEqual({ value: 7, exact: true, raw: 7 });
  });

  it('is exact both ways between 0.5–5 and 1–10, for every value', () => {
    for (let v = 0.5; v <= 5; v += 0.5) {
      const there = convertRating(v, halfStarsOf5, integersOf10);
      expect(there.exact).toBe(true);
      expect(convertRating(there.value, integersOf10, halfStarsOf5)).toMatchObject({ value: v, exact: true });
    }
  });

  it('rounds 7.5/10 (half points) to nearest, half up, and says so', () => {
    expect(convertRating(7.5, halfPointsOf10, integersOf10)).toEqual({
      value: 8,
      exact: false,
      raw: 7.5,
      rule: msg('round.nearest'),
    });
  });

  it('follows the round-down and round-up modes', () => {
    expect(convertRating(7.5, halfPointsOf10, integersOf10, 'down').value).toBe(7);
    expect(convertRating(7.5, halfPointsOf10, integersOf10, 'up').value).toBe(8);
    expect(convertRating(7.5, halfPointsOf10, halfStarsOf5, 'nearest')).toMatchObject({ value: 4, raw: 3.75 });
    expect(convertRating(7.5, halfPointsOf10, halfStarsOf5, 'down').value).toBe(3.5);
  });

  it('clamps a rating below the destination minimum', () => {
    expect(convertRating(0.5, halfPointsOf10, integersOf10)).toEqual({
      value: 1,
      exact: false,
      raw: 0.5,
      rule: msg('round.clamped', { min: 1, max: 10 }),
    });
  });

  it('rejects a rating outside the original scale', () => {
    expect(() => convertRating(6, halfStarsOf5, integersOf10)).toThrow(LocalizedError);
    expect(() => convertRating(3.3, halfStarsOf5, integersOf10)).toThrow(LocalizedError);
    expect(() => convertRating(Number.NaN, halfStarsOf5, integersOf10)).toThrow(LocalizedError);
  });

  it('produces no floating-point error', () => {
    expect(convertRating(0.5, halfStarsOf5, halfPointsOf10)).toMatchObject({ value: 1, exact: true });
    expect(convertRating(3, integersOf10, halfPointsOf10)).toMatchObject({ value: 3, exact: true });
  });
});

describe('isValidRating', () => {
  it('checks bounds and step', () => {
    expect(isValidRating(0.5, halfStarsOf5)).toBe(true);
    expect(isValidRating(0, halfStarsOf5)).toBe(false);
    expect(isValidRating(4.5, integersOf10)).toBe(false);
  });
});

describe('formatRating', () => {
  it('uses the decimal comma in French', () => {
    expect(formatRating(3.5, halfStarsOf5)).toBe('3,5/5');
  });
});
