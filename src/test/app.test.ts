import { describe, expect, it } from "vitest";

import { statusClassFor } from "../app";

describe("app presentation helpers", () => {
  it.each([
    ["elliptic-paraboloid-up", "is-positive"],
    ["elliptic-paraboloid-down", "is-negative"],
    ["hyperbolic-paraboloid", "is-indefinite"],
    ["parabolic-cylinder-up", "is-semidefinite"],
    ["parabolic-cylinder-down", "is-semidefinite"],
    ["plane", "is-zero"],
  ] as const)("maps %s to its accessible status style", (kind, expected) => {
    expect(statusClassFor(kind)).toBe(expected);
  });
});
