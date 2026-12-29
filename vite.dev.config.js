import { workerPort } from "./scripts/dev/config.mjs";
import base from "./vite.config.js";

const AUTH_CENTER_PAGE_RE =
  /^\/auth-center(?:\/(?:login|register|forgot-password|reset-password|complete|verify-email))?\/?$/;

export default {
  ...base,
  envDir: false,
  define: {
    "import.meta.env.VITE_BLOG_RAW": JSON.stringify("/mock/article"),
    "import.meta.env.VITE_NOVEL_RAW": JSON.stringify("/mock/novel"),
  },
  plugins: [
    ...(base.plugins || []),
    {
      name: "auth-center-dev-spa",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const urlPath = (req.url || "").split("?", 1)[0];
          if (AUTH_CENTER_PAGE_RE.test(urlPath)) {
            req.url = "/auth.html";
          }
          next();
        });
      },
    },
  ],
  server: {
    host: "localhost",
    watch: {
      ignored: ["**/.tmp/**", "**/.output/**", "**/.venv/**", "**/.wrangler/**"],
    },
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.tmp/**", "**/.output/**", "**/.dev.vars*"] },
    proxy: {
      "/changelog.json": `http://127.0.0.1:${workerPort}`,
      "^/auth-center/(?:api|oauth|callback|logout|dev)(?:/|$)": {
        target: `http://127.0.0.1:${workerPort}`,
      },
      "^/(?:api|auth|site-data|mock/novel|content/kaiming|pagefind-novel)(?:/|$)": {
        target: `http://127.0.0.1:${workerPort}`, ws: true,
      },
    },
  },
};
