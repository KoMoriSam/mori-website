import { ref } from "vue";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { mapAuthErrorKey } from "../api.js";

export function useAuthAction() {
  const { t } = useLocale();
  const toast = useToast({ duration: 4500 });
  const busy = ref(false);
  const showError = (code, reason) => toast.error(t(mapAuthErrorKey(code, reason)));

  async function run(action, onError) {
    if (busy.value) return;
    busy.value = true;
    try {
      await action();
    } catch (error) {
      const cancelled = error.name === "NotAllowedError" || error.name === "AbortError";
      const handled = onError?.(error) === true;
      if (!handled) {
        showError(cancelled ? "PASSKEY_CANCELLED" : error.code, error.reason);
      }
    } finally {
      busy.value = false;
    }
  }

  return { busy, run, showError };
}
