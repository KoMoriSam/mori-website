<template>
  <div class="lg:hidden">
    <Popover
      ref="mobilePopover"
      :label="translate('common.mobileNav.label')"
      align="start"
      :gap="8"
      trigger-class="btn btn-ghost btn-square"
      panel-class="flex flex-col w-[calc(100vw-1rem)] sm:w-96 overflow-hidden p-3 shadow-xl"
      @open="handleOpen"
      @close="handleClose"
    >
      <template #trigger>
        <i
          class="text-xl transition-transform duration-200"
          :class="isOpen ? 'ri-close-line rotate-90' : 'ri-menu-line'"
          aria-hidden="true"
        ></i>
      </template>
      <ScrollableContainer class="min-h-0">
        <div
          class="max-h-[min(calc(78dvh-1.5rem),40.5rem)] min-h-0 overflow-y-auto overscroll-contain"
        >
          <section aria-labelledby="mobile-primary-navigation">
            <ul class="grid grid-cols-5 gap-2 max-lg:gap-1.5 sm:grid-cols-6">
              <li
                v-for="(link, index) in NAV_LINKS"
                :key="link.to.name"
                :class="index < 2 ? 'sm:col-span-3' : 'sm:col-span-2'"
              >
                <RouterLink
                  :to="link.to"
                  class="btn h-fit flex-col sm:flex-row gap-0 sm:gap-2 py-2 w-full max-lg:min-h-11 max-lg:px-2 max-lg:py-1.5"
                  :class="
                    isNavigationLinkActive(navigationRoute, link)
                      ? 'btn-primary'
                      : 'btn-ghost border border-base-300'
                  "
                  @click="closeMenu"
                >
                  <i
                    class="text-lg"
                    :class="`${link.icon}-${
                      isNavigationLinkActive(navigationRoute, link)
                        ? 'fill'
                        : 'line'
                    }`"
                  ></i>
                  {{ localizeText(link.name) }}
                </RouterLink>
              </li>
            </ul>
          </section>
          <section aria-labelledby="mobile-project-navigation">
            <div class="divider my-3 justify-between max-lg:my-2">
              <h2 class="text-base-content/55 text-xs font-bold">
                {{ translate("common.mobileNav.projects") }}
                <span class="badge badge-ghost badge-xs mb-0.75">
                  {{ siteConfig.projects.length }}
                </span>
              </h2>
              <a
                :href="PROJECTS_GITHUB_URL"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-ghost btn-sm mb-0.75"
                @click="closeMenu"
              >
                <i class="ri-github-fill text-base"></i>
                <span>{{ translate("common.mobileNav.repositories") }}</span>
                <i class="ri-arrow-right-up-line"></i>
              </a>
            </div>
            <div class="grid gap-2 max-lg:gap-1.5">
              <component
                :is="project.to ? RouterLink : 'a'"
                v-for="project in siteConfig.projects"
                :key="project.id"
                v-bind="projectLinkProps(project)"
                class="border-base-300 hover:bg-base-200 focus-visible:outline-primary group flex min-h-16 items-center gap-3 rounded-box border p-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 max-lg:min-h-12 max-lg:gap-2 max-lg:p-2"
                :class="
                  isProjectActive(project)
                    ? 'border-primary/50 bg-primary/10'
                    : ''
                "
                @click="closeMenu"
              >
                <span
                  class="bg-base-200 group-hover:bg-primary group-hover:text-primary-content grid size-10 shrink-0 place-items-center rounded-field transition-colors max-lg:size-8"
                  :class="
                    isProjectActive(project)
                      ? 'bg-primary text-primary-content'
                      : ''
                  "
                >
                  <i :class="project.icon" class="text-xl"></i>
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-center gap-2 font-semibold">
                    <span class="truncate">{{
                      localizeText(project.name)
                    }}</span>
                    <i
                      v-if="project.href"
                      class="ri-arrow-right-up-line text-base-content/45 ml-auto shrink-0"
                    ></i>
                  </span>
                  <span class="text-base-content/60 mt-0.5 block text-xs">
                    {{ localizeText(project.category) }} · {{ project.meta }}
                  </span>
                </span>
              </component>
            </div>
          </section>
        </div>
      </ScrollableContainer>
    </Popover>
  </div>
</template>

<script setup>
import Popover from "@/ui/display/Popover.vue";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { useLocale } from "@/i18n";
const { t: translate, text: localizeText } = useLocale();

import { ref } from "vue";
import { RouterLink } from "vue-router";
import { useNavigationTarget } from "@/core/composables/useNavigationFeedback";

import {
  NAV_LINKS,
  isNavigationLinkActive,
} from "@/core/constants/navigation.js";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { PROJECTS_GITHUB_URL } from "@/core/constants/projects.js";

const siteConfig = useSiteConfigStore();
const navigationRoute = useNavigationTarget();
const emit = defineEmits(["open-change"]);
const mobilePopover = ref(null);
const isOpen = ref(false);

const normalizePath = (path) => path.replace(/\/+$/, "") || "/";
const isProjectActive = (project) =>
  Boolean(
    project.to &&
    normalizePath(navigationRoute.value.path) === normalizePath(project.to),
  );

const projectLinkProps = (project) =>
  project.to
    ? { to: project.to }
    : {
        href: project.href,
        target: "_blank",
        rel: "noopener noreferrer",
      };

const handleOpen = () => {
  isOpen.value = true;
  emit("open-change", true);
};

const handleClose = () => {
  isOpen.value = false;
  emit("open-change", false);
};

const closeMenu = () => {
  mobilePopover.value?.close();
};
</script>
