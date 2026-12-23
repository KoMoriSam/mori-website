import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { initializeSiteTheme, SITE_THEME_NAMES } from "./src/core/utils/layout/site-theme.js";

export default defineConfig({
  base: "/",
  publicDir: false,
  plugins: [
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
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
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
      },
    },
  },
});
