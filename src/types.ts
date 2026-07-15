/** An exact rational number, always stored in normalized form by the math API. */
export interface Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

/** The independent entries of the symmetric matrix [[a, b], [b, c]]. */
export interface SymmetricMatrix2<T = Rational> {
  readonly a: T;
  readonly b: T;
  readonly c: T;
}

/** Sylvester inertia together with the conventional scalar signature. */
export interface Signature {
  readonly positive: number;
  readonly negative: number;
  readonly zero: number;
  readonly value: number;
}

export type SurfaceKind =
  | "elliptic-paraboloid-up"
  | "elliptic-paraboloid-down"
  | "hyperbolic-paraboloid"
  | "parabolic-cylinder-up"
  | "parabolic-cylinder-down"
  | "plane";

export interface FormattedPolynomial {
  /** Canonical text using Unicode superscripts, suitable for descriptions. */
  readonly plain: string;
  /** Canonical TeX fragment, without display delimiters. */
  readonly tex: string;
}

export interface QuadraticAnalysis {
  readonly matrix: SymmetricMatrix2;
  readonly trace: Rational;
  readonly determinant: Rational;
  readonly signature: Signature;
  /** Numerical eigenvalues in descending order, used only for display/rendering. */
  readonly eigenvalues: readonly [number, number];
  /** Principal-axis angle in radians for the larger eigenvalue. */
  readonly principalAngle: number;
  readonly surfaceKind: SurfaceKind;
  readonly surfaceName: string;
  readonly definiteness: string;
  readonly polynomial: FormattedPolynomial;
  /** Half-width of the suggested square x-y plotting domain. */
  readonly domainRadius: number;
}

export interface AppState {
  readonly matrix: SymmetricMatrix2;
  readonly analysis: QuadraticAnalysis;
}

export interface MatrixInputView {
  readonly a: string;
  readonly b: string;
  readonly c: string;
}

export interface ViewModel {
  readonly state: AppState;
  /** Convenience aliases for consumers that do not need the whole state object. */
  readonly matrix: SymmetricMatrix2;
  readonly analysis: QuadraticAnalysis;
  readonly matrixInput: MatrixInputView;
}
