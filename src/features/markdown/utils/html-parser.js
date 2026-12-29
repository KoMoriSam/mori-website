import { parseFragment, serialize } from "parse5";

export function parseHtmlToAst(html) {
  return parseFragment(html);
}

export function serializeAstToHtml(fragment) {
  return serialize(fragment);
}
