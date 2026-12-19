import { computed, toValue } from "vue";
import { useNow } from "@vueuse/core";
import { useLocale } from "@/i18n";
import { formatRemainingDuration } from "@/core/utils/format-duration";

export function useRemainingTime(untilRef, { interval = 15_000 } = {}) {
  const { t } = useLocale();
  const now = useNow({ interval });
  const remainingMs = computed(() => {
    const until = toValue(untilRef);
    if (typeof until !== "number" || !Number.isFinite(until) || until <= 0) {
      return 0;
    }
    return Math.max(0, until - now.value.getTime());
  });
  const label = computed(() => formatRemainingDuration(remainingMs.value, t));
  return { remainingMs, label };
}
