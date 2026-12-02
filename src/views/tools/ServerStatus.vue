<template>
  <ContentPage :title="translate('server.title')" :metas-label="translate('tools.info')">
    <template v-if="siteConfig.hasModuleNotice('server-status')" #header-notice>
      <ModuleNotice module-id="server-status" />
    </template>
    <template v-if="moriSession.capabilities.includes('admin.siteConfig')" #actions>
      <RouterLink :to="{ name: 'admin-site-config', hash: '#modules' }" class="btn btn-ghost btn-sm">
        <i class="ri-settings-3-line" aria-hidden="true"></i>{{ translate("auth.editSiteConfig") }}
      </RouterLink>
    </template>
    <template #meta>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-gamepad-line" aria-hidden="true"></i>
        Java / Bedrock
      </span>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-pulse-line" aria-hidden="true"></i>
        {{ translate('server.liveLookup') }}
      </span>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-dashboard-3-line" aria-hidden="true"></i>
        {{ translate('server.summary') }}
      </span>
    </template>

    <StatusPanel />
  </ContentPage>
</template>

<script setup>
import { moriSession } from "@/composables/auth/useMoriAuth";
import { useLocale } from '@/i18n';
import { useSiteConfigStore } from "@/stores/site-config";
const { t: translate } = useLocale();
const siteConfig = useSiteConfigStore();

import ContentPage from "@/components/layout/ContentPage.vue";
import ModuleNotice from "@/components/feedback/ModuleNotice.vue";
import StatusPanel from "@/components/tools/server/StatusPanel.vue";
</script>
