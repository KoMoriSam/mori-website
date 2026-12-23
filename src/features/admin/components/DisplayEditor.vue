<template>
  <div class="divide-y divide-base-300/70">
    <!-- 全站顶部横幅 -->
    <div
      class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 pb-4 sm:pb-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-x-8 lg:gap-y-0"
    >
      <div class="space-y-1 lg:row-span-2">
        <div class="flex items-center gap-2">
          <h3 class="font-serif text-base font-semibold">
            {{ t("admin.topBanner") }}
          </h3>
          <span
            class="badge badge-sm"
            :class="
              site.topBanner.enabled
                ? 'badge-soft badge-success'
                : 'badge-ghost'
            "
          >
            {{
              t(site.topBanner.enabled ? "admin.statusOn" : "admin.statusOff")
            }}
          </span>
        </div>
      </div>
      <div class="min-w-0">
        <div
          class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 sm:min-h-9"
        >
          <label
            class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium sm:gap-2.5"
          >
            <input
              v-model="site.topBanner.enabled"
              type="checkbox"
              class="toggle toggle-primary"
            />
            <span class="sr-only sm:not-sr-only">{{ t("admin.enableFeature") }}</span>
          </label>
          <label
            v-if="site.topBanner.enabled"
            class="hidden cursor-pointer items-center gap-2 text-xs text-base-content/75 sm:inline-flex"
          >
            <input
              v-model="site.topBanner.dismissible"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            {{ t("admin.bannerDismissible") }}
          </label>
        </div>
      </div>
      <div
        v-if="site.topBanner.enabled"
        class="col-span-2 space-y-2.5 pt-1 sm:space-y-3 sm:pt-3 lg:col-span-1 lg:col-start-2"
      >
        <label
          class="inline-flex cursor-pointer items-center gap-2 text-xs text-base-content/75 sm:hidden"
        >
          <input
            v-model="site.topBanner.dismissible"
            type="checkbox"
            class="checkbox checkbox-sm"
          />
          {{ t("admin.bannerDismissible") }}
        </label>
        <div class="space-y-1">
          <p class="text-xs font-medium text-base-content/60">
            {{ t("admin.livePreview") }}
          </p>
          <div
            class="alert alert-soft alert-horizontal"
            :class="bannerAlertClass"
          >
            <i
              :class="toneIcons[site.topBanner.tone] ?? toneIcons.info"
              class="shrink-0 text-base"
              aria-hidden="true"
            ></i>
            <span
              class="min-w-0 flex-1 wrap-anywhere"
              :class="[
                site.topBanner.href
                  ? 'underline underline-offset-4 font-medium'
                  : '',
                !site.topBanner.text.trim() ? 'opacity-60 italic' : '',
              ]"
            >
              {{
                site.topBanner.text.trim() ||
                t("admin.siteHints.topBannerEmpty")
              }}
            </span>
            <i
              v-if="site.topBanner.dismissible"
              class="ri-close-line shrink-0 text-base opacity-60"
              aria-hidden="true"
            ></i>
          </div>
        </div>

        <div class="grid gap-2 sm:grid-cols-2">
          <fieldset class="fieldset sm:col-span-2">
            <legend class="fieldset-legend">
              {{ t("admin.fields.text") }}
            </legend>
            <input
              v-model.trim="site.topBanner.text"
              class="input w-full"
              maxlength="240"
              :placeholder="t('admin.siteHints.topBannerPlaceholder')"
            />
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.tone") }}
            </legend>
            <div
              class="join w-full"
              role="radiogroup"
              :aria-label="t('admin.fields.tone')"
            >
              <button
                v-for="tone in bannerTones"
                :key="tone"
                type="button"
                role="radio"
                :aria-checked="site.topBanner.tone === tone"
                class="btn join-item flex-1"
                :class="
                  site.topBanner.tone === tone
                    ? toneActive[tone]
                    : 'btn-outline border-base-300'
                "
                @click="site.topBanner.tone = tone"
              >
                <i
                  :class="toneIcons[tone]"
                  class="text-base"
                  aria-hidden="true"
                ></i
                >{{ t("admin.tones." + tone) }}
              </button>
            </div>
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.href") }}
            </legend>
            <label class="input validator w-full">
              <span class="label font-mono">https://</span>
              <input
                :value="stripHttpsPrefix(site.topBanner.href)"
                type="text"
                inputmode="url"
                maxlength="2048"
                :pattern="HTTPS_HOST_PATTERN"
                placeholder="example.com"
                @input="
                  site.topBanner.href = applyHttpsPrefix($event.target.value)
                "
              />
            </label>
            <p class="validator-hint hidden">{{ t("admin.urlHint") }}</p>
          </fieldset>
        </div>
      </div>
    </div>

    <!-- 主页近况便签 -->
    <div
      class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-4 sm:py-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-x-8 lg:gap-y-0"
    >
      <div class="space-y-1 lg:row-span-2">
        <div class="flex items-center gap-2">
          <h3 class="font-serif text-base font-semibold">
            {{ t("admin.homeNote") }}
          </h3>
          <span
            class="badge badge-sm"
            :class="
              site.homeStatusNote.enabled
                ? 'badge-soft badge-success'
                : 'badge-ghost'
            "
          >
            {{
              t(
                site.homeStatusNote.enabled
                  ? "admin.statusOn"
                  : "admin.statusOff",
              )
            }}
          </span>
        </div>
      </div>
      <div class="min-w-0">
        <label
          class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium sm:gap-2.5"
        >
          <input
            v-model="site.homeStatusNote.enabled"
            type="checkbox"
            class="toggle toggle-primary"
          />
          <span class="hidden sm:inline">{{ t("admin.enableFeature") }}</span>
        </label>
      </div>
      <div
        v-if="site.homeStatusNote.enabled"
        class="col-span-2 space-y-2.5 pt-1 sm:space-y-3 sm:pt-3 lg:col-span-1 lg:col-start-2"
      >
        <div class="space-y-1">
          <p class="text-xs font-medium text-base-content/60">
            {{ t("admin.livePreview") }}
          </p>
          <p
            class="flex items-start gap-2 rounded-field bg-base-200/75 p-3 text-sm"
          >
            <i
              class="ri-sticky-note-line shrink-0 text-primary"
              aria-hidden="true"
            ></i>
            <span class="min-w-0 wrap-anywhere">
              <strong v-if="site.homeStatusNote.label" class="me-1.5">{{
                site.homeStatusNote.label
              }}</strong>
              <span
                :class="[
                  site.homeStatusNote.href ? 'link' : '',
                  !site.homeStatusNote.text.trim()
                    ? 'text-base-content/50 italic'
                    : '',
                ]"
              >
                {{
                  site.homeStatusNote.text.trim() ||
                  t("admin.siteHints.homeNoteEmpty")
                }}
              </span>
            </span>
          </p>
        </div>

        <div class="grid gap-2 sm:grid-cols-3 sm:gap-3">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.label") }}
            </legend>
            <input
              v-model.trim="site.homeStatusNote.label"
              class="input w-full"
              maxlength="80"
              :placeholder="t('admin.siteHints.homeNoteLabelPlaceholder')"
            />
          </fieldset>
          <fieldset class="fieldset sm:col-span-2">
            <legend class="fieldset-legend">
              {{ t("admin.fields.text") }}
            </legend>
            <input
              v-model.trim="site.homeStatusNote.text"
              class="input w-full"
              maxlength="400"
              :placeholder="t('admin.siteHints.homeNoteTextPlaceholder')"
            />
          </fieldset>
          <fieldset class="fieldset sm:col-span-3">
            <legend class="fieldset-legend">
              {{ t("admin.fields.href") }}
            </legend>
            <label class="input validator w-full">
              <span class="label font-mono">https://</span>
              <input
                :value="stripHttpsPrefix(site.homeStatusNote.href)"
                type="text"
                inputmode="url"
                maxlength="2048"
                :pattern="HTTPS_HOST_PATTERN"
                placeholder="example.com"
                @input="
                  site.homeStatusNote.href = applyHttpsPrefix(
                    $event.target.value,
                  )
                "
              />
            </label>
            <p class="validator-hint hidden">{{ t("admin.urlHint") }}</p>
          </fieldset>
        </div>
      </div>
    </div>

    <!-- 页脚版权 -->
    <div class="grid gap-2.5 pt-4 sm:gap-4 sm:pt-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div class="space-y-1">
        <h3 class="font-serif text-base font-semibold">
          {{ t("admin.copyright") }}
        </h3>
      </div>
      <div class="min-w-0 space-y-2">
        <input
          v-model.trim="site.footerCopyright"
          class="input w-full sm:max-w-md"
          maxlength="200"
          placeholder="© 2025–2026 KoMoriSam"
          :aria-label="t('admin.copyright')"
        />
        <p class="text-xs text-base-content/60">
          {{ t("site.title").split("|", 1)[0].trim() }} ·
          {{ site.footerCopyright || "—" }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  stripHttpsPrefix,
} from "@/core/utils/prefix-input";
import { bannerTones } from "../../../../shared/site-config.js";

const site = defineModel({ type: Object, required: true });
const { t } = useLocale();

const toneIcons = {
  info: "ri-information-line",
  warning: "ri-alert-line",
  error: "ri-error-warning-line",
};
const toneActive = {
  info: "btn-info",
  warning: "btn-warning",
  error: "btn-error",
};
const toneAlerts = {
  info: "alert-info",
  warning: "alert-warning",
  error: "alert-error",
};
const bannerAlertClass = computed(
  () => toneAlerts[site.value.topBanner.tone] ?? "alert-info",
);
</script>
