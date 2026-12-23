<template>
  <Teleport v-if="mounted" to="body">
    <Modal
      :visible="visible"
      :title="
        t(
          mode === 'pick'
            ? 'admin.homeSlides.pickFromLibrary'
            : 'admin.homeSlides.mediaLibrary',
        )
      "
      button-mode="close"
      scroll-content
      panel-class="max-w-5xl"
      @close="emit('close')"
    >
      <template #header-details>
        <div
          class="mt-3 flex flex-wrap items-center justify-between gap-2 min-h-9.5"
        >
          <div class="flex flex-wrap items-center gap-2">
            <div
              class="tabs tabs-box tabs-sm"
              role="tablist"
              :aria-label="t('admin.homeSlides.mediaLibrary')"
            >
              <button
                v-for="tab in statusTabs"
                :key="tab.id"
                type="button"
                role="tab"
                :aria-selected="statusFilter === tab.id"
                class="tab gap-1.5"
                :class="{ 'tab-active font-medium': statusFilter === tab.id }"
                @click="statusFilter = tab.id"
              >
                {{ tab.label }}
                <span class="text-xs opacity-65 tabular-nums">{{
                  tab.count
                }}</span>
              </button>
            </div>
            <label
              class="input input-sm min-w-0 flex-1 sm:w-56 sm:flex-initial"
            >
              <i
                class="ri-search-line text-sm opacity-60"
                aria-hidden="true"
              ></i>
              <input
                v-model.trim="query"
                type="search"
                class="min-w-0 grow"
                :placeholder="t('admin.homeSlides.searchMedia')"
              />
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="media.loaded.value"
              class="badge badge-ghost badge-sm font-mono"
            >
              {{ media.totalCount.value }} / {{ media.maxObjects.value }} ·
              {{ formatMediaBytes(media.totalBytes.value) }}
            </span>
            <input
              ref="uploadInput"
              type="file"
              class="hidden"
              :accept="PUBLIC_MEDIA_ACCEPT"
              :multiple="mode === 'manage'"
              @change="handleUpload"
            />
            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="media.uploading.value"
              @click="uploadInput?.click()"
            >
              <span
                v-if="media.uploading.value"
                class="loading loading-spinner loading-xs"
              ></span>
              <i v-else class="ri-upload-2-line text-sm" aria-hidden="true"></i>
              {{ t("admin.homeSlides.uploadPhoto") }}
            </button>
            <Tooltip placement="top" :text="t('admin.refresh')">
              <button
                type="button"
                class="btn btn-ghost btn-square btn-sm"
                :disabled="media.loading.value"
                :aria-label="t('admin.refresh')"
                @click="media.load()"
              >
                <i class="ri-refresh-line text-base" aria-hidden="true"></i>
              </button>
            </Tooltip>
            <button
              v-if="mode === 'manage'"
              type="button"
              class="btn btn-outline btn-sm border-base-300 text-error"
              :disabled="!media.unusedCount.value || media.cleaning.value"
              @click="confirmCleanup = true"
            >
              <i class="ri-delete-bin-6-line text-sm" aria-hidden="true"></i>
              {{
                t("admin.homeSlides.cleanupUnused", {
                  count: media.unusedCount.value,
                })
              }}
            </button>
          </div>
        </div>
      </template>

      <template #description>
        <div
          v-if="media.loading.value && !media.loaded.value"
          class="flex items-center justify-center gap-2 py-12 text-sm text-base-content/65"
        >
          <span class="loading loading-spinner loading-sm"></span
          >{{ t("admin.loading") }}
        </div>
        <p
          v-else-if="!filteredItems.length"
          class="py-12 text-center text-sm text-base-content/65"
        >
          {{ t("admin.empty") }}
        </p>
        <div
          v-else
          class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
        >
          <div
            v-for="item in filteredItems"
            :key="item.key"
            class="flex flex-col overflow-hidden rounded-box border bg-base-100 transition-colors"
            :class="
              mode === 'pick' && item.url === currentSrc
                ? 'border-primary ring-2 ring-primary/30'
                : 'border-base-300'
            "
          >
            <div class="relative aspect-4/5 overflow-hidden bg-base-200">
              <img
                :src="item.url"
                :alt="item.file"
                loading="lazy"
                class="size-full object-cover"
              />
              <span
                class="badge badge-xs absolute top-1.5 left-1.5 shadow-xs"
                :class="isItemUsed(item) ? 'badge-success' : 'badge-neutral'"
              >
                {{
                  t(
                    isItemUsed(item)
                      ? "admin.homeSlides.inUse"
                      : "admin.homeSlides.unused",
                  )
                }}
              </span>
              <span
                v-if="mode === 'pick' && item.url === currentSrc"
                class="badge badge-primary badge-xs absolute top-1.5 right-1.5 shadow-xs"
              >
                {{ t("admin.homeSlides.currentImage") }}
              </span>
            </div>
            <div class="flex flex-1 flex-col gap-1.5 p-2.5">
              <p
                class="truncate font-mono text-xs text-base-content/80"
                :title="item.file"
              >
                {{ item.file }}
              </p>
              <p class="text-xs text-base-content/55 tabular-nums">
                {{ formatMediaBytes(item.size) }}
              </p>
              <div class="mt-auto flex items-center justify-between gap-1 pt-1">
                <template v-if="mode === 'pick'">
                  <button
                    type="button"
                    class="btn btn-xs flex-1"
                    :class="
                      item.url === currentSrc
                        ? 'btn-ghost btn-disabled'
                        : 'btn-primary btn-soft'
                    "
                    :disabled="item.url === currentSrc"
                    @click="emit('pick', item)"
                  >
                    {{
                      t(
                        item.url === currentSrc
                          ? "admin.homeSlides.currentImage"
                          : "admin.homeSlides.selectImage",
                      )
                    }}
                  </button>
                </template>
                <template v-else>
                  <span
                    v-if="isItemUsed(item)"
                    class="flex-1 truncate text-center text-xs font-medium text-base-content/45"
                  >
                    {{ t("admin.homeSlides.alreadyInSlideshow") }}
                  </span>
                  <template v-else>
                    <button
                      type="button"
                      class="btn btn-soft btn-primary btn-xs flex-1"
                      :disabled="disableAdd"
                      @click="emit('use', item)"
                    >
                      {{ t("admin.homeSlides.useInSlideshow") }}
                    </button>
                    <Tooltip placement="top" :text="t('admin.delete')">
                      <button
                        type="button"
                        class="btn btn-ghost btn-square btn-xs text-error"
                        :disabled="media.deletingFile.value === item.file"
                        :aria-label="t('admin.delete') + ' · ' + item.file"
                        @click="media.remove(item.file)"
                      >
                        <i
                          class="ri-delete-bin-line text-sm"
                          aria-hidden="true"
                        ></i>
                      </button>
                    </Tooltip>
                  </template>
                </template>
              </div>
            </div>
          </div>
        </div>
      </template>
    </Modal>

    <Modal
      :visible="confirmCleanup"
      :title="t('admin.homeSlides.cleanupTitle')"
      :description="
        t('admin.homeSlides.confirmCleanup', { count: media.unusedCount.value })
      "
      button-mode="confirm"
      :button-text="t('admin.confirm')"
      :cancel-text="t('admin.cancel')"
      :on-submit="executeCleanup"
      @close="confirmCleanup = false"
    />
  </Teleport>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { formatMediaBytes } from "@/features/admin/composables/useAdminMedia";
import { useLocale } from "@/i18n";
import { PUBLIC_MEDIA_ACCEPT } from "../../../../shared/media.js";

const props = defineProps({
  visible: { type: Boolean, default: false },
  mode: { type: String, default: "manage" },
  currentSrc: { type: String, default: "" },
  media: { type: Object, required: true },
  draftUrls: { type: Object, required: true },
  disableAdd: { type: Boolean, default: false },
});

const emit = defineEmits(["close", "use", "pick", "uploaded"]);
const { t } = useLocale();
const statusFilter = ref("all");
const query = ref("");
const confirmCleanup = ref(false);
const uploadInput = ref(null);
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});

const isItemUsed = (item) =>
  Boolean(item.inUse || props.draftUrls.has(item.url));

const counts = computed(() => {
  const list = props.media.items.value;
  let used = 0;
  for (const item of list) {
    if (isItemUsed(item)) used++;
  }
  return { all: list.length, unused: list.length - used, used };
});

const statusTabs = computed(() => [
  { id: "all", label: t("admin.all"), count: counts.value.all },
  {
    id: "unused",
    label: t("admin.homeSlides.unused"),
    count: counts.value.unused,
  },
  { id: "used", label: t("admin.homeSlides.inUse"), count: counts.value.used },
]);

const filteredItems = computed(() => {
  const needle = query.value.toLowerCase();
  return props.media.items.value.filter((item) => {
    const used = isItemUsed(item);
    if (statusFilter.value === "used" && !used) return false;
    if (statusFilter.value === "unused" && used) return false;
    if (needle && !item.file.toLowerCase().includes(needle)) return false;
    return true;
  });
});

watch(
  () => props.visible,
  (open) => {
    if (!open) return;
    statusFilter.value = "all";
    query.value = "";
    if (!props.media.loaded.value) void props.media.load();
  },
);

async function handleUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  for (const file of files) {
    const uploaded = await props.media.upload(file);
    if (!uploaded) continue;
    emit("uploaded", { file, uploaded });
    if (props.mode === "pick") break;
  }
}

async function executeCleanup() {
  await props.media.cleanup();
}
</script>
