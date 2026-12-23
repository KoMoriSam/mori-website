import { useArticleApi } from "@/features/blog/api";
import { resolveArticleVersion } from "@/features/blog/utils/article-versions";
import {
  createMarkdownMetadata,
  metadataSearchText,
} from "@/features/markdown/utils/frontmatter-metadata";

const blogSearchPromises = new Map();

export const createBlogMetadata = (frontmatter) => {
  const searchableMetadata = createMarkdownMetadata(frontmatter, [
    "date",
    "created",
    "modified",
    "length",
    "aliases",
  ]).filter((item) => item.key !== "type");

  return {
    metadata: searchableMetadata.filter(
      (item) => !["created", "modified", "aliases", "license"].includes(item.key),
    ),
    metadataText: metadataSearchText(searchableMetadata),
  };
};

export const fetchBlogSearchArticles = async (locale = "zh-CN") => {
  let blogSearchPromise = blogSearchPromises.get(locale);
  if (blogSearchPromise) return blogSearchPromise;

  blogSearchPromise = (async () => {
    const { fetchArticleList, fetchArticleDocument } = useArticleApi();
    const articles = await fetchArticleList();

    return Promise.all(
      articles.map(async (article) => {
        try {
          const document = article?.path
            ? await fetchArticleDocument(article.path, { contentHash: article.contentHash })
            : { attributes: {}, content: "" };
          const frontmatter = {
            ...article,
            ...document.attributes,
          };
          const { metadata, metadataText } = createBlogMetadata(frontmatter);
          let translations = article.translations;
          const selectedLocale = resolveArticleVersion(article, locale).lang;
          if (translations?.[selectedLocale]) {
            const translation = translations[selectedLocale];
            const localized = await fetchArticleDocument(translation.path, { contentHash: translation.contentHash });
            translations = { ...translations, [selectedLocale]: { ...translation, content: localized.content } };
          }

          return {
            ...article,
            translations,
            content: document.content,
            frontmatter,
            metadata,
            metadataText,
          };
        } catch (error) {
          console.warn(
            `加载文章搜索正文失败（${article?.id || article?.path || "unknown"}）：`,
            error,
          );
          const frontmatter = { ...article };
          const { metadata, metadataText } = createBlogMetadata(frontmatter);

          return {
            ...article,
            content: "",
            frontmatter,
            metadata,
            metadataText,
          };
        }
      }),
    );
  })();
  blogSearchPromises.set(locale, blogSearchPromise);

  try {
    return await blogSearchPromise;
  } catch (error) {
    blogSearchPromises.delete(locale);
    throw error;
  }
};
