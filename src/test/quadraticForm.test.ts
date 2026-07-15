import { describe, expect, it } from "vitest";
import {
  analyzeQuadraticForm,
  determinantOf,
  formatExactPrincipalFormTex,
  signatureOf,
  suggestedDomainRadius,
} from "../math/quadraticForm";
import { rational } from "../math/rational";
import type { SymmetricMatrix2 } from "../types";

function diagonal(a: bigint, c: bigint): SymmetricMatrix2 {
  return { a: rational(a), b: rational(0n), c: rational(c) };
}

describe("quadratic-form analysis", () => {
  it.each([
    [diagonal(1n, 2n), [2, 0, 0, 2], "elliptic-paraboloid-up", "Positive definite"],
    [diagonal(-1n, -2n), [0, 2, 0, -2], "elliptic-paraboloid-down", "Negative definite"],
    [diagonal(1n, -2n), [1, 1, 0, 0], "hyperbolic-paraboloid", "Indefinite"],
    [diagonal(3n, 0n), [1, 0, 1, 1], "parabolic-cylinder-up", "Positive semidefinite"],
    [diagonal(-3n, 0n), [0, 1, 1, -1], "parabolic-cylinder-down", "Negative semidefinite"],
    [diagonal(0n, 0n), [0, 0, 2, 0], "plane", "Zero form"],
  ] as const)("classifies every inertia class", (matrix, inertia, kind, definiteness) => {
    const analysis = analyzeQuadraticForm(matrix);
    expect([
      analysis.signature.positive,
      analysis.signature.negative,
      analysis.signature.zero,
      analysis.signature.value,
    ]).toEqual(inertia);
    expect(analysis.surfaceKind).toBe(kind);
    expect(analysis.definiteness).toBe(definiteness);
  });

  it("classifies a rotated rank-one matrix as a parabolic cylinder", () => {
    const analysis = analyzeQuadraticForm({
      a: rational(1n),
      b: rational(1n),
      c: rational(1n),
    });
    expect(analysis.signature).toEqual({ positive: 1, negative: 0, zero: 1, value: 1 });
    expect(analysis.determinant).toEqual(rational(0n));
  });

  it("uses exact arithmetic on fractions arbitrarily close to singular", () => {
    const epsilon = rational(1n, 10n ** 400n);
    const justPositive = {
      a: rational(1n),
      b: rational(1n),
      c: rational(epsilon.denominator + epsilon.numerator, epsilon.denominator),
    };
    const justIndefinite = {
      a: rational(1n),
      b: rational(1n),
      c: rational(epsilon.denominator - epsilon.numerator, epsilon.denominator),
    };

    expect(determinantOf(justPositive)).toEqual(epsilon);
    expect(signatureOf(justPositive)).toEqual({ positive: 2, negative: 0, zero: 0, value: 2 });
    expect(determinantOf(justIndefinite)).toEqual({
      numerator: -epsilon.numerator,
      denominator: epsilon.denominator,
    });
    expect(signatureOf(justIndefinite)).toEqual({
      positive: 1,
      negative: 1,
      zero: 0,
      value: 0,
    });
  });

  it("computes numerical eigenvalues and the principal-axis angle for presentation", () => {
    const analysis = analyzeQuadraticForm({
      a: rational(2n),
      b: rational(1n),
      c: rational(2n),
    });
    expect(analysis.eigenvalues[0]).toBeCloseTo(3);
    expect(analysis.eigenvalues[1]).toBeCloseTo(1);
    expect(analysis.principalAngle).toBeCloseTo(Math.PI / 4);
    expect(analysis.polynomial.plain).toBe("2x² + 2xy + 2y²");
  });

  it("rejects entries or eigenvalues that cannot become finite numbers", () => {
    const enormous = rational(10n ** 400n);
    expect(() =>
      analyzeQuadraticForm({ a: enormous, b: rational(0n), c: rational(1n) }),
    ).toThrow(/finite|large/i);

    expect(() =>
      analyzeQuadraticForm({ a: rational(10n ** 42n), b: rational(0n), c: rational(1n) }),
    ).toThrow(/large to render/i);

    const maximum = rational(17_976_931_348_623_157n * 10n ** 292n);
    expect(() => analyzeQuadraticForm({ a: maximum, b: maximum, c: maximum })).toThrow(
      /eigenvalues/i,
    );

    const underflow = rational(1n, 10n ** 400n);
    expect(() =>
      analyzeQuadraticForm({ a: underflow, b: rational(0n), c: rational(1n) }),
    ).toThrow(/small to render/i);
  });

  it("uses the shared auto-fit formula", () => {
    expect(suggestedDomainRadius([0, 0])).toBe(3.75);
    expect(suggestedDomainRadius([1, -1])).toBeCloseTo(Math.sqrt(1.4));
    expect(suggestedDomainRadius([1_000, 1])).toBe(0.05);
    expect(suggestedDomainRadius([0.001, 0])).toBe(3.75);
  });

  describe("exact principal-form formatting", () => {
    it("simplifies the identity matrix", () => {
      expect(formatExactPrincipalFormTex(diagonal(1n, 1n))).toBe(
        "\\omega(x',y')={x'}^{2} + {y'}^{2}",
      );
    });

    it("simplifies a saddle without approximate coefficients", () => {
      expect(formatExactPrincipalFormTex(diagonal(1n, -1n))).toBe(
        "\\omega(x',y')={x'}^{2} - {y'}^{2}",
      );
    });

    it("diagonalizes the default non-diagonal saddle to coefficients +1 and -1", () => {
      expect(
        formatExactPrincipalFormTex({
          a: rational(0n),
          b: rational(1n),
          c: rational(0n),
        }),
      ).toBe("\\omega(x',y')={x'}^{2} - {y'}^{2}");
    });

    it("simplifies an exactly diagonalizable rotated form", () => {
      expect(
        formatExactPrincipalFormTex({
          a: rational(2n),
          b: rational(1n),
          c: rational(2n),
        }),
      ).toBe("\\omega(x',y')=3{x'}^{2} + {y'}^{2}");
    });

    it("formats the zero form exactly", () => {
      expect(formatExactPrincipalFormTex(diagonal(0n, 0n))).toBe("\\omega(x',y')=0");
    });

    it("retains exact radicals for irrational eigenvalues", () => {
      expect(
        formatExactPrincipalFormTex({
          a: rational(1n),
          b: rational(1n),
          c: rational(0n),
        }),
      ).toBe(
        "\\begin{aligned}\\omega(x',y')&=\\lambda_{+}{x'}^{2}+\\lambda_{-}{y'}^{2}\\\\" +
          "\\lambda_{\\pm}&=\\frac{1\\pm\\sqrt{5}}{2}\\end{aligned}",
      );
    });
  });
});
