import "@/assets/auth-center.css";
import { createPinia } from "pinia";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import { createBaseLocaleService } from "@/i18n/core";
import App from "./App.vue";
import Login from "./views/Login.vue";

const rawAuthLoaders = import.meta.glob(
  [
    "../i18n/messages/*/common.json",
    "../i18n/messages/*/auth-center.json",
    "../i18n/messages/*/account.json",
    "!../i18n/messages/zh-CN/common.json",
  ],
  { import: "default" },
);

const authMessageLoaders = Object.fromEntries(
  Object.entries(rawAuthLoaders).map(([path, loader]) => [
    path.replace("../i18n/", "./"),
    loader,
  ]),
);

const authBase =
  import.meta.env.BASE_URL !== "/"
    ? import.meta.env.BASE_URL
    : import.meta.env.DEV
      ? "/auth-center/"
      : "/";

const router = createRouter({
  history: createWebHistory(authBase),
  routes: [
    { path: "/", redirect: "/login" },
    { path: "/login", name: "login", component: Login },
    {
      path: "/register",
      name: "register",
      component: () => import("./views/Register.vue"),
    },
    {
      path: "/forgot-password",
      name: "forgot-password",
      component: () => import("./views/ForgotPassword.vue"),
    },
    { path: "/reset-password", redirect: "/forgot-password" },
    {
      path: "/complete",
      name: "complete",
      component: () => import("./views/CompleteAccount.vue"),
    },
    { path: "/verify-email", redirect: "/login" },
    { path: "/:pathMatch(.*)*", redirect: "/login" },
  ],
});

const pinia = createPinia();
const localeService = createBaseLocaleService({ loaders: authMessageLoaders });

const app = createApp(App);
app.use(pinia);
app.use(router);
app.use(localeService);

if (import.meta.env.DEV) {
  void import("@/assets/font/core-fonts.css").catch(() => {});
}

void (async () => {
  await Promise.all([
    router.isReady(),
    localeService.loadRoute({
      meta: { localeGroups: ["auth-center", "account"] },
    }),
  ]);
  app.mount("#auth-app");
  document
    .querySelectorAll('link[data-async-style][media="print"]')
    .forEach((link) => {
      link.media = "all";
    });
  if (!import.meta.env.DEV && !document.querySelector("link[data-core-fonts]")) {
    // Fallback when served without build-injected core-fonts link.
    void import("@/assets/font/core-fonts.css").catch(() => {});
  }
})();
