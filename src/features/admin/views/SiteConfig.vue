<template>
  <section
    aria-labelledby="admin-config-title"
    class="space-y-3.5 sm:space-y-5"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Site Configuration
        </p>
        <h1
          id="admin-config-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.site-config") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="busy || dirty"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="!draft || busy"
          @click="history = true"
        >
          <i class="ri-history-line text-base" aria-hidden="true"></i
          >{{ t("admin.history") }}
        </button>
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="!draft || busy"
          @click="confirm('defaults')"
        >
          {{ t("admin.defaults") }}
        </button>
        <button
          type="submit"
          form="admin-config-form"
          class="btn btn-primary"
          :disabled="busy || !dirty"
        >
          <i class="ri-save-line text-base" aria-hidden="true"></i
          >{{ t("admin.save") }}
        </button>
        <ActionMenu
          :label="t('admin.actions')"
          :groups="headerActionGroups"
          align="end"
          trigger-class="btn btn-outline btn-square border-base-300 sm:hidden"
          @select="chooseHeaderAction"
        >
          <template #trigger>
            <i class="ri-more-2-fill text-base" aria-hidden="true"></i>
          </template>
        </ActionMenu>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !draft" />
    <form
      v-if="draft"
      id="admin-config-form"
      ref="form"
      class="min-w-0"
      novalidate
      @submit.prevent="save"
    >
      <div class="border-b border-base-300">
        <div
          class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
          <div
            class="tabs tabs-border flex-nowrap"
            role="tablist"
            :aria-label="t('admin.sections.site-config')"
            @keydown="onTabKey"
          >
            <button
              v-for="tab in tabs"
              :id="'admin-settings-tab-' + tab"
              :key="tab"
              type="button"
              class="tab shrink-0 gap-1.5 whitespace-nowrap"
              :class="{ 'tab-active font-medium': tab === currentTab }"
              :tabindex="tab === currentTab ? 0 : -1"
              role="tab"
              :aria-selected="tab === currentTab"
              :aria-controls="'admin-settings-' + tab"
              @click="router.push(tabLocation(tab))"
            >
              <i
                :class="tabIcons[tab]"
                class="text-base opacity-75"
                aria-hidden="true"
              ></i>
              {{ t("admin." + tab) }}
              <span
                v-if="changedTabs.includes(tab)"
                class="status status-warning"
                role="img"
                :aria-label="t('admin.unsaved')"
                :title="t('admin.unsaved')"
              ></span>
            </button>
          </div>
        </div>
      </div>
      <fieldset :disabled="busy">
        <section
          v-show="currentTab === 'site'"
          id="admin-settings-site"
          data-settings-tab="site"
          role="tabpanel"
          aria-labelledby="admin-settings-tab-site"
          class="grid max-w-full gap-3 py-3 sm:gap-5 sm:py-6"
        >
          <header class="hidden sm:block">
            <h2 class="font-serif text-xl font-bold">{{ t("admin.site") }}</h2>
          </header>
          <div class="min-w-0">
            <DisplayEditor
              v-model="draft.site"
              v-model:remind="remindBanner"
              :published="result.overrides.site?.topBanner?.enabled"
            />
          </div>
        </section>
        <section
          v-show="currentTab === 'slides'"
          id="admin-settings-slides"
          data-settings-tab="slides"
          role="tabpanel"
          aria-labelledby="admin-settings-tab-slides"
          class="grid max-w-full gap-3 py-3 sm:gap-5 sm:py-6"
        >
          <header class="hidden sm:block">
            <h2 class="font-serif text-xl font-bold">
              {{ t("admin.slides") }}
            </h2>
          </header>
          <div class="min-w-0">
            <HomeSlidesEditor ref="slidesEditor" v-model="draft.homeSlides" />
          </div>
        </section>
        <section
          v-show="currentTab === 'modules'"
          id="admin-settings-modules"
          data-settings-tab="modules"
          role="tabpanel"
          aria-labelledby="admin-settings-tab-modules"
          class="grid max-w-full gap-3 py-3 sm:gap-5 sm:py-6"
        >
          <header class="hidden sm:block">
            <h2 class="font-serif text-xl font-bold">
              {{ t("admin.modules") }}
            </h2>
          </header>
          <div class="min-w-0">
            <ModulesEditor
              v-model="draft.modules"
              v-model:default-server="draft.tools.defaultMinecraftServer"
            />
          </div>
        </section>
        <section
          v-show="currentTab === 'socials'"
          id="admin-settings-socials"
          data-settings-tab="socials"
          role="tabpanel"
          aria-labelledby="admin-settings-tab-socials"
          class="grid max-w-full gap-3 py-3 sm:gap-5 sm:py-6"
        >
          <header class="hidden sm:block">
            <h2 class="font-serif text-xl font-bold">
              {{ t("admin.socials") }}
            </h2>
          </header>
          <div class="min-w-0">
            <SocialsEditor
              v-model="draft.socials"
              v-model:emails="draft.emails"
              v-model:wechat="draft.site.wechat"
            />
          </div>
        </section>
        <section
          v-show="currentTab === 'projects'"
          id="admin-settings-projects"
          data-settings-tab="projects"
          role="tabpanel"
          aria-labelledby="admin-settings-tab-projects"
          class="grid max-w-full gap-3 py-3 sm:gap-5 sm:py-6"
        >
          <header class="hidden sm:block">
            <h2 class="font-serif text-xl font-bold">
              {{ t("admin.projects") }}
            </h2>
          </header>
          <div class="min-w-0">
            <ProjectsEditor ref="projectsEditor" v-model="draft.projects" />
          </div>
        </section>
      </fieldset>

      <BatchBar
        :count="changedTabs.length"
        :busy="busy"
        badge-class="badge-warning"
        button-size="md"
        :label="t('admin.unsavedTabs', { count: changedTabs.length })"
        :clear-label="t('admin.discard')"
        @clear="discard"
      >
        <button
          type="submit"
          class="btn btn-primary"
          :disabled="busy || !dirty"
        >
          <i class="ri-save-line text-base" aria-hidden="true"></i
          >{{ t("admin.save") }}
        </button>
      </BatchBar>
    </form>
  </section>
  <HistoryDrawer
    :visible="history"
    resource="site-config"
    @close="history = false"
    @restore="(id) => confirm('restore', id)"
  />
  <Modal
    :visible="Boolean(pending)"
    :title="t('admin.' + (pending?.action ?? 'restore'))"
    :description="
      t(pending?.id ? 'admin.confirmRestore' : 'admin.confirmDefaults')
    "
    button-mode="confirm"
    :button-text="t('admin.confirm')"
    :cancel-text="t('admin.cancel')"
    :on-submit="execute"
    @close="pending = null"
  />
</template>

<script setup>
import { computed, nextTick, onMounted, ref, shallowRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useLocale } from "@/i18n";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { siteConfigDefaults } from "@/core/constants/site-config";
import { useSiteConfigStore } from "@/core/stores/site-config";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Modal from "@/ui/overlay/Modal.vue";
import {
  isValidSlideDate,
  SLIDE_LOCALES,
  SLIDE_SCALE_MIN,
} from "../../../../shared/media.js";
import {
  mergeSiteConfig,
  validateSiteConfig,
} from "../../../../shared/site-config.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import HistoryDrawer from "@/features/admin/components/HistoryDrawer.vue";
import HomeSlidesEditor from "@/features/admin/components/HomeSlidesEditor.vue";
import ModulesEditor from "@/features/admin/components/ModulesEditor.vue";
import ProjectsEditor from "@/features/admin/components/ProjectsEditor.vue";
import DisplayEditor from "@/features/admin/components/DisplayEditor.vue";
import { useToast } from "@/core/composables/useToast";
import SocialsEditor from "@/features/admin/components/SocialsEditor.vue";

const { t } = useLocale();
const toast = useToast({ soft: true });
const route = useRoute();
const router = useRouter();
const tabs = ["site", "slides", "modules", "socials", "projects"];
const tabIcons = {
  site: "ri-layout-top-line",
  slides: "ri-slideshow-3-line",
  modules: "ri-apps-2-line",
  socials: "ri-share-line",
  projects: "ri-compass-3-line",
};
const currentTab = computed(() => {
  const hash = route.hash.slice(1);
  if (hash === "tools") return "modules";
  return tabs.includes(hash) ? hash : "site";
});
const form = ref(null);
const projectsEditor = ref(null);
const slidesEditor = ref(null);
const siteConfig = useSiteConfigStore();
const { busy, error, result, run } = useAdminRequest();
const resource = "site-config";
const draft = ref(null);
const remindBanner = ref(false);
const history = ref(false);
const pending = shallowRef(null);
const baseline = shallowRef(null);

function cleanLocalizedMap(map) {
  const result = {};
  for (const code of SLIDE_LOCALES) {
    const value = typeof map?.[code] === "string" ? map[code].trim() : "";
    if (value) result[code] = value;
  }
  return result;
}

const getOverrides = () => {
  const { site, tools, modules, socials, emails, projects, homeSlides } =
    draft.value;
  return {
    site,
    tools,
    modules,
    socials,
    emails,
    projects: projects.map(({ key, ...item }) => item),
    homeSlides: {
      intervalMs: homeSlides.intervalMs,
      order: homeSlides.order,
      items: homeSlides.items.map(
        ({ key, location, description, scale, ...item }) => ({
          ...item,
          location: cleanLocalizedMap(location),
          description: cleanLocalizedMap(description),
          scale: scale ?? SLIDE_SCALE_MIN,
        }),
      ),
    },
  };
};
const tabSlices = (overrides) => ({
  site: {
    topBanner: overrides.site.topBanner,
    footerCopyright: overrides.site.footerCopyright,
  },
  slides: overrides.homeSlides,
  modules: { modules: overrides.modules, tools: overrides.tools },
  socials: {
    socials: overrides.socials,
    emails: overrides.emails,
    wechat: overrides.site.wechat,
  },
  projects: overrides.projects,
});
const changedTabs = computed(() => {
  if (!draft.value) return [];
  const slices = tabSlices(getOverrides());
  return tabs.filter(
    (tab) => (tab === "site" && remindBanner.value) || JSON.stringify(slices[tab]) !== baseline.value[tab],
  );
});
const dirty = computed(() => changedTabs.value.length > 0);
const headerActionGroups = computed(() => [
  {
    items: [
      {
        id: "refresh",
        icon: "ri-refresh-line",
        label: t("admin.refresh"),
        disabled: busy.value || dirty.value,
      },
      {
        id: "history",
        icon: "ri-history-line",
        label: t("admin.history"),
        disabled: !draft.value || busy.value,
      },
      {
        id: "defaults",
        icon: "ri-restart-line",
        label: t("admin.defaults"),
        disabled: !draft.value || busy.value,
      },
    ],
  },
]);
function chooseHeaderAction(action) {
  if (action === "refresh") void load();
  else if (action === "history") history.value = true;
  else if (action === "defaults") confirm("defaults");
}
const tabLocation = (tab) => ({ name: "admin-site-config", hash: "#" + tab });

async function onTabKey(event) {
  const index = tabs.indexOf(currentTab.value);
  const target = {
    ArrowLeft: tabs.at(index - 1),
    ArrowRight: tabs[(index + 1) % tabs.length],
    Home: tabs[0],
    End: tabs.at(-1),
  }[event.key];
  if (!target) return;
  event.preventDefault();
  await router.push(tabLocation(target));
  await nextTick();
  document.getElementById("admin-settings-tab-" + target)?.focus();
}

function apply(value) {
  remindBanner.value = false;
  const merged = mergeSiteConfig(siteConfigDefaults, value.overrides);
  draft.value = {
    ...merged,
    projects: merged.projects.map((item) => ({ ...item, key: item.id })),
    homeSlides: {
      ...merged.homeSlides,
      items: merged.homeSlides.items.map((item) => ({
        ...item,
        key: item.id,
        location: { ...item.location },
        description: { ...item.description },
        scale: item.scale ?? SLIDE_SCALE_MIN,
      })),
    },
  };
  const slices = tabSlices(getOverrides());
  baseline.value = Object.fromEntries(
    tabs.map((tab) => [tab, JSON.stringify(slices[tab])]),
  );
}
async function load() {
  const value = await run(resource);
  if (value) apply(value);
}
onMounted(load);

function discard() {
  apply(result.value);
  error.value = "";
}

function isValidSlideSrc(src) {
  if (!src || src.length > 2048) return false;
  if (src.startsWith("/")) return /^\/(?!\/)(?!.*\.\.)[^\s\\]+$/.test(src);
  if (!/^https:\/\/[^\s\\]+$/i.test(src)) return false;
  try {
    const parsed = new URL(src);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

async function checkForm() {
  for (const field of form.value.elements) field.setCustomValidity?.("");
  let invalid = [...form.value.elements].find(
    (field) => field.willValidate && !field.validity.valid,
  );
  if (!invalid) {
    const seenIds = new Set();
    for (const slide of draft.value.homeSlides.items) {
      let slideIssue = null;
      if (!isValidSlideSrc(slide.src)) {
        slideIssue = {
          field: "src",
          message: t("admin.homeSlides.invalidSrcHint"),
        };
      } else if (!isValidSlideDate(slide.shotDate)) {
        slideIssue = {
          field: "shotDate",
          message: t("admin.homeSlides.invalidDateHint"),
        };
      } else if (!slide.id || !/^[a-z0-9-]+$/.test(slide.id)) {
        slideIssue = {
          field: "id",
          message: t("admin.homeSlides.invalidIdHint"),
        };
      } else if (seenIds.has(slide.id)) {
        slideIssue = {
          field: "id",
          message: t("admin.homeSlides.duplicateIdHint"),
        };
      }
      if (slideIssue) {
        if (currentTab.value !== "slides")
          await router.replace(tabLocation("slides"));
        await nextTick();
        await slidesEditor.value?.revealSlide(
          slide.key,
          slideIssue.field,
          slideIssue.message,
        );
        return false;
      }
      seenIds.add(slide.id);
    }
  }
  if (!invalid) {
    const badProject = draft.value.projects.find(
      (project) => Boolean(project.to) === Boolean(project.href),
    );
    if (badProject) {
      invalid = form.value.querySelector(
        `[data-project-key="${badProject.key}"] [data-project-field="target"]`,
      );
      invalid?.setCustomValidity(t("admin.projectLinkHint"));
    }
  }
  if (!invalid) return true;
  const { settingsTab } = invalid.closest("[data-settings-tab]").dataset;
  if (settingsTab !== currentTab.value)
    await router.replace(tabLocation(settingsTab));
  if (settingsTab === "projects") projectsEditor.value.reveal(invalid);
  await nextTick();
  invalid.reportValidity();
  return false;
}

async function mutate(path, method, data = {}) {
  const value = await run(path, {
    method,
    data: { ...data, expectedUpdatedAt: result.value.updatedAt },
  });
  if (!value) return;
  apply(value);
  siteConfig.apply(value.overrides, value.updatedAt);
  slidesEditor.value?.refreshLibrary();
}

async function save() {
  if (busy.value || !dirty.value || !(await checkForm())) return;
  const overrides = getOverrides();
  try {
    validateSiteConfig(overrides);
  } catch {
    error.value = t("admin.invalidConfig");
    toast.error(error.value, { duration: 4000 });
    return;
  }
  void mutate(resource, "PUT", { overrides, remindBanner: remindBanner.value });
}

function confirm(action, id) {
  history.value = false;
  pending.value = { action, id };
}

function execute() {
  const { id } = pending.value;
  if (id) void mutate(resource + "/backups/" + id + "/restore", "POST");
  else void mutate(resource, "PUT", { overrides: {} });
}
</script>
