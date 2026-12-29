import { onBeforeUnmount } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { useAnnouncementStore } from "@/features/announcements/store";

export function useAnnouncementLinks() {
  const router = useRouter();
  const store = useAnnouncementStore();
  const toast = useToast();
  const { t } = useLocale();
  let pending;

  const stop = router.beforeEach(async (to, from) => {
    pending = undefined;
    if (
      to.name !== "announcement-detail" ||
      !from.matched.length ||
      from.meta.adminLayout ||
      from.name === "announcements" ||
      from.name === "announcement-detail"
    ) return;

    // 后续导航会取消前一次打开请求，避免慢响应覆盖新的阅读位置。
    pending = to;
    const announcement = await store.loadAnnouncement(to.params.announcementId);
    if (pending !== to) return false;
    pending = undefined;
    if (announcement) {
      store.openAnnouncement(announcement, { fromLink: true });
    } else {
      toast.info(t(store.error ? "announcements.loadFailed" : "announcements.notFound"));
    }
    return false;
  });

  onBeforeUnmount(() => {
    pending = undefined;
    stop();
  });
}
