<template>
  <div class="space-y-4">
    <!-- 1. 顶部播放与核心操作栏 -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 bg-base-100 p-4"
    >
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center gap-2">
          <span class="text-xs font-medium text-base-content/70">{{
            t("admin.homeSlides.order")
          }}</span>
          <div
            class="tabs tabs-box tabs-sm"
            role="radiogroup"
            :aria-label="t('admin.homeSlides.order')"
          >
            <button
              v-for="mode in slideOrders"
              :key="mode"
              type="button"
              role="radio"
              :aria-checked="model.order === mode"
              class="tab"
              :class="{ 'tab-active font-medium': model.order === mode }"
              @click="model.order = mode"
            >
              {{ t("admin.homeSlides.orders." + mode) }}
            </button>
          </div>
        </div>
        <label class="input input-sm validator w-fit">
          <span class="label">{{ t("admin.homeSlides.interval") }}</span>
          <input
            v-model.number="intervalSeconds"
            type="number"
            min="3"
            max="30"
            step="1"
            required
            class="w-12 text-center font-mono tabular-nums"
          />
          <span class="label">{{ t("admin.homeSlides.secondsUnit") }}</span>
        </label>
        <span
          class="badge badge-soft badge-sm tabular-nums"
          :class="enabledCount ? 'badge-primary' : 'badge-warning'"
        >
          {{
            t("admin.homeSlides.enabledSummary", {
              enabled: enabledCount,
              total: model.items.length,
            })
          }}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="newUploadInput"
          type="file"
          class="hidden"
          :accept="PUBLIC_MEDIA_ACCEPT"
          multiple
          @change="handleNewUpload"
        />
        <input
          ref="replaceUploadInput"
          type="file"
          class="hidden"
          :accept="PUBLIC_MEDIA_ACCEPT"
          @change="handleReplaceUpload"
        />
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="media.uploading.value || model.items.length >= 40"
          @click="newUploadInput?.click()"
        >
          <span
            v-if="media.uploading.value"
            class="loading loading-spinner loading-xs"
          ></span>
          <i v-else class="ri-upload-2-line text-sm" aria-hidden="true"></i>
          {{ t("admin.homeSlides.uploadPhoto") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          @click="openMediaLibrary('manage')"
        >
          <i class="ri-folder-image-line text-sm" aria-hidden="true"></i>
          {{ t("admin.homeSlides.mediaLibrary") }}
          <span
            v-if="media.loaded.value"
            class="badge badge-ghost badge-xs font-mono tabular-nums"
          >
            {{ media.totalCount.value }}
          </span>
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          :disabled="model.items.length >= 40"
          @click="addBlank"
        >
          <i class="ri-add-line text-sm" aria-hidden="true"></i>
          {{ t("admin.homeSlides.addManual") }}
        </button>
      </div>
    </div>

    <!-- 2. 画廊筛选与全局预览语言条 -->
    <div
      v-if="model.items.length"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <div
        class="tabs tabs-box tabs-sm"
        role="tablist"
        :aria-label="t('admin.slides')"
      >
        <button
          v-for="tab in filterTabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="galleryFilter === tab.id"
          class="tab gap-1"
          :class="{ 'tab-active font-medium': galleryFilter === tab.id }"
          @click="galleryFilter = tab.id"
        >
          {{ tab.label }}
          <span class="font-mono text-xs opacity-70 tabular-nums">{{
            tab.count
          }}</span>
        </button>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-xs text-base-content/65">{{
          t("admin.homeSlides.previewLocale")
        }}</span>
        <div
          class="tabs tabs-box tabs-sm"
          role="radiogroup"
          :aria-label="t('admin.homeSlides.previewLocale')"
        >
          <button
            v-for="item in SLIDE_LOCALE_TABS"
            :key="item.code"
            type="button"
            role="radio"
            :aria-checked="previewLocale === item.code"
            class="tab"
            :class="{ 'tab-active font-medium': previewLocale === item.code }"
            @click="previewLocale = item.code"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- 3. 4:5 视觉画廊网格 -->
    <p
      v-if="!visibleEntries.length"
      class="rounded-box border border-dashed border-base-300 py-10 text-center text-sm text-base-content/65"
    >
      {{ t("admin.empty") }}
    </p>
    <div v-else class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      <article
        v-for="{ slide, index, localeInfo } in visibleEntries"
        :key="slide.key"
        :draggable="isSequential"
        class="group flex flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 transition-all"
        :class="[
          dragKey === slide.key ? 'scale-[0.98] opacity-45' : '',
          dropKey === slide.key && dragKey && dragKey !== slide.key
            ? 'ring-2 ring-primary ring-offset-2 ring-offset-base-100'
            : '',
          !slide.enabled ? 'border-dashed' : 'hover:border-primary/45',
        ]"
        @dragstart="onDragStart(slide.key, $event)"
        @dragover.prevent="onDragOver(slide.key)"
        @drop.prevent="onDrop(slide.key)"
        @dragend="onDragEnd"
      >
        <!-- 点击热区：照片 + 图注（无嵌套按钮，零误触） -->
        <button
          type="button"
          class="flex flex-1 flex-col text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          @click="openEditor(slide.key)"
        >
          <div class="relative aspect-4/5 w-full overflow-hidden bg-base-200">
            <img
              v-if="slide.src && !brokenPreviews.has(previewKey(slide))"
              :src="slide.src"
              :alt="cardTitle(slide)"
              :style="slideImageStyle(slide)"
              loading="lazy"
              draggable="false"
              class="size-full object-cover transition-transform duration-300"
              :class="{ 'opacity-45 grayscale': !slide.enabled }"
              @error="markBroken(slide)"
            />
            <span
              v-else
              class="grid size-full place-items-center text-base-content/35"
            >
              <i class="ri-image-line text-3xl" aria-hidden="true"></i>
            </span>
            <div
              class="pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1"
            >
              <span
                v-if="index === firstEnabledIndex"
                class="badge badge-primary badge-xs shadow-xs"
              >
                {{ t("admin.homeSlides.openingBadge") }}
              </span>
              <span
                v-else-if="isSequential"
                class="badge badge-neutral badge-xs font-mono tabular-nums shadow-xs"
              >
                #{{ index + 1 }}
              </span>
            </div>
            <span
              v-if="!slide.enabled"
              class="badge badge-neutral badge-xs pointer-events-none absolute top-2 right-2 shadow-xs"
            >
              {{ t("admin.statusHidden") }}
            </span>
            <span
              class="pointer-events-none absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-base-100/90 text-base-content opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              aria-hidden="true"
            >
              <i class="ri-edit-line text-sm"></i>
            </span>
          </div>

          <div class="flex flex-1 flex-col gap-1 p-3">
            <p
              class="line-clamp-2 text-sm leading-snug font-medium"
              :class="
                !slide.enabled
                  ? 'text-base-content/50'
                  : hasLocaleCoverage(slide, previewLocale)
                    ? ''
                    : 'text-base-content/55 italic'
              "
            >
              {{ cardTitle(slide) }}
            </p>
            <p
              class="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-base-content/55"
            >
              <span v-if="cardLocation(slide)" class="truncate">{{
                cardLocation(slide)
              }}</span>
              <span
                v-if="cardLocation(slide) && slide.shotDate"
                aria-hidden="true"
                >·</span
              >
              <span v-if="slide.shotDate" class="font-mono tabular-nums">{{
                slide.shotDate
              }}</span>
            </p>
          </div>
        </button>

        <!-- 独立底栏控件：启用开关 + 多语进度 + 设为首图 + 顺序模式拖拽把手 -->
        <div
          class="flex items-center justify-between gap-1.5 border-t border-base-300/60 bg-base-200/25 px-2.5 py-1.5"
        >
          <div class="flex items-center gap-2">
            <input
              v-model="slide.enabled"
              type="checkbox"
              class="toggle toggle-primary toggle-xs"
              :aria-label="t('admin.enabled') + ' · ' + cardTitle(slide)"
            />
            <Tooltip
              adaptive
              placement="top"
              :text="
                localeInfo.missing.length
                  ? t('admin.homeSlides.missingLocales', {
                      locales: localeInfo.missing.join(' / '),
                    })
                  : t('admin.homeSlides.localeProgress', {
                      count: localeInfo.filled,
                      total: SLIDE_LOCALES.length,
                    })
              "
            >
              <span
                class="badge badge-xs font-mono tabular-nums"
                :class="
                  localeInfo.missing.length
                    ? 'badge-warning badge-soft'
                    : 'badge-ghost text-base-content/55'
                "
              >
                {{ localeInfo.filled }}/{{ SLIDE_LOCALES.length }}
              </span>
            </Tooltip>
          </div>
          <div class="flex items-center gap-0.5">
            <Tooltip
              adaptive
              placement="top"
              :text="
                index > 0
                  ? t('admin.homeSlides.pinOpening')
                  : t('admin.homeSlides.pinned')
              "
            >
              <button
                type="button"
                class="btn btn-ghost btn-square btn-xs"
                :aria-label="t('admin.homeSlides.pinOpening')"
                :disabled="index <= 0"
                @click="pinFirst(index)"
              >
                <i
                  class="text-sm"
                  :class="
                    index > 0
                      ? 'ri-pushpin-line'
                      : 'ri-pushpin-fill text-primary'
                  "
                  aria-hidden="true"
                ></i>
              </button>
            </Tooltip>
            <Tooltip
              v-if="isSequential"
              adaptive
              placement="top"
              :text="t('admin.homeSlides.dragToReorder')"
            >
              <span
                class="grid size-6 cursor-grab place-items-center text-base-content/45 active:cursor-grabbing"
                aria-hidden="true"
              >
                <i class="ri-draggable text-base"></i>
              </span>
            </Tooltip>
          </div>
        </div>
      </article>
    </div>
  </div>

  <!-- 4. 单图聚焦编辑抽屉 -->
  <HomeSlideDrawer
    ref="editorDrawerRef"
    :slide="editingSlide"
    :slide-index="editingIndex"
    :total="model.items.length"
    :order-mode="model.order"
    :is-opening="editingIndex >= 0 && editingIndex === firstEnabledIndex"
    :broken="
      Boolean(editingSlide && brokenPreviews.has(previewKey(editingSlide)))
    "
    :uploading="media.uploading.value"
    :edit-locale="previewLocale"
    :builtin-for="builtinFor"
    :has-prev="editingVisiblePos > 0"
    :has-next="
      editingVisiblePos >= 0 && editingVisiblePos < visibleEntries.length - 1
    "
    :duplicate-id="
      Boolean(
        editingSlide &&
        editingSlide.id.trim() &&
        model.items.some(
          (item) =>
            item.key !== editingSlide.key &&
            item.id.trim() === editingSlide.id.trim(),
        ),
      )
    "
    @update:edit-locale="previewLocale = $event"
    @close="editingKey = null"
    @broken="editingSlide && markBroken(editingSlide)"
    @pin="editingIndex > 0 && pinFirst(editingIndex)"
    @reorder="editingIndex >= 0 && moveTo(editingIndex, $event)"
    @replace="editingSlide && triggerReplace(editingSlide)"
    @pick-library="openMediaLibrary('pick')"
    @remove="editingIndex >= 0 && removeEditingSlide()"
    @step="stepEditing"
  />

  <!-- 5. 独立可筛选 R2 媒体库宽画布弹窗（top-layer 叠于单图抽屉之上） -->
  <HomeSlidesMediaModal
    :visible="mediaModalOpen"
    :mode="mediaModalMode"
    :current-src="editingSlide?.src || ''"
    :media="media"
    :draft-urls="draftUrls"
    :disable-add="model.items.length >= 40"
    @close="mediaModalOpen = false"
    @use="addFromLibrary"
    @pick="pickFromLibrary"
    @uploaded="onMediaModalUploaded"
  />
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useAdminMedia } from "@/features/admin/composables/useAdminMedia";
import {
  createUniqueSlideId,
  SLIDE_LOCALE_TABS,
  todaySlideIsoDate,
  useHomeSlideCaptions,
} from "@/features/admin/composables/useHomeSlideCaptions";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import {
  PUBLIC_MEDIA_ACCEPT,
  resolveSlideLocalizedText,
  SLIDE_LOCALES,
  SLIDE_SCALE_MIN,
  slideImageStyle,
} from "../../../../shared/media.js";
import { slideOrders } from "../../../../shared/site-config.js";
import HomeSlideDrawer from "./HomeSlideDrawer.vue";
import HomeSlidesMediaModal from "./HomeSlidesMediaModal.vue";

const model = defineModel({ type: Object, required: true });
const { t, locale } = useLocale();
const toast = useToast({ soft: true });
const media = useAdminMedia();
const { builtinFor, hasLocaleCoverage, slideLocaleInfo } =
  useHomeSlideCaptions();

const brokenPreviews = reactive(new Set());
const previewLocale = ref(locale.value);
const galleryFilter = ref("all");
const editingKey = ref(null);
const mediaModalOpen = ref(false);
const mediaModalMode = ref("manage");
const dragKey = ref(null);
const dropKey = ref(null);
const editorDrawerRef = ref(null);
const newUploadInput = ref(null);
const replaceUploadInput = ref(null);
const replaceTarget = ref(null);

const isSequential = computed(() => model.value.order === "sequential");
const enabledCount = computed(
  () => model.value.items.filter((item) => item.enabled).length,
);
watch(enabledCount, (count, previous) => {
  if (count === 0 && previous > 0) {
    toast.warning(t("admin.homeSlides.zeroEnabledWarning"), { duration: 5000 });
  }
});
const firstEnabledIndex = computed(() =>
  model.value.items.findIndex((item) => item.enabled),
);
const draftUrls = computed(
  () => new Set(model.value.items.map((item) => item.src)),
);

const intervalSeconds = computed({
  get: () => Math.round((model.value.intervalMs || 6000) / 1000),
  set: (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    model.value.intervalMs =
      Math.min(30, Math.max(3, Math.round(parsed))) * 1000;
  },
});

const previewKey = (slide) => `${slide.key}:${slide.src}`;
const markBroken = (slide) => brokenPreviews.add(previewKey(slide));

const allEntries = computed(() =>
  model.value.items.map((slide, index) => ({
    slide,
    index,
    localeInfo: slideLocaleInfo(slide),
  })),
);

const incompleteCount = computed(
  () => allEntries.value.filter((e) => e.localeInfo.missing.length > 0).length,
);

const filterTabs = computed(() => {
  const total = model.value.items.length;
  const hidden = total - enabledCount.value;
  return [
    { id: "all", label: t("admin.all"), count: total },
    { id: "enabled", label: t("admin.enabled"), count: enabledCount.value },
    { id: "hidden", label: t("admin.statusHidden"), count: hidden },
    ...(incompleteCount.value || galleryFilter.value === "incomplete"
      ? [
          {
            id: "incomplete",
            label: t("admin.homeSlides.filterIncomplete"),
            count: incompleteCount.value,
          },
        ]
      : []),
  ];
});

const visibleEntries = computed(() =>
  allEntries.value.filter(({ slide, localeInfo }) => {
    if (galleryFilter.value === "enabled") return slide.enabled;
    if (galleryFilter.value === "hidden") return !slide.enabled;
    if (galleryFilter.value === "incomplete")
      return localeInfo.missing.length > 0;
    return true;
  }),
);

const editingIndex = computed(() =>
  editingKey.value
    ? model.value.items.findIndex((item) => item.key === editingKey.value)
    : -1,
);
const editingSlide = computed(() =>
  editingIndex.value >= 0 ? model.value.items[editingIndex.value] : null,
);
const editingVisiblePos = computed(() =>
  editingKey.value
    ? visibleEntries.value.findIndex(
        (entry) => entry.slide.key === editingKey.value,
      )
    : -1,
);

const cardDescription = (slide) =>
  resolveSlideLocalizedText(
    slide.description,
    previewLocale.value,
    builtinFor(slide, "description", previewLocale.value),
  );
const cardLocation = (slide) =>
  resolveSlideLocalizedText(
    slide.location,
    previewLocale.value,
    builtinFor(slide, "location", previewLocale.value),
  );
const cardTitle = (slide) =>
  cardDescription(slide) ||
  cardLocation(slide) ||
  slide.id ||
  t("admin.homeSlides.untitledSlide");

function pushSlide({ id, src, open = false }) {
  if (model.value.items.length >= 40) return null;
  const key = crypto.randomUUID();
  model.value.items.push({
    key,
    id: createUniqueSlideId(model.value.items, id),
    enabled: true,
    src,
    location: {},
    description: {},
    shotDate: todaySlideIsoDate(),
    focusX: 43,
    focusY: 50,
    scale: SLIDE_SCALE_MIN,
  });
  if (open) {
    galleryFilter.value = "all";
    editingKey.value = key;
  }
  return key;
}

const openEditor = (key) => {
  editingKey.value = key;
};
const addBlank = () => pushSlide({ id: "slide", src: "", open: true });

function addFromLibrary(item) {
  pushSlide({ id: item.file, src: item.url, open: false });
}

function pickFromLibrary(item) {
  if (editingSlide.value) editingSlide.value.src = item.url;
  mediaModalOpen.value = false;
}

function onMediaModalUploaded({ file, uploaded }) {
  if (mediaModalMode.value === "pick" && editingSlide.value) {
    editingSlide.value.src = uploaded.url;
    mediaModalOpen.value = false;
  } else if (mediaModalMode.value === "manage") {
    pushSlide({ id: file.name, src: uploaded.url, open: false });
  }
}

async function handleNewUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  let firstNewKey = null;
  for (const file of files) {
    if (model.value.items.length >= 40) break;
    const uploaded = await media.upload(file);
    if (uploaded) {
      const key = pushSlide({ id: file.name, src: uploaded.url, open: false });
      firstNewKey ||= key;
    }
  }
  if (firstNewKey) {
    galleryFilter.value = "all";
    editingKey.value = firstNewKey;
  }
}

function triggerReplace(slide) {
  replaceTarget.value = slide;
  replaceUploadInput.value?.click();
}

async function handleReplaceUpload(event) {
  const [file] = Array.from(event.target.files || []);
  event.target.value = "";
  const target = replaceTarget.value;
  replaceTarget.value = null;
  if (!file || !target) return;
  const uploaded = await media.upload(file);
  if (uploaded) target.src = uploaded.url;
}

function openMediaLibrary(mode) {
  mediaModalMode.value = mode;
  mediaModalOpen.value = true;
}

function pinFirst(index) {
  const [item] = model.value.items.splice(index, 1);
  model.value.items.unshift(item);
}

function moveTo(fromIndex, toIndex) {
  if (
    fromIndex === toIndex ||
    toIndex < 0 ||
    toIndex >= model.value.items.length
  )
    return;
  const [item] = model.value.items.splice(fromIndex, 1);
  model.value.items.splice(toIndex, 0, item);
}

function stepEditing(delta) {
  const nextPos = editingVisiblePos.value + delta;
  const target = visibleEntries.value[nextPos];
  if (target) editingKey.value = target.slide.key;
}

function removeEditingSlide() {
  const idx = editingIndex.value;
  if (idx < 0) return;
  const nextCandidate =
    visibleEntries.value[editingVisiblePos.value + 1] ||
    visibleEntries.value[editingVisiblePos.value - 1];
  model.value.items.splice(idx, 1);
  editingKey.value = nextCandidate ? nextCandidate.slide.key : null;
}

function onDragStart(key, event) {
  if (!isSequential.value) return;
  dragKey.value = key;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", key);
}

function onDragOver(key) {
  if (!isSequential.value || !dragKey.value) return;
  dropKey.value = key;
}

function onDrop(targetKey) {
  if (!isSequential.value || !dragKey.value || dragKey.value === targetKey) {
    onDragEnd();
    return;
  }
  const from = model.value.items.findIndex(
    (item) => item.key === dragKey.value,
  );
  const to = model.value.items.findIndex((item) => item.key === targetKey);
  if (from >= 0 && to >= 0) moveTo(from, to);
  onDragEnd();
}

function onDragEnd() {
  dragKey.value = null;
  dropKey.value = null;
}

async function revealSlide(slideKey, fieldName, message) {
  galleryFilter.value = "all";
  editingKey.value = slideKey;
  await nextTick();
  await editorDrawerRef.value?.focusField(fieldName, message);
}

function refreshLibrary() {
  if (media.loaded.value) void media.load();
}

defineExpose({ revealSlide, refreshLibrary });
</script>
