import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { remixiconSvgPlugin } from "./scripts/lib/vite-remixicon-svg.mjs";
import { initializeSiteTheme, SITE_THEME_NAMES } from "./src/core/utils/layout/site-theme.js";

export default defineConfig({
  base: "/",
  publicDir: false,
  plugins: [
    {
      name: "auth-center-locale-isolation",
      resolveId(source, importer) {
        if (
          importer?.replace(/\\/g, "/").endsWith("src/i18n/index.js") &&
          source === "./message-groups.js"
        ) {
          return "\0auth-center-empty-message-groups";
        }
      },
      load(id) {
        if (id === "\0auth-center-empty-message-groups") {
          return "export const messageLoaders = {};";
        }
      },
    },
    {
      name: "initial-auth-theme",
      transformIndexHtml: {
        order: "pre",
        handler: () => [
          {
            tag: "script",
            children: `(${initializeSiteTheme.toString()})(${JSON.stringify(SITE_THEME_NAMES)});`,
            injectTo: "head-prepend",
          },
        ],
      },
    },
    vue(),
    remixiconSvgPlugin({ scope: "auth" }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  esbuild: {
    drop: ["console", "debugger"],
  },
  build: {
    outDir: ".output/auth",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: fileURLToPath(new URL("./auth.html", import.meta.url)),
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
        manualChunks(id) {
          if (
            /[\\/]node_modules[\\/](?:vue|@vue|vue-router|pinia|vue-i18n|@intlify)[\\/]/.test(
              id,
            )
          ) {
            return "vendor-vue";
          }
        },
      },
    },
  },
});
