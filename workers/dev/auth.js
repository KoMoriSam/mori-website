import auth from "../auth/index.js";
import { consumeOpaqueChallenge } from "../auth/challenges.js";
import { hash, randomToken } from "../lib/crypto.js";
import { authUiUrl, COOKIE, json, opaque, readCookie, redirect, returnPath, sessionCookie, siteReturnUrl } from "../lib/auth-http.js";
import { createDisabledNotice, loadDisabledUserMeta } from "../auth/first-party-session.js";
import { createPendingOAuth } from "../auth/oauth-onboarding.js";
import { hashPassword } from "../auth/password.js";
import {
  findSession,
  getMissingRequiredFields,
  issueGrant,
  releaseAllExpiredDisables,
  resolveCenterVault,
  resolveUserRole,
  upsertCenterVault,
} from "../auth/session.js";
import { createUserWithUid, ensureOwnerUid, ensurePrimaryOwnerClaimed } from "../auth/uid.js";
import { findAuthProvider } from "../../shared/auth-providers.js";
import { DEFAULT_USER_ROLES, STORED_USER_ROLES, hasCapability } from "../../shared/roles.js";
import { OWNER_UID, resolveDisplayName } from "../../shared/users.js";

export { SiteAuth, CommentAuth, AdminAuth } from "../auth/index.js";

const PRESET_ACCOUNTS = [
  { fixture: "admin", name: "Local admin", role: "owner", github: true },
  { fixture: "staff", name: "Local staff", role: "admin", github: true },
  { fixture: "reader", name: "Local reader", role: "member", github: true },
  { fixture: "site", name: "Local site user", role: "member", github: false },
  { fixture: "restricted", name: "Local restricted", role: "user", github: true },
];
const FIXED_ACCOUNTS = new Set([...PRESET_ACCOUNTS.map((item) => item.fixture), "expired", "revoked"]);
const CUSTOM_FIXTURE_RE = /^guest-[a-z0-9]{1,12}$/;
const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function randomSlug(length = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (value) => SLUG_ALPHABET[value % SLUG_ALPHABET.length]).join("");
}

async function readDefaultRole(db) {
  const setting = await db.prepare("SELECT value FROM auth_settings WHERE key = 'default_user_role'").first();
  return DEFAULT_USER_ROLES.includes(setting?.value) ? setting.value : "member";
}

function serializeAccount(env, fixture, row, preset) {
  return {
    fixture,
    id: row.id,
    uid: row.uid ?? null,
    login: row.login || null,
    username: row.username || null,
    nickname: row.nickname || null,
    email: row.email || null,
    name: resolveDisplayName(row),
    avatarUrl: row.avatarUrl || "",
    role: resolveUserRole(env, row.providerUserId || null, row.storedRole, row.canReadNovel, row.isOwnerFlag, row.id),
    status: row.status === "disabled" ? "disabled" : "active",
    disabledUntil: row.status === "disabled" ? (row.disabledUntil ?? null) : null,
    preset,
    createdAt: row.createdAt ?? 0,
  };
}

async function listAccounts(env) {
  const db = env.AUTH_DB;
  await ensurePrimaryOwnerClaimed(env);
  await releaseAllExpiredDisables(db);
  const [defaultRole, rowsResult] = await Promise.all([
    readDefaultRole(db),
    db.prepare(`
      SELECT u.id, u.uid, u.name, u.nickname, u.username, u.email, u.avatar_url AS avatarUrl, u.status,
        u.disabled_until AS disabledUntil, u.role AS storedRole,
        u.can_read_novel AS canReadNovel, u.is_owner AS isOwnerFlag, u.created_at AS createdAt,
        i.login, i.provider_user_id AS providerUserId
      FROM users u
      LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE (u.id LIKE 'local-%' OR i.provider_user_id LIKE 'local-%')
        AND u.id NOT IN ('local-expired', 'local-revoked')
      ORDER BY u.created_at DESC, u.id DESC
    `).all(),
  ]);
  const byId = new Map(rowsResult.results.map((row) => [row.id, row]));
  const byGithub = new Map(rowsResult.results.map((row) => [row.providerUserId, row]));
  const presets = PRESET_ACCOUNTS.map((preset) => {
    const id = `local-${preset.fixture}`;
    const row = preset.github ? byGithub.get(id) ?? byId.get(id) : byId.get(id);
    if (row) return serializeAccount(env, preset.fixture, row, true);
    return {
      fixture: preset.fixture,
      id,
      uid: preset.fixture === "admin" ? OWNER_UID : null,
      login: preset.github ? id : null,
      username: preset.github ? null : "local_site",
      nickname: null,
      email: preset.github ? null : "site@localhost.test",
      name: preset.name,
      avatarUrl: "",
      role: preset.role,
      status: "active",
      disabledUntil: null,
      preset: true,
      createdAt: 0,
    };
  });
  const custom = [];
  for (const row of rowsResult.results) {
    const fixture = row.id.slice("local-".length);
    if (!CUSTOM_FIXTURE_RE.test(fixture)) continue;
    custom.push(serializeAccount(env, fixture, row, false));
  }
  return json({ defaultRole, presets, custom });
}

async function createAccount(request, env) {
  if (request.headers.get("Origin") !== env.MORI_SITE_ORIGIN) return json({ error: "INVALID_ORIGIN" }, 403);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "INVALID_BODY" }, 400);
  const rawName = body.name === undefined ? "" : body.name;
  if (typeof rawName !== "string") return json({ error: "INVALID_NAME" }, 400);
  const requestedRole = body.role === undefined || body.role === "" ? "default" : body.role;
  if (requestedRole !== "default" && !STORED_USER_ROLES.includes(requestedRole)) {
    return json({ error: "INVALID_ROLE" }, 400);
  }
  const db = env.AUTH_DB;
  const defaultRole = await readDefaultRole(db);
  const storedRole = requestedRole === "default" ? defaultRole : requestedRole;
  const canReadNovel = hasCapability(storedRole, "novel.read") ? 1 : 0;
  const now = Date.now();
  const customName = rawName.trim().slice(0, 40);

  for (let attempt = 0; attempt < 5; attempt++) {
    const fixture = `guest-${randomSlug(6)}`;
    const id = `local-${fixture}`;
    const name = customName || `Local ${fixture}`;
    const created = await createUserWithUid(env, {
      id,
      name,
      avatarUrl: "",
      role: storedRole,
      canReadNovel,
      provider: "github",
      providerUserId: id,
      login: id,
      now,
    });
    if (created.created) {
      return json({
        account: {
          fixture,
          id,
          uid: created.uid,
          login: id,
          username: null,
          nickname: null,
          name,
          avatarUrl: "",
          role: storedRole,
          status: "active",
          preset: false,
          createdAt: now,
        },
        defaultRole,
      }, 201);
    }
  }
  return json({ error: "CREATE_FAILED" }, 500);
}

async function deleteAccount(request, env, fixture) {
  if (request.headers.get("Origin") !== env.MORI_SITE_ORIGIN) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!CUSTOM_FIXTURE_RE.test(fixture)) return json({ error: "INVALID_ACCOUNT" }, 400);
  const id = `local-${fixture}`;
  const [siteSession, centerVault] = await Promise.all([
    findSession(env, readCookie(request, COOKIE.site), "website"),
    resolveCenterVault(env, request),
  ]);
  if (siteSession?.id === id || centerVault.entries.some((entry) => entry.session.id === id)) {
    return json({ error: "CANNOT_DELETE_CURRENT" }, 409);
  }
  const db = env.AUTH_DB;
  const results = await db.batch([
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM auth_challenges WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM oauth_credentials WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM comment_requests WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM user_sync_state WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM identities WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  if (!results[7].meta?.changes) return json({ error: "NOT_FOUND" }, 404);
  return json({ ok: true });
}

function localProviderMockMeta(provider, suffix) {
  switch (provider) {
    case "google":
      return {
        login: `local-${suffix}@gmail.com`,
        name: "Local Google User",
        email: `google-${suffix}@localhost.test`,
        profileSnapshot: { nickname: "Local Google User" },
      };
    case "discord":
      return {
        login: `local_dc_${suffix}`,
        name: "Local Discord User",
        email: `discord-${suffix}@localhost.test`,
        profileSnapshot: { nickname: "Local Discord User" },
      };
    case "apple":
      return {
        login: `local-${suffix}@privaterelay.appleid.com`,
        name: "Local Apple User",
        email: `apple-${suffix}@privaterelay.appleid.com`,
        profileSnapshot: { nickname: "Local Apple User" },
      };
    case "microsoft":
      return {
        login: `local-${suffix}@outlook.com`,
        name: "Local Microsoft User",
        email: `microsoft-${suffix}@localhost.test`,
        profileSnapshot: { nickname: "Local Microsoft User", location: "Shanghai" },
      };
    case "qq":
      return {
        login: `本地QQ_${suffix}`,
        name: `本地QQ_${suffix}`,
        email: null,
        profileSnapshot: { nickname: `本地QQ_${suffix}`, location: "广东 深圳" },
      };
    case "wechat":
      return {
        login: `本地微信_${suffix}`,
        name: `本地微信_${suffix}`,
        email: null,
        profileSnapshot: { nickname: `本地微信_${suffix}`, location: "中国 上海" },
      };
    default:
      return {
        login: `local-gh-${suffix}`,
        name: `Local ${provider}`,
        email: null,
        profileSnapshot: {
          nickname: `Local ${provider}`,
          bio: "Local GitHub developer profile",
          website: "https://komori.cc",
          location: "Mori Forest",
        },
      };
  }
}

async function handleLocalProviderLink(env, url, provider) {
  const meta = findAuthProvider(provider);
  const target = url.searchParams.get("return");
  if (!meta?.implemented) return redirect(siteReturnUrl(env, target, { auth_error: "link_unavailable" }).href);
  const intentId = url.searchParams.get("intent");
  const intent = await consumeOpaqueChallenge(env, { id: intentId, kind: "oauth_link" });
  if (!intent || intent.metadata.provider !== provider || !intent.userId) {
    return redirect(siteReturnUrl(env, target, { auth_error: "state" }).href);
  }
  const db = env.AUTH_DB;
  const now = Date.now();
  const existing = await db.prepare(
    "SELECT provider_user_id AS providerUserId, login FROM identities WHERE user_id = ? AND provider = ?",
  ).bind(intent.userId, provider).first();
  const suffix = intent.userId.slice(-6).replace(/[^a-z0-9]/gi, "") || randomSlug(4);
  const mock = localProviderMockMeta(provider, suffix);
  const login = existing?.login || mock.login;
  const providerUserId = existing?.providerUserId || `${provider}-${intent.userId}`;
  const statements = [
    db.prepare(`
      INSERT INTO identities (provider, provider_user_id, user_id, login)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, provider) DO UPDATE SET login = excluded.login
    `).bind(provider, providerUserId, intent.userId, login),
  ];
  if (meta.storesCredentials) {
    statements.push(
      db.prepare(`
        INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation)
        VALUES (?, ?, 'local-mock', ?, ?, ?)
        ON CONFLICT (user_id, provider) DO UPDATE SET
          access_expires = excluded.access_expires,
          refresh_expires = excluded.refresh_expires,
          generation = excluded.generation
      `).bind(intent.userId, provider, now + 86400_000, now + 30 * 86400_000, crypto.randomUUID()),
    );
  }
  await db.batch(statements);
  return redirect(siteReturnUrl(env, intent.metadata.returnTo, { auth_linked: provider }).href);
}

async function handleLocalProviderLogin(request, env, url, provider) {
  const meta = findAuthProvider(provider);
  if (!meta?.implemented) return json({ error: "PROVIDER_UNSUPPORTED" }, 400);
  if (provider === "github") {
    return handleLocalFixtureLogin(request, env, url, { allowOnboarding: true });
  }
  const challenge = url.searchParams.get("challenge");
  if (!opaque(challenge)) return json({ error: "INVALID_LOGIN" }, 400);

  const db = env.AUTH_DB;
  const now = Date.now();
  const token = randomToken();
  const family = crypto.randomUUID();
  const providerUserId = `local-${provider}-user`;
  const existing = await db.prepare(
    "SELECT user_id AS userId FROM identities WHERE provider = ? AND provider_user_id = ?",
  ).bind(provider, providerUserId).first();
  const target = returnPath(url.searchParams.get("return"));
  if (!existing) {
    const mock = localProviderMockMeta(provider, "dev");
    const { id: pending, cookie } = await createPendingOAuth(env, {
      provider, identityId: providerUserId, login: mock.login, name: mock.name,
      nickname: mock.profileSnapshot?.nickname || null, email: mock.email, avatarUrl: "",
      profileSnapshot: mock.profileSnapshot, challenge, returnTo: target,
    });
    return redirect(authUiUrl(env, "/complete", { pending, challenge, return: target }), [cookie]);
  }
  const userId = existing.userId;

  const disabled = await loadDisabledUserMeta(env, userId);
  if (disabled && disabled.disabledUntil == null) {
    const noticeId = await createDisabledNotice(env, { userId, ...disabled });
    return redirect(
      authUiUrl(env, "/login", {
        challenge,
        return: target,
        disabled: noticeId,
      }),
    );
  }

  await db.batch([
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now, userId),
    db.prepare(`
      INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
      SELECT ?, id, ?, 'auth', 'local', ?, ? FROM users
      WHERE id = ? AND (status = 'active' OR disabled_until IS NOT NULL)
    `).bind(await hash(token), family, now, now + 3600_000, userId),
  ]);
  const { cookie } = await upsertCenterVault(env, request, token, userId, { maxAge: 3600 });
  const state = await db.prepare(`
    SELECT username FROM users WHERE id = ?
  `).bind(userId).first();
  if (state && getMissingRequiredFields(state).length > 0) {
    return redirect(
      authUiUrl(env, "/complete", { challenge, return: target }),
      [cookie],
    );
  }
  const grant = await issueGrant(env, family, randomToken(), challenge, target);
  return redirect(`${url.origin}/auth/complete?grant=${grant}`, [cookie]);
}

async function handleLocalFixtureLogin(request, env, url, { allowOnboarding = false } = {}) {
  const account = url.searchParams.get("fixture") || "reader";
  const challenge = url.searchParams.get("challenge");
  const isDynamicGuest = CUSTOM_FIXTURE_RE.test(account);
  if ((!FIXED_ACCOUNTS.has(account) && !isDynamicGuest) || !opaque(challenge)) {
    return json({ error: "INVALID_LOGIN" }, 400);
  }
  const target = returnPath(url.searchParams.get("return"));
  const now = Date.now();
  const token = randomToken();
  const family = crypto.randomUUID();
  const fixtureId = `local-${account}`;
  let id = fixtureId;
  const db = env.AUTH_DB;
  const invalid = account === "expired" || account === "revoked";
  const isSiteOnly = account === "site";
  const initialRole = isDynamicGuest
    ? await readDefaultRole(db)
    : account === "staff" ? "admin" : account === "restricted" ? "user" : "member";
  const canReadNovel = hasCapability(initialRole, "novel.read") ? 1 : 0;

  if (isSiteOnly) {
    const existing = await db.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
    if (!existing) {
      await createUserWithUid(env, {
        id,
        name: "Local site user",
        username: "local_site",
        email: "site@localhost.test",
        emailVerifiedAt: now,
        passwordHash: await hashPassword("local-dev-pass", env),
        passwordUpdatedAt: now,
        avatarUrl: "",
        role: initialRole,
        canReadNovel,
        provider: null,
        now,
      });
    }
  } else {
    const devSlug = account.replace(/[^a-z0-9_-]/gi, "_");
    if (allowOnboarding && !invalid) {
      const existing = await db.prepare(
        "SELECT user_id FROM identities WHERE provider = 'github' AND provider_user_id = ?",
      ).bind(fixtureId).first();
      if (!existing) {
        const { id: pending, cookie } = await createPendingOAuth(env, {
          provider: "github", identityId: fixtureId, login: fixtureId, name: `Local ${account}`,
          nickname: `Local ${account}`, email: null, avatarUrl: "",
          role: initialRole, canReadNovel, challenge, returnTo: target,
        });
        return redirect(authUiUrl(env, "/complete", { pending, challenge, return: target }), [cookie]);
      }
    }
    const { userId, created } = await createUserWithUid(env, {
      id,
      name: `Local ${account}`,
      nickname: `Local ${account}`,
      ...(!allowOnboarding && {
        username: `local_${devSlug}`,
        email: `${devSlug}@localhost.test`,
        emailVerifiedAt: now,
        passwordHash: await hashPassword("local-dev-pass", env),
        passwordUpdatedAt: now,
      }),
      avatarUrl: "",
      bio: "Local GitHub developer profile",
      website: "https://komori.cc",
      location: "Mori Forest",
      role: initialRole,
      canReadNovel,
      provider: "github",
      providerUserId: id,
      login: `local-${account}`,
      now,
    });
    id = userId;
    if (!created) await ensureOwnerUid(env, id, fixtureId);
  }

  if (!invalid) {
    const disabled = await loadDisabledUserMeta(env, id);
    if (disabled && disabled.disabledUntil == null) {
      const noticeId = await createDisabledNotice(env, { userId: id, ...disabled });
      return redirect(
        authUiUrl(env, "/login", {
          challenge,
          return: target,
          disabled: noticeId,
        }),
      );
    }
  }

  await db.batch([
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now, id),
    db.prepare(`
      INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at, revoked_at)
      SELECT ?, id, ?, ?, 'local', ?, ?, ? FROM users
      WHERE id = ? AND (status = 'active' OR disabled_until IS NOT NULL)
    `).bind(
      await hash(token),
      family,
      invalid ? "website" : "auth",
      now,
      now + (account === "expired" ? -1 : 3600_000),
      account === "revoked" ? now : null,
      id,
    ),
  ]);
  if (invalid) {
    return redirect(new URL(target, url.origin).href, [
      sessionCookie(COOKIE.flow), sessionCookie(COOKIE.site, token, 3600),
    ]);
  }
  const { cookie } = await upsertCenterVault(env, request, token, id, { maxAge: 3600 });
  if (allowOnboarding && !isSiteOnly) {
    const state = await db.prepare(`
      SELECT username FROM users WHERE id = ?
    `).bind(id).first();
    if (state && getMissingRequiredFields(state).length > 0) {
      return redirect(
        authUiUrl(env, "/complete", { challenge, return: target }),
        [cookie],
      );
    }
  }
  const grant = await issueGrant(env, family, randomToken(), challenge, target);
  return redirect(`${url.origin}/auth/complete?grant=${grant}`, [cookie]);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.MORI_SITE_ORIGIN || url.hostname !== "localhost" || url.protocol !== "http:") {
      return json({}, 404);
    }
    if (request.headers.get("Sec-Fetch-Site") === "cross-site") return json({}, 403);

    if (url.pathname.startsWith("/api/") || url.pathname === "/dev/outbox" || url.pathname === "/logout") {
      return auth.fetch(request, env);
    }

    if (url.pathname === "/accounts") {
      if (request.method === "GET") return listAccounts(env);
      if (request.method === "POST") return createAccount(request, env);
      return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    }
    if (url.pathname.startsWith("/accounts/")) {
      if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
      let fixture;
      try {
        fixture = decodeURIComponent(url.pathname.slice("/accounts/".length));
      } catch {
        return json({ error: "INVALID_ACCOUNT" }, 400);
      }
      return deleteAccount(request, env, fixture);
    }

    if (request.method !== "GET") return json({}, 404);
    const oauthLink = /^\/oauth\/([a-z0-9_-]+)\/link$/.exec(url.pathname);
    if (oauthLink) return handleLocalProviderLink(env, url, oauthLink[1]);
    const oauthStart = /^\/oauth\/([a-z0-9_-]+)\/start$/.exec(url.pathname);
    if (oauthStart) return handleLocalProviderLogin(request, env, url, oauthStart[1]);
    if (url.pathname === "/login/github") {
      return handleLocalFixtureLogin(request, env, url, { allowOnboarding: false });
    }
    return json({}, 404);
  },
};
