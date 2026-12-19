import { onBeforeUnmount, ref, shallowRef } from "vue";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useToast } from "@/core/composables/useToast";
import { fetchJson } from "@/core/api/http";
import { adminPath } from "../../../../shared/admin.js";

function adminRequest(path, { method = "GET", data, signal } = {}) {
  return fetchJson(adminPath + "/" + path, {
    method, cache: "no-store", signal,
    ...(data !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  });
}

export function useAdminRequest() {
  const busy = ref(false);
  const error = ref("");
  const result = shallowRef(null);
  const { t } = useLocale();
  const auth = useMoriAuth();
  const toast = useToast({ soft: true });
  let active;
  onBeforeUnmount(() => active?.abort());

  async function run(path, { replace = true, ...options } = {}) {
    if (busy.value && options.method) return;
    if (busy.value && active?.writing) return;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    active.writing = Boolean(options.method);
    busy.value = true;
    error.value = "";
    try {
      const value = await adminRequest(path, { ...options, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (replace) result.value = value;
      if (controller.writing) toast.success(t("admin.saved"));
      return value;
    } catch (failure) {
      if (controller.signal.aborted) return;
      const code = failure.payload?.error;
      if (
        failure.status === 401 ||
        code === "ADMIN_FORBIDDEN" ||
        code === "ACCOUNT_DISABLED"
      ) {
        void auth.retry();
      }
      const messages = {
        CONFLICT: "conflict", DUPLICATE_ANNOUNCEMENT_ID: "duplicateAnnouncementId",
        INVALID_SITE_CONFIG: "invalidConfig",
        INVALID_ANNOUNCEMENT: "invalidAnnouncement", ANNOUNCEMENT_NOT_STARTED: "notStarted",
        SELF_ACTION_FORBIDDEN: "selfAction",
        UID_TAKEN: "uidTaken",
        UID_RESERVED_OWNER: "uidReservedOwner",
        INVALID_UID: "invalidUid",
        USERNAME_TAKEN: "usernameTaken",
        INVALID_USERNAME: "invalidUsername",
        EMAIL_TAKEN: "emailTaken",
        INVALID_PROFILE: "invalidProfile",
        INVALID_DISABLED_UNTIL: "invalidDisabledUntil",
        ACCOUNT_DISABLED: "accountDisabled",
        GITHUB_UNAVAILABLE: "githubUnavailable",
        ROOM_NOT_FOUND: "gameRoomNotFound",
        ROOM_PHASE_CONFLICT: "gameRoomPhaseConflict",
        MEDIA_UNAVAILABLE: "mediaUnavailable",
        MEDIA_TOO_LARGE: "mediaTooLarge",
        MEDIA_UNSUPPORTED_TYPE: "mediaUnsupportedType",
        MEDIA_INVALID_FILE: "mediaInvalidFile",
        MEDIA_RATE_LIMITED: "mediaRateLimited",
        MEDIA_QUOTA_EXCEEDED: "mediaQuotaExceeded",
        MEDIA_IN_USE: "mediaInUse",
      };
      const holder = code === "UID_TAKEN" ? failure.payload?.holder : null;
      error.value = holder
        ? t("admin.uidTakenBy", { uid: holder.uid, name: holder.displayName || holder.login })
        : t("admin." + (messages[code] ?? "failed"));
      if (controller.writing) toast.error(error.value, { duration: 4000 });
    } finally {
      if (active === controller) {
        busy.value = false;
        active = undefined;
      }
    }
  }
  return { busy, error, result, run };
}
