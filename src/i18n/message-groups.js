export const messageLoaders = import.meta.glob(
  ["./messages/*/*.json", "!./messages/zh-CN/common.json"],
  {
    import: "default",
  },
);
