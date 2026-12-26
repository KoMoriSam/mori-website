<template>
  <component
    :is="embedded || !mobile ? 'nav' : 'div'"
    :class="[
      'not-prose min-w-0 w-full max-w-full',
      embedded
        ? 'flex h-full min-h-0 flex-col'
        : mobile
          ? popupOnly
            ? 'contents'
            : 'relative'
          : 'flex h-full min-h-0 flex-col',
    ]"
    :role="mobile && popupOnly && !embedded ? 'navigation' : undefined"
    :aria-label="mobile && !popupOnly && !embedded ? undefined : ariaLabel"
  >
    <div
      v-if="!popupOnly && !embedded"
      ref="handleElement"
      :data-mobile-toc-handle="mobile ? '' : undefined"
      :class="[
        mobile
          ? 'pointer-events-auto relative rounded-box border border-transparent'
          : 'mb-3 shrink-0',
        mobile && compact
          ? 'rounded-none border-0 p-0'
          : mobile
            ? 'p-2'
            : '',
      ]"
    >
      <div
        v-if="mobile"
        data-mobile-toc-surface
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 rounded-box border border-base-300/90 bg-base-100 [contain:strict]"
        :class="compact ? 'opacity-0' : 'opacity-100'"
      ></div>
      <div
        :data-mobile-toc-label="mobile ? '' : undefined"
        :class="[
          mobile && compact
            ? 'pointer-events-none absolute inset-x-2 top-2 opacity-0'
            : mobile
              ? 'relative opacity-100'
              : '',
        ]"
        :aria-hidden="mobile && compact ? 'true' : undefined"
      >
        <div
          :class="mobile ? 'min-h-0 overflow-hidden' : undefined"
          :inert="mobile && compact"
        >
          <component
            :is="mobile ? 'button' : 'div'"
            ref="triggerElement"
            :type="mobile ? 'button' : undefined"
            :class="[
              'flex w-full min-w-0 items-center gap-2',
              mobile
                ? 'h-auto flex-nowrap justify-start rounded-box px-1 text-left transition-colors hover:bg-base-200/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
                : 'justify-between',
            ]"
            :aria-expanded="mobile ? expanded : undefined"
            :aria-controls="
              isMobileDropdown
                ? expanded
                  ? popover?.id
                  : undefined
                : mobile
                  ? contentId
                  : undefined
            "
            @click="toggleMenu"
          >
            <i
              :class="[iconClass, 'shrink-0 text-2xl text-primary']"
              aria-hidden="true"
            ></i>

            <template v-if="mobile">
              <span class="min-w-0 flex-1 text-xs py-0">
                <span
                  class="flex min-w-0 items-center gap-2 leading-tight justify-start"
                >
                  <small class="min-w-0 truncate font-bold">
                    {{ title }}
                  </small>
                  <small class="shrink-0 font-semibold text-primary">
                    {{ progressLabel }}
                  </small>
                </span>
                <Tooltip overflow-only placement="bottom" align="start" as="span" trigger-class=""
                  v-if="currentLabel"
                  class="min-w-0 mt-0.5 block text-left font-medium leading-tight text-base-content/80"
                  :text="currentLabel" :aria-label="currentLabel"
                ><span class="block min-w-0 truncate">
                  {{ currentLabel }}
                </span></Tooltip>
              </span>
              <i
                class="ri-arrow-down-s-line shrink-0 transition-transform"
                :class="{ 'rotate-180': expanded }"
                aria-hidden="true"
              ></i>
            </template>

            <template v-else>
              <h2 class="truncate text-base font-bold">{{ title }}</h2>
              <span class="ml-auto shrink-0 text-xs font-semibold text-primary">
                {{ progressLabel }}
              </span>
            </template>
          </component>
        </div>
      </div>

      <button
        v-if="mobile"
        type="button"
        data-mobile-toc-track
        :class="[
          'relative left-1/2 block h-1.5 -translate-x-1/2 cursor-pointer border-0 bg-transparent p-0 before:absolute before:inset-x-0 before:top-0 before:h-6 before:content-[\'\'] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          compact
            ? 'w-[calc(100%+var(--reader-page-gutter,0px)*2)] rounded-none'
            : 'mt-2 mb-1 w-full rounded-box',
        ]"
        :aria-expanded="!compact"
        :aria-label="compactToggleLabel"
        @click="toggleCompact"
      >
        <progress
          :class="[
            'progress progress-primary block h-1.5 w-full',
            compact &&
              'rounded-none bg-base-300 [&::-moz-progress-bar]:rounded-none [&::-webkit-progress-bar]:rounded-none [&::-webkit-progress-value]:rounded-none',
          ]"
          :value="normalizedProgress"
          max="100"
          aria-hidden="true"
        ></progress>
      </button>

      <progress
        v-else
        class="progress progress-primary mt-2 block h-1.5 w-full"
        :value="normalizedProgress"
        max="100"
        :aria-label="title"
        :aria-valuetext="progressLabel"
      ></progress>
    </div>

    <Popover
      v-if="isMobileDropdown"
      ref="popover"
      :label="ariaLabel"
      placement="bottom"
      align="center"
      :gap="8"
      panel-class="flex flex-col overflow-hidden w-(--popover-anchor-width) p-3 shadow-xl"
      @open="expanded = true"
      @close="expanded = false"
    >
      <slot />
      <div
        v-if="$slots.footer"
        class="mt-3 shrink-0 border-t border-base-300 pt-2.5"
      >
        <slot name="footer" :close="closeMenu" />
      </div>
    </Popover>

    <div
      v-else-if="contentMounted && !mobile && !embedded"
      class="min-h-0 flex-1"
      :class="
        $slots.footer
          ? 'grid grid-cols-1 grid-rows-[repeat(2,minmax(0,auto))] content-start gap-4'
          : 'flex flex-col'
      "
    >
      <div
        :class="
          $slots.footer
            ? 'flex min-h-0 flex-col overflow-hidden'
            : desktopContentClass
        "
      >
        <slot />
      </div>

      <div
        v-if="$slots.footer"
        class="flex min-h-0 flex-col border-t border-base-300 pt-3"
      >
        <slot name="footer" :close="closeMenu" />
      </div>
    </div>

    <div
      v-else-if="contentMounted"
      v-show="contentVisible"
      :id="mobile ? contentId : undefined"
      :class="
        embedded
          ? desktopContentClass
          : 'fixed inset-x-4 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.75rem)] z-drawer mx-auto max-h-[min(70dvh,36rem)] max-w-lg overflow-hidden rounded-box border border-base-300 bg-base-100 p-3 shadow-xl'
      "
    >
      <slot />
    </div>

    <div
      v-if="$slots.bottom && !mobile && !embedded"
      class="shrink-0 pt-4"
    >
      <div class="border-t border-base-300 pt-3">
        <slot name="bottom" :close="closeMenu" />
      </div>
    </div>
  </component>
</template>

<script setup>
import Popover from "@/ui/display/Popover.vue";
import Tooltip from "@/ui/display/Tooltip.vue";

import { useLocale } from '@/i18n';
const { t: translate } = useLocale();

import { computed, onBeforeUnmount, ref, useId, watch } from "vue";

const props = defineProps({
  mobile: { type: Boolean, default: false },
  popupOnly: { type: Boolean, default: false },
  embedded: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
  title: { type: String, required: true },
  ariaLabel: { type: String, required: true },
  iconClass: { type: String, required: true },
  progress: { type: Number, default: 0 },
  progressLabel: { type: String, required: true },
  currentLabel: { type: String, default: "" },
  desktopContentClass: {
    type: String,
    default: "min-h-0 flex-1",
  },
});

const emit = defineEmits([
  "toggle-compact",
  "menu-open-change",
  "visibility-change",
]);

const expanded = ref(false);
const handleElement = ref(null);
const triggerElement = ref(null);
const popover = ref(null);
const contentId = useId();
const isMobileDropdown = computed(
  () => props.mobile && !props.popupOnly && !props.embedded,
);
const normalizedProgress = computed(() =>
  Math.min(100, Math.max(0, Number(props.progress) || 0)),
);
const contentVisible = computed(
  () =>
    props.embedded ||
    !props.mobile ||
    (expanded.value && (props.popupOnly || !props.compact)),
);
const contentMounted = ref(false);
const compactToggleLabel = computed(
  () => `${props.compact ? translate('reader.toc.expand') : translate('reader.toc.collapse')}${props.ariaLabel}`,
);

watch(
  () => props.compact,
  (compact) => {
    if (!compact) return;
    if (isMobileDropdown.value) popover.value?.close({ restoreFocus: false });
    else expanded.value = false;
  },
);

watch(expanded, (open) => {
  if (props.mobile) emit("menu-open-change", open);
});

watch(contentVisible, (visible) => {
  if (visible) contentMounted.value = true;
  emit("visibility-change", visible);
}, { immediate: true });

onBeforeUnmount(() => {
  if (props.mobile && expanded.value) emit("menu-open-change", false);
});

const toggleMenu = () => {
  if (!props.mobile) return;
  if (isMobileDropdown.value) {
    if (expanded.value) popover.value?.close();
    else void popover.value?.show(handleElement.value, triggerElement.value);
    return;
  }
  expanded.value = !expanded.value;
};

const toggleCompact = () => {
  if (props.mobile) emit("toggle-compact");
};

const closeMenu = () => {
  if (isMobileDropdown.value) popover.value?.close({ restoreFocus: false });
  expanded.value = false;
};

defineExpose({ closeMenu, toggleMenu });
</script>
