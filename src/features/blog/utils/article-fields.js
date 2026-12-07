import {
  normalizeArticleDate,
  normalizeArticleText,
  splitArticleHighlight,
} from "@/core/utils/content-meta";

export { normalizeArticleDate, normalizeArticleText };

export const normalizeArticleTag = (tag) => {
  return String(tag || "")
    .split("/")
    .map((item) => item.trim())
    .filter(Boolean)
    .join("/");
};

export const formatArticleTag = (tag) => {
  return normalizeArticleTag(tag).replaceAll("/", " / ");
};

export const normalizeArticleTags = (tags) => {
  const values = Array.isArray(tags) ? tags : tags ? [tags] : [];

  return [...new Set(values.map(normalizeArticleTag).filter(Boolean))];
};

export const getNormalizedTagSegments = (tag) => {
  return normalizeArticleTag(tag)
    .split("/")
    .map(normalizeArticleText)
    .filter(Boolean);
};

const getSearchTerms = (keyword) => {
  return normalizeArticleText(keyword).split(" ").filter(Boolean);
};

const getArticleSearchFields = (article) => {
  const tags = normalizeArticleTags(article?.tags);

  return {
    title: normalizeArticleText(article?.title),
    tags,
    normalizedTags: tags.map(normalizeArticleText),
    summary: normalizeArticleText(article?.summary),
    content: normalizeArticleText(article?.content),
    metadata: normalizeArticleText(
      [
        article?.metadataText,
        ...(Array.isArray(article?.aliases)
          ? article.aliases
          : [article?.aliases]),
      ]
        .filter(Boolean)
        .join(" "),
    ),
  };
};

export const getArticleSearchScore = (article, keyword) => {
  const query = normalizeArticleText(keyword);
  const terms = getSearchTerms(query);

  if (!terms.length) return 0;

  const fields = getArticleSearchFields(article);
  const searchableText = [
    fields.title,
    ...fields.normalizedTags,
    fields.summary,
    fields.content,
    fields.metadata,
  ].join(" ");

  if (!terms.every((term) => searchableText.includes(term))) {
    return Number.NEGATIVE_INFINITY;
  }

  let score = 0;

  if (fields.title === query) {
    score += 1200;
  } else if (fields.title.startsWith(query)) {
    score += 500;
  } else if (fields.title.includes(query)) {
    score += 300;
  }

  for (const term of terms) {
    if (fields.title.includes(term)) score += 160;

    for (const tag of fields.normalizedTags) {
      if (tag === term) score += 70;
      else if (tag.includes(term)) score += 35;
    }

    if (fields.summary.includes(term)) score += 12;
    if (fields.metadata.includes(term)) score += 8;
    if (fields.content.includes(term)) score += 3;
  }

  return score;
};
