import { describe, expect, it } from "vitest";
import {
  add,
  compare,
  divide,
  equals,
  multiply,
  negate,
  parseRational,
  rational,
  sign,
  subtract,
  toNumber,
  toString,
  toTeX,
} from "../math/rational";

describe("rational", () => {
  it("normalizes common factors, signs, and zero", () => {
    expect(rational(6n, -8n)).toEqual({ numerator: -3n, denominator: 4n });
    expect(rational(-6n, -8n)).toEqual({ numerator: 3n, denominator: 4n });
    expect(rational(0n, -999n)).toEqual({ numerator: 0n, denominator: 1n });
    expect(() => rational(1n, 0n)).toThrow(/denominator/i);
  });

  it.each([
    ["+12", 12n, 1n],
    ["-0.125", -1n, 8n],
    [".5", 1n, 2n],
    ["5.", 5n, 1n],
    [" -6 / 8 ", -3n, 4n],
    ["0.25/1.5", 1n, 6n],
  ])("parses %s exactly", (source, numerator, denominator) => {
    expect(parseRational(source)).toEqual({ numerator, denominator });
  });

  it.each(["", " ", "1 2", "1 . 2", "1e3", "Infinity", "NaN", "1/0", "1//2", "--2", "."])(
    "rejects malformed literal %s",
    (source) => {
      expect(() => parseRational(source)).toThrow();
    },
  );

  it("performs exact arithmetic", () => {
    const oneThird = rational(1n, 3n);
    const oneSixth = rational(1n, 6n);
    expect(add(oneThird, oneSixth)).toEqual(rational(1n, 2n));
    expect(subtract(oneThird, oneSixth)).toEqual(rational(1n, 6n));
    expect(multiply(oneThird, oneSixth)).toEqual(rational(1n, 18n));
    expect(divide(oneThird, oneSixth)).toEqual(rational(2n));
    expect(negate(oneThird)).toEqual(rational(-1n, 3n));
    expect(() => divide(oneThird, rational(0n))).toThrow(/zero/i);
  });

  it("compares values without floating-point conversion", () => {
    expect(compare(rational(1n, 3n), rational(2n, 6n))).toBe(0);
    expect(equals(rational(7n, 9n), rational(14n, 18n))).toBe(true);
    expect(sign(rational(-1n, 10n ** 500n))).toBe(-1);
  });

  it("converts huge but balanced ratios without Infinity/Infinity", () => {
    const denominator = 10n ** 500n + 7n;
    const value = rational(denominator + 1n, denominator);
    expect(toNumber(value)).toBeCloseTo(1);
    expect(toNumber(rational(10n ** 500n))).toBe(Number.POSITIVE_INFINITY);
  });

  it("formats plain text and TeX", () => {
    expect(toString(rational(-3n, 4n))).toBe("-3/4");
    expect(toTeX(rational(-3n, 4n))).toBe("-\\frac{3}{4}");
    expect(toTeX(rational(2n))).toBe("2");
  });
});
