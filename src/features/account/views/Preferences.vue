<template>
  <div class="space-y-4 sm:space-y-6">
    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li class="list-row items-center">
        <div class="list-col-grow min-w-0">
          <div class="text-sm font-medium">
            {{ t("account.preferences.syncLabel") }}
          </div>
          <div class="mt-0.5 text-xs opacity-60">
            {{ t("account.preferences.syncDesc") }}
          </div>
        </div>
        <input
          type="checkbox"
          class="toggle toggle-primary shrink-0"
          :checked="preferenceSync.syncEnabled"
          :disabled="isRestricted"
          :aria-label="t('account.preferences.syncLabel')"
          @change="onToggleSync($event.target.checked)"
        />
      </li>
    </ul>

    <div class="divider my-1 sm:my-4"></div>

    <section
      class="space-y-2.5 sm:space-y-3"
      :aria-label="t('account.preferences.appearanceAndLanguage')"
    >
      <div
        class="flex min-h-8 flex-wrap items-center justify-between gap-2 sm:min-h-9"
      >
        <h2
          class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
        >
          {{ t("account.preferences.appearanceAndLanguage") }}
        </h2>
        <div
          role="tablist"
          class="tabs tabs-box tabs-xs"
          :aria-label="t('account.preferences.themeMode')"
        >
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': themes.followSystem }"
            :aria-selected="themes.followSystem"
            @click="themes.followSystem = true"
          >
            {{ t("common.theme.system") }}
          </button>
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': !themes.followSystem }"
            :aria-selected="!themes.followSystem"
            @click="themes.followSystem = false"
          >
            {{ t("account.preferences.singleTheme") }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <button
          v-for="item in themes.themeList"
          :key="item.value"
          type="button"
          class="card card-border card-xs bg-base-100 w-full cursor-pointer items-stretch text-left transition-colors"
          :class="
            isSelectedTheme(item.value)
              ? 'outline-primary outline-2 outline-offset-2 border-primary/50 bg-primary/10'
              : 'border-base-300'
          "
          :aria-pressed="isSelectedTheme(item.value)"
          @click="themes.setTheme(item.value)"
        >
          <figure
            :data-theme="item.value"
            class="bg-base-200 w-full p-2 sm:p-2.5"
            aria-hidden="true"
          >
            <div
              class="bg-base-100 rounded-field flex w-full items-center justify-between p-1.5 sm:p-2"
            >
              <span class="text-base-content text-xs font-semibold">Aa</span>
              <div class="flex items-center gap-1">
                <span class="badge badge-primary badge-xs"></span>
                <span class="badge badge-secondary badge-xs"></span>
                <span class="badge badge-accent badge-xs"></span>
                <span class="badge badge-neutral badge-xs"></span>
              </div>
            </div>
          </figure>

          <div class="card-body">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="truncate text-sm font-medium">{{ item.name }}</div>
                <div class="truncate text-xs opacity-60">
                  {{ localizeText(item.description) }}
                </div>
              </div>
              <input
                type="radio"
                class="radio radio-primary radio-xs pointer-events-none shrink-0"
                :checked="isSelectedTheme(item.value)"
                tabindex="-1"
                aria-hidden="true"
              />
            </div>
          </div>
        </button>
      </div>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">{{ t("common.language") }}</div>
            <p
              v-if="localeError"
              role="alert"
              class="mt-0.5 text-xs text-error"
            >
              {{ t("common.languageLoadFailed") }}
            </p>
          </div>
          <select
            :value="locale"
            class="select select-sm w-auto max-w-44 shrink-0 sm:w-36"
            :disabled="switchingLocale"
            :aria-label="t('common.language')"
            @change="onSelectLocale($event.target.value)"
          >
            <option v-for="item in LOCALES" :key="item.code" :value="item.code">
              {{ item.name }}
            </option>
          </select>
        </li>
      </ul>
    </section>

    <div class="divider my-1 sm:my-4"></div>

    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.preferences.readingAndComments')"
    >
      <h2
        class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
      >
        {{ t("account.preferences.readingAndComments") }}
      </h2>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li
          class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
        >
          <div class="list-col-grow min-w-40 flex-1">
            <div class="text-sm font-medium">
              {{ t("account.preferences.readerLayout") }}
            </div>
            <div class="mt-0.5 truncate text-xs opacity-60">
              {{ readerSummary }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-ghost shrink-0 max-sm:ms-auto"
            @click="formatModalOpen = true"
          >
            <i class="ri-font-size-2" aria-hidden="true"></i>
            {{ t("account.preferences.openReaderFormat") }}
          </button>
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0 text-sm font-medium">
            {{ t("account.preferences.commentMonospace") }}
          </div>
          <input
            v-model="preferenceSync.commentMonospace"
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :aria-label="t('account.preferences.commentMonospace')"
          />
        </li>
      </ul>
    </section>

    <div class="divider my-1 sm:my-4"></div>

    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.preferences.gamesTitle')"
    >
      <h2
        class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
      >
        {{ t("account.preferences.gamesTitle") }}
      </h2>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="list-col-grow min-w-0 text-sm font-medium">
            {{ t("account.preferences.gameAudio") }}
          </div>
          <input
            v-model="preferenceSync.gameAudio"
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :aria-label="t('account.preferences.gameAudio')"
          />
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0 text-sm font-medium">
            {{ t("account.preferences.gameAnonymous") }}
          </div>
          <input
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :checked="preferenceSync.gameProfileSource === 'anonymous'"
            :aria-label="t('account.preferences.gameAnonymous')"
            @change="
              preferenceSync.gameProfileSource = $event.target.checked
                ? 'anonymous'
                : 'account'
            "
          />
        </li>
      </ul>
    </section>

    <Modal
      :visible="formatModalOpen"
      placement="bottom-start"
      button-mode="none"
      panel-class="flex h-full w-full max-w-2xl flex-col overflow-hidden p-0 max-lg:mx-auto lg:w-96"
      @close="formatModalOpen = false"
    >
      <FormatSetting :mobile="isMobile" />
    </Modal>
  </div>
</template>

<script setup>
import "@/assets/font/reader-fonts.css";
import { computed, ref } from "vue";
import { useMediaQuery } from "@vueuse/core";
import Modal from "@/ui/overlay/Modal.vue";
import FormatSetting from "@/features/reader/components/FormatSetting.vue";
import { FONTS } from "@/features/reader/presets";
import { LOCALES, useLocale } from "@/i18n";
import { useToast } from "@/core/composables/useToast";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { usePreferenceSyncStore } from "@/features/account/preference-sync";
import { useReaderStore } from "@/features/reader/store";
import { useThemeStore } from "@/core/stores/theme";

const { t, text: localizeText, locale, switchLocale } = useLocale();
const toast = useToast({ soft: true });
const auth = useMoriAuth();
const themes = useThemeStore();
const readerStore = useReaderStore();
const preferenceSync = usePreferenceSyncStore();
const isRestricted = computed(() => Boolean(auth.state.restriction));

const isMobile = useMediaQuery("(max-width: 1023px)");
const formatModalOpen = ref(false);
const switchingLocale = ref(false);
const localeError = ref(false);

const currentFontName = computed(() => {
  const style = readerStore.styleConfigs.fontStyle;
  return FONTS.find((font) => font.style === style)?.name || style;
});

const readerIsDefault = computed(
  () => readerStore.isMobileLayoutDefault && readerStore.isReaderLayoutDefault,
);

const readerSummary = computed(() => {
  if (readerIsDefault.value) {
    return t("account.preferences.readerDefaultSummary");
  }
  const size = Number(readerStore.styleConfigs.fontSize);
  const lineHeight = Number(readerStore.styleConfigs.lineHeight).toFixed(2);
  return `${currentFontName.value} · ${size}px · ${lineHeight}`;
});

function isSelectedTheme(value) {
  return themes.followSystem
    ? themes.resolvedTheme === value
    : themes.theme === value;
}

function onToggleSync(enabled) {
  preferenceSync.setSyncEnabled(enabled);
  toast.success(t("account.saved"));
}

async function onSelectLocale(code) {
  if (code === locale.value) return;
  switchingLocale.value = true;
  localeError.value = false;
  try {
    await switchLocale(code);
  } catch {
    localeError.value = true;
  } finally {
    switchingLocale.value = false;
  }
}
</script>
