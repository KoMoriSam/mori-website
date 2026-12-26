import { defineStore } from "pinia";
import { computed, readonly, ref, shallowRef } from "vue";
import { mergeSiteConfig } from "../../../shared/site-config.js";
import { siteConfigDefaults } from "@/core/constants/site-config";
import { fetchSiteConfig } from "@/core/api/site-config";
import { ensureRemixIcons } from "@/core/utils/dom/remixicon-loader";

export const useSiteConfigStore = defineStore("site-config", () => {
  const overrides = shallowRef({});
  const loaded = ref(false);
  const maintenanceAlert = shallowRef(null);
  const config = computed(() => mergeSiteConfig(siteConfigDefaults, overrides.value));
  const projects = computed(() => config.value.projects.filter((project) => project.enabled));
  const moduleState = (id) => config.value.modules[id] ?? { enabled: true, notice: "" };
  const isModuleEnabled = (id) => moduleState(id).enabled !== false;
  const moduleNotice = (id) => {
    const state = moduleState(id);
    return state.enabled ? "" : state.notice.trim();
  };
  const hasModuleNotice = (id) => !isModuleEnabled(id);
  const emailAddress = (channel) => {
    const entry = config.value.emails[channel];
    return entry?.enabled && entry.address ? entry.address : "";
  };

  function notifyModuleMaintenance(moduleId, targetPath = "") {
    maintenanceAlert.value = { moduleId, targetPath };
  }

  function consumeModuleMaintenance() {
    const alert = maintenanceAlert.value;
    maintenanceAlert.value = null;
    return alert;
  }

  let pending;
  let revision = 0;

  function apply(value) {
    revision++;
    loaded.value = true;
    overrides.value = value;
    ensureRemixIcons(config.value.projects.map((project) => project.icon));
  }
  async function load({ force = false } = {}) {
    if (!force && loaded.value) return;
    if (pending) {
      if (!force) return pending;
      await pending;
      return load({ force });
    }
    const initial = revision;
    pending = fetchSiteConfig({ force }).then((value) => {
      if (revision === initial) apply(value);
    }).catch((error) => {
      console.warn("Unable to load site configuration", error);
    }).finally(() => { pending = null; });
    return pending;
  }

  return {
    config,
    loaded: readonly(loaded),
    projects,
    moduleState,
    isModuleEnabled,
    moduleNotice,
    hasModuleNotice,
    emailAddress,
    maintenanceAlert: readonly(maintenanceAlert),
    notifyModuleMaintenance,
    consumeModuleMaintenance,
    apply,
    load,
  };
});
