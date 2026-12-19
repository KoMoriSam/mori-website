<template>
  <div class="flex min-h-dvh flex-col font-sans">
    <header
      ref="navbar"
      class="navbar sticky top-0 z-nav h-(--navbar-height) min-h-(--navbar-height) bg-base-100/90 shadow-sm backdrop-blur-md max-lg:transition-transform max-lg:duration-200 motion-reduce:transition-none"
      :class="
        navbarHidden
          ? 'max-lg:pointer-events-none max-lg:-translate-y-full'
          : 'max-lg:translate-y-0'
      "
      :inert="navbarHideActive && navbarHidden"
    >
      <div class="navbar-start min-w-0 flex-1 gap-1 sm:gap-2">
        <Tooltip
          placement="bottom"
          :text="
            t(
              drawerOpen
                ? 'admin.collapseNavigation'
                : 'admin.expandNavigation',
            )
          "
        >
          <label
            :for="drawerId"
            role="button"
            tabindex="0"
            class="btn btn-ghost btn-square drawer-button shrink-0"
            :aria-controls="drawerId"
            :aria-expanded="drawerOpen"
            :aria-label="
              t(
                drawerOpen
                  ? 'admin.collapseNavigation'
                  : 'admin.expandNavigation',
              )
            "
            @keydown.enter.prevent="drawerOpen = !drawerOpen"
            @keydown.space.prevent="drawerOpen = !drawerOpen"
          >
            <i
              :class="
                drawerOpen ? 'ri-sidebar-fold-line' : 'ri-sidebar-unfold-line'
              "
              class="text-lg leading-none"
              aria-hidden="true"
            ></i>
          </label>
        </Tooltip>
        <RouterLink
          :to="{ name: 'admin' }"
          class="btn btn-ghost max-sm:btn-square shrink-0"
          :aria-label="t('admin.overview')"
        >
          <img
            src="/favicon.webp"
            width="28"
            height="28"
            alt=""
            class="size-7 shrink-0"
          />
          <span class="hidden font-serif text-sm font-bold sm:inline">{{
            t("site.title").split("|", 1)[0].trim()
          }}</span>
        </RouterLink>
        <div
          class="divider divider-horizontal mx-0 h-5 self-center"
          aria-hidden="true"
        ></div>
        <nav
          class="breadcrumbs min-w-0 text-sm scrollbar-none [&::-webkit-scrollbar]:hidden"
          :aria-label="t('common.page.breadcrumb')"
        >
          <ul class="min-w-0">
            <li class="hidden text-base-content/65 md:flex">
              <RouterLink :to="{ name: 'admin' }">{{
                t("admin.title")
              }}</RouterLink>
            </li>
            <li class="max-md:before:hidden">
              <span aria-current="page" class="truncate font-semibold">{{
                title
              }}</span>
            </li>
          </ul>
        </nav>
      </div>
      <div class="navbar-end w-auto shrink-0 gap-1 sm:gap-2">
        <PreferenceMenus />
      </div>
    </header>
    <div class="drawer flex-1 lg:drawer-open">
      <input
        :id="drawerId"
        v-model="drawerOpen"
        class="drawer-toggle"
        type="checkbox"
        :aria-label="t('admin.navigation')"
      />
      <div class="drawer-content min-w-0 bg-base-100">
        <main
          id="admin-content"
          class="mx-auto max-w-360 px-3 py-3 sm:p-6 lg:p-8"
        >
          <slot />
        </main>
      </div>
      <div
        class="drawer-side z-float top-(--navbar-height) h-[calc(100dvh-var(--navbar-height))]"
      >
        <label
          :for="drawerId"
          class="drawer-overlay"
          :aria-label="t('common.modal.close')"
        ></label>
        <aside
          :aria-label="t('admin.navigation')"
          class="flex min-h-full flex-col items-start border-e border-base-300 bg-base-100 lg:bg-base-200/45 is-drawer-close:w-14 is-drawer-open:w-64"
        >
          <ul class="menu w-full grow">
            <template
              v-for="(group, groupIndex) in visibleNavigation"
              :key="group.label"
            >
              <li
                v-if="groupIndex > 0"
                class="hidden mx-2 is-drawer-close:block"
                aria-hidden="true"
              ></li>
              <li class="menu-title whitespace-nowrap is-drawer-close:hidden">
                {{ t("admin." + group.label) }}
              </li>
              <li v-for="item in group.items" :key="item.name">
                <Tooltip
                  :text="t(adminLabel(item))"
                  :disabled="drawerOpen"
                  placement="right"
                  activation-class="is-drawer-close:tooltip"
                  trigger-class=""
                >
                  <template #trigger="{ bindings, content }">
                    <RouterLink
                      v-bind="bindings"
                      :to="{ name: item.name }"
                      :aria-label="t(adminLabel(item))"
                      :active-class="''"
                      exact-active-class="menu-active"
                      @click="closeOnMobile"
                    >
                      <span
                        v-if="
                          item.section === 'announcements' &&
                          notices.loaded &&
                          notices.activeAnnouncements.length
                        "
                        class="indicator my-1.5 flex size-4 items-center justify-center"
                      >
                        <span
                          class="indicator-item badge badge-success badge-xs is-drawer-open:hidden"
                          aria-hidden="true"
                          >{{
                            notices.activeAnnouncements.length > 99
                              ? "99+"
                              : notices.activeAnnouncements.length
                          }}</span
                        >
                        <i
                          :class="item.icon"
                          class="text-base leading-none"
                          aria-hidden="true"
                        ></i>
                      </span>
                      <i
                        v-else
                        :class="item.icon"
                        class="my-1.5 block size-4 text-center text-base leading-none"
                        aria-hidden="true"
                      ></i>
                      <span class="truncate is-drawer-close:hidden">{{
                        t(adminLabel(item))
                      }}</span>
                      <span
                        v-if="
                          item.section === 'announcements' && notices.loaded
                        "
                        class="badge badge-soft badge-success badge-xs tabular-nums is-drawer-close:hidden"
                        >{{ notices.activeAnnouncements.length }}</span
                      >
                      <component :is="content" />
                    </RouterLink>
                  </template>
                </Tooltip>
              </li>
            </template>
          </ul>
          <div
            class="flex w-full items-center gap-2 border-t border-base-300 p-2 is-drawer-close:flex-col"
          >
            <RouterLink
              to="/account"
              class="flex min-w-0 flex-1 items-center gap-2 rounded-field p-1 -m-1 transition-colors hover:bg-base-300/50 is-drawer-close:m-0 is-drawer-close:flex-none is-drawer-close:p-0"
              :aria-label="t('auth.accountSettings')"
              @click="closeOnMobile"
            >
              <Avatar
                :src="state.profile.avatarUrl"
                :name="state.profile.name"
              />
              <div class="min-w-0 flex-1 is-drawer-close:hidden">
                <div class="flex items-center gap-1.5">
                  <p class="truncate text-sm font-semibold">
                    {{ state.profile.name }}
                  </p>
                  <span
                    class="badge badge-soft badge-primary badge-xs shrink-0"
                    >{{ t("auth.roles." + state.role) }}</span
                  >
                </div>
                <p class="truncate text-xs text-base-content/65">
                  <span v-if="state.profile.uid != null" class="font-mono">{{
                    formatUid(state.profile.uid)
                  }}</span>
                  <span v-if="state.profile.uid != null"> · </span>@{{
                    state.profile.username || state.profile.login
                  }}
                </p>
              </div>
            </RouterLink>
            <div
              class="flex shrink-0 items-center gap-1 is-drawer-close:flex-col"
            >
              <Tooltip
                v-if="isDev"
                :disabled="switcherOpen"
                :placement="drawerOpen ? 'top' : 'right'"
                :text="t('auth.devSwitcher.title')"
              >
                <Popover
                  ref="switcherPopover"
                  :label="t('auth.devSwitcher.title')"
                  placement="top"
                  align="start"
                  :gap="8"
                  trigger-class="btn btn-ghost btn-square btn-sm"
                  panel-class="w-80 p-2.5 shadow-xl"
                  @open="switcherOpen = true"
                  @close="switcherOpen = false"
                >
                  <template #trigger>
                    <i
                      class="ri-exchange-line text-base leading-none"
                      aria-hidden="true"
                    ></i>
                  </template>
                  <div
                    class="mb-2 flex items-center justify-between gap-2 px-1"
                  >
                    <span class="text-xs font-semibold text-base-content/75">{{
                      t("auth.devSwitcher.title")
                    }}</span>
                    <span class="badge badge-soft badge-warning badge-sm"
                      >DEV</span
                    >
                  </div>
                  <DevAccountSwitcher
                    :active="switcherOpen"
                    @select="closeSwitcher"
                  />
                </Popover>
              </Tooltip>
              <Tooltip
                v-else
                :placement="drawerOpen ? 'top' : 'right'"
                :text="t('auth.switchAccount')"
              >
                <button
                  type="button"
                  class="btn btn-ghost btn-square btn-sm"
                  :aria-label="t('auth.switchAccount')"
                  @click="login({ switchAccount: true })"
                >
                  <i
                    class="ri-exchange-line text-base leading-none"
                    aria-hidden="true"
                  ></i>
                </button>
              </Tooltip>
              <Tooltip
                :placement="drawerOpen ? 'top' : 'right'"
                :text="t('auth.logout')"
              >
                <button
                  type="button"
                  class="btn btn-ghost btn-square btn-sm"
                  :aria-label="t('auth.logout')"
                  @click="logout"
                >
                  <i
                    class="ri-logout-box-r-line text-base leading-none"
                    aria-hidden="true"
                  ></i>
                </button>
              </Tooltip>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, useId, watch } from "vue";
import { useRoute } from "vue-router";
import { useMediaQuery } from "@vueuse/core";
import Avatar from "@/features/auth/components/Avatar.vue";
import Popover from "@/ui/display/Popover.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useScrollHideNavbar } from "@/core/composables/layout/useScrollHideNavbar";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import PreferenceMenus from "@/ui/controls/PreferenceMenus.vue";
import { adminNavigation, adminLabel } from "@/features/admin/navigation";
import { formatUid } from "../../../../shared/users.js";

const isDev = import.meta.env.DEV;
const DevAccountSwitcher = isDev
  ? defineAsyncComponent(
      () => import("@/features/auth/components/DevAccountSwitcher.vue"),
    )
  : null;
const { t } = useLocale();
const { state, can, login, logout } = useMoriAuth();
const notices = useAnnouncementStore();
const route = useRoute();
const navbar = ref(null);
const drawerId = useId();
const switcherPopover = ref(null);
const switcherOpen = ref(false);
const closeSwitcher = () => {
  switcherPopover.value?.close();
};
const isDesktop = useMediaQuery("(min-width: 1024px)");
const mobileOpen = ref(false);
const { storage: collapsed } = useHydratedStorage(
  "mori:admin:sidebar-collapsed",
  false,
);
const drawerOpen = computed({
  get: () => (isDesktop.value ? !collapsed.value : mobileOpen.value),
  set: (value) => {
    if (isDesktop.value) collapsed.value = !value;
    else mobileOpen.value = value;
  },
});
const {
  active: navbarHideActive,
  hidden: navbarHidden,
  show: showNavbar,
} = useScrollHideNavbar(navbar, { enabled: true, locked: drawerOpen });
const visibleNavigation = computed(() =>
  adminNavigation
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.capability || can(item.capability),
      ),
    }))
    .filter((group) => group.items.length),
);
const items = computed(() =>
  visibleNavigation.value.flatMap(({ items }) => items),
);
const title = computed(() =>
  t(
    adminLabel(
      items.value.find(({ name }) => name === route.name) ?? items.value[0],
    ),
  ),
);
const closeOnMobile = () => {
  if (!isDesktop.value) mobileOpen.value = false;
};
watch(
  () => route.name,
  () => {
    closeOnMobile();
    showNavbar();
  },
);
</script>
