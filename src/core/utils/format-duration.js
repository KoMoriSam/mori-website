export function formatRemainingDuration(remainingMs, t) {
  if (typeof remainingMs !== "number" || !Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "";
  }
  if (remainingMs < 60_000) {
    return t("common.duration.lessThanMinute");
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0
      ? t("common.duration.daysHours", { days, hours })
      : t("common.duration.days", { days });
  }
  if (hours > 0) {
    return minutes > 0
      ? t("common.duration.hoursMinutes", { hours, minutes })
      : t("common.duration.hours", { hours });
  }
  return t("common.duration.minutes", { minutes });
}
