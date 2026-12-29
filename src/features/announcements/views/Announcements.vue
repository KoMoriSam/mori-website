<template>
  <ContentPage
    :eyebrow="detailId ? '' : 'Site Announcements'"
    :title="detail?.title || t('announcements.title')"
  >
    <template v-if="detailId && session" #title>
      <textarea
        ref="detailTitleInput"
        v-model="session.draft.title"
        data-announcement-editor
        :form="formId"
        rows="1"
        required
        :maxlength="limits.title"
        :aria-label="t('announcements.editor.fields.title')"
        :placeholder="t('announcements.editor.announcementTitlePlaceholder')"
        :disabled="busy"
        class="block w-full resize-none border-0 -mb-px border-b border-dashed border-base-content/25 bg-transparent p-0 font-serif text-2xl leading-tight font-bold text-balance text-base-content transition-colors field-sizing-content placeholder:text-base-content/40 hover:border-base-content/45 focus:border-solid focus:border-primary focus:outline-none md:text-4xl"
        @input="onDetailTitleInput"
        @keydown="onDetailTitleKeydown"
      ></textarea>
    </template>
    <template v-else-if="detailLoading" #title>
      <span class="skeleton block h-8 w-2/3 md:h-10" aria-hidden="true"></span>
      <span class="sr-only">{{ t("announcements.loading") }}</span>
    </template>

    <template v-if="detailId && displayDetail" #meta>
      <NoticeBadges
        :announcement="displayDetail"
        read
        size="sm"
        hide-default-tone
      />
      <span
        class="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums"
      >
        <span class="inline-flex items-center gap-1">
          <i
            :class="
              displayDetail.status === 'scheduled'
                ? 'ri-time-line'
                : 'ri-calendar-line'
            "
            aria-hidden="true"
          ></i>
          <time :datetime="displayDetail.startsAt">
            {{ formatAnnouncementDate(displayDetail.startsAt, true, locale) }}
          </time>
        </span>
        <span
          v-if="displayDetail.endsAt"
          class="inline-flex items-center gap-1"
        >
          {{ t("common.modal.to") }}
          <time :datetime="displayDetail.endsAt">
            {{ formatAnnouncementDate(displayDetail.endsAt, true, locale) }}
          </time>
        </span>
      </span>
    </template>
    <template v-else-if="!detailId && (loaded || !loadError)" #meta>
      <template v-if="loaded">
        <CatalogMeta icon="ri-megaphone-line">
          {{
            t(
              "announcements.activeCount",
              { count: formatNumber(pageActiveAnnouncements.length) },
              pageActiveAnnouncements.length,
            )
          }}
        </CatalogMeta>
        <CatalogMeta
          v-if="unreadCount"
          icon="ri-mail-unread-line"
          class="text-primary"
        >
          {{
            t(
              "announcements.unreadCount",
              { count: formatNumber(unreadCount) },
              unreadCount,
            )
          }}
        </CatalogMeta>
        <CatalogMeta icon="ri-history-line">
          {{
            t(
              "announcements.pastCount",
              { count: formatNumber(historyAnnouncements.length) },
              historyAnnouncements.length,
            )
          }}
        </CatalogMeta>
        <CatalogMeta v-if="owner && scheduled.length" icon="ri-time-line">
          {{
            t(
              "announcements.scheduledCount",
              { count: formatNumber(scheduled.length) },
              scheduled.length,
            )
          }}
        </CatalogMeta>
      </template>
      <template v-else>
        <span
          class="skeleton h-4 w-24 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
        <span
          class="skeleton h-4 w-24 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
      </template>
    </template>

    <template v-if="detailId && session" #actions>
      <button
        type="button"
        class="btn btn-ghost max-sm:btn-sm"
        :disabled="busy"
        @click="requestCancel"
      >
        {{ t("announcements.editor.cancel") }}
      </button>
      <button
        type="submit"
        class="btn btn-primary max-sm:btn-sm"
        :form="formId"
        :disabled="cannotSave"
      >
        {{ t("announcements.editor.save") }}
      </button>
    </template>
    <template v-else-if="detail && (owner || detail.action)" #actions>
      <button
        v-if="owner"
        type="button"
        class="btn btn-ghost max-sm:btn-sm"
        :data-edit-announcement="detail.id"
        :disabled="busy"
        @click="startEdit(detail, $event)"
      >
        <i class="ri-edit-line" aria-hidden="true"></i
        >{{ t("announcements.editor.edit") }}
      </button>
      <ActionLink
        v-if="detail.action"
        :action="detail.action"
        button-class="max-sm:btn-sm"
      />
    </template>
    <template v-else-if="owner && !detailId" #actions>
      <button
        type="button"
        class="btn btn-primary max-sm:btn-sm"
        :disabled="busy || Boolean(session)"
        @click="startEdit(null, $event)"
      >
        <i class="ri-add-line" aria-hidden="true"></i
        >{{ t("auth.newAnnouncement") }}
      </button>
      <RouterLink
        :to="{ name: 'admin-announcements' }"
        class="btn btn-ghost max-sm:btn-sm"
      >
        <i class="ri-settings-3-line" aria-hidden="true"></i
        >{{ t("auth.manageAnnouncements") }}
      </RouterLink>
    </template>

    <section
      v-if="loadError"
      class="alert alert-error alert-soft my-8 sm:alert-horizontal"
      role="alert"
    >
      <i class="ri-error-warning-line text-xl" aria-hidden="true"></i>
      <div>
        <h2 class="font-semibold">{{ t("announcements.loadFailed") }}</h2>
        <p class="text-sm opacity-80">{{ loadError }}</p>
      </div>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="loading || busy"
        @click="retry"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ t("announcements.reload") }}
      </button>
    </section>

    <template v-else-if="detailId">
      <InlineEditor
        v-if="showDetailAdminEditor"
        v-model="detailEditorDraft"
        :form-id="formId"
        :item="session ? session.original : detail"
        :busy="busy"
        :readonly="!session"
        mode="detail"
        @save="saveChanges"
        @cancel="requestCancel"
      >
        <template #readonly>
          <Renderer
            v-if="detail"
            :key="detail.id"
            :content="detail.body"
            :content-id="`announcement-${detail.id}-${detail.revision}`"
            mode="standard"
            :manage-route-anchor="false"
            class="max-w-none min-w-0 wrap-break-word"
          />
        </template>
        <template v-if="session" #error>
          <Conflict
            v-if="conflict"
            class="mb-4"
            :latest="conflict.latest"
            :original="session.original"
            :draft="session.draft"
            :message="editError"
            @resolve="resolveConflict"
          />
        </template>
        <template v-if="session" #actions>
          <div class="mt-4 flex justify-end gap-2 sm:hidden">
            <button
              type="button"
              class="btn btn-ghost"
              :disabled="busy"
              @click="requestCancel"
            >
              {{ t("announcements.editor.cancel") }}
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="cannotSave"
            >
              {{ t("announcements.editor.save") }}
            </button>
          </div>
        </template>
      </InlineEditor>
      <Renderer
        v-else-if="detail"
        :key="detail.id"
        :content="detail.body"
        :content-id="`announcement-${detail.id}-${detail.revision}`"
        mode="standard"
        :manage-route-anchor="false"
        class="max-w-none min-w-0 wrap-break-word"
      />
      <div v-else class="space-y-3 py-6" role="status" aria-busy="true">
        <span class="sr-only">{{ t("announcements.loading") }}</span>
        <div v-for="line in 4" :key="line" class="skeleton h-4 w-full"></div>
      </div>
    </template>
    <List
      v-else
      v-model="tab"
      :groups="groups"
      :loading="!loaded"
      :admin="Boolean(owner)"
      :busy="busy"
      :editing="Boolean(session)"
      :editing-id="session?.original?.id"
      @edit="startEdit"
      @navigate="rememberListPosition"
    >
      <template v-if="session" #editor>
        <InlineEditor
          v-model="session.draft"
          :item="session.original"
          :busy="busy"
          mode="row"
          @save="saveChanges"
          @cancel="requestCancel"
        >
          <template #error>
            <Conflict
              v-if="conflict"
              class="mb-4"
              :latest="conflict.latest"
              :original="session.original"
              :draft="session.draft"
              :message="editError"
              @resolve="resolveConflict"
            />
          </template>
          <template #row-actions>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="requestCancel"
            >
              {{ t("announcements.editor.cancel") }}
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              :disabled="cannotSave"
            >
              {{ t("announcements.editor.save") }}
            </button>
          </template>
        </InlineEditor>
      </template>
    </List>

    <Modal
      :visible="Boolean(leavePrompt)"
      :title="t('announcements.editor.leaveTitle')"
      :description="t('announcements.editor.leaveDescription')"
      button-mode="close"
      panel-class="max-w-md"
      @close="finishLeavePrompt('stay')"
    >
      <template #actions>
        <button
          type="button"
          class="btn btn-ghost"
          @click="finishLeavePrompt('stay')"
        >
          {{ t("announcements.editor.continueEditing") }}
        </button>
        <button
          type="button"
          class="btn btn-ghost text-error"
          @click="finishLeavePrompt('discard')"
        >
          {{ t("announcements.editor.discardAndLeave") }}
        </button>
        <button
          type="button"
          class="btn btn-primary"
          @click="finishLeavePrompt('keep')"
        >
          {{ t("announcements.editor.keepDraftAndLeave") }}
        </button>
      </template>
    </Modal>
  </ContentPage>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from "vue-router";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useToast } from "@/core/composables/useToast";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useAnnouncementManagement } from "@/features/announcements/composables/useAnnouncementManagement";
import {
  normalizeSingleLine,
  previewAnnouncementFromDraft,
  validateAnnouncementDraft,
} from "@/features/announcements/utils/draft";
import { formatAnnouncementDate } from "@/features/announcements/utils/format";
import {
  readAnnouncementTab,
  rememberAnnouncementListScroll,
  rememberAnnouncementTab,
} from "@/features/announcements/utils/list-state";
import { ANNOUNCEMENT_TEXT_LIMITS as limits } from "../../../../shared/announcements.js";
import ActionLink from "@/features/announcements/components/ActionLink.vue";
import List from "@/features/announcements/components/List.vue";
import NoticeBadges from "@/features/announcements/components/NoticeBadges.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";
import Modal from "@/ui/overlay/Modal.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";

const inlineEditorReady = ref(false);
const loadInlineEditor = () =>
  import("../components/InlineEditor.vue").then((mod) => {
    inlineEditorReady.value = true;
    return mod;
  });
const loadConflict = () => import("../components/Conflict.vue");
const InlineEditor = defineAsyncComponent(loadInlineEditor);
const Conflict = defineAsyncComponent(loadConflict);

const { t, locale, number: formatNumber } = useLocale();
const auth = useMoriAuth();
const store = useAnnouncementStore();
const route = useRoute();
const router = useRouter();
const toast = useToast({ soft: true });
const formId = useId();
const {
  activeAnnouncements,
  error,
  historyAnnouncements,
  items,
  loaded,
  loading,
  unreadAnnouncements,
} = storeToRefs(store);
const unreadCount = computed(() => unreadAnnouncements.value.length);
const {
  owner,
  scheduled,
  session,
  isDirty,
  busy,
  error: editError,
  conflict,
  load,
  ensureItemLoaded,
  open,
  close,
  save,
  resolveConflict,
} = useAnnouncementManagement();

const detailId = computed(() => route.params.announcementId);
const detail = computed(
  () => detailId.value && store.findPageAnnouncement(detailId.value),
);
const displayDetail = computed(() => {
  if (!detailId.value) return null;
  if (session.value) {
    return previewAnnouncementFromDraft(
      session.value.draft,
      session.value.original,
    );
  }
  return detail.value || null;
});
const detailLoading = computed(() =>
  Boolean(
    detailId.value && !detail.value && !loadError.value && !session.value,
  ),
);
const showDetailAdminEditor = computed(() =>
  Boolean(
    session.value || (owner.value && detail.value && inlineEditorReady.value),
  ),
);
const detailEditorDraft = computed({
  get: () => session.value?.draft ?? null,
  set: (value) => {
    if (session.value) session.value.draft = value;
  },
});

const initialTab = readAnnouncementTab();
const tab = ref(
  initialTab === "scheduled" && !owner.value ? "active" : initialTab,
);
const pageActiveAnnouncements = ref([]);
const detailTitleInput = ref(null);
const leavePrompt = ref(null);
let bypassLeaveGuard = false;
let refreshErrorToast = null;

const groups = computed(() => {
  const result = [
    {
      key: "active",
      label: "current",
      empty: "empty",
      items: pageActiveAnnouncements.value,
    },
    {
      key: "history",
      label: "past",
      empty: "pastEmpty",
      items: historyAnnouncements.value,
    },
  ];
  if (owner.value) {
    result.push({
      key: "scheduled",
      label: "scheduled",
      empty: "scheduledEmpty",
      items: scheduled.value,
    });
  }
  return result;
});

const draftValidation = computed(() =>
  validateAnnouncementDraft(session.value?.draft, {
    isNew: !session.value?.original,
  }),
);
const cannotSave = computed(
  () => busy.value || Boolean(conflict.value) || !draftValidation.value.valid,
);

const loadError = computed(() => {
  if (session.value) return "";
  if (owner.value && editError.value && !store.managed) return editError.value;
  return !loaded.value || (detailId.value && !detail.value) ? error.value : "";
});

watch(
  [
    () => session.value?.draft.title,
    () => t("announcements.editor.requiredHint"),
  ],
  ([title, hint]) => {
    detailTitleInput.value?.setCustomValidity(
      title && !normalizeSingleLine(title).trim() ? hint : "",
    );
  },
  { flush: "post", immediate: true },
);

function startEdit(item, event) {
  // 在切换至编辑态前确保编辑器分包就绪，避免阅读区先塌陷再展开。
  void open(item, event, { preload: loadInlineEditor });
}

function onDetailTitleInput() {
  if (!session.value) return;
  const normalized = normalizeSingleLine(session.value.draft.title);
  if (normalized !== session.value.draft.title) {
    session.value.draft.title = normalized;
  }
}

function onDetailTitleKeydown(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    return;
  }
  if (
    event.key === "Escape" &&
    !event.isComposing &&
    !document.querySelector("dialog[open]")
  ) {
    event.preventDefault();
    void requestCancel();
    return;
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "s"
  ) {
    event.preventDefault();
    document.getElementById(formId)?.requestSubmit();
  }
}

function rememberListPosition() {
  rememberAnnouncementTab(tab.value);
  rememberAnnouncementListScroll({ left: window.scrollX, top: window.scrollY });
}

function confirmLeaveWithDraft() {
  if (leavePrompt.value) return leavePrompt.value.promise;
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  leavePrompt.value = { promise, resolve };
  return promise;
}

function finishLeavePrompt(choice) {
  const active = leavePrompt.value;
  if (!active) return;
  leavePrompt.value = null;
  active.resolve(choice);
}

async function requestCancel() {
  if (!session.value || busy.value) return;
  if (!isDirty.value) {
    await close({ keepDraft: false });
    return;
  }
  const choice = await confirmLeaveWithDraft();
  if (choice === "stay") return;
  await close({ keepDraft: choice === "keep" });
}

async function guardNavigation() {
  if (bypassLeaveGuard || !session.value) return true;
  if (busy.value) return false;
  if (!isDirty.value) {
    await close({ keepDraft: false, restoreFocus: false });
    return true;
  }
  const choice = await confirmLeaveWithDraft();
  if (choice === "stay") return false;
  await close({ keepDraft: choice === "keep", restoreFocus: false });
  return true;
}

async function saveChanges(changes, bump) {
  const saved = await save(changes, bump, {
    onSaved(entry) {
      if (!entry) return false;
      const nextTab = entry.status === "expired" ? "history" : entry.status;
      const changed = tab.value !== nextTab;
      tab.value = nextTab;
      return changed;
    },
  });
  if (!saved) return;
  if (detailId.value && saved.id !== detailId.value) {
    bypassLeaveGuard = true;
    try {
      await router.replace({
        name: "announcement-detail",
        params: { announcementId: saved.id },
      });
    } finally {
      bypassLeaveGuard = false;
    }
  }
}

function retry() {
  if (owner.value && editError.value) void load();
  else void store.fetchAnnouncements({ force: true });
}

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
  refreshErrorToast = toast.warning(t("announcements.refreshFailed"), {
    duration: 0,
    actions: [
      {
        label: t("announcements.retry"),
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
watch(tab, rememberAnnouncementTab);

watch(
  items,
  () => {
    pageActiveAnnouncements.value = [...activeAnnouncements.value];
  },
  { immediate: true },
);

watch(
  owner,
  (value) => {
    if (!value && tab.value === "scheduled") tab.value = "active";
    if (value) {
      void loadInlineEditor();
      if (detailId.value && !store.findPageAnnouncement(detailId.value)) {
        void ensureItemLoaded(detailId.value);
      }
    }
  },
  { immediate: true },
);

function loadAnnouncements() {
  if (detailId.value && !store.findPageAnnouncement(detailId.value)) {
    void store.loadAnnouncement(detailId.value);
    if (owner.value) void ensureItemLoaded(detailId.value);
  } else {
    void store.fetchAnnouncements();
  }
}

watch(detailId, loadAnnouncements);
onBeforeRouteUpdate(guardNavigation);
onBeforeRouteLeave(guardNavigation);

onMounted(() => {
  syncRefreshErrorToast();
  loadAnnouncements();
  watch(
    detail,
    (announcement) => {
      if (announcement?.active) store.markRead(announcement);
    },
    { immediate: true },
  );
  watch(
    () =>
      detailId.value &&
      loaded.value &&
      !loading.value &&
      !error.value &&
      !auth.state.checking &&
      !session.value &&
      !detail.value &&
      !busy.value &&
      (!owner.value || store.managed),
    (missing) => {
      if (!missing) return;
      toast.info(t("announcements.notFound"));
      void router.replace({ name: "announcements" });
    },
    { immediate: true },
  );
});

onBeforeUnmount(() => {
  finishLeavePrompt("stay");
  clearRefreshErrorToast();
});
</script>
