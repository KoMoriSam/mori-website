<template>
  <Drawer
    :visible="Boolean(slide)"
    :title="drawerTitle"
    panel-class="max-w-4xl"
    :scroll-key="activeSlide?.key ?? ''"
    @close="emit('close')"
  >
    <template v-if="activeSlide" #title>
      <div class="flex min-w-0 flex-wrap items-center gap-2.5">
        <h2 class="truncate font-serif text-lg leading-snug font-bold">
          {{ drawerTitle }}
        </h2>
        <span v-if="isOpening" class="badge badge-primary badge-soft badge-sm">
          {{ t("admin.homeSlides.openingBadge") }}
        </span>
        <span
          v-else-if="orderMode === 'sequential'"
          class="badge badge-ghost badge-sm font-mono"
        >
          #{{ slideIndex + 1 }}
        </span>
      </div>
    </template>

    <template v-if="activeSlide" #header-details>
      <div
        class="mt-3 flex flex-wrap items-center justify-between gap-2 min-h-9"
      >
        <label
          class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-base-content/80"
        >
          <input
            v-model="activeSlide.enabled"
            type="checkbox"
            class="toggle toggle-primary toggle-sm"
            :disabled="!slide"
          />
          {{ t(activeSlide.enabled ? "admin.enabled" : "admin.statusHidden") }}
        </label>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="!slide || slideIndex <= 0"
          @click="emit('pin')"
        >
          <i class="ri-pushpin-line text-sm" aria-hidden="true"></i>
          {{ t("admin.homeSlides.pinOpening") }}
        </button>
      </div>
    </template>

    <fieldset
      v-if="activeSlide"
      ref="bodyRef"
      :disabled="!slide"
      class="min-w-0"
    >
      <div class="grid gap-6 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
        <HomeSlideFocusStage
          :slide="activeSlide"
          :broken="broken"
          :uploading="uploading"
          :description="previewDescription"
          :location="previewLocation"
          :year="previewYear"
          @broken="emit('broken')"
          @replace="emit('replace')"
          @pick-library="emit('pick-library')"
        />

        <div class="min-w-0 space-y-4">
          <!-- 1. 多语文案 -->
          <div
            class="space-y-3 rounded-box border border-base-300/80 bg-base-200/20 p-3.5"
          >
            <div
              class="flex flex-wrap items-center justify-between gap-2 min-h-9"
            >
              <div
                class="tabs tabs-box tabs-sm"
                role="tablist"
                :aria-label="t('admin.homeSlides.captionLocale')"
              >
                <button
                  v-for="item in SLIDE_LOCALE_TABS"
                  :key="item.code"
                  type="button"
                  role="tab"
                  :aria-selected="editLocale === item.code"
                  class="tab gap-1.5"
                  :class="{
                    'tab-active font-medium': editLocale === item.code,
                  }"
                  @click="emit('update:editLocale', item.code)"
                >
                  {{ item.label }}
                  <span
                    class="status status-xs"
                    :class="localeDotClass(item.code)"
                    aria-hidden="true"
                  ></span>
                </button>
              </div>
              <button
                v-if="hasCustomInLocale(editLocale)"
                type="button"
                class="btn btn-ghost btn-xs text-base-content/70"
                @click="clearLocaleCaption"
              >
                {{ t("admin.homeSlides.clearLocaleCaption") }}
              </button>
              <button
                v-else-if="builtinLoc || builtinDesc"
                type="button"
                class="btn btn-ghost btn-xs text-primary"
                @click="copyBuiltinCaption"
              >
                {{ t("admin.homeSlides.copyBuiltinCaption") }}
              </button>
            </div>

            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.homeSlides.description") }}
              </legend>
              <textarea
                :value="activeSlide.description[editLocale] || ''"
                rows="2"
                maxlength="240"
                class="textarea w-full bg-base-100"
                :placeholder="
                  builtinDesc || t('admin.homeSlides.descriptionPlaceholder')
                "
                @input="setLocalized('description', $event.target.value)"
              ></textarea>
            </fieldset>

            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.homeSlides.location") }}
              </legend>
              <input
                :value="activeSlide.location[editLocale] || ''"
                type="text"
                class="input w-full bg-base-100"
                maxlength="80"
                :placeholder="
                  builtinLoc || t('admin.homeSlides.locationPlaceholder')
                "
                @input="setLocalized('location', $event.target.value)"
              />
            </fieldset>
          </div>

          <!-- 2. 拍摄日期 + 顺序位置（仅顺序轮播可见） -->
          <div
            class="grid gap-3"
            :class="
              orderMode === 'sequential' ? 'sm:grid-cols-[1fr_8.5rem]' : ''
            "
          >
            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.homeSlides.shotDate") }}
              </legend>
              <div class="join validator w-full">
                <input
                  :value="activeSlide.shotDate ?? ''"
                  data-slide-field="shotDate"
                  type="text"
                  class="input validator join-item min-w-0 flex-1 font-mono"
                  maxlength="10"
                  :pattern="SLIDE_DATE_INPUT_PATTERN"
                  :placeholder="t('admin.homeSlides.shotDatePlaceholder')"
                  @input="setShotDate($event.target.value, $event.target)"
                />
                <Tooltip
                  placement="top"
                  :text="t('admin.homeSlides.pickDate')"
                >
                  <button
                    type="button"
                    class="btn btn-outline btn-square border-base-300 join-item relative"
                    :aria-label="t('admin.homeSlides.pickDate')"
                    @click="openDatePicker"
                  >
                    <i
                      class="ri-calendar-event-line text-base"
                      aria-hidden="true"
                    ></i>
                    <input
                      ref="datePicker"
                      type="date"
                      tabindex="-1"
                      min="1900-01-01"
                      max="2100-12-31"
                      class="pointer-events-none absolute inset-0 size-full opacity-0"
                      :value="isoPickerValue"
                      @input="onPickDate($event.target.value)"
                    />
                  </button>
                </Tooltip>
                <Tooltip
                  v-if="activeSlide.shotDate"
                  placement="top"
                  :text="t('admin.homeSlides.clearDate')"
                >
                  <button
                    type="button"
                    class="btn btn-outline btn-square border-base-300 join-item"
                    :aria-label="t('admin.homeSlides.clearDate')"
                    @click="activeSlide.shotDate = null"
                  >
                    <i class="ri-close-line text-base" aria-hidden="true"></i>
                  </button>
                </Tooltip>
              </div>
              <p class="validator-hint hidden">
                {{ shotDateHint }}
              </p>
            </fieldset>

            <fieldset v-if="orderMode === 'sequential'" class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.homeSlides.position") }}
              </legend>
              <select
                :value="slideIndex"
                class="select w-full font-mono"
                :aria-label="t('admin.homeSlides.position')"
                @change="emit('reorder', Number($event.target.value))"
              >
                <option v-for="pos in total" :key="pos" :value="pos - 1">
                  #{{ pos }}
                </option>
              </select>
            </fieldset>
          </div>

          <!-- 3. 低频技术字段折叠收纳 -->
          <details
            :open="advancedOpen"
            class="collapse collapse-arrow rounded-box border border-base-300/80 bg-base-100"
            @toggle="advancedOpen = $event.target.open"
          >
            <summary
              class="collapse-title text-sm font-medium text-base-content/75"
            >
              {{ t("admin.homeSlides.advancedOptions") }}
            </summary>
            <div
              class="collapse-content space-y-3 border-t border-base-300/60 pt-3"
            >
              <div>
                <label class="input validator w-full">
                  <span class="label">{{
                    t("admin.homeSlides.imageSrc")
                  }}</span>
                  <input
                    v-model.trim="activeSlide.src"
                    data-slide-field="src"
                    type="text"
                    class="font-mono"
                    maxlength="2048"
                    required
                    :pattern="SLIDE_SRC_INPUT_PATTERN"
                    placeholder="/api/media/slides/..."
                    @input="$event.target.setCustomValidity('')"
                  />
                </label>
                <p class="validator-hint hidden">
                  {{ slideSrcHint }}
                </p>
              </div>
              <div>
                <label class="input validator w-full">
                  <span class="label">{{ t("admin.fields.id") }}</span>
                  <input
                    v-model.trim="activeSlide.id"
                    data-slide-field="id"
                    type="text"
                    class="font-mono"
                    maxlength="80"
                    required
                    pattern="[a-z0-9\-]+"
                    placeholder="beihai-park"
                    @input="syncSlideIdValidity($event.target)"
                  />
                </label>
                <p class="validator-hint hidden">
                  {{ slideIdHint }}
                </p>
              </div>
            </div>
          </details>
        </div>
      </div>
    </fieldset>

    <template v-if="activeSlide" #footer>
      <div class="flex flex-wrap items-center justify-between gap-2 min-h-9">
        <button
          type="button"
          class="btn btn-ghost text-error"
          :disabled="!slide"
          @click="emit('remove')"
        >
          <i class="ri-delete-bin-line text-base" aria-hidden="true"></i
          >{{ t("admin.delete") }}
        </button>
        <div class="flex items-center gap-2">
          <div v-if="hasPrev || hasNext" class="join">
            <button
              type="button"
              class="btn btn-outline border-base-300 join-item"
              :disabled="!slide || !hasPrev"
              @click="emit('step', -1)"
            >
              <i class="ri-arrow-left-s-line text-base" aria-hidden="true"></i
              >{{ t("admin.homeSlides.prevSlide") }}
            </button>
            <button
              type="button"
              class="btn btn-outline border-base-300 join-item"
              :disabled="!slide || !hasNext"
              @click="emit('step', 1)"
            >
              {{ t("admin.homeSlides.nextSlide")
              }}<i
                class="ri-arrow-right-s-line text-base"
                aria-hidden="true"
              ></i>
            </button>
          </div>
          <button type="button" class="btn btn-primary" @click="emit('close')">
            {{ t("admin.homeSlides.done") }}
          </button>
        </div>
      </div>
    </template>
  </Drawer>
</template>

<script setup>
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { SLIDE_LOCALE_TABS } from "@/features/admin/composables/useHomeSlideCaptions";
import { useLocale } from "@/i18n";
import {
  SLIDE_DATE_INPUT_PATTERN,
  SLIDE_SRC_INPUT_PATTERN,
  resolveSlideLocalizedText,
  slideYearOf,
} from "../../../../shared/media.js";
import Drawer from "./Drawer.vue";
import HomeSlideFocusStage from "./HomeSlideFocusStage.vue";

const props = defineProps({
  slide: { type: Object, default: null },
  slideIndex: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  orderMode: { type: String, default: "shuffle" },
  isOpening: { type: Boolean, default: false },
  broken: { type: Boolean, default: false },
  uploading: { type: Boolean, default: false },
  editLocale: { type: String, required: true },
  builtinFor: { type: Function, required: true },
  hasPrev: { type: Boolean, default: false },
  hasNext: { type: Boolean, default: false },
  duplicateId: { type: Boolean, default: false },
});

const emit = defineEmits([
  "close",
  "broken",
  "pin",
  "reorder",
  "replace",
  "pick-library",
  "remove",
  "step",
  "update:editLocale",
]);
const { t } = useLocale();
const bodyRef = ref(null);
const datePicker = ref(null);
const advancedOpen = ref(false);
const lastSlide = shallowRef(props.slide);

watch(
  () => props.slide,
  (next) => {
    if (next) lastSlide.value = next;
  },
);

const activeSlide = computed(() => props.slide ?? lastSlide.value);
const builtinLoc = computed(() =>
  activeSlide.value
    ? props.builtinFor(activeSlide.value, "location", props.editLocale)
    : "",
);
const builtinDesc = computed(() =>
  activeSlide.value
    ? props.builtinFor(activeSlide.value, "description", props.editLocale)
    : "",
);
const previewLocation = computed(() =>
  activeSlide.value
    ? resolveSlideLocalizedText(
        activeSlide.value.location,
        props.editLocale,
        builtinLoc.value,
      )
    : "",
);
const previewDescription = computed(() =>
  activeSlide.value
    ? resolveSlideLocalizedText(
        activeSlide.value.description,
        props.editLocale,
        builtinDesc.value,
      )
    : "",
);
const previewYear = computed(() =>
  activeSlide.value ? slideYearOf(activeSlide.value.shotDate) : null,
);
const drawerTitle = computed(
  () =>
    previewDescription.value ||
    previewLocation.value ||
    activeSlide.value?.id ||
    t("admin.homeSlides.untitledSlide"),
);
const isoPickerValue = computed(() =>
  /^\d{4}-\d{2}-\d{2}$/.test(activeSlide.value?.shotDate || "")
    ? activeSlide.value.shotDate
    : "",
);
const shotDateHint = computed(() => {
  const raw = String(activeSlide.value?.shotDate ?? "").trim();
  const yearMatch =
    /^(\d{4})(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.exec(raw);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (year < 1900 || year > 2100) {
      return t("admin.homeSlides.invalidDateYearHint");
    }
  }
  return t("admin.homeSlides.invalidDateFormatHint");
});
const slideSrcHint = computed(() => {
  const src = String(activeSlide.value?.src ?? "").trim();
  if (!src) return t("admin.requiredHint");
  if (/^http:\/\//i.test(src)) {
    return t("admin.homeSlides.invalidSrcProtocolHint");
  }
  return t("admin.homeSlides.invalidSrcHint");
});
const slideIdHint = computed(() => {
  const id = String(activeSlide.value?.id ?? "").trim();
  if (!id) return t("admin.requiredHint");
  if (props.duplicateId) return t("admin.homeSlides.duplicateIdHint");
  return t("admin.homeSlides.invalidIdHint");
});

function syncSlideIdValidity(input) {
  input.setCustomValidity("");
}

watch(
  () => [props.slide?.key, props.duplicateId],
  ([, dup]) => {
    const field = bodyRef.value?.querySelector('[data-slide-field="id"]');
    field?.setCustomValidity?.(
      dup ? t("admin.homeSlides.duplicateIdHint") : "",
    );
  },
);

watch(
  () => props.slide?.key,
  () => {
    advancedOpen.value = Boolean(props.slide && !props.slide.src);
  },
);

const hasCustomInLocale = (code) =>
  Boolean(
    activeSlide.value?.location?.[code]?.trim() ||
    activeSlide.value?.description?.[code]?.trim(),
  );

function hasBuiltinInLocale(code) {
  if (!activeSlide.value) return false;
  return Boolean(
    props.builtinFor(activeSlide.value, "location", code) ||
    props.builtinFor(activeSlide.value, "description", code),
  );
}

function localeDotClass(code) {
  if (hasCustomInLocale(code)) return "status-primary";
  if (hasBuiltinInLocale(code)) return "status-success opacity-70";
  return "status-warning";
}

function setLocalized(field, value) {
  if (!props.slide) return;
  const next = { ...props.slide[field] };
  if (value.trim()) next[props.editLocale] = value;
  else delete next[props.editLocale];
  props.slide[field] = next;
}

function copyBuiltinCaption() {
  if (!props.slide) return;
  if (builtinLoc.value && !props.slide.location?.[props.editLocale]?.trim()) {
    props.slide.location = {
      ...props.slide.location,
      [props.editLocale]: builtinLoc.value,
    };
  }
  if (
    builtinDesc.value &&
    !props.slide.description?.[props.editLocale]?.trim()
  ) {
    props.slide.description = {
      ...props.slide.description,
      [props.editLocale]: builtinDesc.value,
    };
  }
}

function clearLocaleCaption() {
  if (!props.slide) return;
  const loc = { ...props.slide.location };
  const desc = { ...props.slide.description };
  delete loc[props.editLocale];
  delete desc[props.editLocale];
  props.slide.location = loc;
  props.slide.description = desc;
}

function setShotDate(raw, input) {
  input?.setCustomValidity?.("");
  if (props.slide) props.slide.shotDate = raw.trim() || null;
}

function openDatePicker() {
  const input = datePicker.value;
  if (!input) return;
  if (typeof input.showPicker === "function") {
    try {
      input.showPicker();
      return;
    } catch {
      /* Fall back to focus/click when showPicker is restricted. */
    }
  }
  input.focus();
  input.click();
}

const onPickDate = (value) => {
  if (value && props.slide) props.slide.shotDate = value;
};

async function focusField(fieldName, message) {
  if (fieldName === "src" || fieldName === "id") advancedOpen.value = true;
  await nextTick();
  const field = bodyRef.value?.querySelector(
    `[data-slide-field="${fieldName}"]`,
  );
  if (!field) return false;
  field.setCustomValidity?.(message || "");
  field.focus();
  field.reportValidity?.();
  return true;
}

defineExpose({ focusField });
</script>
