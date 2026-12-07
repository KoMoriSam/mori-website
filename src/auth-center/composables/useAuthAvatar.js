import { computed, onBeforeUnmount, ref } from "vue";
import { deleteAuthAvatar, uploadAuthAvatar } from "../api.js";

export function useAuthAvatar({
  initialUrl = "",
  onError,
  onUpdated,
} = {}) {
  const remoteUrl = ref(initialUrl || "");
  const localUrl = ref("");
  const busy = ref(false);

  const previewUrl = computed(() => localUrl.value || remoteUrl.value || "");

  function revokeLocal() {
    if (localUrl.value) {
      URL.revokeObjectURL(localUrl.value);
      localUrl.value = "";
    }
  }

  async function upload({ blob, name, done }) {
    if (busy.value) return;
    busy.value = true;
    onError?.("", "");
    try {
      const result = await uploadAuthAvatar(blob, name);
      revokeLocal();
      localUrl.value = URL.createObjectURL(blob);
      remoteUrl.value = result.previewUrl || result.avatarUrl || "";
      done?.();
      onUpdated?.(remoteUrl.value);
    } catch (error) {
      onError?.(error.code || "REQUEST_FAILED", error.reason || "");
    } finally {
      busy.value = false;
    }
  }

  async function remove() {
    if (busy.value) return;
    busy.value = true;
    onError?.("", "");
    try {
      await deleteAuthAvatar();
      revokeLocal();
      remoteUrl.value = "";
      onUpdated?.("");
    } catch (error) {
      onError?.(error.code || "REQUEST_FAILED", error.reason || "");
    } finally {
      busy.value = false;
    }
  }

  onBeforeUnmount(revokeLocal);

  return {
    previewUrl,
    busy,
    upload,
    remove,
  };
}
