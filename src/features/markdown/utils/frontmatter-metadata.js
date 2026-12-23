const FRONTMATTER_LABELS = {
  aliases: "别名",
  author: "作者",
  authors: "作者",
  category: "分类",
  created: "创建时间",
  date: "发布时间",
  description: "描述",
  length: "约",
  modified: "修改时间",
  modifiedDate: "修改时间",
  status: "状态",
  uploadDate: "发布时间",
};

const FRONTMATTER_ICONS = {
  aliases: "ri-links-line",
  author: "ri-user-line",
  authors: "ri-user-line",
  category: "ri-folder-line",
  created: "ri-calendar-event-line",
  date: "ri-calendar-line",
  description: "ri-file-info-line",
  length: "ri-file-text-line",
  modified: "ri-file-edit-line",
  modifiedDate: "ri-file-edit-line",
  status: "ri-checkbox-circle-line",
  uploadDate: "ri-upload-2-line",
};

const INTERNAL_FRONTMATTER_KEYS = new Set([
  "banner",
  "catalogOrder",
  "content",
  "frontmatter",
  "id",
  "path",
  "public",
  "routeCode",
  "summary",
  "slug",
  "timelinessType",
  "tags",
  "title",
  "uuid",
  "volumeOrder",
  "volumeTitle",
  "translations",
  "sourceLocale",
  "lang",
  "translationOf",
  "machineTranslated",
  "contentHash",
  "routePath",
  "metadata",
  "metadataText",
]);

const DATE_FRONTMATTER_KEYS = new Set([
  "created",
  "date",
  "modified",
  "modifiedDate",
  "uploadDate",
]);

const uniqueStrings = (values) => {
  return [
    ...new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || "").trim())
        .filter(Boolean),
    ),
  ];
};

const formatDateTime = (value) => {
  const text = String(value || "").trim();
  if (!text) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return text;

  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("/");

  if (!/[T\s]\d{1,2}:\d{2}/.test(text)) return datePart;

  return `${datePart} ${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
};

const formatFrontmatterValue = (key, value) => {
  if (DATE_FRONTMATTER_KEYS.has(key)) return formatDateTime(value);

  if (key === "length") {
    const length = Number(value);
    return Number.isFinite(length)
      ? `${length.toLocaleString("zh-CN")} 字`
      : String(value || "").trim();
  }

  if (Array.isArray(value)) {
    return uniqueStrings(value).join("、");
  }

  if (typeof value === "boolean") return value ? "是" : "否";
  if (value && typeof value === "object") return "";

  return String(value ?? "").trim();
};

export const createMarkdownMetadata = (
  frontmatter = {},
  preferredKeys = [],
) => {
  if (!frontmatter || typeof frontmatter !== "object") return [];

  const keys = [
    ...preferredKeys,
    ...Object.keys(frontmatter).filter((key) => !preferredKeys.includes(key)),
  ];

  return keys
    .filter((key, index) => keys.indexOf(key) === index)
    .filter((key) => !INTERNAL_FRONTMATTER_KEYS.has(key))
    .map((key) => {
      const value = formatFrontmatterValue(key, frontmatter[key]);

      if (!value) return null;

      return {
        key,
        rawValue: frontmatter[key],
        label: FRONTMATTER_LABELS[key] || key,
        value,
        icon: FRONTMATTER_ICONS[key] || "ri-information-line",
      };
    })
    .filter(Boolean);
};

export const metadataSearchText = (metadata) => {
  return (Array.isArray(metadata) ? metadata : [])
    .flatMap((item) => [item?.label, item?.value])
    .filter(Boolean)
    .join(" ");
};
