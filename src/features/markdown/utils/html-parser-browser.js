const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function domNodeToAst(node) {
  if (node.nodeType === 3) {
    return { nodeName: "#text", value: node.nodeValue || "" };
  }
  if (node.nodeType === 8) {
    return { nodeName: "#comment", data: node.nodeValue || "" };
  }
  if (node.nodeType !== 1) return null;

  const tagName = node.tagName.toLowerCase();
  const attrs = [];
  for (const attr of node.attributes) {
    const colon = attr.name.indexOf(":");
    if (colon > 0) {
      attrs.push({
        prefix: attr.name.slice(0, colon),
        name: attr.name.slice(colon + 1),
        value: attr.value,
      });
    } else {
      attrs.push({ name: attr.name, value: attr.value });
    }
  }

  const childNodes = [];
  for (const child of node.childNodes) {
    const converted = domNodeToAst(child);
    if (converted) childNodes.push(converted);
  }
  return { nodeName: tagName, tagName, attrs, childNodes };
}

export function parseDomFragmentToAst(documentFragment) {
  const childNodes = [];
  for (const child of documentFragment.childNodes) {
    const converted = domNodeToAst(child);
    if (converted) childNodes.push(converted);
  }
  return { nodeName: "#document-fragment", childNodes };
}

export function parseHtmlToAst(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return parseDomFragmentToAst(template.content);
}

function escapeHtmlText(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlAttr(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("\u00a0", "&nbsp;")
    .replaceAll('"', "&quot;");
}

function serializeNode(node) {
  if (!node) return "";
  if (node.nodeName === "#text") return escapeHtmlText(node.value);
  if (node.nodeName === "#comment") return "";
  if (!node.tagName) {
    return (node.childNodes || []).map(serializeNode).join("");
  }
  const attrs = (node.attrs || [])
    .map((attr) => {
      const name = attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name;
      return ` ${name}="${escapeHtmlAttr(attr.value)}"`;
    })
    .join("");
  if (VOID_ELEMENTS.has(node.tagName)) {
    return `<${node.tagName}${attrs}>`;
  }
  const children = (node.childNodes || []).map(serializeNode).join("");
  return `<${node.tagName}${attrs}>${children}</${node.tagName}>`;
}

export function serializeAstToHtml(fragment) {
  return (fragment?.childNodes || []).map(serializeNode).join("");
}
