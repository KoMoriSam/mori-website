import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { stripMarkdown } from "@/core/utils/content-meta";
import {
  formatArticleTag,
  normalizeArticleDate,
  normalizeArticleTag,
  normalizeArticleTags,
} from "@/features/blog/utils/article-fields";
import { createBlogMetadata, fetchBlogSearchArticles } from "@/features/blog/search";
import { resolveArticleVersion } from "@/features/blog/utils/article-versions";
import { useChapterApi } from "@/features/novel/api";
import { fetchChangelogWithFallback } from "@/features/site/changelog-api";
import { typeText } from "@/features/site/utils/type-changelog";
import { createLicenseAnchor } from "@/features/site/utils/create-license-anchor";
import {
  createMarkdownMetadata,
  metadataSearchText,
} from "@/features/markdown/utils/frontmatter-metadata";
import { createMarkdownSearchBlocks } from "@/features/markdown/utils/search-anchors";
import { CONTENT_TYPES } from "./utils/site-search";

export { CONTENT_TYPES };

const CONTENT_TYPE_MAP = new Map(
  CONTENT_TYPES.map((type) => [type.value, type]),
);

const globalSearchPromises = new Map();

const createLocalMarkdownSearchBlocks = ({
  content,
  baseUrl,
  title,
}) => {
  const pages = [content];

  return pages.flatMap((pageContent) =>
    createMarkdownSearchBlocks(pageContent).map((block) => {
      const sectionTitle = stripMarkdown(block.heading);
      const url = `${baseUrl}#${block.id}`;

      return {
        url,
        title:
          sectionTitle && sectionTitle !== title
            ? `${title} · ${sectionTitle}`
            : title,
        summary: stripMarkdown(block.content).slice(0, 280),
        content: block.content,
      };
    }),
  );
};

const createFilterTag = (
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

const withType = (entry, type) => {
  const definition = CONTENT_TYPE_MAP.get(type) || CONTENT_TYPE_MAP.get("blog");

  return {
    ...entry,
    type: definition.value,
    typeLabel: definition.label,
    typeIcon: definition.icon,
  };
};

const fetchBlogEntries = async (locale) => {
  const articles = (await fetchBlogSearchArticles(locale)).map((article) => resolveArticleVersion(article, locale));

  return articles.map((article, catalogOrder) => {
    const id = String(article?.id || "").trim();
    const date = normalizeArticleDate(article?.date);
    const tags = normalizeArticleTags(article?.tags);
    const filterTags = tags
      .map((tag) => {
        const segments = tag.split("/").filter(Boolean);

        return createFilterTag("blog", tag, {
          label: formatArticleTag(tag),
          groupPath: segments.length > 1 ? segments.slice(0, -1).join("/") : "",
        });
      })
      .filter(Boolean);
    const { metadata, metadataText } = Array.isArray(article?.metadata)
      ? {
          metadata: article.metadata,
          metadataText: String(article.metadataText || ""),
        }
      : createBlogMetadata(article);

    const url = article.routePath || "/blog";
    const title = String(article?.title || "未命名文章");

    return withType(
      {
        url,
        articleId: id,
        lang: article.lang || article.sourceLocale || "zh-CN",
        title,
        summary: String(article?.summary || ""),
        content: String(article?.content || ""),
        searchBlocks: createLocalMarkdownSearchBlocks({
          content: article?.content,
          baseUrl: url,
          title,
        }),
        tags,
        filterTags,
        metadata,
        metadataText,
        date,
        year: date.slice(0, 4),
        catalogOrder,
      },
      "blog",
    );
  });
};

const fetchNovelEntries = async () => {
  const { fetchChapters } = useChapterApi();
  const chaptersByVolume = await fetchChapters();
  if (!moriSession.canReadNovel) throw new Error("LOGIN_REQUIRED");
  let catalogOrder = 0;
  const chapters = Object.values(chaptersByVolume || {}).flatMap(
    (volume, volumeOrder) => {
      const volumeTitle = String(volume?.volumeInfo?.title || "").trim();

      return (Array.isArray(volume?.chapters) ? volume.chapters : []).map(
        (chapter) => ({
          ...chapter,
          volumeTitle,
          volumeOrder,
          catalogOrder: catalogOrder++,
        }),
      );
    },
  );

  return chapters.map((chapter) => {
    const uploadDate = normalizeArticleDate(chapter?.uploadDate);
    const modifiedDate = normalizeArticleDate(chapter?.modifiedDate);
    const date = modifiedDate || uploadDate;
    const uuid = String(chapter?.uuid || "").trim();
    const { volumeTitle } = chapter;
    const volumeFacet = createFilterTag("novel", volumeTitle, {
      label: volumeTitle,
      order: chapter.volumeOrder,
    });
    const metadata = createMarkdownMetadata(chapter, [
      "uploadDate",
      "modifiedDate",
      "length",
    ]);
    const url = uuid ? `/novel/${encodeURIComponent(uuid)}` : "/novel";
    const title = String(chapter?.title || "未命名章节");

    return withType(
      {
        url,
        title,
        summary: volumeTitle || "《向远方》",
        content: "",
        tags: volumeTitle ? [volumeTitle] : [],
        filterTags: volumeFacet ? [volumeFacet] : [],
        metadata,
        metadataText: metadataSearchText(metadata),
        uploadDate,
        modifiedDate,
        date,
        year: date.slice(0, 4),
        catalogOrder: chapter.catalogOrder,
      },
      "novel",
    );
  });
};

export const fetchNovelSearchCatalog = async () => {
  if (!moriSession.canReadNovel) throw new Error("LOGIN_REQUIRED");
  const revision = moriSession.revision;
  const entries = await fetchNovelEntries();
  if (!moriSession.canReadNovel || revision !== moriSession.revision) throw new Error("LOGIN_REQUIRED");
  return entries;
};

const fetchChangelogEntries = async () => {
  const { payload } = await fetchChangelogWithFallback();

  return payload.items.map((item, catalogOrder) => {
    const version = item.version;
    const changeTypes = item.groups.map((group) => group.type);
    const typeLabels = changeTypes.map(typeText);
    const filterTags = changeTypes
      .map((type, index) =>
        createFilterTag("changelog", type, {
          label: typeLabels[index],
        }),
      )
      .filter(Boolean);
    const date = normalizeArticleDate(item?.date);
    const content = [
      version,
      item?.date,
      ...typeLabels,
      item.intro,
      ...item.groups.map((group) => group.markdown),
      item?.note,
      item?.warning,
    ]
      .filter(Boolean)
      .join(" ");

    return withType(
      {
        url: `/changelog#version-${encodeURIComponent(version)}`,
        title: `${version}`,
        summary: item.summary,
        content,
        tags: typeLabels,
        filterTags,
        metadata: [],
        metadataText: "",
        date,
        year: date.slice(0, 4),
        catalogOrder,
      },
      "changelog",
    );
  });
};

const createLicenseSearchEntry = ({
  url,
  title,
  summary,
  content,
  tags = [],
  metadata = [],
  catalogOrder,
}) => {
  const filterTags = tags
    .map((tag) =>
      createFilterTag("licenses", tag, {
        label: tag,
      }),
    )
    .filter(Boolean);

  return withType(
    {
      url,
      title,
      summary,
      content,
      tags,
      filterTags,
      metadata,
      metadataText: metadataSearchText(metadata),
      date: "",
      year: "",
      catalogOrder,
    },
    "licenses",
  );
};

const fetchLicenseEntries = async () => {
  const { default: licenseData } = await import("@/router/license-data");
  const entries = [
    createLicenseSearchEntry({
      url: "/licenses#notices",
      title: "开源许可与第三方声明",
      summary: "第三方库、字体、图标、图片与其他内容的许可范围和权利声明。",
      content: [
        licenseData.noticesMarkdownZh,
        licenseData.noticesMarkdownEn,
      ].join("\n\n"),
      tags: ["第三方声明"],
      catalogOrder: 0,
    }),
    createLicenseSearchEntry({
      url: "/licenses#project-license",
      title: "项目 MIT License",
      summary: "本仓库原创软件源代码适用的 MIT License。",
      content: licenseData.projectLicense,
      tags: ["MIT"],
      catalogOrder: 1,
    }),
  ];

  licenseData.dependencyNotices.forEach((dependency, index) => {
    const declaredLicense = String(
      dependency.declaredLicense || "not declared",
    );
    const metadata = [
      {
        key: "license",
        label: "许可证",
        value: declaredLicense,
        icon: "ri-file-shield-2-line",
      },
    ];
    const licenseText = dependency.licenseFiles
      .flatMap((license) => [license.name, license.text])
      .join("\n\n");

    entries.push(
      createLicenseSearchEntry({
        url: `/licenses#${createLicenseAnchor(
          "dependency",
          dependency.name,
          dependency.version,
        )}`,
        title: `${dependency.name}@${dependency.version}`,
        summary: `${declaredLicense} · ${dependency.source}`,
        content: [
          dependency.name,
          dependency.version,
          declaredLicense,
          dependency.source,
          licenseText,
        ].join("\n"),
        tags: declaredLicense === "not declared" ? [] : [declaredLicense],
        metadata,
        catalogOrder: index + 2,
      }),
    );
  });

  licenseData.supplementalLicenses.forEach((license, index) => {
    entries.push(
      createLicenseSearchEntry({
        url: `/licenses#${createLicenseAnchor("supplemental", license.name)}`,
        title: license.name,
        summary: "字体、图标或其他第三方内容的补充许可证文件。",
        content: license.text,
        tags: ["补充许可"],
        catalogOrder: licenseData.dependencyNotices.length + index + 2,
      }),
    );
  });

  return entries;
};

export const fetchGlobalSearchIndex = async (locale = "zh-CN") => {
  let globalSearchPromise = globalSearchPromises.get(locale);
  if (globalSearchPromise) return globalSearchPromise;

  globalSearchPromise = (async () => {
    const sources = await Promise.allSettled([
      fetchBlogEntries(locale),
      fetchChangelogEntries(),
      fetchLicenseEntries(),
    ]);
    const entries = sources.flatMap((source) =>
      source.status === "fulfilled" ? source.value : [],
    );

    if (!entries.length) {
      throw new Error("没有可用的检索内容");
    }

    return entries;
  })();
  globalSearchPromises.set(locale, globalSearchPromise);

  try {
    return await globalSearchPromise;
  } catch (error) {
    globalSearchPromises.delete(locale);
    throw error;
  }
};
