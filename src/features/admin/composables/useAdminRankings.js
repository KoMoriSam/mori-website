import { onMounted, shallowRef } from "vue";
import { useArticleApi } from "@/features/blog/api";
import { useChapterApi } from "@/features/novel/api";
import { useCommentCountsStore } from "@/features/comments/counts-store";
import { getArticlePath, getSourceLocale } from "@/features/blog/utils/article-versions";
import { getChapterContextTitle } from "@/features/novel/utils/format-label";

export function useAdminRankings({ withComments = false } = {}) {
  const articles = shallowRef(new Map());
  const novels = shallowRef(new Map());
  const volumes = shallowRef([]);
  const commentCounts = withComments ? useCommentCountsStore() : null;

  onMounted(async () => {
    const [articleIndex, volumeData] = await Promise.allSettled([
      useArticleApi().fetchArticleList(),
      useChapterApi().fetchChapters(),
    ]);
    if (articleIndex.status === "fulfilled") {
      articles.value = new Map(articleIndex.value.map((article) => [
        article.id,
        {
          id: article.id,
          label: article.title,
          to: getArticlePath(article, getSourceLocale(article)),
          discussionTerm: article.id,
        },
      ]));
      if (commentCounts) {
        void commentCounts.loadContentCommentTotals(
          "article",
          articleIndex.value.map((article) => ({ contentId: article.id, discussionTerm: article.id })),
        );
      }
    }
    if (volumeData.status === "fulfilled") {
      const entries = Object.entries(volumeData.value);
      const chapterList = [];
      volumes.value = entries.map(([key, { volumeInfo, chapters }]) => {
        const volumeTitle = volumeInfo.title || key;
        for (const chapter of chapters) {
          chapterList.push([chapter.uuid, {
            id: chapter.uuid,
            label: [volumeTitle, chapter.title].filter(Boolean).join(" · "),
            volumeKey: key,
            volumeTitle,
            to: "/novel/" + encodeURIComponent(chapter.uuid),
            discussionTerm: getChapterContextTitle(chapter),
          }]);
        }
        return { id: key, label: volumeTitle, chapterIds: chapters.map((chapter) => chapter.uuid) };
      });
      novels.value = new Map(chapterList);
      if (commentCounts) {
        void commentCounts.loadContentCommentTotals(
          "novel",
          chapterList
            .map(([, item]) => ({ contentId: item.id, discussionTerm: item.discussionTerm }))
            .filter(({ contentId, discussionTerm }) => contentId && discussionTerm),
        );
      }
    }
  });

  const commentsFor = (sourceType, id) =>
    commentCounts ? commentCounts.getContentCommentTotal(sourceType, id) : null;

  const resolve = (rows, kind, { includeZero = false } = {}) => {
    const catalog = kind === "articles" ? articles.value : novels.value;
    const sourceType = kind === "articles" ? "article" : "novel";
    const seen = new Set();
    const mapped = rows.map((row) => {
      seen.add(row.id);
      return {
        ...row,
        kind,
        label: row.id,
        ...catalog.get(row.id),
        comments: commentsFor(sourceType, row.id),
      };
    });
    if (!includeZero) return mapped;
    for (const [id, entry] of catalog) {
      if (seen.has(id)) continue;
      mapped.push({
        id,
        reads: 0,
        kind,
        ...entry,
        comments: commentsFor(sourceType, id),
      });
    }
    return mapped;
  };

  const byVolume = (novelRows, { includeZero = false } = {}) => {
    const readMap = new Map(novelRows.map((row) => [row.id, row.reads]));
    const rows = [];
    for (const volume of volumes.value) {
      const reads = volume.chapterIds.reduce((sum, id) => sum + (readMap.get(id) ?? 0), 0);
      if (!includeZero && reads === 0) continue;
      rows.push({
        id: volume.id,
        kind: "volumes",
        label: volume.label,
        chapterCount: volume.chapterIds.length,
        reads,
        comments: commentCounts ? commentCounts.getContentCollectionTotal("novel", volume.chapterIds) : null,
        to: "/novel",
      });
    }
    return rows.sort((a, b) => b.reads - a.reads);
  };

  return { resolve, byVolume };
}
