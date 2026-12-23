<template>
  <div class="tabs tabs-border h-full">
    <Popover
      ref="popover"
      :label="translate('common.projectNav.label')"
      align="full"
      :gap="8"
      :trigger-class="[
        'tab flex-nowrap whitespace-nowrap gap-2',
        projectActive || projectsOpen ? 'tab-active font-bold' : '',
      ]"
      panel-class="rounded-none border-x-0 p-0 shadow-xl"
      @open="projectsOpen = true"
      @close="projectsOpen = false"
    >
      <template #trigger>
        <i
          class="shrink-0 text-lg font-normal"
          :class="projectActive ? 'ri-shapes-fill' : 'ri-shapes-line'"
          aria-hidden="true"
        ></i>
        {{ translate("common.mobileNav.projects") }}
        <i
          class="ri-arrow-down-s-line shrink-0 text-sm opacity-40 transition-transform duration-200"
          :class="projectsOpen ? 'rotate-180 opacity-100' : ''"
          aria-hidden="true"
        ></i>
      </template>

      <div class="mx-auto w-full max-w-5xl px-6 py-7">
        <div class="mb-5 flex items-end justify-between gap-6">
          <div>
            <p
              class="text-primary mb-1 text-xs font-bold tracking-[0.16em] uppercase"
            >
              Projects
            </p>
            <h2 class="font-serif text-2xl font-semibold">
              {{ translate("common.projectNav.title") }}
            </h2>
          </div>
          <a
            :href="PROJECTS_GITHUB_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn-ghost btn-sm"
            @click="closeMenus"
          >
            <i class="ri-github-fill text-lg"></i>
            {{ translate("common.projectNav.repositories") }}
            <i class="ri-arrow-right-up-line"></i>
          </a>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <component
            :is="project.to ? RouterLink : 'a'"
            v-for="project in siteConfig.projects"
            :key="project.id"
            v-bind="projectLinkProps(project)"
            class="border-base-300 hover:border-primary/40 hover:bg-base-200 focus-visible:outline-primary group flex min-w-0 gap-4 rounded-box border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            @click="closeMenus"
          >
            <span
              class="bg-base-200 group-hover:bg-primary group-hover:text-primary-content grid size-11 shrink-0 place-items-center rounded-field transition-colors"
            >
              <i :class="project.icon" class="text-xl"></i>
            </span>
            <span class="min-w-0 flex-1">
              <span class="mb-1 flex items-center gap-2">
                <strong class="font-serif text-lg">{{
                  localizeText(project.name)
                }}</strong>
                <span class="badge badge-ghost badge-sm">{{
                  localizeText(project.category)
                }}</span>
                <i
                  v-if="project.href"
                  class="ri-arrow-right-up-line text-base-content/45 ml-auto"
                ></i>
              </span>
              <span class="text-base-content/65 block text-sm leading-relaxed">
                {{ localizeText(project.description) }}
              </span>
              <span class="text-primary mt-2 block text-xs font-semibold">
                {{ project.meta }}
              </span>
            </span>
          </component>
        </div>
      </div>
    </Popover>
  </div>
</template>

<script setup>
import Popover from "@/ui/display/Popover.vue";
import { useLocale } from "@/i18n";
const { t: translate, text: localizeText } = useLocale();

import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { useNavigationTarget } from "@/core/composables/useNavigationFeedback";

import { useSiteConfigStore } from "@/core/stores/site-config";
import { PROJECTS_GITHUB_URL } from "@/core/constants/projects.js";

const siteConfig = useSiteConfigStore();
const navigationRoute = useNavigationTarget();
const popover = ref(null);
const projectsOpen = ref(false);

const normalizePath = (path) => path.replace(/\/+$/, "") || "/";
const projectActive = computed(() =>
  siteConfig.projects.some(
    ({ to }) =>
      to && normalizePath(navigationRoute.value.path) === normalizePath(to),
  ),
);

const projectLinkProps = (project) =>
  project.to
    ? { to: project.to }
    : {
        href: project.href,
        target: "_blank",
        rel: "noopener noreferrer",
      };

const closeMenus = () => {
  popover.value?.close({ restoreFocus: false });
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
};
</script>
