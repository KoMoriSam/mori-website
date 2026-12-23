import { ref } from "vue";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useToast } from "@/core/composables/useToast";
import { fetchJson } from "@/core/api/http";
import { adminPath } from "../../../../shared/admin.js";
import {
  MEDIA_MAX_BYTES,
  MEDIA_MAX_SLIDE_OBJECTS,
  resolvePublicMediaType,
} from "../../../../shared/media.js";

const MAX_UPLOAD_EDGE = 1600;
const WEBP_QUALITY = 0.86;

const ERROR_KEYS = {
  MEDIA_UNAVAILABLE: "mediaUnavailable",
  MEDIA_TOO_LARGE: "mediaTooLarge",
  MEDIA_UNSUPPORTED_TYPE: "mediaUnsupportedType",
  MEDIA_INVALID_FILE: "mediaInvalidFile",
  MEDIA_RATE_LIMITED: "mediaRateLimited",
  MEDIA_QUOTA_EXCEEDED: "mediaQuotaExceeded",
  MEDIA_IN_USE: "mediaInUse",
};

export function formatMediaBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  if (value >= 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${value} B`;
}

function replaceExtension(name, ext) {
  const clean = String(name || "slide").replace(/[/\\]/g, "_");
  const base = clean.replace(/\.[^.]+$/, "") || "slide";
  return `${base}.${ext}`;
}

async function prepareUploadFile(file, detected) {
  if (typeof createImageBitmap !== "function") {
    return { blob: file, name: file.name, type: detected.mime };
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const maxEdge = Math.max(bitmap.width, bitmap.height);
    const scale = maxEdge > MAX_UPLOAD_EDGE ? MAX_UPLOAD_EDGE / maxEdge : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, name: file.name, type: detected.mime };
    ctx.drawImage(bitmap, 0, 0, width, height);
    const compressed = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
    if (
      compressed &&
      compressed.type === "image/webp" &&
      (compressed.size < file.size || file.size > MEDIA_MAX_BYTES || scale < 1)
    ) {
      return {
        blob: compressed,
        name: replaceExtension(file.name, "webp"),
        type: "image/webp",
      };
    }
  } catch {
    // Fall back to original bytes when browser cannot decode into bitmap (e.g. partial AVIF support).
  } finally {
    bitmap?.close();
  }
  return { blob: file, name: file.name, type: detected.mime };
}

export function useAdminMedia() {
  const { t } = useLocale();
  const auth = useMoriAuth();
  const toast = useToast({ soft: true });

  const items = ref([]);
  const totalCount = ref(0);
  const totalBytes = ref(0);
  const unusedCount = ref(0);
  const maxObjects = ref(MEDIA_MAX_SLIDE_OBJECTS);
  const maxBytes = ref(MEDIA_MAX_BYTES);
  const loaded = ref(false);
  const loading = ref(false);
  const uploading = ref(false);
  const cleaning = ref(false);
  const deletingFile = ref("");

  function reportError(failure) {
    const code = failure?.payload?.error;
    if (failure?.status === 401 || code === "ADMIN_FORBIDDEN") void auth.retry();
    const message = t("admin." + (ERROR_KEYS[code] ?? "failed"));
    toast.error(message, { duration: 4000 });
    return message;
  }

  async function load() {
    loading.value = true;
    try {
      const data = await fetchJson(adminPath + "/media", { method: "GET", cache: "no-store" });
      items.value = data.items || [];
      totalCount.value = data.totalCount ?? items.value.length;
      totalBytes.value = data.totalBytes ?? 0;
      unusedCount.value = data.unusedCount ?? 0;
      maxObjects.value = data.maxObjects ?? MEDIA_MAX_SLIDE_OBJECTS;
      maxBytes.value = data.maxBytes ?? MEDIA_MAX_BYTES;
      loaded.value = true;
      return data;
    } catch (failure) {
      reportError(failure);
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function upload(file) {
    const detected = resolvePublicMediaType(file.name, file.type);
    if (!detected) {
      toast.error(t("admin.mediaUnsupportedType"), { duration: 4000 });
      return null;
    }
    uploading.value = true;
    try {
      const prepared = await prepareUploadFile(file, detected);
      if (prepared.blob.size > maxBytes.value) {
        toast.error(t("admin.mediaTooLarge"), { duration: 4000 });
        return null;
      }
      const result = await fetchJson(adminPath + "/media", {
        method: "POST",
        cache: "no-store",
        timeout: 30_000,
        headers: {
          "Content-Type": prepared.type,
          "X-Media-Name": encodeURIComponent(prepared.name.slice(0, 160)),
          "X-Media-Size": String(prepared.blob.size),
        },
        body: prepared.blob,
      });
      toast.success(t(result.deduplicated ? "admin.homeSlides.uploadReused" : "admin.homeSlides.uploadSuccess"));
      if (loaded.value) void load();
      return result;
    } catch (failure) {
      reportError(failure);
      return null;
    } finally {
      uploading.value = false;
    }
  }

  async function remove(fileName) {
    deletingFile.value = fileName;
    try {
      await fetchJson(adminPath + "/media/" + encodeURIComponent(fileName), {
        method: "DELETE",
        cache: "no-store",
      });
      toast.success(t("admin.homeSlides.mediaDeleted"));
      await load();
      return true;
    } catch (failure) {
      reportError(failure);
      return false;
    } finally {
      deletingFile.value = "";
    }
  }

  async function cleanup() {
    cleaning.value = true;
    try {
      const result = await fetchJson(adminPath + "/media/cleanup", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      toast.success(
        t("admin.homeSlides.cleanupSuccess", {
          count: result.deletedCount ?? 0,
          size: formatMediaBytes(result.deletedBytes ?? 0),
        }),
      );
      await load();
      return result;
    } catch (failure) {
      reportError(failure);
      return null;
    } finally {
      cleaning.value = false;
    }
  }

  return {
    items,
    totalCount,
    totalBytes,
    unusedCount,
    maxObjects,
    maxBytes,
    loaded,
    loading,
    uploading,
    cleaning,
    deletingFile,
    load,
    upload,
    remove,
    cleanup,
  };
}
