import { fileURLToPath, URL } from "node:url";

import { defineConfig, loadEnv } from "vite";
import { assertPublicVite } from "./scripts/lib/build-environment.mjs";
import vue from "@vitejs/plugin-vue";
import vueDevTools from "vite-plugin-vue-devtools";
import tailwindcss from "@tailwindcss/vite";

import { singleThreadCodecs } from "./scripts/build/single-thread-codecs.mjs";
import { remixiconSvgPlugin } from "./scripts/lib/vite-remixicon-svg.mjs";
import { installPreHydrationBridge } from "./src/core/utils/dom/hydration-bridge.js";
import { initializeSiteTheme, SITE_THEME_NAMES } from "./src/core/utils/layout/site-theme.js";

const outputPaths = {
  entryFileNames: "js/[name]-[hash].js",
  chunkFileNames: "js/[name]-[hash].js",
  assetFileNames(assetInfo) {
    if (assetInfo.name.endsWith(".wasm")) {
      return "js/wasm/[name]-[hash].[ext]";
    }
    if (/\.(?:js|mjs|cjs)$/.test(assetInfo.name)) {
      return "js/[name]-[hash].[ext]";
    }
    if (assetInfo.name.endsWith(".css")) {
      return "css/[name]-[hash].css";
    }
    if (/\.(?:png|jpg|jpeg|webp|gif|svg)$/.test(assetInfo.name)) {
      return "assets/images/[name]-[hash].[ext]";
    }
    if (/\.(?:ttf|otf|woff|woff2|eot)$/.test(assetInfo.name)) {
      return "assets/fonts/[name]-[hash].[ext]";
    }
    return "assets/[name]-[hash].[ext]";
  },
};

function manualVendorChunks(id, { getModuleInfo }) {
  if (getModuleInfo?.(id)?.isExternal) return;
  if (
    /[\\/]node_modules[\\/](?:vue|@vue|vue-router|pinia|@unhead|vue-i18n|@intlify)[\\/]/.test(
      id,
    )
  ) {
    return "vendor-vue";
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: "/",
  server: {
    proxy: {
      "/api/github/": {
        target: "https://api.komori.cc",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      "/api/games/rooms": {
        target: "http://127.0.0.1:8787",
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      "/api/announcements": {
        target: "https://api.komori.cc",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      "/api/changelog": {
        target: "https://api.komori.cc",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  optimizeDeps: {
    exclude: [
      "@jsquash/avif",
      "@jsquash/jpeg",
      "@jsquash/oxipng",
      "photoswipe",
    ],
  },
  worker: {
    format: "es",
    plugins: () => [singleThreadCodecs()],
    rollupOptions: { output: { ...outputPaths } },
  },
  plugins: [
    {
      name: "validate-public-build-environment",
      config(config, { command, mode }) {
        if (command !== "build") return;
        assertPublicVite(config.envDir === false ? process.env : loadEnv(mode, config.envDir || process.cwd()));
      },
    },
    {
      name: "initial-site-theme",
      transformIndexHtml: {
        order: "pre",
        handler: () => [
          {
            tag: "script",
            children: `(${initializeSiteTheme.toString()})(${JSON.stringify(SITE_THEME_NAMES)});(${installPreHydrationBridge.toString()})();`,
            injectTo: "head-prepend",
          },
        ],
      },
    },
    {
      name: "kaiming-stylesheet",
      transformIndexHtml: {
        order: "post",
        handler: () => [
          {
            tag: "link",
            attrs: {
              rel: "stylesheet",
              href: "/content/kaiming/index.css",
              "data-kaiming": "",
            },
            injectTo: "head",
          },
        ],
      },
    },
    {
      name: "browser-html-parser",
      resolveId(source, importer, options) {
        if (
          !options?.ssr &&
          importer?.replace(/\\/g, "/").endsWith("src/features/markdown/utils/sanitize-html.js") &&
          source === "./html-parser.js"
        ) {
          return fileURLToPath(
            new URL("./src/features/markdown/utils/html-parser-browser.js", import.meta.url),
          );
        }
      },
    },
    singleThreadCodecs(),
    vue(),
    remixiconSvgPlugin(),
    vueDevTools(),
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
    rollupOptions: {
      output: {
        ...outputPaths,
        manualChunks: manualVendorChunks,
      },
    },
  },
});
