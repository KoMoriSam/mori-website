import { Decoration } from "@codemirror/view";
import { parseWikilinkImage } from "../plugins/markdown-it-figure";
import { parseWikiLink } from "../plugins/markdown-it-wikilink";
import { lookupEmoji, renderLiveMathSvg } from "./live-preview-async";
import { MathWidget } from "./live-preview-block-widgets";
import {
  InlineImageWidget,
  RubyWidget,
  SAFE_LINK_RE,
  TextLabelWidget,
} from "./live-preview-widgets";

const WIKILINK_IMAGE_RE = /!\[\[([^[\]\r\n]+)\]\]/g;
const WIKILINK_RE = /(?<!!)\[\[([^[\]\r\n]+)\]\](?!\{)/g;
const RUBY_RE = /\{((?:\\.|[^{}|\r\n])+)\|((?:\\.|[^{}\r\n])+)\}/g;
const INLINE_MARK_RE = /==(?=\S)(.+?)(?<=\S)==/g;
const SUBSCRIPT_RE = /(?<!~|\\)~(?!\s|~)((?:\\.|[^~\s\r\n])+?)(?<!\\)~(?!~)/g;
const SUPERSCRIPT_RE =
  /(?<!\\|\^)\^(?!\s|\^)((?:\\.|[^^\s\r\n])+?)(?<!\\)\^(?!\^)/g;
const FOOTNOTE_REF_RE = /\[\^([^\]\s\r\n]+)\](?!:)/g;
const FOOTNOTE_DEF_RE = /^(\[\^[^\]\s\r\n]+\]:)(?=\s|$)/;
const BRACKETED_SPAN_RE =
  /(?<!!|\[)\[([^[\]\r\n]+)\]\{([#.a-zA-Z][^{}\r\n]*)\}/g;
const TRAILING_ATTRS_RE = /[ \t]*\{([#.a-zA-Z][^{}|\r\n]*)\}[ \t]*$/;
const DATA_TIP_RE =
  /(?:^|\s)data-tip\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s}]+))/u;
const HTML_TITLE_RE =
  /(?:^|\s)title\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/iu;
const EMOJI_RE = /:([a-z0-9_+-]{2,}):/gi;
const SIMPLE_BLOCK_HTML_RE =
  /^([ \t]*)<(p|div|summary)(\s+[^>\r\n]*)?>(.+)<\/\2>[ \t]*$/i;
const DETAILS_FENCE_RE = /^[ \t]*<\/?details(?:\s+[^>\r\n]*)?>[ \t]*$/i;
const INLINE_HTML_RE =
  /<(kbd|u|small|del|s|ins|mark|strong|b|em|i|code|sub|sup|abbr)(\s+[^>\r\n]*)?>([^<\r\n]+)<\/\1>/gi;
const BLOCK_ID_RE = /(?:^|\s)(\^[\w-]+)\s*$/u;

const INLINE_HTML_CLASSES = {
  kbd: "cm-md-kbd",
  u: "cm-md-u",
  ins: "cm-md-u",
  small: "cm-md-small",
  del: "cm-md-strike",
  s: "cm-md-strike",
  mark: "cm-md-mark",
  strong: "cm-md-strong",
  b: "cm-md-strong",
  em: "cm-md-em",
  i: "cm-md-em",
  code: "cm-md-inline-code",
  sub: "cm-md-sub",
  sup: "cm-md-sup",
  abbr: "cm-md-tooltip-hint",
};

const isSafeAssetUrl = (url) =>
  SAFE_LINK_RE.test(url) || url.startsWith("blob:");

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildAbbrRegex(abbrs) {
  if (!abbrs.size) return null;
  const terms = [...abbrs.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  return new RegExp(`(?<![\\w-])(${terms.join("|")})(?![\\w-])`, "g");
}

export function appendInlineExtensionDecorations({
  view,
  state,
  doc,
  decos,
  alertLines,
  mathLines,
  inlineMathByLine,
  codeBlockLines,
  collapsedTableLines,
  standaloneImageLines,
  headingLines,
  linkRefDefLines,
  abbrs,
  abbrDefLines,
  insideCode,
  selectionOverlapsRange,
  selectionOverlapsLine,
  addReplace,
  resolveResource,
  scheduleRefresh,
}) {
  const abbrRe = buildAbbrRegex(abbrs);

  for (const { from, to } of view.visibleRanges) {
    let lineNo = doc.lineAt(from).number;
    const endLineNo = doc.lineAt(to).number;

    while (lineNo <= endLineNo) {
      const line = doc.line(lineNo);
      if (
        alertLines.get(lineNo)?.header ||
        mathLines.has(lineNo) ||
        codeBlockLines.has(lineNo) ||
        collapsedTableLines.has(lineNo) ||
        standaloneImageLines.has(lineNo)
      ) {
        lineNo++;
        continue;
      }

      if (abbrDefLines.has(lineNo)) {
        decos.push(
          Decoration.mark({ class: "cm-md-footnote-def" }).range(
            line.from,
            line.to,
          ),
        );
        lineNo++;
        continue;
      }

      if (linkRefDefLines.has(lineNo)) {
        const colonIdx = line.text.indexOf("]:");
        if (colonIdx > 0) {
          decos.push(
            Decoration.mark({ class: "cm-md-ref-def" }).range(
              line.from,
              line.from + colonIdx + 2,
            ),
          );
        }
        lineNo++;
        continue;
      }

      const protectedSpans = [];
      const insideProtected = (start, end) =>
        insideCode(start, end) ||
        protectedSpans.some(([a, b]) => start < b && end > a);
      const protect = (start, end) => protectedSpans.push([start, end]);

      if (DETAILS_FENCE_RE.test(line.text)) {
        if (!selectionOverlapsLine(state, line.from)) {
          decos.push(
            Decoration.mark({ class: "cm-md-meta-muted" }).range(
              line.from,
              line.to,
            ),
          );
        }
        lineNo++;
        continue;
      }

      const blockHtml = SIMPLE_BLOCK_HTML_RE.exec(line.text);
      if (blockHtml && !selectionOverlapsLine(state, line.from)) {
        const [, indent, tagRaw, attrs = "", inner] = blockHtml;
        const tag = tagRaw.toLowerCase();
        const openStart = line.from + indent.length;
        const openEnd = openStart + tagRaw.length + attrs.length + 2;
        const closeStart = openEnd + inner.length;
        const closeEnd = closeStart + tagRaw.length + 3;
        const titleMatch = attrs ? HTML_TITLE_RE.exec(attrs) : null;
        const titleText = titleMatch
          ? (titleMatch[1] ?? titleMatch[2] ?? "").replace(/\\([\\"'])/gu, "$1")
          : "";
        if (tag === "summary") {
          decos.push(
            Decoration.mark({ class: "cm-md-summary" }).range(
              openEnd,
              closeStart,
            ),
          );
        } else if (titleText) {
          decos.push(
            Decoration.mark({
              class: "cm-md-tooltip-hint",
              attributes: { title: titleText },
            }).range(openEnd, closeStart),
          );
        }
        addReplace(openStart, openEnd);
        addReplace(closeStart, closeEnd);
      }

      const lineMathSpans = inlineMathByLine.get(lineNo);
      if (lineMathSpans) {
        for (const m of lineMathSpans) {
          protect(m.start, m.end);
          const active = selectionOverlapsRange(state, m.start, m.end);
          if (!active) {
            const svg = renderLiveMathSvg(m.source, false, scheduleRefresh);
            if (svg) {
              addReplace(m.start, m.end, {
                widget: new MathWidget(svg, false),
              });
              continue;
            }
          }
          decos.push(
            Decoration.mark({ class: "cm-md-math" }).range(m.start, m.end),
          );
          if (!active) {
            addReplace(m.start, m.start + m.delimLen);
            addReplace(m.end - m.delimLen, m.end);
          }
        }
      }

      const footnoteDef = FOOTNOTE_DEF_RE.exec(line.text);
      if (footnoteDef) {
        const defEnd = line.from + footnoteDef[1].length;
        protect(line.from, defEnd);
        decos.push(
          Decoration.mark({ class: "cm-md-footnote-def" }).range(
            line.from,
            defEnd,
          ),
        );
      }

      for (const match of line.text.matchAll(WIKILINK_IMAGE_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        // Standalone ![[...]] images keep preview above and reuse the source line as a caption bar.
        if (line.text.trim() === match[0]) continue;
        if (selectionOverlapsRange(state, start, end)) continue;
        const parsed = parseWikilinkImage(match[1]);
        if (!parsed.src) continue;
        const resolved = resolveResource?.(parsed.src) || parsed.src;
        if (!isSafeAssetUrl(resolved)) continue;
        addReplace(start, end, {
          widget: new InlineImageWidget({
            src: resolved,
            alt: parsed.alt,
            width: parsed.width,
          }),
        });
      }

      for (const match of line.text.matchAll(WIKILINK_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        const link = parseWikiLink(match[1]);
        if (!link) continue;
        protect(start, end);
        if (!selectionOverlapsRange(state, start, end)) {
          addReplace(start, end, {
            widget: new TextLabelWidget(link.label, "cm-md-link"),
          });
        } else {
          decos.push(
            Decoration.mark({ class: "cm-md-link-source" }).range(start, end),
          );
        }
      }

      for (const match of line.text.matchAll(RUBY_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        if (selectionOverlapsRange(state, start, end)) continue;
        addReplace(start, end, {
          widget: new RubyWidget(match[1], match[2]),
        });
      }

      for (const match of line.text.matchAll(BRACKETED_SPAN_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        if (selectionOverlapsRange(state, start, end)) continue;
        const textStart = start + 1;
        const textEnd = textStart + match[1].length;
        const tipMatch = DATA_TIP_RE.exec(match[2]);
        const tip = tipMatch
          ? (tipMatch[1] ?? tipMatch[2] ?? tipMatch[3] ?? "").replace(
              /\\([\\"'])/gu,
              "$1",
            )
          : "";
        if (tip) {
          decos.push(
            Decoration.mark({
              class: "cm-md-tooltip-hint",
              attributes: { title: tip },
            }).range(textStart, textEnd),
          );
        }
        addReplace(start, textStart);
        addReplace(textEnd, end);
      }

      for (const match of line.text.matchAll(FOOTNOTE_REF_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        if (selectionOverlapsRange(state, start, end)) continue;
        decos.push(
          Decoration.mark({ class: "cm-md-footnote-ref" }).range(
            start + 2,
            end - 1,
          ),
        );
        addReplace(start, start + 2);
        addReplace(end - 1, end);
      }

      for (const match of line.text.matchAll(INLINE_HTML_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        if (selectionOverlapsRange(state, start, end)) continue;
        const tagRaw = match[1];
        const attrs = match[2] || "";
        const tag = tagRaw.toLowerCase();
        const openLen = tagRaw.length + attrs.length + 2;
        const closeLen = tagRaw.length + 3;
        const titleMatch = attrs ? HTML_TITLE_RE.exec(attrs) : null;
        const titleText = titleMatch
          ? (titleMatch[1] ?? titleMatch[2] ?? "").replace(/\\([\\"'])/gu, "$1")
          : "";
        decos.push(
          Decoration.mark({
            class: INLINE_HTML_CLASSES[tag],
            ...(titleText && { attributes: { title: titleText } }),
          }).range(start + openLen, end - closeLen),
        );
        addReplace(start, start + openLen);
        addReplace(end - closeLen, end);
      }

      for (const match of line.text.matchAll(EMOJI_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        const emoji = lookupEmoji(match[1].toLowerCase(), scheduleRefresh);
        if (!emoji) continue;
        protect(start, end);
        if (selectionOverlapsRange(state, start, end)) continue;
        addReplace(start, end, {
          widget: new TextLabelWidget(emoji, "cm-md-emoji", match[0]),
        });
      }

      for (const match of line.text.matchAll(INLINE_MARK_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end)) continue;
        protect(start, end);
        decos.push(Decoration.mark({ class: "cm-md-mark" }).range(start, end));
        if (!selectionOverlapsRange(state, start, end)) {
          addReplace(start, start + 2);
          addReplace(end - 2, end);
        }
      }

      for (const match of line.text.matchAll(SUBSCRIPT_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end) || selectionOverlapsRange(state, start, end)) {
          continue;
        }
        decos.push(
          Decoration.mark({ class: "cm-md-sub" }).range(start + 1, end - 1),
        );
        addReplace(start, start + 1);
        addReplace(end - 1, end);
      }

      for (const match of line.text.matchAll(SUPERSCRIPT_RE)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideProtected(start, end) || selectionOverlapsRange(state, start, end)) {
          continue;
        }
        decos.push(
          Decoration.mark({ class: "cm-md-sup" }).range(start + 1, end - 1),
        );
        addReplace(start, start + 1);
        addReplace(end - 1, end);
      }

      if (abbrRe) {
        for (const match of line.text.matchAll(abbrRe)) {
          const start = line.from + match.index;
          const end = start + match[0].length;
          if (insideProtected(start, end)) continue;
          const desc = abbrs.get(match[1]);
          if (!desc) continue;
          decos.push(
            Decoration.mark({
              class: "cm-md-tooltip-hint",
              attributes: { title: desc },
            }).range(start, end),
          );
        }
      }

      if (!headingLines.has(lineNo)) {
        const trailingAttr = TRAILING_ATTRS_RE.exec(line.text);
        if (trailingAttr) {
          const attrStart = line.from + trailingAttr.index;
          if (!insideProtected(attrStart, line.to)) {
            if (/(?:^|\s)\.signature(?:\s|$)/.test(trailingAttr[1])) {
              decos.push(
                Decoration.line({ class: "cm-md-signature" }).range(line.from),
              );
            }
            if (!selectionOverlapsLine(state, attrStart)) {
              addReplace(attrStart, line.to);
            } else {
              decos.push(
                Decoration.mark({ class: "cm-md-meta-muted" }).range(
                  attrStart,
                  line.to,
                ),
              );
            }
          }
        }

        const blockId = BLOCK_ID_RE.exec(line.text);
        if (blockId) {
          const idStart = line.from + line.text.lastIndexOf(blockId[1]);
          const idEnd = idStart + blockId[1].length;
          if (!insideProtected(idStart, idEnd)) {
            decos.push(
              Decoration.mark({ class: "cm-md-meta-muted" }).range(
                idStart,
                idEnd,
              ),
            );
          }
        }
      }

      lineNo++;
    }
  }
}
