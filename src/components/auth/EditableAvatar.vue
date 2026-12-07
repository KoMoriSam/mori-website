<template>
  <div
    class="relative w-fit shrink-0 rounded-full transition-shadow"
    :class="
      dragActive ? 'ring-2 ring-primary ring-offset-2 ring-offset-base-100' : ''
    "
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="onDragEnter"
    @dragleave.self="dragActive = false"
    @drop.prevent="onDrop"
  >
    <button
      type="button"
      class="group block rounded-full ring-1 ring-base-300 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      :class="
        canUpload
          ? 'cursor-pointer hover:ring-primary disabled:cursor-not-allowed disabled:opacity-60'
          : 'cursor-default'
      "
      :disabled="disabled || saving || !canUpload"
      :title="avatarActionLabel"
      :aria-label="avatarActionLabel || t('account.avatar.title')"
      @click="openPicker"
    >
      <Avatar
        :src="src"
        :name="name"
        :size-class="sizeClass"
        :text-class="textClass"
      />
    </button>

    <Tooltip
      adaptive
      v-if="showCornerAction"
      :text="cornerActionLabel"
      triggerClass="absolute right-0 bottom-0"
      placement="bottom"
    >
      <button
        type="button"
        class="btn btn-circle btn-outline btn-xs border-base-300 bg-base-100 hover:bg-base-200 shadow-sm"
        :disabled="disabled || saving"
        :title="cornerActionLabel"
        :aria-label="cornerActionLabel"
        @click="onCornerAction"
      >
        <span
          v-if="saving"
          class="loading loading-spinner loading-xs"
          aria-hidden="true"
        ></span>
        <i
          v-else
          :class="shouldRemove ? 'ri-delete-bin-line' : 'ri-camera-line'"
          class="text-xs"
          aria-hidden="true"
        ></i>
      </button>
    </Tooltip>

    <input
      ref="fileInputEl"
      type="file"
      accept=".webp,.jpg,.jpeg,.png,image/webp,image/jpeg,image/png"
      class="hidden"
      @change="onFileSelected"
    />

    <AvatarCropModal
      :visible="cropOpen"
      :file="pendingFile"
      :saving="saving"
      @close="onModalClose"
      @reselect="openPicker"
      @save="onCropSave"
    />
  </div>
</template>

<script setup>
import { computed, ref } from "vue";
import AvatarCropModal from "@/components/account/AvatarCropModal.vue";
import Avatar from "@/components/auth/Avatar.vue";
import Tooltip from "@/components/display/Tooltip.vue";
import { useLocale } from "@/i18n";

const ALLOWED_FILE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const ALLOWED_EXTS = new Set(["webp", "jpg", "jpeg", "png"]);
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

const props = defineProps({
  src: { type: String, default: "" },
  name: { type: String, default: "" },
  sizeClass: { type: String, default: "size-20" },
  textClass: { type: String, default: "text-3xl" },
  canUpload: { type: Boolean, default: true },
  canRemove: { type: Boolean, default: true },
  saving: Boolean,
  disabled: Boolean,
});
const emit = defineEmits(["upload", "remove", "invalid-file"]);

const { t } = useLocale();

const fileInputEl = ref(null);
const dragActive = ref(false);
const cropOpen = ref(false);
const pendingFile = ref(null);

const hasAvatar = computed(() => Boolean(props.src));
const shouldRemove = computed(() => hasAvatar.value && props.canRemove);
const showCornerAction = computed(
  () => shouldRemove.value || (!hasAvatar.value && props.canUpload),
);
const avatarActionLabel = computed(() => {
  if (!props.canUpload) return undefined;
  return t(
    hasAvatar.value ? "account.avatar.reselect" : "account.avatar.upload",
  );
});
const cornerActionLabel = computed(() =>
  t(
    shouldRemove.value
      ? "account.avatar.removeCustom"
      : "account.avatar.upload",
  ),
);

function openPicker() {
  if (props.disabled || props.saving || !props.canUpload) return;
  if (fileInputEl.value) fileInputEl.value.value = "";
  fileInputEl.value?.click();
}

function acceptFile(file) {
  if (!file) return;
  const ext = file.name.split(".").at(-1)?.toLowerCase();
  if (
    (file.type && !ALLOWED_FILE_TYPES.has(file.type)) ||
    (!file.type && !ALLOWED_EXTS.has(ext))
  ) {
    emit("invalid-file", "MEDIA_UNSUPPORTED_TYPE");
    return;
  }
  if (file.size > MAX_SOURCE_BYTES) {
    emit("invalid-file", "MEDIA_TOO_LARGE");
    return;
  }
  pendingFile.value = file;
  cropOpen.value = true;
}

function onFileSelected(event) {
  const file = event.target?.files?.[0];
  event.target.value = "";
  acceptFile(file);
}

function onDragEnter() {
  if (props.disabled || props.saving || !props.canUpload) return;
  dragActive.value = true;
}

function onDrop(event) {
  dragActive.value = false;
  if (props.disabled || props.saving || !props.canUpload) return;
  acceptFile(event.dataTransfer?.files?.[0]);
}

function forceCloseCrop() {
  cropOpen.value = false;
  pendingFile.value = null;
}

function onModalClose() {
  if (props.saving) return;
  forceCloseCrop();
}

function onCropSave({ blob, name }) {
  if (props.saving) return;
  emit("upload", { blob, name, done: forceCloseCrop });
}

function onCornerAction() {
  if (props.disabled || props.saving) return;
  if (shouldRemove.value) emit("remove");
  else openPicker();
}
</script>
