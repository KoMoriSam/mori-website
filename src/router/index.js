import { gameRoutes } from "./game-routes";
import { getAnnouncementListScroll } from "@/features/announcements/utils/list-state";
import { getBlogListScroll } from "@/features/blog/utils/list-scroll";
import {
  installModalHistoryDispatcher,
  isModalFallbackRestoring,
} from "@/core/utils/layout/modal-history";
import { getNavbarScrollOffset } from "@/core/utils/layout/navbar";

const testRoutes = import.meta.env.DEV
  ? (await import("./test-routes")).testRoutes
  : [];

installModalHistoryDispatcher();

const announcementsPage = {
  component: () => import("@/features/announcements/views/Announcements.vue"),
  meta: { title: "站点公告 | 远方之森", localeGroups: ["announcements"] },
};

export const routes = [
  {
    path: "/",
    name: "home",
    component: () => import("@/features/home/views/Home.vue"),
    meta: {
      title: "主页 | 远方之森",
      navName: "home",
      localeGroups: ["home", "tools", "games", "kaiming", "novel", "reader"],
    },
  },
  {
    path: "/home",
    redirect: () => ({
      name: "home",
    }),
  },
  {
    path: "/blog",
    name: "blog",
    component: () => import("@/features/blog/views/Blog.vue"),
    meta: {
      title: "博客 | 远方之森",
      navName: "blog",
      blogList: true,
      catalogSearch: true,
      localeGroups: ["blog", "reader"],
    },
  },
  {
    path: "/blog/page/:page(\\d+)",
    name: "blog-page",
    component: () => import("@/features/blog/views/Blog.vue"),
    meta: {
      title: "博客 | 远方之森",
      navName: "blog",
      blogList: true,
      catalogSearch: true,
      localeGroups: ["blog", "reader"],
    },
  },
  {
    path: "/changelog",
    name: "changelog",
    component: () => import("@/features/site/views/Changelog.vue"),
    meta: {
      title: "更新日志 | 远方之森",
      catalogSearch: true,
      localeGroups: ["changelog"],
    },
  },
  {
    path: "/announcements",
    name: "announcements",
    ...announcementsPage,
    meta: { ...announcementsPage.meta, catalogSearch: true },
  },
  {
    path: "/announcements/:announcementId",
    name: "announcement-detail",
    ...announcementsPage,
  },
  {
    path: "/admin",
    component: () => import("@/features/admin/views/Admin.vue"),
    meta: {
      title: "站点管理 | 远方之森",
      adminLayout: true,
      hideToTop: true,
      localeGroups: ["admin", "announcements", "home"],
    },
    children: [
      { path: "", name: "admin" },
      { path: "announcements", name: "admin-announcements" },
      { path: "users", name: "admin-users" },
      { path: "site-config", name: "admin-site-config" },
      { path: "analytics", name: "admin-analytics" },
      { path: "comments", name: "admin-comments" },
      { path: "games", name: "admin-games" },
      { path: "system", name: "admin-system" },
      { path: "audit", name: "admin-audit" },
    ],
  },
  {
    path: "/account",
    component: () => import("@/features/account/views/Account.vue"),
    meta: {
      title: "账户设置 | 远方之森",
      hideToTop: true,
      sectionNav: true,
      localeGroups: ["account", "reader"],
    },
    children: [
      { path: "", name: "account" },
      { path: "preferences", name: "preferences" },
      { path: "privacy", name: "privacy" },
      { path: "security", name: "security" },
    ],
  },
  {
    path: "/licenses",
    name: "licenses",
    component: () => import("@/features/legal/views/Licenses.vue"),
    meta: {
      title: "开源许可与第三方声明 | 远方之森",
      localeGroups: ["licenses", "legal", "reader"],
    },
  },
  {
    path: "/privacy",
    name: "privacy-policy",
    component: () => import("@/features/legal/views/PrivacyPolicy.vue"),
    meta: {
      title: "隐私政策 | 远方之森",
      localeGroups: ["legal", "reader"],
    },
  },
  {
    path: "/terms",
    name: "terms",
    component: () => import("@/features/legal/views/TermsOfService.vue"),
    meta: {
      title: "用户条款 | 远方之森",
      localeGroups: ["legal", "reader"],
    },
  },
  {
    path: "/blog/:articleId/:locale",
    name: "blog-article-locale",
    component: () => import("@/features/blog/views/Blog.vue"),
    meta: {
      title: "博客 | 远方之森",
      navName: "blog",
      localeGroups: ["blog", "reader"],
    },
  },
  {
    path: "/blog/:articleId",
    name: "blog-article",
    component: () => import("@/features/blog/views/Blog.vue"),
    meta: {
      title: "博客 | 远方之森",
      navName: "blog",
      localeGroups: ["blog", "reader"],
    },
  },
  {
    path: "/novel",
    name: "novel",
    component: () => import("@/features/novel/views/Novel.vue"),
    meta: {
      title: "《向远方》 | 远方之森",
      navName: "novel",
      localeGroups: ["novel", "reader"],
    },
  },
  {
    path: "/novel/:volumeSlug/:chapterSlug?",
    name: "novel-reader",
    component: () => import("@/features/novel/views/Novel.vue"),
    meta: {
      title: "《向远方》 | 远方之森",
      navName: "novel",
      localeGroups: ["novel", "reader"],
    },
  },
  {
    path: "/tools",
    name: "tools",
    component: () => import("@/features/tools/views/Tools.vue"),
    meta: {
      title: "工具集 | 远方之森",
      navName: "tools",
      catalogSearch: true,
      localeGroups: ["tools"],
    },
  },
  {
    path: "/games",
    name: "games",
    component: () => import("@/features/games/views/Games.vue"),
    meta: {
      title: "游戏 | 远方之森",
      navName: "games",
      catalogSearch: true,
      localeGroups: ["games"],
    },
  },
  ...gameRoutes,
  {
    path: "/tools/server-status",
    name: "server-status",
    component: () => import("@/features/tools/views/ServerStatus.vue"),
    meta: {
      title: "Minecraft 服务器状态 | 远方之森",
      navName: "tools",
      moduleId: "server-status",
      localeGroups: ["server-status"],
    },
  },
  {
    path: "/tools/sinhala-font-converter",
    name: "sinhala-font-converter",
    component: () => import("@/features/tools/views/SinhalaFontConverter.vue"),
    meta: {
      title: "僧伽罗字体编码转换器 | 远方之森",
      navName: "tools",
      moduleId: "sinhala-font-converter",
      localeGroups: ["sinhala-font-converter"],
    },
  },
  {
    path: "/tools/image-converter",
    name: "image-converter",
    component: () => import("@/features/tools/views/ImageConverter.vue"),
    meta: {
      title: "图片格式转换 | 远方之森",
      navName: "tools",
      moduleId: "image-converter",
      localeGroups: ["image-converter"],
    },
  },
  {
    path: "/kaiming",
    name: "kaiming",
    component: () => import("@/features/kaiming/views/Kaiming.vue"),
    meta: { title: "开明标点 | 远方之森", localeGroups: ["kaiming"] },
  },
  // 仅开发环境动态载入，生产入口不包含测试组件与 Markdown 示例正文。
  ...testRoutes,
  {
    path: "/:pathMatch(.*)*",
    name: "NotFound",
    component: () => import("@/features/site/views/NotFound.vue"),
    meta: { title: "404! | 远方之森", localeGroups: ["not-found"] },
  },
];

export function scrollBehavior(to, from, savedPosition) {
  if (isModalFallbackRestoring()) return false;
  if (savedPosition) return savedPosition;
  if (
    to.meta.blogList &&
    !to.hash &&
    (from.params.articleId || from.meta.article)
  ) {
    const position = getBlogListScroll(to);
    if (position) return position;
  }
  if (
    to.name === "announcements" &&
    !to.hash &&
    from.name === "announcement-detail"
  ) {
    const position = getAnnouncementListScroll();
    if (position) return position;
  }
  if (to.hash && !import.meta.env.SSR) {
    const rawHash = to.hash.slice(1);
    let anchorId = rawHash;

    try {
      anchorId = decodeURIComponent(rawHash);
    } catch {
      // 非法转义交给原始 ID 尝试匹配。
    }

    const target =
      document.getElementById(anchorId) || document.getElementById(rawHash);
    if (target) return { el: target, top: getNavbarScrollOffset() };
  }
  const articleId = (route) =>
    String(route.params.articleId || route.meta.article?.id || "");
  if (articleId(to) && articleId(to) === articleId(from)) return false;
  if (to.path !== from.path) return { top: 0 };
  return false;
}
