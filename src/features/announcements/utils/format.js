import { formatDate } from "../../../i18n/format-date.js";

export const announcementToneKey = Object.freeze({
  info: "common.banner.information",
  warning: "common.banner.reminder",
  error: "common.banner.incident",
});

export const formatAnnouncementDate = (value, includeTime = false, locale = "zh-CN") => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");

  return formatDate(date, locale, {
    timeZone: "Asia/Shanghai",
    dateStyle: "medium",
    ...(includeTime && { timeStyle: "short", hourCycle: "h23" }),
  });
};
