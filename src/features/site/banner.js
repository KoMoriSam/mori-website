import { computed, watch } from "vue";
import { defineStore } from "pinia";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useSiteConfigStore } from "@/core/stores/site-config";

export const useBannerStore = defineStore("site-banner", () => {
  const site = useSiteConfigStore();
  const { storage, ready } = useHydratedStorage("mori:top-banner-dismissed", "", { session: true });
  const banner = computed(() => site.config.site.topBanner);
  const reminderId = computed(() => banner.value.reminderId || "legacy");
  const dismissed = computed(() => storage.value === reminderId.value);
  const visible = computed(() =>
    ready.value && banner.value.enabled && Boolean(banner.value.markdown.trim()) &&
    (!banner.value.dismissible || !dismissed.value),
  );

  // 旧会话保存的是纯文本，首次匹配后改用发布者控制的提醒版本。
  watch([ready, () => site.updates?.site.topBanner], ([hydrated, previous]) => {
    if (hydrated && previous?.text && previous.text.trim() === storage.value && !previous.reminderId)
      storage.value = "legacy";
  }, { immediate: true });

  function dismiss() {
    storage.value = reminderId.value;
  }

  function restore() {
    storage.value = null;
  }

  return { banner, reminderId, dismissed, visible, dismiss, restore };
});
