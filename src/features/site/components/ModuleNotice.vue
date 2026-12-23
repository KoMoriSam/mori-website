<template>
  <div v-if="notice" role="status" class="alert alert-warning alert-soft text-sm sm:alert-horizontal">
    <i class="ri-error-warning-line shrink-0 text-lg" aria-hidden="true"></i>
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <span class="badge badge-warning badge-sm shrink-0 font-medium">
        {{ t("common.moduleMaintenance.badge") }}
      </span>
      <span class="min-w-0 flex-1 wrap-anywhere">{{ notice }}</span>
    </div>
    <RouterLink
      v-if="canConfigure"
      :to="{ name: 'admin-site-config', hash: '#modules' }"
      class="btn btn-ghost btn-xs shrink-0"
    >
      {{ t("common.moduleMaintenance.manage") }}
    </RouterLink>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";

const props = defineProps({ moduleId: { type: String, required: true } });
const { t } = useLocale();
const siteConfig = useSiteConfigStore();
const canConfigure = computed(() =>
  moriSession.capabilities.includes("admin.siteConfig"),
);
const notice = computed(() => {
  if (siteConfig.isModuleEnabled(props.moduleId)) return "";
  return siteConfig.moduleNotice(props.moduleId) || t("common.moduleUnavailable");
});
</script>
