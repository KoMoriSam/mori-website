<template>
  <div class="min-w-0">
    <Popover
      ref="popover"
      :label="
        state.authenticated && state.profile?.name
          ? `${t('auth.account')} · ${state.profile.name}`
          : t('auth.account')
      "
      align="end"
      :gap="8"
      trigger-class="btn btn-ghost rounded-full max-md:btn-circle min-w-0 md:ps-2.5 md:pe-0.25"
      panel-class="isolate w-96 max-sm:w-[calc(100vw-1rem)] overflow-x-hidden overflow-y-auto scrollbar-thin p-3 shadow-xl"
      @open="handleOpen"
      @close="handleClose"
    >
      <template #trigger>
        <Tooltip
          overflow-only
          placement="bottom"
          align="end"
          as="span"
          trigger-class=""
          v-if="state.authenticated"
          class="hidden min-w-0 text-sm md:inline md:max-w-32"
          :text="state.profile?.name"
          :aria-label="state.profile?.name"
          ><span class="block min-w-0 truncate">{{
            state.profile?.name || t("auth.loadingProfile")
          }}</span></Tooltip
        >
        <Tooltip
          overflow-only
          placement="bottom"
          align="end"
          as="span"
          trigger-class=""
          v-else
          class="hidden min-w-0 text-sm md:inline md:max-w-32"
          :text="t('auth.guest')"
          :aria-label="t('auth.guest')"
          ><span class="block min-w-0 truncate">{{
            t("auth.guest")
          }}</span></Tooltip
        >
        <span class="indicator shrink-0">
          <span
            v-if="unreadCount || state.restriction"
            class="indicator-item badge badge-xs"
            :class="unreadCount ? 'badge-error' : 'badge-warning'"
            aria-hidden="true"
          ></span>

          <Avatar :src="state.profile?.avatarUrl" :name="state.profile?.name" />
        </span>
      </template>
      <div
        ref="panelSurface"
        class="pointer-events-none hidden absolute -inset-px -z-10 origin-top-left rounded-inherit border border-base-300 bg-base-100 shadow-xl"
        aria-hidden="true"
      ></div>
      <div ref="panelViewport" class="relative overflow-hidden">
        <div
          ref="panelBody"
          class="flex origin-top-left flex-col"
          :style="
            panelHeight === null ? undefined : { height: `${panelHeight}px` }
          "
        >
          <header class="flex min-w-0 shrink-0 flex-col gap-1.5 px-3 py-2">
            <div
              class="flex min-w-0 items-center gap-3"
              :class="accountAction === 'login' ? 'flex-wrap' : ''"
            >
              <div class="group flex-1 min-w-0">
                <RouterLink
                  to="/account"
                  @click="close"
                  class="flex min-w-0 flex-1 items-center gap-3"
                  :class="accountAction === 'login' ? 'basis-auto' : 'basis-0'"
                >
                  <Avatar
                    :src="panelState.profile?.avatarUrl"
                    :name="panelState.profile?.name"
                    :class="
                      panelState.profile ? 'mt-0.5 self-start' : 'self-center'
                    "
                  />
                  <hgroup
                    class="flex min-h-9 min-w-0 flex-1 flex-col justify-center"
                  >
                    <h2
                      class="font-serif font-semibold min-w-0 flex gap-1 items-center group-hover:text-primary group-hover:underline"
                    >
                      <Tooltip
                        overflow-only
                        as="span"
                        trigger-class="block min-w-0 truncate"
                        :text="panelState.profile?.name"
                        :aria-label="panelState.profile?.name"
                      >
                        {{
                          panelState.authenticated
                            ? panelState.profile?.name ||
                              panelState.profile?.login ||
                              t("auth.account")
                            : panelState.checking || panelState.hasSession
                              ? t("auth.account")
                              : t("auth.guest")
                        }}
                      </Tooltip>

                      <Tooltip
                        v-if="panelState.isAdmin"
                        overflow-only
                        as="span"
                        trigger-class="badge badge-primary badge-xs min-w-0"
                        :text="t('auth.roles.' + (panelState.role || 'admin'))"
                        :aria-label="
                          t('auth.roles.' + (panelState.role || 'admin'))
                        "
                      >
                        <span class="block min-w-0 truncate">{{
                          t("auth.roles." + (panelState.role || "admin"))
                        }}</span>
                      </Tooltip>
                    </h2>
                    <p
                      v-if="panelState.profile"
                      class="wrap-anywhere text-xs leading-4 text-base-content/55 flex gap-1 items-center"
                    >
                      <template
                        v-if="
                          panelState.profile.username ||
                          panelState.profile.login ||
                          panelState.profile.email
                        "
                      >
                        <Tooltip
                          overflow-only
                          as="span"
                          trigger-class="block min-w-0 truncate"
                          :text="
                            panelState.profile.username ||
                            panelState.profile.login
                              ? `@${panelState.profile.username || panelState.profile.login}`
                              : panelState.profile.email
                          "
                          :aria-label="
                            panelState.profile.username ||
                            panelState.profile.login
                              ? `@${panelState.profile.username || panelState.profile.login}`
                              : panelState.profile.email
                          "
                        >
                          {{
                            panelState.profile.username ||
                            panelState.profile.login
                              ? `@${panelState.profile.username || panelState.profile.login}`
                              : panelState.profile.email
                          }}
                        </Tooltip>
                      </template>
                    </p>
                  </hgroup>
                </RouterLink>
              </div>
              <LoginButton
                v-if="accountAction === 'login'"
                class="btn-sm ml-auto h-auto min-h-9 min-w-0 max-w-full shrink-0 wrap-anywhere px-3 py-2 leading-relaxed [&>i]:shrink-0"
              />
              <div
                v-if="panelState.hasSession || panelState.authenticated"
                class="flex shrink-0 items-center gap-1"
                :class="panelState.profile ? 'self-start' : 'self-center'"
              >
                <Tooltip
                  v-if="panelState.authenticated"
                  :text="t('auth.switchAccount')"
                >
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost btn-square"
                    :aria-label="t('auth.switchAccount')"
                    @click="switchAccount"
                  >
                    <i
                      class="ri-exchange-line text-base"
                      aria-hidden="true"
                    ></i>
                  </button>
                </Tooltip>
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  @click="signOut"
                >
                  <i
                    class="ri-logout-box-r-line text-base"
                    aria-hidden="true"
                  ></i>
                  <span class="whitespace-nowrap">{{ t("auth.logout") }}</span>
                </button>
              </div>
            </div>
            <RouterLink
              v-if="panelState.restriction"
              to="/account"
              class="alert alert-warning alert-soft text-xs transition-opacity hover:opacity-90"
              @click="close"
            >
              <i class="ri-time-line shrink-0 text-base" aria-hidden="true"></i>
              <span class="min-w-0 flex-1 tabular-nums">
                {{
                  restrictionRemaining
                    ? t("auth.disabledNotice.compactRemaining", {
                        duration: restrictionRemaining,
                      })
                    : t("auth.disabledNotice.title")
                }}
              </span>
              <i
                class="ri-arrow-right-s-line shrink-0 text-sm opacity-60"
                aria-hidden="true"
              ></i>
            </RouterLink>
            <p
              v-if="panelState.checking"
              class="flex min-w-0 items-start gap-2 text-xs leading-relaxed text-base-content/60"
              role="status"
            >
              <span
                class="loading loading-spinner loading-xs scale-60 translate-y-px shrink-0"
                aria-hidden="true"
              ></span>
              <span class="min-w-0 wrap-anywhere">{{
                t(
                  panelState.authenticated
                    ? "auth.loadingProfile"
                    : "auth.checking",
                )
              }}</span>
            </p>
            <p
              v-if="panelState.error"
              class="flex min-w-0 items-start gap-2 text-xs leading-relaxed text-base-content/65"
              role="status"
            >
              <i class="ri-error-warning-line shrink-0" aria-hidden="true"></i>
              <span class="min-w-0 wrap-anywhere">{{
                t(`auth.errors.${panelState.error}`)
              }}</span>
            </p>
            <button
              v-if="accountAction === 'retry'"
              type="button"
              class="btn btn-sm w-full"
              @click="retry"
            >
              <i class="ri-refresh-line shrink-0" aria-hidden="true"></i>
              <span class="min-w-0 wrap-anywhere">{{ t("auth.retry") }}</span>
            </button>
          </header>
          <div
            ref="accordion"
            class="mt-2 flex min-h-0 flex-col border-t border-base-300 pt-2 [&>details]:transition-none [&>details]:overflow-visible [&>details>.collapse-content]:transition-none [&>details[data-accordion-open=false]>.collapse-content]:invisible [&>details[data-accordion-open=false]>.collapse-content]:pb-0 [&>details>.collapse-title]:after:transform-(--accordion-arrow-transform)! [&>details::details-content]:contents [&>details::details-content]:[content-visibility:visible] [&>details::details-content]:transition-none"
            @click="accordionMotion.toggle"
            @toggle.capture="accordionMotion.sync"
          >
            <details
              class="collapse collapse-arrow shrink-0 rounded-box"
              data-accordion-open="true"
              @toggle="refreshNotices"
              open
            >
              <summary
                class="collapse-title flex min-h-11 items-center gap-2 py-3 pl-3 pr-9 text-sm font-medium"
              >
                <i class="ri-notification-2-line" aria-hidden="true"></i
                >{{ t("common.notices.title") }}
                <span v-if="unreadCount" class="badge badge-error badge-xs">{{
                  unreadCount
                }}</span>
                <button
                  v-if="unreadCount"
                  type="button"
                  class="btn btn-xs ml-auto shrink-0"
                  @click.stop.prevent="announcements.markAllRead()"
                  @keydown.stop
                >
                  {{ t("common.modal.markRead") }}
                </button>
              </summary>
              <div
                class="collapse-content flex min-h-0 flex-col overflow-hidden px-3 pb-0"
              >
                <div
                  data-accordion-window
                  class="relative flex min-h-0 min-w-0 flex-1 flex-col"
                >
                  <div
                    data-accordion-content
                    class="flex min-h-0 min-w-0 flex-col overflow-hidden"
                  >
                    <NoticeCenter
                      :active="open && noticesOpen"
                      @navigate="close"
                    />
                  </div>
                </div>
              </div>
            </details>
            <details
              class="collapse collapse-arrow shrink-0 rounded-box"
              data-accordion-open="false"
            >
              <summary
                class="collapse-title flex min-h-11 items-center gap-2 py-3 pl-3 pr-9 text-sm font-medium"
              >
                <i class="ri-translate-2" aria-hidden="true"></i
                >{{ t("common.language") }}
                <span class="ml-auto text-xs text-base-content/55">{{
                  currentLanguageName
                }}</span>
              </summary>
              <div
                class="collapse-content flex min-h-0 flex-col overflow-hidden px-3 pb-0"
                inert
                aria-hidden="true"
              >
                <div
                  data-accordion-window
                  class="relative -mx-1 flex min-h-0 min-w-0 flex-1 flex-col px-1"
                >
                  <div
                    data-accordion-content
                    class="flex min-h-0 min-w-0 flex-col overflow-visible"
                  >
                    <LanguageController />
                  </div>
                </div>
              </div>
            </details>
            <details
              class="collapse collapse-arrow shrink-0 rounded-box"
              data-accordion-open="false"
            >
              <summary
                class="collapse-title flex min-h-11 flex-wrap items-center gap-2 py-3 pl-3 pr-9 text-sm font-medium"
              >
                <i :class="currentTheme.icon" aria-hidden="true"></i
                ><span class="min-w-0">{{ t("common.theme.title") }}</span>
                <label
                  class="flex min-w-0 cursor-pointer items-center gap-2 text-xs text-base-content/65"
                  @click.stop
                  @keydown.stop
                >
                  <span>{{ t("common.theme.system") }}</span>
                  <input
                    v-model="themes.followSystem"
                    type="checkbox"
                    class="toggle toggle-xs shrink-0"
                    :aria-label="t('common.theme.system')"
                    @click.stop
                    @keydown.stop
                  />
                </label>
                <Tooltip
                  overflow-only
                  placement="bottom"
                  align="end"
                  as="span"
                  trigger-class="inline"
                  class="min-w-0 ml-auto max-w-20 text-xs text-base-content/55"
                  :text="currentTheme.name"
                  :aria-label="currentTheme.name"
                  ><span class="block min-w-0 truncate">{{
                    currentTheme.name
                  }}</span></Tooltip
                >
              </summary>
              <div
                class="collapse-content flex min-h-0 flex-col overflow-hidden px-3 pb-2"
                inert
                aria-hidden="true"
              >
                <div
                  data-accordion-window
                  class="relative -mx-1 flex min-h-0 min-w-0 flex-1 flex-col px-1"
                >
                  <div
                    data-accordion-content
                    class="flex min-h-0 min-w-0 flex-col overflow-visible"
                  >
                    <ThemeController />
                  </div>
                </div>
              </div>
            </details>
            <details
              v-if="isDev"
              class="collapse collapse-arrow shrink-0 rounded-box"
              data-accordion-open="false"
              @toggle="devAccountsOpen = $event.target.open"
            >
              <summary
                class="collapse-title flex min-h-11 items-center gap-2 py-3 pl-3 pr-9 text-sm font-medium"
              >
                <i
                  class="ri-user-shared-line text-primary"
                  aria-hidden="true"
                ></i
                >{{ t("auth.devSwitcher.title") }}
                <span class="badge badge-soft badge-warning badge-xs ml-auto"
                  >DEV</span
                >
              </summary>
              <div
                class="collapse-content flex min-h-0 flex-col overflow-hidden px-3 pb-2"
                inert
                aria-hidden="true"
              >
                <div
                  data-accordion-window
                  class="relative -mx-1 flex min-h-0 min-w-0 flex-1 flex-col px-1"
                >
                  <div
                    data-accordion-content
                    class="flex min-h-0 min-w-0 flex-col overflow-visible"
                  >
                    <DevAccountSwitcher
                      :active="open && devAccountsOpen"
                      @select="close"
                    />
                  </div>
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>
    </Popover>
  </div>
</template>
<script setup>
import Popover from "@/ui/display/Popover.vue";
import Tooltip from "@/ui/display/Tooltip.vue";

import { computed, defineAsyncComponent, ref, shallowRef, watch } from "vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import LoginButton from "@/features/auth/components/LoginButton.vue";
import LanguageController from "@/ui/controls/LanguageController.vue";
import ThemeController from "@/ui/controls/ThemeController.vue";
import NoticeCenter from "@/features/announcements/components/NoticeCenter.vue";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useThemeStore } from "@/core/stores/theme";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useRemainingTime } from "@/core/composables/useRemainingTime";
import { useAccordionTransition } from "@/core/composables/layout/useAccordionTransition";
import { layoutMotionActive } from "@/core/composables/layout/useLayoutMotion";
import { useLocale, LOCALES } from "@/i18n";
const isDev = import.meta.env.DEV;
const DevAccountSwitcher = isDev
  ? defineAsyncComponent(
      () => import("@/features/auth/components/DevAccountSwitcher.vue"),
    )
  : null;
const { state, login, logout, retry } = useMoriAuth();
const { t, locale } = useLocale();
const announcements = useAnnouncementStore();
const themes = useThemeStore();
const unreadCount = computed(() => announcements.unreadAnnouncements.length);
const currentTheme = computed(() => themes.currentTheme);
const currentLanguageName = computed(
  () => LOCALES.find((item) => item.code === locale.value)?.name,
);
const popover = ref(null);
const panel = computed(() => popover.value?.panel ?? null);
const panelBody = ref(null);
const panelSurface = ref(null);
const panelViewport = ref(null);
const panelHeight = ref(null);
const open = ref(false);
const noticesOpen = ref(true);
const devAccountsOpen = ref(false);
const panelState = shallowRef({ ...state });
const { label: restrictionRemaining } = useRemainingTime(
  () => panelState.value.restriction?.disabledUntil,
);
const accountAction = computed(() => {
  const { authenticated, hasSession, checking, error } = panelState.value;
  if (checking) return null;
  if (authenticated) return error ? "retry" : null;
  if (hasSession || error === "storage") return "retry";
  return "login";
});
const accordion = ref(null);
const accordionMotion = useAccordionTransition(
  accordion,
  panel,
  panelBody,
  panelSurface,
  panelViewport,
);
const handleOpen = () => {
  open.value = true;
  noticesOpen.value = true;
  devAccountsOpen.value = false;
  panelHeight.value = null;
  panelState.value = { ...state };
  accordionMotion.sync();
};
const handleClose = () => {
  open.value = false;
  panelHeight.value = layoutMotionActive.value
    ? (panelBody.value?.offsetHeight ?? null)
    : null;
  accordionMotion.cancel();
};
watch(panel, (element) => {
  if (!element) {
    panelHeight.value = null;
    panelState.value = { ...state };
  }
});
// 退场期间保留当前账户展示，下一次打开时再同步最新资料。
watch(
  () => [
    state.authenticated,
    state.isAdmin,
    state.role,
    state.hasSession,
    state.profile,
    state.checking,
    state.error,
  ],
  () => {
    if (open.value) panelState.value = { ...state };
  },
  { flush: "sync" },
);
const close = () => {
  popover.value?.close();
};
const signOut = () => {
  close();
  logout();
};
const switchAccount = () => {
  close();
  login({ switchAccount: true });
};
const refreshNotices = (event) => {
  noticesOpen.value = event.target.open;
  if (event.target.open) void announcements.refreshIfStale();
};
</script>
