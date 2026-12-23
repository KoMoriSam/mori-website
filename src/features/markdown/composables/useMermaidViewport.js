import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const DEFAULT_ZOOM = 1;
const MIN_RELATIVE_ZOOM = 0.25;
const MAX_RELATIVE_ZOOM = 5;
const ZOOM_FACTOR = 1.25;
const ZOOM_EPSILON = 0.001;
const PAN_EPSILON = 0.5;
const SCALE_BAKE_EPSILON = 0.002;
const MAX_BAKED_DIMENSION = 8192;
const BAKE_SETTLE_DELAY = 140;
const WHEEL_ZOOM_SENSITIVITY = 0.002;
const PINCH_WHEEL_ZOOM_SENSITIVITY = 0.01;
const MAX_WHEEL_DELTA = 240;
const HOLD_ZOOM_DELAY = 180;
const HOLD_ZOOM_RATE = 1.2;
const ZOOM_SMOOTH_TIME_CONSTANT = 55;
const RESET_ANIMATION_DURATION = 180;
const MOBILE_TARGET_LABEL_FONT_SIZE = 10;
const DESKTOP_TARGET_LABEL_FONT_SIZE = 14;
const DESKTOP_MEDIA_QUERY = "(min-width: 48rem)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const PAN_BOUNDARY_SPACE = 48;
const MOBILE_DIAGRAM_EDGE_INSET = 12;
const DESKTOP_DIAGRAM_EDGE_INSET = 24;

const getLabelFontSize = (svg) => {
  const fontSizes = [
    ...svg.querySelectorAll(
      "text, foreignObject p, foreignObject span, foreignObject div",
    ),
  ]
    .map((element) => Number.parseFloat(getComputedStyle(element).fontSize))
    .filter((fontSize) => Number.isFinite(fontSize) && fontSize > 0)
    .sort((a, b) => a - b);

  if (!fontSizes.length) {
    return (
      Number.parseFloat(getComputedStyle(svg).fontSize) ||
      DESKTOP_TARGET_LABEL_FONT_SIZE
    );
  }

  return fontSizes[Math.floor(fontSizes.length / 2)];
};

export const useMermaidViewport = ({
  viewerRoot,
  previewStage,
  previewCanvas,
  diagramHost,
  viewMode,
  renderStatus,
  isLeftToRightDiagram,
  isRightToLeftDiagram,
  onReflowWidth,
}) => {
  const canZoomIn = ref(true);
  const canZoomOut = ref(true);
  const isDefaultView = ref(true);

  let zoom = DEFAULT_ZOOM;
  let minZoom = MIN_RELATIVE_ZOOM;
  let maxZoom = MAX_RELATIVE_ZOOM;
  let panX = 0;
  let panY = 0;
  let defaultPanX = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let dragging = false;

  let panStart = null;
  let pinchStart = null;
  let resizeObserver = null;
  let svgElement = null;
  let wrapperElement = null;
  let initialViewBox = null;
  let defaultRenderScale = 1;
  let settledScale = 1;
  let sourceLabelFontSize = DESKTOP_TARGET_LABEL_FONT_SIZE;
  let desktopMediaQuery = null;
  let reducedMotionQuery = null;
  let zoomFrameId = null;
  let zoomAnimation = null;
  let bakeTimer = null;
  let holdDirection = 0;
  let holdDelayTimer = null;
  let holdFrameId = null;
  let holdLastTimestamp = null;
  let suppressHoldClick = false;
  let suppressHoldClickTimer = null;
  const activePointers = new Map();

  const syncControlStates = () => {
    const nextCanZoomIn = zoom < maxZoom - ZOOM_EPSILON;
    const nextCanZoomOut = zoom > minZoom + ZOOM_EPSILON;
    const nextIsDefaultView =
      Math.abs(zoom - DEFAULT_ZOOM) <= ZOOM_EPSILON &&
      Math.abs(panX - defaultPanX) <= PAN_EPSILON &&
      Math.abs(panY) <= PAN_EPSILON;

    if (canZoomIn.value !== nextCanZoomIn) canZoomIn.value = nextCanZoomIn;
    if (canZoomOut.value !== nextCanZoomOut) canZoomOut.value = nextCanZoomOut;
    if (isDefaultView.value !== nextIsDefaultView) {
      isDefaultView.value = nextIsDefaultView;
    }
  };

  const getTargetLabelFontSize = () =>
    desktopMediaQuery?.matches
      ? DESKTOP_TARGET_LABEL_FONT_SIZE
      : MOBILE_TARGET_LABEL_FONT_SIZE;

  const getDiagramEdgeInset = () =>
    desktopMediaQuery?.matches
      ? DESKTOP_DIAGRAM_EDGE_INSET
      : MOBILE_DIAGRAM_EDGE_INSET;

  const prefersReducedMotion = () => reducedMotionQuery?.matches ?? false;

  const measureViewport = () => {
    const canvas = previewCanvas.value;
    viewportWidth = canvas?.clientWidth ?? 0;
    viewportHeight = canvas?.clientHeight ?? 0;
  };

  const getDiagramWidth = () => {
    const containerWidth =
      viewportWidth ||
      previewCanvas.value?.clientWidth ||
      viewerRoot.value?.clientWidth ||
      0;
    return Math.max(0, containerWidth - getDiagramEdgeInset() * 2);
  };

  const getBaseScale = () => {
    if (!initialViewBox || viewportWidth <= 0 || viewportHeight <= 0) return 0;

    const edgeInset = getDiagramEdgeInset();
    return Math.min(
      Math.max(0, viewportWidth - edgeInset * 2) / initialViewBox.width,
      Math.max(0, viewportHeight - edgeInset * 2) / initialViewBox.height,
    );
  };

  const getRenderScale = (targetZoom = zoom) => defaultRenderScale * targetZoom;

  const clampZoom = (value) => Math.min(maxZoom, Math.max(minZoom, value));

  const getClampedBakedScale = (scale) => {
    if (!initialViewBox) return scale;
    const maxDimension = Math.max(initialViewBox.width, initialViewBox.height);
    if (maxDimension <= 0) return scale;
    return Math.min(scale, MAX_BAKED_DIMENSION / maxDimension);
  };

  const setInteracting = (active) => {
    if (!wrapperElement) return;
    const nextWillChange = active ? "transform" : "";
    if (wrapperElement.style.willChange !== nextWillChange) {
      wrapperElement.style.willChange = nextWillChange;
    }
  };

  const clearBakeTimer = () => {
    if (bakeTimer !== null) {
      clearTimeout(bakeTimer);
      bakeTimer = null;
    }
  };

  const stopZoomAnimation = () => {
    zoomAnimation = null;
    if (zoomFrameId !== null) {
      cancelAnimationFrame(zoomFrameId);
      zoomFrameId = null;
    }
  };

  const clearHoldClickSuppression = () => {
    suppressHoldClick = false;
    if (suppressHoldClickTimer !== null) {
      clearTimeout(suppressHoldClickTimer);
      suppressHoldClickTimer = null;
    }
  };

  const applyTransform = () => {
    if (!wrapperElement || !initialViewBox) return;

    const renderScale = getRenderScale();
    const liveScale = settledScale > 0 ? renderScale / settledScale : 1;
    wrapperElement.style.transform =
      Math.abs(liveScale - 1) <= 1e-4
        ? `translate3d(${panX}px, ${panY}px, 0) translate(-50%, -50%)`
        : `translate3d(${panX}px, ${panY}px, 0) scale(${liveScale}) translate(-50%, -50%)`;
  };

  const commitSettledScale = () => {
    clearBakeTimer();
    if (!wrapperElement || !initialViewBox) return;

    const nextBakedScale = getClampedBakedScale(getRenderScale());
    if (
      Math.abs(nextBakedScale - settledScale) > SCALE_BAKE_EPSILON ||
      !wrapperElement.style.width
    ) {
      settledScale = nextBakedScale;
      wrapperElement.style.width = `${initialViewBox.width * settledScale}px`;
      wrapperElement.style.height = `${initialViewBox.height * settledScale}px`;
    }
    applyTransform();
    if (!dragging && !holdDirection && zoomFrameId === null) {
      setInteracting(false);
    }
  };

  const scheduleSettledBake = () => {
    clearBakeTimer();
    bakeTimer = window.setTimeout(() => {
      bakeTimer = null;
      commitSettledScale();
    }, BAKE_SETTLE_DELAY);
  };

  function handleHoldRelease() {
    stopHoldZoom();
  }

  function stopHoldZoom({ clearSuppression = false } = {}) {
    const wasHolding = Boolean(holdDirection || holdFrameId !== null);
    holdDirection = 0;
    if (holdDelayTimer !== null) {
      clearTimeout(holdDelayTimer);
      holdDelayTimer = null;
    }
    if (holdFrameId !== null) {
      cancelAnimationFrame(holdFrameId);
      holdFrameId = null;
    }
    window.removeEventListener("pointerup", handleHoldRelease);
    window.removeEventListener("pointercancel", handleHoldRelease);
    if (clearSuppression) {
      clearHoldClickSuppression();
    } else if (suppressHoldClick && suppressHoldClickTimer === null) {
      suppressHoldClickTimer = window.setTimeout(() => {
        suppressHoldClickTimer = null;
        suppressHoldClick = false;
      }, 0);
    }
    if (wasHolding) commitSettledScale();
  }

  const syncSvgCanvasSize = (svg = svgElement) => {
    if (!svg) return;

    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.style.removeProperty("width");
    svg.style.removeProperty("height");
    svg.style.removeProperty("max-width");
    svg.style.removeProperty("max-height");
    svg.style.aspectRatio = "auto";
  };

  const syncCanvasDimensions = () => {
    if (!svgElement || !initialViewBox || !previewStage.value) return;

    defaultRenderScale = getTargetLabelFontSize() / sourceLabelFontSize;
    const preferredHeight = Math.ceil(
      initialViewBox.height * defaultRenderScale + getDiagramEdgeInset() * 2,
    );
    previewStage.value.style.setProperty(
      "--mermaid-canvas-height",
      `${preferredHeight}px`,
    );
    syncSvgCanvasSize();
  };

  const getPanBounds = (targetZoom = zoom) => {
    if (!initialViewBox || viewportWidth <= 0 || viewportHeight <= 0) {
      return { x: 0, y: 0 };
    }

    const renderScale = getRenderScale(targetZoom);
    const contentWidth = initialViewBox.width * renderScale;
    const contentHeight = initialViewBox.height * renderScale;
    const getBoundary = (contentSize, viewportSize) =>
      contentSize >= viewportSize
        ? (contentSize - viewportSize) / 2 + PAN_BOUNDARY_SPACE
        : Math.max(
            PAN_BOUNDARY_SPACE,
            (viewportSize - contentSize) / 2 - PAN_BOUNDARY_SPACE,
          );

    return {
      x: getBoundary(contentWidth, viewportWidth),
      y: getBoundary(contentHeight, viewportHeight),
    };
  };

  const clampPan = (nextX = panX, nextY = panY, targetZoom = zoom) => {
    const bounds = getPanBounds(targetZoom);
    panX = Math.min(bounds.x, Math.max(-bounds.x, nextX));
    panY = Math.min(bounds.y, Math.max(-bounds.y, nextY));
  };

  const getDefaultPanX = () => {
    if (
      (!isLeftToRightDiagram.value && !isRightToLeftDiagram.value) ||
      !initialViewBox ||
      viewportWidth <= 0
    ) {
      return 0;
    }

    const contentWidth = initialViewBox.width * getRenderScale(DEFAULT_ZOOM);
    if (contentWidth <= viewportWidth) return 0;
    const horizontalOffset =
      (contentWidth - viewportWidth) / 2 + getDiagramEdgeInset();
    return isLeftToRightDiagram.value ? horizontalOffset : -horizontalOffset;
  };

  const getViewportOffsets = () => ({
    zoom,
    x: panX - defaultPanX,
    y: panY,
  });

  const syncResponsiveViewport = (view = getViewportOffsets()) => {
    if (viewportWidth <= 0 || viewportHeight <= 0 || !initialViewBox) return;

    const baseScale = getBaseScale();
    const fitZoom =
      baseScale > 0 && defaultRenderScale > 0
        ? baseScale / defaultRenderScale
        : DEFAULT_ZOOM;
    minZoom = Math.min(MIN_RELATIVE_ZOOM, fitZoom * MIN_RELATIVE_ZOOM);
    maxZoom = Math.max(MAX_RELATIVE_ZOOM, fitZoom * 2);

    zoom = clampZoom(view.zoom);
    defaultPanX = getDefaultPanX();
    clampPan(defaultPanX + view.x, view.y);
    syncControlStates();
  };

  const initializeSvgViewport = (view) => {
    const nextSvg = diagramHost.value?.querySelector("svg");
    if (!nextSvg || nextSvg === svgElement) return;

    const viewBox = nextSvg.viewBox?.baseVal;
    if (!viewBox || viewBox.width <= 0 || viewBox.height <= 0) return;

    svgElement = nextSvg;
    wrapperElement = nextSvg.parentElement;
    sourceLabelFontSize = getLabelFontSize(nextSvg);
    let contentBounds = null;
    try {
      contentBounds = nextSvg.getBBox();
    } catch {
      // 不支持 getBBox 时沿用 Mermaid 提供的 viewBox。
    }
    const fittedBounds =
      contentBounds?.width > 0 && contentBounds?.height > 0
        ? contentBounds
        : viewBox;
    initialViewBox = {
      x: fittedBounds.x,
      y: fittedBounds.y,
      width: fittedBounds.width,
      height: fittedBounds.height,
    };
    nextSvg.setAttribute(
      "viewBox",
      `${initialViewBox.x} ${initialViewBox.y} ${initialViewBox.width} ${initialViewBox.height}`,
    );
    nextSvg.setAttribute("preserveAspectRatio", "none");
    syncCanvasDimensions();
    measureViewport();
    syncResponsiveViewport(view);
    settledScale = 0;
    commitSettledScale();
  };

  const syncResponsiveLayout = () => {
    if (viewMode.value !== "preview" || renderStatus.value !== "ready") return;
    stopZoomAnimation();
    clearBakeTimer();
    measureViewport();
    syncResponsiveViewport();
    commitSettledScale();
    const width = getDiagramWidth();
    if (width > 0) onReflowWidth?.(width);
  };

  const syncResponsiveLabelScale = () => {
    syncCanvasDimensions();
    syncResponsiveLayout();
  };

  const resetViewport = () => {
    stopZoomAnimation();
    clearBakeTimer();
    stopHoldZoom({ clearSuppression: true });
    setInteracting(false);
    svgElement = null;
    wrapperElement = null;
    initialViewBox = null;
    defaultRenderScale = 1;
    settledScale = 1;
    defaultPanX = 0;
    sourceLabelFontSize = DESKTOP_TARGET_LABEL_FONT_SIZE;
    minZoom = MIN_RELATIVE_ZOOM;
    maxZoom = MAX_RELATIVE_ZOOM;
    zoom = DEFAULT_ZOOM;
    panX = 0;
    panY = 0;
    syncControlStates();
    previewStage.value?.style.removeProperty("--mermaid-canvas-height");
  };

  const getCanvasFocalPoint = (clientX, clientY) => {
    const bounds = previewCanvas.value?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };

    return {
      x: clientX - (bounds.left + bounds.width / 2),
      y: clientY - (bounds.top + bounds.height / 2),
    };
  };

  const applyZoomAt = (targetZoom, focalX = 0, focalY = 0) => {
    const prevZoom = zoom;
    const nextZoom = clampZoom(targetZoom);
    if (Math.abs(nextZoom - prevZoom) <= Number.EPSILON) return false;

    const zoomRatio = nextZoom / prevZoom;
    zoom = nextZoom;
    clampPan(
      focalX - (focalX - panX) * zoomRatio,
      focalY - (focalY - panY) * zoomRatio,
      nextZoom,
    );
    applyTransform();
    syncControlStates();
    return true;
  };

  const animateZoomByFactor = (factor, focalX = 0, focalY = 0) => {
    const baseTarget =
      zoomAnimation?.mode === "focal" ? zoomAnimation.targetZoom : zoom;
    const targetZoom = clampZoom(baseTarget * factor);

    if (
      prefersReducedMotion() ||
      Math.abs(Math.log(targetZoom) - Math.log(zoom)) <= ZOOM_EPSILON
    ) {
      stopZoomAnimation();
      if (applyZoomAt(targetZoom, focalX, focalY)) commitSettledScale();
      return;
    }

    clearBakeTimer();
    setInteracting(true);

    if (zoomAnimation?.mode === "focal") {
      zoomAnimation.targetZoom = targetZoom;
      zoomAnimation.focalX = focalX;
      zoomAnimation.focalY = focalY;
    } else {
      stopZoomAnimation();
      zoomAnimation = {
        mode: "focal",
        targetZoom,
        focalX,
        focalY,
        lastTimestamp: null,
      };
    }

    if (zoomFrameId !== null) return;

    const step = (now) => {
      if (!zoomAnimation || zoomAnimation.mode !== "focal") {
        zoomFrameId = null;
        return;
      }

      const dt =
        zoomAnimation.lastTimestamp === null
          ? 8
          : Math.min(50, Math.max(0, now - zoomAnimation.lastTimestamp));
      zoomAnimation.lastTimestamp = now;

      if (dt <= 0) {
        zoomFrameId = requestAnimationFrame(step);
        return;
      }

      const alpha = 1 - Math.exp(-dt / ZOOM_SMOOTH_TIME_CONSTANT);
      const currentLog = Math.log(zoom);
      const targetLog = Math.log(zoomAnimation.targetZoom);

      if (Math.abs(targetLog - currentLog) <= ZOOM_EPSILON) {
        applyZoomAt(
          zoomAnimation.targetZoom,
          zoomAnimation.focalX,
          zoomAnimation.focalY,
        );
        stopZoomAnimation();
        scheduleSettledBake();
        return;
      }

      const nextZoom = Math.exp(currentLog + (targetLog - currentLog) * alpha);
      if (!applyZoomAt(nextZoom, zoomAnimation.focalX, zoomAnimation.focalY)) {
        stopZoomAnimation();
        scheduleSettledBake();
        return;
      }

      zoomFrameId = requestAnimationFrame(step);
    };

    zoomFrameId = requestAnimationFrame(step);
  };

  const resetView = () => {
    stopHoldZoom({ clearSuppression: true });
    stopZoomAnimation();
    clearBakeTimer();
    const targetPanX = getDefaultPanX();
    defaultPanX = targetPanX;

    if (prefersReducedMotion()) {
      zoom = DEFAULT_ZOOM;
      panX = targetPanX;
      panY = 0;
      syncControlStates();
      commitSettledScale();
      return;
    }

    const startZoom = zoom;
    const startPanX = panX;
    const startPanY = panY;
    if (
      Math.abs(startZoom - DEFAULT_ZOOM) <= ZOOM_EPSILON &&
      Math.abs(startPanX - targetPanX) <= PAN_EPSILON &&
      Math.abs(startPanY) <= PAN_EPSILON
    ) {
      zoom = DEFAULT_ZOOM;
      panX = targetPanX;
      panY = 0;
      syncControlStates();
      commitSettledScale();
      return;
    }

    setInteracting(true);
    let startTime = null;
    zoomAnimation = { mode: "reset" };
    const step = (now) => {
      if (!zoomAnimation || zoomAnimation.mode !== "reset") {
        zoomFrameId = null;
        return;
      }

      if (startTime === null) startTime = now;
      const progress = Math.min(
        1,
        Math.max(0, (now - startTime) / RESET_ANIMATION_DURATION),
      );
      const eased = 1 - (1 - progress) ** 3;
      zoom = Math.exp(
        Math.log(startZoom) +
          (Math.log(DEFAULT_ZOOM) - Math.log(startZoom)) * eased,
      );
      panX = startPanX + (targetPanX - startPanX) * eased;
      panY = startPanY + (0 - startPanY) * eased;
      applyTransform();
      syncControlStates();

      if (progress < 1) {
        zoomFrameId = requestAnimationFrame(step);
        return;
      }

      stopZoomAnimation();
      zoom = DEFAULT_ZOOM;
      panX = targetPanX;
      panY = 0;
      syncControlStates();
      commitSettledScale();
    };

    zoomFrameId = requestAnimationFrame(step);
  };

  const startHoldZoom = (direction, event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    stopHoldZoom({ clearSuppression: true });
    holdDirection = direction;
    window.addEventListener("pointerup", handleHoldRelease);
    window.addEventListener("pointercancel", handleHoldRelease);
    holdDelayTimer = window.setTimeout(() => {
      holdDelayTimer = null;
      suppressHoldClick = true;
      stopZoomAnimation();
      clearBakeTimer();
      setInteracting(true);
      holdLastTimestamp = null;
      const step = (now) => {
        if (!holdDirection) return;

        const dt =
          holdLastTimestamp === null
            ? 1 / 60
            : Math.min(0.05, Math.max(0, (now - holdLastTimestamp) / 1000));
        holdLastTimestamp = now;
        if (dt <= 0) {
          holdFrameId = requestAnimationFrame(step);
          return;
        }

        const factor = Math.exp(holdDirection * HOLD_ZOOM_RATE * dt);
        if (!applyZoomAt(zoom * factor)) {
          stopHoldZoom();
          return;
        }

        holdFrameId = requestAnimationFrame(step);
      };
      holdFrameId = requestAnimationFrame(step);
    }, HOLD_ZOOM_DELAY);
  };

  const handleZoomButtonClick = (direction) => {
    if (suppressHoldClick) {
      clearHoldClickSuppression();
      return;
    }

    animateZoomByFactor(direction > 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR);
  };

  const normalizeWheelDeltaY = (event) => {
    let delta = event.deltaY;
    if (event.deltaMode === 1) delta *= 32;
    else if (event.deltaMode === 2) delta *= viewportHeight || 320;
    return Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, delta));
  };

  const handleCanvasKeydown = (event) => {
    if (["+", "="].includes(event.key)) {
      event.preventDefault();
      animateZoomByFactor(ZOOM_FACTOR);
    } else if (event.key === "-") {
      event.preventDefault();
      animateZoomByFactor(1 / ZOOM_FACTOR);
    } else if (event.key === "0") {
      event.preventDefault();
      resetView();
    }
  };

  const handleCanvasWheel = (event) => {
    if (event.deltaY === 0) return;

    const deltaY = normalizeWheelDeltaY(event);
    const sensitivity = event.ctrlKey
      ? PINCH_WHEEL_ZOOM_SENSITIVITY
      : WHEEL_ZOOM_SENSITIVITY;
    const factor = Math.exp(-deltaY * sensitivity);
    const focal = getCanvasFocalPoint(event.clientX, event.clientY);

    if (event.ctrlKey || prefersReducedMotion()) {
      stopZoomAnimation();
      setInteracting(true);
      if (applyZoomAt(zoom * factor, focal.x, focal.y)) {
        scheduleSettledBake();
      } else {
        setInteracting(false);
      }
      return;
    }

    animateZoomByFactor(factor, focal.x, focal.y);
  };

  const startPan = (event) => {
    stopZoomAnimation();
    clearBakeTimer();
    stopHoldZoom({ clearSuppression: true });

    if (event.pointerType === "touch") {
      activePointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      event.currentTarget.setPointerCapture(event.pointerId);

      if (activePointers.size === 2) {
        const pointers = [...activePointers.entries()].slice(0, 2);
        const [, first] = pointers[0];
        const [, second] = pointers[1];
        const bounds = previewCanvas.value?.getBoundingClientRect();
        pinchStart = {
          pointerIds: pointers.map(([pointerId]) => pointerId),
          distance: Math.hypot(second.x - first.x, second.y - first.y),
          midpointX: (first.x + second.x) / 2,
          midpointY: (first.y + second.y) / 2,
          canvasCenterX: (bounds?.left ?? 0) + (bounds?.width ?? 0) / 2,
          canvasCenterY: (bounds?.top ?? 0) + (bounds?.height ?? 0) / 2,
          zoom,
          panX,
          panY,
        };
        panStart = null;
        dragging = true;
        setInteracting(true);
        return;
      }

      if (activePointers.size > 2) return;
    }

    if (event.button !== 0) return;

    dragging = true;
    setInteracting(true);
    panStart = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      panX,
      panY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const movePan = (event) => {
    if (activePointers.has(event.pointerId)) {
      activePointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
    }

    if (pinchStart) {
      const [first, second] = pinchStart.pointerIds.map((pointerId) =>
        activePointers.get(pointerId),
      );
      if (!first || !second) return;

      const distance = Math.hypot(second.x - first.x, second.y - first.y);
      const nextZoom = clampZoom(
        pinchStart.zoom * (distance / Math.max(1, pinchStart.distance)),
      );
      const midpointX = (first.x + second.x) / 2;
      const midpointY = (first.y + second.y) / 2;
      const startFocalX = pinchStart.midpointX - pinchStart.canvasCenterX;
      const startFocalY = pinchStart.midpointY - pinchStart.canvasCenterY;
      const currentFocalX = midpointX - pinchStart.canvasCenterX;
      const currentFocalY = midpointY - pinchStart.canvasCenterY;
      const zoomRatio = nextZoom / pinchStart.zoom;

      zoom = nextZoom;
      clampPan(
        currentFocalX - (startFocalX - pinchStart.panX) * zoomRatio,
        currentFocalY - (startFocalY - pinchStart.panY) * zoomRatio,
        nextZoom,
      );
      applyTransform();
      syncControlStates();
      return;
    }

    if (!dragging || !panStart) return;

    clampPan(
      panStart.panX + event.clientX - panStart.pointerX,
      panStart.panY + event.clientY - panStart.pointerY,
    );
    applyTransform();
    syncControlStates();
  };

  const endPan = (event) => {
    activePointers.delete(event.pointerId);

    if (pinchStart?.pointerIds.includes(event.pointerId)) {
      pinchStart = null;
      const remainingPointer = activePointers.entries().next().value;

      if (remainingPointer) {
        const [, point] = remainingPointer;
        panStart = {
          pointerX: point.x,
          pointerY: point.y,
          panX,
          panY,
        };
        dragging = true;
      } else {
        panStart = null;
        dragging = false;
        commitSettledScale();
      }
    } else if (activePointers.size === 0) {
      dragging = false;
      panStart = null;
      commitSettledScale();
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  onMounted(() => {
    desktopMediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    desktopMediaQuery.addEventListener("change", syncResponsiveLabelScale);
    reducedMotionQuery = window.matchMedia(REDUCED_MOTION_QUERY);

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(syncResponsiveLayout);
      if (previewCanvas.value) resizeObserver.observe(previewCanvas.value);
    }
  });

  watch(
    viewMode,
    (mode) => {
      if (mode !== "preview") {
        stopZoomAnimation();
        clearBakeTimer();
        stopHoldZoom({ clearSuppression: true });
        setInteracting(false);
      }
    },
    { flush: "post" },
  );

  onBeforeUnmount(() => {
    stopZoomAnimation();
    clearBakeTimer();
    stopHoldZoom({ clearSuppression: true });
    setInteracting(false);
    resizeObserver?.disconnect();
    desktopMediaQuery?.removeEventListener("change", syncResponsiveLabelScale);
  });

  return {
    canZoomIn,
    canZoomOut,
    isDefaultView,
    getDiagramWidth,
    getViewportOffsets,
    syncSvgCanvasSize,
    initializeSvgViewport,
    resetViewport,
    syncResponsiveLayout,
    syncResponsiveLabelScale,
    handleCanvasKeydown,
    handleCanvasWheel,
    startPan,
    movePan,
    endPan,
    startHoldZoom,
    stopHoldZoom,
    handleZoomButtonClick,
    resetView,
  };
};
