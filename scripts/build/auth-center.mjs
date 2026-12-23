import { copyFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../lib/commands.mjs";

export const AUTH_OUTPUT_DIR = resolve(".output/auth");

export async function buildAuthCenter(env = process.env) {
  await run(["vite", "build", "--config", "vite.auth.config.js"], { env });
  await rename(resolve(AUTH_OUTPUT_DIR, "auth.html"), resolve(AUTH_OUTPUT_DIR, "index.html"));
  await copyFile(resolve("public/favicon.webp"), resolve(AUTH_OUTPUT_DIR, "favicon.webp"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildAuthCenter();
}
