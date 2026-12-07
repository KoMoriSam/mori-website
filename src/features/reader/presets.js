import { getImageUrl } from "../../core/media/responsive-images.js";
import {
  READER_STYLE_DEFAULTS,
  READER_TYPOGRAPHY_CONTROLS,
  STYLE_CONFIG_KEYS,
} from "../markdown/utils/reader-typography.js";

export { READER_STYLE_DEFAULTS, READER_TYPOGRAPHY_CONTROLS, STYLE_CONFIG_KEYS };

export const MOBILE_READING_MODES = Object.freeze({
  PAGED: "paged",
  SCROLL: "scroll",
});

export const MOBILE_READING_MODE_OPTIONS = Object.freeze([
  Object.freeze({
    value: MOBILE_READING_MODES.PAGED,
    label: "左右翻页",
    icon: "ri-arrow-left-right-line",
  }),
  Object.freeze({
    value: MOBILE_READING_MODES.SCROLL,
    label: "上下滚动",
    icon: "ri-arrow-up-down-line",
  }),
]);

export const MOBILE_READING_MODE_SETTING = "MOBILE_READING_MODE";
export const DEFAULT_MOBILE_READING_MODE = MOBILE_READING_MODES.PAGED;

export const MOBILE_READER_WHEEL_SETTING = "MOBILE_READER_WHEEL_PAGINATION";
export const MOBILE_READER_VOLUME_SETTING = "MOBILE_READER_VOLUME_PAGINATION";
export const MOBILE_READER_ZONE_SETTING = "MOBILE_READER_TAP_ZONES";
export const READER_LAYOUT_PRESETS_SETTING = "MOBILE_READER_LAYOUT_PRESETS";

export const MOBILE_READER_COLOR_THEMES = Object.freeze([
  { value: "site", label: "跟随站点", icon: "ri-contrast-line" },
  { value: "lemonade", label: "护眼浅色", icon: "ri-sun-foggy-line" },
  { value: "forest", label: "自然深色", icon: "ri-leaf-line" },
  { value: "corporate", label: "清爽日间", icon: "ri-sun-line" },
  { value: "dim", label: "低光夜间", icon: "ri-moon-clear-line" },
]);

export const READER_BACKGROUND_IMAGES = Object.freeze([
  {
    id: "kraft",
    label: "牛皮纸",
    colorTheme: "lemonade",
  },
  {
    id: "parchment",
    label: "羊皮纸",
    colorTheme: "lemonade",
  },
  {
    id: "quiet-night",
    label: "静夜",
    colorTheme: "dim",
  },
  {
    id: "bamboo-shadow",
    label: "竹影",
    colorTheme: "forest",
  },
]);

export const getReaderBackgroundImage = (id) =>
  READER_BACKGROUND_IMAGES.find((image) => image.id === id);

export const getReaderBackgroundImageUrl = (id) =>
  getReaderBackgroundImage(id)
    ? getImageUrl(`/assets/images/backgrounds/${id}.webp`)
    : "";

export const MOBILE_READER_ZONE_ACTIONS = Object.freeze([
  { value: "none", label: "无操作" },
  { value: "menu", label: "菜单" },
  { value: "previous-page", label: "上一页" },
  { value: "next-page", label: "下一页" },
  { value: "previous-chapter", label: "上一章" },
  { value: "next-chapter", label: "下一章" },
  { value: "toc", label: "章节目录" },
  { value: "search", label: "书内搜索" },
  { value: "help", label: "使用帮助" },
]);

export const DEFAULT_MOBILE_READER_ZONES = Object.freeze([
  "previous-page",
  "previous-page",
  "previous-page",
  "previous-page",
  "menu",
  "next-page",
  "next-page",
  "next-page",
  "next-page",
]);

export const READER_SYSTEM_PRESETS = Object.freeze([
  {
    id: "system-comfortable",
    name: "默认",
    description: "均衡的字号与行距，适合长时间阅读",
    mode: MOBILE_READING_MODES.PAGED,
    styles: {
      fontStyle: "font-kai",
      fontSize: 18,
      fontGap: 0,
      lineHeight: 1.6,
      paraHeight: 0.5,
      colorTheme: "corporate",
    },
  },
  {
    id: "system-paper",
    name: "纸张",
    description: "羊皮纸纹理背景，减轻纯色白底刺激",
    mode: MOBILE_READING_MODES.PAGED,
    styles: {
      fontStyle: "font-fang",
      fontSize: 18,
      fontGap: 0,
      lineHeight: 1.6,
      paraHeight: 0.5,
      backgroundType: "image",
      backgroundImage: "parchment",
    },
  },
  {
    id: "system-night",
    name: "暗光",
    description: "静谧之夜，暗光环境",
    mode: MOBILE_READING_MODES.PAGED,
    styles: {
      fontStyle: "font-song",
      fontSize: 20,
      fontGap: 0,
      lineHeight: 1.6,
      paraHeight: 0.5,
      backgroundType: "image",
      backgroundImage: "quiet-night",
    },
  },
  {
    id: "system-dark",
    name: "黑夜",
    description: "月下竹影，黑夜模式",
    mode: MOBILE_READING_MODES.PAGED,
    styles: {
      fontStyle: "font-song",
      fontSize: 20,
      fontGap: 0,
      lineHeight: 1.6,
      paraHeight: 0.5,
      backgroundType: "image",
      backgroundImage: "bamboo-shadow",
    },
  },
  {
    id: "system-big",
    name: "大字",
    description: "内容集中，眼部友好",
    mode: MOBILE_READING_MODES.SCROLL,
    styles: {
      fontStyle: "font-hei",
      fontSize: 24,
      fontGap: 0,
      lineHeight: 1.5,
      paraHeight: 0.5,
      backgroundType: "image",
      backgroundImage: "kraft",
    },
  },
]);

// 桌面端与移动端可共享的纯排版字段。阅读模式与阅读配色属于移动端界面
// 状态，不写入桌面端保存的预设，也不会在桌面端应用预设时被覆盖。
export const READER_LAYOUT_STYLE_KEYS = Object.freeze([
  "fontStyle",
  ...READER_TYPOGRAPHY_CONTROLS.map(({ key }) => key),
]);

export const DEFAULT_READER_FALLBACK_FONT = "font-sans";

// Older mobile presets stored the chosen colors or image without a theme/type.
export function getReaderPresetAppearance(styles = {}) {
  const { colorTheme, textColor, backgroundColor, backgroundType, backgroundImage } = styles;
  if ([colorTheme, textColor, backgroundColor, backgroundType, backgroundImage].every(
    (value) => value === undefined,
  )) return {};

  const type = backgroundType ??
    (backgroundImage ? "image" : READER_STYLE_DEFAULTS.backgroundType);
  return {
    colorTheme: colorTheme ??
      (textColor || backgroundColor || backgroundImage ? "custom" : READER_STYLE_DEFAULTS.colorTheme),
    textColor: textColor || READER_STYLE_DEFAULTS.textColor,
    backgroundType: type,
    backgroundColor: (type === "color" && backgroundColor) || READER_STYLE_DEFAULTS.backgroundColor,
    backgroundImage: (type === "image" && backgroundImage) || READER_STYLE_DEFAULTS.backgroundImage,
  };
}

export const FONTS = Object.freeze([
  Object.freeze({
    name: "Inter",
    style: "font-sans",
  }),
  Object.freeze({
    name: "Petrona",
    style: "font-serif",
  }),
  Object.freeze({ name: "霞鹜文楷", style: "font-kai" }),
  Object.freeze({ name: "霞鹜新致宋", style: "font-song" }),
  Object.freeze({ name: "霞鹜新晰黑", style: "font-hei" }),
  Object.freeze({ name: "朱雀仿宋", style: "font-fang" }),
]);
