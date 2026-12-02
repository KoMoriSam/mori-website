<template>
  <div class="space-y-6">
    <section
      class="space-y-3"
      :aria-label="t('account.preferences.appearanceAndLanguage')"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">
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

      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          v-for="item in themes.themeList"
          :key="item.value"
          type="button"
          class="card card-border card-xs bg-base-100 w-full cursor-pointer items-stretch text-left transition-colors"
          :class="
            isSelectedTheme(item.value)
              ? 'border-primary bg-primary/5'
              : 'border-base-300'
          "
          :aria-pressed="isSelectedTheme(item.value)"
          @click="themes.setTheme(item.value)"
        >
          <figure
            :data-theme="item.value"
            class="bg-base-200 w-full p-2.5"
            aria-hidden="true"
          >
            <div
              class="bg-base-100 rounded-field flex w-full items-center justify-between p-2"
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
        <li
          class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-stretch"
        >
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
            class="select w-full shrink-0 sm:w-48"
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

    <div class="divider0"></div>

    <section
      class="space-y-3"
      :aria-label="t('account.preferences.readingAndComments')"
    >
      <h2 class="text-lg font-semibold">
        {{ t("account.preferences.readingAndComments") }}
      </h2>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li
          class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-start"
        >
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.preferences.readerLayout") }}
            </div>
            <div class="mt-0.5 truncate text-xs opacity-60">
              {{ readerSummary }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-sm shrink-0"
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

    <div class="divider"></div>

    <section
      class="space-y-3"
      :aria-label="t('account.preferences.gamesTitle')"
    >
      <h2 class="text-lg font-semibold">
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

        <li
          class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-start"
        >
          <div class="list-col-grow min-w-0 text-sm font-medium">
            {{ t("account.preferences.gameIdentity") }}
          </div>
          <div
            role="tablist"
            class="tabs tabs-box tabs-xs shrink-0"
            :aria-label="t('account.preferences.gameIdentity')"
          >
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{
                'tab-active': preferenceSync.gameProfileSource === 'github',
              }"
              :aria-selected="preferenceSync.gameProfileSource === 'github'"
              @click="preferenceSync.gameProfileSource = 'github'"
            >
              {{ t("account.preferences.gameIdentityAccount") }}
            </button>
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{
                'tab-active': preferenceSync.gameProfileSource === 'guest',
              }"
              :aria-selected="preferenceSync.gameProfileSource === 'guest'"
              @click="preferenceSync.gameProfileSource = 'guest'"
            >
              {{ t("account.preferences.gameIdentityCustom") }}
            </button>
          </div>
        </li>

        <li
          v-if="preferenceSync.gameProfileSource === 'guest'"
          class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-stretch"
        >
          <div class="list-col-grow min-w-0 text-sm font-medium">
            {{ t("account.preferences.gameNickname") }}
          </div>
          <input
            v-model.trim="preferenceSync.gameNickname"
            type="text"
            :maxlength="MAX_NICKNAME_LENGTH"
            class="input w-full shrink-0 sm:w-52"
            :placeholder="t('auth.guest')"
            :aria-label="t('account.preferences.gameNickname')"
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
import Modal from "@/components/interaction/overlay/Modal.vue";
import FormatSetting from "@/components/reader/interaction/FormatSetting.vue";
import { FONTS } from "@/constants/reader";
import { LOCALES, useLocale } from "@/i18n";
import { usePreferenceSyncStore } from "@/stores/preference-sync";
import { useReaderStore } from "@/stores/reader";
import { useThemeStore } from "@/stores/theme";
import { MAX_NICKNAME_LENGTH } from "@/utils/games/validation";

const { t, text: localizeText, locale, switchLocale } = useLocale();
const themes = useThemeStore();
const readerStore = useReaderStore();
const preferenceSync = usePreferenceSyncStore();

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
