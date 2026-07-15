import type { QuadraticAnalysis, SymmetricMatrix2 } from '../types';
import { toNumber } from '../math/rational';

export const SURFACE_SEGMENTS = 80;
export const SURFACE_VERTEX_COUNT = (SURFACE_SEGMENTS + 1) ** 2;
export const MIN_DOMAIN_RADIUS = 0.05;
export const MAX_DOMAIN_RADIUS = 3.75;
/** Compress omega only for display; exact analysis and the x/y domain stay unchanged. */
export const DEFAULT_VERTICAL_DISPLAY_SCALE = 0.6;

export type Rgb = readonly [red: number, green: number, blue: number];

export interface SurfaceColorRamp {
  readonly positive: Rgb;
  readonly negative: Rgb;
  readonly neutral: Rgb;
  readonly positiveHigh?: Rgb;
  readonly negativeHigh?: Rgb;
}

export interface NumericSymmetricMatrix2 {
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

export interface PrincipalAxisDirections {
  /** Direction components are expressed in mathematical (x, y) coordinates. */
  readonly u: readonly [x: number, y: number];
  readonly v: readonly [x: number, y: number];
}

export interface SurfaceGeometryOptions {
  /** Defaults to 80, producing the application's 81 by 81 surface mesh. */
  readonly segments?: number;
  /** Add one wire line every N mesh intervals. Defaults to 8. */
  readonly wireStride?: number;
  readonly colorRamp?: SurfaceColorRamp;
  readonly verticalScale?: number;
}

export interface SurfaceGeometryData {
  /** Scene coordinates use (mathematical x, scaled omega(x,y), -mathematical y). */
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
  /** Independent line-segment endpoints, also in scene coordinates. */
  readonly wirePositions: Float32Array;
  readonly segments: number;
  readonly domainRadius: number;
  readonly verticalScale: number;
  /** Display-space heights after applying verticalScale. */
  readonly minHeight: number;
  readonly maxHeight: number;
  readonly maxAbsHeight: number;
  readonly mathematicalMinHeight: number;
  readonly mathematicalMaxHeight: number;
}

export type SurfaceAxisTraceId = 'x' | 'y' | 'xPrime' | 'yPrime';

export interface SurfaceAxisTrace {
  readonly id: SurfaceAxisTraceId;
  /** Unit direction in mathematical (x, y) coordinates. */
  readonly direction: readonly [x: number, y: number];
  /** Ordered polyline vertices in scene coordinates (x, scaled omega, -y). */
  readonly positions: Float32Array;
}

export interface SurfaceAxisTraceOptions {
  /** Number of line intervals per trace. Defaults to SURFACE_SEGMENTS. */
  readonly segments?: number;
  /** Defaults to the circular surface domain derived from the eigenvalues. */
  readonly domainRadius?: number;
  /** Defaults to DEFAULT_VERTICAL_DISPLAY_SCALE. */
  readonly verticalScale?: number;
}

export interface SurfaceAxisTraceData {
  readonly x: SurfaceAxisTrace;
  readonly y: SurfaceAxisTrace;
  readonly xPrime: SurfaceAxisTrace;
  readonly yPrime: SurfaceAxisTrace;
  readonly segments: number;
  readonly domainRadius: number;
  readonly verticalScale: number;
}

export const DEFAULT_SURFACE_COLOR_RAMP: SurfaceColorRamp = {
  positive: [0.08, 0.64, 1],
  negative: [1, 0.2, 0.35],
  neutral: [0.2, 0.72, 0.65],
  positiveHigh: [0.45, 0.1, 1],
  negativeHigh: [1, 0.62, 0.05],
};

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

const assertFinite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number.`);
  }

  return value;
};

export function matrixToNumeric(matrix: SymmetricMatrix2): NumericSymmetricMatrix2 {
  return {
    a: assertFinite(toNumber(matrix.a), 'Matrix entry a'),
    b: assertFinite(toNumber(matrix.b), 'Matrix entry b'),
    c: assertFinite(toNumber(matrix.c), 'Matrix entry c'),
  };
}

export function evaluateQuadratic(
  matrix: NumericSymmetricMatrix2,
  x: number,
  y: number,
): number {
  return matrix.a * x * x + 2 * matrix.b * x * y + matrix.c * y * y;
}

/** Unit eigenvector directions associated with a principal-axis angle. */
export function principalAxisDirections(angle: number): PrincipalAxisDirections {
  assertFinite(angle, 'Principal-axis angle');
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {
    u: [cosine, sine],
    v: [-sine, cosine],
  };
}

/**
 * Sample the restrictions of omega to the original and principal coordinate
 * axes. All four traces share the same diameter of the circular model domain
 * and sit directly on the displayed surface; any visual lift belongs in the
 * retained renderer rather than this mathematical geometry.
 */
export function createSurfaceAxisTraces(
  analysis: QuadraticAnalysis,
  options: SurfaceAxisTraceOptions = {},
): SurfaceAxisTraceData {
  const segments = options.segments ?? SURFACE_SEGMENTS;
  if (!Number.isInteger(segments) || segments < 1) {
    throw new RangeError('Surface axis trace segments must be a positive integer.');
  }

  const domainRadius = assertFinite(
    options.domainRadius ?? computeDomainRadius(analysis.eigenvalues),
    'Surface axis trace domain radius',
  );
  if (domainRadius <= 0) {
    throw new RangeError('Surface axis trace domain radius must be greater than zero.');
  }

  const verticalScale = assertFinite(
    options.verticalScale ?? DEFAULT_VERTICAL_DISPLAY_SCALE,
    'Surface axis trace vertical scale',
  );
  if (verticalScale <= 0 || verticalScale > 1) {
    throw new RangeError(
      'Surface axis trace vertical scale must be greater than zero and at most one.',
    );
  }

  const matrix = matrixToNumeric(analysis.matrix);
  const { u, v } = principalAxisDirections(analysis.principalAngle);
  const createTrace = (
    id: SurfaceAxisTraceId,
    direction: readonly [x: number, y: number],
  ): SurfaceAxisTrace => {
    const positions = new Float32Array((segments + 1) * 3);
    for (let index = 0; index <= segments; index += 1) {
      const t = -domainRadius + (2 * domainRadius * index) / segments;
      const x = direction[0] * t;
      const y = direction[1] * t;
      const height = assertFinite(
        evaluateQuadratic(matrix, x, y) * verticalScale,
        `Computed ${id} axis trace height`,
      );
      const offset = index * 3;
      positions[offset] = x;
      positions[offset + 1] = height;
      positions[offset + 2] = -y;
      if (
        !Number.isFinite(positions[offset])
        || !Number.isFinite(positions[offset + 1])
        || !Number.isFinite(positions[offset + 2])
      ) {
        throw new RangeError(`Computed ${id} axis trace must fit finite renderer buffers.`);
      }
    }

    return { id, direction, positions };
  };

  return {
    x: createTrace('x', [1, 0]),
    y: createTrace('y', [0, 1]),
    xPrime: createTrace('xPrime', u),
    yPrime: createTrace('yPrime', v),
    segments,
    domainRadius,
    verticalScale,
  };
}

/**
 * Choose the radius of the shared circular x/y domain. The historical factor
 * caps the unconstrained spectral height at about 1.4 (before the display-only
 * omega compression), keeping the patch compact vertically. The disk also
 * makes the visible crop invariant under orthogonal changes of coordinates.
 */
export function computeDomainRadius(eigenvalues: readonly number[]): number {
  if (eigenvalues.some((value) => !Number.isFinite(value))) {
    throw new RangeError('Eigenvalues must be finite numbers.');
  }

  const maxAbsEigenvalue = eigenvalues.reduce(
    (largest, value) => Math.max(largest, Math.abs(value)),
    0,
  );

  if (maxAbsEigenvalue === 0) {
    return MAX_DOMAIN_RADIUS;
  }

  return clamp(
    Math.sqrt(2.8 / (2 * maxAbsEigenvalue)),
    MIN_DOMAIN_RADIUS,
    MAX_DOMAIN_RADIUS,
  );
}

export const domainRadiusForEigenvalues = computeDomainRadius;

function validateColorRamp(ramp: SurfaceColorRamp): void {
  for (const [name, color] of Object.entries(ramp) as Array<
    [keyof SurfaceColorRamp, Rgb | undefined]
  >) {
    if (color === undefined) {
      continue;
    }
    if (color.length !== 3 || color.some((channel) => !Number.isFinite(channel))) {
      throw new RangeError(`Surface ${name} color must contain three finite channels.`);
    }
  }
}

function mix(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}

function smoothStep(amount: number): number {
  return amount * amount * (3 - 2 * amount);
}

/** Rebuild vertex colors from scene-space positions, useful after a theme change. */
export function createSurfaceColors(
  positions: ArrayLike<number>,
  colorRamp: SurfaceColorRamp = DEFAULT_SURFACE_COLOR_RAMP,
): Float32Array {
  if (positions.length % 3 !== 0) {
    throw new RangeError('Position data must contain complete xyz triples.');
  }
  validateColorRamp(colorRamp);

  let maxAbsHeight = 0;
  for (let offset = 1; offset < positions.length; offset += 3) {
    const height = assertFinite(Number(positions[offset]), 'Surface height');
    maxAbsHeight = Math.max(maxAbsHeight, Math.abs(height));
  }

  const colors = new Float32Array(positions.length);
  for (let offset = 0; offset < positions.length; offset += 3) {
    const height = Number(positions[offset + 1]);
    const middle = height < 0 ? colorRamp.negative : colorRamp.positive;
    const high = height < 0 ? colorRamp.negativeHigh : colorRamp.positiveHigh;
    // The square root keeps near-zero curvature visible without creating a hard
    // seam along omega = 0.
    const amount = maxAbsHeight === 0 ? 0 : Math.sqrt(Math.abs(height) / maxAbsHeight);

    const highStage = high !== undefined && amount > 0.5;
    const start = highStage ? middle : colorRamp.neutral;
    const end = highStage ? high : middle;
    const linearStageAmount = high
      ? amount > 0.5
        ? (amount - 0.5) * 2
        : amount * 2
      : amount;
    // Ease into and out of each stop. This keeps a visibly neutral band around
    // z = 0 while still giving the mid and extreme heights distinct colors.
    const stageAmount = smoothStep(linearStageAmount);

    colors[offset] = mix(start[0], end[0], stageAmount);
    colors[offset + 1] = mix(start[1], end[1], stageAmount);
    colors[offset + 2] = mix(start[2], end[2], stageAmount);
  }

  return colors;
}

function createWirePositions(
  matrix: NumericSymmetricMatrix2,
  radius: number,
  segments: number,
  stride: number,
  verticalScale: number,
  principalAngle: number,
): Float32Array {
  const selected: number[] = [];
  for (let index = 0; index <= segments; index += stride) {
    selected.push(index);
  }
  if (selected[selected.length - 1] !== segments) {
    selected.push(segments);
  }

  const values: number[] = [];
  const step = 2 / segments;
  const appendSegment = (s0: number, t0: number, s1: number, t1: number): void => {
    const [x0, y0] = mapSquareToRotatedDisk(s0, t0, radius, principalAngle);
    const [x1, y1] = mapSquareToRotatedDisk(s1, t1, radius, principalAngle);
    values.push(
      x0,
      evaluateQuadratic(matrix, x0, y0) * verticalScale,
      -y0,
      x1,
      evaluateQuadratic(matrix, x1, y1) * verticalScale,
      -y1,
    );
  };

  for (const selectedIndex of selected) {
    const fixed = -1 + selectedIndex * step;
    for (let index = 0; index < segments; index += 1) {
      const low = -1 + index * step;
      const high = low + step;
      appendSegment(low, fixed, high, fixed);
      appendSegment(fixed, low, fixed, high);
    }
  }

  return new Float32Array(values);
}

/**
 * Map a regular square parameter grid to a disk, then orient that disk with
 * the principal axes. The square-to-disk map sends every boundary point to
 * the same circle, avoiding the orientation-dependent clipping of an x/y
 * aligned square while retaining the stable mesh topology and smooth wire
 * grid used by the renderer.
 */
function mapSquareToRotatedDisk(
  s: number,
  t: number,
  radius: number,
  principalAngle: number,
): readonly [x: number, y: number] {
  const u = radius * s * Math.sqrt(Math.max(0, 1 - (t * t) / 2));
  const v = radius * t * Math.sqrt(Math.max(0, 1 - (s * s) / 2));
  const cosine = Math.cos(principalAngle);
  const sine = Math.sin(principalAngle);
  return [cosine * u - sine * v, sine * u + cosine * v];
}

function numericPrincipalAngle(matrix: NumericSymmetricMatrix2): number {
  const scale = Math.max(Math.abs(matrix.a), Math.abs(matrix.b), Math.abs(matrix.c));
  if (scale === 0) {
    return 0;
  }

  const scaledA = matrix.a / scale;
  const scaledB = matrix.b / scale;
  const scaledC = matrix.c / scale;
  const gap = Math.hypot(scaledA - scaledC, 2 * scaledB);
  return gap === 0 ? 0 : 0.5 * Math.atan2(2 * scaledB, scaledA - scaledC);
}

export function createSurfaceGeometry(
  matrixOrAnalysis: SymmetricMatrix2 | QuadraticAnalysis,
  eigenvaluesOrOptions?: readonly number[] | SurfaceGeometryOptions,
  maybeOptions: SurfaceGeometryOptions = {},
): SurfaceGeometryData {
  const isAnalysis = 'matrix' in matrixOrAnalysis;
  const matrix = isAnalysis ? matrixOrAnalysis.matrix : matrixOrAnalysis;
  const eigenvalues = isAnalysis
    ? matrixOrAnalysis.eigenvalues
    : Array.isArray(eigenvaluesOrOptions)
      ? eigenvaluesOrOptions
      : numericEigenvalues(matrixToNumeric(matrix));
  const options = (
    isAnalysis
      ? (eigenvaluesOrOptions ?? {})
      : Array.isArray(eigenvaluesOrOptions)
        ? maybeOptions
        : (eigenvaluesOrOptions ?? {})
  ) as SurfaceGeometryOptions;

  const segments = options.segments ?? SURFACE_SEGMENTS;
  const wireStride = options.wireStride ?? 8;
  const verticalScale = assertFinite(
    options.verticalScale ?? DEFAULT_VERTICAL_DISPLAY_SCALE,
    'Vertical display scale',
  );
  if (!Number.isInteger(segments) || segments < 2) {
    throw new RangeError('Surface segments must be an integer of at least 2.');
  }
  if (!Number.isInteger(wireStride) || wireStride < 1) {
    throw new RangeError('Wire stride must be a positive integer.');
  }
  if (verticalScale <= 0 || verticalScale > 1) {
    throw new RangeError('Vertical display scale must be greater than zero and at most one.');
  }

  const numericMatrix = matrixToNumeric(matrix);
  const principalAngle = assertFinite(
    isAnalysis ? matrixOrAnalysis.principalAngle : numericPrincipalAngle(numericMatrix),
    'Principal-axis angle',
  );
  const domainRadius = computeDomainRadius(eigenvalues);
  const width = segments + 1;
  const positions = new Float32Array(width * width * 3);
  const indices = new Uint32Array(segments * segments * 6);
  const step = 2 / segments;
  let minHeight = Number.POSITIVE_INFINITY;
  let maxHeight = Number.NEGATIVE_INFINITY;
  let mathematicalMinHeight = Number.POSITIVE_INFINITY;
  let mathematicalMaxHeight = Number.NEGATIVE_INFINITY;
  let positionOffset = 0;

  for (let yIndex = 0; yIndex <= segments; yIndex += 1) {
    const t = -1 + yIndex * step;
    for (let xIndex = 0; xIndex <= segments; xIndex += 1) {
      const s = -1 + xIndex * step;
      const [x, y] = mapSquareToRotatedDisk(
        s,
        t,
        domainRadius,
        principalAngle,
      );
      const mathematicalHeight = assertFinite(
        evaluateQuadratic(numericMatrix, x, y),
        'Computed surface height',
      );
      const height = assertFinite(
        mathematicalHeight * verticalScale,
        'Computed display height',
      );
      positions[positionOffset] = x;
      positions[positionOffset + 1] = height;
      positions[positionOffset + 2] = -y;
      positionOffset += 3;
      minHeight = Math.min(minHeight, height);
      maxHeight = Math.max(maxHeight, height);
      mathematicalMinHeight = Math.min(mathematicalMinHeight, mathematicalHeight);
      mathematicalMaxHeight = Math.max(mathematicalMaxHeight, mathematicalHeight);
    }
  }

  let indexOffset = 0;
  for (let yIndex = 0; yIndex < segments; yIndex += 1) {
    for (let xIndex = 0; xIndex < segments; xIndex += 1) {
      const lowerLeft = yIndex * width + xIndex;
      const lowerRight = lowerLeft + 1;
      const upperLeft = lowerLeft + width;
      const upperRight = upperLeft + 1;
      // Scene z is -mathematical y, so reverse the former winding to keep
      // front-face normals pointing toward positive omega (scene +y).
      indices[indexOffset] = lowerLeft;
      indices[indexOffset + 1] = lowerRight;
      indices[indexOffset + 2] = upperLeft;
      indices[indexOffset + 3] = lowerRight;
      indices[indexOffset + 4] = upperRight;
      indices[indexOffset + 5] = upperLeft;
      indexOffset += 6;
    }
  }

  return {
    positions,
    colors: createSurfaceColors(positions, options.colorRamp),
    indices,
    wirePositions: createWirePositions(
      numericMatrix,
      domainRadius,
      segments,
      wireStride,
      verticalScale,
      principalAngle,
    ),
    segments,
    domainRadius,
    verticalScale,
    minHeight,
    maxHeight,
    maxAbsHeight: Math.max(Math.abs(minHeight), Math.abs(maxHeight)),
    mathematicalMinHeight,
    mathematicalMaxHeight,
  };
}

function numericEigenvalues(matrix: NumericSymmetricMatrix2): readonly [number, number] {
  const trace = matrix.a + matrix.c;
  const discriminant = Math.hypot(matrix.a - matrix.c, 2 * matrix.b);
  return [(trace + discriminant) / 2, (trace - discriminant) / 2];
}
