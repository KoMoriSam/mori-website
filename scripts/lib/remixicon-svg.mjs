import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

export const REMIXICON_SIZE_CLASSES = new Set([
  "ri-lg",
  "ri-xl",
  "ri-xxs",
  "ri-xs",
  "ri-sm",
  "ri-1x",
  "ri-2x",
  "ri-3x",
  "ri-4x",
  "ri-5x",
  "ri-6x",
  "ri-7x",
  "ri-8x",
  "ri-9x",
  "ri-10x",
  "ri-fw",
]);

// Dynamic template-interpolated social icons (e.g. `ri-${social.id}-fill`)
const REMIXICON_SOCIAL_DYNAMIC_ICONS = [
  "ri-github-fill",
  "ri-bilibili-fill",
  "ri-weibo-fill",
  "ri-qq-fill",
];

let cachedCatalog = null;

function encodeSvgMaskDataUri(svgSource) {
  const cleaned = String(svgSource || "")
    .replace(/\s+/g, " ")
    .replace(/>\s+</g, "><")
    .replace(/\sfill="currentColor"/g, "")
    .trim();
  const encoded = cleaned
    .replace(/%/g, "%25")
    .replace(/#/g, "%23")
    .replace(/"/g, "'")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E");
  return `data:image/svg+xml,${encoded}`;
}

function extractSvgPathData(svgSource) {
  const match = String(svgSource || "").match(/<path\b[^>]*\bd="([^"]+)"/i);
  return match ? match[1] : "";
}

export function loadRemixIconCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const packageRoot = path.dirname(require.resolve("remixicon/package.json"));
  const iconsRoot = path.join(packageRoot, "icons");
  const catalog = new Map();

  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith(".svg")) {
        const name = `ri-${entry.name.slice(0, -4)}`;
        const raw = readFileSync(fullPath, "utf8").trim();
        catalog.set(name, {
          pathD: extractSvgPathData(raw),
          dataUri: encodeSvgMaskDataUri(raw),
        });
      }
    }
  };
  walk(iconsRoot);

  cachedCatalog = catalog;
  return catalog;
}

export function extractRemixIconsFromSource(
  source,
  catalog = loadRemixIconCatalog(),
) {
  const icons = new Set();
  if (!source || !source.includes("ri-")) return icons;

  for (const match of source.matchAll(/(?<![a-z0-9-])ri-[a-z0-9-]+\b/g)) {
    const token = match[0];
    if (catalog.has(token)) {
      icons.add(token);
      continue;
    }
    if (REMIXICON_SIZE_CLASSES.has(token)) continue;
    // Expand bare icon prefixes used with dynamic -line / -fill suffixes
    // (e.g. `ri-home-9`, `ri-thumb-up`).
    const lineName = `${token}-line`;
    const fillName = `${token}-fill`;
    if (catalog.has(lineName)) icons.add(lineName);
    if (catalog.has(fillName)) icons.add(fillName);
  }

  if (/ri-\$\{[^}]*\}-fill/.test(source)) {
    for (const icon of REMIXICON_SOCIAL_DYNAMIC_ICONS) {
      if (catalog.has(icon)) icons.add(icon);
    }
  }

  return icons;
}

export function createRemixIconRule(name, catalog = loadRemixIconCatalog()) {
  const entry = catalog.get(name);
  if (!entry) {
    throw new Error(`Unknown Remix Icon: ${name}`);
  }
  return `.${name} { --ri-svg:url("${entry.dataUri}"); }`;
}

export function createRemixIconBaseStyles() {
  const version = JSON.parse(
    readFileSync(require.resolve("remixicon/package.json"), "utf8"),
  ).version;
  return `/*
 * Remix Icon v${version} (SVG Mask Mode)
 * https://remixicon.com
 * https://github.com/Remix-Design/RemixIcon
 *
 * Copyright RemixIcon.com
 * Released under the Remix Icon License 1.0
 */
@layer base {
  [class^="ri-"],
  [class*=" ri-"] {
    display: inline-block;
    font-style: normal;
    vertical-align: middle;
  }

  [class^="ri-"]::before,
  [class*=" ri-"]::before {
    content: "";
    display: block;
    width: 1em;
    height: 1em;
    height: max(1em, 1lh);
    margin-inline: auto;
    background-color: currentColor;
    -webkit-mask: var(--ri-svg, linear-gradient(transparent, transparent)) no-repeat center / 1em 1em;
    mask: var(--ri-svg, linear-gradient(transparent, transparent)) no-repeat center / 1em 1em;
  }
}

.ri-lg { font-size: 1.3333em; line-height: 0.75em; vertical-align: -0.0667em; }
.ri-xl { font-size: 1.5em; line-height: 0.6666em; vertical-align: -0.075em; }
.ri-xxs { font-size: 0.5em; }
.ri-xs { font-size: 0.75em; }
.ri-sm { font-size: 0.875em; }
.ri-1x { font-size: 1em; }
.ri-2x { font-size: 2em; }
.ri-3x { font-size: 3em; }
.ri-4x { font-size: 4em; }
.ri-5x { font-size: 5em; }
.ri-6x { font-size: 6em; }
.ri-7x { font-size: 7em; }
.ri-8x { font-size: 8em; }
.ri-9x { font-size: 9em; }
.ri-10x { font-size: 10em; }
.ri-fw { text-align: center; width: 1.25em; }
`;
}

export function createFullRemixIconSvgStyles(catalog = loadRemixIconCatalog()) {
  const rules = [...catalog.keys()]
    .sort()
    .map((name) => createRemixIconRule(name, catalog));
  return `${createRemixIconBaseStyles()}\n${rules.join("\n")}\n`;
}
