import { WidgetType } from "@codemirror/view";
import { isSvgImage } from "../plugins/markdown-it-figure";
import { resolveCodeHeaderMeta } from "./code-header-meta";

export const SAFE_LINK_RE = /^(?:https?:\/\/|\/|#|mailto:)/i;

const INLINE_FORMAT_RE =
  /`([^`\n]+)`|==(?=\S)(.+?)(?<=\S)==|~~(?=\S)(.+?)(?<=\S)~~|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|(?<!\*)\*(?=\S)([^*]+?)(?<=\S)\*(?!\*)|(?<!_)_(?=\S)([^_]+?)(?<=\S)_(?!_)|\[([^\]]+)\]\(([^)\s]+)\)/g;

const unescapeRuby = (value) => value.replace(/\\([\\|{}])/g, "$1");

function extractImageFileName(src) {
  const clean = src.split(/[?#]/, 1)[0];
  const segment = clean.slice(clean.lastIndexOf("/") + 1);
  if (!segment) return "image";
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function createRubyUnit(baseText, rtText) {
  const ruby = document.createElement("ruby");
  ruby.className = "cm-md-ruby";
  const base = document.createElement("span");
  base.className = "cm-md-ruby-base";
  base.textContent = baseText;
  const rt = document.createElement("rt");
  rt.className = "cm-md-ruby-rt";
  rt.textContent = rtText;
  ruby.append(base, rt);
  return ruby;
}

export function appendFormattedInline(parent, text) {
  let cursor = 0;
  for (const match of text.matchAll(INLINE_FORMAT_RE)) {
    if (match.index > cursor) {
      parent.append(document.createTextNode(text.slice(cursor, match.index)));
    }
    const [
      full,
      code,
      mark,
      strike,
      boldA,
      boldB,
      italicA,
      italicB,
      linkLabel,
      linkHref,
    ] = match;
    if (code !== undefined) {
      const el = document.createElement("code");
      el.className = "cm-md-inline-code";
      el.textContent = code;
      parent.append(el);
    } else if (mark !== undefined) {
      const el = document.createElement("mark");
      el.className = "cm-md-mark";
      el.textContent = mark;
      parent.append(el);
    } else if (strike !== undefined) {
      const el = document.createElement("del");
      el.className = "cm-md-strike";
      el.textContent = strike;
      parent.append(el);
    } else if (boldA !== undefined || boldB !== undefined) {
      const el = document.createElement("strong");
      el.className = "cm-md-strong";
      el.textContent = boldA ?? boldB;
      parent.append(el);
    } else if (italicA !== undefined || italicB !== undefined) {
      const el = document.createElement("em");
      el.className = "cm-md-em";
      el.textContent = italicA ?? italicB;
      parent.append(el);
    } else if (linkLabel !== undefined && SAFE_LINK_RE.test(linkHref)) {
      const el = document.createElement("span");
      el.className = "cm-md-link";
      el.textContent = linkLabel;
      parent.append(el);
    } else {
      parent.append(document.createTextNode(full));
    }
    cursor = match.index + full.length;
  }
  if (cursor < text.length) {
    parent.append(document.createTextNode(text.slice(cursor)));
  }
}

class BulletWidget extends WidgetType {
  constructor(style = "disc") {
    super();
    this.style = style;
  }
  eq(other) {
    return other.style === this.style;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = `cm-md-bullet cm-md-bullet-${this.style}`;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

export class TextLabelWidget extends WidgetType {
  constructor(text, className, title = "") {
    super();
    this.text = text;
    this.className = className;
    this.title = title;
  }
  eq(other) {
    return (
      other.text === this.text &&
      other.className === this.className &&
      other.title === this.title
    );
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.className;
    span.textContent = this.text;
    if (this.title) span.title = this.title;
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

export class RubyWidget extends WidgetType {
  constructor(base, readings) {
    super();
    this.base = base;
    this.readings = readings;
  }
  eq(other) {
    return other.base === this.base && other.readings === this.readings;
  }
  toDOM() {
    const chars = [...unescapeRuby(this.base)];
    const parts = this.readings.split(/(?<!\\)\|/).map(unescapeRuby);
    if (parts.length > 1 && parts.length === chars.length) {
      const wrap = document.createElement("span");
      wrap.className = "cm-md-ruby-group";
      chars.forEach((ch, idx) => wrap.append(createRubyUnit(ch, parts[idx])));
      return wrap;
    }
    return createRubyUnit(chars.join(""), parts.join("|"));
  }
  ignoreEvent() {
    return false;
  }
}

export class CodeFenceHeaderWidget extends WidgetType {
  constructor(language, title = "") {
    super();
    this.language = language;
    this.title = title;
  }
  eq(other) {
    return other.language === this.language && other.title === this.title;
  }
  toDOM() {
    const meta = resolveCodeHeaderMeta({
      language: this.language || (this.title ? "" : "plaintext"),
      title: this.title,
    });
    const bar = document.createElement("span");
    bar.className = "cm-md-code-header";
    const icon = document.createElement("i");
    icon.className = meta.icon;
    icon.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = meta.title
      ? "cm-md-code-header-title"
      : "cm-md-code-header-lang";
    text.textContent = meta.title || meta.label || "Plain Text";
    bar.append(icon, text);
    return bar;
  }
  ignoreEvent() {
    return false;
  }
}

export class TaskStatusWidget extends WidgetType {
  constructor(marker, status, from, to) {
    super();
    this.marker = marker;
    this.status = status;
    this.from = from;
    this.to = to;
  }
  eq(other) {
    return (
      other.marker === this.marker &&
      other.from === this.from &&
      other.to === this.to
    );
  }
  toDOM(view) {
    const interactive = Boolean(this.status.input);
    const el = document.createElement(interactive ? "button" : "span");
    el.className = interactive
      ? "cm-md-task-marker cm-md-task-toggle"
      : "cm-md-task-marker";
    if (this.status.tone) el.dataset.taskTone = this.status.tone;
    const icon = document.createElement("i");
    icon.className = this.status.icon;
    icon.setAttribute("aria-hidden", "true");
    el.append(icon);

    if (interactive) {
      const checked = this.status.input === "checked";
      el.type = "button";
      el.setAttribute("aria-pressed", String(checked));
      el.setAttribute("aria-label", this.status.label);
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", () => {
        if (view.state.readOnly) return;
        view.dispatch({
          changes: {
            from: this.from,
            to: this.to,
            insert: checked ? "[ ]" : "[x]",
          },
        });
      });
    } else {
      el.title = this.status.label;
      el.setAttribute("aria-hidden", "true");
    }
    return el;
  }
  ignoreEvent() {
    return Boolean(this.status.input);
  }
}

export class AlertHeaderWidget extends WidgetType {
  constructor({ tone, icon, title, foldable = false, collapsed = false }) {
    super();
    this.tone = tone;
    this.icon = icon;
    this.title = title;
    this.foldable = foldable;
    this.collapsed = collapsed;
  }
  eq(other) {
    return (
      other.tone === this.tone &&
      other.icon === this.icon &&
      other.title === this.title &&
      other.foldable === this.foldable &&
      other.collapsed === this.collapsed
    );
  }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = `cm-md-alert-header cm-md-alert-header-${this.tone}`;
    const icon = document.createElement("i");
    icon.className = this.icon || "ri-information-line";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    appendFormattedInline(label, this.title);
    wrap.append(icon, label);
    if (this.foldable) {
      const arrow = document.createElement("i");
      arrow.className = `cm-md-alert-fold ${
        this.collapsed ? "ri-arrow-right-s-line" : "ri-arrow-down-s-line"
      }`;
      arrow.setAttribute("aria-hidden", "true");
      wrap.append(arrow);
    }
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

export class InlineImageWidget extends WidgetType {
  constructor({ src, alt = "", title = "", width = "" }) {
    super();
    this.src = src;
    this.alt = alt;
    this.title = title;
    this.width = width;
  }
  eq(other) {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.title === this.title &&
      other.width === this.width
    );
  }
  toDOM() {
    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    if (this.title) img.title = this.title;
    img.loading = "lazy";
    img.decoding = "async";
    img.className = isSvgImage(this.src)
      ? "cm-md-image-inline markdown-svg-image"
      : "cm-md-image-inline";
    if (this.width) img.style.width = this.width;
    return img;
  }
  ignoreEvent() {
    return false;
  }
}

export class ImageCaptionWidget extends WidgetType {
  constructor({ caption = "", src = "", width = "" }) {
    super();
    this.caption = caption;
    this.src = src;
    this.width = width;
  }
  eq(other) {
    return (
      other.caption === this.caption &&
      other.src === this.src &&
      other.width === this.width
    );
  }
  toDOM() {
    const bar = document.createElement("span");
    bar.className = this.caption
      ? "cm-md-image-caption-bar"
      : "cm-md-image-caption-bar is-placeholder";
    if (this.width) bar.style.width = this.width;
    const labelText = this.caption || extractImageFileName(this.src);
    bar.title = labelText;
    if (!this.caption) {
      const icon = document.createElement("i");
      icon.className = "ri-image-line";
      icon.setAttribute("aria-hidden", "true");
      bar.append(icon);
    }
    const label = document.createElement("span");
    label.className = "cm-md-image-caption-text";
    label.textContent = labelText;
    bar.append(label);
    return bar;
  }
  ignoreEvent() {
    return false;
  }
}

export const bulletWidgets = {
  disc: new BulletWidget("disc"),
  circle: new BulletWidget("circle"),
  square: new BulletWidget("square"),
};
