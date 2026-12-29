import { cloneVNode, h } from "vue";
import { RouterLink } from "vue-router";
import { parseSanitizedMarkdownHtml } from "./sanitize-html.js";
import { githubAttachmentPreview, isGithubAttachmentAsset, isLocalCommentAttachment } from "../../../../shared/comment-attachments.js";
import {
  getImageAttrs,
  restoreOriginalImage,
} from "../../../core/media/responsive-images.js";

export const MARKDOWN_COMPONENT_RESOLVER = Symbol(
  "markdown-component-resolver",
);

const SITE_ORIGIN = "https://komori.cc";
const EXTERNAL_ICON_LAYOUT = "ms-[0.25em] inline-block align-middle leading-none tracking-normal no-underline indent-0";
const ATOMIC_LINK_TAGS = new Set(["svg", "img", "br", "input", "button", "kbd"]);
const WRAPPABLE_ATOMIC_LINK_TAGS = new Set(["code", "q", "samp", "abbr", "ruby", "mjx-container"]);
const ATOMIC_LINK_CLASS_PATTERN =
  /\b(?:badge|kbd|btn|tooltip|inline-block|inline-flex|inline-grid|whitespace-nowrap)\b/u;
const UNDECORATED_LINK_TAGS = new Set(["svg", "img", "rt", "rp", "mjx-container"]);
const graphemeSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;
const wordSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "word" })
  : null;

function hasExternalIcon(node) {
  return node.tagName === "i" && node.attrs?.some((attribute) =>
    attribute.name === "class" && attribute.value.split(/\s+/).includes("ri-external-link-line"),
  ) || getChildNodes(node).some(hasExternalIcon);
}

function isHardAtomicLinkNode(child) {
  if (typeof child?.type !== "string" || !Array.isArray(child.children)) return true;
  return ATOMIC_LINK_TAGS.has(child.type) || ATOMIC_LINK_CLASS_PATTERN.test(child.props?.class || "");
}

function isAtomicLinkNode(child) {
  if (typeof child === "string") return false;
  return isHardAtomicLinkNode(child) || WRAPPABLE_ATOMIC_LINK_TAGS.has(child.type);
}

function hasWrappableAtomicLinkNode(nodes) {
  return nodes.some((child) => {
    if (typeof child?.type !== "string" || !Array.isArray(child.children)) return false;
    if (WRAPPABLE_ATOMIC_LINK_TAGS.has(child.type)) return true;
    if (isHardAtomicLinkNode(child)) return false;
    return hasWrappableAtomicLinkNode(child.children);
  });
}

function getLinkText(child) {
  if (typeof child === "string") return child;
  if (isAtomicLinkNode(child)) return "\uFFFC";
  return child.children.map(getLinkText).join("");
}

function normalizeLinkSpaceNodes(children) {
  return children.map((child) => {
    if (typeof child === "string") return child.replace(/[\u00a0\u202f]/gu, " ");
    if (typeof child?.type !== "string" || !Array.isArray(child.children)) return child;
    const normalized = cloneVNode(child);
    normalized.children = normalizeLinkSpaceNodes(child.children);
    return normalized;
  });
}

function decorateLinkText(children) {
  return children.flatMap((child) => {
    if (typeof child === "string") {
      return child ? [h("span", { class: "markdown-link-text" }, [child])] : [];
    }
    if (typeof child?.type !== "string" || !Array.isArray(child.children) ||
        child.props?.["aria-hidden"] === "true" ||
        UNDECORATED_LINK_TAGS.has(child.type)) return [child];
    const decorated = cloneVNode(child);
    decorated.children = decorateLinkText(child.children);
    return [decorated];
  });
}

function splitLinkChildren(children, offset) {
  const before = [];
  const ending = [];
  for (const child of children) {
    const length = getLinkText(child).length;
    if (offset >= length) {
      before.push(child);
      offset -= length;
    } else if (offset === 0) {
      ending.push(child);
    } else if (typeof child === "string") {
      before.push(child.slice(0, offset));
      ending.push(child.slice(offset));
      offset = 0;
    } else {
      const split = splitLinkChildren(child.children, offset);
      const prefix = cloneVNode(child);
      prefix.children = split.before;
      before.push(prefix);
      const suffix = cloneVNode(child);
      suffix.props = { ...suffix.props };
      delete suffix.props.id;
      suffix.children = split.ending;
      ending.push(suffix);
      offset = 0;
    }
  }
  return { before, ending };
}

function getLinkBoundary(text, fromEnd) {
  const words = wordSegmenter ? [...wordSegmenter.segment(text)] : [];
  let wordIndex = fromEnd ? words.length - 1 : 0;
  while (words[wordIndex] && /^\p{P}+$/u.test(words[wordIndex].segment)) {
    wordIndex += fromEnd ? -1 : 1;
  }
  const word = words[wordIndex];
  const unit = word && !/^\s+$/u.test(word.segment) ? word : null;
  const unitText = unit ? unit.segment : text;
  const graphemes = graphemeSegmenter
    ? [...graphemeSegmenter.segment(unitText)].map(({ segment }) => segment)
    : Array.from(unitText);
  // CJK text breaks by character; alphabetic scripts keep the final word intact.
  if (unit?.isWordLike && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(unit.segment)) {
    return unit.index + (fromEnd ? 0 : unit.segment.length);
  }
  return fromEnd
    ? (unit ? unit.index + unit.segment.length : text.length) - graphemes.at(-1).length
    : (unit ? unit.index : 0) + graphemes[0].length;
}

function groupLinkIcons(children, favicon, externalIcon) {
  const content = favicon ? children.slice(1) : children;
  const rawText = content.map(getLinkText).join("");
  // Copied link labels can contain NBSP. At link boundaries these should behave
  // like ordinary spaces, outside the atomic icon groups.
  const leadingLength = rawText.match(/^[\t\n\f\r \u00a0\u202f]*/u)[0].length;
  const trailingLength = rawText.slice(leadingLength).match(/[\t\n\f\r \u00a0\u202f]*$/u)[0].length;
  const text = rawText.slice(leadingLength, rawText.length - trailingLength);
  const group = (nodes) => h("span", {
    class: hasWrappableAtomicLinkNode(nodes)
      ? "markdown-link-icon-group"
      : "inline-block whitespace-nowrap align-baseline text-start indent-0",
  }, nodes);
  if (!text) return [...children, ...(externalIcon ? [externalIcon] : [])];

  const leading = splitLinkChildren(content, leadingLength);
  const trailing = splitLinkChildren(leading.ending, text.length);
  leading.before = normalizeLinkSpaceNodes(leading.before);
  trailing.ending = normalizeLinkSpaceNodes(trailing.ending);
  const trimmed = trailing.before;
  const withBoundarySpaces = (nodes) => [
    ...leading.before,
    ...decorateLinkText(nodes),
    ...trailing.ending,
  ];
  const headEnd = favicon ? getLinkBoundary(text, false) : 0;
  const tailStart = externalIcon ? getLinkBoundary(text, true) : text.length;
  // A one-word link shares both icons in one group; longer labels remain inline.
  if (favicon && externalIcon && headEnd > tailStart) {
    return withBoundarySpaces([group([favicon, ...trimmed, externalIcon])]);
  }
  const head = splitLinkChildren(trimmed, headEnd);
  const tail = splitLinkChildren(head.ending, tailStart - headEnd);
  return withBoundarySpaces([
    ...(favicon ? [group([favicon, ...head.before])] : head.before),
    ...tail.before,
    ...(externalIcon ? [group([...tail.ending, externalIcon])] : tail.ending),
  ]);
}

const BOOLEAN_ATTRIBUTES = new Set([
  "allowfullscreen",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "formnovalidate",
  "hidden",
  "inert",
  "ismap",
  "itemscope",
  "loop",
  "multiple",
  "muted",
  "nomodule",
  "novalidate",
  "open",
  "playsinline",
  "readonly",
  "required",
  "reversed",
  "selected",
]);

const getChildNodes = (node) =>
  node?.tagName === "template"
    ? node.content?.childNodes || []
    : node.childNodes || [];

const hasTokenClass = (classValue, token) =>
  String(classValue || "")
    .split(/\s+/u)
    .includes(token);

const mergeClasses = (...values) => {
  const classes = [];
  for (const value of values) {
    for (const token of String(value || "").split(/\s+/u)) {
      if (token && !classes.includes(token)) classes.push(token);
    }
  }
  return classes.join(" ");
};

function enhanceNativeDetails(props, children) {
  let summaryNode = null;
  const bodyChildren = [];
  for (const child of children) {
    if (!summaryNode && child?.type === "summary") {
      summaryNode = hasTokenClass(child.props?.class, "collapse-title")
        ? child
        : cloneVNode(child, { class: "collapse-title" });
      continue;
    }
    bodyChildren.push(child);
  }

  const meaningfulBody = bodyChildren.filter(
    (child) => typeof child !== "string" || child.trim().length > 0,
  );
  const alreadyWrapped =
    meaningfulBody.length === 1 &&
    meaningfulBody[0]?.type === "div" &&
    hasTokenClass(meaningfulBody[0].props?.class, "collapse-content");

  const contentNodes = alreadyWrapped
    ? bodyChildren
    : meaningfulBody.length > 0
      ? [h("div", { class: "collapse-content" }, bodyChildren)]
      : [];

  props.class = mergeClasses(
    "collapse collapse-arrow markdown-collapse border border-base-300 bg-base-100",
    props.class,
  );
  return summaryNode ? [summaryNode, ...contentNodes] : contentNodes;
}

// Keep native numbering, including start and reversed, and size the gutter
// for the widest number. Nested alphabetic and Roman markers use wider glyphs.
function orderedMarkerSpace(node, { start, reversed, type }) {
  const count = getChildNodes(node).filter((child) => child.tagName === "li").length;
  const parsedStart = Number.parseInt(start, 10);
  const first = Number.isFinite(parsedStart) ? parsedStart : reversed ? count : 1;
  const last = first + Math.max(0, count - 1) * (reversed ? -1 : 1);
  const largest = Math.max(first, last);
  const digits = Math.max(String(first).length, String(last).length);

  let depth = 0;
  for (let parent = node.parentNode; parent; parent = parent.parentNode) {
    if (parent.tagName === "ol") depth += 1;
  }

  const roman = type === "I" || type === "i" || (!type && depth >= 2);
  const alphabetic = type === "A" || type === "a" || (!type && depth === 1);
  let width = digits === 1 ? 1 : digits * 0.65 + 0.4;
  if (roman && largest > 0 && largest <= 3999) {
    width = largest <= 3 ? 1.5 : largest <= 9 ? 2.5 : largest <= 39 ? 3 : largest <= 99 ? 4 : 9;
  } else if (alphabetic && Math.min(first, last) > 0) {
    let letters = 1;
    for (let number = largest; number > 26; number = Math.floor((number - 1) / 26)) {
      letters += 1;
    }
    width = letters * (type === "A" ? 0.85 : 0.7) + 0.3;
  }
  return `${Math.max(1, Math.ceil(width * 2) / 2)}em`;
}

function getLinkType(href) {
  if (!href) return null;
  const currentOrigin = globalThis.location?.origin || SITE_ORIGIN;
  try {
    const url = new URL(href, currentOrigin);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.origin === currentOrigin || url.origin === SITE_ORIGIN
      ? "internal"
      : "external";
  } catch {
    return null;
  }
}

const getAttributeName = (attribute) =>
  attribute.prefix ? `${attribute.prefix}:${attribute.name}` : attribute.name;

const autoRefreshedAttachments = new Set();

function recordAutoRefresh(url) {
  if (autoRefreshedAttachments.size >= 200) {
    const oldest = autoRefreshedAttachments.values().next().value;
    if (oldest) autoRefreshedAttachments.delete(oldest);
  }
  autoRefreshedAttachments.add(url);
}

function isInsideLinkNode(node) {
  for (let current = node?.parentNode; current; current = current.parentNode) {
    if (current.tagName === "a") return true;
  }
  return false;
}

function splitImageWidthStyle(styleValue = "") {
  const raw = String(styleValue || "").trim();
  if (!raw) return { wrapperStyle: undefined, imgStyle: undefined };
  const match = raw.match(/(?:^|;)\s*width\s*:\s*([^;]+)/iu);
  if (!match) return { wrapperStyle: undefined, imgStyle: raw };
  const width = match[1].trim();
  // Percentage widths stay on <img> so shrink-to-fit figures keep native resolution.
  if (width.endsWith("%")) {
    return { wrapperStyle: undefined, imgStyle: raw };
  }
  const rest = raw
    .replace(/(?:^|;)\s*width\s*:\s*[^;]+;?/giu, ";")
    .replace(/^;+|;+$/gu, "")
    .trim();
  return {
    wrapperStyle: `width:${width};max-width:100%;`,
    imgStyle: rest ? `${rest};width:100%;` : "width:100%;height:auto;",
  };
}

function getMarkdownImageSizes(props, inline) {
  const fixedWidth = String(props.style || "").match(
    /(?:^|;)\s*width:\s*(\d+(?:\.\d+)?)px/iu,
  )?.[1];
  if (fixedWidth) {
    return `(max-width: ${Number(fixedWidth) + 32}px) calc(100vw - 2rem), ${fixedWidth}px`;
  }
  return inline ? "32px" : undefined;
}

const getVNodeProps = (node, { deferImageAttrs = false } = {}) => {
  const props = {};

  for (const attribute of node.attrs || []) {
    const name = getAttributeName(attribute);
    if (name.toLowerCase().startsWith("on")) continue;
    props[name] = BOOLEAN_ATTRIBUTES.has(name.toLowerCase())
      ? true
      : attribute.value;
  }

  if (props.class?.split(/\s+/).includes("ri-external-link-line")) {
    props.class += ` ${EXTERNAL_ICON_LAYOUT}`;
  }

  if (node.tagName === "img" && props.src && !deferImageAttrs) {
    const inline = /(?:^|\s)markdown-inline-image(?:\s|$)/u.test(
      props.class || "",
    );
    const sizes = getMarkdownImageSizes(props, inline);
    Object.assign(props, getImageAttrs(props.src, sizes));
    if (props["data-original-src"]) {
      props.width ||= props["data-original-width"];
      props.height ||= props["data-original-height"];
      props.onError = restoreOriginalImage;
    }
    if (!inline) props.loading ||= "lazy";
  }

  return props;
};

const scopedAnchorTargets = new WeakMap();

function scopeHtmlAnchors(fragment, prefix) {
  const ids = new Map();
  const references = [];
  const visit = (node) => {
    if (node.namespaceURI && node.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
    for (const attribute of node.attrs || []) {
      if (attribute.name === "id" && attribute.value) {
        const id = attribute.value;
        attribute.value = prefix + id;
        ids.set(id, attribute.value);
      } else if (
        (attribute.name === "href" && attribute.value.startsWith("#")) ||
        attribute.name === "aria-labelledby" || attribute.name === "aria-describedby"
      ) {
        references.push({ node, attribute });
      }
    }
    getChildNodes(node).forEach(visit);
  };
  visit(fragment);

  for (const { node, attribute } of references) {
    if (attribute.name !== "href") {
      attribute.value = attribute.value.split(/\s+/u).map((id) => ids.get(id) || id).join(" ");
      continue;
    }
    const hash = attribute.value.slice(1);
    let id = ids.get(hash);
    try {
      id = ids.get(decodeURIComponent(hash)) || id;
    } catch {
      // Keep literal fragments containing an invalid percent escape.
    }
    if (id) {
      attribute.value = "#" + encodeURIComponent(id);
      if (node.tagName === "a") scopedAnchorTargets.set(node, id);
    }
  }
}

export const parseHtmlFragment = (html = "", anchorPrefix = "") => {
  const fragment = parseSanitizedMarkdownHtml(html);
  if (anchorPrefix) scopeHtmlAnchors(fragment, anchorPrefix);
  return fragment;
};

const renderNode = (
  node,
  resolver,
  key,
  parent,
  router,
  resourceOverrides,
  Tooltip,
  ImageComponent,
) => {
  if (node.nodeName === "#text") {
    let value = node.value || "";
    if (/[\u00a0\u202f]/u.test(value)) {
      const siblings = getChildNodes(parent);
      const index = siblings.indexOf(node);
      const isLink = (sibling) => sibling?.tagName === "a" &&
        sibling.attrs?.some(({ name }) => name === "href");
      if (isLink(siblings[index - 1])) {
        value = value.replace(/^[\t\n\f\r \u00a0\u202f]+/u, (spaces) => spaces.replace(/[\u00a0\u202f]/gu, " "));
      }
      if (isLink(siblings[index + 1])) {
        value = value.replace(/[\t\n\f\r \u00a0\u202f]+$/u, (spaces) => spaces.replace(/[\u00a0\u202f]/gu, " "));
      }
    }
    return value;
  }
  if (node.nodeName === "#comment") return null;
  if (!node.tagName) return null;

  const useImageComponent = Boolean(ImageComponent && node.tagName === "img");
  const props = getVNodeProps(node, { deferImageAttrs: useImageComponent });
  const originalImageSrc = node.tagName === "img" ? props.src : "";
  const imagePreview = node.tagName === "img" ? resourceOverrides?.get(originalImageSrc) : undefined;
  const isBlobPreview = typeof imagePreview === "string" && imagePreview.startsWith("blob:");
  const isPrivateAttachmentPreview =
    typeof imagePreview === "string" &&
    !isBlobPreview &&
    githubAttachmentPreview(imagePreview)?.assetUrl === originalImageSrc;
  if (isBlobPreview || isPrivateAttachmentPreview) {
    props.src = imagePreview;
    delete props.srcset;
    if (!useImageComponent && isPrivateAttachmentPreview) {
      props.onError = () => resourceOverrides.refresh?.();
    }
  }
  // GitHub inserts uploaded videos as a bare assets URL in its own paragraph.
  // Named links and image elements continue through the existing rendering path.
  if (node.tagName === "p" && getChildNodes(node).length === 1) {
    const link = getChildNodes(node)[0];
    const src = link.tagName === "a" && link.attrs?.find(({ name }) => name === "href")?.value;
    const text = getChildNodes(link).filter((child) => child.nodeName === "#text").map((child) => child.value).join("");
    const video = isGithubAttachmentAsset(src) || (import.meta.env?.DEV && isLocalCommentAttachment(src) && /\.(?:mp4|mov|webm)$/u.test(src));
    if (video && text === src) {
      const preview = resourceOverrides?.get(src);
      const validPreview = typeof preview === "string" &&
        (preview.startsWith("blob:") || githubAttachmentPreview(preview)?.assetUrl === src);
      return h("video", {
        key,
        src: validPreview ? preview : src,
        onError: () => resourceOverrides?.refresh?.(),
        controls: true,
        playsinline: true,
        preload: "metadata",
        class: "my-4 max-h-[70vh] w-full rounded-box",
      }, [
        h("a", { href: src, target: "_blank", rel: "noopener noreferrer" }, src),
      ]);
    }
  }
  if (node.tagName === "ol") {
    props.style = [props.style, { "--md-ordered-marker-space": orderedMarkerSpace(node, props) }];
  }
  const linkType =
    node.tagName === "a" && node.namespaceURI === "http://www.w3.org/1999/xhtml"
      ? getLinkType(props.href)
      : null;
  if (linkType === "external") {
    props.target = "_blank";
    props.rel = [
      ...new Set([
        ...String(props.rel || "")
          .split(/\s+/)
          .filter(Boolean),
        "noopener",
        "noreferrer",
      ]),
    ].join(" ");
  } else if (linkType === "internal") {
    delete props.target;
  }
  const activation = props.class?.split(/\s+/u).filter((name) => /(?:^|:)tooltip$/u.test(name));
  const tooltipContent = Tooltip && activation?.length && getChildNodes(node).find((child) =>
    child.attrs?.some(({ name, value }) => name === "class" && value.split(/\s+/u).includes("tooltip-content")),
  );
  const triggerChildren = getChildNodes(node).filter((child) => child !== tooltipContent);
  let children = triggerChildren
    .map((child, index) =>
      renderNode(
        child,
        resolver,
        `${key}-${index}`,
        node,
        router,
        resourceOverrides,
        Tooltip,
        ImageComponent,
      ),
    )
    .filter((child) => child !== null);
  const firstChild = triggerChildren[0];
  const favicon = linkType && (
    firstChild?.tagName === "markdown-link-icon" ||
    firstChild?.attrs?.some(({ name }) => name === "data-reader-link-icon")
  ) ? children[0] : null;
  const externalIcon = linkType === "external" &&
    !getChildNodes(node).some(hasExternalIcon)
    ? h("i", {
      class: `ri-external-link-line text-[0.625em] text-base-content/25 font-normal ${EXTERNAL_ICON_LAYOUT}`,
      "aria-hidden": "true",
    }) : null;
  if (favicon || externalIcon) {
    children = groupLinkIcons(children, favicon, externalIcon);
    props.class = `${props.class || ""} markdown-inline-link`.trim();
  }
  const resolved = resolver?.({
    tagName: node.tagName,
    props,
    children,
    key,
    parentClass:
      parent?.attrs?.find((attribute) => attribute.name === "class")?.value ||
      "",
  });

  if (resolved === false) return null;
  if (resolved !== undefined && resolved !== null) return resolved;

  // Existing Markdown attributes and rich tooltip-content use the same component
  // as the rest of the site; parsing and sanitization remain unchanged.
  const renderElement = (tag, attrs) => {
    if (!Tooltip || !activation?.length) {
      return typeof tag === "string"
        ? h(tag, { ...attrs, key }, children)
        : h(tag, { ...attrs, key }, { default: () => children });
    }
    const { "data-tip": text, ...triggerAttrs } = attrs;
    return h(Tooltip, {
      ...triggerAttrs,
      key,
      as: tag,
      text,
      triggerClass: "",
      activationClass: activation.join(" "),
      contentTag: tooltipContent?.tagName,
      contentAttrs: tooltipContent ? getVNodeProps(tooltipContent) : undefined,
    }, {
      default: () => children,
      ...(tooltipContent ? {
        "tooltip-content": () => getChildNodes(tooltipContent).map((child, index) =>
          renderNode(
            child,
            resolver,
            `${key}-content-${index}`,
            tooltipContent,
            router,
            resourceOverrides,
            Tooltip,
            ImageComponent,
          ),
        ),
      } : {}),
    });
  };

  const localTarget = scopedAnchorTargets.get(node);
  if (localTarget) {
    props.onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.currentTarget.ownerDocument.getElementById(localTarget);
      if (!target) return;
      event.preventDefault();
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    if (
    node.tagName === "details" &&
    !hasTokenClass(props.class, "collapse") &&
    !hasTokenClass(props.class, "alert") &&
    props["data-markdown-alert"] === undefined
  ) {
    children = enhanceNativeDetails(props, children);
  }

  return renderElement(node.tagName, props);
  }

  // The pagination engine places footnotes using their literal fragment URLs.
  const footnoteLink = props.href?.startsWith("#") &&
    (parent?.attrs?.some(({ name, value }) =>
      name === "class" && value.split(/\s+/u).includes("footnote-ref"),
    ) || props.class?.split(/\s+/u).includes("footnote-backref"));
  if (linkType === "internal" && router && props.download == null && !footnoteLink) {
    const { href, ...linkProps } = props;
    const base = new URL(router.currentRoute.value.fullPath, SITE_ORIGIN);
    const url = new URL(href, base);
    return renderElement(RouterLink, {
      ...linkProps,
      to: url.pathname + url.search + url.hash,
    });
  }

  if (useImageComponent && props.src) {
    const inline = /(?:^|\s)markdown-inline-image(?:\s|$)/u.test(
      props.class || "",
    );
    const sizes = getMarkdownImageSizes(props, inline);
    const insideLink = isInsideLinkNode(node);
    const {
      src,
      alt = "",
      loading,
      id,
      style,
      ...restImgAttrs
    } = props;
    const { wrapperStyle, imgStyle } = inline
      ? { wrapperStyle: undefined, imgStyle: style }
      : splitImageWidthStyle(style);
    if (imgStyle) restImgAttrs.style = imgStyle;

    const retryOptions = isBlobPreview
      ? { responsive: false }
      : isPrivateAttachmentPreview
        ? {
            responsive: false,
            retryKey: originalImageSrc,
            onRetry: () => resourceOverrides?.refresh?.(),
          }
        : undefined;

    const componentProps = {
      key,
      id,
      src,
      alt,
      sizes,
      layout: inline ? "inline" : "intrinsic",
      loading: loading === "eager" ? "eager" : "lazy",
      fallback: insideLink || isBlobPreview ? "static" : "retry",
      placeholder: inline ? "none" : "skeleton",
      imgAttrs: restImgAttrs,
      retryOptions,
      style: wrapperStyle,
    };

    if (isPrivateAttachmentPreview) {
      componentProps.onError = () => {
        if (!autoRefreshedAttachments.has(src)) {
          recordAutoRefresh(src);
          void resourceOverrides?.refresh?.();
        }
      };
    }

    return renderElement(ImageComponent, componentProps);
  }

  if (
    node.tagName === "details" &&
    !hasTokenClass(props.class, "collapse") &&
    !hasTokenClass(props.class, "alert") &&
    props["data-markdown-alert"] === undefined
  ) {
    children = enhanceNativeDetails(props, children);
  }

  return renderElement(node.tagName, props);
};

export const renderHtmlFragment = (
  fragment,
  resolver,
  router,
  resourceOverrides,
  Tooltip,
  ImageComponent,
) =>
  (fragment?.childNodes || [])
    .map((node, index) =>
      renderNode(
        node,
        resolver,
        `markdown-node-${index}`,
        fragment,
        router,
        resourceOverrides,
        Tooltip,
        ImageComponent,
      ),
    )
    .filter((node) => node !== null);
