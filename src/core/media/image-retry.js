const RETRY_QUERY_PARAM = "_retry";
const BASE_ORIGIN = "https://komori.cc";

const SIGNED_PARAM_PATTERN =
  /^(?:x-amz-(?:signature|credential|security-token)|signature|googleaccessid|policy|key-pair-id|sig|token|jwt|auth|se|sp|sv|hdnts)$/iu;

const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:/u;

export const IMAGE_RETRY_STORAGE_KEY = "mori:image-retry";
const IMAGE_DIMS_STORAGE_KEY = "mori:image-dims";

const IMAGE_RETRY_COOLDOWNS_MS = Object.freeze([3_000, 10_000, 60_000]);
const IMAGE_RETRY_MAX_ATTEMPTS = 3;
const IMAGE_RETRY_GLOBAL_WINDOW_MS = 15_000;
const IMAGE_RETRY_GLOBAL_MAX_ATTEMPTS = 6;
const IMAGE_RETRY_GLOBAL_MIN_INTERVAL_MS = 500;
const IMAGE_RETRY_IDLE_TTL_MS = 10 * 60_000;
const MAX_TRACKED_URLS = 200;
const STORAGE_VERSION = 1;

function isRetryableProtocol(rawUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return false;
  if (/^(?:blob|data|javascript):/iu.test(value)) return false;
  if (!SCHEME_PATTERN.test(value) || value.startsWith("//")) return true;
  return /^https?:/iu.test(value);
}

export function canRetryImageUrl(src, { hasCustomRetry = false } = {}) {
  const value = String(src || "").trim();
  if (!value) return false;
  if (/^(?:blob|data|javascript):/iu.test(value)) return false;
  return hasCustomRetry || isRetryableProtocol(value);
}

export function isSignedImageUrl(src) {
  const value = String(src || "").trim();
  if (!value || !isRetryableProtocol(value)) return false;
  try {
    const parsed = new URL(value, BASE_ORIGIN);
    for (const key of parsed.searchParams.keys()) {
      if (SIGNED_PARAM_PATTERN.test(key)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function formatPreservingUrl(original, parsed) {
  if (original.startsWith("//")) {
    return `//${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  if (!SCHEME_PATTERN.test(original)) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  return parsed.href;
}

export function stripRetryParam(src) {
  const value = String(src || "").trim();
  if (!value || !value.includes(`${RETRY_QUERY_PARAM}=`)) return value;
  if (!isRetryableProtocol(value)) return value;
  try {
    const parsed = new URL(value, BASE_ORIGIN);
    if (!parsed.searchParams.has(RETRY_QUERY_PARAM)) return value;
    parsed.searchParams.delete(RETRY_QUERY_PARAM);
    return formatPreservingUrl(value, parsed);
  } catch {
    return value;
  }
}

export function buildRetryImageUrl(src, attempt = 0) {
  const value = String(src || "").trim();
  if (
    !value ||
    !Number.isInteger(attempt) ||
    attempt <= 0 ||
    !isRetryableProtocol(value) ||
    isSignedImageUrl(value)
  ) {
    return value;
  }
  try {
    const parsed = new URL(value, BASE_ORIGIN);
    parsed.searchParams.set(RETRY_QUERY_PARAM, String(attempt));
    return formatPreservingUrl(value, parsed);
  } catch {
    return value;
  }
}

// Non-reversible 64-bit FNV-1a fingerprint so plaintext URLs are never written to Storage.
function hashUrlKey(canonicalUrl) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonicalUrl.length; i += 1) {
    const code = canonicalUrl.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function getDefaultStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage || null;
  } catch {
    return null;
  }
}

function getDefaultSessionStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage || null;
  } catch {
    return null;
  }
}

const rememberedDimensions = new Map();
const dimensionListeners = new Set();
let dimensionsHydrated = false;

export function subscribeImageDimensions(listener) {
  dimensionListeners.add(listener);
  return () => {
    dimensionListeners.delete(listener);
  };
}

function hydrateDimensions(storage = getDefaultSessionStorage()) {
  if (dimensionsHydrated) return;
  dimensionsHydrated = true;
  if (!storage) return;
  try {
    const raw = storage.getItem(IMAGE_DIMS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [key, pair] of Object.entries(parsed)) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const width = Number(pair[0]);
      const height = Number(pair[1]);
      if (
        Number.isInteger(width) &&
        width > 0 &&
        Number.isInteger(height) &&
        height > 0
      ) {
        rememberedDimensions.set(key, { width, height });
      }
    }
  } catch {
    /* Ignore malformed session dimension cache. */
  }
}

function persistDimensions(storage = getDefaultSessionStorage()) {
  if (!storage) return;
  try {
    const serialized = {};
    for (const [key, { width, height }] of rememberedDimensions) {
      serialized[key] = [width, height];
    }
    storage.setItem(IMAGE_DIMS_STORAGE_KEY, JSON.stringify(serialized));
  } catch {
    /* Ignore sessionStorage quota or private-mode failures. */
  }
}

export function rememberImageDimensions(src, width, height) {
  const canonical = stripRetryParam(src);
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!canonical || !Number.isInteger(w) || w <= 0 || !Number.isInteger(h) || h <= 0) {
    return;
  }
  hydrateDimensions();
  const key = hashUrlKey(canonical);
  const existing = rememberedDimensions.get(key);
  if (existing && existing.width === w && existing.height === h) return;
  rememberedDimensions.delete(key);
  rememberedDimensions.set(key, { width: w, height: h });
  if (rememberedDimensions.size > MAX_TRACKED_URLS) {
    const oldest = rememberedDimensions.keys().next().value;
    if (oldest) rememberedDimensions.delete(oldest);
  }
  persistDimensions();
  dimensionListeners.forEach((listener) => listener());
}

export function getRememberedImageDimensions(src) {
  const canonical = stripRetryParam(src);
  if (!canonical) return null;
  hydrateDimensions();
  return rememberedDimensions.get(hashUrlKey(canonical)) || null;
}

export function createImageRetryController({
  cooldowns = IMAGE_RETRY_COOLDOWNS_MS,
  maxRetries = IMAGE_RETRY_MAX_ATTEMPTS,
  globalWindowMs = IMAGE_RETRY_GLOBAL_WINDOW_MS,
  globalMaxRetries = IMAGE_RETRY_GLOBAL_MAX_ATTEMPTS,
  globalMinIntervalMs = IMAGE_RETRY_GLOBAL_MIN_INTERVAL_MS,
  idleTtlMs = IMAGE_RETRY_IDLE_TTL_MS,
  maxTrackedUrls = MAX_TRACKED_URLS,
  storageKey = "",
  storage = storageKey ? getDefaultStorage() : null,
  now = () => Date.now(),
  isOnline = () =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
} = {}) {
  const records = new Map();
  let globalTimestamps = [];
  const listeners = new Set();
  const maxCooldownMs = Math.max(0, ...cooldowns);
  let hydrated = false;

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  const storageId = (url) => hashUrlKey(stripRetryParam(url));

  const pruneGlobalTimestamps = (currentTime) => {
    const cutoff = currentTime - globalWindowMs;
    if (globalTimestamps.length) {
      globalTimestamps = globalTimestamps
        .filter((ts) => Number.isFinite(ts) && ts > cutoff && ts <= currentTime)
        .sort((a, b) => a - b);
    }
  };

  const isRecordExpired = (record, currentTime) => {
    if (record.inFlight) return false;
    if (record.exhaustedUntil > currentTime || record.nextAllowedAt > currentTime) {
      return false;
    }
    if (record.exhaustedUntil > 0 && currentTime >= record.exhaustedUntil) {
      return true;
    }
    if (record.attempts <= 0) return true;
    return currentTime - (record.updatedAt || 0) >= idleTtlMs;
  };

  const normalizeRecord = (key, currentTime) => {
    const record = records.get(key);
    if (!record) return null;
    if (isRecordExpired(record, currentTime)) {
      records.delete(key);
      return null;
    }
    if (record.exhaustedUntil > 0 && currentTime >= record.exhaustedUntil) {
      record.attempts = 0;
      record.exhaustedUntil = 0;
      record.nextAllowedAt = 0;
    }
    return record;
  };

  const touchRecord = (key, record) => {
    records.delete(key);
    records.set(key, record);
    if (records.size <= maxTrackedUrls) return;
    for (const [candidateKey, candidate] of records) {
      if (records.size <= maxTrackedUrls) break;
      if (!candidate.inFlight) records.delete(candidateKey);
    }
  };

  const readStoragePayload = (currentTime) => {
    if (!storage || !storageKey) return null;
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return { global: [], records: new Map() };
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed !== "object" ||
        parsed.v !== STORAGE_VERSION
      ) {
        return { global: [], records: new Map() };
      }

      const maxFuture = currentTime + maxCooldownMs;
      const global = Array.isArray(parsed.g)
        ? parsed.g.filter(
            (ts) =>
              Number.isFinite(ts) &&
              ts > currentTime - globalWindowMs &&
              ts <= currentTime,
          )
        : [];

      const loadedRecords = new Map();
      if (parsed.r && typeof parsed.r === "object" && !Array.isArray(parsed.r)) {
        for (const [key, tuple] of Object.entries(parsed.r)) {
          if (!Array.isArray(tuple) || tuple.length < 4) continue;
          const [rawAttempts, rawNext, rawExhausted, rawUpdated] = tuple;
          if (
            !Number.isInteger(rawAttempts) ||
            rawAttempts < 0 ||
            !Number.isFinite(rawNext) ||
            !Number.isFinite(rawExhausted) ||
            !Number.isFinite(rawUpdated)
          ) {
            continue;
          }
          const record = {
            attempts: Math.min(rawAttempts, maxRetries),
            inFlight: false,
            nextAllowedAt: Math.min(Math.max(0, rawNext), maxFuture),
            exhaustedUntil: Math.min(Math.max(0, rawExhausted), maxFuture),
            updatedAt: Math.min(Math.max(0, rawUpdated), currentTime),
          };
          if (!isRecordExpired(record, currentTime)) {
            loadedRecords.set(key, record);
          }
        }
      }
      return { global, records: loadedRecords };
    } catch {
      return null;
    }
  };

  const syncFromStorage = ({ silent = false } = {}) => {
    hydrated = true;
    if (!storage || !storageKey) return;
    const currentTime = now();
    const loaded = readStoragePayload(currentTime);
    if (!loaded) return;

    const mergedGlobal = new Set([...globalTimestamps, ...loaded.global]);
    globalTimestamps = [...mergedGlobal];
    pruneGlobalTimestamps(currentTime);

    for (const [key, stored] of loaded.records) {
      const local = records.get(key);
      if (!local) {
        touchRecord(key, stored);
        continue;
      }
      if (stored.updatedAt >= (local.updatedAt || 0)) {
        local.attempts = Math.max(local.attempts, stored.attempts);
        local.nextAllowedAt = Math.max(local.nextAllowedAt, stored.nextAllowedAt);
        local.exhaustedUntil = Math.max(
          local.exhaustedUntil,
          stored.exhaustedUntil,
        );
        local.updatedAt = stored.updatedAt;
      }
    }

    for (const [key, local] of records) {
      if (!local.inFlight && !loaded.records.has(key) && !silent) {
        // Another tab succeeded or cleared this URL.
        records.delete(key);
      }
    }

    if (!silent) notify();
  };

  const ensureHydrated = () => {
    if (!hydrated) syncFromStorage({ silent: true });
  };

  const persistToStorage = (currentTime) => {
    if (!storage || !storageKey) return;
    pruneGlobalTimestamps(currentTime);
    const serializedRecords = {};
    let recordCount = 0;

    for (const [key, record] of [...records.entries()]) {
      if (isRecordExpired(record, currentTime)) {
        records.delete(key);
        continue;
      }
      serializedRecords[key] = [
        record.attempts,
        record.nextAllowedAt,
        record.exhaustedUntil,
        record.updatedAt || currentTime,
      ];
      recordCount += 1;
    }

    try {
      if (recordCount === 0 && globalTimestamps.length === 0) {
        storage.removeItem(storageKey);
        return;
      }
      storage.setItem(
        storageKey,
        JSON.stringify({
          v: STORAGE_VERSION,
          g: globalTimestamps,
          r: serializedRecords,
        }),
      );
    } catch {
      /* Storage write failures (quota/private mode) degrade cleanly to memory. */
    }
  };

  const cooldownForAttempt = (attempt) => {
    const index = Math.min(Math.max(0, attempt - 1), cooldowns.length - 1);
    return cooldowns[index] || 0;
  };

  const getStatus = (url, { hasCustomRetry = false } = {}) => {
    if (!canRetryImageUrl(url, { hasCustomRetry })) {
      return {
        allowed: false,
        reason: "unsupported",
        remainingMs: 0,
        attempts: 0,
        maxRetries,
        inFlight: false,
        nextAttempt: 0,
      };
    }

    ensureHydrated();
    const currentTime = now();
    pruneGlobalTimestamps(currentTime);
    const key = storageId(url);
    const record = normalizeRecord(key, currentTime);
    const attempts = record?.attempts || 0;

    if (record?.inFlight) {
      return {
        allowed: false,
        reason: "loading",
        remainingMs: 0,
        attempts,
        maxRetries,
        inFlight: true,
        nextAttempt: attempts,
      };
    }

    if (!isOnline()) {
      return {
        allowed: false,
        reason: "offline",
        remainingMs: 0,
        attempts,
        maxRetries,
        inFlight: false,
        nextAttempt: attempts + 1,
      };
    }

    if (record && record.exhaustedUntil > currentTime) {
      return {
        allowed: false,
        reason: "exhausted",
        remainingMs: record.exhaustedUntil - currentTime,
        attempts,
        maxRetries,
        inFlight: false,
        nextAttempt: attempts,
      };
    }

    if (record && record.nextAllowedAt > currentTime) {
      return {
        allowed: false,
        reason: "cooldown",
        remainingMs: record.nextAllowedAt - currentTime,
        attempts,
        maxRetries,
        inFlight: false,
        nextAttempt: attempts + 1,
      };
    }

    let globalRemaining = 0;
    if (globalTimestamps.length) {
      const spacingRemaining =
        globalTimestamps.at(-1) + globalMinIntervalMs - currentTime;
      if (spacingRemaining > globalRemaining) {
        globalRemaining = spacingRemaining;
      }
      if (globalTimestamps.length >= globalMaxRetries) {
        const windowRemaining =
          globalTimestamps[0] + globalWindowMs - currentTime;
        if (windowRemaining > globalRemaining) {
          globalRemaining = windowRemaining;
        }
      }
    }

    if (globalRemaining > 0) {
      return {
        allowed: false,
        reason: "rate-limited",
        remainingMs: globalRemaining,
        attempts,
        maxRetries,
        inFlight: false,
        nextAttempt: attempts + 1,
      };
    }

    return {
      allowed: true,
      reason: "ready",
      remainingMs: 0,
      attempts,
      maxRetries,
      inFlight: false,
      nextAttempt: attempts + 1,
    };
  };

  const beginRetry = (url, { hasCustomRetry = false } = {}) => {
    ensureHydrated();
    const status = getStatus(url, { hasCustomRetry });
    if (!status.allowed) {
      return { started: false, attempt: status.attempts, status };
    }

    const currentTime = now();
    const key = storageId(url);
    const record = normalizeRecord(key, currentTime) || {
      attempts: 0,
      inFlight: false,
      nextAllowedAt: 0,
      exhaustedUntil: 0,
      updatedAt: currentTime,
    };

    record.attempts += 1;
    record.inFlight = true;
    record.updatedAt = currentTime;

    // Persist floor cooldown immediately on start so F5 mid-request cannot reset backoff.
    const floorWaitMs = cooldownForAttempt(record.attempts);
    if (record.attempts >= maxRetries) {
      record.exhaustedUntil = currentTime + floorWaitMs;
      record.nextAllowedAt = record.exhaustedUntil;
    } else {
      record.exhaustedUntil = 0;
      record.nextAllowedAt = currentTime + floorWaitMs;
    }

    globalTimestamps.push(currentTime);
    touchRecord(key, record);
    persistToStorage(currentTime);
    notify();

    return {
      started: true,
      attempt: record.attempts,
      status: getStatus(url, { hasCustomRetry }),
    };
  };

  const recordFailure = (url, { wasManualRetry = false } = {}) => {
    ensureHydrated();
    const key = storageId(url);
    const record = records.get(key);
    if (!record) return;

    const currentTime = now();
    const settledManualRetry = record.inFlight || wasManualRetry;
    record.inFlight = false;
    record.updatedAt = currentTime;

    if (settledManualRetry && record.attempts > 0) {
      const waitMs = cooldownForAttempt(record.attempts);
      if (record.attempts >= maxRetries) {
        record.exhaustedUntil = currentTime + waitMs;
        record.nextAllowedAt = record.exhaustedUntil;
      } else {
        record.nextAllowedAt = currentTime + waitMs;
      }
    }

    touchRecord(key, record);
    persistToStorage(currentTime);
    notify();
  };

  const recordSuccess = (url) => {
    ensureHydrated();
    const key = storageId(url);
    if (records.delete(key)) {
      persistToStorage(now());
      notify();
    }
  };

  const cancelRetry = (url) => {
    ensureHydrated();
    const key = storageId(url);
    const record = records.get(key);
    if (!record?.inFlight) return;
    record.inFlight = false;
    persistToStorage(now());
    notify();
  };

  const notifyNetworkChange = () => {
    notify();
  };

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const clear = () => {
    records.clear();
    globalTimestamps = [];
    hydrated = true;
    if (storage && storageKey) {
      try {
        storage.removeItem(storageKey);
      } catch {
        /* Ignore storage cleanup failures. */
      }
    }
    notify();
  };

  return {
    getStatus,
    beginRetry,
    recordFailure,
    recordSuccess,
    cancelRetry,
    syncFromStorage,
    notifyNetworkChange,
    subscribe,
    clear,
  };
}

export const imageRetryController = createImageRetryController({
  storageKey: IMAGE_RETRY_STORAGE_KEY,
});
