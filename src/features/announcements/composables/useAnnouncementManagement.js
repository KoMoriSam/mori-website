import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { adminRequest } from "@/core/api/admin";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { meetsAdminEmailRequirement } from "../../../../shared/email-access.js";
import { useAnnouncementStore } from "../store";
import {
  createAnnouncementDraft,
  hasDraftChanges,
  mergeDraftWithLatest,
  sameAnnouncementRecord,
} from "../utils/draft";
import { saveAnnouncementWithRetry } from "../utils/save";

const RESOURCE = "announcements";

function cloneSession(value) {
  return {
    key: value.key,
    original: value.original ? { ...value.original } : null,
    updatedAt: value.updatedAt,
    draft: { ...value.draft },
  };
}

export function useAnnouncementManagement() {
  const auth = useMoriAuth();
  const store = useAnnouncementStore();
  const { t } = useLocale();
  const toast = useToast({ soft: true });
  const owner = computed(() =>
    auth.can("admin.announcements") && meetsAdminEmailRequirement(auth.state.profile)
      ? auth.state.profile.id
      : null,
  );
  const { storage } = useHydratedStorage(
    "mori:announcement-drafts",
    {
      owner: null,
      drafts: {},
    },
    { session: true },
  );
  const session = ref(null);
  const busy = ref(false);
  const error = ref("");
  const conflict = ref(null);
  let request;
  let origin;

  const scheduled = computed(
    () => store.managed?.items.filter((item) => item.status === "scheduled") ?? [],
  );

  const isDirty = computed(
    () => Boolean(session.value) && hasDraftChanges(session.value.draft, session.value.original),
  );

  function clear() {
    request?.abort();
    request = undefined;
    busy.value = false;
    session.value = null;
    origin = null;
    error.value = "";
    conflict.value = null;
    store.applyManagedAnnouncements(null);
  }

  function formatFailureMessage(failure) {
    const code = failure?.payload?.error;
    const key =
      code === "INVALID_ANNOUNCEMENT"
        ? "invalidAnnouncement"
        : code === "DUPLICATE_ANNOUNCEMENT_ID"
          ? "duplicateAnnouncementId"
          : "failed";
    return t("announcements.editor." + key);
  }

  function reportFailure(failure) {
    if (failure?.status === 401 || failure?.status === 403) {
      void auth.retry();
    }
    const message = formatFailureMessage(failure);
    error.value = message;
    toast.error(message, { duration: 4000 });
  }

  async function load() {
    if (!owner.value || busy.value) return;
    const controller = new AbortController();
    request = controller;
    busy.value = true;
    error.value = "";
    try {
      const data = await adminRequest(RESOURCE, { signal: controller.signal });
      if (controller.signal.aborted) return;
      store.applyManagedAnnouncements(data);
      return data;
    } catch (failure) {
      if (!controller.signal.aborted) reportFailure(failure);
    } finally {
      if (request === controller) busy.value = false;
    }
  }

  async function ensureItemLoaded(id) {
    if (!owner.value || !id || busy.value) return;
    if (store.findPageAnnouncement(id)) return;
    await load();
  }

  function resetOwner() {
    clear();
    if (!owner.value) {
      if (!auth.state.checking) storage.value = { owner: null, drafts: {} };
      return;
    }
    if (storage.value.owner !== owner.value) {
      storage.value = { owner: owner.value, drafts: {} };
    }
    void load();
  }

  onMounted(() => {
    watch([owner, () => auth.state.checking], resetOwner, {
      immediate: true,
      flush: "sync",
    });
  });
  onBeforeUnmount(clear);

  function recordConflict(latest, data) {
    conflict.value = { latest, data };
    error.value = t(
      latest ? "announcements.editor.conflict" : "announcements.editor.removed",
    );
  }

  async function open(item, event, { preload } = {}) {
    if (session.value || busy.value || !owner.value) return;
    const trigger = event?.currentTarget ?? null;
    const [data] = await Promise.all([load(), preload?.()]);
    if (!data || (trigger && !trigger.isConnected)) return;
    const original = item ? data.items.find((entry) => entry.id === item.id) : null;
    if (item && !original) {
      toast.info(t("announcements.editor.removed"));
      return;
    }
    const key = item ? "edit:" + item.id : "new";
    const stored = storage.value.drafts?.[key];
    const hasSavedDraft =
      stored?.draft && hasDraftChanges(stored.draft, stored.original);

    origin = { trigger, top: window.scrollY };
    session.value = hasSavedDraft
      ? cloneSession(stored)
      : {
          key,
          original: original ? { ...original } : null,
          updatedAt: data.updatedAt,
          draft: createAnnouncementDraft(original),
        };

    if (hasSavedDraft) {
      if (item && !sameAnnouncementRecord(stored.original, original)) {
        recordConflict(original, data);
      } else {
        session.value.updatedAt = data.updatedAt;
      }
      toast.info(t("announcements.editor.restored"));
    } else if (stored) {
      delete storage.value.drafts[key];
    }

    await nextTick();
    document.querySelector("[data-announcement-editor]")?.focus({ preventScroll: true });
  }

  watch(
    session,
    (value) => {
      if (!value) return;
      if (hasDraftChanges(value.draft, value.original)) {
        storage.value.drafts[value.key] = cloneSession(value);
      } else if (storage.value.drafts?.[value.key]) {
        delete storage.value.drafts[value.key];
      }
    },
    { deep: true },
  );

  async function close({
    keepDraft = false,
    restoreFocus = true,
    focusId = null,
    preserveScroll = true,
  } = {}) {
    if (!session.value || busy.value) return;
    const { key, original } = session.value;
    const currentOrigin = origin;
    if (!keepDraft && storage.value.drafts?.[key]) {
      delete storage.value.drafts[key];
    }
    session.value = null;
    error.value = "";
    conflict.value = null;
    origin = null;

    if (!restoreFocus) return;
    await nextTick();
    if (preserveScroll && currentOrigin && !focusId) {
      window.scrollTo({ top: currentOrigin.top });
    }
    const targetId = focusId ?? original?.id;
    const target =
      (targetId
        ? Array.from(document.querySelectorAll("[data-edit-announcement]")).find(
            (button) => button.dataset.editAnnouncement === targetId,
          )
        : null) ??
      (currentOrigin?.trigger?.isConnected ? currentOrigin.trigger : null);
    target?.focus({ preventScroll: preserveScroll && !focusId });
  }

  async function resolveConflict(action) {
    if (!conflict.value || !session.value) return;
    const { latest, data } = conflict.value;
    const current = session.value;

    if (action === "discard") {
      store.applyManagedAnnouncements(data);
      await close({ keepDraft: false });
      return;
    }

    if (action === "recreate") {
      const oldKey = current.key;
      if (storage.value.drafts?.[oldKey]) delete storage.value.drafts[oldKey];
      const preservedId = current.original?.id || current.draft.id || "";
      Object.assign(current, {
        key: "new",
        original: null,
        updatedAt: data.updatedAt,
        draft: {
          ...current.draft,
          id: preservedId,
          bumpRevision: false,
        },
      });
      store.applyManagedAnnouncements(data);
      conflict.value = null;
      error.value = "";
      return;
    }

    const nextDraft =
      action === "mine"
        ? mergeDraftWithLatest(current.draft, current.original, latest)
        : createAnnouncementDraft(latest);

    Object.assign(current, {
      original: { ...latest },
      updatedAt: data.updatedAt,
      draft: nextDraft,
    });
    store.applyManagedAnnouncements(data);
    conflict.value = null;
    error.value = "";
  }

  async function save(item, bumpRevision, { onSaved } = {}) {
    if (busy.value || conflict.value || !owner.value || !session.value) return;
    const current = session.value;
    const original = current.original;
    if (original && !Object.keys(item).length && !bumpRevision) {
      await close({ keepDraft: false });
      return original;
    }
    const controller = new AbortController();
    request = controller;
    busy.value = true;
    error.value = "";
    try {
      const outcome = await saveAnnouncementWithRetry({
        original,
        item,
        bumpRevision,
        expectedUpdatedAt: current.updatedAt,
        signal: controller.signal,
      });
      if (controller.signal.aborted || outcome.status === "aborted") return;
      if (outcome.status === "conflict") {
        recordConflict(outcome.latest, outcome.data);
        return;
      }
      store.applyManagedAnnouncements(outcome.data);
      const saved = original
        ? outcome.data.items.find((entry) => entry.id === original.id)
        : outcome.data.items[0];
      busy.value = false;
      const tabChanged = Boolean(onSaved?.(saved));
      await close({
        keepDraft: false,
        focusId: saved?.id ?? null,
        preserveScroll: !tabChanged,
      });
      toast.success(t("announcements.editor.saved"));
      void store.fetchAnnouncements({ force: true });
      return saved;
    } catch (failure) {
      if (!controller.signal.aborted) reportFailure(failure);
    } finally {
      if (request === controller) busy.value = false;
    }
  }

  return {
    owner,
    scheduled,
    session,
    isDirty,
    busy,
    error,
    conflict,
    load,
    ensureItemLoaded,
    open,
    close,
    save,
    resolveConflict,
  };
}
