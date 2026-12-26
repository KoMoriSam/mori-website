import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";
import { build, createServer } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { createRenderer, createSSRApp, h, nextTick, reactive, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  createMemoryHistory,
  createRouter,
  RouterView,
  routeLocationKey,
  useRoute,
} from "vue-router";
import {
  createWoff2FontStyles,
  listFogportArt,
  validateSourceRemixIcons,
} from "../build/static-assets.mjs";
import {
  createFullRemixIconSvgStyles,
  createRemixIconBaseStyles,
  loadRemixIconCatalog,
} from "../lib/remixicon-svg.mjs";
import { remixiconSvgPlugin } from "../lib/vite-remixicon-svg.mjs";
import { getSeasonalLogoVariant } from "../../src/core/utils/layout/seasonal-logo.js";
import {
  createArticleMetadata,
  createPageData,
  installPageData,
  restorePageData,
} from "../../src/core/utils/ssg-page-data.js";

const require = createRequire(import.meta.url);
const tempRoot = path.resolve(".tmp");
await mkdir(tempRoot, { recursive: true });
const fixture = await mkdtemp(path.join(tempRoot, "site-perf-"));
try {
  assert.deepEqual(await listFogportArt(path.join(fixture, "missing")), []);
  assert.deepEqual(await listFogportArt(fixture), []);
  for (const file of [
    "map.png",
    "map.svg",
    "map.webp",
    "card-back.avif",
    "note.txt",
  ]) {
    await writeFile(path.join(fixture, file), "fixture");
  }
  await mkdir(path.join(fixture, "district-01.png"));
  const files = await listFogportArt(fixture);
  assert.deepEqual(files, ["card-back.avif", "map.png", "map.svg", "map.webp"]);
  const artSource = (
    await readFile("src/features/games/fogport/utils/art-assets.js", "utf8")
  ).replace(
    /import artFiles[^\n]+;/,
    `const artFiles = ${JSON.stringify(files)};`,
  );
  assert.ok(!artSource.includes("import.meta.glob"));
  const art = await import(
    `data:text/javascript;base64,${Buffer.from(artSource).toString("base64")}`
  );
  assert.deepEqual(
    art.artCandidates("map"),
    ["svg", "webp", "png"].map(
      (ext) => `/assets/images/games/fogport/map.${ext}`,
    ),
  );
  assert.deepEqual(art.artCandidates("district-01"), []);
  assert.deepEqual(art.artCandidates("../map"), []);
  assert.deepEqual(art.artCandidates("card-back"), [
    "/assets/images/games/fogport/card-back.avif",
  ]);

  const catalog = loadRemixIconCatalog();
  assert.ok(catalog.size > 3000, "Official Remix Icon SVG catalog loaded");
  const { used: usedIcons, invalid: invalidIcons } =
    await validateSourceRemixIcons();
  assert.deepEqual(
    invalidIcons,
    [],
    `Invalid Remix Icon class names found: ${JSON.stringify(invalidIcons)}`,
  );
  for (const required of [
    "ri-home-9-line",
    "ri-home-9-fill",
    "ri-book-3-line",
    "ri-book-3-fill",
    "ri-thumb-up-fill",
    "ri-thumb-down-fill",
    "ri-github-fill",
  ]) {
    assert.ok(
      usedIcons.has(required),
      `Dynamic/prefix Remix Icon "${required}" must be expanded by scanner`,
    );
  }

  const generatedBase = createRemixIconBaseStyles();
  const generatedFull = createFullRemixIconSvgStyles(catalog);
  assert.ok(!/@font-face/i.test(generatedBase), "Base Remix Icon CSS uses SVG mask, not @font-face");
  assert.ok(!/@font-face/i.test(generatedFull), "Full Remix Icon CSS uses SVG mask, not @font-face");
  assert.ok(!/remixicon\.woff2/i.test(generatedBase) && !/remixicon\.woff2/i.test(generatedFull));
  assert.ok(generatedBase.includes("Copyright RemixIcon.com"));
  assert.ok(generatedBase.includes("--ri-svg"));
  assert.ok(
    !/\[class\^="ri-"\],\s*\[class\*=" ri-"\]\s*\{[^}]*line-height:\s*1/.test(
      generatedBase,
    ),
    "Remix Icon host must inherit line-height so flex items-start aligns icons to the first line of text",
  );
  assert.match(
    generatedBase,
    /\[class\^="ri-"\],\s*\[class\*=" ri-"\]\s*\{[^}]*vertical-align:\s*middle;/,
    "Remix Icon host must use vertical-align: middle so non-flex inline or line-height: 1 icons never pin to the top of the line box",
  );
  assert.match(
    generatedBase,
    /\[class\^="ri-"\]::before,\s*\[class\*=" ri-"\]::before\s*\{[^}]*display:\s*block;[^}]*height:\s*max\(1em,\s*1lh\);[^}]*margin-inline:\s*auto;[^}]*mask:[^;]*center\s*\/\s*1em\s+1em;/,
    "Remix Icon ::before must center a 1em x 1em SVG mask inside max(1em, 1lh) so both flex items-start and items-center stay optically aligned",
  );
  assert.ok(generatedFull.includes('.ri-home-9-fill { --ri-svg:url("data:image/svg+xml,'));
  assert.equal(
    await readFile("src/assets/font/remixicon.generated.css", "utf8"),
    generatedBase,
  );
  assert.equal(
    await readFile("src/assets/font/remixicon-full.generated.css", "utf8"),
    generatedFull,
  );

  // Exercise Vite per-module SVG mask plugin + Tailwind CSS together.
  const bundleEntry = path.join(fixture, "entry.js");
  await writeFile(
    bundleEntry,
    `import ${JSON.stringify(path.resolve("src/assets/main.css"))};\nimport { NAV_LINKS } from ${JSON.stringify(path.resolve("src/core/constants/navigation.js"))};\nexport { NAV_LINKS };\n`,
  );
  const bundle = await build({
    configFile: false,
    publicDir: false,
    plugins: [remixiconSvgPlugin(), tailwindcss()],
    logLevel: "error",
    build: { write: false, rollupOptions: { input: bundleEntry } },
  });
  assert.ok(
    !bundle.output.some(
      (file) =>
        file.type === "asset" &&
        /remixicon-.*\.(?:eot|ttf|woff2?|svg)$/.test(file.fileName),
    ),
    "Zero Remix Icon font files are emitted in SVG mask mode",
  );
  const bundledCss = bundle.output
    .filter((file) => file.type === "asset" && file.fileName.endsWith(".css"))
    .map((file) => String(file.source))
    .join("\n");
  assert.ok(!/@font-face\{[^}]*remixicon/i.test(bundledCss));
  for (const icon of ["ri-home-9-line", "ri-home-9-fill", "ri-book-3-line", "ri-book-3-fill"]) {
    assert.match(
      bundledCss,
      new RegExp(`\\.${icon}\\s*\\{[^}]*--ri-svg:\\s*url\\(["']?data:image/svg\\+xml,`),
      `Bundled CSS includes SVG mask rule for ${icon}`,
    );
  }
  // Verify DaisyUI 5 base modules, themes, and key component rules survive bundling.
  for (const needle of [
    "--root-bg",
    "--page-scroll-lock",
    "data-theme=lemonade",
    "data-theme=forest",
    "data-theme=corporate",
    "data-theme=dim",
    ".dock{",
    ".max-lg\\:dock{",
    ".dock-sm{",
    ".dock-active:after{",
    ".fab{",
    ".modal{",
    ".drawer{",
    ".tabs{",
    ".btn{",
    ".card{",
    ".badge{",
    ".alert{",
    ".toast{",
    ".tooltip{",
    ".input{",
    ".select{",
  ]) {
    assert.ok(
      bundledCss.includes(needle),
      `Bundled main CSS missing expected DaisyUI rule/token: ${needle}`,
    );
  }

  assert.match(
    bundledCss,
    /\[data-tooltip-trigger\]:is\(\.btn,\.tab,\.badge,\.label,\.kbd\)\{display:inline-flex\}/,
    "Bundled main CSS must preserve inline-flex on DaisyUI flex components used directly as Tooltip triggers",
  );

  const server = await createServer({
    configFile: false,
    publicDir: false,
    plugins: [remixiconSvgPlugin(), tailwindcss()],
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: "error",
    server: { middlewareMode: true, hmr: false },
  });
  const httpServer = createHttpServer(server.middlewares);
  try {
    await new Promise((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${httpServer.address().port}`;
    const cssResponse = await fetch(`${origin}/src/assets/main.css?direct`);
    assert.equal(cssResponse.status, 200);
    const devCss = await cssResponse.text();
    assert.ok(devCss.includes("--ri-svg"), "Development CSS includes SVG mask base rules");
    assert.ok(!/remixicon\.woff2/i.test(devCss), "Development CSS does not load remixicon.woff2");

    const navTransformed = await server.transformRequest("/src/core/constants/navigation.js");
    const devVirtualMatch = navTransformed?.code.match(
      /virtual:remixicon-dev\/[a-f0-9]+\.css/,
    );
    assert.ok(
      devVirtualMatch,
      "Dev transform injects virtual SVG CSS import for prefix-expanded icons",
    );
    const iconTransformed = await server.transformRequest(devVirtualMatch[0]);
    assert.ok(
      iconTransformed?.code.includes("ri-home-9-fill") &&
        iconTransformed?.code.includes("data:image/svg+xml"),
      "Virtual Remix Icon CSS resolves to inline SVG data URI in dev",
    );
  } finally {
    await server.close();
    if (httpServer.listening)
      await new Promise((resolve, reject) =>
        httpServer.close((error) => (error ? reject(error) : resolve())),
      );
  }

  const packageName = "@fontsource/zhi-mang-xing";
  const fontSource = await readFile(
    require.resolve(`${packageName}/index.css`),
    "utf8",
  );
  const fontStyles = createWoff2FontStyles(fontSource, packageName);
  const fontFaces = (source) => {
    const result = [];
    postcss.parse(source).walkAtRules("font-face", (face) => {
      const descriptors = [];
      face.walkDecls((decl) => {
        if (decl.prop !== "src") descriptors.push([decl.prop, decl.value]);
      });
      result.push(descriptors);
    });
    return result;
  };
  assert.deepEqual(
    fontFaces(fontStyles),
    fontFaces(fontSource),
    "All font faces and character ranges are preserved",
  );
  const fontUrls = (source) =>
    [...source.matchAll(/([\w-]+\.woff2)\b/g)].map((match) => match[1]);
  assert.deepEqual(
    fontUrls(fontStyles),
    fontUrls(fontSource),
    "The same WOFF2 subsets are used",
  );
  assert.ok(!/\.woff\b/.test(fontStyles));
  assert.ok(fontStyles.includes(`url("${packageName}/files/`));
  assert.throws(() =>
    createWoff2FontStyles(
      fontSource.replaceAll(".woff2", ".missing"),
      packageName,
    ),
  );
  assert.throws(() => createWoff2FontStyles("", packageName));
  assert.equal(
    await readFile("src/assets/font/zhi-mang-xing.generated.css", "utf8"),
    fontStyles,
  );
} finally {
  assert.equal(path.dirname(fixture), tempRoot);
  assert.ok(path.basename(fixture).startsWith("site-perf-"));
  await rm(fixture, { recursive: true, force: true });
}

const snapshot = {
  articles: [
    {
      id: "a",
      path: "/blog/a",
      article: {
        id: "a",
        title: "A",
        tags: ["tag"],
        content: "hidden body",
        markdown: "hidden body",
      },
      content: "Article A </script><script>alert(1)</script>\u2028\u2029",
    },
    {
      id: "b",
      path: "/blog/b",
      article: { id: "b", title: "B" },
      content: "Article B",
    },
  ],
  changelog: { items: [{ version: "1" }] },
  novelChapters: { volume: [{ title: "Chapter" }] },
};
const meta = createArticleMetadata(snapshot.articles);
assert.deepEqual(
  meta.map((entry) => entry.article.title),
  ["A", "B"],
);
assert.ok(!JSON.stringify(meta).includes("hidden body"));
assert.ok(!JSON.stringify(meta).includes("Article A"));
assert.equal(
  snapshot.articles[0].article.content,
  "hidden body",
  "Metadata generation does not mutate the source",
);
const routeA = { path: "/blog/a", meta: { article: meta[0].article } };
const routeB = { path: "/blog/b", meta: { article: meta[1].article } };
const dataA = createPageData(snapshot, routeA);
assert.deepEqual(Object.keys(dataA), ["path", "article"]);
assert.ok(!JSON.stringify(dataA).includes("Article B"));
assert.deepEqual(
  Object.keys(createPageData(snapshot, { path: "/", name: "home" })),
  ["path", "novelChapters"],
);
assert.equal(restorePageData(dataA, routeB), null);
assert.equal(
  restorePageData(dataA, { ...routeA, path: "/blog/a/" }).article.id,
  "a",
  "Trailing slash aliases restore the same article",
);
assert.equal(
  restorePageData({ ...dataA, article: { id: "b", content: "wrong" } }, routeA),
  null,
);
assert.equal(
  restorePageData({ ...dataA, article: { id: "a", content: 1 } }, routeA),
  null,
);
assert.throws(() =>
  createPageData(snapshot, { path: "/blog/missing", meta: routeA.meta }),
);
const logRoute = { path: "/changelog", name: "changelog" };
const log = createPageData(snapshot, logRoute);
log.changelog.items[0].version = "changed";
assert.equal(
  snapshot.changelog.items[0].version,
  "1",
  "Each SSR page receives its own data",
);
const novelRoute = { path: "/novel/volume", name: "novel-reader" };
assert.equal(createPageData(snapshot, novelRoute), null);
assert.deepEqual(
  Object.keys(createPageData(snapshot, { path: "/novel", name: "novel" })),
  ["path", "novelChapters"],
);
assert.equal(restorePageData(dataA, novelRoute), null);

// Exercise the actual router hooks used by main.js before component setup.
const Page = {
  setup: () => {
    const route = useRoute();
    return () =>
      h(
        "article",
        route.meta.pageData?.article?.content || String(route.name || ""),
      );
  },
};
const routes = [
  { path: "/", name: "home", component: Page },
  ...meta.map((entry) => ({
    path: entry.path,
    component: Page,
    meta: { article: entry.article },
  })),
  { path: "/changelog", name: "changelog", component: Page },
  { path: "/novel/:volume?", name: "novel-reader", component: Page },
];
const createFixture = (initialState = {}, isServer = true) => {
  const router = createRouter({ history: createMemoryHistory(), routes });
  installPageData(router, initialState, { snapshot, isServer });
  const app = createSSRApp({ render: () => h(RouterView) });
  app.use(router);
  return { app, router, initialState };
};
const serverA = createFixture();
const serverB = createFixture();
await Promise.all([
  serverA.router.push("/blog/a"),
  serverB.router.push("/blog/b"),
]);
assert.equal(serverA.initialState.pageData.article.id, "a");
assert.equal(serverB.initialState.pageData.article.id, "b");
const serverHtml = await renderToString(serverA.app);
const client = createFixture(structuredClone(serverA.initialState), false);
await client.router.push("/blog/a");
assert.equal(
  await renderToString(client.app),
  serverHtml,
  "Initial client setup renders the same content as SSR",
);
const slashClient = createFixture(structuredClone(serverA.initialState), false);
await slashClient.router.push("/blog/a/");
assert.equal(await renderToString(slashClient.app), serverHtml);
await client.router.push("/blog/b");
assert.equal(
  client.router.currentRoute.value.meta.pageData,
  null,
  "SPA navigation uses the existing API path",
);
await client.router.push("/blog/a");
assert.equal(
  client.router.currentRoute.value.meta.pageData,
  null,
  "Returning does not replay initial page state",
);
assert.ok(
  client.router
    .getRoutes()
    .every((route) => !Object.hasOwn(route.meta, "pageData")),
);
const home = createFixture();
await home.router.push("/");
assert.deepEqual(Object.keys(home.initialState.pageData), [
  "path",
  "novelChapters",
]);
await serverB.router.push("/changelog");
assert.deepEqual(Object.keys(serverB.initialState.pageData), [
  "path",
  "changelog",
]);
await serverB.router.push("/novel/volume");
assert.deepEqual(serverB.initialState, {});
await serverB.router.push("/");
assert.deepEqual(Object.keys(serverB.initialState.pageData), [
  "path",
  "novelChapters",
]);

// Verify escaping with the serializer shipped in the installed ViteSSG.
const shared = path.join(path.dirname(require.resolve("vite-ssg")), "shared");
let serializer;
for (const file of await readdir(shared)) {
  if (
    file.endsWith(".mjs") &&
    (await readFile(path.join(shared, file), "utf8")).includes(
      "function serializeState(state)",
    )
  ) {
    serializer = await import(pathToFileURL(path.join(shared, file)).href);
    break;
  }
}
assert.ok(serializer, "Installed ViteSSG serializer found");
const serialized = serializer.s(serverA.initialState);
assert.ok(!serialized.includes("</script>"));
assert.ok(!serialized.includes("\u2028") && !serialized.includes("\u2029"));
assert.deepEqual(serializer.d(JSON.parse(serialized)), serverA.initialState);

const { parse, compileScript, compileTemplate } = require("vue/compiler-sfc");
const components = [
  "src/App.vue",
  "src/shell/components/AccountControl.vue",
  "src/ui/display/AmbientCanvas.vue",
  "src/features/home/components/Entrance.vue",
  "src/ui/feedback/GreetingMessage.vue",
  "src/ui/navigation/CatalogCard.vue",
  "src/features/home/views/Home.vue",
  "src/features/home/components/WritingDesk.vue",
  "src/features/blog/views/ArticleList.vue",
  "src/features/home/components/Profile.vue",
  "src/features/announcements/components/NoticeDialog.vue",
  "src/features/admin/components/AnnouncementDrawer.vue",
  "src/features/admin/components/CommentDrawer.vue",
  "src/features/admin/views/Admin.vue",
  "src/features/account/views/Account.vue",
  "src/features/comments/components/CommentEditorForm.vue",
  "src/features/comments/components/CommentsPlaceholder.vue",
  "src/features/reader/components/ContentPlaceholder.vue",
  "src/features/reader/components/TocPlaceholder.vue",
  "src/features/reader/components/LoadingPlaceholder.vue",
  "src/features/reader/components/Toc.vue",
  "src/features/reader/components/ReadingLayout.vue",
  "src/features/reader/components/ShareCard.vue",
  "src/features/novel/components/ChapterToc.vue",
  "src/features/novel/components/ContentSearch.vue",
  "src/features/novel/views/NovelDetail.vue",
  "src/features/tools/components/StatusPanel.vue",
  "src/ui/controls/FontSelect.vue",
  "src/features/markdown/components/Renderer.vue",
  "src/features/blog/views/Blog.vue",
  "src/features/site/views/Changelog.vue",
  "src/features/legal/views/Licenses.vue",
  "src/ui/controls/FloatingActionButton.vue",
  "src/shell/components/NavLinks.vue",
  "src/features/auth/components/Avatar.vue",
  "src/features/games/avalon/components/BallotCards.vue",
  "src/features/reader/components/FormatSetting.vue",
  "src/features/novel/mobile/ReaderControls.vue",
  "src/features/blog/views/ArticleReader.vue",
  "src/features/novel/views/NovelReader.vue",
  "src/features/tools/views/SinhalaFontConverter.vue",
  "src/features/markdown/components/Mermaid.vue",
  "src/features/tools/image/components/FileQueuePanel.vue",
  "src/features/admin/views/Users.vue",
  "src/features/admin/components/GameRoomDetail.vue",
  "src/features/games/room/components/ProfileForm.vue",
  "src/features/tools/sinhala/components/ExampleGroup.vue",
  "src/shell/components/AccountMenuPanel.vue",
  "src/features/tools/sinhala/components/ImeToolMenu.vue",
];
for (const file of components) {
  const { descriptor, errors } = parse(await readFile(file, "utf8"), {
    filename: file,
  });
  assert.deepEqual(errors, [], file);
  const { bindings } = compileScript(descriptor, { id: file });
  const result = compileTemplate({
    source: descriptor.template.content,
    filename: file,
    id: file,
    compilerOptions: { bindingMetadata: bindings },
  });
  assert.deepEqual(result.errors, [], file);
}

// Exercise scheduling and cleanup with real Vue lifecycles and controlled frames.
const frames = new Map();
const timers = new Map();
let nextId = 0;
const target = () => ({
  listeners: new Map(),
  addEventListener(type, listener) { this.listeners.set(type, listener); },
  removeEventListener(type) { this.listeners.delete(type); },
});
class Observer {
  static all = [];
  targets = new Set();
  constructor(callback) { this.callback = callback; this.constructor.all.push(this); }
  observe(node) { this.targets.add(node); }
  unobserve(node) { this.targets.delete(node); }
  disconnect() { this.targets.clear(); }
  emit(entries) { this.callback(entries); }
}
class VisibilityObserver extends Observer { static all = []; }
class SizeObserver extends Observer { static all = []; }
class ContentObserver extends Observer { static all = []; }
const media = Object.assign(target(), { matches: false });
let queries = 0;
const browserGlobals = {
  IntersectionObserver: VisibilityObserver,
  ResizeObserver: SizeObserver,
  MutationObserver: ContentObserver,
  requestAnimationFrame(callback) { const id = ++nextId; frames.set(id, callback); return id; },
  cancelAnimationFrame(id) { frames.delete(id); },
  getComputedStyle(node) { return node.computedStyle; },
  document: Object.assign(target(), {
    body: {}, hidden: false,
    querySelector() { queries++; return null; },
    querySelectorAll() { queries++; return []; },
  }),
};
browserGlobals.window = Object.assign(target(), {
  requestAnimationFrame: browserGlobals.requestAnimationFrame,
  cancelAnimationFrame: browserGlobals.cancelAnimationFrame,
  matchMedia: () => media,
  setTimeout(callback) { const id = ++nextId; timers.set(id, callback); return id; },
  clearTimeout(id) { timers.delete(id); },
});
const originals = Object.fromEntries(Object.keys(browserGlobals).map((key) =>
  [key, Object.getOwnPropertyDescriptor(globalThis, key)],
));
const runtime = await createServer({
  configFile: false,
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { alias: { "@": path.resolve("src") } },
  server: { middlewareMode: true, watch: null, hmr: false },
  plugins: [{
    name: "performance-state-fixtures",
    load(id) {
      if (id.endsWith("/src/core/stores/theme.js"))
        return 'export const useThemeStore = () => ({ resolvedTheme: "lemonade" });';
      if (id.endsWith("/src/composables/auth/useGithubSession.js"))
        return 'export const githubSession = { authenticated: false };';
    },
  }],
});
const renderer = createRenderer({
  createComment: () => ({}), insert() {}, remove() {},
  parentNode: () => null, nextSibling: () => null,
});
const flushFrame = () => {
  const callbacks = [...frames.values()];
  frames.clear();
  callbacks.forEach((callback) => callback());
};
const mount = (setup, route) => {
  const app = renderer.createApp({ setup() { setup(); return () => null; } });
  if (route) app.provide(routeLocationKey, route);
  app.mount({});
  return app;
};
let probe;
try {
  for (const [key, value] of Object.entries(browserGlobals))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const { useTypingCursor } = await runtime.ssrLoadModule("/src/features/home/composables/useTypingCursor.js");
  const viewport = { clientWidth: 100, scrollWidth: 200, scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0 }) };
  const heading = { style: { removeProperty() {} },
    computedStyle: { getPropertyValue: () => "1" },
    children: { item: () => ({ getBoundingClientRect: () => ({ left: 150 }) }) } };
  const headingRef = shallowRef(heading);
  probe = mount(() => useTypingCursor(shallowRef({ viewport }), headingRef));
  const visibility = VisibilityObserver.all.at(-1);
  assert.equal(frames.size, 0, "Offscreen titles do not poll styles");
  visibility.emit([{ target: heading, isIntersecting: true }]);
  flushFrame();
  assert.equal(viewport.scrollLeft, 75, "The visible cursor still scrolls into view");
  assert.equal(frames.size, 1);
  document.hidden = true;
  document.listeners.get("visibilitychange")();
  assert.equal(frames.size, 0, "Background tabs stop tracking");
  document.hidden = false;
  document.listeners.get("visibilitychange")();
  visibility.emit([{ target: heading, isIntersecting: false }]);
  assert.equal(frames.size, 0, "Leaving the viewport cancels tracking");
  viewport.scrollWidth = 100;
  visibility.emit([{ target: heading, isIntersecting: true }]);
  assert.equal(frames.size, 0, "Titles that fit do not need cursor tracking");
  viewport.scrollWidth = 200;
  media.matches = true;
  media.listeners.get("change")();
  assert.equal(frames.size, 0);
  assert.equal(viewport.scrollLeft, 0, "Reduced motion resets horizontal scroll");
  media.matches = false;
  media.listeners.get("change")();
  headingRef.value = { ...heading, style: { removeProperty() {} } };
  await nextTick();
  assert.equal(frames.size, 0, "Replacing a translated title waits for its visibility");
  probe.unmount();
  assert.equal(visibility.targets.size, 0);
  assert.equal(document.listeners.size, 0);

  const { useSearchResultHighlight } = await runtime.ssrLoadModule("/src/features/search/composables/useSearchResultHighlight.js");
  const route = reactive({ path: "/", hash: "", query: {} });
  const observersBefore = ContentObserver.all.length;
  queries = 0;
  probe = mount(useSearchResultHighlight, route);
  await nextTick();
  document.listeners.get("pointerdown")({ target: {} });
  assert.equal(ContentObserver.all.length, observersBefore, "No search means no body observer");
  assert.equal(queries, 0, "Ordinary navigation and clicks do not scan search marks");
  route.query = { q: "needle" };
  await nextTick();
  await nextTick();
  const searchObserver = ContentObserver.all.at(-1);
  assert.ok(searchObserver.targets.has(document.body));
  searchObserver.emit([]);
  searchObserver.emit([]);
  assert.equal(frames.size, 1, "Search mutations are batched into one frame");
  flushFrame();
  assert.equal(timers.size, 1, "Missing content has a bounded wait");
  searchObserver.emit([]);
  route.query = {};
  await nextTick();
  assert.equal(frames.size, 0, "Route changes cancel queued search work");
  assert.equal(timers.size, 0);
  assert.equal(searchObserver.targets.size, 0);
  probe.unmount();

  const { useScrollEdges } = await runtime.ssrLoadModule("/src/core/composables/useScrollEdges.js");
  let scans = 0;
  const host = {
    parentElement: null,
    getBoundingClientRect: () => ({ left: 10.25, top: 20.5 }),
    computedStyle: { backgroundColor: "rgb(255, 255, 255)" },
  };
  const scroll = Object.assign(target(), {
    parentElement: host, isConnected: true, clientWidth: 100, clientHeight: 50,
    scrollWidth: 200, scrollHeight: 300, scrollTop: 0, scrollLeft: 0,
    clientLeft: 13, clientTop: 1,
    getBoundingClientRect: () => ({ left: 11.75, top: 22.75 }),
    closest: () => null,
    querySelectorAll() { scans++; return []; },
    computedStyle: { direction: "ltr", overflowY: "auto", overflowX: "auto",
      backgroundColor: "transparent", borderRadius: "0px", getPropertyValue: () => "",
      borderLeftWidth: "1px", borderTopWidth: "1px", paddingLeft: "4px", paddingRight: "4px" },
  });
  let scrollState;
  probe = mount(() => { scrollState = useScrollEdges(shallowRef(scroll), shallowRef(host)); });
  const content = ContentObserver.all.at(-2);
  const scrollVisibility = VisibilityObserver.all.at(-1);
  content.emit([{ type: "childList" }]);
  assert.equal(scans, 0, "Hidden containers do not scan descendants");
  scrollVisibility.emit([{ isIntersecting: true }]);
  flushFrame();
  assert.equal(scans, 1);
  assert.deepEqual(scrollState.edges.value, { top: false, bottom: true, left: false, right: true });
  SizeObserver.all.at(-1).emit([{ target: scroll, contentRect: { width: 92.25, height: 49.75 } }]);
  flushFrame();
  assert.deepEqual(
    Object.fromEntries(["left", "top", "width", "height"].map((key) => [key, scrollState.overlayStyle.value[key]])),
    { left: "14.5px", top: "3.25px", width: "100.25px", height: "49.75px" },
  );
  content.emit([{ type: "childList" }]);
  content.emit([{ type: "childList" }]);
  assert.equal(scans, 1);
  flushFrame();
  assert.equal(scans, 2, "Repeated content changes share one descendant scan");
  scroll.scrollTop = 247;
  scroll.listeners.get("scroll")();
  flushFrame();
  assert.equal(scrollState.edges.value.bottom, true);
  scroll.scrollTop = 248.5;
  scroll.listeners.get("scrollend")();
  flushFrame();
  assert.equal(scrollState.edges.value.bottom, false);
  assert.equal(scrollState.edges.value.top, true);
  scrollVisibility.emit([{ isIntersecting: false }]);
  content.emit([{ type: "childList" }]);
  assert.equal(frames.size, 0);
  probe.unmount();
  assert.equal(scrollVisibility.targets.size, 0);

  const { useImageLoad } = await runtime.ssrLoadModule("/src/core/composables/useImageLoad.js");
  const createMockImg = (overrides = {}) => {
    const img = Object.assign(target(), {
      tagName: "IMG",
      complete: true,
      naturalWidth: 640,
      currentSrc: "image.webp",
      getAttribute: (name) => (name === "src" ? "image.webp" : null),
      ...overrides,
    });
    Object.defineProperty(img, "offsetWidth", {
      get() { throw new Error("Image reveal must not force layout"); },
    });
    return img;
  };

  let imgState;
  probe = mount(() => {
    imgState = useImageLoad("image.webp", { preserveHydration: false });
  });
  const cachedImage = createMockImg();
  imgState.bindImageRef(cachedImage);
  flushFrame();
  assert.equal(imgState.revealed.value, false, "Client-navigated cached images retain their initial hidden frame");
  flushFrame();
  assert.equal(imgState.revealed.value, true);
  imgState.imageAttrs.value.onLoad({ currentTarget: cachedImage });
  probe.unmount();
  assert.equal(frames.size, 0, "Unmount cancels pending image reveals");

  // Unstarted srcset/lazy images (complete=true, naturalWidth=0, currentSrc="")
  // must stay in loading state and hidden until load fires.
  probe = mount(() => {
    imgState = useImageLoad("image.webp", { preserveHydration: false });
  });
  imgState.bindImageRef(createMockImg({ naturalWidth: 0, currentSrc: "" }));
  flushFrame();
  flushFrame();
  assert.equal(imgState.status.value, "loading");
  assert.equal(imgState.revealed.value, false, "Unstarted srcset/lazy images remain hidden before load");
  probe.unmount();

  // Pre-hydration / completed failures must transition to error and never reveal broken <img>.
  probe = mount(() => {
    imgState = useImageLoad("broken.webp");
  });
  imgState.bindImageRef(createMockImg({ naturalWidth: 0, currentSrc: "broken.webp" }));
  flushFrame();
  flushFrame();
  assert.equal(imgState.status.value, "error");
  assert.equal(imgState.revealed.value, false, "Failed images must never reveal broken img element");
  assert.equal(await imgState.retry(), true, "First manual retry from error state should start cleanly");
  assert.equal(imgState.status.value, "loading");
  assert.match(imgState.imageAttrs.value.src, /_retry=1/);
  probe.unmount();

  // Hydration preserves visible SSG images without delayed reveal or flicker.
  probe = mount(() => {
    imgState = useImageLoad("image.webp", { preserveHydration: true });
  });
  imgState.bindImageRef(createMockImg());
  assert.equal(imgState.status.value, "loaded");
  assert.equal(imgState.revealed.value, true, "Hydration preserves visible SSG images");
  assert.equal(frames.size, 0, "Hydrated images need no delayed reveal");
  probe.unmount();
} finally {
  probe?.unmount();
  await runtime.close();
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
// Verify zero-dependency seasonal logo dates against authoritative CST solar terms.
const expectedSolarTerms = [
  [2000, 1, 6, "iced"],
  [2000, 1, 21, "iced"],
  [2024, 1, 6, "iced"],
  [2025, 2, 3, "spring"],
  [2026, 2, 4, "spring"],
  [2026, 5, 5, "summer"],
  [2026, 8, 7, "autumn"],
  [2026, 11, 7, "winter"],
  [2027, 5, 6, "summer"],
  [2027, 8, 8, "autumn"],
  [2060, 11, 6, "winter"],
  [2082, 1, 20, "iced"],
  [2100, 2, 4, "spring"],
];
for (const [year, month, day, variant] of expectedSolarTerms) {
  assert.equal(
    getSeasonalLogoVariant(new Date(year, month - 1, day)),
    variant,
    `Seasonal logo term mismatch for ${year}-${month}-${day}`,
  );
}
assert.equal(getSeasonalLogoVariant(new Date(2026, 5, 15)), undefined);

// Guardrail: keep heavy subsystems out of the initial entry JS static import graph.
{
  const rootDir = path.resolve(".");
  const resolveStatic = async (fromFile, spec) => {
    let base;
    if (spec.startsWith("@/")) base = path.join(rootDir, "src", spec.slice(2));
    else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
    else return { pkg: spec };
    for (const candidate of [
      base,
      `${base}.js`,
      `${base}.mjs`,
      `${base}.vue`,
      `${base}.json`,
      path.join(base, "index.js"),
      path.join(base, "index.vue"),
    ]) {
      try {
        await readFile(candidate);
        return { file: candidate };
      } catch {
        /* Try next extension. */
      }
    }
    return {};
  };
  const forbiddenPackages = new Set([
    "markdown-it",
    "highlight.js",
    "parse5",
    "isomorphic-dompurify",
    "front-matter",
    "lunar-javascript",
    "pdfjs-dist",
    "apexcharts",
  ]);
  const visitedFiles = new Set([path.join(rootDir, "src/main.js")]);
  const queue = [path.join(rootDir, "src/main.js")];
  while (queue.length) {
    const file = queue.shift();
    if (!/\.(?:js|mjs|vue)$/.test(file)) continue;
    let source = await readFile(file, "utf8");
    if (file.endsWith(".vue")) {
      source = [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
        .map((match) => match[1])
        .join("\n");
    }
    const specs = [
      ...[...source.matchAll(/(?:^|[\n;])\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)].map((m) => m[1]),
      ...[...source.matchAll(/(?:^|[\n;])\s*export\s+[\s\S]*?\s+from\s+["']([^"']+)["']/g)].map((m) => m[1]),
    ];
    for (const spec of specs) {
      if (/\.(?:css|svg|png|webp|woff2?)$/.test(spec)) continue;
      const resolved = await resolveStatic(file, spec);
      if (resolved.pkg) {
        const pkg = resolved.pkg.startsWith("@")
          ? resolved.pkg.split("/").slice(0, 2).join("/")
          : resolved.pkg.split("/")[0];
        assert.ok(
          !forbiddenPackages.has(pkg),
          `Forbidden heavy package "${pkg}" statically imported in entry via ${path.relative(rootDir, file)}`,
        );
      } else if (resolved.file && !visitedFiles.has(resolved.file)) {
        const rel = path.relative(rootDir, resolved.file).replace(/\\/g, "/");
        assert.ok(
          !rel.startsWith("src/features/markdown/") &&
            !rel.startsWith("src/features/comments/") &&
            !rel.startsWith("src/features/novel/store/"),
          `Forbidden heavy feature "${rel}" statically imported in entry via ${path.relative(rootDir, file)}`,
        );
        visitedFiles.add(resolved.file);
        queue.push(resolved.file);
      }
    }
  }
}

// Guardrail: prevent mobile dock icon margin regression and deprecated DaisyUI v4 classes.
{
  const fabSource = await readFile(
    "src/ui/controls/FloatingActionButton.vue",
    "utf8",
  );
  assert.ok(
    !/['"]m-4['"]/.test(fabSource),
    "FloatingActionButton.vue must not put m-4 on Remix Icon elements inside dock/FAB buttons",
  );

  const deprecatedDaisyV4 = [
    "btm-nav",
    "btn-group",
    "input-group",
    "input-bordered",
    "select-bordered",
    "textarea-bordered",
    "file-input-bordered",
    "card-bordered",
    "card-compact",
    "card-normal",
    "tabs-bordered",
    "tabs-lifted",
    "tabs-boxed",
    "tab-bordered",
    "tab-lifted",
    "form-control",
    "label-text",
    "label-text-alt",
  ];
  const deprecatedRe = new RegExp(
    `(?:^|[\\s'":])(${deprecatedDaisyV4.join("|")})(?=[\\s'"]|$)`,
  );
  const walkVue = async (dir, out = []) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walkVue(full, out);
      else if (entry.name.endsWith(".vue")) out.push(full);
    }
    return out;
  };
  for (const file of await walkVue("src")) {
    const content = await readFile(file, "utf8");
    const tpl = content.match(/<template[\s\S]*<\/template>/)?.[0];
    if (!tpl) continue;
    const activeTpl = tpl.replace(/<!--[\s\S]*?-->/g, "");
    assert.ok(
      !/<KeepAlive\b[^>]*>[\s\S]*<Suspense\b/i.test(activeTpl),
      `<Suspense> must not be nested inside <KeepAlive> in ${file} (breaks child defineAsyncComponent on reactivation)`,
    );
    for (const attr of activeTpl.matchAll(/(?:^|\s):?class="([^"]*)"/g)) {
      const hit = attr[1].match(deprecatedRe);
      assert.ok(
        !hit,
        `Deprecated DaisyUI v4 class "${hit?.[1]}" found in ${file}`,
      );
    }
    for (const tooltipMatch of activeTpl.matchAll(/<Tooltip\b[^>]*>/g)) {
      const tag = tooltipMatch[0];
      const tc = tag.match(/trigger-?[Cc]lass="([^"]*)"/)?.[1];
      if (tc === undefined) continue;
      const cls = tag.match(/(?<![-\w])class="([^"]*)"/)?.[1] || "";
      const tcTokens = tc.split(/\s+/).filter(Boolean);
      const allTokens = [...tcTokens, ...cls.split(/\s+/).filter(Boolean)];
      const hasDaisyFlex = allTokens.some((token) =>
        /^(btn|tab|badge|label|kbd)$/.test(token),
      );
      if (!hasDaisyFlex) continue;
      const nonFlexOverride = tcTokens.find((token) =>
        /^(block|inline|inline-block|contents)$/.test(token),
      );
      assert.ok(
        !nonFlexOverride,
        `<Tooltip> in ${file} must not pass trigger-class="${nonFlexOverride}" on DaisyUI flex component (.btn/.tab/.badge/.label/.kbd)`,
      );
      const hasFlexDisplay = allTokens.some((token) =>
        /^(?:.*:)?(?:flex|inline-flex|grid|inline-grid)$/.test(token),
      );
      assert.ok(
        hasFlexDisplay,
        `<Tooltip> in ${file} overrides trigger-class on a DaisyUI flex component without preserving flex/inline-flex`,
      );
    }
  }

  const readerShellSource = await readFile(
    "src/features/reader/composables/useReaderShell.js",
    "utf8",
  );
  assert.ok(
    !/ReaderContextMenu\s*=\s*defineAsyncComponent/.test(readerShellSource),
    "ReaderContextMenu must be statically imported inside the lazy reader shell for instant opening on slow networks",
  );
  const contextMenuSource = await readFile(
    "src/features/reader/components/ContextMenu.vue",
    "utf8",
  );
  assert.ok(
    /import\(["']@\/features\/reader\/components\/ShareCard\.vue["']\)/.test(
      contextMenuSource,
    ),
    "ShareCard.vue must remain lazily imported inside ContextMenu.vue",
  );
  const popoverSource = await readFile("src/ui/display/Popover.vue", "utf8");
  assert.ok(
    popoverSource.includes("if (open.value && panel.value && listeners)") &&
      popoverSource.includes("if (!mounted.value) mounted.value = true;"),
    "Popover.vue show() must guard mounted state and listeners before early return",
  );
  const imagePreviewSource = await readFile(
    "src/ui/overlay/ImagePreview.vue",
    "utf8",
  );
  assert.ok(
    /import\s+PhotoSwipe\s+from\s+["']photoswipe["']/.test(imagePreviewSource) &&
      !/import\(["']photoswipe["']\)/.test(imagePreviewSource),
    "ImagePreview.vue must statically import photoswipe so opening does not trigger a second serial waterfall",
  );
  const markdownPreviewSource = await readFile(
    "src/features/markdown/composables/useMarkdownImagePreview.js",
    "utf8",
  );
  assert.ok(
    markdownPreviewSource.includes("scheduleIdlePrefetch") &&
      markdownPreviewSource.includes("handleArticlePointerIntent"),
    "useMarkdownImagePreview.js must warm the lazy ImagePreview chunk on idle and pointer intent",
  );
  const novelReaderSource = await readFile(
    "src/features/novel/views/NovelReader.vue",
    "utf8",
  );
  assert.ok(
    novelReaderSource.includes(':show-loading="false"') &&
      novelReaderSource.includes("<template #loading>") &&
      novelReaderSource.includes("<template #mobile-toc") &&
      novelReaderSource.includes("mobileHasRenderedChapter"),
    "NovelReader.vue must use skeleton loading for desktop body and initial mobile entry, provide #mobile-toc, and reserve the spinner overlay for mobile chapter switches",
  );
  const chapterTocSource = await readFile(
    "src/features/novel/components/ChapterToc.vue",
    "utf8",
  );
  assert.ok(
    !chapterTocSource.includes("loading-spinner") &&
      chapterTocSource.includes("<TocPlaceholder"),
    "ChapterToc.vue must reuse TocPlaceholder instead of a spinner or duplicated skeleton markup",
  );
  const tocSource = await readFile("src/features/reader/components/Toc.vue", "utf8");
  assert.ok(
    tocSource.includes("<TocPlaceholder"),
    "Toc.vue must reuse TocPlaceholder while article headings are still loading",
  );
  const contentPlaceholderSource = await readFile(
    "src/features/reader/components/ContentPlaceholder.vue",
    "utf8",
  );
  assert.ok(
    contentPlaceholderSource.includes("mt-(--para-margin-inline)") &&
      !contentPlaceholderSource.includes("--placeholder-header-gap"),
    "ContentPlaceholder.vue must align novel skeleton paragraph top margin with --para-margin-inline to avoid Stage 1/2 header jumps",
  );
  const appSource = await readFile("src/App.vue", "utf8");
  assert.ok(
    appSource.includes("noticeDialogMounted") &&
      appSource.includes("cookieModalMounted") &&
      !/<NoticeDialog\b[^>]*v-if="[^"]*overlayMode/.test(appSource) &&
      !/<CookieConsentModal\b[^>]*v-if="[^"]*modalOpen/.test(appSource),
    "App.vue async modals must latch mount state instead of tying v-if to open state (preserves Modal exit transitions)",
  );
  const announcementDrawerSource = await readFile(
    "src/features/admin/components/AnnouncementDrawer.vue",
    "utf8",
  );
  assert.ok(
    announcementDrawerSource.includes("noticeMounted") &&
      !/<NoticeDialog\b[^>]*v-if="notice"/.test(announcementDrawerSource),
    "AnnouncementDrawer.vue NoticeDialog preview must latch mount state to preserve exit transitions",
  );
  const accountControlSource = await readFile(
    "src/shell/components/AccountControl.vue",
    "utf8",
  );
  assert.ok(
    !accountControlSource.includes("defineAsyncComponent") &&
      !accountControlSource.includes("LoadingIndicator") &&
      accountControlSource.includes('import("./AccountMenuPanel.vue")'),
    "AccountControl.vue must lazily prefetch and await AccountMenuPanel before opening Popover without spinner flash",
  );
  const paragraphCommentModalSource = await readFile(
    "src/features/reader/composables/useParagraphCommentModal.js",
    "utf8",
  );
  assert.ok(
    !paragraphCommentModalSource.includes("defineAsyncComponent") &&
      !paragraphCommentModalSource.includes("LoadingIndicator") &&
      paragraphCommentModalSource.includes('import("../components/ParagraphComments.vue")'),
    "useParagraphCommentModal.js must await lazy comment components before opening Modal without layout jump",
  );
  const noticeDialogSource = await readFile(
    "src/features/announcements/components/NoticeDialog.vue",
    "utf8",
  );
  assert.ok(
    !noticeDialogSource.includes("LoadingIndicator") &&
      noticeDialogSource.includes("NoticeBodyPlaceholder"),
    "NoticeDialog.vue must use a sized prose skeleton instead of bare LoadingIndicator",
  );
  const statusPanelSource = await readFile(
    "src/features/tools/components/StatusPanel.vue",
    "utf8",
  );
  assert.ok(
    !statusPanelSource.includes("LoadingIndicator"),
    "StatusPanel.vue must render a matching 4-card skeleton grid instead of LoadingIndicator",
  );
}

// Verify immutable static asset caching rules exist in public/_headers.
const headersFile = await readFile("public/_headers", "utf8");
for (const pattern of ["/js/*", "/css/*", "/assets/fonts/*", "/site-data/articles-*.json", "/site-data/images-*.json"]) {
  assert.ok(headersFile.includes(pattern), `public/_headers missing rule for ${pattern}`);
}
assert.ok(headersFile.includes("immutable"), "public/_headers must set immutable cache control");

console.log(`检查通过：网站资源加载、首屏显示、运行时调度、入口体积门禁与 ${components.length} 个组件。`);
