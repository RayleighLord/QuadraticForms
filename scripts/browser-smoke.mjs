import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const host = "127.0.0.1";
const repositoryPath = "/QuadraticForms/";
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const artifactDir = new URL("../output/playwright/", import.meta.url);
const viteBin = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const port = process.env.BROWSER_SMOKE_PORT
  ? parseRequestedPort(process.env.BROWSER_SMOKE_PORT)
  : await findAvailablePort(host);
const baseUrl = `http://${host}:${port}${repositoryPath}`;
const executablePath = findChromeExecutable();
const axisLabelExpectations = [
  { identifier: "omega", tex: "\\omega", visible: "ω", accessible: "omega axis" },
  { identifier: "x", tex: "x", visible: "x", accessible: "x axis" },
  { identifier: "x-prime", tex: "x'", visible: "x′", accessible: "x prime axis" },
  { identifier: "y", tex: "y", visible: "y", accessible: "y axis" },
  { identifier: "y-prime", tex: "y'", visible: "y′", accessible: "y prime axis" },
];

await mkdir(artifactDir, { recursive: true });

const preview = spawn(
  process.execPath,
  [
    viteBin,
    "preview",
    "--base",
    repositoryPath,
    "--host",
    host,
    "--port",
    `${port}`,
    "--strictPort",
  ],
  { cwd: projectRoot, stdio: ["ignore", "inherit", "inherit"] },
);

let browser;

try {
  await waitForServer(baseUrl, preview);
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const browserErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      browserErrors.push(`console: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => browserErrors.push(`page: ${error.message}`));

  const response = await page.goto(baseUrl, { waitUntil: "networkidle" });
  assert.ok(response?.ok(), `Expected ${baseUrl} to return a successful response.`);

  await assertInitialRender(page);
  await assertOrthogonallyEquivalentSaddles(page);
  await assertMatrixClassifications(page);
  await assertMatrixValidationWorkflow(page);
  await assertThemeWorkflow(page);
  await assertLockedCameraWorkflow(page);
  await restoreDefaultMatrix(page);
  await assertResponsiveLayoutsAndCapture(page);

  assert.deepEqual(browserErrors, [], `Browser errors:\n${browserErrors.join("\n")}`);
  console.log("Quadratic Form Explorer browser smoke checks passed.");
} finally {
  await browser?.close();
  preview.kill("SIGTERM");
  await waitForExit(preview);
}

async function assertInitialRender(page) {
  await waitForSurface(page, {
    name: "Hyperbolic paraboloid (saddle)",
    kind: "hyperbolic-paraboloid",
  });

  assert.equal(await page.title(), "Quadratic Form Explorer");
  assert.equal(await page.locator("#surface-stage").getAttribute("role"), "img");
  assert.equal(await page.locator("#surface-stage canvas").count(), 1);
  await assertAxisLabels(page);
  const canvasLabel = await page.locator("#surface-stage canvas").getAttribute("aria-label");
  assert.match(canvasLabel ?? "", /all axes use solid lines/i);
  assert.match(canvasLabel ?? "", /x and y axes show the original coordinates/i);
  assert.match(canvasLabel ?? "", /x prime and y prime axes show the principal directions/i);
  assert.match(canvasLabel ?? "", /four matching colored traces on the surface/i);
  assert.doesNotMatch(canvasLabel ?? "", /dashed/i);
  assert.equal(await page.locator("#surface-name").textContent(), "Hyperbolic paraboloid (saddle)");
  assert.match((await page.locator("#definiteness-chip").textContent()) ?? "", /indefinite/i);
  await assertSignature(page, [1, 1]);

  for (const selector of [
    "#omega-heading",
    "#signature-output",
    "#polynomial-output",
    "#principal-form-output",
  ]) {
    assert.equal(
      await page.locator(`${selector} .katex`).count(),
      1,
      `${selector} must contain one KaTeX rendering.`,
    );
    assert.equal(
      await page.locator(`${selector} .katex-mathml`).count(),
      1,
      `${selector} must expose KaTeX MathML.`,
    );
  }

  for (const selector of ["#determinant-output", "#eigenvalues-output", "#range-output"]) {
    assert.equal(await page.locator(selector).count(), 0, `${selector} must not be displayed.`);
  }
  assert.doesNotMatch(
    (await page.locator("body").textContent()) ?? "",
    /lower-left entry mirrors|principal coefficients determine the surface/i,
  );

  const diagnostics = await readSceneDiagnostics(page);
  assert.equal(diagnostics.surfaceKind, "hyperbolic-paraboloid");
  assert.equal(diagnostics.animationState, "idle");
  assertApproximatelyEqual(
    diagnostics.principalAngle,
    Math.PI / 4,
    1e-6,
    "The default swap matrix must rotate the principal axes by 45 degrees.",
  );
  assert.ok(diagnostics.domainRadius > 0);
  assert.ok(diagnostics.cameraDistance > 0);
  assert.equal(diagnostics.cameraPosition.length, 3);
  assertDefaultMathematicalCameraAzimuth(
    diagnostics.cameraPosition,
    "The initial view",
  );

  assert.deepEqual(
    await Promise.all([
      page.locator("#matrix-a").inputValue(),
      page.locator("#matrix-b").inputValue(),
      page.locator("#matrix-c").inputValue(),
    ]),
    ["0", "1", "0"],
    "The initial example must be the non-diagonal integer matrix [[0,1],[1,0]].",
  );
  assert.equal(await page.locator("#matrix-b-mirror").textContent(), "1");
  for (const selector of [
    "#matrix-tab",
    "#polynomial-tab",
    "#polynomial-panel",
    "#polynomial-input",
    "#input-source-chip",
  ]) {
    assert.equal(await page.locator(selector).count(), 0, `${selector} must not be present.`);
  }
  assert.equal(
    normalizeMath(await readMathSource(page, "#principal-form-output")),
    normalizeMath("\\omega(x',y')={x'}^{2} - {y'}^{2}"),
    "The default non-diagonal form must have exact principal coefficients +1 and -1.",
  );
  assert.equal(
    normalizeMath(await readMathSource(page, "#polynomial-output")),
    normalizeMath("z=\\omega(x,y)=2xy"),
    "The displayed polynomial for [[0,1],[1,0]] must include the symmetric cross term 2xy.",
  );
  assert.equal(await page.locator("#reset-view-button").isVisible(), true);
  assert.equal(await page.locator("#theme-toggle").isVisible(), true);
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  assert.match((await page.locator(".plot-prompt").textContent()) ?? "", /drag to rotate/i);
  assert.doesNotMatch((await page.locator(".plot-prompt").textContent()) ?? "", /zoom locked/i);

  const description = (await page.locator("#surface-description").textContent())?.trim() ?? "";
  assert.ok(description.length > 20, "The plot must retain a useful accessible description.");
  assert.match(description, /four matching colored traces on the surface/i);
}

async function assertOrthogonallyEquivalentSaddles(page) {
  const expectedSurface = {
    name: "Hyperbolic paraboloid (saddle)",
    kind: "hyperbolic-paraboloid",
  };

  await applyMatrix(page, ["0", "1", "0"], expectedSurface);
  const crossTerm = await readEquivalentSaddleSnapshot(page);

  await applyMatrix(page, ["1", "0", "-1"], expectedSurface);
  const diagonal = await readEquivalentSaddleSnapshot(page);

  assert.equal(crossTerm.surfaceName, diagonal.surfaceName);
  assert.equal(crossTerm.diagnostics.surfaceKind, diagonal.diagnostics.surfaceKind);
  assert.equal(crossTerm.signature, diagonal.signature);
  assert.equal(
    crossTerm.principalForm,
    diagonal.principalForm,
    "Orthogonally equivalent saddles must display the same exact diagonal form.",
  );
  assert.notEqual(
    crossTerm.polynomial,
    diagonal.polynomial,
    "The original-coordinate polynomials must still distinguish 2xy from x^2-y^2.",
  );

  assertApproximatelyEqual(
    crossTerm.diagnostics.domainRadius,
    diagonal.diagnostics.domainRadius,
    1e-6,
    "Orthogonally equivalent saddles must use the same x/y domain radius.",
  );
  assertApproximatelyEqual(
    crossTerm.diagnostics.verticalScale,
    diagonal.diagnostics.verticalScale,
    1e-6,
    "Orthogonally equivalent saddles must use the same display-height scale.",
  );
  assertNumericTupleApproximatelyEqual(
    crossTerm.diagnostics.mathematicalHeightRange,
    diagonal.diagnostics.mathematicalHeightRange,
    1e-5,
    "Rotating a saddle must preserve its sampled mathematical height envelope.",
  );
  assertNumericTupleApproximatelyEqual(
    crossTerm.diagnostics.displayHeightRange,
    diagonal.diagnostics.displayHeightRange,
    1e-5,
    "Rotating a saddle must preserve its displayed height envelope.",
  );
  assertApproximatelyEqual(
    crossTerm.diagnostics.cameraDistance,
    diagonal.diagnostics.cameraDistance,
    1e-5,
    "Orthogonally equivalent saddles must receive identical camera fitting.",
  );
  assertNumericTupleApproximatelyEqual(
    crossTerm.diagnostics.cameraPosition,
    diagonal.diagnostics.cameraPosition,
    1e-5,
    "Changing only the saddle's principal-axis orientation must not move the camera.",
  );
  assert.deepEqual(
    crossTerm.canvasDimensions,
    diagonal.canvasDimensions,
    "Equivalent saddle updates must retain the same rendering surface dimensions.",
  );

  assertApproximatelyEqual(
    principalAxisSeparation(
      crossTerm.diagnostics.principalAngle,
      diagonal.diagnostics.principalAngle,
    ),
    Math.PI / 4,
    2e-6,
    "The swap matrix and diag(1,-1) principal axes must differ by 45 degrees.",
  );

  assert.deepEqual(crossTerm.axisLabels, diagonal.axisLabels);
  assert.deepEqual(diagonal.matrixValues, ["1", "0", "-1"]);
  assert.equal(diagonal.mirroredEntry, "0");

  await applyMatrix(page, ["0", "1", "0"], expectedSurface);
}

async function assertMatrixClassifications(page) {
  const cases = [
    {
      values: ["1", "0", "1"],
      name: "Upward elliptic paraboloid",
      kind: "elliptic-paraboloid-up",
      inertia: [2, 0, 0],
      definiteness: /positive definite/i,
    },
    {
      values: ["1", "0", "-1"],
      name: "Hyperbolic paraboloid (saddle)",
      kind: "hyperbolic-paraboloid",
      inertia: [1, 1, 0],
      definiteness: /indefinite/i,
    },
    {
      values: ["1", "0", "0"],
      name: "Upward parabolic cylinder",
      kind: "parabolic-cylinder-up",
      inertia: [1, 0, 1],
      definiteness: /positive semidefinite/i,
    },
    {
      values: ["-1", "0", "-2"],
      name: "Downward elliptic paraboloid",
      kind: "elliptic-paraboloid-down",
      inertia: [0, 2, 0],
      definiteness: /negative definite/i,
    },
    {
      values: ["-1", "0", "0"],
      name: "Downward parabolic cylinder",
      kind: "parabolic-cylinder-down",
      inertia: [0, 1, 1],
      definiteness: /negative semidefinite/i,
    },
    {
      values: ["0", "0", "0"],
      name: "Plane",
      kind: "plane",
      inertia: [0, 0, 2],
      definiteness: /zero form/i,
    },
  ];

  for (const testCase of cases) {
    await applyMatrix(page, testCase.values, testCase);
    await assertSignature(page, testCase.inertia.slice(0, 2));
    assert.match(
      (await page.locator("#definiteness-chip").textContent()) ?? "",
      testCase.definiteness,
    );
    assert.equal(await page.locator("#matrix-b-mirror").textContent(), testCase.values[1]);
    assert.equal(await page.locator("#rank-chip").textContent(), `Rank ${2 - testCase.inertia[2]}`);
    const axisLabels = page.locator(".quadratic-axis-label");
    await assertAxisLabels(page);
    const labelLayout = await axisLabels.evaluateAll((labels) => labels.map((label) => {
      const bounds = label.getBoundingClientRect();
      return {
        axis: label.dataset.axis,
        left: bounds.left,
        right: bounds.right,
        top: bounds.top,
        bottom: bounds.bottom,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      };
    }));
    for (const label of labelLayout) {
      assert.ok(
        label.left >= 0
          && label.right <= label.viewportWidth
          && label.top >= 0
          && label.bottom <= label.viewportHeight,
        `The ${label.axis} axis label must remain inside the viewport.`,
      );
    }
    for (let leftIndex = 0; leftIndex < labelLayout.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < labelLayout.length; rightIndex += 1) {
        const left = labelLayout[leftIndex];
        const right = labelLayout[rightIndex];
        const overlaps = left.left < right.right
          && left.right > right.left
          && left.top < right.bottom
          && left.bottom > right.top;
        assert.equal(
          overlaps,
          false,
          `Axis labels ${left.axis} and ${right.axis} must not overlap.`,
        );
      }
    }
  }
}

async function assertMatrixValidationWorkflow(page) {
  const expectedCase = {
    name: "Hyperbolic paraboloid (saddle)",
    kind: "hyperbolic-paraboloid",
  };
  await applyMatrix(page, ["1/2", "1", "-3/2"], expectedCase);
  const retained = await readAnalysisSnapshot(page);
  await page.locator("#matrix-a").fill("1/0");
  await page.locator("#matrix-a").press("Enter");
  await page.waitForFunction(() => {
    const input = document.querySelector("#matrix-a");
    const error = document.querySelector("#matrix-a-error");
    return input?.getAttribute("aria-invalid") === "true" && Boolean(error?.textContent?.trim());
  });

  assert.equal(await page.locator("#matrix-a").getAttribute("aria-invalid"), "true");
  assert.match((await page.locator("#matrix-a-error").textContent()) ?? "", /denominator|number|zero/i);
  assert.deepEqual(
    await readAnalysisSnapshot(page),
    retained,
    "An invalid matrix entry must preserve the last valid analysis and scene.",
  );
}

async function assertThemeWorkflow(page) {
  const root = page.locator("html");
  const toggle = page.locator("#theme-toggle");
  assert.equal(await root.getAttribute("data-theme"), "dark");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.match((await toggle.textContent()) ?? "", /light/i);
  const darkPalette = await readThemePalette(page);

  await toggle.click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.match((await toggle.textContent()) ?? "", /dark/i);
  const lightPalette = await readThemePalette(page);
  assert.notEqual(
    lightPalette.controlBackground,
    darkPalette.controlBackground,
    "Switching themes must visibly recolor the controls.",
  );

  await page.reload({ waitUntil: "networkidle" });
  await waitForSurface(page, {
    name: "Hyperbolic paraboloid (saddle)",
    kind: "hyperbolic-paraboloid",
  });
  assert.equal(
    await root.getAttribute("data-theme"),
    "light",
    "The selected theme must survive a reload.",
  );

  await toggle.click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
}

async function assertLockedCameraWorkflow(page) {
  const resetButton = page.locator("#reset-view-button");
  await resetButton.click();
  const initial = await readSceneDiagnostics(page);
  assert.equal(initial.animationState, "idle");
  assertDefaultMathematicalCameraAzimuth(
    initial.cameraPosition,
    "Resetting before interaction",
  );

  const stageBox = await page.locator("#surface-stage").boundingBox();
  assert.ok(stageBox, "The surface stage must have an interactive bounding box.");
  const start = {
    x: stageBox.x + stageBox.width * 0.55,
    y: stageBox.y + stageBox.height * 0.58,
  };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 130, start.y + 75, { steps: 10 });
  await page.mouse.up();
  await page.waitForFunction(
    (before) => {
      const stage = document.querySelector("#surface-stage");
      const value = readDataValue(stage, "camera-position");
      return Boolean(value && value !== before);

      function readDataValue(root, name) {
        if (!root) return null;
        return root.getAttribute(`data-${name}`) ?? root.querySelector(`[data-${name}]`)?.getAttribute(`data-${name}`);
      }
    },
    initial.cameraPositionRaw,
  );

  const dragged = await readSceneDiagnostics(page);
  assert.ok(
    vectorDistance(dragged.cameraPosition, initial.cameraPosition) > 0.05,
    "Dragging the surface must change the camera orientation.",
  );
  assertApproximatelyEqual(
    dragged.cameraDistance,
    initial.cameraDistance,
    1e-5,
    "Dragging must not change the camera radius.",
  );

  const wheelDistance = dragged.cameraDistance;
  await page.mouse.move(start.x, start.y);
  await page.mouse.wheel(0, 900);
  await waitForAnimationFrames(page, 3);
  const afterWheel = await readSceneDiagnostics(page);
  assertApproximatelyEqual(
    afterWheel.cameraDistance,
    wheelDistance,
    1e-5,
    "The mouse wheel must not zoom the surface.",
  );

  await resetButton.click();
  await page.waitForFunction(
    (expected) => {
      const stage = document.querySelector("#surface-stage");
      const value = stage?.getAttribute("data-camera-position")
        ?? stage?.querySelector("[data-camera-position]")?.getAttribute("data-camera-position");
      return value === expected;
    },
    initial.cameraPositionRaw,
  );
  const reset = await readSceneDiagnostics(page);
  assert.deepEqual(reset.cameraPosition, initial.cameraPosition);
  assertApproximatelyEqual(reset.cameraDistance, initial.cameraDistance, 1e-5);
  assertDefaultMathematicalCameraAzimuth(
    reset.cameraPosition,
    "Resetting after interaction",
  );
}

async function assertResponsiveLayoutsAndCapture(page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  const viewports = [
    { width: 1440, height: 900, screenshot: "browser-smoke-desktop.png" },
    { width: 390, height: 844, screenshot: "browser-smoke-mobile.png" },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(
      ({ width, height }) => window.innerWidth === width && window.innerHeight === height,
      viewport,
    );
    // Let ResizeObserver, Three.js, and backdrop-filter compositing settle at
    // the new size before checking or capturing the fixed full-screen layout.
    await waitForAnimationFrames(page, 5);

    const layout = await page.evaluate(() => {
      const readRect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          right: rect.right,
          bottom: rect.bottom,
          visible: getComputedStyle(element).display !== "none",
        };
      };

      return {
        stage: readRect("#surface-stage"),
        canvas: readRect("#surface-stage canvas"),
        rail: readRect(".control-rail"),
        railScroll: (() => {
          const rail = document.querySelector(".control-rail");
          return rail
            ? { clientHeight: rail.clientHeight, scrollHeight: rail.scrollHeight }
            : null;
        })(),
        summary: readRect(".surface-summary"),
        prompt: readRect(".plot-prompt"),
        theme: readRect("#theme-toggle"),
        axisLabels: [...document.querySelectorAll(".quadratic-axis-label")].map((label) => ({
          axis: label.dataset.axis,
          ...readRect(`[data-axis="${label.dataset.axis}"]`),
        })),
        compositionOffset: Number(
          document.querySelector("#surface-stage")?.getAttribute("data-composition-offset")
            ?? document.querySelector("#surface-stage [data-composition-offset]")?.getAttribute("data-composition-offset")
            ?? "0",
        ),
        guideFootprint: (
          document.querySelector("#surface-stage")?.getAttribute("data-guide-footprint")
            ?? document.querySelector("#surface-stage [data-guide-footprint]")?.getAttribute("data-guide-footprint")
            ?? ""
        ).split(",").map(Number),
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });

    assert.ok(layout.stage && layout.canvas && layout.rail && layout.summary && layout.theme);
    assert.ok(Math.abs(layout.stage.width - viewport.width) <= 2);
    assert.ok(Math.abs(layout.stage.height - viewport.height) <= 2);
    assert.ok(Math.abs(layout.canvas.width - viewport.width) <= 2);
    assert.ok(Math.abs(layout.canvas.height - viewport.height) <= 2);
    assert.ok(
      layout.scrollWidth <= viewport.width + 1,
      `${viewport.width}px layout must not overflow horizontally.`,
    );
    assert.ok(
      layout.scrollHeight <= viewport.height + 1,
      `${viewport.height}px layout must not create document scrolling.`,
    );
    assert.equal(layout.guideFootprint.length, 2, "Renderer must expose a two-axis guide footprint.");
    assert.ok(layout.guideFootprint.every(Number.isFinite));

    if (viewport.width <= 760) {
      const plotGap = layout.rail.y - layout.summary.bottom;
      assert.ok(
        plotGap >= 120,
        `${viewport.width}px layout must leave at least 120px of plot between the summary and controls; received ${plotGap.toFixed(1)}px.`,
      );
      assert.ok(
        layout.rail.height >= viewport.height * 0.38
          && layout.rail.height <= viewport.height * 0.42,
        `Mobile control rail height must remain near 40vh; received ${layout.rail.height.toFixed(1)}px.`,
      );
      assert.ok(
        layout.railScroll
          && layout.railScroll.scrollHeight > layout.railScroll.clientHeight,
        "Mobile controls must remain available inside the scrollable rail.",
      );
      const finalControlsReachable = await page.locator(".control-rail").evaluate((rail) => {
        rail.scrollTop = rail.scrollHeight;
        const finalSection = rail.querySelector(".principal-section");
        if (!finalSection) return false;
        const railRect = rail.getBoundingClientRect();
        const sectionRect = finalSection.getBoundingClientRect();
        const reachable = sectionRect.top >= railRect.top - 1
          && sectionRect.bottom <= railRect.bottom + 1;
        rail.scrollTop = 0;
        return reachable;
      });
      assert.ok(finalControlsReachable, "The final mobile control section must be reachable by scrolling.");
      assert.equal(layout.axisLabels.length, 5, "All five axis labels must remain rendered on mobile.");
      assert.ok(
        layout.compositionOffset >= 80 && layout.compositionOffset <= 160,
        `Mobile scene composition should shift upward into the safe band; received ${layout.compositionOffset.toFixed(1)}px.`,
      );
      const overlaps = (left, right) => left.x < right.right
        && left.right > right.x
        && left.y < right.bottom
        && left.bottom > right.y;
      for (const label of layout.axisLabels) {
        assert.ok(
          label.x >= 0
            && label.right <= viewport.width
            && label.y >= 0
            && label.bottom <= viewport.height,
          `Mobile ${label.axis} axis label must remain inside the viewport.`,
        );
        assert.equal(
          overlaps(label, layout.summary),
          false,
          `Mobile ${label.axis} axis label must not overlap the surface summary.`,
        );
        assert.equal(
          overlaps(label, layout.rail),
          false,
          `Mobile ${label.axis} axis label must not overlap the control rail.`,
        );
      }
      for (let leftIndex = 0; leftIndex < layout.axisLabels.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < layout.axisLabels.length; rightIndex += 1) {
          const left = layout.axisLabels[leftIndex];
          const right = layout.axisLabels[rightIndex];
          assert.equal(
            overlaps(left, right),
            false,
            `Mobile axis labels ${left.axis} and ${right.axis} must not overlap.`,
          );
        }
      }
    } else {
      assert.equal(
        layout.compositionOffset,
        0,
        "Desktop framing must not apply a mobile composition offset.",
      );
      assert.ok(
        layout.guideFootprint[0] >= 560 && layout.guideFootprint[0] <= 760,
        `Desktop grid footprint should remain prominent; received ${layout.guideFootprint[0].toFixed(1)}px.`,
      );
    }

    for (const [name, rect] of [
      ["control rail", layout.rail],
      ["surface summary", layout.summary],
      ["plot prompt", layout.prompt],
      ["theme toggle", layout.theme],
    ]) {
      if (!rect?.visible) continue;
      assert.ok(rect.x >= -1, `${name} must remain inside the left viewport edge.`);
      assert.ok(rect.right <= viewport.width + 1, `${name} must remain inside the right viewport edge.`);
      assert.ok(rect.y >= -1, `${name} must remain inside the top viewport edge.`);
      assert.ok(rect.bottom <= viewport.height + 1, `${name} must remain inside the bottom viewport edge.`);
    }

    await page.screenshot({
      path: new URL(viewport.screenshot, artifactDir).pathname,
      fullPage: false,
    });
  }
}

async function applyMatrix(page, [a, b, c], expectedSurface) {
  await page.locator("#matrix-a").fill(a);
  await page.locator("#matrix-b").fill(b);
  await page.locator("#matrix-c").fill(c);
  await page.locator("#matrix-c").press("Enter");
  await waitForSurface(page, expectedSurface);

  for (const selector of ["#matrix-a", "#matrix-b", "#matrix-c"]) {
    assert.notEqual(await page.locator(selector).getAttribute("aria-invalid"), "true");
  }
}

async function restoreDefaultMatrix(page) {
  await applyMatrix(
    page,
    ["0", "1", "0"],
    { name: "Hyperbolic paraboloid (saddle)", kind: "hyperbolic-paraboloid" },
  );
}

async function waitForSurface(page, expected) {
  await page.waitForFunction(
    ({ name, kind }) => {
      const stage = document.querySelector("#surface-stage");
      const title = document.querySelector("#surface-name")?.textContent?.trim();
      const read = (attribute) =>
        stage?.getAttribute(attribute)
        ?? stage?.querySelector(`[${attribute}]`)?.getAttribute(attribute);
      return (
        Boolean(stage?.querySelector("canvas"))
        && title === name
        && read("data-surface-kind") === kind
        && read("data-animation-state") === "idle"
      );
    },
    expected,
  );
}

async function assertSignature(page, expected) {
  const source = await readMathSource(page, "#signature-output");
  const values = [...source.matchAll(/-?\d+/g)].map((match) => Number(match[0]));
  assert.deepEqual(
    values.slice(-2),
    expected,
    `Expected signature (${expected.join(", ")}); received ${source}.`,
  );
}

async function readAnalysisSnapshot(page) {
  const diagnostics = await readSceneDiagnostics(page);
  return {
    surfaceName: (await page.locator("#surface-name").textContent())?.trim() ?? "",
    surfaceKind: diagnostics.surfaceKind,
    domainRadius: diagnostics.domainRadius,
    polynomial: normalizeMath(await readMathSource(page, "#polynomial-output")),
    signature: normalizeMath(await readMathSource(page, "#signature-output")),
    principalAngle: diagnostics.principalAngle,
  };
}

async function readEquivalentSaddleSnapshot(page) {
  const diagnostics = await readSceneDiagnostics(page);
  const canvasDimensions = await page.locator("#surface-stage canvas").evaluate((canvas) => {
    const bounds = canvas.getBoundingClientRect();
    return {
      cssWidth: bounds.width,
      cssHeight: bounds.height,
      bufferWidth: canvas.width,
      bufferHeight: canvas.height,
    };
  });

  return {
    diagnostics,
    surfaceName: (await page.locator("#surface-name").textContent())?.trim() ?? "",
    signature: normalizeMath(await readMathSource(page, "#signature-output")),
    polynomial: normalizeMath(await readMathSource(page, "#polynomial-output")),
    principalForm: normalizeMath(await readMathSource(page, "#principal-form-output")),
    matrixValues: await Promise.all([
      page.locator("#matrix-a").inputValue(),
      page.locator("#matrix-b").inputValue(),
      page.locator("#matrix-c").inputValue(),
    ]),
    mirroredEntry: (await page.locator("#matrix-b-mirror").textContent())?.trim() ?? "",
    axisLabels: await page.locator(".quadratic-axis-label").evaluateAll((labels) => labels
      .map((label) => [
        label.dataset.axis,
        label.querySelector(".katex-html")?.textContent?.trim() ?? "",
      ])
      .sort(([left], [right]) => left.localeCompare(right))),
    canvasDimensions,
  };
}

async function readMathSource(page, selector) {
  const annotation = page.locator(`${selector} .katex-mathml annotation`);
  if ((await annotation.count()) > 0) {
    return (await annotation.first().textContent()) ?? "";
  }
  return (await page.locator(selector).textContent()) ?? "";
}

async function assertAxisLabels(page) {
  const axisLabels = page.locator(".quadratic-axis-label");
  assert.equal(
    await axisLabels.count(),
    axisLabelExpectations.length,
    "The plot must retain exactly one label for each coordinate and principal axis.",
  );
  assert.deepEqual(
    (await axisLabels.evaluateAll((labels) => labels.map((label) => label.dataset.axis))).sort(),
    axisLabelExpectations.map(({ identifier }) => identifier),
    "Axis-label identifiers must remain stable for layout, styling, and accessibility hooks.",
  );

  for (const expected of axisLabelExpectations) {
    const label = page.locator(
      `.quadratic-axis-label[data-axis="${expected.identifier}"]`,
    );
    assert.equal(await label.count(), 1, `Expected one ${expected.identifier} axis label.`);
    assert.equal(
      await label.getAttribute("data-line-style"),
      "solid",
      `The ${expected.identifier} axis must be exposed as a solid line.`,
    );
    assert.equal(await label.getAttribute("data-tex"), expected.tex);
    assert.equal(
      await label.getAttribute("aria-label"),
      expected.accessible,
      `The ${expected.identifier} KaTeX label must retain a concise accessible name.`,
    );
    assert.equal(
      await label.locator(":scope > .katex").count(),
      1,
      `The ${expected.identifier} axis label must contain one KaTeX rendering.`,
    );
    assert.equal(
      await label.locator(".katex-mathml").count(),
      1,
      `The ${expected.identifier} axis label must expose KaTeX MathML.`,
    );
    assert.equal(
      await label.locator('.katex-mathml annotation[encoding="application/x-tex"]').textContent(),
      expected.tex,
      `The ${expected.identifier} axis label must preserve its TeX source.`,
    );
    const html = label.locator(".katex-html");
    assert.equal(await html.count(), 1);
    assert.equal(await html.getAttribute("aria-hidden"), "true");
    assert.equal(
      ((await html.textContent()) ?? "").replace(/\s+/g, ""),
      expected.visible,
      `The ${expected.identifier} axis label must render the expected visible symbol.`,
    );
  }
}

async function readSceneDiagnostics(page) {
  const raw = await page.locator("#surface-stage").evaluate((stage) => {
    const read = (name) =>
      stage.getAttribute(`data-${name}`)
      ?? stage.querySelector(`[data-${name}]`)?.getAttribute(`data-${name}`)
      ?? "";
    return {
      surfaceKind: read("surface-kind"),
      domainRadius: read("domain-radius"),
      cameraDistance: read("camera-distance"),
      cameraPosition: read("camera-position"),
      animationState: read("animation-state"),
      principalAngle: read("principal-angle"),
      verticalScale: read("vertical-scale"),
      displayHeightRange: read("display-height-range"),
      mathematicalHeightRange: read("mathematical-height-range"),
      guideFootprint: read("guide-footprint"),
      surfaceColorMode: read("surface-color-mode"),
      coordinateOrientation: read("coordinate-orientation"),
      surfaceTraceCount: read("surface-trace-count"),
      surfaceTraceKinds: read("surface-trace-kinds"),
    };
  });

  const cameraPosition = parseNumericTuple(raw.cameraPosition);
  const domainRadius = Number(raw.domainRadius);
  const cameraDistance = Number(raw.cameraDistance);
  const principalAngle = Number(raw.principalAngle);
  const verticalScale = Number(raw.verticalScale);
  const displayHeightRange = parseNumericTuple(raw.displayHeightRange);
  const mathematicalHeightRange = parseNumericTuple(raw.mathematicalHeightRange);
  const guideFootprint = parseNumericTuple(raw.guideFootprint);
  const surfaceTraceCount = Number(raw.surfaceTraceCount);
  const surfaceTraceKinds = raw.surfaceTraceKinds.split(",").filter(Boolean);
  assert.ok(raw.surfaceKind, "The renderer must expose data-surface-kind.");
  assert.equal(
    raw.surfaceColorMode,
    "uniform-blue",
    "The renderer must expose its uniform blue surface treatment.",
  );
  assert.equal(
    raw.coordinateOrientation,
    "right-handed",
    "The renderer must expose the conventional right-handed x/y/omega orientation.",
  );
  assert.equal(surfaceTraceCount, 4, "The renderer must expose all four surface traces.");
  assert.deepEqual(
    surfaceTraceKinds,
    ["x", "y", "x-prime", "y-prime"],
    "The renderer must identify the original and principal surface traces.",
  );
  assert.ok(Number.isFinite(domainRadius), "The renderer must expose a finite data-domain-radius.");
  assert.ok(Number.isFinite(cameraDistance), "The renderer must expose a finite data-camera-distance.");
  assert.ok(Number.isFinite(principalAngle), "The renderer must expose a finite data-principal-angle.");
  assertApproximatelyEqual(verticalScale, 0.6, 1e-6, "Renderer vertical scale must stay explicit.");
  assert.equal(displayHeightRange.length, 2, "Renderer must expose its displayed height range.");
  assert.equal(mathematicalHeightRange.length, 2, "Renderer must expose its mathematical height range.");
  assert.equal(guideFootprint.length, 2, "Renderer must expose its projected guide footprint.");
  for (let index = 0; index < 2; index += 1) {
    assertApproximatelyEqual(
      displayHeightRange[index],
      mathematicalHeightRange[index] * verticalScale,
      1e-5,
      "Displayed height range must apply the explicit vertical scale.",
    );
  }
  assert.equal(cameraPosition.length, 3, "The renderer must expose a three-component camera position.");

  return {
    surfaceKind: raw.surfaceKind,
    domainRadius,
    cameraDistance,
    cameraPosition,
    cameraPositionRaw: raw.cameraPosition,
    animationState: raw.animationState,
    principalAngle,
    verticalScale,
    displayHeightRange,
    mathematicalHeightRange,
    guideFootprint,
    surfaceColorMode: raw.surfaceColorMode,
    coordinateOrientation: raw.coordinateOrientation,
    surfaceTraceCount,
    surfaceTraceKinds,
  };
}

async function readThemePalette(page) {
  return page.evaluate(() => ({
    controlBackground: getComputedStyle(document.querySelector(".control-section")).backgroundColor,
    pageBackground: getComputedStyle(document.body).backgroundColor,
  }));
}

async function waitForAnimationFrames(page, count) {
  await page.evaluate(
    (frameCount) =>
      new Promise((resolve) => {
        const advance = (remaining) => {
          if (remaining <= 0) {
            resolve();
            return;
          }
          requestAnimationFrame(() => advance(remaining - 1));
        };
        advance(frameCount);
      }),
    count,
  );
}

function normalizeMath(value) {
  return value.replace(/\s+/g, "").trim();
}

function parseNumericTuple(value) {
  return [...value.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)].map((match) =>
    Number(match[0]),
  );
}

function vectorDistance(first, second) {
  return Math.hypot(...first.map((value, index) => value - second[index]));
}

function assertDefaultMathematicalCameraAzimuth(cameraPosition, context) {
  const [sceneX, , sceneZ] = cameraPosition;
  assert.ok(
    sceneX > 0 && sceneZ > 0,
    `${context} must place the camera at scene X > 0 and Z > 0, corresponding to mathematical x > 0 and y < 0.`,
  );

  // The controls target remains on the vertical omega axis, so its scene X/Z
  // components are zero. Under (x, y, omega) -> (X, -Z, Y), mathematical
  // azimuth is therefore atan2(-sceneZ, sceneX).
  const mathematicalAzimuth = Math.atan2(-sceneZ, sceneX);
  assertApproximatelyEqual(
    mathematicalAzimuth,
    -Math.PI / 4,
    1e-5,
    `${context} must use a mathematical azimuth of approximately -45 degrees from +x; received ${(mathematicalAzimuth * 180 / Math.PI).toFixed(3)} degrees.`,
  );
}

function assertApproximatelyEqual(actual, expected, tolerance, message) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    message ?? `Expected ${actual} to be within ${tolerance} of ${expected}.`,
  );
}

function assertNumericTupleApproximatelyEqual(actual, expected, tolerance, message) {
  assert.equal(actual.length, expected.length, message);
  for (let index = 0; index < actual.length; index += 1) {
    assertApproximatelyEqual(actual[index], expected[index], tolerance, message);
  }
}

function principalAxisSeparation(first, second) {
  const moduloPi = Math.abs(first - second) % Math.PI;
  return Math.min(moduloPi, Math.PI - moduloPi);
}

function parseRequestedPort(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new RangeError("BROWSER_SMOKE_PORT must be an integer between 1 and 65535.");
  }
  return parsed;
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  return candidates.find((candidate) => candidate && existsSync(candidate));
}

async function findAvailablePort(listenHost) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, listenHost, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a browser smoke preview port."));
        return;
      }
      const availablePort = address.port;
      server.close((error) => {
        if (error) reject(error);
        else resolve(availablePort);
      });
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Preview server exited early with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The preview server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

async function waitForExit(child) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once("exit", resolve);
    setTimeout(resolve, 2_000);
  });
}
