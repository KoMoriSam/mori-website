import { startRegistration } from "@simplewebauthn/browser";
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { fetchJson } from "@/core/api/http";

const ERROR_KEYS = {
  USERNAME_TAKEN: "usernameTaken",
  INVALID_USERNAME: "invalidUsername",
  EMAIL_TAKEN: "emailTaken",
  INVALID_EMAIL: "invalidEmail",
  EMAIL_REQUIRED: "emailRequired",
  INVALID_PROFILE: "invalidProfile",
  SELF_ACTION_FORBIDDEN: "selfAction",
  MEDIA_UNAVAILABLE: "mediaUnavailable",
  MEDIA_TOO_LARGE: "mediaTooLarge",
  MEDIA_UNSUPPORTED_TYPE: "mediaUnsupportedType",
  MEDIA_INVALID_FILE: "mediaInvalidFile",
  MEDIA_RATE_LIMITED: "mediaRateLimited",
  OWNER_CANNOT_DELETE: "ownerCannotDelete",
  CONFIRMATION_MISMATCH: "confirmationMismatch",
  INVALID_CURRENT_PASSWORD: "invalidCurrentPassword",
  INVALID_PASSWORD: "invalidPassword",
  OTP_INVALID: "otpInvalid",
  OTP_EXPIRED: "otpExpired",
  OTP_COOLDOWN: "otpCooldown",
  EMAIL_DELIVERY_UNAVAILABLE: "emailDeliveryUnavailable",
  EMAIL_QUOTA_EXCEEDED: "emailQuotaExceeded",
  EMAIL_SEND_FAILED: "emailSendFailed",
  EMAIL_VERIFICATION_REQUIRED: "emailVerificationRequired",
  EMAIL_CHANGE_REQUIRES_SECURITY: "emailChangeRequiresSecurity",
  UNLINK_LAST_IDENTITY_REQUIRES_EMAIL: "unlinkRequiresVerifiedEmail",
  LAST_AUTH_METHOD: "lastAuthMethod",
  PASSKEY_CHALLENGE_EXPIRED: "passkeyExpired",
  PASSKEY_VERIFICATION_FAILED: "passkeyFailed",
  PASSKEY_ALREADY_REGISTERED: "passkeyAlreadyRegistered",
  PASSKEY_LIMIT_REACHED: "passkeyLimitReached",
  INVALID_PASSKEY_NAME: "invalidPasskeyName",
  AUTH_RATE_LIMITED: "rateLimited",
  ACCOUNT_DISABLED: "accountDisabled",
};

export function useAccount() {
  const { t, locale } = useLocale();
  const auth = useMoriAuth();
  const toast = useToast({ soft: true });

  const account = shallowRef(null);
  const loading = ref(false);
  const savingProfile = ref(false);
  const savingAvatar = ref(false);
  const busySession = ref(false);
  const busySecurity = ref(false);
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
    if (failure?.status === 401 || code === "ACCOUNT_DISABLED") void auth.retry();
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
    if (code === "INVALID_PASSWORD") {
      if (failure.payload?.reason === "too_weak") return t("common.password.hintTooWeak");
      if (failure.payload?.reason === "needs_variety") return t("common.password.hintNeedsVariety");
    }
    if (code === "EMAIL_QUOTA_EXCEEDED") {
      void load();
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
        timeout: 10_000,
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

  async function savePassword(payload) {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      await fetchJson("/api/account/password", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await load();
      void auth.retry();
      toast.success(t("account.security.passwordSaved"));
      return { ok: true };
    } catch (failure) {
      const code = failure?.payload?.error;
      if (code === "EMAIL_REQUIRED" || code === "EMAIL_VERIFICATION_REQUIRED") {
        await load();
        return { ok: false, needsVerifiedEmail: true };
      }
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
    }
  }

  async function changeEmail(payload) {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      const data = await fetchJson("/api/account/email/change", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, locale: locale.value }),
      });
      await load();
      void auth.retry();
      if (data?.verificationSent) {
        toast.success(t("account.security.emailChangeCodeSent"));
      } else {
        toast.success(t("account.saved"));
      }
      return {
        ok: true,
        verificationSent: Boolean(data?.verificationSent),
        pendingEmail: data?.pendingEmail || null,
      };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return {
        ok: false,
        error: message,
        code: failure?.payload?.error || "",
        retryAfter: failure?.payload?.retryAfter,
      };
    } finally {
      busySecurity.value = false;
    }
  }

  async function cancelPendingEmail() {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      await fetchJson("/api/account/email/change", {
        method: "DELETE",
        cache: "no-store",
      });
      await load();
      toast.info(t("account.security.emailChangeCancelled"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
    }
  }

  async function sendEmailVerification(target = "current") {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      const data = await fetchJson("/api/account/email/verify/send", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: locale.value, target }),
      });
      if (data?.alreadyVerified) {
        await load();
        void auth.retry();
        toast.success(t("account.security.emailVerifySuccess"));
        return { ok: true, alreadyVerified: true };
      }
      if (account.value?.security && data?.expiresAt) {
        account.value = {
          ...account.value,
          security: {
            ...account.value.security,
            ...(target === "current"
              ? { pendingVerifyExpiresAt: data.expiresAt }
              : { pendingEmailExpiresAt: data.expiresAt }),
          },
        };
      }
      toast.success(t("account.security.otpSent"));
      return { ok: true, expiresAt: data?.expiresAt || null };
    } catch (failure) {
      const code = failure?.payload?.error || "";
      if (code === "OTP_EXPIRED") void load();
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, retryAfter: failure?.payload?.retryAfter, code };
    } finally {
      busySecurity.value = false;
    }
  }

  async function confirmEmailVerification(code, target = "pending") {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      const data = await fetchJson("/api/account/email/verify/confirm", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, target }),
      });
      await load();
      void auth.retry();
      toast.success(
        t(data?.changed ? "account.security.emailChanged" : "account.security.emailVerifySuccess"),
      );
      return { ok: true };
    } catch (failure) {
      const errorCode = failure?.payload?.error || "";
      if (errorCode === "OTP_EXPIRED") void load();
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message, code: errorCode };
    } finally {
      busySecurity.value = false;
    }
  }

  async function registerPasskey() {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      const { challengeId, options } = await fetchJson("/api/account/passkeys/register/options", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const attestation = await startRegistration({ optionsJSON: options });
      await fetchJson("/api/account/passkeys/register/verify", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, response: attestation }),
      });
      await load();
      void auth.retry();
      toast.success(t("account.security.passkeyAdded"));
      return { ok: true };
    } catch (failure) {
      if (failure?.name === "NotAllowedError" || failure?.name === "AbortError") {
        toast.info(t("account.security.passkeyCancelled"));
        return { ok: false };
      }
      const message = resolveError(failure);
      toast.error(message, { duration: 4500 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
    }
  }

  async function renamePasskey(id, name) {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      await fetchJson(`/api/account/passkeys/${encodeURIComponent(id)}`, {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await load();
      toast.success(t("account.saved"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
    }
  }

  async function deletePasskey(id) {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      await fetchJson(`/api/account/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
        cache: "no-store",
      });
      await load();
      void auth.retry();
      toast.success(t("account.security.passkeyDeleted"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
    }
  }

  async function unlinkIdentity(provider) {
    if (busySecurity.value) return { ok: false };
    busySecurity.value = true;
    try {
      await fetchJson(`/api/account/identities/${encodeURIComponent(provider)}`, {
        method: "DELETE",
        cache: "no-store",
      });
      await load();
      void auth.retry();
      toast.success(t("account.security.providerUnlinked"));
      return { ok: true };
    } catch (failure) {
      const message = resolveError(failure);
      toast.error(message, { duration: 4000 });
      return { ok: false, error: message };
    } finally {
      busySecurity.value = false;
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

  async function revokeGithubOauth() {
    if (revokingOauth.value) return { ok: false };
    revokingOauth.value = true;
    try {
      await fetchJson("/api/account/oauth/github", {
        method: "DELETE",
        cache: "no-store",
      });
      await load();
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
    busySession,
    busySecurity,
    revokingOauth,
    exporting,
    deleting,
    error,
    load,
    saveProfile,
    savePassword,
    changeEmail,
    cancelPendingEmail,
    sendEmailVerification,
    confirmEmailVerification,
    registerPasskey,
    renamePasskey,
    deletePasskey,
    unlinkIdentity,
    uploadAvatar,
    resetAvatar,
    revokeGithubOauth,
    revokeSession,
    revokeOtherSessions,
    exportAccountData,
    deleteAccount,
  };
}
