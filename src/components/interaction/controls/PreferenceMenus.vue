<template>
  <Popover
    :label="t('common.theme.title')"
    trigger-class="btn btn-ghost btn-square btn-sm"
    panel-class="w-62 max-w-[calc(100vw-1rem)] p-3"
  >
    <template #trigger>
      <i :class="themes.currentTheme.icon" class="text-base" aria-hidden="true"></i>
    </template>
    <label class="mb-2 flex cursor-pointer items-center justify-between gap-2 px-1 text-sm">
      <span>{{ t("common.theme.system") }}</span>
      <input v-model="themes.followSystem" type="checkbox" class="toggle toggle-xs shrink-0" />
    </label>
    <ThemeController layout="list" />
  </Popover>
  <Popover
    v-if="!themeOnly"
    :label="t('common.language')"
    trigger-class="btn btn-ghost btn-square btn-sm"
    panel-class="w-62 max-w-[calc(100vw-1rem)] p-3"
  >
    <template #trigger>
      <i class="ri-translate-2 text-base" aria-hidden="true"></i>
    </template>
    <LanguageController />
  </Popover>
</template>

<script setup>
import Popover from "@/components/display/menu/Popover.vue";
import LanguageController from "@/components/interaction/controls/LanguageController.vue";
import ThemeController from "@/components/interaction/controls/ThemeController.vue";
import { useThemeStore } from "@/stores/theme";
import { useLocale } from "@/i18n";

defineProps({ themeOnly: Boolean });

const themes = useThemeStore();
const { t } = useLocale();
</script>
