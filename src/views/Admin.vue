<template>
  <Gate>
    <Shell>
      <div v-if="denied" role="alert" class="alert alert-warning alert-soft sm:alert-horizontal">
        <i class="ri-shield-keyhole-line shrink-0 text-lg" aria-hidden="true"></i>
        <span class="min-w-0 flex-1">{{ t("admin.ownerOnly") }}</span>
        <RouterLink :to="{ name: 'admin' }" class="btn btn-sm">{{ t("admin.overview") }}</RouterLink>
      </div>
      <component :is="panel" v-else />
    </Shell>
  </Gate>
</template>

<script setup>
import { computed, defineAsyncComponent } from "vue";
import { useRoute } from "vue-router";
import Gate from "@/components/admin/Gate.vue";
import Shell from "@/components/admin/Shell.vue";
import { adminRouteCapabilities } from "@/constants/admin-navigation";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useLocale } from "@/i18n";

const route = useRoute();
const { can } = useMoriAuth();
const { t } = useLocale();
const panels = {
  admin: defineAsyncComponent(() => import("@/views/admin/Overview.vue")),
  "admin-announcements": defineAsyncComponent(() => import("@/views/admin/Announcements.vue")),
  "admin-users": defineAsyncComponent(() => import("@/views/admin/Users.vue")),
  "admin-site-config": defineAsyncComponent(() => import("@/views/admin/SiteConfig.vue")),
  "admin-analytics": defineAsyncComponent(() => import("@/views/admin/Analytics.vue")),
  "admin-comments": defineAsyncComponent(() => import("@/views/admin/Comments.vue")),
  "admin-games": defineAsyncComponent(() => import("@/views/admin/Games.vue")),
  "admin-system": defineAsyncComponent(() => import("@/views/admin/System.vue")),
  "admin-audit": defineAsyncComponent(() => import("@/views/admin/AuditLog.vue")),
};
const denied = computed(() => {
  const needed = adminRouteCapabilities[route.name];
  return Boolean(needed && !can(needed));
});
const panel = computed(() => panels[route.name] ?? panels.admin);
</script>
