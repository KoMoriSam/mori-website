import {
  getBlogPagePaths,
  getBlogTotalPages,
} from "@/features/blog/pagination";

export let generatedArticleList = [];
export let generatedBlogPagePaths = [];

function buildArticleList(entries = []) {
  return entries
    .filter(
      (entry) =>
        !entry.legacy &&
        (!entry.article.lang ||
          entry.article.lang === (entry.article.sourceLocale || "zh-CN")),
    )
    .map((entry) => ({
      ...entry.article,
      routePath: entry.path,
      frontmatter: entry.article,
    }));
}

function createArticleRouteRecord(entry, articlesList) {
  return {
    path: entry.path,
    component: () => import("@/features/blog/views/Blog.vue"),
    meta: {
      title: `${entry.article?.title || "博客"} | 远方之森`,
      navName: "blog",
      localeGroups: ["blog", "reader"],
      hideToTop: true,
      article: entry.article,
      legacyArticle: entry.legacy === true,
      articles: articlesList,
    },
  };
}

export function seedGeneratedArticleList(entries = []) {
  if (!Array.isArray(entries) || !entries.length) return;
  generatedArticleList = buildArticleList(entries);
}

export function installArticleMetadata(entries, routes) {
  generatedArticleList = buildArticleList(entries);
  generatedBlogPagePaths = getBlogPagePaths(generatedArticleList.length);
  const totalPages = getBlogTotalPages(generatedArticleList.length);
  const articleRoutes = entries.map((entry) =>
    createArticleRouteRecord(entry, generatedArticleList),
  );
  return [
    ...articleRoutes,
    ...routes.map((route) => {
      if (
        !route.meta?.blogList &&
        route.name !== "blog-article" &&
        route.name !== "blog-article-locale"
      )
        return route;
      return {
        ...route,
        meta: {
          ...route.meta,
          articles: generatedArticleList,
          blogTotalPages: totalPages,
        },
      };
    }),
  ];
}

export function applyDynamicArticleRoutes(router, entries = []) {
  generatedArticleList = buildArticleList(entries);
  generatedBlogPagePaths = getBlogPagePaths(generatedArticleList.length);
  const totalPages = getBlogTotalPages(generatedArticleList.length);
  const existingPaths = new Set(router.getRoutes().map((route) => route.path));
  for (const entry of entries) {
    if (!existingPaths.has(entry.path)) {
      router.addRoute(createArticleRouteRecord(entry, generatedArticleList));
      existingPaths.add(entry.path);
    }
  }
  for (const record of router.getRoutes()) {
    if (
      record.meta?.blogList ||
      record.name === "blog-article" ||
      record.name === "blog-article-locale"
    ) {
      record.meta.articles = generatedArticleList;
      record.meta.blogTotalPages = totalPages;
    } else if (record.meta?.article) {
      record.meta.articles = generatedArticleList;
    }
  }
}
