import { describe, expect, it, vi } from "vitest";
import { rational } from "../math/rational";
import { QuadraticFormController } from "../ui/controller";

describe("QuadraticFormController", () => {
  it("starts at a non-diagonal saddle with principal coefficients +1 and -1", () => {
    const controller = new QuadraticFormController();
    const view = controller.getViewModel();

    expect(view.matrixInput).toEqual({ a: "0", b: "1", c: "0" });
    expect(view.analysis.polynomial.plain).toBe("2xy");
    expect(view.analysis.eigenvalues[0]).toBeCloseTo(1);
    expect(view.analysis.eigenvalues[1]).toBeCloseTo(-1);
    expect(view.analysis.signature).toEqual({ positive: 1, negative: 1, zero: 0, value: 0 });
    expect(view.analysis.surfaceKind).toBe("hyperbolic-paraboloid");
    expect(view.state.matrix).toBe(view.matrix);
    expect(view.state.analysis).toBe(view.analysis);
  });

  it("publishes one coherent view model after an actual change", () => {
    const controller = new QuadraticFormController();
    const listener = vi.fn();
    controller.subscribe(listener);

    const changed = controller.setMatrix({
      a: rational(1n),
      b: rational(2n),
      c: rational(-1n),
    });

    expect(changed).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0]).toBe(controller.getViewModel());
    expect(controller.getViewModel().analysis.surfaceKind).toBe("hyperbolic-paraboloid");
  });

  it("does not publish an exactly equivalent matrix", () => {
    const controller = new QuadraticFormController();
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(
      controller.setMatrix({
        a: rational(0n, 2n),
        b: rational(9n, 9n),
        c: rational(0n, 10n),
      }),
    ).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it("unsubscribes listeners", () => {
    const controller = new QuadraticFormController();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    unsubscribe();

    controller.setMatrix({ a: rational(-1n), b: rational(0n), c: rational(-1n) });
    expect(listener).not.toHaveBeenCalled();
  });

  it("resets to the default non-diagonal saddle only when needed", () => {
    const controller = new QuadraticFormController({
      a: rational(-1n),
      b: rational(0n),
      c: rational(-1n),
    });
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(controller.reset()).toBe(true);
    expect(controller.getViewModel().matrixInput).toEqual({ a: "0", b: "1", c: "0" });
    expect(controller.getViewModel().analysis.surfaceKind).toBe("hyperbolic-paraboloid");
    expect(controller.reset()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("preserves the last valid state when a matrix cannot be rendered", () => {
    const controller = new QuadraticFormController();
    const previous = controller.getViewModel();
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(() =>
      controller.setMatrix({
        a: rational(10n ** 400n),
        b: rational(0n),
        c: rational(1n),
      }),
    ).toThrow(/finite|large/i);
    expect(controller.getViewModel()).toBe(previous);
    expect(listener).not.toHaveBeenCalled();
  });
});
