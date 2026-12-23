import { moduleKeys } from "../../../shared/site-config.js";
import { HOME_SLIDES_DEFAULTS } from "./home-slides.js";
import { PROJECTS } from "./projects.js";

export const siteConfigDefaults = {
  site: {
    homeStatusNote: { enabled: false, label: "", text: "", href: "" },
    topBanner: {
      enabled: false,
      tone: "info",
      text: "",
      href: "",
      dismissible: true,
    },
    wechat: { enabled: true, hint: "" },
    footerCopyright: "© 2025–2026 KoMoriSam",
  },
  tools: { defaultMinecraftServer: import.meta.env.VITE_SERVER_ADDRESS ?? "" },
  modules: Object.fromEntries(
    moduleKeys.map((key) => [key, { enabled: true, notice: "" }]),
  ),
  socials: {
    github: { enabled: true, href: "https://github.com/KoMoriSam" },
    bilibili: { enabled: true, href: "https://space.bilibili.com/71104942" },
    weibo: { enabled: true, href: "https://weibo.com/u/5281976456" },
    qq: { enabled: true, href: "https://qm.qq.com/q/eYk72ol3qg" },
  },
  emails: {
    contact: { enabled: true, address: "contact@komori.cc" },
    feedback: { enabled: true, address: "feedback@komori.cc" },
    issue: { enabled: true, address: "issue@komori.cc" },
    security: { enabled: true, address: "security@komori.cc" },
    copyright: { enabled: true, address: "copyright@komori.cc" },
  },
  projects: PROJECTS,
  homeSlides: HOME_SLIDES_DEFAULTS,
};
