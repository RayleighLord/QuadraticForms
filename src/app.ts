import katex from "katex";

import { formatExactPrincipalFormTex } from "./math/quadraticForm";
import { parseRational, toNumber } from "./math/rational";
import { QuadraticSurfaceRenderer } from "./plot/renderer";
import type {
  QuadraticAnalysis,
  Rational,
  SurfaceKind,
  SymmetricMatrix2,
  ViewModel,
} from "./types";
import { AppController } from "./ui/controller";

type Theme = "dark" | "light";

interface FieldTarget {
  input: HTMLInputElement;
  error: HTMLElement;
}

const THEME_STORAGE_KEY = "quadratic-form-theme";

const STATIC_MATH: Record<string, string> = {
  "omega-heading": "\\omega(\\vec{x})=\\vec{x}^{\\,T}A\\vec{x}",
  "matrix-prefix": "A=",
};

export function startApp(): void {
  renderStaticMath();

  const themeToggle = getElement<HTMLButtonElement>("theme-toggle");
  const themeToggleLabel = getElement<HTMLElement>("theme-toggle-label");
  const themeToggleIcon = getElement<HTMLElement>("theme-toggle-icon");
  let activeTheme = readStoredTheme();
  applyTheme(activeTheme, themeToggle, themeToggleLabel, themeToggleIcon);

  const stage = getElement<HTMLElement>("surface-stage");
  const renderer = new QuadraticSurfaceRenderer(stage);
  const controller = new AppController();
  const form = getElement<HTMLFormElement>("quadratic-form");
  const formError = getElement<HTMLElement>("form-error");
  const mirrorOutput = getElement<HTMLOutputElement>("matrix-b-mirror");
  const interactionStatus = getElement<HTMLElement>("interaction-status");
  const matrixFields = {
    a: fieldTarget("matrix-a"),
    b: fieldTarget("matrix-b"),
    c: fieldTarget("matrix-c"),
  };

  const renderViewModel = (viewModel: ViewModel): void => {
    syncInputs(viewModel, matrixFields, mirrorOutput);
    renderAnalysis(viewModel.analysis);
    renderer.render(viewModel);
  };

  controller.subscribe(renderViewModel);
  renderViewModel(controller.getViewModel());

  Object.values(matrixFields).forEach((target) => {
    target.input.addEventListener("input", () => {
      clearFieldError(target);
      formError.textContent = "";
      if (target === matrixFields.b) {
        mirrorOutput.value = target.input.value.trim() || "0";
      }
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearAllErrors(matrixFields, formError);

    const matrix = parseMatrixFields(matrixFields);
    if (!matrix) {
      formError.textContent = "The active surface was not changed.";
      announce(
        interactionStatus,
        "The matrix contains an invalid entry. The previous surface remains active.",
      );
      return;
    }

    try {
      const changed = controller.setMatrix(matrix);
      if (!changed) {
        renderViewModel(controller.getViewModel());
      }
      const analysis = controller.getViewModel().analysis;
      announce(
        interactionStatus,
        `${analysis.surfaceName}. Signature ${analysis.signature.positive}, ${analysis.signature.negative}.`,
      );
    } catch (error) {
      const message = errorMessage(error, "This form cannot be rendered safely.");
      formError.textContent = message;
      announce(
        interactionStatus,
        "The form could not be applied. The previous surface remains active.",
      );
    }
  });

  getElement<HTMLButtonElement>("reset-view-button").addEventListener("click", () => {
    renderer.resetView();
    announce(interactionStatus, "The three-dimensional view was reset.");
  });

  themeToggle.addEventListener("click", () => {
    activeTheme = activeTheme === "dark" ? "light" : "dark";
    applyTheme(activeTheme, themeToggle, themeToggleLabel, themeToggleIcon);
    storeTheme(activeTheme);
    window.requestAnimationFrame(() => renderer.syncTheme());
    announce(interactionStatus, `${activeTheme === "dark" ? "Dark" : "Light"} mode enabled.`);
  });

  window.addEventListener("beforeunload", () => renderer.destroy(), { once: true });
}

function parseMatrixFields(
  fields: Record<"a" | "b" | "c", FieldTarget>,
): SymmetricMatrix2 | null {
  const labels: Record<"a" | "b" | "c", string> = {
    a: "The upper-left entry",
    b: "The off-diagonal entry",
    c: "The lower-right entry",
  };
  const values = {} as Record<"a" | "b" | "c", Rational>;
  let valid = true;

  (Object.keys(fields) as Array<keyof typeof fields>).forEach((key) => {
    const target = fields[key];
    try {
      const value = parseRational(target.input.value);
      assertRenderableRational(value, labels[key]);
      values[key] = value;
    } catch (error) {
      valid = false;
      target.input.setAttribute("aria-invalid", "true");
      target.error.textContent = errorMessage(error, `${labels[key]} must be a number.`);
    }
  });

  return valid ? Object.freeze({ a: values.a, b: values.b, c: values.c }) : null;
}

function assertRenderableRational(value: Rational, label: string): void {
  const numeric = toNumber(value);
  if (!Number.isFinite(numeric)) {
    throw new RangeError(`${label} is too large to render.`);
  }
  if (value.numerator !== 0n && numeric === 0) {
    throw new RangeError(`${label} is too small to render faithfully.`);
  }
}

function renderAnalysis(analysis: QuadraticAnalysis): void {
  getElement<HTMLElement>("surface-name").textContent = analysis.surfaceName;

  const status = getElement<HTMLElement>("definiteness-chip");
  status.textContent = analysis.definiteness;
  status.className = `status-chip ${statusClassFor(analysis.surfaceKind)}`;

  const { positive, negative, zero } = analysis.signature;
  renderMath(
    getElement<HTMLElement>("signature-output"),
    `\\operatorname{sig}(\\omega)=(${positive},${negative})`,
  );
  renderMath(
    getElement<HTMLElement>("polynomial-output"),
    `z=\\omega(x,y)=${analysis.polynomial.tex}`,
  );
  renderMath(
    getElement<HTMLElement>("principal-form-output"),
    formatExactPrincipalFormTex(analysis.matrix),
    true,
  );

  const rank = positive + negative;
  getElement<HTMLElement>("rank-chip").textContent = `Rank ${rank}`;
  getElement<HTMLElement>("surface-description").textContent =
    `${analysis.surfaceName}, the graph of z equals ${analysis.polynomial.plain}. ` +
    `Its signature is ${positive}, ${negative}, with nullity ${zero}. ` +
    "All axes use solid lines. The x and y axes show the original coordinates; the x prime and y prime axes show the principal directions. " +
    "Four matching colored traces on the surface show the restriction of the form along those axes; traces coincide when their directions agree. " +
    "The omega direction is visually compressed for clarity. " +
    "Drag the graph to rotate it.";
}

export function statusClassFor(kind: SurfaceKind): string {
  if (kind === "elliptic-paraboloid-up") return "is-positive";
  if (kind === "elliptic-paraboloid-down") return "is-negative";
  if (kind === "hyperbolic-paraboloid") return "is-indefinite";
  if (kind === "plane") return "is-zero";
  return "is-semidefinite";
}

function syncInputs(
  viewModel: ViewModel,
  fields: Record<"a" | "b" | "c", FieldTarget>,
  mirror: HTMLOutputElement,
): void {
  fields.a.input.value = viewModel.matrixInput.a;
  fields.b.input.value = viewModel.matrixInput.b;
  fields.c.input.value = viewModel.matrixInput.c;
  mirror.value = viewModel.matrixInput.b;
}

function renderStaticMath(): void {
  Object.entries(STATIC_MATH).forEach(([id, tex]) => {
    renderMath(getElement<HTMLElement>(id), tex);
  });
}

function renderMath(element: HTMLElement, tex: string, displayMode = false): void {
  katex.render(tex, element, {
    displayMode,
    throwOnError: false,
    output: "htmlAndMathml",
    strict: "ignore",
  });
}

function fieldTarget(id: string): FieldTarget {
  return {
    input: getElement<HTMLInputElement>(id),
    error: getElement<HTMLElement>(`${id}-error`),
  };
}

function clearFieldError(target: FieldTarget): void {
  target.input.removeAttribute("aria-invalid");
  target.error.textContent = "";
}

function clearAllErrors(
  matrixFields: Record<"a" | "b" | "c", FieldTarget>,
  formError: HTMLElement,
): void {
  Object.values(matrixFields).forEach(clearFieldError);
  formError.textContent = "";
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function readStoredTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function storeTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Theme switching remains functional when storage is unavailable.
  }
}

function applyTheme(
  theme: Theme,
  toggle: HTMLButtonElement,
  label: HTMLElement,
  icon: HTMLElement,
): void {
  const destination = theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  toggle.setAttribute("aria-pressed", `${theme === "dark"}`);
  toggle.setAttribute("aria-label", `Switch to ${destination} mode`);
  label.textContent = `${destination === "dark" ? "Dark" : "Light"} mode`;
  icon.textContent = destination === "dark" ? "☾" : "☀";
}

function announce(region: HTMLElement, message: string): void {
  region.textContent = "";
  queueMicrotask(() => {
    region.textContent = message;
  });
}

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required element #${id}.`);
  }
  return element as T;
}
