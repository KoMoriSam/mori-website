export const READER_TYPOGRAPHY_CONTROLS = Object.freeze([
  Object.freeze({
    key: "fontSize",
    label: "字体大小",
    shortLabel: "字号",
    storageKey: "STYLE_FONT_SIZE",
    default: 18,
    min: 16,
    max: 32,
    step: 1,
    places: 0,
    unit: "px",
  }),
  Object.freeze({
    key: "fontGap",
    label: "字间距",
    shortLabel: "字距",
    storageKey: "STYLE_FONT_GAP",
    default: 0,
    min: -1,
    max: 1,
    step: 0.05,
    places: 2,
    unit: "",
  }),
  Object.freeze({
    key: "lineHeight",
    label: "行间距",
    shortLabel: "行距",
    storageKey: "STYLE_LINE_HEIGHT",
    default: 1.6,
    min: 1,
    max: 3,
    step: 0.05,
    places: 2,
    unit: "倍",
  }),
  Object.freeze({
    key: "paraHeight",
    label: "段间距",
    shortLabel: "段距",
    storageKey: "STYLE_PARA_HEIGHT",
    default: 0.5,
    min: 0,
    max: 2,
    step: 0.05,
    places: 2,
    unit: "行",
  }),
]);

export const STYLE_CONFIG_KEYS = Object.freeze([
  Object.freeze({
    key: "fontStyle",
    storageKey: "STYLE_FONT",
    default: "font-kai",
  }),
  ...READER_TYPOGRAPHY_CONTROLS,
  Object.freeze({
    key: "colorTheme",
    storageKey: "STYLE_COLOR_THEME",
    default: "site",
  }),
  Object.freeze({
    key: "textColor",
    storageKey: "STYLE_TEXT_COLOR",
    default: "",
  }),
  Object.freeze({
    key: "backgroundColor",
    storageKey: "STYLE_BACKGROUND_COLOR",
    default: "",
  }),
  Object.freeze({
    key: "backgroundType",
    storageKey: "STYLE_BACKGROUND_TYPE",
    default: "color",
  }),
  Object.freeze({
    key: "backgroundImage",
    storageKey: "STYLE_BACKGROUND_IMAGE",
    default: "",
  }),
]);

export const READER_STYLE_DEFAULTS = Object.freeze(
  Object.fromEntries(STYLE_CONFIG_KEYS.map(({ key, default: value }) => [key, value])),
);

export function resolveReaderTypography(styles = {}) {
  const number = (key, minimum = -Infinity) => {
    const input = styles?.[key];
    const hasValue = typeof input === "number" ||
      (typeof input === "string" && input.trim() !== "");
    const value = hasValue ? Number(input) : NaN;
    return Number.isFinite(value) && value >= minimum
      ? value
      : READER_STYLE_DEFAULTS[key];
  };
  return {
    fontSize: number("fontSize", 1),
    fontGap: number("fontGap"),
    lineHeight: number("lineHeight", 1),
    paraHeight: number("paraHeight", 0),
  };
}

export function readerTypographyMetrics(styles) {
  const { fontSize, fontGap, lineHeight, paraHeight } = resolveReaderTypography(styles);
  const linePixels = fontSize * lineHeight;
  return {
    fontSize,
    lineHeight,
    paraHeight,
    linePixels,
    paragraphGap: linePixels * paraHeight,
    letterSpacing: `${fontGap * 0.25}rem`,
    textIndent: `calc(${fontSize * 2}px + ${fontGap * 0.7}rem)`,
  };
}

export function readerTypographyStyle(styles = {}, useReaderColors = false) {
  const { fontSize, lineHeight, paragraphGap, letterSpacing, textIndent } =
    readerTypographyMetrics(styles);
  return {
    "--para-font-size": `${fontSize}px`,
    "--para-letter-spacing": letterSpacing,
    "--para-line-height": lineHeight,
    "--para-margin-inline": `${paragraphGap}px`,
    "--para-text-indent": textIndent,
    "--reader-text-color": useReaderColors ? styles.textColor || undefined : undefined,
    fontFamily: styles.fontFamily || undefined,
  };
}
