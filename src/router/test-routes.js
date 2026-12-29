import { TEST_SECTIONS } from "@/features/playground/sections";
import { MARKDOWN_SAMPLES } from "@/features/playground/fixtures/markdown-samples";

const localeGroups = [
  "account",
  "admin",
  "announcements",
  "avalon",
  "blog",
  "fogport",
  "games",
  "image-converter",
  "novel",
  "reader",
  "server-status",
  "sinhala-font-converter",
  "tools",
];

const TEST_SECTION_COMPONENTS = {
  "auth-states": () => import("@/features/playground/views/AuthStates.vue"),
  "site-chrome": () => import("@/features/playground/views/SiteChrome.vue"),
  "page-layout": () => import("@/features/playground/views/PageLayout.vue"),
  routing: () => import("@/features/playground/views/Routing.vue"),
  toast: () => import("@/features/playground/views/Toast.vue"),
  modal: () => import("@/features/playground/views/Modal.vue"),
  "announcement-modal": () => import("@/features/playground/views/AnnouncementModal.vue"),
  markdown: () => import("@/features/playground/views/Markdown.vue"),
  "markdown-editor": () =>
    import("@/features/playground/views/MarkdownEditor.vue"),
  comments: () => import("@/features/playground/views/Comments.vue"),
  rss: () => import("@/features/playground/views/Rss.vue"),
  "mobile-reader": () => import("@/features/playground/views/MobileReader.vue"),
  "number-controller": () => import("@/features/playground/views/NumberController.vue"),
  loading: () => import("@/features/playground/views/Loading.vue"),
  pagination: () => import("@/features/playground/views/Pagination.vue"),
  codeblock: () => import("@/features/playground/views/CodeBlock.vue"),
  "to-top": () => import("@/features/playground/views/ToTop.vue"),
  "click-limit": () => import("@/features/playground/views/ClickLimit.vue"),
  "image-load": () => import("@/features/playground/views/ImageLoad.vue"),
  "reader-share": () => import("@/features/playground/views/ReaderShare.vue"),
  storage: () => import("@/features/playground/views/Storage.vue"),
  environment: () => import("@/features/playground/views/Environment.vue"),
  api: () => import("@/features/playground/views/Api.vue"),
};

export const testRoutes = [
  {
    path: "/test",
    name: "test",
    component: () => import("@/features/playground/views/Test.vue"),
    meta: { title: "测试 | 远方之森", localeGroups },
  },
  ...TEST_SECTIONS.map((section) => ({
    path: `/test/${section.id}`,
    name: section.id,
    component: TEST_SECTION_COMPONENTS[section.id],
    meta: {
      title: `${section.title}测试 | 远方之森`,
      navName: "test",
      localeGroups,
    },
  })),
  ...MARKDOWN_SAMPLES.map(({ slug, name }) => ({
    path: `/test/markdown/${slug}`,
    name: slug,
    component: TEST_SECTION_COMPONENTS.markdown,
    meta: {
      title: `${name} | Markdown 测试`,
      navName: "test",
      localeGroups,
    },
  })),
];
