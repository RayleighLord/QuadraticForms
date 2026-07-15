import type {
  QuadraticAnalysis,
  Rational,
  Signature,
  SurfaceKind,
  SymmetricMatrix2,
} from "../types";
import { formatPolynomial } from "./polynomial";
import {
  ONE,
  TWO,
  absoluteValue,
  add,
  divide,
  equals,
  isZero,
  multiply,
  rational,
  sign,
  subtract,
  toNumber,
  toTeX as rationalToTeX,
} from "./rational";

const SURFACE_DETAILS: Record<
  SurfaceKind,
  { readonly name: string; readonly definiteness: string }
> = {
  "elliptic-paraboloid-up": {
    name: "Upward elliptic paraboloid",
    definiteness: "Positive definite",
  },
  "elliptic-paraboloid-down": {
    name: "Downward elliptic paraboloid",
    definiteness: "Negative definite",
  },
  "hyperbolic-paraboloid": {
    name: "Hyperbolic paraboloid (saddle)",
    definiteness: "Indefinite",
  },
  "parabolic-cylinder-up": {
    name: "Upward parabolic cylinder",
    definiteness: "Positive semidefinite",
  },
  "parabolic-cylinder-down": {
    name: "Downward parabolic cylinder",
    definiteness: "Negative semidefinite",
  },
  plane: {
    name: "Plane",
    definiteness: "Zero form",
  },
};

// Three.js uploads the generated position buffer as Float32 values. Keeping a
// little headroom also prevents interpolation/normal calculations overflowing.
const SAFE_FLOAT32_HEIGHT = 3e38;

function normalizedMatrix(matrix: SymmetricMatrix2): SymmetricMatrix2 {
  return Object.freeze({
    a: rational(matrix.a.numerator, matrix.a.denominator),
    b: rational(matrix.b.numerator, matrix.b.denominator),
    c: rational(matrix.c.numerator, matrix.c.denominator),
  });
}

export function determinantOf(matrix: SymmetricMatrix2): Rational {
  return subtract(multiply(matrix.a, matrix.c), multiply(matrix.b, matrix.b));
}

export function traceOf(matrix: SymmetricMatrix2): Rational {
  return add(matrix.a, matrix.c);
}

/** Return the floor of the square root of a non-negative bigint. */
function integerSquareRoot(value: bigint): bigint {
  if (value < 0n) {
    throw new RangeError("Cannot take the square root of a negative integer.");
  }
  if (value < 2n) {
    return value;
  }

  const bitLength = value.toString(2).length;
  let current = 1n << BigInt(Math.ceil(bitLength / 2));

  while (true) {
    const next = (current + value / current) / 2n;
    if (next >= current) {
      return current;
    }
    current = next;
  }
}

function exactRationalSquareRoot(value: Rational): Rational | null {
  if (value.numerator < 0n) {
    return null;
  }

  const numeratorRoot = integerSquareRoot(value.numerator);
  const denominatorRoot = integerSquareRoot(value.denominator);
  if (
    numeratorRoot * numeratorRoot !== value.numerator ||
    denominatorRoot * denominatorRoot !== value.denominator
  ) {
    return null;
  }

  return rational(numeratorRoot, denominatorRoot);
}

function exactDiscriminant(matrix: SymmetricMatrix2): Rational {
  const diagonalGap = subtract(matrix.a, matrix.c);
  return add(
    multiply(diagonalGap, diagonalGap),
    multiply(rational(4n), multiply(matrix.b, matrix.b)),
  );
}

function formatPrincipalTerm(
  coefficient: Rational,
  variable: string,
): { readonly body: string; readonly negative: boolean } | null {
  if (isZero(coefficient)) {
    return null;
  }

  const magnitude = absoluteValue(coefficient);
  const scalar = equals(magnitude, ONE) ? "" : rationalToTeX(magnitude);
  return { body: `${scalar}${variable}`, negative: sign(coefficient) < 0 };
}

function formatRationalPrincipalForm(larger: Rational, smaller: Rational): string {
  const terms = [
    formatPrincipalTerm(larger, "{x'}^{2}"),
    formatPrincipalTerm(smaller, "{y'}^{2}"),
  ].filter((term): term is NonNullable<typeof term> => term !== null);

  if (terms.length === 0) {
    return "\\omega(x',y')=0";
  }

  const polynomial = terms
    .map((term, index) => {
      if (index === 0) {
        return `${term.negative ? "-" : ""}${term.body}`;
      }
      return `${term.negative ? " - " : " + "}${term.body}`;
    })
    .join("");
  return `\\omega(x',y')=${polynomial}`;
}

/**
 * Format the principal-axis form without using numerical eigenvalue approximations.
 * Rational eigenvalues are simplified directly; irrational ones retain an exact radical.
 */
export function formatExactPrincipalFormTex(input: SymmetricMatrix2): string {
  const matrix = normalizedMatrix(input);
  const trace = traceOf(matrix);
  const discriminant = exactDiscriminant(matrix);
  const squareRoot = exactRationalSquareRoot(discriminant);

  if (squareRoot !== null) {
    const larger = divide(add(trace, squareRoot), TWO);
    const smaller = divide(subtract(trace, squareRoot), TWO);
    return formatRationalPrincipalForm(larger, smaller);
  }

  return (
    "\\begin{aligned}" +
    "\\omega(x',y')&=\\lambda_{+}{x'}^{2}+\\lambda_{-}{y'}^{2}\\\\" +
    `\\lambda_{\\pm}&=\\frac{${rationalToTeX(trace)}\\pm` +
    `\\sqrt{${rationalToTeX(discriminant)}}}{2}` +
    "\\end{aligned}"
  );
}

/** Compute inertia using exact trace and determinant signs. */
export function signatureOf(matrix: SymmetricMatrix2): Signature {
  const determinantSign = sign(determinantOf(matrix));
  const traceSign = sign(traceOf(matrix));

  let positive: number;
  let negative: number;
  let zero: number;

  if (determinantSign < 0) {
    positive = 1;
    negative = 1;
    zero = 0;
  } else if (determinantSign > 0 && traceSign > 0) {
    positive = 2;
    negative = 0;
    zero = 0;
  } else if (determinantSign > 0 && traceSign < 0) {
    positive = 0;
    negative = 2;
    zero = 0;
  } else if (determinantSign === 0 && traceSign > 0) {
    positive = 1;
    negative = 0;
    zero = 1;
  } else if (determinantSign === 0 && traceSign < 0) {
    positive = 0;
    negative = 1;
    zero = 1;
  } else if (determinantSign === 0 && traceSign === 0) {
    positive = 0;
    negative = 0;
    zero = 2;
  } else {
    // A real symmetric 2x2 matrix cannot have det > 0 and trace = 0.
    throw new RangeError("The supplied entries do not describe a real symmetric matrix.");
  }

  return Object.freeze({ positive, negative, zero, value: positive - negative });
}

export function surfaceKindOf(signature: Signature): SurfaceKind {
  if (signature.positive === 2) return "elliptic-paraboloid-up";
  if (signature.negative === 2) return "elliptic-paraboloid-down";
  if (signature.positive === 1 && signature.negative === 1) {
    return "hyperbolic-paraboloid";
  }
  if (signature.positive === 1 && signature.zero === 1) {
    return "parabolic-cylinder-up";
  }
  if (signature.negative === 1 && signature.zero === 1) {
    return "parabolic-cylinder-down";
  }
  return "plane";
}

function finiteEntry(value: Rational, label: string): number {
  const converted = toNumber(value);
  if (!Number.isFinite(converted)) {
    throw new RangeError(`${label} is too large to render as a finite number.`);
  }
  if (value.numerator !== 0n && converted === 0) {
    throw new RangeError(`${label} is too small to render faithfully.`);
  }
  return converted;
}

function numericalEigensystem(
  matrix: SymmetricMatrix2,
): { eigenvalues: readonly [number, number]; principalAngle: number } {
  const a = finiteEntry(matrix.a, "Matrix entry a");
  const b = finiteEntry(matrix.b, "Matrix entry b");
  const c = finiteEntry(matrix.c, "Matrix entry c");
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));

  if (scale === 0) {
    return { eigenvalues: Object.freeze([0, 0]), principalAngle: 0 };
  }

  const scaledA = a / scale;
  const scaledB = b / scale;
  const scaledC = c / scale;
  const scaledTrace = scaledA + scaledC;
  const gap = Math.hypot(scaledA - scaledC, 2 * scaledB);
  const larger = ((scaledTrace + gap) / 2) * scale;
  const smaller = ((scaledTrace - gap) / 2) * scale;

  if (!Number.isFinite(larger) || !Number.isFinite(smaller)) {
    throw new RangeError("The matrix eigenvalues are too large to render.");
  }

  return {
    eigenvalues: Object.freeze([larger, smaller]),
    principalAngle: gap === 0 ? 0 : 0.5 * Math.atan2(2 * scaledB, scaledA - scaledC),
  };
}

export function suggestedDomainRadius(eigenvalues: readonly [number, number]): number {
  const largestMagnitude = Math.max(Math.abs(eigenvalues[0]), Math.abs(eigenvalues[1]));
  if (largestMagnitude === 0) {
    return 3.75;
  }

  const radius = Math.sqrt(2.8 / (2 * largestMagnitude));
  return Math.min(3.75, Math.max(0.05, radius));
}

function assertRenderableSurface(matrix: SymmetricMatrix2, domainRadius: number): void {
  const a = Math.abs(finiteEntry(matrix.a, "Matrix entry a"));
  const b = Math.abs(finiteEntry(matrix.b, "Matrix entry b"));
  const c = Math.abs(finiteEntry(matrix.c, "Matrix entry c"));
  // Safe upper bound for |a*x² + 2b*xy + c*y²| over the square domain.
  const heightBound = (a + 2 * b + c) * domainRadius * domainRadius;
  if (!Number.isFinite(heightBound) || heightBound > SAFE_FLOAT32_HEIGHT) {
    throw new RangeError("The quadratic form is too large to render as a surface.");
  }
}

export function analyzeQuadraticForm(input: SymmetricMatrix2): QuadraticAnalysis {
  const matrix = normalizedMatrix(input);
  const trace = traceOf(matrix);
  const determinant = determinantOf(matrix);
  const signature = signatureOf(matrix);
  const surfaceKind = surfaceKindOf(signature);
  const details = SURFACE_DETAILS[surfaceKind];
  const { eigenvalues, principalAngle } = numericalEigensystem(matrix);
  const domainRadius = suggestedDomainRadius(eigenvalues);
  assertRenderableSurface(matrix, domainRadius);

  return Object.freeze({
    matrix,
    trace,
    determinant,
    signature,
    eigenvalues,
    principalAngle,
    surfaceKind,
    surfaceName: details.name,
    definiteness: details.definiteness,
    polynomial: formatPolynomial(matrix),
    domainRadius,
  });
}

export const analyze = analyzeQuadraticForm;
