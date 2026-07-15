import type { AppState, SymmetricMatrix2, ViewModel } from "../types";
import { analyzeQuadraticForm } from "../math/quadraticForm";
import { equals, rational, toString as rationalToString } from "../math/rational";

export type ViewModelListener = (viewModel: ViewModel) => void;

function initialExampleMatrix(): SymmetricMatrix2 {
  return Object.freeze({ a: rational(0n), b: rational(1n), c: rational(0n) });
}

function matricesEqual(left: SymmetricMatrix2, right: SymmetricMatrix2): boolean {
  return equals(left.a, right.a) && equals(left.b, right.b) && equals(left.c, right.c);
}

function createViewModel(state: AppState): ViewModel {
  return Object.freeze({
    state,
    matrix: state.matrix,
    analysis: state.analysis,
    matrixInput: Object.freeze({
      a: rationalToString(state.matrix.a),
      b: rationalToString(state.matrix.b),
      c: rationalToString(state.matrix.c),
    }),
  });
}

/** Owns the last successfully applied matrix and its derived exact analysis. */
export class QuadraticFormController {
  private state: AppState;
  private viewModel: ViewModel;
  private readonly listeners = new Set<ViewModelListener>();

  constructor(initialMatrix: SymmetricMatrix2 = initialExampleMatrix()) {
    const analysis = analyzeQuadraticForm(initialMatrix);
    this.state = Object.freeze({ matrix: analysis.matrix, analysis });
    this.viewModel = createViewModel(this.state);
  }

  getViewModel(): ViewModel {
    return this.viewModel;
  }

  /** Subscribe to future changes. Read getViewModel() once to render the initial state. */
  subscribe(listener: ViewModelListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Apply a matrix. Returns false and does not publish if it is exactly equivalent
   * to the current matrix. Invalid/non-renderable rationals throw before state changes.
   */
  setMatrix(matrix: SymmetricMatrix2): boolean {
    const analysis = analyzeQuadraticForm(matrix);
    if (matricesEqual(this.state.matrix, analysis.matrix)) {
      return false;
    }

    this.state = Object.freeze({ matrix: analysis.matrix, analysis });
    this.viewModel = createViewModel(this.state);
    this.publish();
    return true;
  }

  reset(): boolean {
    return this.setMatrix(initialExampleMatrix());
  }

  private publish(): void {
    for (const listener of [...this.listeners]) {
      listener(this.viewModel);
    }
  }
}

export { QuadraticFormController as AppController };
