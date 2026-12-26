import "@/assets/main.css";

import { ViteSSG } from "vite-ssg";
import { createPinia } from "pinia";
import App from "./App.vue";
import { routes, scrollBehavior } from "./router";
import { installLegacyRedirects } from "./router/legacy-redirects";
import {
  applyDynamicArticleRoutes,
  generatedBlogPagePaths,
  installArticleMetadata,
  seedGeneratedArticleList,
} from "./router/ssg-data";
import { fadeIn } from "./core/utils/dom/directives";
import { createLocaleService } from "./i18n";
import { readBuildData } from "./router/build-data";
import {
  registerImageEntries,
  registerImageManifest,
} from "./core/media/responsive-images";
export {
  imageDependency,
  trackImageReads,
  stopTrackingImageReads,
} from "./core/media/responsive-images";
export { normalizeArticleDate } from "./features/blog/utils/article-fields";
import { installPageData } from "./core/utils/ssg-page-data";
import { useMoriAuth } from "./features/auth/composables/useMoriAuth";
import { useSiteConfigStore } from "./core/stores/site-config";
import { rememberBlogListScroll } from "./features/blog/utils/list-scroll";

export const includedRoutes = (paths) => [
  ...new Set([
    ...paths.filter(
      (path) =>
        !path.includes(":") &&
        !path.includes("*") &&
        !path.startsWith("/admin/") &&
        !path.startsWith("/account/"),
    ),
    ...generatedBlogPagePaths,
  ]),
];

function readClientInitialState() {
  if (import.meta.env.SSR || typeof window === "undefined") return {};
  const raw = window.__INITIAL_STATE__;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? raw : {};
}

function isBlogPathname(pathname) {
  return /^\/blog(?:\/|$)/.test(pathname);
}

function needsFullArticlesForPath(pathname) {
  return (
    isBlogPathname(pathname) ||
    pathname === "/" ||
    pathname === "/home" ||
    pathname === "/tools/sinhala-font-converter"
  );
}

function scheduleIdle(callback, timeout = 2500) {
  if (typeof window === "undefined") return;
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(callback, { timeout });
    return;
  }
  window.setTimeout(callback, 400);
}

function promoteAsyncStyles() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll('link[data-async-style][media="print"]')
    .forEach((link) => {
      link.media = "all";
    });
}

function configureApp(
  articles,
  snapshot,
  {
    siteData = {},
    articlesLoadedInitially = true,
    imagesLoadedInitially = false,
    disableHydration = false,
    pageArticles = [],
  } = {},
) {
  let articlesLoaded =
    articlesLoadedInitially || import.meta.env.DEV || import.meta.env.SSR;
  let imagesLoaded =
    imagesLoadedInitially || import.meta.env.DEV || import.meta.env.SSR;
  let articlesPromise = null;
  let imagesPromise = null;

  const configuredRoutes = installArticleMetadata(articles, routes);
  if (!articles.length && pageArticles.length) {
    seedGeneratedArticleList(pageArticles);
  }

  const ensureImagesLoaded = () => {
    if (imagesLoaded) return Promise.resolve();
    if (!imagesPromise) {
      imagesPromise = readBuildData("images", siteData.images)
        .then((manifests) => {
          if (Array.isArray(manifests)) {
            manifests.forEach(({ manifest, base }) =>
              registerImageManifest(manifest, base),
            );
          }
          imagesLoaded = true;
        })
        .catch(() => {
          imagesPromise = null;
        });
    }
    return imagesPromise;
  };

  const ensureArticlesLoaded = (router) => {
    if (articlesLoaded) return Promise.resolve(false);
    if (!articlesPromise) {
      articlesPromise = readBuildData("articles", siteData.articles)
        .then((entries) => {
          if (Array.isArray(entries) && entries.length) {
            applyDynamicArticleRoutes(router, entries);
          }
          articlesLoaded = true;
          return true;
        })
        .catch(() => {
          articlesPromise = null;
          return false;
        });
    }
    return articlesPromise;
  };

  return ViteSSG(
    App,
    {
      routes: configuredRoutes,
      base: import.meta.env.BASE_URL,
      scrollBehavior,
    },
    async ({ app, router, initialState }) => {
      installLegacyRedirects(router);
      installPageData(router, initialState, {
        snapshot,
        isServer: import.meta.env.SSR,
      });
      let initialNavigation = true;
      if (!import.meta.env.SSR) {
        router.beforeEach(async (to, from) => {
          rememberBlogListScroll(from, {
            left: window.scrollX,
            top: window.scrollY,
          });
          if (!initialNavigation) {
            void ensureImagesLoaded();
            if (!articlesLoaded && needsFullArticlesForPath(to.path)) {
              const updated = await ensureArticlesLoaded(router);
              if (updated && isBlogPathname(to.path)) {
                return to.fullPath;
              }
            }
          }
        });
      }
      const pinia = createPinia();

      app.use(pinia);
      const localeService = createLocaleService();
      localeService.install(app);
      let loadingRoute = null;
      router.beforeResolve(async (to) => {
        loadingRoute = to;
        const siteConfig = useSiteConfigStore(pinia);
        const tasks = [localeService.loadRoute(to)];
        if (!import.meta.env.SSR && to.meta.moduleId) {
          if (initialNavigation) {
            // Avoid blocking initial hydration on live /api/site-config;
            // App.vue's reactive watcher redirects if the module is disabled.
            void siteConfig.load();
          } else {
            tasks.push(siteConfig.load());
          }
        }
        await Promise.all(tasks);
        if (
          !import.meta.env.SSR &&
          !initialNavigation &&
          to.meta.moduleId &&
          !siteConfig.isModuleEnabled(to.meta.moduleId)
        ) {
          const auth = useMoriAuth();
          if (auth.state.status === "unknown" || auth.state.checking) {
            await auth.retry();
          }
          if (!auth.state.isAdmin) {
            siteConfig.notifyModuleMaintenance(to.meta.moduleId, to.fullPath);
            return {
              name: to.meta.navName === "games" ? "games" : "tools",
              replace: true,
            };
          }
        }
      });
      const restoreRoute = (to) => {
        if (to === loadingRoute) {
          loadingRoute = null;
          void localeService
            .loadRoute(router.currentRoute.value)
            .catch(() => {});
        }
      };
      router.afterEach((to, from, failure) => {
        if (!failure) {
          if (initialNavigation && !import.meta.env.SSR) {
            initialNavigation = false;
            promoteAsyncStyles();
            if (!import.meta.env.DEV && !document.querySelector("link[data-core-fonts]")) {
              void import("@/assets/font/core-fonts.css").catch(() => {});
            }
            scheduleIdle(() => {
              void ensureImagesLoaded();
              void import("@/assets/font/cjk.css").catch(() => {});
            });
          } else {
            initialNavigation = false;
          }
        }
        if (failure) restoreRoute(to);
      });
      router.onError((error, to) => restoreRoute(to));

      app.directive("fade-in", fadeIn);
    },
    {
      hydration:
        !import.meta.env.SSR &&
        !disableHydration &&
        !/^\/(?:admin|account)\/.+/.test(window.location.pathname) &&
        document.getElementById("app")?.hasAttribute("data-server-rendered"),
    },
  );
}

async function bootstrap() {
  if (import.meta.env.SSR) {
    const [articles, imageManifests, snapshot] = await Promise.all([
      import.meta.env.DEV ? [] : readBuildData("articles"),
      import.meta.env.DEV ? [] : readBuildData("images"),
      import.meta.env.DEV ? {} : readBuildData("snapshot"),
    ]);
    imageManifests.forEach(({ manifest, base }) =>
      registerImageManifest(manifest, base),
    );
    return configureApp(articles, snapshot, { articlesLoadedInitially: true });
  }

  if (import.meta.env.DEV) {
    void import("@/assets/font/core-fonts.css").catch(() => {});
    return configureApp([], {}, { articlesLoadedInitially: true });
  }

  const initialState = readClientInitialState();
  const siteData = initialState.siteData || {};
  const is404Fallback = initialState.ssgRoute === "/404";

  // Seed page-local responsive images synchronously so hydration matches SSR with 0 network fetch.
  if (Array.isArray(initialState.pageImages) && initialState.pageImages.length) {
    registerImageEntries(initialState.pageImages);
  }

  const pathname = window.location.pathname;
  const blogLanding = isBlogPathname(pathname);
  const needsFallbackImages =
    is404Fallback && (blogLanding || /^\/novel(?:\/|$)/.test(pathname));

  if (blogLanding || needsFallbackImages) {
    const [articles, imageManifests] = await Promise.all([
      blogLanding
        ? readBuildData("articles", siteData.articles).catch(() => [])
        : [],
      needsFallbackImages
        ? readBuildData("images", siteData.images).catch(() => null)
        : null,
    ]);
    const imagesLoadedInitially = Array.isArray(imageManifests);
    if (imagesLoadedInitially) {
      imageManifests.forEach(({ manifest, base }) =>
        registerImageManifest(manifest, base),
      );
    }
    return configureApp(articles, {}, {
      siteData,
      articlesLoadedInitially: blogLanding ? articles.length > 0 : false,
      imagesLoadedInitially,
      disableHydration: is404Fallback,
      pageArticles: Array.isArray(initialState.pageArticles)
        ? initialState.pageArticles
        : [],
    });
  }

  const pageArticles = Array.isArray(initialState.pageArticles)
    ? initialState.pageArticles
    : [];
  return configureApp([], {}, {
    siteData,
    articlesLoadedInitially: false,
    disableHydration: is404Fallback,
    pageArticles,
  });
}

let application;
export async function createApp(route) {
  application ||= bootstrap();
  return (await application)(route);
}

export async function novelSsgRoutes(app, volumes) {
  if (!import.meta.env.SSR) return [];
  const { useNovelStore } = await import("./features/novel/store");
  return app.runWithContext(() => {
    const novel = useNovelStore();
    novel.hydrateChapters(volumes);
    return novel.visibleChapters.flatMap((chapter) => {
      const permalink = novel.getPermalinkByUuid(chapter.uuid);
      const segments = [permalink?.volumeSlug, permalink?.chapterSlug];
      const staticPermalink = segments.every(
        (segment) =>
          segment && !/[<>:"/\\|?*\u0000-\u001f]|[. ]$/u.test(segment),
      );
      return [
        { path: `/novel/${encodeURIComponent(chapter.uuid)}`, chapter },
        ...(staticPermalink
          ? [
              {
                path: `/novel/${segments.map(encodeURIComponent).join("/")}`,
                chapter,
              },
            ]
          : []),
      ];
    });
  });
}

if (!import.meta.env.SSR) application = bootstrap();
