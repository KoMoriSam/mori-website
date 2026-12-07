import {
  normalizeBio,
  normalizeLocation,
  normalizeNickname,
  normalizeWebsite,
} from "../../shared/users.js";
import { normalizeGithubImageUrl } from "../lib/http.js";
import { base64url, hash } from "./crypto.js";
import { exchange as exchangeGithub, githubClient } from "./github.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MSA_PERSONAL_TENANT_ID = "9188040d-6c67-4c5b-b112-36a304b66dad";
const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";
const APPLE_JWKS_TTL_MS = 3600_000;

let appleJwksCache = { fetchedAt: 0, keys: [] };

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function fromBase64Url(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}

function decodeJwtSection(part) {
  return JSON.parse(decoder.decode(fromBase64Url(part)));
}

function decodeJwtPayload(jwt) {
  if (typeof jwt !== "string") return null;
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    return decodeJwtSection(parts[1]);
  } catch {
    return null;
  }
}

async function fetchJsonStrict(url, options = {}) {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    ...options,
  });
  if (response.status >= 300 && response.status < 400) {
    throw Object.assign(new Error("Unexpected OAuth upstream redirect"), { status: 502 });
  }
  const data = await response.json();
  return { ok: response.ok, status: response.status, data };
}

async function fetchTextStrict(url, options = {}) {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    ...options,
  });
  if (response.status >= 300 && response.status < 400) {
    throw Object.assign(new Error("Unexpected OAuth upstream redirect"), { status: 502 });
  }
  const text = await response.text();
  return { ok: response.ok, status: response.status, text };
}

export function normalizeOAuthAvatarUrl(value, provider) {
  if (typeof value !== "string" || !value.trim() || value.length > 512) return "";
  if (provider === "github") return normalizeGithubImageUrl(value.trim());

  let candidate = value.trim();
  if ((provider === "qq" || provider === "wechat") && candidate.startsWith("http://")) {
    candidate = `https://${candidate.slice("http://".length)}`;
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) {
    return "";
  }

  const host = url.hostname.toLowerCase();
  if (provider === "google" && /^[a-z0-9-]+\.googleusercontent\.com$/.test(host)) {
    return url.href;
  }
  if (provider === "discord" && host === "cdn.discordapp.com") {
    return url.href;
  }
  if ((provider === "qq" || provider === "wechat") && /^(?:[a-z0-9-]+\.)?qlogo\.cn$/.test(host)) {
    return url.href;
  }
  return "";
}

export function normalizeProviderProfileSnapshot(provider, raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const snapshot = {};
  if (typeof source.nickname === "string" && source.nickname.trim()) {
    const nickname = normalizeNickname(source.nickname.trim().slice(0, 40));
    if (nickname.ok && nickname.value) snapshot.nickname = nickname.value;
  }
  if (typeof source.bio === "string" && source.bio.trim()) {
    const bio = normalizeBio(source.bio.trim().slice(0, 300));
    if (bio.ok && bio.value) snapshot.bio = bio.value;
  }
  if (typeof source.website === "string" && source.website.trim()) {
    const trimmed = source.website.trim();
    const candidate = !/^https?:\/\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
    const website = normalizeWebsite(candidate);
    if (website.ok && website.value) snapshot.website = website.value;
  }
  if (typeof source.location === "string" && source.location.trim()) {
    const location = normalizeLocation(source.location.trim().slice(0, 80));
    if (location.ok && location.value) snapshot.location = location.value;
  }
  if (typeof source.avatarUrl === "string" && source.avatarUrl.trim()) {
    const avatarUrl = normalizeOAuthAvatarUrl(source.avatarUrl, provider);
    if (avatarUrl) snapshot.avatarUrl = avatarUrl;
  }
  return snapshot;
}

function formatRegionLocation(parts) {
  const cleaned = [];
  for (const part of parts) {
    if (typeof part !== "string") continue;
    const trimmed = part.trim();
    if (trimmed && !cleaned.includes(trimmed)) cleaned.push(trimmed);
  }
  return cleaned.join(" ");
}

function parseQqPayload(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  const jsonp = /^callback\(\s*(\{[\s\S]*\})\s*\)\s*;?$/.exec(text);
  if (jsonp) {
    try {
      return JSON.parse(jsonp[1]);
    } catch {
      return null;
    }
  }
  const params = new URLSearchParams(text);
  if (params.has("access_token") || params.has("error") || params.has("openid")) {
    return Object.fromEntries(params.entries());
  }
  return null;
}

function pemToDerBytes(pem) {
  const body = pem
    .replaceAll("\\n", "\n")
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
}

async function createAppleClientSecret(env) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64url(
    encoder.encode(JSON.stringify({ alg: "ES256", kid: env.APPLE_KEY_ID.trim(), typ: "JWT" })),
  );
  const payload = base64url(
    encoder.encode(
      JSON.stringify({
        iss: env.APPLE_TEAM_ID.trim(),
        iat: nowSec,
        exp: nowSec + 300,
        aud: APPLE_ISSUER,
        sub: env.APPLE_CLIENT_ID.trim(),
      }),
    ),
  );
  const unsigned = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDerBytes(env.APPLE_PRIVATE_KEY),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(unsigned),
  );
  return `${unsigned}.${base64url(signature)}`;
}

async function loadAppleJwk(kid, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && appleJwksCache.keys.length && now - appleJwksCache.fetchedAt < APPLE_JWKS_TTL_MS) {
    const cached = appleJwksCache.keys.find((item) => item.kid === kid);
    if (cached) return cached;
  }
  const { ok, data } = await fetchJsonStrict(APPLE_JWKS_URL, {
    headers: { Accept: "application/json" },
  });
  if (!ok || !Array.isArray(data?.keys)) {
    throw new Error("Failed to fetch Apple JWKS");
  }
  appleJwksCache = { fetchedAt: now, keys: data.keys };
  return data.keys.find((item) => item.kid === kid) || null;
}

async function verifyAppleIdToken(idToken, { clientId, expectedNonce }) {
  if (typeof idToken !== "string") throw new Error("Missing Apple id_token");
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed Apple id_token");
  const header = decodeJwtSection(parts[0]);
  const payload = decodeJwtSection(parts[1]);
  if (header?.alg !== "RS256" || typeof header?.kid !== "string" || !header.kid) {
    throw new Error("Unsupported Apple id_token header");
  }
  const jwk = (await loadAppleJwk(header.kid, false)) || (await loadAppleJwk(header.kid, true));
  if (!jwk) throw new Error("Unknown Apple JWKS key");
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    fromBase64Url(parts[2]),
    encoder.encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) throw new Error("Invalid Apple id_token signature");

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== APPLE_ISSUER || payload.aud !== clientId) {
    throw new Error("Apple id_token audience/issuer mismatch");
  }
  if (!Number.isFinite(payload.exp) || payload.exp + 60 <= nowSec) {
    throw new Error("Apple id_token expired");
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    throw new Error("Apple id_token nonce mismatch");
  }
  if (typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 255) {
    throw new Error("Invalid Apple subject");
  }
  return payload;
}

function parseAppleFormUserName(rawUser) {
  if (typeof rawUser !== "string" || !rawUser.trim() || rawUser.length > 4096) return "";
  try {
    const parsed = JSON.parse(rawUser);
    const first = typeof parsed?.name?.firstName === "string" ? parsed.name.firstName.trim() : "";
    const last = typeof parsed?.name?.lastName === "string" ? parsed.name.lastName.trim() : "";
    if (!first && !last) return "";
    const combined = /[\u3400-\u9fff]/.test(`${first}${last}`)
      ? `${last}${first}`
      : [first, last].filter(Boolean).join(" ");
    return combined.slice(0, 160);
  } catch {
    return "";
  }
}

function microsoftTenant(env) {
  const raw = typeof env.MICROSOFT_TENANT_ID === "string" ? env.MICROSOFT_TENANT_ID.trim() : "";
  return raw && /^[a-z0-9.-]{1,128}$/i.test(raw) ? raw : "common";
}

function withStageError(stage, error) {
  const wrapped = error instanceof Error ? error : new Error(String(error));
  wrapped.stage = wrapped.stage || stage;
  return wrapped;
}

const ADAPTERS = {
  github: {
    isConfigured: (env) => nonEmpty(env.GITHUB_CLIENT_ID) && nonEmpty(env.GITHUB_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state, codeChallenge, mode, switchAccount, loginHint }) {
      const authorize = new URL("https://github.com/login/oauth/authorize");
      const params = new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        redirect_uri: redirectUri,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      if ((mode === "reauthorize" && !switchAccount) || (mode === "link" && loginHint)) {
        if (loginHint) params.set("login", loginHint);
      } else {
        params.set("prompt", "select_account");
      }
      authorize.search = params;
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri, verifier }) {
      const access = await exchangeGithub(env, {
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      try {
        const { data: user } = await githubClient(access.access_token).rest("/user");
        if (!Number.isSafeInteger(user.id) || !user.login) {
          throw withStageError("profile", new Error("Invalid GitHub user payload"));
        }
        const avatarUrl = normalizeOAuthAvatarUrl(user.avatar_url, "github");
        if (!avatarUrl) {
          throw withStageError("profile", new Error("Invalid GitHub avatar URL"));
        }
        const email = typeof user.email === "string" && user.email.trim() ? user.email.trim() : null;
        return {
          identityId: String(user.id),
          login: String(user.login).trim().slice(0, 120),
          name: String(user.name || user.login).trim().slice(0, 160),
          email,
          avatarUrl,
          profileSnapshot: normalizeProviderProfileSnapshot("github", {
            nickname: user.name || "",
            bio: user.bio || "",
            website: user.blog || "",
            location: user.location || "",
            avatarUrl,
          }),
          credentials: access,
        };
      } catch (error) {
        throw withStageError("profile", error);
      }
    },
  },

  google: {
    isConfigured: (env) => nonEmpty(env.GOOGLE_CLIENT_ID) && nonEmpty(env.GOOGLE_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state, codeChallenge }) {
      const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorize.search = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      });
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri, verifier }) {
      const tokenRes = await fetchJsonStrict("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          code_verifier: verifier,
        }),
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      if (!tokenRes.ok || !tokenRes.data?.access_token) {
        throw withStageError("exchange", new Error("Google token exchange failed"));
      }
      const userRes = await fetchJsonStrict("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokenRes.data.access_token}`, Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const info = userRes.data;
      const identityId = typeof info?.sub === "string" ? info.sub.trim() : "";
      if (!userRes.ok || !identityId) {
        throw withStageError("profile", new Error("Invalid Google userinfo payload"));
      }
      const rawEmail = typeof info.email === "string" ? info.email.trim() : "";
      const fallbackName = rawEmail ? rawEmail.split("@")[0] : "Google User";
      const avatarUrl = normalizeOAuthAvatarUrl(info.picture, "google");
      const displayName = String(info.name || info.given_name || "").trim();
      return {
        identityId,
        login: String(rawEmail || info.name || `google_${identityId.slice(0, 8)}`).trim().slice(0, 120),
        name: String(displayName || fallbackName).trim().slice(0, 160),
        email: rawEmail || null,
        avatarUrl,
        profileSnapshot: normalizeProviderProfileSnapshot("google", {
          nickname: displayName,
          avatarUrl,
        }),
        credentials: null,
      };
    },
  },

  discord: {
    isConfigured: (env) => nonEmpty(env.DISCORD_CLIENT_ID) && nonEmpty(env.DISCORD_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state, codeChallenge, mode, switchAccount }) {
      const authorize = new URL("https://discord.com/oauth2/authorize");
      const params = new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "identify email",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      });
      if (mode === "link" || switchAccount) params.set("prompt", "consent");
      authorize.search = params;
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri, verifier }) {
      const tokenRes = await fetchJsonStrict("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: env.DISCORD_CLIENT_ID,
          client_secret: env.DISCORD_CLIENT_SECRET,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      if (!tokenRes.ok || !tokenRes.data?.access_token) {
        throw withStageError("exchange", new Error("Discord token exchange failed"));
      }
      const userRes = await fetchJsonStrict("https://discord.com/api/v10/users/@me", {
        headers: { Authorization: `Bearer ${tokenRes.data.access_token}`, Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const user = userRes.data;
      const identityId = typeof user?.id === "string" ? user.id.trim() : "";
      const username = typeof user?.username === "string" ? user.username.trim() : "";
      if (!userRes.ok || !/^\d+$/.test(identityId) || !username) {
        throw withStageError("profile", new Error("Invalid Discord user payload"));
      }
      const login = user.discriminator && user.discriminator !== "0"
        ? `${username}#${user.discriminator}`
        : username;
      const rawEmail = typeof user.email === "string" ? user.email.trim() : "";
      let avatarUrl = "";
      if (typeof user.avatar === "string" && /^(?:a_)?[a-f0-9]{1,64}$/i.test(user.avatar)) {
        const ext = user.avatar.startsWith("a_") ? "gif" : "png";
        avatarUrl = normalizeOAuthAvatarUrl(
          `https://cdn.discordapp.com/avatars/${identityId}/${user.avatar}.${ext}?size=256`,
          "discord",
        );
      }
      const displayName = String(user.global_name || username).trim();
      return {
        identityId,
        login: login.slice(0, 120),
        name: displayName.slice(0, 160),
        email: rawEmail || null,
        avatarUrl,
        profileSnapshot: normalizeProviderProfileSnapshot("discord", {
          nickname: displayName,
          avatarUrl,
        }),
        credentials: null,
      };
    },
  },

  apple: {
    isConfigured: (env) =>
      nonEmpty(env.APPLE_CLIENT_ID) &&
      nonEmpty(env.APPLE_TEAM_ID) &&
      nonEmpty(env.APPLE_KEY_ID) &&
      nonEmpty(env.APPLE_PRIVATE_KEY),
    async buildAuthorizeUrl(env, { redirectUri, state, nonce }) {
      const authorize = new URL("https://appleid.apple.com/auth/authorize");
      authorize.search = new URLSearchParams({
        client_id: env.APPLE_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        response_mode: "form_post",
        scope: "name email",
        state,
        nonce,
      });
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri, verifier, rawUser }) {
      const clientSecret = await createAppleClientSecret(env).catch((error) => {
        throw withStageError("exchange", error);
      });
      const tokenRes = await fetchJsonStrict("https://appleid.apple.com/auth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: env.APPLE_CLIENT_ID,
          client_secret: clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      if (!tokenRes.ok || !tokenRes.data?.id_token) {
        throw withStageError("exchange", new Error("Apple token exchange failed"));
      }
      const claims = await verifyAppleIdToken(tokenRes.data.id_token, {
        clientId: env.APPLE_CLIENT_ID.trim(),
        expectedNonce: await hash(verifier),
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const rawEmail = typeof claims.email === "string" ? claims.email.trim() : "";
      const firstLoginName = parseAppleFormUserName(rawUser);
      const fallbackName = rawEmail ? rawEmail.split("@")[0] : "";
      return {
        identityId: claims.sub.trim(),
        login: String(rawEmail || firstLoginName).trim().slice(0, 120),
        name: String(firstLoginName || fallbackName).trim().slice(0, 160),
        email: rawEmail || null,
        avatarUrl: "",
        profileSnapshot: normalizeProviderProfileSnapshot("apple", {
          nickname: firstLoginName,
        }),
        credentials: null,
      };
    },
  },

  microsoft: {
    isConfigured: (env) => nonEmpty(env.MICROSOFT_CLIENT_ID) && nonEmpty(env.MICROSOFT_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state, codeChallenge, nonce }) {
      const authorize = new URL(
        `https://login.microsoftonline.com/${microsoftTenant(env)}/oauth2/v2.0/authorize`,
      );
      authorize.search = new URLSearchParams({
        client_id: env.MICROSOFT_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        response_mode: "query",
        scope: "openid profile email User.Read",
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      });
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri, verifier }) {
      const tokenRes = await fetchJsonStrict(
        `https://login.microsoftonline.com/${microsoftTenant(env)}/oauth2/v2.0/token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({
            client_id: env.MICROSOFT_CLIENT_ID,
            client_secret: env.MICROSOFT_CLIENT_SECRET,
            code,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
            code_verifier: verifier,
            scope: "openid profile email User.Read",
          }),
        },
      ).catch((error) => {
        throw withStageError("exchange", error);
      });
      if (!tokenRes.ok || !tokenRes.data?.access_token) {
        throw withStageError("exchange", new Error("Microsoft token exchange failed"));
      }

      const idClaims = decodeJwtPayload(tokenRes.data.id_token);
      if (idClaims) {
        const expectedNonce = await hash(verifier);
        const nowSec = Math.floor(Date.now() / 1000);
        if (idClaims.aud && idClaims.aud !== env.MICROSOFT_CLIENT_ID.trim()) {
          throw withStageError("profile", new Error("Microsoft id_token audience mismatch"));
        }
        if (Number.isFinite(idClaims.exp) && idClaims.exp + 60 <= nowSec) {
          throw withStageError("profile", new Error("Microsoft id_token expired"));
        }
        if (idClaims.nonce && idClaims.nonce !== expectedNonce) {
          throw withStageError("profile", new Error("Microsoft id_token nonce mismatch"));
        }
      }

      let graphMe = null;
      try {
        const graphRes = await fetchJsonStrict("https://graph.microsoft.com/v1.0/me", {
          headers: { Authorization: `Bearer ${tokenRes.data.access_token}`, Accept: "application/json" },
        });
        if (graphRes.ok && graphRes.data && typeof graphRes.data === "object") {
          graphMe = graphRes.data;
        }
      } catch {
        // Fall back to verified token endpoint id_token claims if Graph /me is restricted.
      }

      const identityId = String(idClaims?.sub || graphMe?.id || "").trim();
      if (!identityId) {
        throw withStageError("profile", new Error("Invalid Microsoft user payload"));
      }

      const isPersonalAccount = idClaims?.tid === MSA_PERSONAL_TENANT_ID;
      const rawEmail = String(
        idClaims?.email ||
          (isPersonalAccount ? idClaims?.preferred_username || graphMe?.mail || graphMe?.userPrincipalName : graphMe?.mail) ||
          "",
      ).trim();
      const login = String(
        idClaims?.preferred_username ||
          idClaims?.email ||
          graphMe?.mail ||
          graphMe?.userPrincipalName ||
          graphMe?.displayName ||
          `ms_${identityId.slice(0, 8)}`,
      ).trim().slice(0, 120);
      const displayName = String(graphMe?.displayName || idClaims?.name || "").trim();
      const name = String(displayName || login || "Microsoft User")
        .trim()
        .slice(0, 160);
      return {
        identityId,
        login,
        name,
        email: rawEmail || null,
        avatarUrl: "",
        profileSnapshot: normalizeProviderProfileSnapshot("microsoft", {
          nickname: displayName,
          location: graphMe?.officeLocation || "",
        }),
        credentials: null,
      };
    },
  },

  qq: {
    isConfigured: (env) => nonEmpty(env.QQ_CLIENT_ID) && nonEmpty(env.QQ_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state }) {
      const authorize = new URL("https://graph.qq.com/oauth2.0/authorize");
      authorize.search = new URLSearchParams({
        response_type: "code",
        client_id: env.QQ_CLIENT_ID,
        redirect_uri: redirectUri,
        state,
        scope: "get_user_info",
      });
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code, redirectUri }) {
      const tokenUrl = new URL("https://graph.qq.com/oauth2.0/token");
      tokenUrl.search = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: env.QQ_CLIENT_ID,
        client_secret: env.QQ_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri,
        fmt: "json",
      });
      const tokenRes = await fetchTextStrict(tokenUrl.href, {
        headers: { Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      const tokenData = parseQqPayload(tokenRes.text);
      if (!tokenRes.ok || !tokenData?.access_token || tokenData.error) {
        throw withStageError("exchange", new Error("QQ token exchange failed"));
      }

      const useUnionId = env.QQ_USE_UNIONID === "1";
      const meUrl = new URL("https://graph.qq.com/oauth2.0/me");
      const meParams = new URLSearchParams({
        access_token: tokenData.access_token,
        fmt: "json",
      });
      if (useUnionId) meParams.set("unionid", "1");
      meUrl.search = meParams;
      const meRes = await fetchTextStrict(meUrl.href, {
        headers: { Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const meData = parseQqPayload(meRes.text);
      const openid = typeof meData?.openid === "string" ? meData.openid.trim() : "";
      if (!meRes.ok || !openid || meData.error) {
        throw withStageError("profile", new Error("QQ openid fetch failed"));
      }
      const identityId = (useUnionId && typeof meData.unionid === "string" && meData.unionid.trim()) || openid;

      const infoUrl = new URL("https://graph.qq.com/user/get_user_info");
      infoUrl.search = new URLSearchParams({
        access_token: tokenData.access_token,
        oauth_consumer_key: env.QQ_CLIENT_ID,
        openid,
      });
      const infoRes = await fetchJsonStrict(infoUrl.href, {
        headers: { Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const info = infoRes.data;
      if (!infoRes.ok || Number(info?.ret) !== 0) {
        throw withStageError("profile", new Error("QQ user info fetch failed"));
      }
      const nickname = typeof info.nickname === "string" ? info.nickname.trim() : "";
      const rawAvatar =
        [info.figureurl_qq_2, info.figureurl_qq, info.figureurl_qq_1, info.figureurl_2, info.figureurl_1].find(
          (item) => typeof item === "string" && item.trim(),
        ) || "";
      const avatarUrl = normalizeOAuthAvatarUrl(rawAvatar, "qq");
      const location = formatRegionLocation([info.province, info.city]);
      return {
        identityId,
        login: (nickname || `qq_${identityId.slice(0, 8)}`).slice(0, 120),
        name: (nickname || "QQ 用户").slice(0, 160),
        email: null,
        avatarUrl,
        profileSnapshot: normalizeProviderProfileSnapshot("qq", {
          nickname,
          location,
          avatarUrl,
        }),
        credentials: null,
      };
    },
  },

  wechat: {
    isConfigured: (env) => nonEmpty(env.WECHAT_CLIENT_ID) && nonEmpty(env.WECHAT_CLIENT_SECRET),
    async buildAuthorizeUrl(env, { redirectUri, state }) {
      const authorize = new URL("https://open.weixin.qq.com/connect/qrconnect");
      authorize.search = new URLSearchParams({
        appid: env.WECHAT_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "snsapi_login",
        state,
      });
      authorize.hash = "wechat_redirect";
      return authorize.href;
    },
    async exchangeAndFetchProfile(env, { code }) {
      const tokenUrl = new URL("https://api.weixin.qq.com/sns/oauth2/access_token");
      tokenUrl.search = new URLSearchParams({
        appid: env.WECHAT_CLIENT_ID,
        secret: env.WECHAT_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
      });
      const tokenRes = await fetchJsonStrict(tokenUrl.href, {
        headers: { Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("exchange", error);
      });
      const tokenData = tokenRes.data;
      if (!tokenRes.ok || tokenData?.errcode || !tokenData?.access_token || !tokenData?.openid) {
        throw withStageError("exchange", new Error("WeChat token exchange failed"));
      }

      const infoUrl = new URL("https://api.weixin.qq.com/sns/userinfo");
      infoUrl.search = new URLSearchParams({
        access_token: tokenData.access_token,
        openid: tokenData.openid,
        lang: "zh_CN",
      });
      const infoRes = await fetchJsonStrict(infoUrl.href, {
        headers: { Accept: "application/json" },
      }).catch((error) => {
        throw withStageError("profile", error);
      });
      const info = infoRes.data;
      if (!infoRes.ok || info?.errcode) {
        throw withStageError("profile", new Error("WeChat userinfo fetch failed"));
      }
      const identityId = String(info.unionid || tokenData.unionid || info.openid || tokenData.openid).trim();
      if (!identityId) {
        throw withStageError("profile", new Error("Missing WeChat identity"));
      }
      const nickname = typeof info.nickname === "string" ? info.nickname.trim() : "";
      const avatarUrl = normalizeOAuthAvatarUrl(info.headimgurl, "wechat");
      const location = formatRegionLocation([info.country, info.province, info.city]);
      return {
        identityId,
        login: (nickname || `wx_${identityId.slice(0, 8)}`).slice(0, 120),
        name: (nickname || "微信用户").slice(0, 160),
        email: null,
        avatarUrl,
        profileSnapshot: normalizeProviderProfileSnapshot("wechat", {
          nickname,
          location,
          avatarUrl,
        }),
        credentials: null,
      };
    },
  },
};

export function getOAuthAdapter(provider) {
  return typeof provider === "string" && Object.hasOwn(ADAPTERS, provider) ? ADAPTERS[provider] : null;
}

export function isProviderConfigured(env, provider) {
  const adapter = getOAuthAdapter(provider);
  if (!adapter) return false;
  if (env?.MORI_ENV === "local" && env?.MORI_LOCAL_MOCK_OAUTH === "1") return true;
  return adapter.isConfigured(env || {});
}

export function resetProviderCachesForTests() {
  appleJwksCache = { fetchedAt: 0, keys: [] };
}
