const SAMPLE_MAX_EDGE = 96;
const MAX_AXIS_SAMPLES = 24;
const CORS_CACHE_LIMIT = 32;
const CORS_PROBE_TIMEOUT_MS = 8000;
const UNREADABLE_OVERLAP_THRESHOLD = 0.05;
const ENTER_CLEAN_CR = 4.5;
const KEEP_CLEAN_CR = 3.6;
const SWITCH_MARGIN = 1.8;

const SRGB_LUT = Float64Array.from({ length: 256 }, (_, value) => {
  const channel = value / 255;
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
});

const corsBufferCache = new Map();
const corsBufferPending = new Map();
let sampleCanvas = null;
let sampleContext = null;
let colorContext = null;

function clampChannel(value) {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

export function getRelativeLuminance(r, g, b) {
  return (
    0.2126 * SRGB_LUT[clampChannel(r)] +
    0.7152 * SRGB_LUT[clampChannel(g)] +
    0.0722 * SRGB_LUT[clampChannel(b)]
  );
}

export function getContrastRatio(l1, l2) {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function classifyContrastTone({ l10, l90, currentTone = "light" }) {
  const whiteCr = getContrastRatio(1, l90);
  const blackCr = getContrastRatio(l10, 0);

  if (currentTone === "light") {
    if (whiteCr >= KEEP_CLEAN_CR) {
      if (blackCr >= ENTER_CLEAN_CR && blackCr - whiteCr >= SWITCH_MARGIN) {
        return "dark";
      }
      return "light";
    }
    if (blackCr >= ENTER_CLEAN_CR && blackCr >= whiteCr) {
      return "dark";
    }
    return "scrim";
  }

  if (currentTone === "dark") {
    if (blackCr >= KEEP_CLEAN_CR) {
      if (whiteCr >= ENTER_CLEAN_CR && whiteCr - blackCr >= SWITCH_MARGIN) {
        return "light";
      }
      return "dark";
    }
    if (whiteCr >= ENTER_CLEAN_CR && whiteCr >= blackCr) {
      return "light";
    }
    return "scrim";
  }

  if (whiteCr >= ENTER_CLEAN_CR || blackCr >= ENTER_CLEAN_CR) {
    return whiteCr >= blackCr ? "light" : "dark";
  }
  return "scrim";
}

function pickWeightedQuantile(
  sorted,
  splitIndex,
  sampleWeight,
  backdropLum,
  backdropWeight,
  target,
) {
  const beforeBackdrop = splitIndex * sampleWeight;
  if (target < beforeBackdrop) {
    const idx = Math.min(splitIndex - 1, Math.floor(target / sampleWeight));
    return sorted[idx];
  }
  if (target <= beforeBackdrop + backdropWeight) {
    return backdropLum;
  }
  const offset = target - beforeBackdrop - backdropWeight;
  const idx = splitIndex + Math.floor(offset / sampleWeight);
  return sorted[Math.min(sorted.length - 1, idx)];
}

export function evaluateZoneContrast({
  zoneRect,
  imageRect,
  buffer,
  backdropRgb = [0, 0, 0],
  currentTone = "light",
}) {
  if (!zoneRect || zoneRect.width <= 0 || zoneRect.height <= 0) {
    return currentTone;
  }

  const [br, bg, bb] = backdropRgb;
  const backdropLum = getRelativeLuminance(br, bg, bb);

  if (!imageRect || imageRect.width <= 0 || imageRect.height <= 0) {
    return classifyContrastTone({
      l10: backdropLum,
      l90: backdropLum,
      currentTone,
    });
  }

  const left = Math.max(zoneRect.left, imageRect.left);
  const right = Math.min(zoneRect.right, imageRect.right);
  const top = Math.max(zoneRect.top, imageRect.top);
  const bottom = Math.min(zoneRect.bottom, imageRect.bottom);
  const overlapWidth = right - left;
  const overlapHeight = bottom - top;

  if (overlapWidth <= 0 || overlapHeight <= 0) {
    return classifyContrastTone({
      l10: backdropLum,
      l90: backdropLum,
      currentTone,
    });
  }

  const coverage = Math.min(
    1,
    (overlapWidth * overlapHeight) / (zoneRect.width * zoneRect.height),
  );

  if (!buffer || buffer.tainted || !buffer.width || !buffer.height) {
    if (coverage > UNREADABLE_OVERLAP_THRESHOLD) {
      return "scrim";
    }
    return classifyContrastTone({
      l10: backdropLum,
      l90: backdropLum,
      currentTone,
    });
  }

  const u0 = (left - imageRect.left) / imageRect.width;
  const u1 = (right - imageRect.left) / imageRect.width;
  const v0 = (top - imageRect.top) / imageRect.height;
  const v1 = (bottom - imageRect.top) / imageRect.height;

  const x0 = Math.max(
    0,
    Math.min(buffer.width - 1, Math.floor(u0 * buffer.width)),
  );
  const x1 = Math.max(
    x0,
    Math.min(buffer.width - 1, Math.ceil(u1 * buffer.width) - 1),
  );
  const y0 = Math.max(
    0,
    Math.min(buffer.height - 1, Math.floor(v0 * buffer.height)),
  );
  const y1 = Math.max(
    y0,
    Math.min(buffer.height - 1, Math.ceil(v1 * buffer.height) - 1),
  );

  const stepX = Math.max(1, Math.ceil((x1 - x0 + 1) / MAX_AXIS_SAMPLES));
  const stepY = Math.max(1, Math.ceil((y1 - y0 + 1) / MAX_AXIS_SAMPLES));
  const samples = [];
  const data = buffer.data;

  for (let y = y0; y <= y1; y += stepY) {
    const rowOffset = y * buffer.width;
    for (let x = x0; x <= x1; x += stepX) {
      const offset = (rowOffset + x) * 4;
      const alpha = data[offset + 3] / 255;
      if (alpha <= 0) {
        samples.push(backdropLum);
      } else if (alpha >= 1) {
        samples.push(
          getRelativeLuminance(data[offset], data[offset + 1], data[offset + 2]),
        );
      } else {
        const inv = 1 - alpha;
        samples.push(
          getRelativeLuminance(
            data[offset] * alpha + br * inv,
            data[offset + 1] * alpha + bg * inv,
            data[offset + 2] * alpha + bb * inv,
          ),
        );
      }
    }
  }

  if (!samples.length) {
    return classifyContrastTone({
      l10: backdropLum,
      l90: backdropLum,
      currentTone,
    });
  }

  samples.sort((a, b) => a - b);

  let splitIndex = 0;
  while (splitIndex < samples.length && samples[splitIndex] <= backdropLum) {
    splitIndex += 1;
  }

  const sampleWeight = coverage / samples.length;
  const backdropWeight = 1 - coverage;
  const l10 = pickWeightedQuantile(
    samples,
    splitIndex,
    sampleWeight,
    backdropLum,
    backdropWeight,
    0.1,
  );
  const l90 = pickWeightedQuantile(
    samples,
    splitIndex,
    sampleWeight,
    backdropLum,
    backdropWeight,
    0.9,
  );

  return classifyContrastTone({ l10, l90, currentTone });
}

function ensureSampleContext() {
  if (!sampleCanvas) {
    sampleCanvas = document.createElement("canvas");
    sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
  }
  return sampleContext;
}

export function extractImageSampleBuffer(
  image,
  { filter = "", maxEdge = SAMPLE_MAX_EDGE } = {},
) {
  const naturalWidth = image?.naturalWidth || image?.width || 0;
  const naturalHeight = image?.naturalHeight || image?.height || 0;
  if (!naturalWidth || !naturalHeight) return null;

  const ctx = ensureSampleContext();
  if (!ctx) return { tainted: true };

  const scale = Math.min(1, maxEdge / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  sampleCanvas.width = width;
  sampleCanvas.height = height;
  ctx.clearRect(0, 0, width, height);
  ctx.filter = filter || "none";
  ctx.drawImage(image, 0, 0, width, height);
  ctx.filter = "none";

  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    return { width, height, data, tainted: false };
  } catch {
    return { tainted: true };
  }
}

function rememberCorsBuffer(key, value) {
  if (corsBufferCache.has(key)) {
    corsBufferCache.delete(key);
  } else if (corsBufferCache.size >= CORS_CACHE_LIMIT) {
    const oldestKey = corsBufferCache.keys().next().value;
    corsBufferCache.delete(oldestKey);
  }
  corsBufferCache.set(key, value);
}

export function requestCorsSampleBuffer(
  src,
  { filter = "", maxEdge = SAMPLE_MAX_EDGE } = {},
) {
  if (!src || !/^https?:\/\//iu.test(src)) {
    return Promise.resolve({ tainted: true });
  }

  const key = `${src}\0${filter}`;
  if (corsBufferCache.has(key)) {
    return Promise.resolve(corsBufferCache.get(key));
  }
  if (corsBufferPending.has(key)) {
    return corsBufferPending.get(key);
  }

  const promise = new Promise((resolve) => {
    const probe = new Image();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.onload = null;
      probe.onerror = null;
      corsBufferPending.delete(key);
      rememberCorsBuffer(key, result);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      probe.src = "";
      finish({ tainted: true });
    }, CORS_PROBE_TIMEOUT_MS);

    probe.crossOrigin = "anonymous";
    probe.decoding = "async";
    probe.onload = () => {
      finish(
        extractImageSampleBuffer(probe, { filter, maxEdge }) || {
          tainted: true,
        },
      );
    };
    probe.onerror = () => finish({ tainted: true });
    probe.src = src;
  });

  corsBufferPending.set(key, promise);
  return promise;
}

function parseColorToRgba(colorValue) {
  if (!colorValue || colorValue === "transparent") return null;
  if (!colorContext) {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    colorContext = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!colorContext) return null;

  colorContext.clearRect(0, 0, 1, 1);
  colorContext.fillStyle = "rgba(0, 0, 0, 0)";
  colorContext.fillStyle = colorValue;
  colorContext.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
  return a > 0 ? [r, g, b, a / 255] : null;
}

export function resolveBackdropRgb(element, mode = "fullscreen") {
  if (mode !== "inline") {
    return [0, 0, 0];
  }

  const layers = [];
  for (let node = element; node; node = node.parentElement) {
    const parsed = parseColorToRgba(getComputedStyle(node).backgroundColor);
    if (parsed) {
      layers.push(parsed);
      if (parsed[3] >= 0.999) break;
    }
  }

  const rootBg =
    parseColorToRgba(
      getComputedStyle(document.documentElement)
        .getPropertyValue("--color-base-100")
        .trim(),
    ) || [255, 255, 255, 1];

  let r = rootBg[0];
  let g = rootBg[1];
  let b = rootBg[2];

  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const [lr, lg, lb, alpha] = layers[i];
    const inv = 1 - alpha;
    r = lr * alpha + r * inv;
    g = lg * alpha + g * inv;
    b = lb * alpha + b * inv;
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}
