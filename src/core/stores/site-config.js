import { defineStore } from "pinia";
import { computed, readonly, ref, shallowRef } from "vue";
import { mergeSiteConfig } from "../../../shared/site-config.js";
import { siteConfigDefaults } from "@/core/constants/site-config";
import { fetchSiteConfig } from "@/core/api/site-config";
import { ensureRemixIcons } from "@/core/utils/dom/remixicon-loader";

export const useSiteConfigStore = defineStore("site-config", () => {
  const overrides = shallowRef({});
  const updates = shallowRef(null);
  const devOverride = shallowRef(null);
  const loaded = ref(false);
  const maintenanceAlert = shallowRef(null);
  const config = computed(() => {
    const source = overrides.value;
    const base = mergeSiteConfig(siteConfigDefaults, updates.value
      ? { ...source, site: { ...source.site, ...updates.value.site } }
      : source);
    return import.meta.env.DEV && devOverride.value
      ? mergeSiteConfig(base, devOverride.value)
      : base;
  });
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
  let configVersion = "";

  function applyUpdates(snapshot, live = true) {
    if (!snapshot.site) return;
    const previous = updates.value;
    const version = snapshot.updatedAt ?? "";
    const current = previous?.updatedAt ?? "";
    if (previous && (version < current || (version === current && (previous.live || !live)))) return;
    updates.value = { ...snapshot, live };
  }

  function apply(value, updatedAt) {
    if ((updatedAt ?? "") < configVersion) return;
    configVersion = updatedAt ?? "";
    revision++;
    loaded.value = true;
    overrides.value = value;
    applyUpdates({
      updatedAt,
      site: { topBanner: value.site?.topBanner },
    }, false);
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
    pending = fetchSiteConfig({ force }).then(({ overrides, updatedAt }) => {
      if (revision === initial) apply(overrides, updatedAt);
    }).catch((error) => {
      console.warn("Unable to load site configuration", error);
    }).finally(() => { pending = null; });
    return pending;
  }

  function setDevOverride(patch) {
    if (!import.meta.env.DEV) return;
    devOverride.value = patch ?? null;
  }

  function clearDevOverride() {
    if (!import.meta.env.DEV) return;
    devOverride.value = null;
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
    setDevOverride,
    clearDevOverride,
    updates: readonly(updates),
    applyUpdates,
    apply,
    load,
  };
});
