import { getCurrentInstance, onMounted, ref } from "vue";
import { useStorage } from "@vueuse/core";
import { migrateStorage } from "./useStorageMigration";

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function useHydratedStorage(key, defaults, { session = false } = {}) {
  const instance = getCurrentInstance();
  const ready = ref(
    !import.meta.env.SSR && (!instance || instance.isMounted),
  );
  if (ready.value) {
    migrateStorage();
  } else if (instance && !instance.isMounted) {
    onMounted(() => {
      migrateStorage();
      ready.value = true;
    });
  }
  const objectDefaults = isPlainObject(defaults);
  let area;
  if (session && !import.meta.env.SSR) {
    try {
      area = window.sessionStorage;
    } catch (error) {
      console.warn("Session storage unavailable", error);
      return { storage: ref(defaults), ready };
    }
  }
  const storage = useStorage(key, defaults, area, {
    writeDefaults: !session,
    initOnMounted: !ready.value,
    // Setup-time defaults must not overwrite saved preferences before hydration.
    eventFilter: (invoke) => { if (ready.value) invoke(); },
    serializer: objectDefaults
      ? {
          read: (raw) => {
            if (!raw) return { ...defaults };
            try {
              const parsed = JSON.parse(raw);
              return isPlainObject(parsed)
                ? { ...defaults, ...parsed }
                : { ...defaults };
            } catch {
              return { ...defaults };
            }
          },
          write: (value) =>
            JSON.stringify(isPlainObject(value) ? value : defaults),
        }
      : undefined,
  });
  return { storage, ready };
}
