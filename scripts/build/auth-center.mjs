import { copyFile, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../lib/commands.mjs";

export const AUTH_OUTPUT_DIR = resolve(".output/auth");

const AUTH_HEADERS = `/assets/*
  Cache-Control: public, max-age=31536000, immutable

/index.html
  Cache-Control: public, max-age=0, must-revalidate
`;

export async function buildAuthCenter(
  env = process.env,
  { outDir = AUTH_OUTPUT_DIR, base = "/" } = {},
) {
  await run(
    ["vite", "build", "--config", "vite.auth.config.js", "--base", base, "--outDir", outDir],
    { env },
  );
  const indexPath = resolve(outDir, "index.html");
  await rename(resolve(outDir, "auth.html"), indexPath);

  // Inject non-blocking core-fonts link into <head> so web fonts start fetching at T=0.
  const assetsDir = resolve(outDir, "assets");
  const assetFiles = await readdir(assetsDir).catch(() => []);
  const coreFontsFile = assetFiles.find((name) => /^core-fonts-[^.]+\.css$/u.test(name));
  if (coreFontsFile) {
    const normalizedBase = base.endsWith("/") ? base : `${base}/`;
    const href = `${normalizedBase}assets/${coreFontsFile}`;
    const html = await readFile(indexPath, "utf8");
    if (!html.includes("data-core-fonts")) {
      const tag = `<link rel="stylesheet" href="${href}" media="print" onload="this.onload=null;this.media='all'" data-async-style data-core-fonts><noscript><link rel="stylesheet" href="${href}"></noscript>`;
      await writeFile(indexPath, html.replace("</head>", `  ${tag}\n  </head>`));
    }
  }

  await copyFile(resolve("public/favicon.webp"), resolve(outDir, "favicon.webp"));
  await writeFile(resolve(outDir, "_headers"), AUTH_HEADERS);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildAuthCenter();
}
