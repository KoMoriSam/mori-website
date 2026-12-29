import { createRequire } from "node:module";
import boundaries from "eslint-plugin-boundaries";
import {
  projectStructureParser,
  projectStructurePlugin,
} from "eslint-plugin-project-structure";
import vueParser from "vue-eslint-parser";

const require = createRequire(import.meta.url);
const tsResolverPath = require.resolve("eslint-import-resolver-typescript");

const cat = (categories) => ({ file: { categories } });

const CORE_LAYERS = [
  "core-constants",
  "core-utils",
  "core-api",
  "core-media",
  "core-stores",
  "core-composables",
];

// Explicit, acyclic inter-feature dependency graph (DAG).
// Base features sit lower; higher business domains declare only legitimate dependencies.
const FEATURE_ALLOWED_DEPS = {
  "feature-auth": [],
  "feature-markdown": [],
  "feature-site": ["feature-auth", "feature-markdown"],
  "feature-comments": ["feature-auth", "feature-markdown"],
  "feature-announcements": ["feature-auth", "feature-markdown", "feature-site"],
  "feature-kaiming": ["feature-markdown", "feature-site"],
  "feature-reader": ["feature-auth", "feature-markdown", "feature-comments", "feature-site"],
  "feature-legal": ["feature-auth", "feature-markdown", "feature-reader", "feature-site"],
  "feature-blog": ["feature-auth", "feature-markdown", "feature-comments", "feature-reader", "feature-site"],
  "feature-novel": ["feature-auth", "feature-markdown", "feature-comments", "feature-reader", "feature-site"],
  "feature-account": ["feature-auth", "feature-markdown", "feature-reader", "feature-blog", "feature-novel", "feature-site"],
  "feature-games": ["feature-auth", "feature-account", "feature-site"],
  "feature-tools": ["feature-auth", "feature-blog", "feature-reader", "feature-site"],
  "feature-search": [
    "feature-auth",
    "feature-markdown",
    "feature-announcements",
    "feature-blog",
    "feature-novel",
    "feature-tools",
    "feature-games",
    "feature-legal",
    "feature-site",
  ],
  "feature-home": ["feature-auth", "feature-announcements", "feature-blog", "feature-novel", "feature-tools", "feature-games", "feature-site"],
  "feature-admin": [
    "feature-auth",
    "feature-markdown",
    "feature-announcements",
    "feature-comments",
    "feature-blog",
    "feature-novel",
    "feature-games",
    "feature-tools",
    "feature-home",
    "feature-site",
  ],
};

const ALL_FEATURES = [...Object.keys(FEATURE_ALLOWED_DEPS), "feature-playground"];

const ALL_SRC = [
  "src-root",
  "src-assets",
  "src-router",
  "src-i18n",
  ...CORE_LAYERS,
  "src-ui",
  "src-shell",
  ...ALL_FEATURES,
  "src-auth-center",
];

const ALL_WORKERS = [
  "worker-lib",
  "worker-website",
  "worker-api",
  "worker-auth",
  "worker-content",
  "worker-dev-website",
  "worker-dev-api",
  "worker-dev-auth",
];

const boundaryFiles = [
  // Shared cross-runtime contracts & pure game engines
  { category: "shared", pattern: "shared/**", partialMatch: false },

  // Cloudflare Workers: 1 directory per deployment unit + shared lib + dev wrappers
  { category: "worker-lib", pattern: "workers/lib/**", partialMatch: false },
  { category: "worker-website", pattern: "workers/website/**", partialMatch: false },
  { category: "worker-api", pattern: "workers/api/**", partialMatch: false },
  { category: "worker-auth", pattern: "workers/auth/**", partialMatch: false },
  { category: "worker-content", pattern: "workers/content/**", partialMatch: false },
  { category: "worker-dev-website", pattern: "workers/dev/website.js", partialMatch: false },
  {
    category: "worker-dev-api",
    pattern: ["workers/dev/api.js", "workers/dev/comment-attachments.js"],
    partialMatch: false,
  },
  { category: "worker-dev-auth", pattern: "workers/dev/auth.js", partialMatch: false },

  // Frontend (src/) core platform base, pure UI, and self-contained business features
  { category: "src-root", pattern: ["src/main.js", "src/App.vue"], partialMatch: false },
  { category: "src-assets", pattern: "src/assets/**", partialMatch: false },
  { category: "src-router", pattern: "src/router/**", partialMatch: false },
  { category: "src-i18n", pattern: "src/i18n/**", partialMatch: false },
  { category: "core-constants", pattern: "src/core/constants/**", partialMatch: false },
  { category: "core-utils", pattern: "src/core/utils/**", partialMatch: false },
  { category: "core-api", pattern: "src/core/api/**", partialMatch: false },
  { category: "core-media", pattern: "src/core/media/**", partialMatch: false },
  { category: "core-stores", pattern: "src/core/stores/**", partialMatch: false },
  { category: "core-composables", pattern: "src/core/composables/**", partialMatch: false },
  { category: "src-ui", pattern: "src/ui/**", partialMatch: false },
  { category: "src-shell", pattern: "src/shell/**", partialMatch: false },

  ...ALL_FEATURES.map((category) => ({
    category,
    pattern: `src/features/${category.slice("feature-".length)}/**`,
    partialMatch: false,
  })),

  { category: "src-auth-center", pattern: "src/auth-center/**", partialMatch: false },
  { category: "scripts", pattern: "scripts/**", partialMatch: false },
];

const featureBaseTargets = [
  "src-assets",
  "src-i18n",
  "src-router",
  ...CORE_LAYERS,
  "src-ui",
  "shared",
];

const boundaryPolicies = [
  // shared/ is strictly the lowest layer
  {
    from: cat("shared"),
    allow: { to: cat("shared") },
    message: "shared/ 严禁反向依赖 src/、workers/ 或 scripts/（发现：{{ to.file.categories.[0] }}）",
  },

  // Workers isolation: each deployment unit only imports itself, workers/lib/, or shared/
  {
    from: cat("worker-lib"),
    allow: { to: cat(["worker-lib", "shared"]) },
    message: "workers/lib/ 只能依赖 workers/lib/ 或 shared/（发现：{{ to.file.categories.[0] }}）",
  },
  {
    from: cat("worker-website"),
    allow: { to: cat(["worker-website", "worker-lib", "shared"]) },
    message: "workers/website/ 严禁横向引用其他 Worker（发现：{{ to.file.categories.[0] }}）",
  },
  {
    from: cat("worker-api"),
    allow: { to: cat(["worker-api", "worker-lib", "shared"]) },
    message: "workers/api/ 严禁横向引用其他 Worker（发现：{{ to.file.categories.[0] }}）",
  },
  {
    from: cat("worker-auth"),
    allow: { to: cat(["worker-auth", "worker-lib", "shared"]) },
    message: "workers/auth/ 严禁横向引用其他 Worker（发现：{{ to.file.categories.[0] }}）",
  },
  {
    from: cat("worker-content"),
    allow: { to: cat(["worker-content", "worker-lib", "shared"]) },
    message: "workers/content/ 严禁横向引用其他 Worker（发现：{{ to.file.categories.[0] }}）",
  },
  {
    from: cat("worker-dev-website"),
    allow: { to: cat(["worker-dev-website", "worker-website", "worker-lib", "shared"]) },
    message: "workers/dev/website.js 只能依赖 workers/website/、workers/lib/ 或 shared/",
  },
  {
    from: cat("worker-dev-api"),
    allow: { to: cat(["worker-dev-api", "worker-api", "worker-lib", "shared"]) },
    message: "workers/dev/api.js 只能依赖 workers/api/、workers/lib/ 或 shared/",
  },
  {
    from: cat("worker-dev-auth"),
    allow: { to: cat(["worker-dev-auth", "worker-auth", "worker-lib", "shared"]) },
    message: "workers/dev/auth.js 只能依赖 workers/auth/、workers/lib/ 或 shared/",
  },

  // src/core/ strict boundaries: zero UI/feature leakage into pure platform base
  {
    from: cat("core-constants"),
    allow: { to: cat(["core-constants", "src-assets", "shared"]) },
    message: "src/core/constants/ 只能包含纯静态配置，严禁依赖工具、UI 或业务域",
  },
  {
    from: cat("core-utils"),
    allow: { to: cat(["core-utils", "core-constants", "src-assets", "src-i18n", "shared"]) },
    message: "src/core/utils/ 严禁依赖 UI、Store、API、Composable 或业务域",
  },
  {
    from: cat("core-api"),
    allow: { to: cat(["core-api", "core-utils", "core-constants", "src-router", "shared"]) },
    message: "src/core/api/ 严禁反向依赖 Store、Composable、UI 或业务域",
  },
  {
    from: cat("core-media"),
    allow: { to: cat(["core-media", "core-api", "core-utils", "core-constants", "shared"]) },
    message: "src/core/media/ 严禁依赖 Store、Composable、UI 或业务域",
  },
  {
    from: cat("core-stores"),
    allow: {
      to: cat(["core-stores", "core-api", "core-media", "core-composables", "core-utils", "core-constants", "src-i18n", "src-router", "shared"]),
    },
    message: "src/core/stores/ 严禁依赖 UI 组件或业务域",
  },
  {
    from: cat("core-composables"),
    allow: {
      to: cat([
        "core-composables",
        "core-stores",
        "core-api",
        "core-media",
        "core-utils",
        "core-constants",
        "src-ui",
        "src-i18n",
        "src-router",
        "src-assets",
        "shared",
      ]),
    },
    message: "src/core/composables/ 严禁反向依赖具体业务域",
  },

  // src/ui/: domain-agnostic UI library; never depends on business features
  {
    from: cat("src-ui"),
    allow: { to: cat(["src-ui", ...CORE_LAYERS, "src-i18n", "src-router", "src-assets", "shared"]) },
    message: "src/ui/ 通用组件库严禁依赖业务域 features/（发现：{{ to.file.categories.[0] }}）",
  },

  // Self-contained business features with explicit DAG dependencies
  ...Object.entries(FEATURE_ALLOWED_DEPS).map(([feature, deps]) => ({
    from: cat(feature),
    allow: { to: cat([feature, ...featureBaseTargets, ...deps]) },
    message: `业务域 ${feature} 禁止未声明的跨业务域依赖（发现：{{ to.file.categories.[0] }}）`,
  })),
  {
    from: cat("feature-playground"),
    allow: { to: cat([...featureBaseTargets, ...ALL_FEATURES]) },
    message: "src/features/playground/ 严禁依赖 workers/ 或 scripts/",
  },

  // Top-level app chrome mounted only by App.vue; features must never import src/shell/
  {
    from: cat("src-shell"),
    allow: { to: cat(["src-shell", ...featureBaseTargets, ...ALL_FEATURES]) },
    message: "src/shell/ 严禁依赖 workers/ 或 scripts/",
  },

  // Auth Center SPA: independent from main-site features (except shared auth primitives), shell & router
  {
    from: cat("src-auth-center"),
    allow: { to: cat(["src-auth-center", "feature-auth", "src-ui", ...CORE_LAYERS, "src-i18n", "src-assets", "shared"]) },
    message: "src/auth-center/ 严禁依赖主站非 auth 业务域、shell/ 或 router/",
  },

  // App shell, router, i18n, assets
  {
    from: cat(["src-root", "src-router", "src-i18n", "src-assets"]),
    allow: { to: cat([...ALL_SRC, "shared"]) },
    message: "src/ 严禁依赖 workers/ 或 scripts/",
  },

  // Engineering scripts
  {
    from: cat("scripts"),
    allow: { to: cat(["scripts", "shared", ...ALL_WORKERS, ...ALL_SRC]) },
  },
];

const sharedSettings = {
  "project-structure/folder-structure-config-path": "projectStructure.json",
  "project-structure/cache-location": ".tmp",
  "boundaries/files": boundaryFiles,
  "boundaries/include": ["src/**", "workers/**", "shared/**", "scripts/**"],
  "import/resolver": {
    [tsResolverPath]: {
      project: "./jsconfig.json",
      alwaysTryTypes: false,
      extensions: [".js", ".mjs", ".cjs", ".vue", ".json"],
    },
    node: {
      extensions: [".js", ".mjs", ".cjs", ".vue", ".json"],
    },
  },
};

export default [
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      ".output/**",
      ".tmp/**",
      ".wrangler/**",
      ".venv/**",
      ".git/**",
      ".agents/**",
    ],
  },

  // 1. JS / MJS / CJS files: ideal folder structure + strict module boundaries (zero formatting rules)
  {
    files: ["src/**/*.{js,mjs,cjs}", "workers/**/*.{js,mjs,cjs}", "shared/**/*.{js,mjs,cjs}", "scripts/**/*.{js,mjs,cjs}"],
    // Machine-generated data bundles (lexicon/license/ssg) contain no imports; structure checked by block 3.
    ignores: ["**/*.generated.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
    },
    plugins: {
      "project-structure": projectStructurePlugin,
      boundaries,
    },
    settings: sharedSettings,
    rules: {
      "project-structure/folder-structure": "error",
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: boundaryPolicies,
        },
      ],
    },
  },

  // 2. Vue SFC files: ideal folder structure + strict module boundaries via vue-eslint-parser
  {
    files: ["src/**/*.vue"],
    languageOptions: {
      parser: vueParser,
      ecmaVersion: "latest",
      sourceType: "module",
    },
    plugins: {
      "project-structure": projectStructurePlugin,
      boundaries,
    },
    settings: sharedSettings,
    rules: {
      "project-structure/folder-structure": "error",
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: boundaryPolicies,
        },
      ],
    },
  },

  // 3. Non-JS / Non-Vue files and *.generated.js bundles: ideal folder structure & naming whitelist
  {
    files: [
      "src/**/*.*",
      "src/**/.*",
      "workers/**/*.*",
      "workers/**/.*",
      "shared/**/*.*",
      "shared/**/.*",
      "scripts/**/*.*",
      "scripts/**/.*",
    ],
    ignores: ["**/*.{js,mjs,cjs,vue}", "!**/*.generated.js"],
    languageOptions: {
      parser: projectStructureParser,
    },
    plugins: {
      "project-structure": projectStructurePlugin,
    },
    settings: {
      "project-structure/folder-structure-config-path": "projectStructure.json",
      "project-structure/cache-location": ".tmp",
    },
    rules: {
      "project-structure/folder-structure": "error",
    },
  },
];
