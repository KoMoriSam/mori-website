<template>
  <ContentPage eyebrow="Site Updates" :title="translate('announcements.title')">
    <template v-if="moriSession.isAdmin" #actions>
      <RouterLink :to="{ name: 'admin-announcements', query: { create: '1' } }" class="btn btn-primary btn-sm"><i class="ri-add-line" aria-hidden="true"></i>{{ translate("auth.newAnnouncement") }}</RouterLink>
      <RouterLink :to="{ name: 'admin-announcements' }" class="btn btn-ghost btn-sm"><i class="ri-settings-3-line" aria-hidden="true"></i>{{ translate("auth.manageAnnouncements") }}</RouterLink>
    </template>
    <template #meta>
      <span v-if="updatedAt" class="inline-flex items-center gap-1">
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ translate('announcements.updated') }} {{ formatAnnouncementDate(updatedAt, true, uiLocale) }}
      </span>
    </template>

    <section
      v-if="error && !loaded"
      class="alert alert-error alert-soft my-8 sm:alert-horizontal"
      role="alert"
    >
      <i class="ri-error-warning-line text-xl" aria-hidden="true"></i>
      <div>
        <h2 class="font-semibold">{{ translate('announcements.loadFailed') }}</h2>
        <p class="text-sm opacity-80">{{ error }}</p>
      </div>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="loading"
        @click="store.fetchAnnouncements({ force: true })"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ translate('announcements.reload') }}
      </button>
    </section>

    <template v-else>
      <section
        v-for="group in announcementGroups"
        :key="group.key"
        :class="group.sectionClass"
        :aria-labelledby="group.titleId"
      >
        <header class="mb-3 flex items-end justify-between gap-4 sm:mb-4">
          <hgroup>
            <p class="text-sm text-base-content/55">{{ group.eyebrow }}</p>
            <h2 :id="group.titleId" class="font-serif text-2xl font-semibold">
              {{ group.title }}
            </h2>
          </hgroup>
          <span
            v-if="initialLoading"
            class="skeleton h-6 w-10 rounded-selector"
            aria-hidden="true"
          ></span>
          <span v-else class="badge badge-ghost">{{ group.items.length }}</span>
        </header>

        <div
          v-if="initialLoading"
          class="grid gap-3"
          role="status"
          aria-busy="true"
        >
          <span class="sr-only">{{ translate('announcements.loading') }}{{ group.title }}</span>
          <div
            v-for="index in group.skeletonCount"
            :key="index"
            class="rounded-box border border-base-300 px-5 py-4"
            aria-hidden="true"
          >
            <div class="flex items-center gap-2">
              <span class="skeleton size-2 shrink-0 rounded-full"></span>
              <span class="skeleton h-4 w-10 rounded-selector"></span>
              <span class="skeleton h-5 w-2/5"></span>
              <span class="skeleton ms-auto hidden h-3 w-28 sm:block"></span>
            </div>
            <div class="mt-3 space-y-2">
              <span class="skeleton block h-3.5 w-full"></span>
              <span class="skeleton block h-3.5 w-4/5"></span>
            </div>
            <span class="skeleton mt-3 block h-3 w-28 sm:hidden"></span>
          </div>
        </div>

        <div
          v-else-if="!group.items.length"
          class="rounded-box border border-base-300 bg-base-200/40 px-6 py-14 text-center"
        >
          <i
            :class="[group.emptyIcon, 'text-3xl text-base-content/40']"
            aria-hidden="true"
          ></i>
          <p class="mt-3 text-sm text-base-content/60">
            {{ group.emptyText }}
          </p>
        </div>

        <div v-else class="grid gap-3">
          <details
            v-for="announcement in group.items"
            :key="`${announcement.id}:${announcement.revision}`"
            class="collapse collapse-arrow border border-base-300 bg-base-100"
            @toggle="
              handleAnnouncementToggle($event, announcement, group.markRead)
            "
          >
            <summary class="collapse-title">
              <NoticeTitle
                :announcement="announcement"
                :read="group.forceRead || store.isRead(announcement)"
                show-time
              >
                <p
                  class="mt-1 text-sm leading-relaxed font-normal text-base-content/60"
                >
                  {{ announcement.summary }}
                </p>
                <time
                  :datetime="announcement.startsAt"
                  class="sm:hidden text-xs font-normal text-base-content/45"
                >
                  {{ formatAnnouncementDate(announcement.startsAt, true, uiLocale) }}
                </time>
              </NoticeTitle>
            </summary>
            <div
              class="collapse-content border-t border-base-300 px-5 py-5 sm:px-6"
            >
              <div v-if="moriSession.isAdmin" class="mb-3 flex gap-2">
                <RouterLink :to="{ name: 'admin-announcements', query: { edit: announcement.id } }" class="btn btn-soft btn-sm"><i class="ri-edit-line" aria-hidden="true"></i>{{ translate("auth.editAnnouncement") }}</RouterLink>
                <RouterLink v-if="announcement.active" :to="{ name: 'admin-announcements', query: { expire: announcement.id } }"
                  class="btn btn-ghost btn-sm"><i class="ri-timer-line" aria-hidden="true"></i>{{ translate("auth.expireAnnouncement") }}</RouterLink>
              </div>
              <Renderer
                :content="announcement.body"
                :content-id="`announcement-${announcement.id}-${announcement.revision}`"
                mode="standard"
                prose-size="sm"
                :manage-route-anchor="false"
                class="max-w-none min-w-0 wrap-break-word"
              />
            </div>
          </details>
        </div>
      </section>
    </template>
  </ContentPage>
</template>

<script setup>
import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from '@/i18n';
const { t: translate, locale: uiLocale } = useLocale();

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";

import NoticeTitle from "@/features/announcements/components/NoticeTitle.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import { useToast } from "@/core/composables/useToast";
import { useAnnouncementStore } from "@/features/announcements/store";
import { formatAnnouncementDate } from "@/features/announcements/utils/format";

const store = useAnnouncementStore();
const toast = useToast({ soft: true });
const {
  activeAnnouncements,
  error,
  historyAnnouncements,
  items,
  loaded,
  loading,
  updatedAt,
} = storeToRefs(store);
const initialLoading = computed(() => loading.value && !loaded.value);
const pageActiveAnnouncements = ref([]);
let refreshErrorToast = null;

function clearRefreshErrorToast() {
  if (!refreshErrorToast) return;
  toast.remove(refreshErrorToast.id, refreshErrorToast.position);
  refreshErrorToast = null;
}

function syncRefreshErrorToast() {
  if (!loaded.value || !error.value) {
    clearRefreshErrorToast();
    return;
  }
  if (refreshErrorToast) return;
  refreshErrorToast = toast.warning(translate("announcements.refreshFailed"), {
    duration: 0,
    actions: [
      {
        label: translate("announcements.retry"),
        onClick: () => {
          clearRefreshErrorToast();
          void store.fetchAnnouncements({ force: true });
        },
      },
    ],
    onDismiss: () => {
      refreshErrorToast = null;
    },
  });
}

watch(() => [loaded.value, error.value], syncRefreshErrorToast);

watch(
  items,
  () => {
    pageActiveAnnouncements.value = [...activeAnnouncements.value];
  },
  { immediate: true },
);

const announcementGroups = computed(() => [
  {
    key: "active",
    eyebrow: "Active",
    get title() { return translate('announcements.current'); },
    titleId: "active-announcements-title",
    items: pageActiveAnnouncements.value,
    sectionClass: "my-4 sm:my-8",
    emptyIcon: "ri-notification-off-line",
    get emptyText() { return translate('announcements.empty'); },
    skeletonCount: 3,
    markRead: true,
    forceRead: false,
  },
  {
    key: "history",
    eyebrow: "Archive",
    get title() { return translate('announcements.past'); },
    titleId: "history-announcements-title",
    items: historyAnnouncements.value,
    sectionClass: "my-6 sm:my-12",
    emptyIcon: "ri-archive-line",
    get emptyText() { return translate('announcements.pastEmpty'); },
    skeletonCount: 2,
    markRead: false,
    forceRead: true,
  },
]);

const handleAnnouncementToggle = (event, announcement, markRead) => {
  if (event.currentTarget.open && markRead) store.markRead(announcement);
};

onMounted(() => {
  syncRefreshErrorToast();
  void store.fetchAnnouncements();
});
onBeforeUnmount(clearRefreshErrorToast);
</script>
