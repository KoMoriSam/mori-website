import {
  normalizeArticleDate,
  stripMarkdown,
} from "@/core/utils/content-meta";
import {
  formatArticleTag,
  normalizeArticleTag,
} from "@/features/blog/utils/article-fields";
import { TOOLS } from "@/features/tools/catalog";
import { GAMES } from "@/features/games/catalog";
import {
  buildPrivacyMarkdown,
  buildTermsMarkdown,
  LEGAL_UPDATED_AT,
} from "@/features/legal/utils/build-legal-markdown";
import { CONTENT_TYPES } from "./site-search";

const CONTENT_TYPE_MAP = new Map(
  CONTENT_TYPES.map((type) => [type.value, type]),
);

const LEGAL_HEADING_RE = /<h2\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/gu;

export const createFilterTag = (
  contentType,
  rawValue,
  { label = "", groupPath = "", order = Number.MAX_SAFE_INTEGER } = {},
) => {
  const value = normalizeArticleTag(rawValue);
  if (!value) return null;

  return {
    key: `${contentType}:${value}`,
    value,
    label: label || formatArticleTag(value),
    contentType,
    groupPath: normalizeArticleTag(groupPath),
    order,
  };
};

export const withType = (entry, type) => {
  const definition = CONTENT_TYPE_MAP.get(type) || CONTENT_TYPE_MAP.get("blog");

  return {
    ...entry,
    type: definition.value,
    typeLabel: definition.label,
    typeIcon: entry.icon || definition.icon,
  };
};

const parseLegalSectionBlocks = (markdown, baseUrl, pageTitle) => {
  const text = String(markdown || "");
  const matches = [...text.matchAll(LEGAL_HEADING_RE)];
  if (!matches.length) return [];

  return matches.map((match, index) => {
    const id = match[1];
    const heading = stripMarkdown(match[2]);
    const bodyStart = match.index + match[0].length;
    const bodyEnd =
      index + 1 < matches.length ? matches[index + 1].index : text.length;
    const body = stripMarkdown(text.slice(bodyStart, bodyEnd));

    return {
      url: `${baseUrl}#${id}`,
      title: heading ? `${pageTitle} · ${heading}` : pageTitle,
      summary: body.slice(0, 220),
      content: `${heading}\n${body}`,
    };
  });
};

export const buildDynamicSiteEntries = ({
  t,
  localizeText,
  locale,
  projects = [],
  isModuleEnabled = () => true,
  isAuthenticated = false,
  isAdmin = false,
  announcements = [],
}) => {
  const entries = [];
  let order = 0;

  const pageFacet = (key, label, facetOrder) =>
    createFilterTag("pages", key, { label, order: facetOrder });

  const toolLabel = t("common.navigation.tools");
  const gameLabel = t("games.title");
  const projectLabel = t("common.mobileNav.projects");
  const legalLabel = t("common.search.pageGroups.legal");
  const noticeLabel = t("announcements.title");
  const accountLabel = t("common.search.pageGroups.account");

  // 1. 实用工具
  for (const tool of TOOLS) {
    const title = t(tool.titleKey);
    const summary = t(tool.descriptionKey);
    const category = t(tool.categoryKey);
    const paused = !isModuleEnabled(tool.name);
    const tag = pageFacet("tools", toolLabel, 0);

    entries.push(
      withType(
        {
          url: tool.path,
          moduleId: tool.name,
          paused,
          title,
          summary,
          content: [
            title,
            summary,
            category,
            tool.name,
            ...(tool.searchKeywords || []),
            tool.localOnly ? t("common.localOnly") : "",
          ].join(" "),
          icon: tool.icon,
          tags: [category],
          filterTags: tag ? [tag] : [],
          metadata: [],
          metadataText: "",
          date: "",
          year: "",
          catalogOrder: order++,
          contextLabel: paused ? t("common.moduleMaintenance.badge") : toolLabel,
          overviewSection: "apps",
          skipHighlightQuery: true,
        },
        "pages",
      ),
    );
  }

  // 2. 多人桌游
  for (const game of GAMES) {
    const title = t(game.titleKey);
    const summary = t(game.descriptionKey);
    const paused = !isModuleEnabled(game.id);
    const genres = (game.metadata || []).map((info) => t(info.labelKey));
    const playerRangeText = t("games.playerRange", {
      min: game.minPlayers,
      max: game.maxPlayers,
    });
    const tag = pageFacet("games", gameLabel, 1);

    entries.push(
      withType(
        {
          url: game.path,
          moduleId: game.id,
          paused,
          title,
          summary,
          content: [
            title,
            summary,
            game.id,
            playerRangeText,
            ...genres,
            ...(game.searchKeywords || []),
          ].join(" "),
          icon: game.icon,
          tags: [playerRangeText, ...genres],
          filterTags: tag ? [tag] : [],
          metadata: [],
          metadataText: "",
          date: "",
          year: "",
          catalogOrder: order++,
          contextLabel: paused ? t("common.moduleMaintenance.badge") : gameLabel,
          overviewSection: "apps",
          skipHighlightQuery: true,
        },
        "pages",
      ),
    );
  }

  // 3. 专题项目（开明标点 + 配置项目）
  const projectTag = pageFacet("projects", projectLabel, 2);
  entries.push(
    withType(
      {
        url: "/kaiming",
        title: t("kaiming.title"),
        summary: t("kaiming.description"),
        content: [
          t("kaiming.title"),
          t("kaiming.description"),
          "kaiming",
          "开明标点",
          "标点字体",
          "可变字重",
          t("kaiming.specimen"),
          t("kaiming.rhythmTitle"),
          t("kaiming.downloads"),
        ].join(" "),
        icon: "ri-font-serif",
        tags: [projectLabel],
        filterTags: projectTag ? [projectTag] : [],
        metadata: [],
        metadataText: "",
        date: "",
        year: "",
        catalogOrder: order++,
        contextLabel: projectLabel,
        overviewSection: "site",
        skipHighlightQuery: true,
      },
      "pages",
    ),
  );

  // 4. 站点公告入口与动态公告
  const noticeTag = pageFacet("announcements", noticeLabel, 3);
  entries.push(
    withType(
      {
        url: "/announcements",
        title: noticeLabel,
        summary: t("site.announcementsDescription"),
        content: `${noticeLabel} ${t("site.announcementsDescription")} 公告 通知`,
        icon: "ri-megaphone-line",
        tags: [noticeLabel],
        filterTags: noticeTag ? [noticeTag] : [],
        metadata: [],
        metadataText: "",
        date: "",
        year: "",
        catalogOrder: order++,
        contextLabel: noticeLabel,
        overviewSection: "site",
        skipHighlightQuery: true,
      },
      "pages",
    ),
  );

  // 5. 法律政策页（隐私政策 & 用户条款，支持章节精准命中）
  const legalTag = pageFacet("legal", legalLabel, 4);

  const privacyTitle = t("common.legal.privacy");
  const privacyMarkdown = buildPrivacyMarkdown({ t, locale });
  entries.push(
    withType(
      {
        url: "/privacy",
        title: privacyTitle,
        summary: t("site.privacyDescription"),
        content: stripMarkdown(privacyMarkdown),
        searchBlocks: parseLegalSectionBlocks(
          privacyMarkdown,
          "/privacy",
          privacyTitle,
        ),
        icon: "ri-shield-check-line",
        tags: [legalLabel],
        filterTags: legalTag ? [legalTag] : [],
        metadata: [],
        metadataText: "",
        date: LEGAL_UPDATED_AT,
        year: LEGAL_UPDATED_AT.slice(0, 4),
        catalogOrder: order++,
        contextLabel: legalLabel,
        overviewSection: "site",
      },
      "pages",
    ),
  );

  const termsTitle = t("common.legal.terms");
  const termsMarkdown = buildTermsMarkdown({ t, locale });
  entries.push(
    withType(
      {
        url: "/terms",
        title: termsTitle,
        summary: t("site.termsDescription"),
        content: stripMarkdown(termsMarkdown),
        searchBlocks: parseLegalSectionBlocks(
          termsMarkdown,
          "/terms",
          termsTitle,
        ),
        icon: "ri-file-text-line",
        tags: [legalLabel],
        filterTags: legalTag ? [legalTag] : [],
        metadata: [],
        metadataText: "",
        date: LEGAL_UPDATED_AT,
        year: LEGAL_UPDATED_AT.slice(0, 4),
        catalogOrder: order++,
        contextLabel: legalLabel,
        overviewSection: "site",
      },
      "pages",
    ),
  );

  // 6. 站点配置中的其他项目（不占用总览，仅检索时命中）
  for (const project of projects) {
    if (!project.enabled || project.to === "/kaiming") continue;
    const name = localizeText(project.name);
    const description = localizeText(project.description);
    entries.push(
      withType(
        {
          url: project.to || project.href,
          href: project.href || "",
          external: Boolean(project.href && !project.to),
          title: name,
          summary: description,
          content: [name, description, project.meta].filter(Boolean).join(" "),
          icon: project.icon || "ri-shapes-line",
          tags: [projectLabel],
          filterTags: projectTag ? [projectTag] : [],
          metadata: [],
          metadataText: "",
          date: "",
          year: "",
          catalogOrder: order++,
          contextLabel: projectLabel,
          skipHighlightQuery: true,
        },
        "pages",
      ),
    );
  }

  // 7. 已发布的站点公告条目（不占用总览，仅检索或浏览页面时命中）
  for (const item of announcements) {
    const date = normalizeArticleDate(item.startsAt);
    entries.push(
      withType(
        {
          url: `/announcements/${encodeURIComponent(item.id)}`,
          title: item.title,
          summary: item.summary,
          content: `${item.title} ${item.summary} ${stripMarkdown(item.body)}`,
          icon: "ri-megaphone-line",
          tags: [noticeLabel],
          filterTags: noticeTag ? [noticeTag] : [],
          metadata: [],
          metadataText: "",
          date,
          year: date.slice(0, 4),
          catalogOrder: order++,
          contextLabel: noticeLabel,
        },
        "pages",
      ),
    );
  }

  // 8. 账户与管理入口（仅登录/管理员可搜，不占用默认总览）
  const accountTag = pageFacet("account", accountLabel, 5);
  if (isAuthenticated) {
    for (const item of [
      {
        url: "/account",
        title: t("legal.common.accountSettings"),
        summary: t("common.search.pageDescriptions.account"),
        icon: "ri-user-settings-line",
        keywords: "account 账户 个人资料 头像 UID",
      },
      {
        url: "/account/preferences",
        title: t("common.search.pageTitles.preferences"),
        summary: t("common.search.pageDescriptions.preferences"),
        icon: "ri-sliders-horizontal",
        keywords: "preferences 偏好 主题 语言 云同步",
      },
      {
        url: "/account/privacy",
        title: t("legal.common.accountPrivacy"),
        summary: t("common.search.pageDescriptions.accountPrivacy"),
        icon: "ri-shield-user-line",
        keywords: "privacy 隐私 导出 备份 Cookie",
      },
      {
        url: "/account/security",
        title: t("common.search.pageTitles.security"),
        summary: t("common.search.pageDescriptions.security"),
        icon: "ri-lock-password-line",
        keywords: "security 安全 密码 Passkey 设备",
      },
    ]) {
      entries.push(
        withType(
          {
            url: item.url,
            title: item.title,
            summary: item.summary,
            content: `${item.title} ${item.summary} ${item.keywords}`,
            icon: item.icon,
            tags: [accountLabel],
            filterTags: accountTag ? [accountTag] : [],
            metadata: [],
            metadataText: "",
            date: "",
            year: "",
            catalogOrder: order++,
            contextLabel: accountLabel,
            skipHighlightQuery: true,
          },
          "pages",
        ),
      );
    }
  }

  if (isAdmin) {
    entries.push(
      withType(
        {
          url: "/admin",
          title: t("common.search.pageTitles.admin"),
          summary: t("common.search.pageDescriptions.admin"),
          content: `${t("common.search.pageTitles.admin")} ${t("common.search.pageDescriptions.admin")} admin 管理后台 站点管理`,
          icon: "ri-dashboard-3-line",
          tags: [accountLabel],
          filterTags: accountTag ? [accountTag] : [],
          metadata: [],
          metadataText: "",
          date: "",
          year: "",
          catalogOrder: order++,
          contextLabel: accountLabel,
          skipHighlightQuery: true,
        },
        "pages",
      ),
    );
  }

  return entries;
};
