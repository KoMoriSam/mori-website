import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import {
  REMIXICON_SIZE_CLASSES,
  createFullRemixIconSvgStyles,
  createRemixIconBaseStyles,
  extractRemixIconsFromSource,
  loadRemixIconCatalog,
} from "../lib/remixicon-svg.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const require = createRequire(import.meta.url);

export async function listFogportArt(directory) {
  try {
    return (await readdir(directory, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isFile() &&
          /^[a-z0-9-]+\.(svg|webp|avif|png|jpg|jpeg)$/.test(entry.name),
      )
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function collectFiles(directory, results = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return results;
    throw error;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(full, results);
    } else if (
      /\.(?:vue|js|mjs|css|html)$/.test(entry.name) &&
      !entry.name.endsWith(".generated.css") &&
      !entry.name.endsWith(".generated.js")
    ) {
      results.push(full);
    }
  }
  return results;
}

export async function validateSourceRemixIcons(workspaceRoot = root) {
  const catalog = loadRemixIconCatalog();
  const files = [
    ...(await collectFiles(path.join(workspaceRoot, "src"))),
    ...(await collectFiles(path.join(workspaceRoot, "shared"))),
  ];
  const invalid = [];
  const used = new Set();

  for (const file of files) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const icon of extractRemixIconsFromSource(text, catalog)) {
      used.add(icon);
    }
    for (const match of text.matchAll(/(?<![a-z0-9-])ri-[a-z0-9-]+\b/g)) {
      const token = match[0];
      if (
        catalog.has(token) ||
        REMIXICON_SIZE_CLASSES.has(token) ||
        catalog.has(`${token}-line`) ||
        catalog.has(`${token}-fill`)
      ) {
        continue;
      }
      invalid.push({
        icon: token,
        file: path.relative(workspaceRoot, file).split(path.sep).join("/"),
      });
    }
  }

  return { used, invalid };
}

export function createWoff2FontStyles(source, packageName) {
  const css = postcss.parse(source);
  let faceCount = 0;
  css.walkAtRules("font-face", (face) => {
    faceCount++;
    const sources = face.nodes.filter((node) => node.prop === "src");
    const woff2 = sources
      .flatMap((node) => postcss.list.comma(node.value))
      .map((value) =>
        value.match(
          /^url\(\s*["']?\.\/files\/([\w-]+\.woff2)["']?\s*\)\s*format\(\s*["']woff2["']\s*\)$/,
        ),
      )
      .filter(Boolean);
    if (sources.length !== 1 || woff2.length !== 1) {
      throw new Error(
        `Expected exactly one WOFF2 source per ${packageName} font face`,
      );
    }
    sources[0].value = `url("${packageName}/files/${woff2[0][1]}") format("woff2")`;
  });
  if (!faceCount) throw new Error(`No font faces found in ${packageName}`);
  return css.toString();
}

export async function generateStaticAssets() {
  const files = await listFogportArt(
    path.join(root, "public/assets/images/games/fogport"),
  );
  const catalog = loadRemixIconCatalog();
  const baseIconCss = createRemixIconBaseStyles();
  const fullIconCss = createFullRemixIconSvgStyles(catalog);
  const scriptFont = createWoff2FontStyles(
    await readFile(
      require.resolve("@fontsource/zhi-mang-xing/index.css"),
      "utf8",
    ),
    "@fontsource/zhi-mang-xing",
  );
  await mkdir(path.join(root, "src/features/games/fogport/utils"), {
    recursive: true,
  });
  await mkdir(path.join(root, "src/assets/font"), { recursive: true });
  await writeFile(
    path.join(
      root,
      "src/features/games/fogport/utils/art-manifest.generated.json",
    ),
    `${JSON.stringify(files)}\n`,
  );
  await writeFile(
    path.join(root, "src/assets/font/remixicon.generated.css"),
    baseIconCss,
  );
  await writeFile(
    path.join(root, "src/assets/font/remixicon-full.generated.css"),
    fullIconCss,
  );
  await writeFile(
    path.join(root, "src/assets/font/zhi-mang-xing.generated.css"),
    scriptFont,
  );
  console.log(
    `网站图片与字体资源已就绪，包含 ${files.length} 项游戏图片、${catalog.size} 个 SVG 图标目录。`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await generateStaticAssets();
}
