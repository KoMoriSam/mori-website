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
import Gate from "@/features/admin/components/Gate.vue";
import Shell from "@/features/admin/components/Shell.vue";
import { adminRouteCapabilities } from "@/features/admin/navigation";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";

const route = useRoute();
const { can } = useMoriAuth();
const { t } = useLocale();
const panels = {
  admin: defineAsyncComponent(() => import("@/features/admin/views/Overview.vue")),
  "admin-announcements": defineAsyncComponent(() => import("@/features/admin/views/Announcements.vue")),
  "admin-users": defineAsyncComponent(() => import("@/features/admin/views/Users.vue")),
  "admin-site-config": defineAsyncComponent(() => import("@/features/admin/views/SiteConfig.vue")),
  "admin-analytics": defineAsyncComponent(() => import("@/features/admin/views/Analytics.vue")),
  "admin-comments": defineAsyncComponent(() => import("@/features/admin/views/Comments.vue")),
  "admin-games": defineAsyncComponent(() => import("@/features/admin/views/Games.vue")),
  "admin-system": defineAsyncComponent(() => import("@/features/admin/views/System.vue")),
  "admin-audit": defineAsyncComponent(() => import("@/features/admin/views/AuditLog.vue")),
};
const denied = computed(() => {
  const needed = adminRouteCapabilities[route.name];
  return Boolean(needed && !can(needed));
});
const panel = computed(() => panels[route.name] ?? panels.admin);
</script>
