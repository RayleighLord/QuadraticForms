import type { Rational } from "../types";

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

export class RationalParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RationalParseError";
  }
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function gcd(left: bigint, right: bigint): bigint {
  let a = absolute(left);
  let b = absolute(right);

  while (b !== 0n) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }

  return a;
}

/** Create a normalized rational with a positive denominator. */
export function rational(numerator: bigint, denominator = 1n): Rational {
  if (denominator === 0n) {
    throw new RangeError("A rational denominator cannot be zero.");
  }

  if (numerator === 0n) {
    return Object.freeze({ numerator: 0n, denominator: 1n });
  }

  const divisor = gcd(numerator, denominator);
  const sign = denominator < 0n ? -1n : 1n;

  return Object.freeze({
    numerator: (sign * numerator) / divisor,
    denominator: absolute(denominator) / divisor,
  });
}

export const ZERO = rational(0n);
export const ONE = rational(1n);
export const TWO = rational(2n);

function parseDecimalLiteral(literal: string): Rational {
  if (!DECIMAL_PATTERN.test(literal)) {
    throw new RationalParseError(`Invalid rational number: "${literal}".`);
  }

  let sign = 1n;
  let unsigned = literal;
  if (unsigned.startsWith("-")) {
    sign = -1n;
    unsigned = unsigned.slice(1);
  } else if (unsigned.startsWith("+")) {
    unsigned = unsigned.slice(1);
  }

  const decimalIndex = unsigned.indexOf(".");
  if (decimalIndex === -1) {
    return rational(sign * BigInt(unsigned));
  }

  const whole = unsigned.slice(0, decimalIndex) || "0";
  const fraction = unsigned.slice(decimalIndex + 1);
  if (fraction.length === 0) {
    return rational(sign * BigInt(whole));
  }

  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole) * denominator + BigInt(fraction);
  return rational(sign * numerator, denominator);
}

/**
 * Parse a signed integer, finite decimal, or a ratio of two such literals.
 * Scientific notation and general arithmetic are intentionally not accepted.
 */
export function parseRational(input: string): Rational {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new RationalParseError("Enter a number.");
  }

  const slashCount = [...trimmed].filter((character) => character === "/").length;
  if (slashCount === 0) {
    return parseDecimalLiteral(trimmed);
  }
  if (slashCount !== 1) {
    throw new RationalParseError(`Invalid fraction: "${input.trim()}".`);
  }

  const [rawNumerator, rawDenominator] = trimmed.split("/");
  const numeratorLiteral = rawNumerator?.trim();
  const denominatorLiteral = rawDenominator?.trim();
  if (!numeratorLiteral || !denominatorLiteral) {
    throw new RationalParseError(`Invalid fraction: "${input.trim()}".`);
  }

  const numerator = parseDecimalLiteral(numeratorLiteral);
  const denominator = parseDecimalLiteral(denominatorLiteral);
  if (denominator.numerator === 0n) {
    throw new RationalParseError("A fraction denominator cannot be zero.");
  }

  return divide(numerator, denominator);
}

export function add(left: Rational, right: Rational): Rational {
  return rational(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

export function subtract(left: Rational, right: Rational): Rational {
  return rational(
    left.numerator * right.denominator - right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

export function multiply(left: Rational, right: Rational): Rational {
  return rational(left.numerator * right.numerator, left.denominator * right.denominator);
}

export function divide(left: Rational, right: Rational): Rational {
  if (right.numerator === 0n) {
    throw new RangeError("Cannot divide by zero.");
  }
  return rational(left.numerator * right.denominator, left.denominator * right.numerator);
}

export function negate(value: Rational): Rational {
  return rational(-value.numerator, value.denominator);
}

export function absoluteValue(value: Rational): Rational {
  return rational(absolute(value.numerator), value.denominator);
}

export function sign(value: Rational): -1 | 0 | 1 {
  return value.numerator < 0n ? -1 : value.numerator > 0n ? 1 : 0;
}

export function compare(left: Rational, right: Rational): -1 | 0 | 1 {
  return sign(subtract(left, right));
}

export function equals(left: Rational, right: Rational): boolean {
  return left.numerator * right.denominator === right.numerator * left.denominator;
}

export function isZero(value: Rational): boolean {
  return value.numerator === 0n;
}

/** Convert to a renderer-friendly number. The caller decides whether Infinity is valid. */
export function toNumber(value: Rational): number {
  if (value.numerator === 0n) {
    return 0;
  }

  const numeratorDigits = absolute(value.numerator).toString();
  const denominatorDigits = value.denominator.toString();
  const significantDigits = 17;
  const numeratorHead = numeratorDigits.slice(0, significantDigits);
  const denominatorHead = denominatorDigits.slice(0, significantDigits);
  const numeratorMantissa = Number(numeratorHead) / 10 ** (numeratorHead.length - 1);
  const denominatorMantissa = Number(denominatorHead) / 10 ** (denominatorHead.length - 1);
  const exponent = numeratorDigits.length - denominatorDigits.length;
  const unsigned = Number(`${numeratorMantissa / denominatorMantissa}e${exponent}`);

  return value.numerator < 0n ? -unsigned : unsigned;
}

export const rationalToNumber = toNumber;

export function toString(value: Rational): string {
  return value.denominator === 1n
    ? value.numerator.toString()
    : `${value.numerator}/${value.denominator}`;
}

export const rationalToString = toString;

export function toTeX(value: Rational): string {
  if (value.denominator === 1n) {
    return value.numerator.toString();
  }

  const numerator = absolute(value.numerator).toString();
  const fraction = `\\frac{${numerator}}{${value.denominator.toString()}}`;
  return value.numerator < 0n ? `-${fraction}` : fraction;
}

export const rationalToTeX = toTeX;
