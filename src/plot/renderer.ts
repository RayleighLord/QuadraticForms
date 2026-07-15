import katex from 'katex';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  CSS2DObject,
  CSS2DRenderer,
} from 'three/examples/jsm/renderers/CSS2DRenderer.js';

import type { SurfaceKind, ViewModel } from '../types';
import {
  createSurfaceAxisTraces,
  createSurfaceGeometry,
  principalAxisDirections,
  type SurfaceAxisTrace,
  type SurfaceAxisTraceData,
  type SurfaceAxisTraceId,
  type SurfaceGeometryData,
} from './surfaceGeometry';

interface PlotPalette {
  readonly background: THREE.Color;
  readonly grid: THREE.Color;
  readonly wire: THREE.Color;
  readonly surfaceFill: THREE.Color;
  readonly neutral: THREE.Color;
  readonly axisX: THREE.Color;
  readonly axisY: THREE.Color;
  readonly axisZ: THREE.Color;
  readonly axisXPrime: THREE.Color;
  readonly axisYPrime: THREE.Color;
}

interface SurfaceAnimation {
  readonly startedAt: number;
  readonly duration: number;
  readonly rise: number;
}

const SURFACE_OPACITY = 0.94;
const WIRE_OPACITY = 0.2;
const SURFACE_TRACE_OPACITY = 0.96;
const ANIMATION_DURATION = 450;

// Mathematical (x, y, omega) maps to Three.js (x, omega, -y), preserving a
// right-handed coordinate frame because +x cross -Z points along +omega.
// Scene +Z is mathematical -y, so this starts at an azimuth of -45 degrees
// from the positive mathematical x axis.
const DEFAULT_VIEW_DIRECTION = new THREE.Vector3(1, 0.72, 1).normalize();

export class QuadraticSurfaceRenderer {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1_000);
  private readonly clockNow = (): number =>
    typeof performance === 'undefined' ? Date.now() : performance.now();

  private webglRenderer: THREE.WebGLRenderer | null = null;
  private labelRenderer: CSS2DRenderer | null = null;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private fallback: HTMLElement | null = null;
  private animationFrame: number | null = null;
  private animation: SurfaceAnimation | null = null;
  private surfaceGroup: THREE.Group | null = null;
  private guidesGroup: THREE.Group | null = null;
  private readonly axisLabels = new Map<string, CSS2DObject>();
  private surfaceMaterial: THREE.MeshStandardMaterial | null = null;
  private wireMaterial: THREE.LineBasicMaterial | null = null;
  private readonly surfaceTraceMaterials = new Map<
    SurfaceAxisTraceId,
    THREE.MeshBasicMaterial
  >();
  private surfaceGeometryData: SurfaceGeometryData | null = null;
  private palette: PlotPalette;
  private domainRadius = 3.75;
  private minHeight = 0;
  private maxHeight = 0;
  private principalAngle = 0;
  private fixedCameraDistance = 11;
  private destroyed = false;

  private readonly preventWheel = (event: WheelEvent): void => {
    event.preventDefault();
  };

  private readonly updateCameraDiagnostics = (): void => {
    const position = this.camera.position;
    this.setDiagnostic('cameraDistance', this.fixedCameraDistance.toFixed(6));
    this.setDiagnostic(
      'cameraPosition',
      `${position.x.toFixed(6)},${position.y.toFixed(6)},${position.z.toFixed(6)}`,
    );
  };

  private readonly drawFrame = (timestamp: number): void => {
    if (this.destroyed || !this.webglRenderer || !this.labelRenderer) {
      return;
    }

    this.updateSurfaceAnimation(timestamp);
    this.lockCameraDistance();
    this.controls?.update();
    this.webglRenderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
    this.updateCameraDiagnostics();
    this.animationFrame = window.requestAnimationFrame(this.drawFrame);
  };

  constructor(private readonly host: HTMLElement) {
    this.palette = this.readPalette();
    this.host.dataset.animationState = 'idle';
    this.host.dataset.surfaceColorMode = 'uniform-blue';
    this.host.dataset.coordinateOrientation = 'right-handed';

    try {
      this.initializeRendering();
    } catch {
      this.disposeRenderingElements();
      this.installFallback();
    }
  }

  render(viewModel: ViewModel): void {
    const analysis = viewModel.analysis;
    const geometryData = createSurfaceGeometry(analysis);
    const surfaceAxisTraces = createSurfaceAxisTraces(analysis, {
      segments: geometryData.segments,
      domainRadius: geometryData.domainRadius,
      verticalScale: geometryData.verticalScale,
    });

    this.domainRadius = geometryData.domainRadius;
    this.minHeight = geometryData.minHeight;
    this.maxHeight = geometryData.maxHeight;
    this.principalAngle = analysis.principalAngle;
    this.surfaceGeometryData = geometryData;
    this.setDiagnostic('surfaceKind', analysis.surfaceKind);
    this.setDiagnostic('surfaceColorMode', 'uniform-blue');
    this.setDiagnostic('coordinateOrientation', 'right-handed');
    this.setDiagnostic('surfaceTraceCount', '4');
    this.setDiagnostic('surfaceTraceKinds', 'x,y,x-prime,y-prime');
    this.setDiagnostic('domainRadius', geometryData.domainRadius.toFixed(6));
    this.setDiagnostic('principalAngle', analysis.principalAngle.toFixed(6));
    this.setDiagnostic('verticalScale', geometryData.verticalScale.toFixed(6));
    this.setDiagnostic(
      'displayHeightRange',
      `${geometryData.minHeight.toFixed(6)},${geometryData.maxHeight.toFixed(6)}`,
    );
    this.setDiagnostic(
      'mathematicalHeightRange',
      `${geometryData.mathematicalMinHeight.toFixed(6)},${geometryData.mathematicalMaxHeight.toFixed(6)}`,
    );

    if (!this.webglRenderer) {
      return;
    }

    this.replaceSurface(geometryData, surfaceAxisTraces);
    this.rebuildGuides();
    this.fitCameraToSurface();
    this.startSurfaceAnimation();
  }

  resize(): void {
    if (!this.webglRenderer || !this.labelRenderer) {
      return;
    }

    const bounds = this.host.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width || this.host.clientWidth || 1));
    const height = Math.max(1, Math.round(bounds.height || this.host.clientHeight || 1));
    this.camera.aspect = width / height;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.webglRenderer.setSize(width, height, false);
    this.labelRenderer.setSize(width, height);
    this.updatePrincipalLabelAnchors(width);
    if (this.surfaceGeometryData) {
      this.fitCameraToSurface();
    }
    this.applyResponsiveComposition(width, height, bounds);
    this.updateGuideFootprintDiagnostics();
  }

  resetView(): void {
    if (!this.controls) {
      return;
    }

    // OrbitControls retains a damped angular delta after pointer release. Run
    // one non-damped update to consume it before restoring the camera, so
    // Reset is authoritative instead of drifting for several frames.
    const dampingEnabled = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.camera.position
      .copy(this.controls.target)
      .addScaledVector(DEFAULT_VIEW_DIRECTION, this.fixedCameraDistance);
    this.camera.up.set(0, 1, 0);
    this.controls.update();
    this.controls.enableDamping = dampingEnabled;
    this.updateCameraDiagnostics();
    this.updateGuideFootprintDiagnostics();
  }

  syncTheme(): void {
    this.palette = this.readPalette();
    this.scene.background = this.palette.background.clone();
    this.webglRenderer?.setClearColor(this.palette.background, 1);

    this.surfaceMaterial?.color.copy(this.palette.surfaceFill);
    for (const [id, material] of this.surfaceTraceMaterials) {
      material.color.copy(this.surfaceTraceColor(id));
    }

    this.wireMaterial?.color.copy(this.palette.wire);
    this.rebuildGuides();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    if (this.animationFrame !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls?.dispose();
    this.controls = null;
    this.disposeObject(this.surfaceGroup);
    this.surfaceTraceMaterials.clear();
    this.disposeObject(this.guidesGroup);
    this.surfaceGroup = null;
    this.guidesGroup = null;
    this.axisLabels.clear();
    this.disposeRenderingElements();
    this.fallback?.remove();
    this.fallback = null;
  }

  private initializeRendering(): void {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(this.palette.background, 1);
    renderer.domElement.className = 'quadratic-plot__canvas';
    renderer.domElement.dataset.animationState = 'idle';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive three-dimensional graph of the applied quadratic form. All axes use solid lines. The x and y axes show the original coordinates; the x prime and y prime axes show the principal directions. Four matching colored traces on the surface show the form along those axes. The omega direction is visually compressed for clarity.',
    );
    renderer.domElement.addEventListener('wheel', this.preventWheel, {
      passive: false,
    });
    this.host.append(renderer.domElement);
    this.webglRenderer = renderer;

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.domElement.className = 'quadratic-plot__labels';
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.inset = '0';
    labelRenderer.domElement.style.pointerEvents = 'none';
    labelRenderer.domElement.setAttribute('aria-hidden', 'true');
    this.host.append(labelRenderer.domElement);
    this.labelRenderer = labelRenderer;

    this.scene.background = this.palette.background.clone();
    this.addLighting();

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.enableRotate = true;
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.ROTATE;
    controls.target.set(0, 0, 0);
    controls.addEventListener('change', this.updateCameraDiagnostics);
    controls.addEventListener('end', this.updateGuideFootprintDiagnostics);
    this.controls = controls;

    this.resetView();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.host);
    }
    this.animationFrame = window.requestAnimationFrame(this.drawFrame);
  }

  private addLighting(): void {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x182033, 1.65);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 8, 5);
    const fill = new THREE.DirectionalLight(0x89aaff, 0.9);
    fill.position.set(-5, 2, -4);
    this.scene.add(hemisphere, key, fill);
  }

  private replaceSurface(
    data: SurfaceGeometryData,
    traces: SurfaceAxisTraceData,
  ): void {
    this.disposeObject(this.surfaceGroup);
    this.surfaceTraceMaterials.clear();
    if (this.surfaceGroup) {
      this.scene.remove(this.surfaceGroup);
    }

    const meshGeometry = new THREE.BufferGeometry();
    meshGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(data.positions.slice(), 3),
    );
    meshGeometry.setIndex(new THREE.BufferAttribute(data.indices.slice(), 1));
    meshGeometry.computeVertexNormals();
    meshGeometry.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial({
      color: this.palette.surfaceFill,
      transparent: true,
      opacity: SURFACE_OPACITY,
      side: THREE.DoubleSide,
      roughness: 0.66,
      metalness: 0.04,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(meshGeometry, material);
    mesh.name = 'quadratic-surface';

    const wireGeometry = new THREE.BufferGeometry();
    wireGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(data.wirePositions.slice(), 3),
    );
    const wireMaterial = new THREE.LineBasicMaterial({
      color: this.palette.wire,
      transparent: true,
      opacity: WIRE_OPACITY,
      depthWrite: false,
    });
    const wire = new THREE.LineSegments(wireGeometry, wireMaterial);
    wire.name = 'quadratic-surface-wire';

    const group = new THREE.Group();
    group.name = 'quadratic-surface-group';
    group.add(mesh, wire);
    const originalTraceRadius = Math.max(0.018, data.domainRadius * 0.012);
    const principalTraceRadius = originalTraceRadius * 0.58;
    group.add(
      this.createSurfaceTrace(
        traces.x,
        originalTraceRadius,
        this.palette.axisX,
        4,
      ),
      this.createSurfaceTrace(
        traces.y,
        originalTraceRadius,
        this.palette.axisY,
        4,
      ),
      this.createSurfaceTrace(
        traces.xPrime,
        principalTraceRadius,
        this.palette.axisXPrime,
        5,
      ),
      this.createSurfaceTrace(
        traces.yPrime,
        principalTraceRadius,
        this.palette.axisYPrime,
        5,
      ),
    );
    this.scene.add(group);
    this.surfaceGroup = group;
    this.surfaceMaterial = material;
    this.wireMaterial = wireMaterial;
  }

  private createSurfaceTrace(
    trace: SurfaceAxisTrace,
    radius: number,
    color: THREE.Color,
    renderOrder: number,
  ): THREE.Mesh {
    const points: THREE.Vector3[] = [];
    for (let offset = 0; offset < trace.positions.length; offset += 3) {
      points.push(
        new THREE.Vector3(
          trace.positions[offset],
          trace.positions[offset + 1],
          trace.positions[offset + 2],
        ),
      );
    }
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.max(16, points.length - 1),
      radius,
      6,
      false,
    );
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: SURFACE_TRACE_OPACITY,
      depthTest: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `surface-trace-${this.surfaceTraceDiagnosticId(trace.id)}`;
    mesh.renderOrder = renderOrder;
    mesh.userData.axisTrace = trace.id;
    this.surfaceTraceMaterials.set(trace.id, material);
    return mesh;
  }

  private surfaceTraceColor(id: SurfaceAxisTraceId): THREE.Color {
    if (id === 'x') return this.palette.axisX;
    if (id === 'y') return this.palette.axisY;
    if (id === 'xPrime') return this.palette.axisXPrime;
    return this.palette.axisYPrime;
  }

  private surfaceTraceDiagnosticId(id: SurfaceAxisTraceId): string {
    if (id === 'xPrime') return 'x-prime';
    if (id === 'yPrime') return 'y-prime';
    return id;
  }

  private rebuildGuides(): void {
    if (!this.webglRenderer) {
      return;
    }

    if (this.guidesGroup) {
      this.scene.remove(this.guidesGroup);
      this.disposeObject(this.guidesGroup);
    }
    this.axisLabels.clear();

    const group = new THREE.Group();
    group.name = 'plot-guides';
    const gridSize = this.guideGridSize();
    const grid = new THREE.GridHelper(
      gridSize,
      12,
      this.palette.grid,
      this.palette.grid,
    );
    grid.position.y = -Math.max(0.003, gridSize * 0.0007);
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const material of gridMaterials) {
      material.transparent = true;
      material.opacity = 0.34;
      material.depthWrite = false;
    }
    group.add(grid);

    // The original coordinate axes reach from one grid boundary to the other,
    // making the common ground plane visually explicit at every plot scale.
    const gridHalfExtent = gridSize / 2;
    const horizontalLength = gridHalfExtent;
    const verticalExtents = this.guideVerticalExtents();
    const headLength = Math.min(0.32, horizontalLength * 0.09);
    const headWidth = headLength * 0.52;
    const coordinateLift = Math.max(0.006, gridSize * 0.0012);
    const xAxis = this.createGroundAxis(
      'axis-x',
      new THREE.Vector3(1, 0, 0),
      horizontalLength,
      this.palette.axisX,
      coordinateLift,
      headLength,
      headWidth,
    );
    const yAxis = this.createGroundAxis(
      'axis-y',
      new THREE.Vector3(0, 0, -1),
      horizontalLength,
      this.palette.axisY,
      coordinateLift,
      headLength,
      headWidth,
    );
    const zAxis = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, -verticalExtents.negative, 0),
      verticalExtents.negative + verticalExtents.positive,
      this.palette.axisZ,
      Math.min(0.34, verticalExtents.positive * 0.12),
      Math.min(0.18, verticalExtents.positive * 0.065),
    );
    zAxis.name = 'axis-omega';
    this.ownArrowGeometry(zAxis);
    this.styleAxisArrow(zAxis, 6);

    // In scene space mathematical y is Three.js -Z, so x, y, omega retain the
    // usual right-handed orientation. Internally u is the eigenvector for the
    // larger eigenvalue and v is its positive orthogonal mate; the plot
    // presents these directions as x′ and y′.
    const { u, v } = principalAxisDirections(this.principalAngle);
    const uDirection = new THREE.Vector3(u[0], 0, -u[1]).normalize();
    const vDirection = new THREE.Vector3(v[0], 0, -v[1]).normalize();
    const halfLengthToGridEdge = (direction: THREE.Vector3): number =>
      gridHalfExtent / Math.max(Math.abs(direction.x), Math.abs(direction.z), 1e-8);
    const uLength = halfLengthToGridEdge(uDirection);
    const vLength = halfLengthToGridEdge(vDirection);
    const principalLift = coordinateLift + Math.max(0.016, gridSize * 0.0024);
    const principalHeadLength = Math.min(0.27, gridHalfExtent * 0.075);
    const principalHeadWidth = principalHeadLength * 0.56;
    const uAxis = this.createGroundAxis(
      'axis-x-prime',
      uDirection,
      uLength,
      this.palette.axisXPrime,
      principalLift,
      principalHeadLength,
      principalHeadWidth,
    );
    const vAxis = this.createGroundAxis(
      'axis-y-prime',
      vDirection,
      vLength,
      this.palette.axisYPrime,
      principalLift,
      principalHeadLength,
      principalHeadWidth,
    );
    group.add(xAxis, yAxis, zAxis, uAxis, vAxis);

    const origin = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.035, this.domainRadius * 0.018), 18, 12),
      new THREE.MeshBasicMaterial({
        color: this.palette.neutral,
        depthTest: false,
      }),
    );
    origin.name = 'plot-origin';
    origin.renderOrder = 9;
    group.add(origin);

    this.addAxisLabel(
      group,
      'x',
      'x',
      new THREE.Vector3(horizontalLength * 1.035, coordinateLift, 0),
      this.palette.axisX,
    );
    this.addAxisLabel(
      group,
      'y',
      'y',
      new THREE.Vector3(0, coordinateLift, -horizontalLength * 1.035),
      this.palette.axisY,
    );
    this.addAxisLabel(
      group,
      'omega',
      '\\omega',
      new THREE.Vector3(0, verticalExtents.positive * 1.07, 0),
      this.palette.axisZ,
    );

    // Offset the principal labels sideways; addAxisLabel also gives their CSS
    // anchors a vertical screen-space offset so coincident axes remain legible.
    const principalLabelOffset = Math.max(0.13, gridHalfExtent * 0.09);
    const uLabelPosition = uDirection
      .clone()
      .multiplyScalar(uLength * 1.025)
      .addScaledVector(vDirection, principalLabelOffset);
    uLabelPosition.y = principalLift;
    const vLabelPosition = vDirection
      .clone()
      .multiplyScalar(vLength * 1.025)
      .addScaledVector(uDirection, -principalLabelOffset);
    vLabelPosition.y = principalLift;
    this.addAxisLabel(group, 'x-prime', "x'", uLabelPosition, this.palette.axisXPrime);
    this.addAxisLabel(group, 'y-prime', "y'", vLabelPosition, this.palette.axisYPrime);

    this.scene.add(group);
    this.guidesGroup = group;
  }

  private createGroundAxis(
    name: string,
    direction: THREE.Vector3,
    halfLength: number,
    color: THREE.Color,
    lift: number,
    headLength: number,
    headWidth: number,
  ): THREE.ArrowHelper {
    const origin = direction.clone().multiplyScalar(-halfLength);
    origin.y = lift;
    const axis = new THREE.ArrowHelper(
      direction,
      origin,
      halfLength * 2,
      color,
      headLength,
      headWidth,
    );
    axis.name = name;
    this.ownArrowGeometry(axis);
    const isPrincipalAxis = name === 'axis-x-prime' || name === 'axis-y-prime';
    this.styleAxisArrow(axis, isPrincipalAxis ? 8 : 6);
    return axis;
  }

  private ownArrowGeometry(axis: THREE.ArrowHelper): void {
    // ArrowHelper instances share module-level line/cone buffers. Guide groups
    // are rebuilt on every form/theme change, so give each helper owned clones
    // before disposeObject recursively releases its resources.
    axis.line.geometry = axis.line.geometry.clone();
    axis.cone.geometry = axis.cone.geometry.clone();
  }

  private styleAxisArrow(
    axis: THREE.ArrowHelper,
    renderOrder: number,
  ): void {
    const lineMaterial = axis.line.material as THREE.LineBasicMaterial;
    const coneMaterial = axis.cone.material as THREE.MeshBasicMaterial;
    lineMaterial.transparent = true;
    lineMaterial.opacity = renderOrder > 6 ? 0.92 : 0.88;
    lineMaterial.depthTest = false;
    lineMaterial.depthWrite = false;
    coneMaterial.transparent = true;
    coneMaterial.opacity = renderOrder > 6 ? 0.94 : 0.9;
    coneMaterial.depthTest = false;
    coneMaterial.depthWrite = false;
    axis.line.renderOrder = renderOrder;
    axis.cone.renderOrder = renderOrder;
  }

  private addAxisLabel(
    group: THREE.Group,
    axisIdentifier: 'x' | 'y' | 'omega' | 'x-prime' | 'y-prime',
    tex: string,
    position: THREE.Vector3,
    color: THREE.Color,
  ): void {
    const element = document.createElement('span');
    const axisClass = axisIdentifier === 'omega'
      ? 'axis-z'
      : `axis-${axisIdentifier}`;
    const familyClass = axisIdentifier === 'x-prime' || axisIdentifier === 'y-prime'
      ? 'principal-axis-label'
      : 'coordinate-axis-label';
    element.className = `quadratic-axis-label ${familyClass} ${axisClass}`;
    element.dataset.axis = axisIdentifier;
    element.dataset.lineStyle = 'solid';
    element.dataset.tex = tex;
    element.setAttribute(
      'aria-label',
      axisIdentifier === 'omega'
        ? 'omega axis'
        : axisIdentifier === 'x-prime'
          ? 'x prime axis'
          : axisIdentifier === 'y-prime'
            ? 'y prime axis'
            : `${axisIdentifier} axis`,
    );
    katex.render(tex, element, {
      displayMode: false,
      throwOnError: false,
      output: 'htmlAndMathml',
      strict: 'ignore',
    });
    element.style.color = `#${color.getHexString()}`;
    const label = new CSS2DObject(element);
    this.axisLabels.set(axisIdentifier, label);
    this.updatePrincipalLabelAnchors(this.host.clientWidth);
    label.position.copy(position);
    group.add(label);
  }

  private updatePrincipalLabelAnchors(width: number): void {
    // Desktop places x′/y′ below coincident x/y endpoints. On mobile that would
    // put the pills under the fixed rail, so anchor them above the endpoints
    // instead; both compositions keep the two coordinate systems distinct.
    const verticalAnchor = width <= 760 ? 2.05 : -1.5;
    this.axisLabels.get('x-prime')?.center.set(0.5, verticalAnchor);
    this.axisLabels.get('y-prime')?.center.set(0.5, verticalAnchor);
  }

  private guideGridSize(): number {
    return Math.max(3.5, this.domainRadius * 2.4);
  }

  private readonly updateGuideFootprintDiagnostics = (): void => {
    if (!this.surfaceGeometryData) {
      return;
    }

    this.camera.updateMatrixWorld();
    const halfExtent = this.guideGridSize() / 2;
    const projected = [
      new THREE.Vector3(-halfExtent, 0, -halfExtent),
      new THREE.Vector3(-halfExtent, 0, halfExtent),
      new THREE.Vector3(halfExtent, 0, -halfExtent),
      new THREE.Vector3(halfExtent, 0, halfExtent),
    ].map((corner) => corner.project(this.camera));
    const xValues = projected.map((corner) => corner.x);
    const yValues = projected.map((corner) => corner.y);
    const width = (Math.max(...xValues) - Math.min(...xValues)) * this.host.clientWidth / 2;
    const height = (Math.max(...yValues) - Math.min(...yValues)) * this.host.clientHeight / 2;
    this.setDiagnostic('guideFootprint', `${width.toFixed(3)},${height.toFixed(3)}`);
  };

  private applyResponsiveComposition(
    width: number,
    height: number,
    hostBounds: DOMRect,
  ): void {
    if (width > 760) {
      this.setDiagnostic('compositionOffset', '0.000000');
      return;
    }

    const summary = document.querySelector<HTMLElement>('.surface-summary');
    const rail = document.querySelector<HTMLElement>('.control-rail');
    if (!summary || !rail) {
      this.setDiagnostic('compositionOffset', '0.000000');
      return;
    }

    const summaryBounds = summary.getBoundingClientRect();
    const railBounds = rail.getBoundingClientRect();
    const safeTop = Math.max(hostBounds.top, summaryBounds.bottom) - hostBounds.top + 8;
    const safeBottom = Math.min(hostBounds.bottom, railBounds.top) - hostBounds.top - 8;
    if (safeBottom <= safeTop) {
      this.setDiagnostic('compositionOffset', '0.000000');
      return;
    }

    const safeCenter = (safeTop + safeBottom) / 2;
    const offset = THREE.MathUtils.clamp(
      height / 2 - safeCenter,
      -height * 0.24,
      height * 0.24,
    );
    this.camera.setViewOffset(width, height, 0, offset, width, height);
    this.setDiagnostic('compositionOffset', offset.toFixed(6));
  }

  private guideVerticalExtents(): { readonly negative: number; readonly positive: number } {
    const context = Math.min(1, Math.max(0.42, this.guideGridSize() * 0.12));
    const negativeSurfaceExtent = Math.max(0, -this.minHeight);
    const positiveSurfaceExtent = Math.max(0, this.maxHeight);
    return {
      negative: negativeSurfaceExtent > 1e-8
        ? Math.max(context, Math.min(8, negativeSurfaceExtent * 1.08))
        : context,
      positive: positiveSurfaceExtent > 1e-8
        ? Math.max(context, Math.min(8, positiveSurfaceExtent * 1.08))
        : context,
    };
  }

  private fitCameraToSurface(): void {
    if (!this.controls) {
      return;
    }

    const gridHalfExtent = this.guideGridSize() / 2;
    const principalLabelOffset = Math.max(0.13, gridHalfExtent * 0.09);
    const horizontalHalfSpan = Math.max(
      this.domainRadius,
      gridHalfExtent * 1.035 + principalLabelOffset,
    );

    const verticalGuideExtents = this.guideVerticalExtents();
    const overallMinimum = Math.min(this.minHeight, -verticalGuideExtents.negative * 1.08);
    const overallMaximum = Math.max(this.maxHeight, verticalGuideExtents.positive * 1.12);
    const verticalCenter = (overallMinimum + overallMaximum) / 2;
    const relativeMinimum = overallMinimum - verticalCenter;
    const relativeMaximum = overallMaximum - verticalCenter;
    const verticalFov = THREE.MathUtils.degToRad(this.camera.fov);
    const oldDirection = this.camera.position.clone().sub(this.controls.target);
    if (oldDirection.lengthSq() < 1e-8) {
      oldDirection.copy(DEFAULT_VIEW_DIRECTION);
    } else {
      oldDirection.normalize();
    }

    // Fit the actual guide/surface box in the current camera orientation. A
    // bounding sphere substantially over-frames one-sided paraboloids because
    // it combines unrelated horizontal and vertical extremes.
    const forward = oldDirection.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize();
    if (right.lengthSq() < 1e-8) {
      right.set(1, 0, 0);
    }
    const screenUp = new THREE.Vector3().crossVectors(right, forward).normalize();
    const tangentVertical = Math.tan(verticalFov / 2);
    const tangentHorizontal = tangentVertical * Math.max(this.camera.aspect, 0.01);
    const projectionPadding = 1.04;
    let requiredDistance = 0;
    for (const x of [-horizontalHalfSpan, horizontalHalfSpan]) {
      for (const y of [relativeMinimum, relativeMaximum]) {
        for (const z of [-horizontalHalfSpan, horizontalHalfSpan]) {
          const corner = new THREE.Vector3(x, y, z);
          const towardCamera = corner.dot(oldDirection);
          requiredDistance = Math.max(
            requiredDistance,
            towardCamera + Math.abs(corner.dot(right)) * projectionPadding / tangentHorizontal,
            towardCamera + Math.abs(corner.dot(screenUp)) * projectionPadding / tangentVertical,
          );
        }
      }
    }
    this.fixedCameraDistance = Math.max(6, requiredDistance + 0.12);
    this.camera.near = Math.max(0.01, this.fixedCameraDistance / 2_000);
    this.camera.far = Math.max(1_000, this.fixedCameraDistance * 12);
    this.camera.updateProjectionMatrix();

    this.controls.target.set(0, verticalCenter, 0);
    this.controls.minDistance = this.fixedCameraDistance;
    this.controls.maxDistance = this.fixedCameraDistance;
    this.camera.position
      .copy(this.controls.target)
      .addScaledVector(oldDirection, this.fixedCameraDistance);
    this.controls.update();
    this.updateCameraDiagnostics();
    this.updateGuideFootprintDiagnostics();
  }

  private lockCameraDistance(): void {
    if (!this.controls) {
      return;
    }

    const offset = this.camera.position.clone().sub(this.controls.target);
    const currentDistance = offset.length();
    if (currentDistance < 1e-8) {
      offset.copy(DEFAULT_VIEW_DIRECTION);
    } else if (Math.abs(currentDistance - this.fixedCameraDistance) < 1e-5) {
      return;
    }

    this.camera.position
      .copy(this.controls.target)
      .addScaledVector(offset.normalize(), this.fixedCameraDistance);
  }

  private startSurfaceAnimation(): void {
    if (!this.surfaceGroup || !this.surfaceMaterial || !this.wireMaterial) {
      return;
    }

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      this.surfaceGroup.position.y = 0;
      this.surfaceMaterial.opacity = SURFACE_OPACITY;
      this.wireMaterial.opacity = WIRE_OPACITY;
      this.setSurfaceTraceOpacity(SURFACE_TRACE_OPACITY);
      this.animation = null;
      this.setDiagnostic('animationState', 'idle');
      return;
    }

    const visibleSpan = Math.max(
      this.domainRadius,
      Math.abs(this.minHeight),
      Math.abs(this.maxHeight),
    );
    const rise = Math.min(0.55, Math.max(0.18, visibleSpan * 0.08));
    this.surfaceGroup.position.y = -rise;
    this.surfaceMaterial.opacity = 0;
    this.wireMaterial.opacity = 0;
    this.setSurfaceTraceOpacity(0);
    this.animation = {
      startedAt: this.clockNow(),
      duration: ANIMATION_DURATION,
      rise,
    };
    this.setDiagnostic('animationState', 'running');
  }

  private updateSurfaceAnimation(timestamp: number): void {
    if (
      !this.animation ||
      !this.surfaceGroup ||
      !this.surfaceMaterial ||
      !this.wireMaterial
    ) {
      return;
    }

    const progress = THREE.MathUtils.clamp(
      (timestamp - this.animation.startedAt) / this.animation.duration,
      0,
      1,
    );
    const eased = 1 - (1 - progress) ** 3;
    this.surfaceGroup.position.y = -this.animation.rise * (1 - eased);
    this.surfaceMaterial.opacity = SURFACE_OPACITY * eased;
    this.wireMaterial.opacity = WIRE_OPACITY * eased;
    this.setSurfaceTraceOpacity(SURFACE_TRACE_OPACITY * eased);

    if (progress >= 1) {
      this.surfaceGroup.position.y = 0;
      this.surfaceMaterial.opacity = SURFACE_OPACITY;
      this.wireMaterial.opacity = WIRE_OPACITY;
      this.setSurfaceTraceOpacity(SURFACE_TRACE_OPACITY);
      this.animation = null;
      this.setDiagnostic('animationState', 'idle');
    }
  }

  private setSurfaceTraceOpacity(opacity: number): void {
    for (const material of this.surfaceTraceMaterials.values()) {
      material.opacity = opacity;
    }
  }

  private readPalette(): PlotPalette {
    const styles = getComputedStyle(this.host);
    return {
      background: this.readColor(styles, '--plot-background', '#0b1020'),
      grid: this.readColor(styles, '--plot-grid', '#73809a'),
      wire: this.readColor(styles, '--plot-wire', '#d8e3ff'),
      surfaceFill: this.readColor(styles, '--surface-fill', '#3d8fd1'),
      neutral: this.readColor(styles, '--surface-neutral', '#35b9aa'),
      axisX: this.readColor(styles, '--axis-x', '#ff6d86'),
      axisY: this.readColor(styles, '--axis-y', '#59dba6'),
      axisZ: this.readColor(styles, '--axis-z', '#ffd166'),
      axisXPrime: this.readColor(styles, '--axis-x-prime', '#b78cff'),
      axisYPrime: this.readColor(styles, '--axis-y-prime', '#f0c873'),
    };
  }

  private readColor(
    styles: CSSStyleDeclaration,
    variable: string,
    fallback: string,
  ): THREE.Color {
    const value = styles.getPropertyValue(variable).trim() || fallback;
    try {
      return new THREE.Color(value);
    } catch {
      return new THREE.Color(fallback);
    }
  }

  private setDiagnostic(
    name:
      | 'surfaceKind'
      | 'domainRadius'
      | 'cameraDistance'
      | 'cameraPosition'
      | 'animationState'
      | 'principalAngle'
      | 'compositionOffset'
      | 'verticalScale'
      | 'displayHeightRange'
      | 'mathematicalHeightRange'
      | 'guideFootprint'
      | 'surfaceColorMode'
      | 'coordinateOrientation'
      | 'surfaceTraceCount'
      | 'surfaceTraceKinds',
    value: string | SurfaceKind,
  ): void {
    this.host.dataset[name] = value;
    if (this.webglRenderer) {
      this.webglRenderer.domElement.dataset[name] = value;
    }
  }

  private installFallback(): void {
    const fallback = document.createElement('div');
    fallback.className = 'webgl-fallback';
    fallback.setAttribute('role', 'status');
    fallback.textContent =
      'The interactive 3D preview is unavailable in this browser. The exact quadratic-form analysis is still available.';
    this.host.append(fallback);
    this.host.dataset.rendererState = 'unavailable';
    this.fallback = fallback;
  }

  private disposeRenderingElements(): void {
    if (this.webglRenderer) {
      this.webglRenderer.domElement.removeEventListener('wheel', this.preventWheel);
      this.webglRenderer.dispose();
      this.webglRenderer.forceContextLoss();
      this.webglRenderer.domElement.remove();
      this.webglRenderer = null;
    }
    this.labelRenderer?.domElement.remove();
    this.labelRenderer = null;
  }

  private disposeObject(object: THREE.Object3D | null): void {
    if (!object) {
      return;
    }

    object.traverse((child) => {
      if (child instanceof CSS2DObject) {
        child.element.remove();
      }
      const renderable = child as THREE.Mesh | THREE.LineSegments;
      renderable.geometry?.dispose();
      const materials = Array.isArray(renderable.material)
        ? renderable.material
        : renderable.material
          ? [renderable.material]
          : [];
      for (const material of materials) {
        material.dispose();
      }
    });
  }
}
