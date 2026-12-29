import assert from "node:assert/strict";
import {
  classifyContrastTone,
  evaluateZoneContrast,
  getContrastRatio,
  getRelativeLuminance,
} from "../../src/core/utils/image-contrast.js";

function createSolidBuffer(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data, tainted: false };
}

function createSplitBuffer(width, height, leftRgba, rightRgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  const split = Math.floor(width / 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = x < split ? leftRgba : rightRgba;
      const offset = (y * width + x) * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = color[3];
    }
  }
  return { width, height, data, tainted: false };
}

const rect = (left, top, width, height) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

// 1. WCAG luminance and contrast ratio basics
assert.equal(getRelativeLuminance(0, 0, 0), 0);
assert.equal(getRelativeLuminance(255, 255, 255), 1);
assert.equal(getRelativeLuminance(-20, 0, 0), 0);
assert.equal(getRelativeLuminance(300, 300, 300), 1);
assert.equal(getContrastRatio(1, 0), 21);
assert.equal(getContrastRatio(0, 1), 21);
assert.equal(getContrastRatio(0.5, 0.5), 1);

// 2. Tone classification & hysteresis
assert.equal(
  classifyContrastTone({ l10: 0, l90: 0.04, currentTone: "light" }),
  "light",
);
assert.equal(
  classifyContrastTone({ l10: 0.85, l90: 1, currentTone: "light" }),
  "dark",
);
assert.equal(
  classifyContrastTone({ l10: 0.02, l90: 0.92, currentTone: "light" }),
  "scrim",
);
assert.equal(
  classifyContrastTone({ l10: 0.02, l90: 0.92, currentTone: "dark" }),
  "scrim",
);

// Hysteresis around perceptual midpoint (#777 -> l ~ 0.184): keeps previous clean tone without flicker
const midGrayLum = getRelativeLuminance(119, 119, 119);
assert.equal(
  classifyContrastTone({ l10: midGrayLum, l90: midGrayLum, currentTone: "light" }),
  "light",
);
assert.equal(
  classifyContrastTone({ l10: midGrayLum, l90: midGrayLum, currentTone: "dark" }),
  "dark",
);

// Decisive brighter gray (#999) switches from light -> dark cleanly
const lightGrayLum = getRelativeLuminance(153, 153, 153);
assert.equal(
  classifyContrastTone({ l10: lightGrayLum, l90: lightGrayLum, currentTone: "light" }),
  "dark",
);

// Leaving scrim once contrast returns to >= 4.5
assert.equal(
  classifyContrastTone({ l10: 0, l90: 0.05, currentTone: "scrim" }),
  "light",
);
assert.equal(
  classifyContrastTone({ l10: 0.8, l90: 0.95, currentTone: "scrim" }),
  "dark",
);

// 3. Regional sampling scenarios
const whiteBuffer = createSolidBuffer(40, 40, [255, 255, 255, 255]);
const blackBuffer = createSolidBuffer(40, 40, [0, 0, 0, 255]);
const transparentBuffer = createSolidBuffer(40, 40, [255, 255, 255, 0]);
const splitBuffer = createSplitBuffer(
  40,
  40,
  [10, 10, 10, 255],
  [250, 250, 250, 255],
);

// No overlap: follows backdrop RGB (fullscreen black -> light, inline light theme -> dark)
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(10, 10, 40, 40),
    imageRect: rect(200, 200, 400, 400),
    buffer: whiteBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "light",
);
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(10, 10, 40, 40),
    imageRect: rect(200, 200, 400, 400),
    buffer: blackBuffer,
    backdropRgb: [248, 250, 242],
    currentTone: "light",
  }),
  "dark",
);

// Full overlap on white image -> inverts to dark
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(100, 100, 40, 40),
    imageRect: rect(0, 0, 400, 400),
    buffer: whiteBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "dark",
);

// Full overlap on dark image inside inline light theme -> stays light (white)
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(100, 100, 40, 40),
    imageRect: rect(0, 0, 400, 400),
    buffer: blackBuffer,
    backdropRgb: [248, 250, 242],
    currentTone: "dark",
  }),
  "light",
);

// Half black backdrop + half white image -> scrim
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(80, 100, 40, 40),
    imageRect: rect(100, 0, 400, 400),
    buffer: whiteBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "scrim",
);

// Tiny 4% corner graze against white image -> stays light
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(60, 100, 100, 40),
    imageRect: rect(156, 0, 400, 400),
    buffer: whiteBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "light",
);

// 96% covered by white image + 4% black backdrop -> inverts to dark cleanly
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(96, 100, 100, 40),
    imageRect: rect(100, 0, 400, 400),
    buffer: whiteBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "dark",
);

// Split black/white image right behind caption -> scrim
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(150, 10, 100, 28),
    imageRect: rect(0, 0, 400, 400),
    buffer: splitBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "scrim",
);

// Transparent PNG composites with underlying backdrop
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(100, 100, 40, 40),
    imageRect: rect(0, 0, 400, 400),
    buffer: transparentBuffer,
    backdropRgb: [0, 0, 0],
    currentTone: "dark",
  }),
  "light",
);
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(100, 100, 40, 40),
    imageRect: rect(0, 0, 400, 400),
    buffer: transparentBuffer,
    backdropRgb: [248, 250, 242],
    currentTone: "light",
  }),
  "dark",
);

// Non-CORS tainted buffer: falls back to scrim when overlapping (> 5%), else backdrop
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(100, 100, 40, 40),
    imageRect: rect(0, 0, 400, 400),
    buffer: { tainted: true },
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "scrim",
);
assert.equal(
  evaluateZoneContrast({
    zoneRect: rect(60, 100, 100, 40),
    imageRect: rect(157, 0, 400, 400),
    buffer: { tainted: true },
    backdropRgb: [0, 0, 0],
    currentTone: "light",
  }),
  "light",
);

console.log("image-contrast checks passed");
