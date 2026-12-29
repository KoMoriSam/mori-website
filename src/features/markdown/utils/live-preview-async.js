import { StateEffect } from "@codemirror/state";
import lightEmojis from "markdown-it-emoji/lib/data/light.mjs";
import {
  highlightCodeHtml,
  normalizeLanguage,
  preloadHighlightLanguages,
} from "./load-markdown-features";
import { loadMathJaxRenderer } from "./mathjax-svg";

export const livePreviewRefreshEffect = StateEffect.define();

const emojiMap = { ...lightEmojis };
let fullEmojiState = "idle"; // idle | loading | ready
const emojiWaiters = new Set();

const requestedLanguages = new Set();
const languageWaiters = new Map();
const highlightCache = new Map();
const MAX_CACHE = 64;

let mathRenderer = null;
let mathState = "idle"; // idle | loading | ready | failed
const mathWaiters = new Set();
const mathCache = new Map();

const HLJS_TOKEN_RE =
  /<span class="([^"]+)">|<\/span>|&(?:#x[0-9a-f]+|#[0-9]+|[a-z]+);|[^<&]+/gi;
const SVG_OPEN_TAG_RE = /<svg\b[^>]*>/gi;
const SVG_HEIGHT_EM_RE = /\bheight="([+-]?(?:\d+(?:\.\d+)?|\.\d+))em"/i;
const SVG_WIDTH_EM_RE = /\bwidth="([+-]?(?:\d+(?:\.\d+)?|\.\d+))em"/i;
const SVG_VA_EM_RE = /\bvertical-align:\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))em/i;
const MAX_INLINE_MATH_ABOVE_EM = 1.05;
const MAX_INLINE_MATH_BELOW_EM = 0.4;

function clampInlineMathSvg(html) {
  let maxAbove = 0;
  let maxBelow = 0;
  for (const match of html.matchAll(SVG_OPEN_TAG_RE)) {
    const tag = match[0];
    const heightMatch = SVG_HEIGHT_EM_RE.exec(tag);
    if (!heightMatch) continue;
    const height = Number(heightMatch[1]);
    const vaMatch = SVG_VA_EM_RE.exec(tag);
    const va = vaMatch ? Number(vaMatch[1]) : 0;
    const above = height + va;
    const below = Math.max(0, -va);
    if (above > maxAbove) maxAbove = above;
    if (below > maxBelow) maxBelow = below;
  }

  const scale = Math.min(
    1,
    maxAbove > 0 ? MAX_INLINE_MATH_ABOVE_EM / maxAbove : 1,
    maxBelow > 0 ? MAX_INLINE_MATH_BELOW_EM / maxBelow : 1,
  );
  if (scale >= 1) return html;

  const fmt = (value) => Number((value * scale).toFixed(6));
  return html.replace(SVG_OPEN_TAG_RE, (tag) =>
    tag
      .replace(SVG_WIDTH_EM_RE, (_, w) => `width="${fmt(Number(w))}em"`)
      .replace(SVG_HEIGHT_EM_RE, (_, h) => `height="${fmt(Number(h))}em"`)
      .replace(
        SVG_VA_EM_RE,
        (_, va) => `vertical-align: ${fmt(Number(va))}em`,
      ),
  );
}

function cacheSet(map, key, value) {
  if (map.size >= MAX_CACHE) {
    map.delete(map.keys().next().value);
  }
  map.set(key, value);
}

function flushWaiters(set) {
  const callbacks = [...set];
  set.clear();
  for (const cb of callbacks) cb();
}

export function lookupEmoji(name, onReady) {
  if (Object.hasOwn(emojiMap, name)) return emojiMap[name];
  if (fullEmojiState === "ready") return null;
  if (onReady) emojiWaiters.add(onReady);
  if (fullEmojiState === "idle") {
    fullEmojiState = "loading";
    void import("markdown-it-emoji/lib/data/full.mjs")
      .then(({ default: full }) => {
        Object.assign(emojiMap, full);
        fullEmojiState = "ready";
        flushWaiters(emojiWaiters);
      })
      .catch(() => {
        fullEmojiState = "ready";
        emojiWaiters.clear();
      });
  }
  return null;
}

function parseHljsSpans(html, sourceLength) {
  const spans = [];
  const stack = [];
  let offset = 0;

  for (const match of html.matchAll(HLJS_TOKEN_RE)) {
    const token = match[0];
    if (match[1] !== undefined) {
      stack.push({ cls: match[1], from: offset });
    } else if (token === "</span>") {
      const open = stack.pop();
      if (open && offset > open.from) {
        spans.push({ from: open.from, to: offset, cls: open.cls });
      }
    } else if (token[0] === "&") {
      offset += 1;
    } else {
      offset += token.length;
    }
  }

  return offset === sourceLength ? spans : [];
}

export function highlightCodeSpans(code, rawLanguage, onReady) {
  const language = normalizeLanguage(rawLanguage);
  if (!language || !code) return null;

  const cacheKey = `${language}\0${code}`;
  if (highlightCache.has(cacheKey)) {
    return highlightCache.get(cacheKey);
  }

  const html = highlightCodeHtml(code, language);
  if (html === null) {
    if (onReady) {
      let waiters = languageWaiters.get(language);
      if (!waiters) {
        waiters = new Set();
        languageWaiters.set(language, waiters);
      }
      waiters.add(onReady);
    }
    if (!requestedLanguages.has(language)) {
      requestedLanguages.add(language);
      void preloadHighlightLanguages([language]).then(() => {
        const waiters = languageWaiters.get(language);
        languageWaiters.delete(language);
        if (waiters && highlightCodeHtml("x", language) !== null) {
          flushWaiters(waiters);
        }
      });
    }
    return null;
  }

  const spans = parseHljsSpans(html, code.length);
  cacheSet(highlightCache, cacheKey, spans);
  return spans;
}

export function renderLiveMathSvg(source, display, onReady) {
  const trimmed = source.trim();
  if (!trimmed) return "";

  const cacheKey = `${display ? "1" : "0"}\0${trimmed}`;
  if (mathCache.has(cacheKey)) {
    return mathCache.get(cacheKey);
  }

  if (!mathRenderer) {
    if (mathState === "failed") return "";
    if (onReady) mathWaiters.add(onReady);
    if (mathState === "idle") {
      mathState = "loading";
      void loadMathJaxRenderer()
        .then((renderer) => {
          mathRenderer = renderer;
          mathState = "ready";
          flushWaiters(mathWaiters);
        })
        .catch(() => {
          mathState = "failed";
          mathWaiters.clear();
        });
    }
    return "";
  }

  try {
    const raw = mathRenderer(trimmed, display);
    const html = display ? raw : clampInlineMathSvg(raw);
    cacheSet(mathCache, cacheKey, html);
    return html;
  } catch {
    cacheSet(mathCache, cacheKey, "");
    return "";
  }
}
