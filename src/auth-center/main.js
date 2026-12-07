import "remixicon/fonts/remixicon.css";
import "@/assets/main.css";
import { createPinia } from "pinia";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import { createLocaleService } from "@/i18n";
import App from "./App.vue";
import Login from "./views/Login.vue";
import Register from "./views/Register.vue";
import ForgotPassword from "./views/ForgotPassword.vue";
import CompleteAccount from "./views/CompleteAccount.vue";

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

const router = createRouter({
  history: createWebHistory(import.meta.env.DEV ? "/auth-center/" : "/"),
  routes: [
    { path: "/", redirect: "/login" },
    { path: "/login", name: "login", component: Login },
    { path: "/register", name: "register", component: Register },
    { path: "/forgot-password", name: "forgot-password", component: ForgotPassword },
    { path: "/reset-password", redirect: "/forgot-password" },
    { path: "/complete", name: "complete", component: CompleteAccount },
    { path: "/verify-email", redirect: "/login" },
    { path: "/:pathMatch(.*)*", redirect: "/login" },
  ],
});

const pinia = createPinia();
const localeService = createLocaleService({ loaders: authMessageLoaders });

const app = createApp(App);
app.use(pinia);
app.use(router);
app.use(localeService);

void (async () => {
  await Promise.all([
    router.isReady(),
    localeService.loadRoute({ meta: { localeGroups: ["auth-center", "account"] } }),
  ]);
  app.mount("#auth-app");
})();
