import { describe, expect, it } from 'vitest';

import { rational } from '../math/rational';
import { analyzeQuadraticForm } from '../math/quadraticForm';
import {
  MAX_DOMAIN_RADIUS,
  MIN_DOMAIN_RADIUS,
  DEFAULT_VERTICAL_DISPLAY_SCALE,
  SURFACE_SEGMENTS,
  SURFACE_VERTEX_COUNT,
  computeDomainRadius,
  createSurfaceAxisTraces,
  createSurfaceColors,
  createSurfaceGeometry,
  evaluateQuadratic,
  matrixToNumeric,
  principalAxisDirections,
} from '../plot/surfaceGeometry';
import type { SymmetricMatrix2 } from '../types';

const matrix = (a: bigint, b: bigint, c: bigint): SymmetricMatrix2 => ({
  a: rational(a),
  b: rational(b),
  c: rational(c),
});

const allFinite = (values: ArrayLike<number>): boolean =>
  Array.from(values).every(Number.isFinite);

describe('quadratic surface geometry', () => {
  it('evaluates the symmetric cross term as 2bxy', () => {
    const numeric = matrixToNumeric({
      a: rational(3n, 2n),
      b: rational(-2n, 3n),
      c: rational(5n),
    });

    expect(evaluateQuadratic(numeric, 2, -3)).toBeCloseTo(59);
  });

  it('uses the specified eigenvalue fit and clamps its domain', () => {
    expect(computeDomainRadius([1, -1])).toBeCloseTo(Math.sqrt(1.4));
    expect(computeDomainRadius([0, 0])).toBe(MAX_DOMAIN_RADIUS);
    expect(computeDomainRadius([0.01, 0])).toBe(MAX_DOMAIN_RADIUS);
    expect(computeDomainRadius([1_000, -2])).toBe(MIN_DOMAIN_RADIUS);
  });

  it('maps the principal angle to an orthonormal x-prime/y-prime basis', () => {
    const angle = Math.PI / 6;
    const { u, v } = principalAxisDirections(angle);

    expect(u[0]).toBeCloseTo(Math.sqrt(3) / 2);
    expect(u[1]).toBeCloseTo(0.5);
    expect(v[0]).toBeCloseTo(-0.5);
    expect(v[1]).toBeCloseTo(Math.sqrt(3) / 2);
    expect(u[0] * v[0] + u[1] * v[1]).toBeCloseTo(0);
    expect(Math.hypot(...u)).toBeCloseTo(1);
    expect(Math.hypot(...v)).toBeCloseTo(1);
    expect(() => principalAxisDirections(Number.NaN)).toThrow(/finite/);
  });

  it('aligns x-prime/y-prime with the ordered eigenvectors of a non-diagonal matrix', () => {
    const analysis = analyzeQuadraticForm(matrix(2n, 1n, 0n));
    const { u, v } = principalAxisDirections(analysis.principalAngle);
    const applyMatrix = ([x, y]: readonly [number, number]): readonly [number, number] => [
      2 * x + y,
      x,
    ];
    const appliedU = applyMatrix(u);
    const appliedV = applyMatrix(v);

    expect(appliedU[0]).toBeCloseTo(analysis.eigenvalues[0] * u[0]);
    expect(appliedU[1]).toBeCloseTo(analysis.eigenvalues[0] * u[1]);
    expect(appliedV[0]).toBeCloseTo(analysis.eigenvalues[1] * v[0]);
    expect(appliedV[1]).toBeCloseTo(analysis.eigenvalues[1] * v[1]);
  });

  it('samples all four axis traces directly on omega over the disk diameter', () => {
    const analysis = analyzeQuadraticForm(matrix(2n, 1n, -1n));
    const traces = createSurfaceAxisTraces(analysis, {
      segments: 16,
      verticalScale: 0.4,
    });
    const numeric = matrixToNumeric(analysis.matrix);

    for (const trace of [traces.x, traces.y, traces.xPrime, traces.yPrime]) {
      expect(trace.positions).toHaveLength((traces.segments + 1) * 3);
      expect(allFinite(trace.positions)).toBe(true);
      for (let offset = 0; offset < trace.positions.length; offset += 3) {
        const x = trace.positions[offset];
        const displayHeight = trace.positions[offset + 1];
        const y = -trace.positions[offset + 2];
        expect(displayHeight).toBeCloseTo(
          evaluateQuadratic(numeric, x, y) * traces.verticalScale,
          5,
        );
      }

      const finalOffset = trace.positions.length - 3;
      expect(Math.hypot(trace.positions[0], trace.positions[2])).toBeCloseTo(
        traces.domainRadius,
        5,
      );
      expect(Math.hypot(
        trace.positions[finalOffset],
        trace.positions[finalOffset + 2],
      )).toBeCloseTo(traces.domainRadius, 5);

      const originOffset = (traces.segments / 2) * 3;
      expect(
        Array.from(trace.positions.slice(originOffset, originOffset + 3))
          .every((value) => value === 0),
      ).toBe(true);
    }

    expect(traces.x.direction).toEqual([1, 0]);
    expect(traces.y.direction).toEqual([0, 1]);
    expect(traces.verticalScale).toBe(0.4);
    expect(traces.domainRadius).toBeCloseTo(computeDomainRadius(analysis.eigenvalues));
  });

  it('keeps coincident original and principal traces exact for a diagonal form', () => {
    const analysis = analyzeQuadraticForm(matrix(2n, 0n, -1n));
    const traces = createSurfaceAxisTraces(analysis, { segments: 16 });
    const numericallyIdentical = (
      first: ArrayLike<number>,
      second: ArrayLike<number>,
    ): boolean => first.length === second.length
      && Array.from(first).every((value, index) => value === Number(second[index]));

    expect(analysis.principalAngle).toBe(0);
    expect(numericallyIdentical(traces.x.positions, traces.xPrime.positions)).toBe(true);
    expect(numericallyIdentical(traces.y.positions, traces.yPrime.positions)).toBe(true);
  });

  it('restricts the principal traces to their ordered eigenvalue parabolas', () => {
    const analysis = analyzeQuadraticForm(matrix(2n, 1n, 0n));
    const traces = createSurfaceAxisTraces(analysis, {
      segments: 12,
      domainRadius: 2,
      verticalScale: 0.5,
    });
    const expectedDirections = principalAxisDirections(analysis.principalAngle);

    expect(traces.xPrime.direction[0]).toBeCloseTo(expectedDirections.u[0]);
    expect(traces.xPrime.direction[1]).toBeCloseTo(expectedDirections.u[1]);
    expect(traces.yPrime.direction[0]).toBeCloseTo(expectedDirections.v[0]);
    expect(traces.yPrime.direction[1]).toBeCloseTo(expectedDirections.v[1]);

    for (const [trace, eigenvalue] of [
      [traces.xPrime, analysis.eigenvalues[0]],
      [traces.yPrime, analysis.eigenvalues[1]],
    ] as const) {
      for (let offset = 0; offset < trace.positions.length; offset += 3) {
        const x = trace.positions[offset];
        const y = -trace.positions[offset + 2];
        const t = x * trace.direction[0] + y * trace.direction[1];
        expect(trace.positions[offset + 1]).toBeCloseTo(
          eigenvalue * t * t * traces.verticalScale,
          5,
        );
      }
    }
  });

  it('rotates principal surface traces covariantly for equivalent saddles', () => {
    const diagonal = analyzeQuadraticForm(matrix(1n, 0n, -1n));
    const rotated = analyzeQuadraticForm(matrix(0n, 1n, 0n));
    const diagonalTraces = createSurfaceAxisTraces(diagonal, { segments: 18 });
    const rotatedTraces = createSurfaceAxisTraces(rotated, { segments: 18 });
    const angle = rotated.principalAngle - diagonal.principalAngle;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);

    for (const key of ['xPrime', 'yPrime'] as const) {
      const source = diagonalTraces[key].positions;
      const target = rotatedTraces[key].positions;
      expect(target).toHaveLength(source.length);
      for (let offset = 0; offset < source.length; offset += 3) {
        const sourceX = source[offset];
        const sourceHeight = source[offset + 1];
        const sourceZ = source[offset + 2];
        expect(target[offset]).toBeCloseTo(cosine * sourceX + sine * sourceZ, 5);
        expect(target[offset + 1]).toBeCloseTo(sourceHeight, 5);
        expect(target[offset + 2]).toBeCloseTo(-sine * sourceX + cosine * sourceZ, 5);
      }
    }
  });

  it('validates explicit surface-axis trace sampling options', () => {
    const analysis = analyzeQuadraticForm(matrix(1n, 0n, 1n));

    expect(() => createSurfaceAxisTraces(analysis, { segments: 0 })).toThrow(
      /positive integer/,
    );
    expect(() => createSurfaceAxisTraces(analysis, { domainRadius: 0 })).toThrow(
      /greater than zero/,
    );
    expect(() => createSurfaceAxisTraces(analysis, { verticalScale: 1.01 })).toThrow(
      /at most one/,
    );
  });

  it('creates the default finite 81 by 81 mesh and sampled wire grid', () => {
    const geometry = createSurfaceGeometry(matrix(1n, 0n, 1n), [1, 1]);

    expect(geometry.segments).toBe(SURFACE_SEGMENTS);
    expect(geometry.positions).toHaveLength(SURFACE_VERTEX_COUNT * 3);
    expect(geometry.colors).toHaveLength(SURFACE_VERTEX_COUNT * 3);
    expect(geometry.indices).toHaveLength(SURFACE_SEGMENTS ** 2 * 6);
    // 11 selected grid lines in each direction, 80 independent segments each.
    expect(geometry.wirePositions).toHaveLength(11 * 2 * 80 * 2 * 3);
    expect(allFinite(geometry.positions)).toBe(true);
    expect(allFinite(geometry.colors)).toBe(true);
    expect(allFinite(geometry.wirePositions)).toBe(true);
    expect(Math.max(...geometry.indices)).toBeLessThan(SURFACE_VERTEX_COUNT);
  });

  it('maps mathematical (x,y,omega) to scene (x,omega,-y)', () => {
    const geometry = createSurfaceGeometry(matrix(1n, 0n, 1n), [1, 1]);
    const width = SURFACE_SEGMENTS + 1;
    const centerOffset = (40 * width + 40) * 3;

    expect(
      Array.from(geometry.positions.slice(centerOffset, centerOffset + 3))
        .every((value) => value === 0),
    ).toBe(true);
    // The former square corner maps to the circular boundary at 225 degrees.
    expect(geometry.positions[0]).toBeCloseTo(-Math.sqrt(0.7));
    expect(geometry.positions[1]).toBeCloseTo(1.4 * DEFAULT_VERTICAL_DISPLAY_SCALE);
    expect(geometry.positions[2]).toBeCloseTo(Math.sqrt(0.7));
    expect(geometry.minHeight).toBe(0);
    expect(geometry.maxHeight).toBeCloseTo(1.4 * DEFAULT_VERTICAL_DISPLAY_SCALE);
    expect(geometry.mathematicalMaxHeight).toBeCloseTo(1.4);
  });

  it('embeds the mathematical x/y axes as a right-handed frame with positive omega', () => {
    const analysis = analyzeQuadraticForm(matrix(0n, 0n, 0n));
    const traces = createSurfaceAxisTraces(analysis, {
      segments: 2,
      domainRadius: 1,
    });
    const positiveEndpoint = 2 * 3;
    const sceneX = Array.from(
      traces.x.positions.slice(positiveEndpoint, positiveEndpoint + 3),
    );
    const sceneY = Array.from(
      traces.y.positions.slice(positiveEndpoint, positiveEndpoint + 3),
    );
    const cross = [
      sceneX[1] * sceneY[2] - sceneX[2] * sceneY[1],
      sceneX[2] * sceneY[0] - sceneX[0] * sceneY[2],
      sceneX[0] * sceneY[1] - sceneX[1] * sceneY[0],
    ];

    for (const [actual, expected] of [
      [sceneX, [1, 0, 0]],
      [sceneY, [0, 0, -1]],
      [cross, [0, 1, 0]],
    ] as const) {
      actual.forEach((value, index) => {
        expect(value).toBeCloseTo(expected[index]);
      });
    }
  });

  it('winds a flat surface toward positive scene y/omega after the y reflection', () => {
    const geometry = createSurfaceGeometry(matrix(0n, 0n, 0n), [0, 0], {
      segments: 4,
      wireStride: 1,
    });
    const [first, second, third] = geometry.indices;
    const vertex = (index: number): readonly [number, number, number] => {
      const offset = index * 3;
      return [
        geometry.positions[offset],
        geometry.positions[offset + 1],
        geometry.positions[offset + 2],
      ];
    };
    const a = vertex(first);
    const b = vertex(second);
    const c = vertex(third);
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normalY = ab[2] * ac[0] - ab[0] * ac[2];

    expect(normalY).toBeGreaterThan(0);
  });

  it('maps the square parameter boundary to one circular model domain', () => {
    const segments = 20;
    const geometry = createSurfaceGeometry(matrix(1n, 0n, 1n), [1, 1], {
      segments,
    });
    const width = segments + 1;
    const boundaryIndices = new Set<number>();
    for (let index = 0; index <= segments; index += 1) {
      boundaryIndices.add(index);
      boundaryIndices.add(segments * width + index);
      boundaryIndices.add(index * width);
      boundaryIndices.add(index * width + segments);
    }

    for (const vertexIndex of boundaryIndices) {
      const offset = vertexIndex * 3;
      expect(Math.hypot(
        geometry.positions[offset],
        geometry.positions[offset + 2],
      )).toBeCloseTo(geometry.domainRadius, 5);
    }

    for (let offset = 0; offset < geometry.positions.length; offset += 3) {
      expect(Math.hypot(
        geometry.positions[offset],
        geometry.positions[offset + 2],
      )).toBeLessThanOrEqual(geometry.domainRadius + 1e-6);
    }
  });

  it('captures positive and negative saddle heights without NaNs', () => {
    const geometry = createSurfaceGeometry(
      {
        a: rational(0n),
        b: rational(1n, 2n),
        c: rational(0n),
      },
      [0.5, -0.5],
    );

    expect(geometry.domainRadius).toBeCloseTo(Math.sqrt(2.8));
    expect(geometry.minHeight).toBeCloseTo(-1.4 * DEFAULT_VERTICAL_DISPLAY_SCALE);
    expect(geometry.maxHeight).toBeCloseTo(1.4 * DEFAULT_VERTICAL_DISPLAY_SCALE);
    expect(allFinite(geometry.positions)).toBe(true);
  });

  it('renders orthogonally similar saddles identically up to their in-plane rotation', () => {
    const diagonal = analyzeQuadraticForm(matrix(1n, 0n, -1n));
    const rotated = analyzeQuadraticForm(matrix(0n, 1n, 0n));
    const diagonalGeometry = createSurfaceGeometry(diagonal, { segments: 20 });
    const rotatedGeometry = createSurfaceGeometry(rotated, { segments: 20 });
    const angle = rotated.principalAngle - diagonal.principalAngle;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);

    const expectRotatedTriples = (
      source: ArrayLike<number>,
      target: ArrayLike<number>,
    ): void => {
      expect(target.length).toBe(source.length);
      for (let offset = 0; offset < source.length; offset += 3) {
        const sourceX = Number(source[offset]);
        const sourceHeight = Number(source[offset + 1]);
        const sourceZ = Number(source[offset + 2]);
        expect(Number(target[offset])).toBeCloseTo(
          cosine * sourceX + sine * sourceZ,
          5,
        );
        expect(Number(target[offset + 1])).toBeCloseTo(sourceHeight, 5);
        expect(Number(target[offset + 2])).toBeCloseTo(
          -sine * sourceX + cosine * sourceZ,
          5,
        );
      }
    };

    expect(rotated.eigenvalues[0]).toBeCloseTo(diagonal.eigenvalues[0]);
    expect(rotated.eigenvalues[1]).toBeCloseTo(diagonal.eigenvalues[1]);
    expect(angle).toBeCloseTo(Math.PI / 4);
    expect(rotatedGeometry.domainRadius).toBeCloseTo(diagonalGeometry.domainRadius);
    expect(rotatedGeometry.minHeight).toBeCloseTo(diagonalGeometry.minHeight);
    expect(rotatedGeometry.maxHeight).toBeCloseTo(diagonalGeometry.maxHeight);
    expect(rotatedGeometry.indices).toEqual(diagonalGeometry.indices);
    expectRotatedTriples(diagonalGeometry.positions, rotatedGeometry.positions);
    expectRotatedTriples(diagonalGeometry.wirePositions, rotatedGeometry.wirePositions);
    expect(rotatedGeometry.colors).toHaveLength(diagonalGeometry.colors.length);
    for (let index = 0; index < diagonalGeometry.colors.length; index += 1) {
      expect(rotatedGeometry.colors[index]).toBeCloseTo(
        diagonalGeometry.colors[index],
        5,
      );
    }
  });

  it('applies one explicit vertical scale to mesh, wire, and height bounds', () => {
    const geometry = createSurfaceGeometry(
      matrix(1n, 0n, 1n),
      [1, 1],
      { verticalScale: 0.5 },
    );
    const wireHeights = Array.from(geometry.wirePositions).filter(
      (_value, index) => index % 3 === 1,
    );

    expect(geometry.verticalScale).toBe(0.5);
    expect(geometry.mathematicalMinHeight).toBe(0);
    expect(geometry.mathematicalMaxHeight).toBeCloseTo(1.4);
    expect(geometry.minHeight).toBe(0);
    expect(geometry.maxHeight).toBeCloseTo(0.7);
    expect(Math.max(...wireHeights)).toBeCloseTo(0.7);
    expect(() => createSurfaceGeometry(matrix(1n, 0n, 1n), [1, 1], {
      verticalScale: 0,
    })).toThrow(/greater than zero/);
    expect(() => createSurfaceGeometry(matrix(1n, 0n, 1n), [1, 1], {
      verticalScale: 1.01,
    })).toThrow(/at most one/);
  });

  it('keeps normalized vertex colors invariant under vertical display scaling', () => {
    const unscaled = createSurfaceGeometry(matrix(1n, 0n, -1n), [1, -1], {
      verticalScale: 1,
    });
    const scaled = createSurfaceGeometry(matrix(1n, 0n, -1n), [1, -1], {
      verticalScale: 0.6,
    });

    expect(scaled.colors).toHaveLength(unscaled.colors.length);
    for (let index = 0; index < scaled.colors.length; index += 1) {
      expect(scaled.colors[index]).toBeCloseTo(unscaled.colors[index], 5);
    }
  });

  it('renders the zero form as a neutral plane over the maximum domain', () => {
    const geometry = createSurfaceGeometry(matrix(0n, 0n, 0n), [0, 0]);

    expect(geometry.domainRadius).toBe(MAX_DOMAIN_RADIUS);
    expect(geometry.minHeight).toBe(0);
    expect(geometry.maxHeight).toBe(0);
    expect(new Set(geometry.colors).size).toBe(3);
    expect(geometry.colors[0]).toBeCloseTo(0.2);
    expect(geometry.colors[1]).toBeCloseTo(0.72);
    expect(geometry.colors[2]).toBeCloseTo(0.65);
  });

  it('allows theme colors to be regenerated from retained positions', () => {
    const positions = new Float32Array([0, -2, 0, 0, 0, 0, 0, 2, 0]);
    const colors = createSurfaceColors(positions, {
      negative: [1, 0, 0],
      neutral: [0.5, 0.5, 0.5],
      positive: [0, 0, 1],
    });

    expect(Array.from(colors)).toEqual([
      1, 0, 0,
      0.5, 0.5, 0.5,
      0, 0, 1,
    ]);
  });

  it('uses separate signed middle and high colors as height increases', () => {
    const positions = new Float32Array([
      0, -4, 0,
      0, -1, 0,
      0, 0, 0,
      0, 1, 0,
      0, 4, 0,
    ]);
    const colors = createSurfaceColors(positions, {
      negative: [1, 0, 0],
      negativeHigh: [0.5, 0, 0],
      neutral: [0.5, 0.5, 0.5],
      positive: [0, 0, 1],
      positiveHigh: [0, 1, 0],
    });

    expect(Array.from(colors)).toEqual([
      0.5, 0, 0,
      1, 0, 0,
      0.5, 0.5, 0.5,
      0, 0, 1,
      0, 1, 0,
    ]);
  });

  it('eases across the full neutral, middle, and extreme height range', () => {
    const positions = new Float32Array([
      0, 0, 0,
      0, 1, 0,
      0, 4, 0,
      0, 16, 0,
      0, 36, 0,
      0, 64, 0,
    ]);
    const colors = createSurfaceColors(positions, {
      negative: [0, 0, 0],
      neutral: [0, 0, 0],
      positive: [0, 0, 1],
      positiveHigh: [1, 0, 0],
    });

    expect(Array.from(colors)).toEqual([
      0, 0, 0,
      0, 0, 0.15625,
      0, 0, 0.5,
      0, 0, 1,
      0.5, 0, 0.5,
      1, 0, 0,
    ]);
  });

  it('rejects values that cannot produce finite renderer geometry', () => {
    expect(() =>
      createSurfaceGeometry(
        {
          // Finite as a JavaScript Number, but not representable by the
          // Float32 buffers consumed by WebGL.
          a: rational(10n ** 100n),
          b: rational(0n),
          c: rational(1n),
        },
        [1, 1],
      ),
    ).toThrow(/finite/);
    expect(() => computeDomainRadius([Number.POSITIVE_INFINITY, 1])).toThrow(/finite/);
  });
});
