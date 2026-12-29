import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderDOMHead } from "@unhead/vue/client";
import { renderToString } from "vue/server-renderer";
import { buildEvent, observeBuild } from "../lib/build-report.mjs";
import { run } from "../lib/commands.mjs";
import {
  createRemixIconRule,
  loadRemixIconCatalog,
} from "../lib/remixicon-svg.mjs";
import {
  ARTICLE_LOCALES,
  getArticleRedirects,
  resolveArticleVersion,
} from "../../src/features/blog/utils/article-versions.js";
import { sortArticleNavigation } from "../../src/features/blog/utils/article-navigation.js";
import { getRelatedArticles } from "../../src/features/blog/utils/related-articles.js";
import { createArticleWikiLinkResolver } from "../../src/features/blog/utils/article-wiki-links.js";
import { wikiLinkDependencies } from "../../src/features/markdown/plugins/markdown-it-wikilink.js";

const scriptFile = fileURLToPath(import.meta.url);
const compiler = resolve(".tmp/site-renderer");
const output = resolve("dist");
const stateDir = resolve(".tmp/site-data");
const manifestFile = resolve(compiler, "pages.json");
const full = process.argv.includes("--full");
const dryRun = process.argv.includes("--dry-run");
const compileClient = process.argv.includes("--compile-client");
const compileSsr = process.argv.includes("--compile-ssr");
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const writeJson = (file, data) => writeFile(file, JSON.stringify(data));
const hash = (value) =>
  createHash("sha256")
    .update(
      JSON.stringify(value, (key, entry) =>
        key === "contentHash" ? undefined : entry,
      ),
    )
    .digest("hex");

if (compileClient || compileSsr) {
  const [{ build, mergeConfig }, { default: config }] = await Promise.all([
    import("vite"),
    import("../../vite.config.js"),
  ]);
  const compile = (baseConfig, options) =>
    build(
      mergeConfig(baseConfig, {
        configFile: false,
        mode: "production",
        ...options,
      }),
    );

  if (compileClient) {
    await compile(config, {
      build: { manifest: true, ssrManifest: true, emptyOutDir: true },
    });
    await mkdir(compiler, { recursive: true });
    await copyFile(
      resolve(output, "index.html"),
      resolve(compiler, "template.html"),
    );
    await copyFile(
      resolve(output, ".vite/ssr-manifest.json"),
      resolve(compiler, "assets.json"),
    );
    await copyFile(
      resolve(output, ".vite/manifest.json"),
      resolve(compiler, "manifest.json"),
    );
  } else {
    process.env.VITE_SSG = "true";
    const { manualChunks: _ignored, ...ssrOutput } =
      config.build?.rollupOptions?.output || {};
    const ssrBaseConfig = {
      ...config,
      build: {
        ...config.build,
        rollupOptions: {
          ...config.build?.rollupOptions,
          output: ssrOutput,
        },
      },
    };
    await compile(ssrBaseConfig, {
      build: {
        ssr: "src/main.js",
        outDir: resolve(compiler, "server"),
        emptyOutDir: true,
        copyPublicDir: false,
        minify: false,
        cssCodeSplit: false,
        rollupOptions: { output: { entryFileNames: "main.mjs" } },
      },
      ssr: { noExternal: ["vite-ssg"] },
    });
  }
  process.exit(0);
}

if (full) {
  // Isolate Vite client and SSR builds in child processes so V8 reclaims
  // their module/AST heaps before prerendering all static routes.
  await observeBuild(
    "vite",
    "compile client bundle",
    () => run(["node", scriptFile, "--compile-client"]),
    {},
    { mode: "passthrough" },
  );
  await observeBuild(
    "vite",
    "compile SSR bundle",
    () =>
      run(["node", scriptFile, "--compile-ssr"], {
        env: { ...process.env, VITE_SSG: "true" },
      }),
    {},
    { mode: "passthrough" },
  );
} else {
  buildEvent("vite", "client and SSR bundles", "skip", {
    reason: "incremental build uses snapshot bundles",
  });
}

const snapshot = (await import("../../src/router/ssg-data.generated.js"))
  .default;
// Both the rendered page and this static fallback use the same Markdown snapshot.
if (!dryRun)
  await writeFile(
    resolve(output, "changelog.json"),
    `${JSON.stringify(snapshot.changelog, null, 2)}\n`,
  );
const articles = (
  await import("../../src/router/article-metadata.generated.js")
).default;
const images = await readJson(
  "src/core/media/image-manifests.generated.json",
);
await mkdir(stateDir, { recursive: true });
const articlesSerialized = JSON.stringify(articles);
const imagesSerialized = JSON.stringify(images);
const articlesFile = `articles-${createHash("sha256").update(articlesSerialized).digest("hex").slice(0, 8)}.json`;
const imagesFile = `images-${createHash("sha256").update(imagesSerialized).digest("hex").slice(0, 8)}.json`;
const siteData = { articles: articlesFile, images: imagesFile };

await Promise.all([
  writeJson(resolve(stateDir, "snapshot.json"), snapshot),
  writeFile(resolve(stateDir, "articles.json"), articlesSerialized),
  writeFile(resolve(stateDir, "images.json"), imagesSerialized),
]);
process.env.SSG_DATA_DIR = stateDir;

const {
  createApp,
  includedRoutes,
  novelSsgRoutes,
  trackImageReads,
  stopTrackingImageReads,
  imageDependency,
  normalizeArticleDate,
} = await observeBuild(
  "ssg",
  "load SSR bundle",
  () => import(pathToFileURL(resolve(compiler, "server/main.mjs")).href),
  {},
  { mode: "silent" },
);
const { app, routes } = await observeBuild(
  "ssg",
  "load application routes",
  () => createApp("/novel"),
  {},
  { mode: "silent" },
);
const previous = full ? {} : await readJson(manifestFile);
const entries = new Map(snapshot.articles.map((entry) => [entry.path, entry]));
const list = articles.filter(
  (entry) =>
    !entry.legacy &&
    (!entry.article.lang ||
      entry.article.lang === (entry.article.sourceLocale || "zh-CN")),
);
const listHash = hash(list);
const articleRedirects = getArticleRedirects(list.map(({ article }) => article));
const resolveArticleWikiLink = createArticleWikiLinkResolver(
  list.map(({ article }) => article),
);
const homeArticles = list
  .filter(({ article }) => article.public !== false)
  .map((entry) => {
    const { article } = entry;
    const date = normalizeArticleDate(article.date);
    const timestamp = new Date(article.date).getTime();
    return {
      entry,
      article,
      publishedTime: Number.isFinite(timestamp)
        ? timestamp
        : Date.parse(date) || 0,
    };
  })
  .sort((left, right) => right.publishedTime - left.publishedTime)
  .slice(0, 4);
const homeArticleEntries = homeArticles.map(({ entry }) => entry);
const homeBlogHash = hash(
  homeArticles.map(({ article, publishedTime }) => [
    publishedTime,
    ARTICLE_LOCALES.map((locale) => {
      const { routePath, title, summary, banner, date, tags, length, lang } =
        resolveArticleVersion(article, locale);
      return { routePath, title, summary, banner, date, tags, length, lang };
    }),
  ]),
);
// The converter's guide only depends on the available routes for its linked article.
const guideId = "2026-09-25";
const guideEntry = list.find(({ id }) => id === guideId) || null;
const guide = guideEntry?.article || { id: guideId };
const guideRoutes = ARTICLE_LOCALES.map(
  (locale) => resolveArticleVersion(guide, locale).routePath,
);
const chronological = sortArticleNavigation(
  list.map(({ article }) => article),
  normalizeArticleDate,
);
const neighbors = new Map(
  chronological.map(({ id }, index) => [
    id,
    [chronological[index - 1], chronological[index + 1]].map(
      (article) =>
        article &&
        ARTICLE_LOCALES.map((locale) => {
          const { routePath, title, date } = resolveArticleVersion(
            article,
            locale,
          );
          return { routePath, title, date };
        }),
    ),
  ]),
);
const novelsHash = hash(snapshot.novelChapters);
const novelRoutes = new Map(
  (await novelSsgRoutes(app, snapshot.novelChapters)).map(
    ({ path, chapter }) => [path, chapter],
  ),
);
const paths = [
  ...new Set([
    ...(await includedRoutes(routes.map(({ path }) => path))).filter(
      (path) => !articleRedirects.has(path),
    ),
    ...novelRoutes.keys(),
    "/404",
  ]),
];
// These pages depend on half-width punctuation for their first line breaks.
// Deliver the existing small fonts with HTML to avoid a late punctuation reflow.
const inlineFontRoutes = new Set(["/novel", "/kaiming", ...entries.keys()]);
const kaimingDirectory = resolve(
  process.env.CONTENT_BUILD_DIR || ".output/content-build",
  "kaiming",
);
let openingFontStyles = await readFile(
  resolve(kaimingDirectory, "index.css"),
  "utf8",
);
for (const name of ["Sans-VF.woff2", "Serif-VF.woff2"]) {
  const font = await readFile(resolve(kaimingDirectory, name));
  openingFontStyles = openingFontStyles.replaceAll(
    `https://raw.komori.cc/kaiming/${name}`,
    `data:font/woff2;base64,${font.toString("base64")}`,
  );
}
const openingFontHash = hash(openingFontStyles);
const cssFiles = await readdir(resolve(output, "css")).catch(() => []);
const coreFontsFile = cssFiles.find((name) =>
  /^core-fonts-[^.]+\.css$/u.test(name),
);
const coreFontsCss = coreFontsFile ? `/css/${coreFontsFile}` : "";
const sinhalaConverterFile = cssFiles.find((name) =>
  /^sinhala-converter-[^.]+\.css$/u.test(name),
);
const sinhalaConverterCss = sinhalaConverterFile
  ? `/css/${sinhalaConverterFile}`
  : "";
const SINHALA_CONVERTER_FONT_CLASS_RE =
  /\bfont-(?:abhaya|gemunu|stix|maname)(?:-legacy)?\b/u;
const pages = Object.fromEntries(
  paths.map((route) => {
    if (
      route !== "/" &&
      (!route.startsWith("/") ||
        route.includes("\\") ||
        route
          .split("/")
          .some(
            (part, index) =>
              index > 0 && (!part || part === "." || part === ".."),
          ))
    )
      throw new Error(`Unsafe route: ${route}`);
    const blogList = route === "/blog" || route.startsWith("/blog/page/");
    const article = entries.get(route);
    const chapter = novelRoutes.get(route);
    const home = route === "/" || route === "/home";
    return [
      route,
      {
        input: hash([
          siteData,
          coreFontsCss,
          sinhalaConverterCss,
          article,
          article && neighbors.get(article.id),
          article &&
            wikiLinkDependencies(article.content, resolveArticleWikiLink),
          article &&
            getRelatedArticles(
              article.article,
              list.map(({ article }) => article),
              article.content,
            ),
          blogList && listHash,
          home && homeBlogHash,
          route === "/tools/sinhala-font-converter" && guideRoutes,
          (route === "/novel" || home) && novelsHash,
          chapter,
          route === "/changelog" && snapshot.changelog,
          inlineFontRoutes.has(route) && openingFontHash,
        ]),
        images: previous[route]?.images || [],
      },
    ];
  }),
);
const imageHash = (sources) => hash(sources.map(imageDependency));
const changed = paths.filter(
  (route) =>
    previous[route]?.input !== pages[route].input ||
    previous[route]?.imageHash !== imageHash(pages[route].images),
);
for (const route of paths)
  pages[route].imageHash = imageHash(pages[route].images);
const removed = Object.keys(previous).filter(
  (route) => !Object.hasOwn(pages, route),
);
const report = {
  totalPages: paths.length,
  regeneratedPages: changed.length,
  reusedPages: paths.length - changed.length,
  removedPages: removed.length,
  ...(dryRun ? { routes: changed, removed } : {}),
};
buildEvent("ssg", "page invalidation", "summary", {
  totalPages: paths.length,
  regenerate: changed.length,
  reuse: paths.length - changed.length,
  remove: removed.length,
});
if (process.env.SSG_RENDER_REPORT)
  await writeJson(process.env.SSG_RENDER_REPORT, report);

function appendAsyncStylesheet(document, href, extraAttrs = {}) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.media = "print";
  link.setAttribute("onload", "this.onload=null;this.media='all'");
  link.setAttribute("data-async-style", "");
  for (const [key, value] of Object.entries(extraAttrs)) {
    link.setAttribute(key, value);
  }
  document.head.append(link);

  const noscript = document.createElement("noscript");
  const fallback = document.createElement("link");
  fallback.rel = "stylesheet";
  fallback.href = href;
  noscript.append(fallback);
  document.head.append(noscript);
}

if (!dryRun) {
  let JSDOM;
  if (changed.length) {
    const require = createRequire(import.meta.url);
    const ssgRequire = createRequire(require.resolve("vite-ssg/node"));
    ({ JSDOM } = await observeBuild(
      "ssg",
      "load rendering dependencies",
      () => import(pathToFileURL(ssgRequire.resolve("jsdom")).href),
      {},
      { mode: "silent" },
    ));
  }
  const template = await readFile(resolve(compiler, "template.html"), "utf8");
  const assets = await readJson(resolve(compiler, "assets.json"));
  const clientManifest = await readJson(resolve(compiler, "manifest.json"));
  const manifestByFile = new Map(
    Object.values(clientManifest)
      .filter((entry) => entry?.file)
      .map((entry) => [`/${entry.file}`, entry]),
  );
  const collectTransitiveCss = (resources) => {
    const visited = new Set();
    const walkEntry = (entry) => {
      if (!entry || visited.has(entry)) return;
      visited.add(entry);
      for (const cssFile of entry.css || []) {
        resources.add(`/${cssFile}`);
      }
      for (const importedKey of entry.imports || []) {
        walkEntry(clientManifest[importedKey]);
      }
    };
    for (const href of [...resources]) {
      if (href.endsWith(".js")) {
        walkEntry(manifestByFile.get(href));
      }
    }
  };
  const remixIconCatalog = loadRemixIconCatalog();
  const cssIconsByHref = new Map();
  await Promise.all(
    cssFiles
      .filter((name) => name.endsWith(".css"))
      .map(async (name) => {
        const source = await readFile(resolve(output, "css", name), "utf8");
        const icons = new Set();
        for (const match of source.matchAll(
          /\.(ri-[a-z0-9-]+)\s*\{[^}]*--ri-svg:/g,
        )) {
          icons.add(match[1]);
        }
        if (icons.size) cssIconsByHref.set(`/css/${name}`, icons);
      }),
  );
  const fileFor = (route) => {
    const segments = route.slice(1).split("/").map(decodeURIComponent);
    if (
      segments.some((segment) =>
        /[<>:"/\\|?*\u0000-\u001f]|[. ]$/u.test(segment),
      )
    )
      throw new Error(`Unsafe output route: ${route}`);
    return resolve(
      output,
      route === "/" ? "index.html" : `${segments.join("/")}.html`,
    );
  };
  for (const route of removed) {
    const file = fileFor(route);
    if (!file.startsWith(output + (process.platform === "win32" ? "\\" : "/")))
      throw new Error("Unsafe removed route");
    await rm(file);
  }
  await observeBuild(
    "ssg",
    "render pages and write HTML",
    async (update) => {
      let completed = 0;
      let writeMs = 0;
      for (const route of changed) {
        const imageReads = trackImageReads();
        const { app, router, head, initialState, triggerOnSSRAppRendered } =
          await createApp(route);
        if (novelRoutes.has(route) && initialState.pageData)
          throw new Error(
            `Unexpected hydration payload for novel chapter: ${route}`,
          );
        const context = {};
        const html = await renderToString(app, context);
        const unhandledTeleports = Object.entries(context.teleports || {})
          .filter(
            ([target, content]) =>
              target === "body" ||
              content.replaceAll(
                "<!--teleport start anchor--><!--teleport anchor-->",
                "",
              ).length > 0,
          )
          .map(([target]) => target);
        if (unhandledTeleports.length) {
          throw new Error(
            `Unhandled SSR teleport targets on ${route}: ${unhandledTeleports.join(", ")}`,
          );
        }
        await triggerOnSSRAppRendered();
        stopTrackingImageReads();
        const sortedReads = [...imageReads].sort();
        pages[route].images = sortedReads;
        pages[route].imageHash = imageHash(pages[route].images);

        const pageImages = [];
        const seenOriginals = new Set();
        for (const src of sortedReads) {
          const entry = imageDependency(src);
          if (entry && !seenOriginals.has(entry.original)) {
            seenOriginals.add(entry.original);
            pageImages.push(entry);
          }
        }
        initialState.ssgRoute = route;
        initialState.siteData = siteData;
        if (pageImages.length) initialState.pageImages = pageImages;
        if (route === "/" || route === "/home") {
          initialState.pageArticles = homeArticleEntries;
        } else if (route === "/tools/sinhala-font-converter" && guideEntry) {
          initialState.pageArticles = [guideEntry];
        }

        const state = JSON.stringify(JSON.stringify(initialState)).replace(
          /[<\u2028\u2029]/gu,
          (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
        );
        const dom = new JSDOM(
          template.replace(
            /(<body\b[^>]*\bid="app"[^>]*)(><\/body>)/u,
            (_, body) =>
              `${body} data-server-rendered="true">${html}<script>window.__INITIAL_STATE__=${state}</script></body>`,
          ),
        );
        try {
          const { document } = dom.window;
          if (!document.querySelector("[data-server-rendered]"))
            throw new Error("Missing SSG container");

          const resources = new Set(
            [...(context.modules || [])].flatMap(
              (module) => assets[module] || [],
            ),
          );
          // 递归补充共享静态依赖分包的 CSS（例如 markdown.css 所在的 sanitize-html-*.css）
          collectTransitiveCss(resources);
          // Preload the current route's zh-CN locale chunks in parallel with index JS.
          const localeGroups =
            router?.currentRoute?.value?.meta?.localeGroups || [];
          for (const group of localeGroups) {
            if (group === "common") continue;
            const localeAssets =
              assets[`src/i18n/messages/zh-CN/${group}.json`] || [];
            for (const href of localeAssets) {
              if (href.endsWith(".js")) resources.add(href);
            }
          }

          for (const href of resources) {
            if (!/\.(js|css)$/u.test(href)) continue;
            if (coreFontsCss && href === coreFontsCss) continue;
            if (
              [...document.head.querySelectorAll("link")].some(
                (link) => link.getAttribute("href") === href,
              )
            )
              continue;
            const link = document.createElement("link");
            link.rel = href.endsWith(".js") ? "modulepreload" : "stylesheet";
            if (link.rel === "modulepreload") link.crossOrigin = "";
            link.href = href;
            document.head.append(link);
          }

          if (/^\/blog(?:\/|$)/.test(route)) {
            const preload = document.createElement("link");
            preload.rel = "preload";
            preload.setAttribute("as", "fetch");
            preload.crossOrigin = "";
            preload.href = `/site-data/${articlesFile}`;
            document.head.append(preload);
          }

          if (
            sinhalaConverterCss &&
            SINHALA_CONVERTER_FONT_CLASS_RE.test(html) &&
            ![...document.head.querySelectorAll("link")].some(
              (link) => link.getAttribute("href") === sinhalaConverterCss,
            )
          ) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = sinhalaConverterCss;
            document.head.append(link);
          }

          // Guarantee zero missing/flashing icons even for raw HTML icons inside Markdown.
          if (html.includes("ri-")) {
            const coveredIcons = new Set();
            for (const link of document.head.querySelectorAll(
              'link[rel="stylesheet"]',
            )) {
              const href = link.getAttribute("href");
              const icons = href ? cssIconsByHref.get(href) : null;
              if (icons) icons.forEach((icon) => coveredIcons.add(icon));
            }
            const extraRules = [];
            const seenExtra = new Set();
            for (const match of html.matchAll(/\bri-[a-z0-9-]+\b/g)) {
              const name = match[0];
              if (
                !remixIconCatalog.has(name) ||
                coveredIcons.has(name) ||
                seenExtra.has(name)
              ) {
                continue;
              }
              seenExtra.add(name);
              extraRules.push(createRemixIconRule(name, remixIconCatalog));
            }
            if (extraRules.length) {
              const style = document.createElement("style");
              style.setAttribute("data-page-icons", "");
              style.textContent = extraRules.join("\n");
              document.head.append(style);
            }
          }

          if (coreFontsCss) {
            appendAsyncStylesheet(document, coreFontsCss, {
              "data-core-fonts": "",
            });
          }

          await renderDOMHead(head, { document });
          document.querySelector("link[data-kaiming]")?.remove();
          if (inlineFontRoutes.has(route)) {
            const style = document.createElement("style");
            style.id = "opening-punctuation-fonts";
            style.textContent = openingFontStyles;
            document.head.append(style);
          } else {
            appendAsyncStylesheet(document, "/content/kaiming/index.css");
          }

          const writeStarted = performance.now();
          const file = fileFor(route);
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, dom.serialize());
          writeMs += performance.now() - writeStarted;
        } finally {
          dom.window.close();
        }
        update({ completed: ++completed, writeMs: Math.round(writeMs) });
      }
    },
    { completed: 0, total: changed.length, reused: paths.length - changed.length },
    { mode: "milestone" },
  );
  const publicData = resolve(output, "site-data");
  await mkdir(publicData, { recursive: true });
  // Prune stale hashed site-data files from previous incremental builds.
  const existingDataFiles = await readdir(publicData);
  await Promise.all(
    existingDataFiles
      .filter(
        (name) =>
          (/^(?:articles|images)-[a-f0-9]{8}\.json$/i.test(name) &&
            name !== articlesFile &&
            name !== imagesFile),
      )
      .map((name) => rm(resolve(publicData, name), { force: true })),
  );
  await Promise.all([
    copyFile(
      resolve(stateDir, "articles.json"),
      resolve(publicData, "articles.json"),
    ),
    copyFile(
      resolve(stateDir, "images.json"),
      resolve(publicData, "images.json"),
    ),
    copyFile(
      resolve(stateDir, "articles.json"),
      resolve(publicData, articlesFile),
    ),
    copyFile(
      resolve(stateDir, "images.json"),
      resolve(publicData, imagesFile),
    ),
  ]);
  const staticRedirects = await readFile("public/_redirects", "utf8").catch(
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return "";
    },
  );
  // The date URL must keep resolving after future slug changes.
  const redirectRules = [...articleRedirects].flatMap(([from, to]) =>
    [from, `${from}/`, `${from}.html`].map((path) => `${path} ${to} 302`),
  );
  const redirectFile = resolve(output, "_redirects");
  const redirectLines = [staticRedirects.trimEnd(), ...redirectRules].filter(
    Boolean,
  );
  if (redirectLines.length) {
    await writeFile(redirectFile, `${redirectLines.join("\n")}\n`);
  } else {
    await rm(redirectFile, { force: true });
  }
  await writeJson(manifestFile, pages);
}
