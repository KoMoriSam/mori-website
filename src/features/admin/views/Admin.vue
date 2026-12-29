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
import { computed, defineAsyncComponent, h } from "vue";
import { useRoute } from "vue-router";
import Gate from "@/features/admin/components/Gate.vue";
import Shell from "@/features/admin/components/Shell.vue";
import { adminRouteCapabilities } from "@/features/admin/navigation";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";

const route = useRoute();
const { can } = useMoriAuth();
const { t } = useLocale();
const AdminPanelLoading = {
  name: "AdminPanelLoading",
  setup() {
    return () =>
      h(
        "div",
        {
          class:
            "flex min-h-[50dvh] items-center justify-center gap-2 text-sm text-base-content/65",
          role: "status",
          "aria-busy": "true",
        },
        [
          h("span", {
            class: "loading loading-spinner loading-sm",
            "aria-hidden": "true",
          }),
          h("span", t("admin.loading")),
        ],
      );
  },
};
const defineAdminPanel = (loader) =>
  defineAsyncComponent({
    loader,
    loadingComponent: AdminPanelLoading,
    delay: 150,
  });
const panels = {
  admin: defineAdminPanel(() => import("@/features/admin/views/Overview.vue")),
  "admin-announcements": defineAdminPanel(() => import("@/features/admin/views/Announcements.vue")),
  "admin-users": defineAdminPanel(() => import("@/features/admin/views/Users.vue")),
  "admin-site-config": defineAdminPanel(() => import("@/features/admin/views/SiteConfig.vue")),
  "admin-analytics": defineAdminPanel(() => import("@/features/admin/views/Analytics.vue")),
  "admin-comments": defineAdminPanel(() => import("@/features/admin/views/Comments.vue")),
  "admin-games": defineAdminPanel(() => import("@/features/admin/views/Games.vue")),
  "admin-system": defineAdminPanel(() => import("@/features/admin/views/System.vue")),
  "admin-audit": defineAdminPanel(() => import("@/features/admin/views/AuditLog.vue")),
};
const denied = computed(() => {
  const needed = adminRouteCapabilities[route.name];
  return Boolean(needed && !can(needed));
});
const panel = computed(() => panels[route.name] ?? panels.admin);
</script>
