import { WidgetType } from "@codemirror/view";
import { isSvgImage } from "../plugins/markdown-it-figure";

export class ImageBlockWidget extends WidgetType {
  constructor({ src, alt = "", title = "", width = "", align = "", pos = -1 }) {
    super();
    this.src = src;
    this.alt = alt;
    this.title = title;
    this.width = width;
    this.align = align;
    this.pos = pos;
    this.sig = `${src}\0${alt}\0${title}\0${width}\0${align}`;
  }
  eq(other) {
    return other.sig === this.sig && other.pos === this.pos;
  }
  updateDOM(dom) {
    if (dom._cmImageSig !== this.sig) return false;
    dom._cmImagePos = this.pos;
    return true;
  }
  toDOM(view) {
    const wrap = document.createElement("div");
    wrap.className = [
      "cm-md-image-wrap-block",
      this.align && `cm-md-align-${this.align}`,
    ]
      .filter(Boolean)
      .join(" ");
    wrap._cmImageSig = this.sig;
    wrap._cmImagePos = this.pos;

    const figure = document.createElement("span");
    figure.className = "cm-md-image-figure";
    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    if (this.title) img.title = this.title;
    img.loading = "lazy";
    img.decoding = "async";
    img.className = isSvgImage(this.src)
      ? "cm-md-image markdown-svg-image"
      : "cm-md-image";
    if (this.width) {
      figure.style.width = this.width;
      img.style.width = "100%";
    }
    figure.append(img);
    wrap.append(figure);

    wrap.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const targetPos = wrap._cmImagePos;
      if (targetPos >= 0) {
        const anchor = Math.min(targetPos, view.state.doc.length);
        view.dispatch({ selection: { anchor }, scrollIntoView: true });
      }
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

export class MathWidget extends WidgetType {
  constructor(
    svgHtml,
    display = false,
    pos = -1,
    sourceLines = 1,
    blockKey = "",
    lockedHeight = 0,
  ) {
    super();
    this.svgHtml = svgHtml;
    this.display = display;
    this.pos = pos;
    this.sourceLines = sourceLines;
    this.blockKey = blockKey;
    this.lockedHeight = lockedHeight;
  }
  eq(other) {
    return (
      other.svgHtml === this.svgHtml &&
      other.display === this.display &&
      other.pos === this.pos &&
      other.sourceLines === this.sourceLines &&
      other.blockKey === this.blockKey &&
      other.lockedHeight === this.lockedHeight
    );
  }
  updateDOM(dom) {
    if (!this.display || dom._cmSvg !== this.svgHtml) return false;
    dom._cmPos = this.pos;
    if (this.blockKey) dom.dataset.cmBlockKey = this.blockKey;
    if (this.sourceLines > 1) {
      dom.style.setProperty("--cm-source-lines", String(this.sourceLines));
    } else {
      dom.style.removeProperty("--cm-source-lines");
    }
    dom.style.minHeight =
      this.lockedHeight > 0 ? `${this.lockedHeight}px` : "";
    return true;
  }
  toDOM(view) {
    const el = document.createElement(this.display ? "div" : "span");
    el.className = this.display
      ? "cm-md-math-widget cm-md-math-widget-block"
      : "cm-md-math-widget cm-md-math-widget-inline";
    if (this.display) {
      el._cmSvg = this.svgHtml;
      el._cmPos = this.pos;
      if (this.blockKey) {
        el.dataset.cmBlockKey = this.blockKey;
        el.dataset.cmBlockKind = "math";
      }
      if (this.sourceLines > 1) {
        el.style.setProperty("--cm-source-lines", String(this.sourceLines));
      }
      if (this.lockedHeight > 0) {
        el.style.minHeight = `${this.lockedHeight}px`;
      }
    }
    el.innerHTML = this.svgHtml;
    if (this.display && this.pos >= 0) {
      el.addEventListener("mousedown", (event) => {
        event.preventDefault();
        const anchor = Math.min(el._cmPos, view.state.doc.length);
        view.dispatch({ selection: { anchor }, scrollIntoView: true });
        view.focus();
      });
    }
    return el;
  }
  ignoreEvent() {
    return this.display;
  }
}

export class BlockSpacerWidget extends WidgetType {
  constructor(height, focusPos = -1) {
    super();
    this.height = Math.max(0, Math.round(height));
    this.focusPos = focusPos;
  }
  eq(other) {
    return other.height === this.height && other.focusPos === this.focusPos;
  }
  updateDOM(dom) {
    dom.style.height = `${this.height}px`;
    dom._cmFocusPos = this.focusPos;
    return true;
  }
  toDOM(view) {
    const div = document.createElement("div");
    div.className = "cm-md-block-spacer";
    div.setAttribute("aria-hidden", "true");
    div.style.height = `${this.height}px`;
    div._cmFocusPos = this.focusPos;
    div.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (div._cmFocusPos >= 0) {
        const anchor = Math.min(div._cmFocusPos, view.state.doc.length);
        view.dispatch({ selection: { anchor }, scrollIntoView: true });
      }
      view.focus();
    });
    return div;
  }
  ignoreEvent() {
    return true;
  }
}
