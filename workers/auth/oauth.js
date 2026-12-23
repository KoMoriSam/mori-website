import { findAuthProvider, isImplementedProvider } from "../../shared/auth-providers.js";
import { normalizeEmail } from "../../shared/users.js";
import { readBoundedBytes } from "../lib/http.js";
import { consumeOpaqueChallenge, createOpaqueChallenge } from "./challenges.js";
import { hash, randomToken } from "../lib/crypto.js";
import { credentials } from "./github.js";
import { authOrigin, authUiPrefix, authUiUrl, COOKIE, json, opaque, readCookie, redirect, returnPath, sessionCookie, siteOrigin, siteReturnUrl } from "../lib/auth-http.js";
import { createDisabledNotice, loadDisabledUserMeta } from "./first-party-session.js";
import { createPendingOAuth } from "./oauth-onboarding.js";
import { getOAuthAdapter, isProviderConfigured } from "./providers.js";
import {
  findSession,
  getMissingRequiredFields,
  issueGrant,
  resolveCenterVault,
  SESSION_SECONDS,
  upsertCenterVault,
} from "./session.js";
import { createUserWithUid, ensureOwnerUid } from "./uid.js";
import { testCallback, testOrigin } from "../../shared/test-preview.js";

const TRANSACTION_SECONDS = 600;
const LINK_INTENT_TTL_MS = 5 * 60_000;
const MAX_OAUTH_CODE_LENGTH = 4096;
const MAX_FORM_CALLBACK_BYTES = 16_384;
const decoder = new TextDecoder();

function oauthCookieSameSite(provider) {
  return findAuthProvider(provider)?.callbackMethod === "POST" ? "None" : "Lax";
}

function clearOAuthCookie(provider) {
  return sessionCookie(COOKIE.oauth, "", 0, { sameSite: oauthCookieSameSite(provider) });
}

function oauthCallbackUrl(env, provider = "github") {
  if (provider === "github" && env.MORI_GITHUB_CALLBACK_URL) {
    return env.MORI_GITHUB_CALLBACK_URL;
  }
  if (provider === "github" && authOrigin(env) === testOrigin) {
    return `${testOrigin}${testCallback}`;
  }
  return `${authOrigin(env)}${authUiPrefix(env)}/callback/${provider}`;
}

function browserHash(env, browser) {
  return hash(authOrigin(env) === testOrigin ? `${testOrigin}:${browser}` : browser);
}

function grantRedirect(env, grant, cookies = []) {
  return redirect(`${siteOrigin(env)}/auth/complete?grant=${grant}`, cookies);
}

export function loginFailure(env, path, stage, requestId, provider = "github") {
  console.warn(JSON.stringify({ event: "mori_auth_failed", provider, stage, requestId }));
  const target = siteReturnUrl(env, path, { auth_error: stage, auth_request: requestId });
  return redirect(target.href, [clearOAuthCookie(provider)]);
}

function redirectWithSiteParam(env, path, key, value, cookies = []) {
  return redirect(siteReturnUrl(env, path, { [key]: value }).href, cookies);
}

async function readCallbackPayload(request, url, providerMeta) {
  if (providerMeta?.callbackMethod === "POST" && request.method === "POST") {
    const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") return null;
    const raw = await readBoundedBytes(request, MAX_FORM_CALLBACK_BYTES);
    if (raw.error) return null;
    const params = new URLSearchParams(decoder.decode(raw.bytes));
    return {
      state: params.get("state"),
      code: params.get("code"),
      error: params.get("error"),
      rawUser: params.get("user") || "",
    };
  }
  return {
    state: url.searchParams.get("state"),
    code: url.searchParams.get("code"),
    error: url.searchParams.get("error"),
    rawUser: "",
  };
}

export async function createOAuthLinkIntent(env, token, provider, challenge, target) {
  if (!isImplementedProvider(provider) || !opaque(challenge)) {
    return { ok: false, status: 400, error: "INVALID_LINK_REQUEST" };
  }
  if (!isProviderConfigured(env, provider)) {
    return { ok: false, status: 503, error: "PROVIDER_NOT_CONFIGURED" };
  }
  const session = await findSession(env, token, "website", { allowTempDisabled: true });
  if (!session) return { ok: false, status: 401, error: "LOGIN_REQUIRED" };
  if (session.restriction) {
    return { ok: false, status: 403, error: "ACCOUNT_DISABLED", ...session.restriction };
  }
  const intent = await createOpaqueChallenge(env, {
    kind: "oauth_link",
    userId: session.id,
    secret: randomToken(),
    metadata: {
      provider,
      challenge,
      returnTo: returnPath(target),
      loginHint: provider === "github" ? session.login || "" : "",
    },
    ttlMs: LINK_INTENT_TTL_MS,
  });
  return { ok: true, intent: intent.id };
}

export async function startOAuthLogin(request, env, url, provider = "github") {
  if (!isImplementedProvider(provider)) {
    return json({ error: "PROVIDER_UNSUPPORTED" }, 400);
  }
  if (!isProviderConfigured(env, provider)) {
    return json({ error: "PROVIDER_NOT_CONFIGURED" }, 503);
  }
  if (
    env.AUTH_START_LIMIT &&
    !(await env.AUTH_START_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" })).success
  ) {
    return json({ error: "AUTH_RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  const challenge = url.searchParams.get("challenge");
  if (!opaque(challenge)) return json({ error: "INVALID_LOGIN" }, 400);
  const target = returnPath(url.searchParams.get("return"));
  const reauthorize = url.searchParams.get("reauthorize") === "1";
  const switchAccount = url.searchParams.get("switch") === "1";
  const { active: central } = await resolveCenterVault(env, request);
  if (central && !reauthorize && !switchAccount) {
    const missing = getMissingRequiredFields(central);
    if (missing.length && env.ASSETS) {
      return redirect(authUiUrl(env, "/complete", { challenge, return: target }));
    }
    return grantRedirect(env, await issueGrant(env, central.family, randomToken(), challenge, target));
  }

  const adapter = getOAuthAdapter(provider);
  const state = randomToken();
  const verifier = randomToken();
  const browser = randomToken();
  const verifierHash = await hash(verifier);
  const mode = reauthorize ? "reauthorize" : "login";
  await env.AUTH_DB.prepare(`
    INSERT INTO oauth_transactions
      (state_hash, browser_hash, website_challenge, return_to, verifier, audience, provider, mode, link_user_id, expires_at)
    VALUES (?, ?, ?, ?, ?, 'website', ?, ?, NULL, ?)
  `).bind(
    await hash(state),
    await browserHash(env, browser),
    challenge,
    target,
    verifier,
    provider,
    mode,
    Date.now() + TRANSACTION_SECONDS * 1000,
  ).run();

  const authorizeUrl = await adapter.buildAuthorizeUrl(env, {
    redirectUri: oauthCallbackUrl(env, provider),
    state,
    codeChallenge: verifierHash,
    nonce: verifierHash,
    mode,
    switchAccount,
    loginHint: provider === "github" ? central?.login || "" : "",
  });
  return redirect(authorizeUrl, [
    sessionCookie(COOKIE.oauth, browser, TRANSACTION_SECONDS, { sameSite: oauthCookieSameSite(provider) }),
  ]);
}

export async function startOAuthLink(request, env, url, provider = "github") {
  const target = returnPath(url.searchParams.get("return"));
  const fail = (stage) => redirectWithSiteParam(env, target, "auth_error", stage, [clearOAuthCookie(provider)]);
  if (!isImplementedProvider(provider) || !isProviderConfigured(env, provider)) return fail("link_unavailable");
  if (
    env.AUTH_START_LIMIT &&
    !(await env.AUTH_START_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" })).success
  ) return fail("link_rate_limited");

  const intentId = url.searchParams.get("intent");
  const intent = await consumeOpaqueChallenge(env, { id: intentId, kind: "oauth_link" });
  if (!intent || intent.metadata.provider !== provider || !intent.userId) return fail("state");

  const adapter = getOAuthAdapter(provider);
  const state = randomToken();
  const verifier = randomToken();
  const browser = randomToken();
  const verifierHash = await hash(verifier);
  await env.AUTH_DB.prepare(`
    INSERT INTO oauth_transactions
      (state_hash, browser_hash, website_challenge, return_to, verifier, audience, provider, mode, link_user_id, expires_at)
    VALUES (?, ?, ?, ?, ?, 'website', ?, 'link', ?, ?)
  `).bind(
    await hash(state),
    await browserHash(env, browser),
    intent.metadata.challenge,
    returnPath(intent.metadata.returnTo),
    verifier,
    provider,
    intent.userId,
    Date.now() + TRANSACTION_SECONDS * 1000,
  ).run();

  const authorizeUrl = await adapter.buildAuthorizeUrl(env, {
    redirectUri: oauthCallbackUrl(env, provider),
    state,
    codeChallenge: verifierHash,
    nonce: verifierHash,
    mode: "link",
    switchAccount: false,
    loginHint: intent.metadata.loginHint || "",
  });
  return redirect(authorizeUrl, [
    sessionCookie(COOKIE.oauth, browser, TRANSACTION_SECONDS, { sameSite: oauthCookieSameSite(provider) }),
  ]);
}

async function completeLinkTransaction(
  env,
  transaction,
  { provider, identityId, login, access, now },
) {
  const db = env.AUTH_DB;
  const userId = transaction.link_user_id;
  const clearCookie = clearOAuthCookie(provider);
  const existing = await db.prepare(
    "SELECT user_id AS userId FROM identities WHERE provider = ? AND provider_user_id = ?",
  ).bind(provider, identityId).first();
  if (existing && existing.userId !== userId) {
    return redirectWithSiteParam(env, transaction.return_to, "auth_error", "provider_taken", [clearCookie]);
  }

  const targetUser = await db.prepare(
    "SELECT id, status FROM users WHERE id = ?",
  ).bind(userId).first();
  if (!targetUser || targetUser.status !== "active") {
    return redirectWithSiteParam(env, transaction.return_to, "auth_error", "session", [clearCookie]);
  }

  const storedLogin = login || `${provider}_${identityId.slice(0, 8)}`;
  const statements = [
    db.prepare(`
      INSERT INTO identities (provider, provider_user_id, user_id, login)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, provider) DO UPDATE SET
        provider_user_id = excluded.provider_user_id,
        login = CASE WHEN ? != '' THEN excluded.login ELSE identities.login END
    `).bind(provider, identityId, userId, storedLogin, login || ""),
  ];

  if (access && findAuthProvider(provider)?.storesCredentials) {
    const encrypted = await credentials(env, userId, access);
    statements.push(
      db.prepare(`
        INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, provider) DO UPDATE SET
          encrypted = excluded.encrypted,
          access_expires = excluded.access_expires,
          refresh_expires = excluded.refresh_expires,
          generation = excluded.generation,
          refresh_lock_until = 0
      `).bind(userId, provider, ...encrypted),
    );
  }

  await db.batch(statements);
  if (provider === "github") await ensureOwnerUid(env, userId, identityId);
  return redirectWithSiteParam(env, transaction.return_to, "auth_linked", provider, [clearCookie]);
}

export async function completeOAuthCallback(request, env, url, provider = "github", requestId = crypto.randomUUID()) {
  const providerMeta = findAuthProvider(provider);
  if (!providerMeta?.implemented || !isProviderConfigured(env, provider)) {
    return loginFailure(env, "/", "state", requestId, provider);
  }
  const callback = await readCallbackPayload(request, url, providerMeta);
  if (!callback) return loginFailure(env, "/", "state", requestId, provider);
  const { state, code, error: oauthError, rawUser } = callback;
  const browser = readCookie(request, COOKIE.oauth);
  if (!opaque(state) || !browser) return loginFailure(env, "/", "state", requestId, provider);

  const db = env.AUTH_DB;
  const stateHash = await hash(state);
  const transaction = await db.prepare(`
    DELETE FROM oauth_transactions
    WHERE state_hash = ? AND browser_hash = ? AND audience = 'website' AND provider = ? AND expires_at > ?
    RETURNING verifier, website_challenge, return_to, provider, mode, link_user_id
  `).bind(stateHash, await browserHash(env, browser), provider, Date.now()).first();
  if (!transaction) return loginFailure(env, "/", "state", requestId, provider);

  const fail = (stage) => loginFailure(env, transaction.return_to, stage, requestId, provider);
  if (
    oauthError === "access_denied" ||
    oauthError === "user_cancelled_authorize" ||
    (provider === "wechat" && !code && !oauthError)
  ) {
    return fail("denied");
  }
  if (!code || code.length > MAX_OAUTH_CODE_LENGTH || oauthError) return fail("exchange");

  let stage = "exchange";
  try {
    const adapter = getOAuthAdapter(provider);
    const profile = await adapter.exchangeAndFetchProfile(env, {
      code,
      redirectUri: oauthCallbackUrl(env, provider),
      verifier: transaction.verifier,
      rawUser,
    });
    const now = Date.now();
    const {
      identityId,
      login,
      name,
      email,
      avatarUrl,
      profileSnapshot,
      credentials: access,
    } = profile;

    if (transaction.mode === "link") {
      stage = "database";
      return await completeLinkTransaction(env, transaction, {
        provider,
        identityId,
        login,
        access,
        now,
      });
    }

    stage = "database";
    const existingIdentity = await db.prepare(
      "SELECT user_id AS userId FROM identities WHERE provider = ? AND provider_user_id = ?",
    ).bind(provider, identityId).first();

    const initialLogin = login || `${provider}_${identityId.slice(0, 8)}`;
    const initialName = name || initialLogin;
    if (!existingIdentity && env.ASSETS) {
      const testReader = provider === "github" && env.MORI_ENV === "test"
        ? (env.MORI_TEST_READER_IDS || "").split(",").includes(identityId)
        : null;
      const { id: pending, cookie } = await createPendingOAuth(env, {
        provider, identityId, login: initialLogin, name: initialName,
        nickname: profileSnapshot?.nickname || null,
        email: normalizeEmail(email).value || null, avatarUrl, profileSnapshot,
        access: providerMeta.storesCredentials ? access : null,
        challenge: transaction.website_challenge, returnTo: transaction.return_to,
        ...(testReader !== null && { role: testReader ? "member" : "user", canReadNovel: Number(testReader) }),
      });
      return redirect(authUiUrl(env, "/complete", {
        pending, challenge: transaction.website_challenge, return: transaction.return_to,
      }), [cookie, clearOAuthCookie(provider)]);
    }

    const { userId: id, created } = existingIdentity ?? await createUserWithUid(env, {
      id: crypto.randomUUID(),
      name: initialName,
      nickname: profileSnapshot?.nickname || null,
      avatarUrl,
      bio: profileSnapshot?.bio || "",
      website: profileSnapshot?.website || "",
      location: profileSnapshot?.location || "",
      provider,
      providerUserId: identityId,
      login: initialLogin,
      now,
    });
    if (existingIdentity) {
      const disabled = await loadDisabledUserMeta(env, id);
      if (disabled && disabled.disabledUntil == null) {
        if (env.ASSETS) {
          const noticeId = await createDisabledNotice(env, { userId: id, ...disabled });
          return redirect(
            authUiUrl(env, "/login", {
              ...(opaque(transaction.website_challenge) && { challenge: transaction.website_challenge }),
              return: transaction.return_to,
              disabled: noticeId,
            }),
            [clearOAuthCookie(provider)],
          );
        }
        return fail("disabled");
      }
    }
    if (provider === "github" && !created) await ensureOwnerUid(env, id, identityId);
    if (provider === "github" && env.MORI_ENV === "test") {
      const allowed = (env.MORI_TEST_READER_IDS || "").split(",").includes(identityId);
      await db.prepare("UPDATE users SET role = ?, can_read_novel = ? WHERE id = ? AND role != 'admin'")
        .bind(allowed ? "member" : "user", Number(allowed), id).run();
    }

    stage = "session";
    const token = randomToken();
    const family = crypto.randomUUID();
    const statements = [];

    if (!created) {
      statements.push(
        db.prepare(`
          UPDATE users
          SET name = CASE WHEN name = '' AND ? != '' THEN ? ELSE name END,
              last_login_at = ?,
              updated_at = CASE WHEN updated_at = 0 THEN created_at ELSE updated_at END
          WHERE id = ?
        `).bind(name || "", name || "", now, id),
      );
      if (login) {
        statements.push(
          db.prepare(
            "UPDATE identities SET login = ? WHERE provider = ? AND user_id = ?",
          ).bind(login, provider, id),
        );
      }
    }

    const sessionIdx = statements.length;
    statements.push(
      db.prepare(`
        INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
        SELECT ?, id, ?, 'auth', ?, ?, ? FROM users
        WHERE id = ? AND (status = 'active' OR disabled_until IS NOT NULL)
          AND EXISTS (SELECT 1 FROM identities WHERE user_id = users.id AND provider = ? AND provider_user_id = ?)
        RETURNING hash
      `).bind(
        await hash(token),
        family,
        request.headers.get("User-Agent")?.slice(0, 200) || "",
        now,
        now + SESSION_SECONDS * 1000,
        id, provider, identityId,
      ),
    );

    if (access && providerMeta.storesCredentials) {
      const encrypted = await credentials(env, id, access);
      statements.push(
        db.prepare(`
          INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation)
          SELECT id, ?, ?, ?, ?, ? FROM users
          WHERE id = ? AND (status = 'active' OR disabled_until IS NOT NULL)
            AND EXISTS (SELECT 1 FROM identities WHERE user_id = users.id AND provider = ? AND provider_user_id = ?)
          ON CONFLICT (user_id, provider) DO UPDATE SET encrypted = excluded.encrypted,
            access_expires = excluded.access_expires, refresh_expires = excluded.refresh_expires,
            generation = excluded.generation, refresh_lock_until = 0
        `).bind(provider, ...encrypted, id, provider, identityId),
      );
    }

    const onboardingIdx = statements.length;
    statements.push(
      db.prepare(`
        SELECT username, status, disabled_until AS disabledUntil FROM users WHERE id = ?
      `).bind(id),
    );

    const results = await db.batch(statements);
    const session = results[sessionIdx];
    const onboarding = results[onboardingIdx];
    if (!session.results.length) {
      const disabled = await loadDisabledUserMeta(env, id);
      if (disabled) {
        if (env.ASSETS) {
          const noticeId = await createDisabledNotice(env, { userId: id, ...disabled });
          return redirect(
            authUiUrl(env, "/login", {
              ...(opaque(transaction.website_challenge) && { challenge: transaction.website_challenge }),
              return: transaction.return_to,
              disabled: noticeId,
            }),
            [clearOAuthCookie(provider)],
          );
        }
        return fail("disabled");
      }
      return fail(stage);
    }
    const { cookie: center } = await upsertCenterVault(env, request, token, id);

    const stateRow = onboarding.results[0];
    const missing = stateRow ? getMissingRequiredFields(stateRow) : [];
    const needsOnboarding = Boolean(env.ASSETS && transaction.mode !== "reauthorize" && missing.length);
    const cookies = [center, clearOAuthCookie(provider)];
    if (needsOnboarding) {
      return redirect(
        authUiUrl(env, "/complete", {
          challenge: transaction.website_challenge,
          return: transaction.return_to,
        }),
        cookies,
      );
    }

    const grant = await issueGrant(env, family, stateHash, transaction.website_challenge, transaction.return_to);
    return grantRedirect(env, grant, cookies);
  } catch (error) {
    const failedStage = error?.stage || stage;
    console.error(JSON.stringify({
      event: "mori_auth_complete_failed",
      provider,
      stage: failedStage,
      requestId,
      error: String(error?.message || error),
    }));
    return fail(failedStage);
  }
}
