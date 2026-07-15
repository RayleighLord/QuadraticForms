# AGENTS.md

## Project purpose

This is a static, framework-free Vite application for understanding real quadratic forms in two
variables. It must remain usable without a backend and deploy safely at a GitHub Pages repository
subpath.

## Mathematical invariants

- A symmetric matrix is stored as `A = [[a, b], [b, c]]` and represents
  `omega(x, y) = a*x^2 + 2*b*x*y + c*y^2`.
- Display `A = [[a, b], [b, c]]` as `a*x^2 + 2*b*x*y + c*y^2`; never display `b*x*y`
  as the polynomial represented by the matrix.
- Parse matrix entries as normalized exact rationals. Determine determinant, trace signs, inertia
  `(n_positive, n_negative, n_zero)`, scalar signature, and singularity exactly.
- Binary floating point is allowed only for presentation values and at the Three.js rendering
  boundary. Numerical eigenvalue tolerances must never decide the surface classification.
- The renderer may apply one fixed positive linear scale to the omega direction for legibility.
  Preserve the unscaled mathematical heights for analysis, apply the display scale uniformly to
  mesh, wire, and surface-trace geometry, and use the scaled bounds for guides and camera fitting.
- Embed mathematical coordinates with the fixed right-handed mapping
  `(x, y, omega) -> (scene X, -scene Z, scene Y)`. Apply the reflected `y` coordinate consistently
  to the mesh, wire, surface traces, coordinate and principal-axis guides, labels, and camera view;
  keep the default camera above the surface at a mathematical azimuth of approximately `-45` degrees
  from positive `x` (mathematical `x > 0`, `y < 0`, and scene `X > 0`, `Z > 0`). Reset view must
  restore this same azimuth.
- Clip the surface to a circular domain parameterized in the principal coordinates. Orthogonally
  similar matrices must produce identical mesh, wire, height, color, and camera bounds up to the
  corresponding in-plane rotation; do not reintroduce an original-axis-aligned square crop.
- Present principal-axis coordinates as `x′` and `y′` in formulas, plot labels, and accessibility
  text. Internal eigenvector helpers may retain `u`/`v` implementation names.
- Render all five axis labels with KaTeX and draw every coordinate and principal-axis guide as a
  solid line. Distinguish the two coordinate systems by color, lift, and label placement.
- Render the surface with one theme-aware uniform blue fill. Draw four matching-colored traces on
  it: the exact restrictions of the displayed form to the original `x`, `y` and principal `x′`,
  `y′` directions over the same circular domain. Keep coincident traces coincident for diagonal
  forms rather than introducing a false visual offset.
- Semidefinite forms and the zero form are valid. Invalid matrix input must preserve the last valid
  analysis and scene.

## Architecture

- Keep DOM wiring, matrix validation, accessibility behavior, and theme persistence in `src/app.ts`.
- Keep applied state transitions and derived view models in `src/ui/controller.ts`.
- Keep exact rational arithmetic, polynomial formatting, and quadratic-form analysis in `src/math/`.
- Keep renderer-independent surface geometry and retained Three.js rendering in `src/plot/`.
- Preserve Vite's relative `base: "./"` and the single test/build/deploy workflow.
- Keep `README.md` intentionally minimal: the live-page link, a brief mathematical description,
  and the linked showcase in `docs/`. Keep development details out of the public README.
- Use `https://rayleighlord.github.io/QuadraticForms/` as the canonical public URL unless the
  repository owner or name changes.

## UX and verification

- Preserve mouse and touch rotation and the reset-view action. Zoom, dolly, and pan are
  intentionally disabled, and the camera radius must remain fixed.
- Do not communicate classification through color alone; retain the visible surface name,
  definiteness, two-number signature `(n_positive, n_negative)`, rank, and accessible plot
  description. Nullity and the full inertia remain part of the exact internal analysis.
- Preserve keyboard submission, local field errors, live announcements, MathML output, theme
  persistence, and reduced-motion behavior.
- Keep the plot full-viewport and responsive, with one shared model domain for `x` and `y`.
- Run unit tests, typecheck, production build, browser smoke tests, and visual browser inspection for
  interaction or layout changes.
