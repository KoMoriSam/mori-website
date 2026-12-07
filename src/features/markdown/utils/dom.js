export function rangeIntersectsNode(range, node) {
  if (!range) return true;
  try {
    return range.intersectsNode(node);
  } catch {
    return false;
  }
}

export function decodeAnchor(value) {
  const raw = String(value || "").replace(/^#/, "");
  if (!raw) return "";

  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function waitForReaderLayout() {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
  });
}

export const collectReaderBodyTextRects = (article) => {
  if (!article) return [];

  // 正文直接挂在 article 下（渲染层不再包裹额外 div）。章节头不是正文，
  // 其文字不能混入正文基线集合，否则第一页的首末行定位会被标题带偏。
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (
        !parent ||
        parent.closest(
          ".mobile-chapter-header, [data-markdown-chat], .footnotes, .footnote-ref, .mobile-footnote-page-break, button, [aria-hidden='true']",
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const range = document.createRange();
  const rects = [];
  let node = walker.nextNode();

  while (node) {
    range.selectNodeContents(node);
    Array.from(range.getClientRects()).forEach((rect) => {
      if (rect.width > 0 && rect.height > 0) {
        rects.push({
          bottom: rect.bottom,
          height: rect.height,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          width: rect.width,
          textElement: node.parentElement,
        });
      }
    });
    node = walker.nextNode();
  }
  range.detach?.();
  return rects;
};
