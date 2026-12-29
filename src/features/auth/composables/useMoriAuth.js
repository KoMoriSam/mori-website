import { computed, reactive, readonly, ref } from "vue";
import { authFailureMessage } from "../utils/notice.js";
import { isAuthGuardedPath, resolveSafeReturnPath } from "../../../../shared/auth-routes.js";
import { capabilitiesForRole, hasCapability, normalizeRole } from "../../../../shared/roles.js";

const signalKey = "mori:auth:changed";
const positionKey = "mori:auth:return";
const periodicRecheckAfter = 15_000;
const focusRecheckAfter = 2_000;
const routeRecheckAfter = 5_000;

function createMoriAuth() {
  const state = reactive({
    authenticated: false, canReadNovel: false, isAdmin: false, isOwner: false,
    role: "user", capabilities: [], hasSession: false, loggingOut: false,
    status: "unknown", profile: null, error: "", checking: true, revision: 0,
    disabledInfo: null, restriction: null,
  });
  const devOverrideActive = ref(false);
  let devRealSnapshot = null;
  let request = 0;
  let checkedAt = 0;
  let expiryTimer;
  let unbanTimer;
  let pending;
  let stop;
  let pendingFailure = null;
  let redirectingToComplete = false;
  let unbannedCallback = null;

  function normalizeRestriction(raw) {
    if (!raw || typeof raw !== "object") return null;
    const disabledUntil =
      typeof raw.disabledUntil === "number" && Number.isFinite(raw.disabledUntil) && raw.disabledUntil > 0
        ? raw.disabledUntil
        : null;
    if (!disabledUntil) return null;
    return {
      disabledAt:
        typeof raw.disabledAt === "number" && Number.isFinite(raw.disabledAt) && raw.disabledAt > 0
          ? raw.disabledAt
          : null,
      disabledUntil,
      disabledReason: typeof raw.disabledReason === "string" ? raw.disabledReason : "",
    };
  }

  function apply(
    profile,
    status,
    error = "",
    canReadNovel = false,
    isAdmin = false,
    role = null,
    capabilities = null,
    { broadcast = true, restriction = null } = {},
  ) {
    const normalizedRestriction = profile ? normalizeRestriction(restriction) : null;
    const resolvedRole = profile
      ? (normalizedRestriction ? "user" : (role ? normalizeRole(role) : (isAdmin ? "owner" : (canReadNovel ? "member" : "user"))))
      : "user";
    const resolvedCapabilities = profile && !normalizedRestriction
      ? (Array.isArray(capabilities) ? capabilities : capabilitiesForRole(resolvedRole))
      : [];
    const resolvedIsAdmin = Boolean(profile && !normalizedRestriction && (isAdmin || hasCapability(resolvedRole, "admin.access")));
    const resolvedIsOwner = Boolean(profile && !normalizedRestriction && resolvedRole === "owner");
    const resolvedCanReadNovel = Boolean(profile && !normalizedRestriction && canReadNovel);
    const previousUserId = state.profile?.id || null;
    const wasRestricted = Boolean(state.restriction);
    const changed = state.profile?.id !== profile?.id ||
      state.profile?.uid !== profile?.uid ||
      state.profile?.name !== profile?.name ||
      state.profile?.username !== profile?.username ||
      state.profile?.login !== profile?.login ||
      state.profile?.githubLinked !== profile?.githubLinked ||
      state.profile?.email !== profile?.email ||
      state.profile?.emailVerified !== profile?.emailVerified ||
      state.profile?.emailPublic !== profile?.emailPublic ||
      state.profile?.hasPassword !== profile?.hasPassword ||
      state.profile?.passkeyCount !== profile?.passkeyCount ||
      state.profile?.avatarUrl !== profile?.avatarUrl ||
      state.profile?.locale !== profile?.locale ||
      JSON.stringify(state.profile?.preferences ?? null) !== JSON.stringify(profile?.preferences ?? null) ||
      state.profile?.expiresAt !== profile?.expiresAt ||
      state.canReadNovel !== resolvedCanReadNovel ||
      state.isAdmin !== resolvedIsAdmin ||
      state.role !== resolvedRole ||
      JSON.stringify(state.restriction ?? null) !== JSON.stringify(normalizedRestriction ?? null);
    Object.assign(state, {
      authenticated: Boolean(profile), canReadNovel: resolvedCanReadNovel, isAdmin: resolvedIsAdmin, isOwner: resolvedIsOwner,
      role: resolvedRole, capabilities: resolvedCapabilities,
      hasSession: Boolean(profile) || status === "error",
      profile, status, error, checking: false,
      restriction: normalizedRestriction,
      ...(profile && { disabledInfo: null }),
    });
    if (changed) state.revision++;
    if (wasRestricted && !normalizedRestriction && previousUserId && profile?.id === previousUserId) {
      unbannedCallback?.();
    }
    if (broadcast && previousUserId && profile?.id && previousUserId !== profile.id) signal();
    clearTimeout(expiryTimer);
    clearTimeout(unbanTimer);
    if (profile?.expiresAt) {
      expiryTimer = setTimeout(() => void retry(), Math.min(2 ** 31 - 1, Math.max(1000, profile.expiresAt - Date.now())));
    }
    if (normalizedRestriction?.disabledUntil) {
      unbanTimer = setTimeout(
        () => void retry(),
        Math.min(2 ** 31 - 1, Math.max(1000, normalizedRestriction.disabledUntil - Date.now() + 500)),
      );
    }
  }

  function signal() {
    try { window.localStorage.setItem(signalKey, crypto.randomUUID()); } catch { /* Storage is optional. */ }
  }

  function retry({ broadcast = true } = {}) {
    if (typeof window === "undefined") return;
    if (import.meta.env.DEV && devOverrideActive.value) return;
    if (pending) return pending;
    const id = ++request;
    if (!state.authenticated) state.checking = true;
    pending = (async () => {
      try {
        const response = await fetch("/api/auth/session", {
          cache: "no-store", signal: AbortSignal.timeout(10000),
        });
        if (id !== request) return;
        checkedAt = Date.now();
        if (response.status === 401) {
          let payload = null;
          try {
            payload = await response.json();
          } catch {
            payload = null;
          }
          if (id !== request) return;
          if (payload?.error === "ACCOUNT_DISABLED") {
            state.disabledInfo = {
              disabledAt: payload.disabledAt ?? null,
              disabledUntil: payload.disabledUntil ?? null,
              disabledReason: payload.disabledReason || "",
              account: payload.account ?? null,
            };
            apply(null, "disabled", "account-disabled", false, false, null, null, { broadcast });
            if (broadcast) signal();
            return;
          }
          apply(null, "expired", "token-expired", false, false, null, null, { broadcast });
          return;
        }
        if (!response.ok) throw new Error("AUTH_UNAVAILABLE");
        const { profile, canReadNovel, isAdmin, role, capabilities, restriction } = await response.json();
        if (id !== request) return;
        apply(
          profile || null,
          profile ? "authenticated" : "anonymous",
          "",
          Boolean(canReadNovel),
          isAdmin === true,
          role,
          capabilities,
          { broadcast, restriction: restriction ?? null },
        );
        if (
          profile?.needsOnboarding &&
          profile?.canCompleteOnboarding &&
          !state.loggingOut &&
          !redirectingToComplete &&
          !window.location.pathname.startsWith("/auth-center")
        ) {
          redirectingToComplete = true;
          completeProfile({ replace: true });
        }
      } catch {
        if (id === request) {
          checkedAt = Date.now();
          if (state.authenticated) {
            state.checking = false;
          } else {
            apply(null, "error", "network");
          }
        }
      } finally {
        if (id === request) pending = null;
      }
    })();
    return pending;
  }

  function clearDisabledNotice() {
    state.disabledInfo = null;
    if (state.status === "disabled") {
      state.status = "anonymous";
    }
  }

  function invalidate() {
    ++request;
    pending = null;
    apply(null, "expired", "token-expired");
    state.checking = true;
    void retry();
  }

  function resolveReturnTarget(options = {}) {
    const returnTo = typeof options?.returnTo === "string" && options.returnTo.startsWith("/") && !options.returnTo.startsWith("//")
      ? options.returnTo
      : "";
    const url = new URL(returnTo || window.location.href, window.location.origin);
    url.searchParams.delete("auth_error");
    url.searchParams.delete("auth_linked");
    url.searchParams.delete("auth_request");
    if (options?.hash) url.hash = options.hash;
    const target = url.pathname + url.search + url.hash;
    try {
      window.sessionStorage.setItem(positionKey, JSON.stringify({ path: target, y: returnTo ? 0 : window.scrollY }));
    } catch { /* The return URL still includes the route and anchor. */ }
    return target;
  }

  function login(options = {}) {
    const target = resolveReturnTarget(options);
    const params = new URLSearchParams({ return: target });
    if (import.meta.env.DEV && options.fixture) params.set("fixture", options.fixture);
    if (options?.reauthorize) params.set("reauthorize", "1");
    if (options?.switchAccount) params.set("switch", "1");
    const failure = pendingFailure ?? (
      stop ? null : new URL(window.location.href).searchParams.get("auth_error")
    );
    if (failure !== null) {
      params.set("auth_error", failure);
      params.set("switch", "1");
      pendingFailure = null;
    }
    const theme = document.documentElement.getAttribute("data-theme");
    if (theme) params.set("theme", theme);
    const locale = document.documentElement.lang;
    if (locale) params.set("locale", locale);
    const endpoint = options?.mode === "register" ? "/auth/register" : "/auth/login";
    const destination = `${endpoint}?${params}`;
    if (options?.replace) window.location.replace(destination);
    else window.location.assign(destination);
  }

  function completeProfile(options = {}) {
    const target = resolveReturnTarget(options);
    const params = new URLSearchParams({ return: target });
    const theme = document.documentElement.getAttribute("data-theme");
    if (theme) params.set("theme", theme);
    const locale = document.documentElement.lang;
    if (locale) params.set("locale", locale);
    const destination = `/auth/complete-profile?${params}`;
    if (options?.replace) window.location.replace(destination);
    else window.location.assign(destination);
  }

  function linkProvider(provider = "github", options = {}) {
    const target = resolveReturnTarget(options);
    const params = new URLSearchParams({ return: target });
    window.location.assign(`/auth/link/${encodeURIComponent(provider)}?${params}`);
  }

  async function logout() {
    ++request;
    pending = null;
    state.loggingOut = true;
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("AUTH_UNAVAILABLE");
      const { logoutUrl } = await response.json();
      ++request;
      pending = null;
      apply(null, "anonymous");
      signal();
      const returnTarget = resolveSafeReturnPath(
        window.location.pathname + window.location.search + window.location.hash,
      );
      window.location.assign(logoutUrl + "?" + new URLSearchParams({
        return: returnTarget,
      }));
    } catch {
      state.loggingOut = false;
      ++request;
      pending = null;
      apply(null, "error", "network");
    }
  }

  function start(router, { onNotice, onUnbanned } = {}) {
    if (typeof window === "undefined" || stop) return;
    unbannedCallback = onUnbanned || null;
    const url = new URL(window.location.href);
    const failure = url.searchParams.get("auth_error");
    const linked = url.searchParams.get("auth_linked");
    const failed = failure !== null;
    pendingFailure = failure;
    url.searchParams.delete("auth_request");
    const legacy = url.searchParams.has("giscus");
    url.searchParams.delete("auth_error");
    url.searchParams.delete("auth_linked");
    url.searchParams.delete("giscus");
    const path = url.pathname + url.search + url.hash;
    if (failed || linked || legacy) void router.replace(path);
    let returning;
    try {
      window.localStorage.removeItem("giscus-session");
      window.localStorage.removeItem("mori:github:profile");
      returning = JSON.parse(window.sessionStorage.getItem(positionKey));
      window.sessionStorage.removeItem(positionKey);
      window.sessionStorage.removeItem("mori:github:return");
    } catch { /* Storage is optional. */ }
    void retry()?.then(() => {
      const autoRedirectsToLogin =
        !state.authenticated &&
        state.status !== "error" &&
        isAuthGuardedPath(window.location.pathname) &&
        (!import.meta.env.DEV || !/^\/admin(?:\/|$)/i.test(window.location.pathname));
      if (failed && pendingFailure !== null && !autoRedirectsToLogin) {
        pendingFailure = null;
        if (!state.authenticated && state.status !== "error") {
          apply(null, "anonymous", authFailureMessage(failure));
        }
        onNotice?.({ failure });
      } else if (!failed && linked) {
        signal();
        onNotice?.({ linked });
      }
      if (returning) {
        if (state.authenticated) signal();
        if (returning.path === path && !url.hash && Number.isFinite(returning.y)) {
          requestAnimationFrame(() => window.scrollTo({ top: returning.y, behavior: "instant" }));
        }
      }
    });
    const recheckIfStale = (maxAge) => {
      if (import.meta.env.DEV && devOverrideActive.value) return;
      if (state.loggingOut || state.status === "disabled") return;
      if (Date.now() - checkedAt >= maxAge) void retry();
    };
    const reconnect = () => {
      if (import.meta.env.DEV && devOverrideActive.value) return;
      if (state.loggingOut || state.status === "disabled") return;
      void retry();
    };
    const resume = () => {
      if (state.authenticated) recheckIfStale(focusRecheckAfter);
      else recheckIfStale(periodicRecheckAfter);
    };
    const sync = (event) => {
      if (import.meta.env.DEV && devOverrideActive.value) return;
      if (event.key !== signalKey) return;
      ++request;
      pending = null;
      void retry({ broadcast: false });
    };
    const visible = () => {
      if (document.visibilityState === "visible") resume();
    };
    const periodic = () => {
      if (document.visibilityState === "visible" && state.authenticated) {
        recheckIfStale(periodicRecheckAfter);
      }
    };
    const stopAfterEach = router?.afterEach?.((to) => {
      if (!state.authenticated) return;
      recheckIfStale(
        isAuthGuardedPath(to.path) ? focusRecheckAfter : routeRecheckAfter,
      );
    });
    window.addEventListener("focus", resume);
    window.addEventListener("online", reconnect);
    window.addEventListener("pageshow", resume);
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(periodic, periodicRecheckAfter);
    stop = () => {
      ++request;
      pending = null;
      clearTimeout(expiryTimer);
      clearTimeout(unbanTimer);
      clearInterval(timer);
      stopAfterEach?.();
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", visible);
      pendingFailure = null;
      unbannedCallback = null;
      stop = null;
    };
    return stop;
  }

  function setDevOverride(patch = {}) {
    if (!import.meta.env.DEV) return;
    if (!devOverrideActive.value) {
      devRealSnapshot = {
        ...state,
        capabilities: [...state.capabilities],
      };
      devOverrideActive.value = true;
    }
    ++request;
    pending = null;
    clearTimeout(expiryTimer);
    clearTimeout(unbanTimer);
    const nextProfile = patch.profile ?? null;
    const nextRestriction = nextProfile ? normalizeRestriction(patch.restriction) : null;
    const nextAuthenticated = patch.authenticated ?? Boolean(nextProfile);
    const nextRole = nextAuthenticated
      ? (nextRestriction ? "user" : normalizeRole(patch.role || "user"))
      : "user";
    const nextCapabilities = nextAuthenticated && !nextRestriction
      ? (Array.isArray(patch.capabilities) ? patch.capabilities : capabilitiesForRole(nextRole))
      : [];
    const nextIsAdmin = patch.isAdmin ?? Boolean(nextAuthenticated && !nextRestriction && hasCapability(nextRole, "admin.access"));
    const nextIsOwner = patch.isOwner ?? Boolean(nextAuthenticated && !nextRestriction && nextRole === "owner");
    const nextCanReadNovel = patch.canReadNovel ?? Boolean(nextAuthenticated && !nextRestriction && nextRole !== "user");
    Object.assign(state, {
      authenticated: nextAuthenticated,
      canReadNovel: nextCanReadNovel,
      isAdmin: nextIsAdmin,
      isOwner: nextIsOwner,
      role: nextRole,
      capabilities: nextCapabilities,
      hasSession: patch.hasSession ?? nextAuthenticated,
      loggingOut: false,
      status: patch.status ?? (nextAuthenticated ? "authenticated" : "anonymous"),
      profile: nextProfile,
      error: patch.error ?? "",
      checking: Boolean(patch.checking),
      disabledInfo: patch.disabledInfo ?? null,
      restriction: nextRestriction,
    });
  }

  function clearDevOverride() {
    if (!import.meta.env.DEV || !devOverrideActive.value) return;
    devOverrideActive.value = false;
    if (devRealSnapshot) {
      Object.assign(state, devRealSnapshot);
      devRealSnapshot = null;
    }
    void retry({ broadcast: false });
  }

  const can = (capability) => state.authenticated && state.capabilities.includes(capability);
  return {
    state: readonly(state),
    devOverrideActive: readonly(devOverrideActive),
    can,
    login,
    completeProfile,
    linkProvider,
    logout,
    retry,
    invalidate,
    clearDisabledNotice,
    setDevOverride,
    clearDevOverride,
    start,
  };
}

const client = createMoriAuth();
export const moriSession = client.state;
export function useMoriAuth() {
  return {
    ...client,
    authenticated: computed(() => client.state.authenticated),
    isAdmin: computed(() => client.state.isAdmin),
    isOwner: computed(() => client.state.isOwner),
    role: computed(() => client.state.role),
    profile: computed(() => client.state.profile),
    restriction: computed(() => client.state.restriction),
    restricted: computed(() => Boolean(client.state.restriction)),
  };
}
