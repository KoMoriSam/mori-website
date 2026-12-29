<template>
  <div class="divide-y divide-base-300/70">
    <section class="grid gap-3 pb-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <label class="flex items-center justify-between gap-3 self-start lg:min-h-10">
        <span class="font-serif font-semibold">{{ t("admin.topBanner") }}</span>
        <input v-model="site.topBanner.enabled" type="checkbox" class="toggle toggle-primary" />
      </label>
      <div v-if="site.topBanner.enabled" class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input v-model="site.topBanner.dismissible" type="checkbox" class="checkbox" />
            {{ t("admin.bannerDismissible") }}
          </label>
          <label v-if="site.topBanner.reminderId || published" class="flex cursor-pointer items-center gap-2 text-sm">
            <input v-model="remind" type="checkbox" class="checkbox checkbox-primary" />
            {{ t("admin.remindBanner") }}
          </label>
        </div>
        <div role="radiogroup" :aria-label="t('admin.fields.tone')" class="join w-full sm:w-auto">
          <button
            v-for="tone in bannerTones"
            :key="tone"
            type="button"
            role="radio"
            :aria-checked="site.topBanner.tone === tone"
            class="btn join-item flex-1"
            :class="site.topBanner.tone === tone ? toneActive[tone] : 'btn-outline border-base-300'"
            @click="site.topBanner.tone = tone"
          >
            <i :class="toneIcons[tone]" class="text-base" aria-hidden="true"></i>
            {{ t("admin.tones." + tone) }}
          </button>
        </div>
        <SiteMessageEditor
          v-model="site.topBanner.markdown"
          :label="t('admin.topBanner')"
          :placeholder="t('admin.siteHints.topBannerPlaceholder')"
        >
          <BannerMessage :banner="site.topBanner" preview />
        </SiteMessageEditor>
      </div>
    </section>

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
import { watch } from "vue";
import { useLocale } from "@/i18n";
import BannerMessage from "@/features/site/components/BannerMessage.vue";
import SiteMessageEditor from "./SiteMessageEditor.vue";
import { bannerTones } from "../../../../shared/site-config.js";

const site = defineModel({ type: Object, required: true });
defineProps({ published: Boolean });
const remind = defineModel("remind", { type: Boolean, required: true });
const { t } = useLocale();

watch(() => site.value.topBanner.enabled, (enabled) => {
  if (!enabled) remind.value = false;
});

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
</script>
