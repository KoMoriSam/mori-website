const CHARACTERS_PER_MINUTE = 300;

export const normalizeArticleDate = (value) => {
  const text = String(value || "").trim();
  if (!text) return "";

  const dateMatch = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (dateMatch) {
    const [, yearText, monthText, dayText] = dateMatch;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const normalizedDate = new Date(Date.UTC(year, month - 1, day));

    if (
      normalizedDate.getUTCFullYear() === year &&
      normalizedDate.getUTCMonth() === month - 1 &&
      normalizedDate.getUTCDate() === day
    ) {
      return [
        String(year).padStart(4, "0"),
        String(month).padStart(2, "0"),
        String(day).padStart(2, "0"),
      ].join("-");
    }
    return "";
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return "";

  return [
    String(parsedDate.getUTCFullYear()).padStart(4, "0"),
    String(parsedDate.getUTCMonth() + 1).padStart(2, "0"),
    String(parsedDate.getUTCDate()).padStart(2, "0"),
  ].join("-");
};

export const normalizeArticleText = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const escapeRegExp = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const splitArticleHighlight = (value, keyword) => {
  const text = String(value || "");
  const terms = [
    ...new Set(
      String(keyword || "")
        .normalize("NFKC")
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length);

  if (!text || !terms.length) {
    return [{ text, match: false }];
  }

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "giu");

  return text
    .split(pattern)
    .filter(Boolean)
    .map((part) => ({
      text: part,
      match: terms.some(
        (term) => normalizeArticleText(term) === normalizeArticleText(part),
      ),
    }));
};

export function estimateReadingTime(length) {
  return Math.max(1, Math.ceil(Number(length) / CHARACTERS_PER_MINUTE) || 1);
}

export const stripMarkdown = (value) => {
  return String(value || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[\[[^\]]+\]\]/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~=<>{}\[\]|\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

export const createSearchExcerpt = (
  content,
  keyword,
  fallback = "",
  maxLength = 110,
) => {
  const plainContent = stripMarkdown(content);
  const fallbackText = stripMarkdown(fallback);

  if (!plainContent) return fallbackText;

  const normalizedContent = plainContent.normalize("NFKC").toLocaleLowerCase();
  const terms = String(keyword || "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const positions = terms
    .map((term) => normalizedContent.indexOf(term))
    .filter((position) => position >= 0);
  const matchPosition = positions.length ? Math.min(...positions) : -1;

  if (matchPosition < 0) {
    return fallbackText || plainContent.slice(0, maxLength);
  }

  const start = Math.max(0, matchPosition - Math.floor(maxLength * 0.35));
  const end = Math.min(plainContent.length, start + maxLength);

  return `${start > 0 ? "…" : ""}${plainContent.slice(start, end)}${
    end < plainContent.length ? "…" : ""
  }`;
};
