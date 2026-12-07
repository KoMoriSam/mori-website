<template>
  <section :aria-label="translate('common.theme.label')">
    <div class="-mx-1">
      <div class="px-1">
        <div
          class="grid gap-2 py-1 max-lg:gap-1.5"
          :class="
            isList ? 'grid-cols-1' : 'grid-cols-1 min-[22rem]:grid-cols-2'
          "
        >
          <label
            v-for="style in themeList"
            :key="style.value"
            class="focus-within:outline-primary relative flex min-h-14 w-full items-center gap-2 rounded-box border p-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 max-lg:min-h-12 max-lg:gap-1.5 max-lg:py-2 max-lg:pl-2"
            :class="[
              themeOptionClass(style),
              isList ? 'pr-10 max-lg:pr-9' : 'pr-8 max-lg:pr-7',
            ]"
          >
            <input
              v-model="themeStore.theme"
              type="radio"
              name="theme-navigation"
              class="absolute inset-0 cursor-pointer appearance-none rounded-box opacity-0"
              :aria-label="`${style.name}：${localizeText(style.description)}`"
              :value="style.value"
            />
            <span
              :data-theme="style.value"
              class="bg-base-100 border-base-content/15 grid size-8 shrink-0 grid-cols-2 place-content-center place-items-center gap-1 rounded-field border shadow-xs max-lg:size-7 p-1"
              aria-hidden="true"
            >
              <span
                class="bg-base-content size-2 rounded-full max-lg:size-1.5"
              ></span>
              <span
                class="bg-primary size-2 rounded-full max-lg:size-1.5"
              ></span>
              <span
                class="bg-secondary size-2 rounded-full max-lg:size-1.5"
              ></span>
              <span
                class="bg-accent size-2 rounded-full max-lg:size-1.5"
              ></span>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold">
                {{ style.name }}
              </span>
              <span class="text-base-content/55 block text-xs">
                {{ localizeText(style.description) }}
              </span>
            </span>
            <input
              type="checkbox"
              class="checkbox checkbox-primary checkbox-xs pointer-events-none absolute"
              :class="isList ? 'right-3 max-lg:right-2.5' : 'right-2'"
              :checked="isThemeActive(style)"
              tabindex="-1"
              aria-hidden="true"
            />
          </label>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useLocale } from "@/i18n";
import { useThemeStore } from "@/core/stores/theme";

const props = defineProps({
  layout: {
    type: String,
    default: "grid",
  },
});

const { t: translate, text: localizeText } = useLocale();
const themeStore = useThemeStore();
const { themeList } = storeToRefs(themeStore);
const isList = computed(() => props.layout === "list");

const isThemeActive = (style) => style.value === themeStore.theme;

const themeOptionClass = (style) =>
  isThemeActive(style)
    ? "border-primary/50 bg-primary/10"
    : "cursor-pointer border-base-300 hover:bg-base-200";
</script>
