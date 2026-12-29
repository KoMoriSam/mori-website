import { parseCalloutHeader } from "../plugins/markdown-it-alert";
import { parseWikilinkImage } from "../plugins/markdown-it-figure";
import { SAFE_LINK_RE } from "./live-preview-widgets";

const STANDALONE_WIKILINK_IMAGE_RE = /^!\[\[([^[\]\r\n]+)\]\]$/;
const LINK_REF_DEF_RE =
  /^[ ]{0,3}\[(?!\^)([^\]\r\n]+)\]:[ \t]*(?:<([^>\r\n]+)>|([^\s]+))(?:[ \t]+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|\(([^)\r\n]*)\)))?[ \t]*$/;
const ABBR_DEF_RE = /^\*\[([^\]\r\n]+)\]:[ \t]*(.+)$/;
const IMAGE_SYNTAX_RE =
  /^!\[([^\]]*)\]\((?:<([^>\r\n]+)>|([^)\s]+))(?:\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|\(([^)\r\n]*)\)))?\s*\)$/;
const MATH_ENV_OPEN_RE =
  /^\\begin\{(align\*?|equation\*?|gather\*?|aligned|alignat\*?|cd|cases|pmatrix|bmatrix|matrix)\}/;

const INLINE_MATH_PATTERNS = [
  [/(?<!\\)\$\$(?!\s)([^$\r\n]+?)(?<!\s|\\)\$\$/g, 2],
  [/(?<!\\)\\\[([^\r\n]+?)(?<!\\)\\\]/g, 2],
  [/(?<!\\|\$)\$(?!\s|\$)([^$\r\n]+?)(?<!\s|\\)\$(?!\$)/g, 1],
  [/(?<!\\)\\\(([^\r\n]+?)(?<!\\)\\\)/g, 2],
];

const isSafeAssetUrl = (url) =>
  SAFE_LINK_RE.test(url) || url.startsWith("blob:");

const SOCIAL_CALLOUT_META = {
  chat: { icon: "ri-chat-3-line", title: "聊天" },
  moment: { icon: "ri-compass-3-line", title: "动态" },
};

export function selectionOverlapsRange(state, from, to) {
  for (const range of state.selection.ranges) {
    if (range.from <= to && range.to >= from) return true;
  }
  return false;
}

export function selectionOverlapsLine(state, pos) {
  const line = state.doc.lineAt(pos);
  return selectionOverlapsRange(state, line.from, line.to);
}

export function parseImageSyntax(raw) {
  const match = IMAGE_SYNTAX_RE.exec(raw);
  if (!match) return null;
  const alt = match[1];
  const url = match[2] ?? match[3];
  const rawTitle = match[4] ?? match[5] ?? match[6] ?? "";
  const title = rawTitle.replace(/\\([\\"'])/gu, "$1");
  if (!url || (!SAFE_LINK_RE.test(url) && !url.startsWith("blob:"))) {
    return null;
  }
  return { alt, url, title };
}

export function stripAngleBrackets(url) {
  return url.startsWith("<") && url.endsWith(">") ? url.slice(1, -1) : url;
}

function parseStandaloneImageLine(trimmed, resolveResource) {
  const wikiMatch = STANDALONE_WIKILINK_IMAGE_RE.exec(trimmed);
  if (wikiMatch) {
    const parsed = parseWikilinkImage(wikiMatch[1]);
    if (!parsed.src) return null;
    const src = resolveResource?.(parsed.src) || parsed.src;
    if (!isSafeAssetUrl(src)) return null;
    return {
      src,
      alt: parsed.alt,
      caption: parsed.alt,
      width: parsed.width,
      align: parsed.align,
    };
  }
  const parsed = parseImageSyntax(trimmed);
  if (!parsed) return null;
  const src = resolveResource?.(parsed.url) || parsed.url;
  if (!isSafeAssetUrl(src)) return null;
  return {
    src,
    alt: parsed.alt,
    title: parsed.title,
    caption: parsed.title || parsed.alt,
  };
}

export function collectStandaloneImages(doc, mathLines, resolveResource) {
  const images = new Map();
  forEachNonCodeLine(doc, (_line, lineNo, trimmed) => {
    if (!trimmed || mathLines.has(lineNo)) return;
    const img = parseStandaloneImageLine(trimmed, resolveResource);
    if (img) images.set(lineNo, img);
  });
  return images;
}

function forEachNonCodeLine(doc, callback) {
  let codeFence = null;
  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    const line = doc.line(lineNo);
    const trimmed = line.text.trim();
    const fence = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fence) {
      const marker = fence[1];
      if (!codeFence) {
        codeFence = { char: marker[0], len: marker.length };
      } else if (
        marker[0] === codeFence.char &&
        marker.length >= codeFence.len &&
        /^[`~]+$/.test(trimmed)
      ) {
        codeFence = null;
      }
      continue;
    }
    if (!codeFence) callback(line, lineNo, trimmed);
  }
}

export function collectMathBlocks(doc) {
  const blocks = [];
  const mathLines = new Map();
  let open = null;

  forEachNonCodeLine(doc, (line, lineNo, trimmed) => {
    if (!open) {
      if (
        trimmed.startsWith("$$") &&
        trimmed.endsWith("$$") &&
        trimmed.length > 4 &&
        !trimmed.slice(2, -2).includes("$$")
      ) {
        const body = trimmed.slice(2, -2).trim();
        if (body) {
          mathLines.set(lineNo, "single");
          blocks.push({
            startLineNo: lineNo,
            endLineNo: lineNo,
            from: line.from,
            to: line.to,
            body,
            isEnv: false,
          });
        }
        return;
      }
      if (
        trimmed.startsWith("\\[") &&
        trimmed.endsWith("\\]") &&
        trimmed.length > 4 &&
        !trimmed.slice(2, -2).includes("\\]")
      ) {
        const body = trimmed.slice(2, -2).trim();
        if (body) {
          mathLines.set(lineNo, "single");
          blocks.push({
            startLineNo: lineNo,
            endLineNo: lineNo,
            from: line.from,
            to: line.to,
            body,
            isEnv: false,
          });
        }
        return;
      }
      if (
        trimmed === "$$" ||
        (trimmed.startsWith("$$") && !trimmed.slice(2).includes("$$"))
      ) {
        open = {
          kind: "dollar",
          startLineNo: lineNo,
          firstRest: trimmed.slice(2),
        };
      } else if (
        trimmed === "\\[" ||
        (trimmed.startsWith("\\[") && !trimmed.includes("\\]"))
      ) {
        open = {
          kind: "bracket",
          startLineNo: lineNo,
          firstRest: trimmed.slice(2),
        };
      } else {
        const envMatch = MATH_ENV_OPEN_RE.exec(trimmed);
        if (envMatch) {
          const endTag = `\\end{${envMatch[1]}}`;
          if (trimmed.endsWith(endTag)) {
            mathLines.set(lineNo, "single");
            blocks.push({
              startLineNo: lineNo,
              endLineNo: lineNo,
              from: line.from,
              to: line.to,
              body: trimmed,
              isEnv: true,
            });
          } else if (!trimmed.includes(endTag)) {
            open = {
              kind: "env",
              env: envMatch[1],
              startLineNo: lineNo,
              firstRest: trimmed,
            };
          }
        }
      }
      return;
    }

    const isClose =
      (open.kind === "dollar" && trimmed.endsWith("$$")) ||
      (open.kind === "bracket" && trimmed.endsWith("\\]")) ||
      (open.kind === "env" && trimmed.includes(`\\end{${open.env}}`));
    if (!isClose) return;

    const startLine = doc.line(open.startLineNo);
    const endLine = doc.line(lineNo);
    const parts = [];
    if (open.firstRest) parts.push(open.firstRest);
    mathLines.set(open.startLineNo, open.kind === "env" ? "body" : "fence");
    for (let n = open.startLineNo + 1; n < lineNo; n++) {
      mathLines.set(n, "body");
      parts.push(doc.line(n).text);
    }
    if (open.kind === "env") {
      parts.push(trimmed);
      mathLines.set(lineNo, "body");
    } else {
      const closingTail = trimmed.slice(0, -2).trim();
      if (closingTail) parts.push(closingTail);
      mathLines.set(lineNo, "fence");
    }

    blocks.push({
      startLineNo: open.startLineNo,
      endLineNo: lineNo,
      from: startLine.from,
      to: endLine.to,
      body: parts.join("\n").trim(),
      isEnv: open.kind === "env",
    });
    open = null;
  });

  return { blocks, mathLines };
}

function isInsideCodeSyntax(tree, pos) {
  let node = tree.resolveInner(pos, 1);
  while (node) {
    if (
      node.name === "InlineCode" ||
      node.name === "FencedCode" ||
      node.name === "CodeBlock"
    ) {
      return true;
    }
    node = node.parent;
  }
  return false;
}

export function collectInlineMathSpans(doc, visibleRanges, tree, mathLines) {
  const byLine = new Map();
  const all = [];

  for (const { from, to } of visibleRanges) {
    const startLineNo = doc.lineAt(from).number;
    const endLineNo = doc.lineAt(to).number;
    for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo++) {
      if (mathLines.has(lineNo) || byLine.has(lineNo)) continue;
      const line = doc.line(lineNo);
      if (!line.text.includes("$") && !line.text.includes("\\")) continue;
      const spans = [];
      for (const [pattern, delimLen] of INLINE_MATH_PATTERNS) {
        for (const match of line.text.matchAll(pattern)) {
          const start = line.from + match.index;
          const end = start + match[0].length;
          if (
            spans.some((s) => start < s.end && end > s.start) ||
            isInsideCodeSyntax(tree, start)
          ) {
            continue;
          }
          const entry = {
            start,
            end,
            source: match[1],
            delimLen,
          };
          spans.push(entry);
          all.push(entry);
        }
      }
      if (spans.length) byLine.set(lineNo, spans);
    }
  }

  return { byLine, all };
}

export function collectLinkReferences(doc) {
  const refs = new Map();
  const defLines = new Set();
  forEachNonCodeLine(doc, (line, lineNo) => {
    const match = LINK_REF_DEF_RE.exec(line.text);
    if (!match) return;
    const key = match[1].trim().toLowerCase();
    const url = match[2] ?? match[3] ?? "";
    const title = (match[4] ?? match[5] ?? match[6] ?? "").replace(
      /\\([\\"'])/gu,
      "$1",
    );
    if (key && url && !refs.has(key)) refs.set(key, { url, title });
    defLines.add(lineNo);
  });
  return { refs, defLines };
}

export function collectAbbreviations(doc) {
  const abbrs = new Map();
  const defLines = new Set();
  forEachNonCodeLine(doc, (line, lineNo) => {
    const match = ABBR_DEF_RE.exec(line.text);
    if (!match) return;
    const term = match[1].trim();
    const desc = match[2].trim();
    if (term && desc) abbrs.set(term, desc);
    defLines.add(lineNo);
  });
  return { abbrs, defLines };
}

export function collectAlertLines(doc, visibleRanges, translateTitle) {
  const alertLines = new Map();
  for (const { from, to } of visibleRanges) {
    let startLineNo = doc.lineAt(from).number;
    let lookback = 0;
    while (
      startLineNo > 1 &&
      lookback < 50 &&
      /^\s*>/.test(doc.line(startLineNo).text) &&
      /^\s*>/.test(doc.line(startLineNo - 1).text)
    ) {
      startLineNo--;
      lookback++;
    }

    const endLineNo = doc.lineAt(to).number;
    let activeAlertTone = null;
    for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo++) {
      const line = doc.line(lineNo);
      const quoteMatch = /^\s*>\s?(.*)$/.exec(line.text);
      if (!quoteMatch) {
        activeAlertTone = null;
        continue;
      }
      const parsed = !activeAlertTone ? parseCalloutHeader(quoteMatch[1]) : null;
      if (parsed) {
        const rawTypeMatch = /^\\?\[!([a-z][a-z0-9_-]*)\]/i.exec(
          quoteMatch[1].trimStart(),
        );
        const social =
          rawTypeMatch && SOCIAL_CALLOUT_META[rawTypeMatch[1].toLowerCase()];
        activeAlertTone = parsed.meta.type;
        const defaultTitle = social?.title || parsed.meta.title;
        const title =
          parsed.customTitle || translateTitle?.(defaultTitle) || defaultTitle;
        alertLines.set(lineNo, {
          tone: activeAlertTone,
          header: {
            tone: activeAlertTone,
            icon: social?.icon || parsed.meta.icon,
            title,
            foldable: parsed.foldable,
            collapsed: parsed.collapsed,
          },
        });
      } else if (activeAlertTone) {
        alertLines.set(lineNo, { tone: activeAlertTone, header: null });
      }
    }
  }
  return alertLines;
}
