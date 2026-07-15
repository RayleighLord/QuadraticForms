import { describe, expect, it } from "vitest";
import { formatPolynomial } from "../math/polynomial";
import { rational } from "../math/rational";

describe("quadratic polynomial formatter", () => {
  it("writes a canonical normalized polynomial in text and TeX", () => {
    expect(
      formatPolynomial({ a: rational(-1n), b: rational(1n, 4n), c: rational(-2n, 3n) }),
    ).toEqual({
      plain: "-x² + 1/2xy - 2/3y²",
      tex: "-x^{2} + \\frac{1}{2}xy - \\frac{2}{3}y^{2}",
    });
    expect(
      formatPolynomial({ a: rational(0n), b: rational(0n), c: rational(0n) }),
    ).toEqual({ plain: "0", tex: "0" });
  });
});
