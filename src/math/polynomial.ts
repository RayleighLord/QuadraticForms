import type { FormattedPolynomial, Rational, SymmetricMatrix2 } from "../types";
import {
  ONE,
  absoluteValue,
  add,
  equals,
  isZero,
  sign,
  toString as rationalToString,
  toTeX as rationalToTeX,
} from "./rational";

function formatTerm(
  coefficient: Rational,
  variable: string,
  texVariable: string,
): { plain: string; tex: string; negative: boolean } | null {
  if (isZero(coefficient)) {
    return null;
  }

  const magnitude = absoluteValue(coefficient);
  const omitOne = equals(magnitude, ONE);
  return {
    plain: `${omitOne ? "" : rationalToString(magnitude)}${variable}`,
    tex: `${omitOne ? "" : rationalToTeX(magnitude)}${texVariable}`,
    negative: sign(coefficient) < 0,
  };
}

/** Canonically format z = a x² + 2b xy + c y². */
export function formatPolynomial(matrix: SymmetricMatrix2): FormattedPolynomial {
  const candidates = [
    formatTerm(matrix.a, "x²", "x^{2}"),
    formatTerm(add(matrix.b, matrix.b), "xy", "xy"),
    formatTerm(matrix.c, "y²", "y^{2}"),
  ].filter((term): term is NonNullable<typeof term> => term !== null);

  if (candidates.length === 0) {
    return Object.freeze({ plain: "0", tex: "0" });
  }

  let plain = "";
  let tex = "";
  candidates.forEach((term, index) => {
    if (index === 0) {
      plain += term.negative ? `-${term.plain}` : term.plain;
      tex += term.negative ? `-${term.tex}` : term.tex;
      return;
    }
    plain += term.negative ? ` - ${term.plain}` : ` + ${term.plain}`;
    tex += term.negative ? ` - ${term.tex}` : ` + ${term.tex}`;
  });

  return Object.freeze({ plain, tex });
}

export const formatNormalizedPolynomial = formatPolynomial;
