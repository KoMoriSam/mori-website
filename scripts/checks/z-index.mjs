import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const SRC_DIR = path.join(ROOT, "src");
const MAIN_CSS = path.join(SRC_DIR, "assets", "main.css");

const EXPECTED_TOKENS = [
  "sticky",
  "float",
  "nav",
  "stage",
  "drawer",
  "overlay",
  "modal",
  "toast",
  "progress",
];

const LOCAL_MAX = 20;

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)));
    } else if (
      /\.(vue|js|css)$/u.test(entry.name) &&
      !entry.name.includes(".generated.")
    ) {
      files.push(full);
    }
  }
  return files;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

// 1. 校验 src/assets/main.css 中的 @theme 层级令牌定义完整且严格递增
const mainCss = await readFile(MAIN_CSS, "utf8");
const values = EXPECTED_TOKENS.map((name) => {
  const match = mainCss.match(new RegExp(`--z-index-${name}:\\s*(\\d+)\\s*;`, "u"));
  assert.ok(match, `src/assets/main.css 缺少 --z-index-${name} 令牌定义`);
  return [name, Number(match[1])];
});

for (let i = 1; i < values.length; i += 1) {
  const [prevName, prevVal] = values[i - 1];
  const [currName, currVal] = values[i];
  assert.ok(
    currVal > prevVal,
    `层级令牌顺序错误：--z-index-${currName} (${currVal}) 必须大于 --z-index-${prevName} (${prevVal})`,
  );
}

// 2. 全仓扫描 src/
const violations = [];
const files = await collectFiles(SRC_DIR);

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const content = await readFile(file, "utf8");

  // 规则 A：禁止 Tailwind 任意值 z-[...]
  for (const match of content.matchAll(/(?<![a-zA-Z0-9_-])-?z-\[[^\]]+\]/gu)) {
    violations.push(
      `${rel}:${lineNumberAt(content, match.index)} 禁止使用任意层级 "${match[0]}"，请改用语义令牌（z-sticky ~ z-progress）或局部小整数`,
    );
  }

  // 规则 B：禁止裸数字 z-30 及以上
  for (const match of content.matchAll(/(?<![a-zA-Z0-9_-])z-(\d+)\b/gu)) {
    const num = Number(match[1]);
    if (num > LOCAL_MAX) {
      violations.push(
        `${rel}:${lineNumberAt(content, match.index)} 禁止手写全局裸数字 "${match[0]}"（局部层不得超过 z-${LOCAL_MAX}，全局层须使用语义令牌）`,
      );
    }
  }

  // 规则 C：禁止 CSS z-index / --*-z-index 硬编码超过 LOCAL_MAX 的数值
  for (const match of content.matchAll(/(?:z-index|--[\w-]*z-index)\s*:\s*(\d+)\b/gu)) {
    const num = Number(match[1]);
    if (num > LOCAL_MAX) {
      violations.push(
        `${rel}:${lineNumberAt(content, match.index)} 禁止 CSS 硬编码高层级 "${match[0]}"，请使用 var(--z-index-*)`,
      );
    }
  }

  // 规则 D：禁止 JS 内联 style 硬编码超过 LOCAL_MAX 的 zIndex 数值
  for (const match of content.matchAll(/\bzIndex\s*:\s*["']?(\d+)["']?/gu)) {
    const num = Number(match[1]);
    if (num > LOCAL_MAX) {
      violations.push(
        `${rel}:${lineNumberAt(content, match.index)} 禁止 JS 硬编码高层级 "${match[0]}"，请使用 "var(--z-index-*)"`,
      );
    }
  }

  // 规则 E：禁止在原生 Top Layer 元素（<dialog> / popover）开始标签上附加 z-*
  if (file.endsWith(".vue")) {
    for (const tag of content.matchAll(/<(?:dialog\b|[a-zA-Z][\w-]*\b(?=[^>]*\b:?popover(?:=|\s|>)))[^>]*>/gu)) {
      const zMatch = tag[0].match(/(?<![a-zA-Z0-9_-])-?z-(?:\d+|\[[^\]]+\]|sticky|float|nav|stage|drawer|overlay|modal|toast|progress)\b/u);
      if (zMatch) {
        violations.push(
          `${rel}:${lineNumberAt(content, tag.index)} 原生 Top Layer 元素（<dialog> / popover）禁止附加多余层级 "${zMatch[0]}"`,
        );
      }
    }
  }
}

assert.equal(
  violations.length,
  0,
  `发现 ${violations.length} 处 z-index 规范违规：\n  - ${violations.join("\n  - ")}`,
);

console.log(
  `z-index 层级规范校验通过：已核验 ${EXPECTED_TOKENS.length} 级语义令牌与 ${files.length} 个源码文件。`,
);
