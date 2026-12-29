<template>
  <Drawer
    :visible="visible"
    :title="t(item ? 'admin.edit' : 'admin.newAnnouncement')"
    :busy="busy"
    panel-class="max-w-3xl"
    :scroll-key="item?.id ?? 'new'"
    @close="emit('close')"
  >
    <AnnouncementForm
      v-if="visible"
      v-model="draft"
      :item="item"
      :busy="busy"
      :form-id="formId"
      @save="(changes, bump) => emit('save', changes, bump)"
      @preview="openPreview"
      @cancel="emit('close')"
    >
      <template #error>
        <AnnouncementConflict
          v-if="conflict"
          :latest="conflict.latest"
          :original="item"
          :draft="draft"
          :message="error"
          @resolve="handleResolveConflict"
        />
        <div
          v-else-if="error"
          class="alert alert-error alert-soft sm:alert-horizontal"
          role="alert"
        >
          <i
            class="ri-error-warning-line shrink-0 text-lg"
            aria-hidden="true"
          ></i>
          <span class="min-w-0 flex-1">{{ error }}</span>
          <button
            class="btn btn-sm"
            type="button"
            :disabled="busy"
            @click="emit('reload')"
          >
            {{ t("admin.refresh") }}
          </button>
        </div>
      </template>
    </AnnouncementForm>
    <template #footer>
      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="busy"
          @click="emit('close')"
        >
          {{ t("admin.cancel") }}
        </button>
        <button
          type="submit"
          :form="formId"
          class="btn btn-primary"
          :disabled="busy || Boolean(conflict) || !draftValidation.valid"
        >
          {{ t("admin.save") }}
        </button>
      </div>
    </template>
  </Drawer>
  <NoticeDialog
    v-if="noticeMounted"
    :mode="notice ? 'detail' : ''"
    :selected-announcement="sample"
    preview
    @close="notice = false"
  />
</template>

<script setup>
import { computed, defineAsyncComponent, ref, shallowRef, useId, watch } from "vue";
import { useLocale } from "@/i18n";
import AnnouncementConflict from "@/features/announcements/components/Conflict.vue";
import AnnouncementForm from "@/features/announcements/components/Form.vue";
import {
  createAnnouncementDraft,
  mergeDraftWithLatest,
  validateAnnouncementDraft,
} from "@/features/announcements/utils/draft";
import Drawer from "./Drawer.vue";

const NoticeDialog = defineAsyncComponent(
  () => import("@/features/announcements/components/NoticeDialog.vue"),
);
const props = defineProps({
  item: Object,
  visible: Boolean,
  busy: Boolean,
  error: String,
  conflict: Object,
});
const emit = defineEmits(["close", "save", "reload", "resolve-conflict"]);
const { t } = useLocale();
const formId = useId();
const draft = ref(createAnnouncementDraft(props.item));
const notice = ref(false);
const noticeMounted = ref(false);
const sample = shallowRef(null);
let resolvingConflict = false;

const draftValidation = computed(() =>
  validateAnnouncementDraft(draft.value, { isNew: !props.item }),
);

function openPreview(value) {
  sample.value = value;
  noticeMounted.value = true;
  notice.value = true;
}

function handleResolveConflict(action) {
  if (!props.conflict) return;
  if (action === "discard") {
    emit("resolve-conflict", { action: "discard" });
    return;
  }
  resolvingConflict = true;
  if (action === "recreate") {
    draft.value = {
      ...draft.value,
      id: props.item?.id || draft.value.id || "",
      bumpRevision: false,
    };
    emit("resolve-conflict", { action: "recreate" });
  } else {
    const latest = props.conflict.latest;
    draft.value =
      action === "mine"
        ? mergeDraftWithLatest(draft.value, props.item, latest)
        : createAnnouncementDraft(latest);
    emit("resolve-conflict", { action, latest });
  }
}

watch(
  () => [props.visible, props.item],
  ([visible, item]) => {
    notice.value = false;
    if (resolvingConflict) {
      resolvingConflict = false;
      return;
    }
    if (visible) draft.value = createAnnouncementDraft(item);
  },
);
</script>
