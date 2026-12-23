import { copyFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../lib/commands.mjs";

export const AUTH_OUTPUT_DIR = resolve(".output/auth");

export async function buildAuthCenter(
  env = process.env,
  { outDir = AUTH_OUTPUT_DIR, base = "/" } = {},
) {
  await run(
    ["vite", "build", "--config", "vite.auth.config.js", "--base", base, "--outDir", outDir],
    { env },
  );
  await rename(resolve(outDir, "auth.html"), resolve(outDir, "index.html"));
  await copyFile(resolve("public/favicon.webp"), resolve(outDir, "favicon.webp"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildAuthCenter();
}
