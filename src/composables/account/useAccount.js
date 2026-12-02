import { onBeforeUnmount, ref, shallowRef } from "vue";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useToast } from "@/composables/useToast";
import { useLocale } from "@/i18n";
import { fetchJson } from "@/services/http";

const ERROR_KEYS = {
  USERNAME_TAKEN: "usernameTaken",
  INVALID_USERNAME: "invalidUsername",
  EMAIL_TAKEN: "emailTaken",
  INVALID_PROFILE: "invalidProfile",
  SELF_ACTION_FORBIDDEN: "selfAction",
  MEDIA_UNAVAILABLE: "mediaUnavailable",
  MEDIA_TOO_LARGE: "mediaTooLarge",
  MEDIA_UNSUPPORTED_TYPE: "mediaUnsupportedType",
  MEDIA_INVALID_FILE: "mediaInvalidFile",
  MEDIA_RATE_LIMITED: "mediaRateLimited",
  GITHUB_REAUTHORIZE: "githubReauthorize",
  GITHUB_UNAVAILABLE: "githubUnavailable",
  OWNER_CANNOT_DELETE: "ownerCannotDelete",
  CONFIRMATION_MISMATCH: "confirmationMismatch",
};

export function useAccount() {
  const { t, locale } = useLocale();
  const auth = useMoriAuth();
  const toast = useToast({ soft: true });

  const account = shallowRef(null);
  const loading = ref(false);
  const savingProfile = ref(false);
  const savingAvatar = ref(false);
  const syncingGithubProfile = ref(false);
  const busySession = ref(false);
  const revokingOauth = ref(false);
  const exporting = ref(false);
  const deleting = ref(false);
  const error = ref("");

  let loadController;
  onBeforeUnmount(() => loadController?.abort());

  function formatDateTime(value) {
    return new Intl.DateTimeFormat(locale.value, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  }

  function resolveError(failure) {
    const code = failure?.payload?.error;
    if (failure?.status === 401) void auth.retry();
    if (code === "USERNAME_COOLDOWN" && failure.payload?.nextAvailableAt) {
      return t("account.errors.usernameCooldown", {
        date: formatDateTime(failure.payload.nextAvailableAt),
      });
    }
    if (code === "AVATAR_DAILY_LIMIT") {
      return t("account.errors.avatarDailyLimit", {
        limit: failure.payload?.limit ?? 5,
      });
    }
    return t("account.errors." + (ERROR_KEYS[code] ?? "failed"));
  }

  async function load() {
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    loading.value = true;
    error.value = "";
    try {
      const data = await fetchJson("/api/account", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return null;
      account.value = data;
      return data;
    } catch (failure) {
      if (controller.signal.aborted) return null;
      error.value = resolveError(failure);
      return null;
    } finally {
      if (loadController === controller) {
        loading.value = false;
        loadController = undefined;
      }
    }
  }

  async function saveProfile(payload, { silent = false } = {}) {
    if (savingProfile.value) return { ok: false };
    savingProfile.value = true;
    try {
      const data = await fetchJson("/api/account/profile", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (account.value && data?.user) {
        account.value = { ...account.value, user: data.user };
      }
      void auth.retry();
      if (!silent) toast.success(t("account.saved"));
      return { ok: true, user: data?.user };
    } catch (failure) {
      const message = resolveError(failure);
      if (!silent) toast.error(message, { duration: 4000 });
      return {
        ok: false,
        error: message,
        code: failure?.payload?.error || "",
        nextAvailableAt: failure?.payload?.nextAvailableAt || null,
      };
    } finally {
      savingProfile.value = false;
    }
  }

  async function uploadAvatar(blob, fileName = "avatar.webp") {
    if (savingAvatar.value) return { ok: false };
    savingAvatar.value = true;
    try {
      const data = await fetchJson("/api/account/avatar", {
        method: "POST",
        cache: "no-store",
        timeout: 20_000,
        headers: {
          "Content-Type": blob.type || "image/webp",
          "X-Media-Name": encodeURIComponent(fileName),
          "X-Media-Size": String(blob.size),
        },
        body: blob,
      });
      if (account.value?.user && data?.avatarUrl) {
        account.value = {
          ...account.value,
          user: {
            ...account.value.user,
            avatarUrl: data.avatarUrl,
            avatarSource: "custom",
          },
        };
      }
      void auth.retry();
      toast.success(t("account.avatar.saved"));
      return { ok: true, avatarUrl: data?.avatarUrl };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      savingAvatar.value = false;
    }
  }

  async function resetAvatar() {
    if (savingAvatar.value) return { ok: false };
    savingAvatar.value = true;
    try {
      const data = await fetchJson("/api/account/avatar", {
        method: "DELETE",
        cache: "no-store",
      });
      if (account.value?.user) {
        account.value = {
          ...account.value,
          user: {
            ...account.value.user,
            avatarUrl: data?.avatarUrl ?? "",
            avatarSource: "oauth",
          },
        };
      }
      void auth.retry();
      toast.success(t("account.avatar.restored"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      savingAvatar.value = false;
    }
  }

  async function syncGithubAvatar() {
    if (savingAvatar.value) return { ok: false };
    savingAvatar.value = true;
    try {
      const data = await fetchJson("/api/account/avatar/sync-github", {
        method: "POST",
        cache: "no-store",
        timeout: 15_000,
      });
      if (account.value?.user) {
        account.value = {
          ...account.value,
          user: {
            ...account.value.user,
            avatarUrl: data?.avatarUrl ?? account.value.user.avatarUrl,
            avatarSource: "oauth",
            hasOauthAvatar: Boolean(data?.avatarUrl),
            ...(data?.login ? { login: data.login } : {}),
            ...(data?.name ? { name: data.name } : {}),
          },
        };
      }
      void auth.retry();
      toast.success(t("account.avatar.synced"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4500 });
      return { ok: false, error: message, code: failure?.payload?.error || "" };
    } finally {
      savingAvatar.value = false;
    }
  }

  async function syncGithubProfile() {
    if (syncingGithubProfile.value) return { ok: false };
    syncingGithubProfile.value = true;
    try {
      const data = await fetchJson("/api/account/profile/sync-github", {
        method: "POST",
        cache: "no-store",
        timeout: 15_000,
      });
      return { ok: true, profile: data?.profile || {} };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4500 });
      return { ok: false, error: message };
    } finally {
      syncingGithubProfile.value = false;
    }
  }

  async function revokeGithubOauth() {
    if (revokingOauth.value) return { ok: false };
    revokingOauth.value = true;
    try {
      await fetchJson("/api/account/oauth/github", {
        method: "DELETE",
        cache: "no-store",
      });
      if (account.value) {
        account.value = {
          ...account.value,
          oauth: { connected: false },
        };
      }
      toast.success(t("account.security.oauthRevoked"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      revokingOauth.value = false;
    }
  }

  async function revokeSession(family) {
    if (busySession.value) return { ok: false };
    busySession.value = true;
    try {
      await fetchJson(`/api/account/sessions/${encodeURIComponent(family)}`, {
        method: "DELETE",
        cache: "no-store",
      });
      if (account.value) {
        account.value = {
          ...account.value,
          sessions: account.value.sessions.filter((item) => item.family !== family),
        };
      }
      toast.success(t("account.security.revokedOne"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySession.value = false;
    }
  }

  async function revokeOtherSessions() {
    if (busySession.value) return { ok: false };
    busySession.value = true;
    try {
      const data = await fetchJson("/api/account/sessions/revoke-others", {
        method: "POST",
        cache: "no-store",
      });
      if (account.value) {
        account.value = {
          ...account.value,
          sessions: account.value.sessions.filter((item) => item.current),
        };
      }
      toast.success(
        t("account.security.revokedOthers", { count: data?.revokedCount ?? 0 }),
      );
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySession.value = false;
    }
  }

  async function exportAccountData() {
    if (exporting.value) return { ok: false };
    exporting.value = true;
    try {
      const response = await fetch("/api/account/export", {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw { status: response.status, payload };
      }
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || `mori-account-${new Date().toISOString().slice(0, 10)}.json`;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(t("account.privacy.exported"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      exporting.value = false;
    }
  }

  async function deleteAccount(confirm) {
    if (deleting.value) return { ok: false };
    deleting.value = true;
    try {
      const data = await fetchJson("/api/account", {
        method: "DELETE",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm }),
      });
      account.value = null;
      if (data?.logoutUrl) {
        window.location.assign(
          data.logoutUrl + "?" + new URLSearchParams({ return: "/" }),
        );
      } else {
        void auth.retry();
      }
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4500 });
      return { ok: false, error: message };
    } finally {
      deleting.value = false;
    }
  }

  return {
    account,
    loading,
    savingProfile,
    savingAvatar,
    syncingGithubProfile,
    busySession,
    revokingOauth,
    exporting,
    deleting,
    error,
    load,
    saveProfile,
    uploadAvatar,
    resetAvatar,
    syncGithubAvatar,
    syncGithubProfile,
    revokeGithubOauth,
    revokeSession,
    revokeOtherSessions,
    exportAccountData,
    deleteAccount,
  };
}
