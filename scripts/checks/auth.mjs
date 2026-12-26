import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  AUTH_PROVIDERS,
  findAuthProvider,
} from "../../shared/auth-providers.js";
import {
  PASSWORD_MAX_LENGTH,
  evaluatePasswordStrength,
  validatePassword,
} from "../../shared/password.js";
import {
  isAuthGuardedPath,
  resolveSafeReturnPath,
} from "../../shared/auth-routes.js";
import { accountSecurityNotices } from "../../src/features/account/utils/security-notices.js";
import {
  buildAccountDisabledMailHref,
  buildBugReportMailHref,
  buildCopyrightMailHref,
  buildMailtoHref,
  buildModuleMaintenanceMailHref,
  buildNovelAccessMailHref,
  buildSecurityPrivacyMailHref,
  buildSiteContactMailHref,
  buildSiteFeedbackMailHref,
} from "../../src/core/utils/contact-mail.js";
import { formatRemainingDuration } from "../../src/core/utils/format-duration.js";
import {
  DISABLED_DURATION_MAX_MS,
  DISABLED_DURATION_MIN_MS,
  normalizeDisabledUntil,
  parseStoredProfileMeta,
  validateProfilePatch,
} from "../../shared/users.js";
import { discussionScopes } from "../../shared/discussions.js";
import { getEmailDeliveryStatus } from "../../workers/auth/email.js";
import { COOKIE, redirect } from "../../workers/lib/auth-http.js";
import { createPendingOAuth } from "../../workers/auth/oauth-onboarding.js";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "../../workers/auth/password.js";
import {
  isProviderConfigured,
  resetProviderCachesForTests,
} from "../../workers/auth/providers.js";
import { findSession } from "../../workers/auth/session.js";
import { handleComments } from "../../workers/api/comments/comments.js";
import { handleCommentAttachment } from "../../workers/api/comments/attachments.js";
import { handleAnalyticsStats } from "../../workers/api/analytics/analytics.js";
import { useMoriAuth } from "../../src/features/auth/composables/useMoriAuth.js";
import website from "../../workers/website/index.js";
import { database, registerWorkerHooks } from "../lib/check-workers.mjs";

registerWorkerHooks();
const {
  default: auth,
  SiteAuth,
  CommentAuth,
} = await import("../../workers/auth/index.js");
const { default: localAuth } = await import("../../workers/dev/auth.js");
const { handleGames } = await import("../../workers/api/games/gateway.js");

const SITE = "https://komori.cc";
const AUTH = "https://auth.komori.cc";

const MIGRATIONS = [
  "migrations/auth/0001_auth.sql",
  "migrations/auth/0002_admin_features.sql",
  "migrations/auth/0003_user_roles.sql",
  "migrations/auth/0004_user_profiles_and_uid.sql",
  "migrations/auth/0005_account_self_service.sql",
  "migrations/auth/0006_first_party_auth.sql",
  "migrations/auth/0007_user_disabled_metadata.sql",
  "migrations/auth/0008_user_disabled_until.sql",
  "migrations/auth/0009_user_sync_state.sql",
];

async function createAuthEnv(extra = {}) {
  const db = database();
  for (const file of MIGRATIONS) {
    db.sqlite.exec(await readFile(file, "utf8"));
  }
  const secret = Buffer.alloc(32, 11).toString("base64");
  const env = {
    AUTH_DB: db,
    MORI_SITE_ORIGIN: SITE,
    MORI_AUTH_ORIGIN: AUTH,
    MORI_ENV: "local",
    GITHUB_CLIENT_ID: "test-gh-id",
    GITHUB_CLIENT_SECRET: "test-gh-secret",
    TOKEN_ENCRYPTION_KEY: secret,
    ASSETS: {
      async fetch() {
        return new Response(
          "<!doctype html><html><body>auth-ui</body></html>",
          {
            headers: { "Content-Type": "text/html; charset=utf-8" },
          },
        );
      },
    },
    ...extra,
  };
  env.MORI_AUTH = new SiteAuth(null, env);
  env.MORI_COMMENT_AUTH = new CommentAuth(null, env);
  return { db, env };
}

function getCookie(response, name) {
  const header = response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`));
  return header ? header.split(";")[0] : null;
}

function cookieValue(pair) {
  return pair ? pair.slice(pair.indexOf("=") + 1) : "";
}

async function startAuthFlow(env, returnTo = "/account") {
  const res = await website.fetch(
    new Request(
      `${SITE}/auth/login?${new URLSearchParams({ return: returnTo })}`,
    ),
    env,
  );
  assert.equal(res.status, 303);
  const flowCookie = getCookie(res, COOKIE.flow);
  const location = new URL(res.headers.get("Location"));
  return {
    flowCookie,
    challenge: location.searchParams.get("challenge"),
    returnTo: location.searchParams.get("return"),
    location,
  };
}

function authJson(path, body, cookie = "") {
  return new Request(`${AUTH}${path}`, {
    method: "POST",
    headers: {
      Origin: AUTH,
      "Content-Type": "application/json",
      ...(cookie && { Cookie: cookie }),
    },
    body: JSON.stringify(body),
  });
}

function pendingRequest(callback, action, body = {}, extraCookie = "") {
  const { pendingId, cookie } = pendingFlow(callback);
  return authJson(
    `/api/pending-oauth/${action}`,
    { pendingId, ...body },
    [cookie, extraCookie].filter(Boolean).join("; "),
  );
}

function pendingFlow(callback) {
  const url = new URL(callback.headers.get("Location"));
  const pendingId = url.searchParams.get("pending");
  const cookie = getCookie(callback, COOKIE.pending);
  assert.ok(pendingId && cookie, url.href);
  return { pendingId, cookie };
}

async function stageProvider(env, flow, provider, identityId) {
  const { id, cookie } = await createPendingOAuth(env, {
    provider,
    identityId,
    login: identityId,
    name: identityId,
    avatarUrl: "",
    email: null,
    challenge: flow.challenge,
    returnTo: flow.returnTo,
  });
  return redirect(`${AUTH}/complete?pending=${id}`, [cookie]);
}

async function pendingBootstrap(env, callback) {
  const { pendingId, cookie } = pendingFlow(callback);
  return auth
    .fetch(
      new Request(`${AUTH}/api/bootstrap?pending=${pendingId}`, {
        headers: { Cookie: cookie },
      }),
      env,
    )
    .then((response) => response.json());
}

async function assertBindingGrant(response, env, flow, provider) {
  const { redirectTo } = await response.json();
  const redeemed = await website.fetch(
    new Request(redirectTo, {
      headers: { Cookie: flow.flowCookie },
    }),
    env,
  );
  const destination = new URL(redeemed.headers.get("Location"));
  const expected = new URL(flow.returnTo, SITE);
  expected.searchParams.set("auth_linked", provider);
  assert.equal(destination.href, expected.href);
  assert.ok(getCookie(redeemed, COOKIE.site));
}

function mockEmailDelivery() {
  const codes = new Map();
  return {
    codes,
    bindings: {
      MORI_EMAIL_FROM: "noreply@komori.cc",
      EMAIL: {
        async send({ to, text }) {
          codes.set(to, /\b(\d{6})\b/.exec(text)?.[1]);
        },
      },
    },
  };
}

async function verifyPendingAddress(env, callback, email, codes) {
  const send = await auth.fetch(
    pendingRequest(callback, "email/send", { email }),
    env,
  );
  assert.equal(send.status, 202, await send.clone().text());
  const code = codes.get(email);
  assert.match(code, /^\d{6}$/);
  const verify = await auth.fetch(
    pendingRequest(callback, "email/verify", { email, code }),
    env,
  );
  assert.equal(verify.status, 200, await verify.clone().text());
  assert.equal((await verify.json()).verifiedEmail, email);
  return { emailChoice: "verified", email };
}

async function createPendingAccount(env, callback, profile) {
  const response = await auth.fetch(
    pendingRequest(callback, "create", profile),
    env,
  );
  assert.equal(response.status, 200, await response.clone().text());
  return response;
}

async function registerLocalVerified(env, body) {
  const start = await auth.fetch(authJson("/api/register", body), env);
  assert.equal(start.status, 202);
  const { items } = await (
    await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)
  ).json();
  const code = items.find(
    (item) =>
      item.kind === "register" &&
      item.email === body.email.toLowerCase() &&
      !item.used,
  )?.code;
  assert.ok(code);
  const verify = await auth.fetch(
    authJson("/api/register/verify", { email: body.email, code }),
    env,
  );
  assert.equal(verify.status, 201);
  return verify;
}

// Minimal CBOR encoder for P-256 COSE key & attestationObject ("none" fmt) in WebAuthn tests.
function cborUint(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}
function cborNegInt(v) {
  return cborUint(1, -1 - v);
}
function cborBytes(buf) {
  return Buffer.concat([cborUint(2, buf.length), buf]);
}
function cborText(str) {
  const buf = Buffer.from(str, "utf8");
  return Buffer.concat([cborUint(3, buf.length), buf]);
}
function cborMap(entries) {
  return Buffer.concat([cborUint(5, entries.length), ...entries.flat()]);
}

function createVirtualPasskey(rpID = "komori.cc") {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  const credId = Buffer.from("virtual-passkey-cred-id-01");
  const coseKey = cborMap([
    [cborUint(0, 1), cborUint(0, 2)], // kty: EC2
    [cborUint(0, 3), cborNegInt(-7)], // alg: ES256
    [cborNegInt(-1), cborUint(0, 1)], // crv: P-256
    [cborNegInt(-2), cborBytes(x)],
    [cborNegInt(-3), cborBytes(y)],
  ]);
  const rpIdHash = createHash("sha256").update(rpID).digest();
  let counter = 0;

  return {
    id: credId.toString("base64url"),
    register(challenge, origin) {
      const clientDataJSON = Buffer.from(
        JSON.stringify({
          type: "webauthn.create",
          challenge,
          origin,
          crossOrigin: false,
        }),
      );
      const flags = Buffer.from([0x45]); // UP | UV | AT
      const signCount = Buffer.alloc(4);
      const aaguid = Buffer.alloc(16);
      const credIdLen = Buffer.alloc(2);
      credIdLen.writeUInt16BE(credId.length, 0);
      const authData = Buffer.concat([
        rpIdHash,
        flags,
        signCount,
        aaguid,
        credIdLen,
        credId,
        coseKey,
      ]);
      const attestationObject = cborMap([
        [cborText("fmt"), cborText("none")],
        [cborText("attStmt"), cborMap([])],
        [cborText("authData"), cborBytes(authData)],
      ]);
      return {
        id: credId.toString("base64url"),
        rawId: credId.toString("base64url"),
        type: "public-key",
        response: {
          clientDataJSON: clientDataJSON.toString("base64url"),
          attestationObject: attestationObject.toString("base64url"),
          transports: ["internal"],
        },
        clientExtensionResults: {},
      };
    },
    authenticate(challenge, origin) {
      counter += 1;
      const clientDataJSON = Buffer.from(
        JSON.stringify({
          type: "webauthn.get",
          challenge,
          origin,
          crossOrigin: false,
        }),
      );
      const flags = Buffer.from([0x05]); // UP | UV
      const signCount = Buffer.alloc(4);
      signCount.writeUInt32BE(counter, 0);
      const authData = Buffer.concat([rpIdHash, flags, signCount]);
      const clientDataHash = createHash("sha256")
        .update(clientDataJSON)
        .digest();
      const signature = sign(
        "sha256",
        Buffer.concat([authData, clientDataHash]),
        privateKey,
      );
      return {
        id: credId.toString("base64url"),
        rawId: credId.toString("base64url"),
        type: "public-key",
        response: {
          clientDataJSON: clientDataJSON.toString("base64url"),
          authenticatorData: authData.toString("base64url"),
          signature: signature.toString("base64url"),
        },
        clientExtensionResults: {},
      };
    },
  };
}

test("account security notices cover missing methods independently of verified email", () => {
  const base = {
    email: "reader@example.com",
    emailVerifiedAt: 1,
    hasPassword: true,
    authMethodCount: 2,
    emailDeliveryAvailable: true,
  };
  const groups = (overrides, passkeys = [{ id: "device" }], extra = {}) =>
    accountSecurityNotices({
      security: { ...base, ...overrides },
      passkeys,
      identities: [],
      ...extra,
    });
  const keys = (value) =>
    value.flatMap(({ level, messages }) =>
      messages.map(({ key }) => [level, key]),
    );

  assert.deepEqual(groups({}), []);
  assert.deepEqual(keys(groups({ hasPassword: false })), [
    ["info", "missingPassword"],
  ]);
  assert.deepEqual(keys(groups({ authMethodCount: 1 }, [])), [
    ["info", "missingPasskey"],
  ]);
  assert.deepEqual(
    keys(groups({ hasPassword: false, authMethodCount: 1 }, [])),
    [["warning", "onlyThirdPartyMethod"]],
  );
  assert.deepEqual(
    keys(groups({ hasPassword: false, authMethodCount: 0 }, [])),
    [["error", "noSignInMethods"]],
  );
  assert.deepEqual(keys(groups({ emailVerifiedAt: null })), [
    ["warning", "unverifiedLoginEmail"],
  ]);
  assert.deepEqual(
    keys(
      groups(
        { email: null, emailVerifiedAt: null, emailDeliveryAvailable: false },
        undefined,
        { adminEmailRequired: true },
      ),
    ),
    [
      ["error", "verifyEmailForAdmin"],
      ["error", "emailSendingUnavailable"],
    ],
  );
  assert.deepEqual(keys(groups({ pendingEmail: "new@example.com" })), [
    ["info", "pendingEmailVerification"],
  ]);
  assert.deepEqual(
    keys(
      groups({}, undefined, {
        identities: [
          {
            provider: "github",
            linked: true,
            refreshExpires: 1,
            authorized: false,
          },
        ],
      }),
    ),
    [["warning", "expiredProviderAuthorization"]],
  );
});

test("provider registry & scrypt password hashing with pepper", async () => {
  assert.equal(AUTH_PROVIDERS.length, 7);
  assert.equal(findAuthProvider("github")?.implemented, true);
  assert.equal(findAuthProvider("github")?.storesCredentials, true);
  assert.ok(
    findAuthProvider("github")?.brandBg && findAuthProvider("github")?.brandFg,
  );
  for (const id of [
    "google",
    "discord",
    "apple",
    "microsoft",
    "qq",
    "wechat",
  ]) {
    const provider = findAuthProvider(id);
    assert.equal(provider?.implemented, true);
    assert.equal(provider?.storesCredentials, false);
    assert.equal(provider?.callbackMethod, id === "apple" ? "POST" : "GET");
    assert.ok(provider?.brandBg && provider?.brandFg);
  }
  assert.equal(PASSWORD_MAX_LENGTH, 64);
  assert.equal(validatePassword("short").reason, "too_short");
  assert.equal(validatePassword("        ").reason, "whitespace_only");
  assert.equal(validatePassword("a".repeat(65)).reason, "too_long");
  assert.equal(validatePassword("12345678").reason, "too_weak");
  assert.equal(validatePassword("12345678!").reason, "too_weak");
  assert.equal(validatePassword("abcdefgh9").reason, "too_weak");
  assert.equal(validatePassword("Aa123456!").reason, "too_weak");
  assert.equal(validatePassword("qwerty1234!").reason, "too_weak");
  assert.equal(validatePassword("1qaz2wsx!").reason, "too_weak");
  assert.equal(validatePassword("Password123!").reason, "too_weak");
  assert.equal(validatePassword("P@ssw0rd!2026").reason, "too_weak");
  assert.equal(validatePassword("Admin@2026").reason, "too_weak");
  assert.equal(validatePassword("komori2026!").reason, "too_weak");
  assert.equal(validatePassword("11111111a").reason, "too_weak");
  assert.equal(validatePassword("abababab").reason, "too_weak");
  assert.equal(validatePassword("aaaaa123!").reason, "too_weak");
  assert.equal(validatePassword("19980512a").reason, "too_weak");
  assert.equal(validatePassword("83920194").reason, "needs_variety");
  assert.equal(validatePassword("hellowor").reason, "needs_variety");
  assert.equal(evaluatePasswordStrength("83920194").level, "weak");
  assert.equal(
    validatePassword("alice@example.com", { email: "alice@example.com" })
      .reason,
    "too_weak",
  );
  assert.equal(
    evaluatePasswordStrength("alice@example.com", {
      email: "alice@example.com",
    }).level,
    "weak",
  );
  assert.equal(
    validatePassword("ab@example.com", { email: "ab@example.com" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("alice123", { email: "alice@example.com" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("MyAliceSecret#9", { email: "alice@example.com" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("A1ice!2026", { email: "alice@example.com" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("ecila2026!", { email: "alice@example.com" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("K0m0ri!2026", { username: "ko_mori" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("小森2026!#", { nickname: "小森" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("mybrand2026!", { email: "me@mybrand.cc" }).reason,
    "too_weak",
  );
  assert.equal(
    validatePassword("gmail-archive-77", { email: "alice@gmail.com" }).ok,
    true,
  );
  assert.equal(validatePassword("correct-horse-battery").ok, true);
  assert.equal(validatePassword("correct horse battery").ok, true);
  assert.equal(
    evaluatePasswordStrength("correct-horse-battery").level,
    "strong",
  );
  assert.equal(evaluatePasswordStrength("green4tea").level, "fair");

  const envA = { PASSWORD_PEPPER: "pepper-alpha" };
  const envB = { PASSWORD_PEPPER: "pepper-beta" };
  const hashed = await hashPassword("correct-horse-battery", envA);
  assert.ok(hashed.startsWith("scrypt$16384$8$1$"));
  assert.equal(
    await verifyPassword("correct-horse-battery", hashed, envA),
    true,
  );
  assert.equal(await verifyPassword("wrong-password", hashed, envA), false);
  assert.equal(
    await verifyPassword("correct-horse-battery", hashed, envB),
    false,
  );
  assert.equal(await verifyDummyPassword("anything", envA), false);
});

test("first-party register (verify-before-create), pending email change, login, Pre-ATO guard & password reset", async () => {
  const { db, env } = await createAuthEnv();
  try {
    // 0. Register requires a valid username (nickname is optional)
    const missingUsername = await auth.fetch(
      authJson("/api/register", {
        email: "alice@example.com",
        password: "forest-lantern-secret",
      }),
      env,
    );
    assert.equal(missingUsername.status, 400);
    assert.equal((await missingUsername.json()).error, "INVALID_USERNAME");

    // 1. Register Step 1 sends OTP WITHOUT creating user or squatting email
    const regStart = await auth.fetch(
      authJson("/api/register", {
        email: "alice@example.com",
        password: "forest-lantern-secret",
        username: "alice_dev",
      }),
      env,
    );
    assert.equal(regStart.status, 202);
    assert.equal(getCookie(regStart, COOKIE.center), null);
    const startData = await regStart.json();
    assert.equal(startData.verificationRequired, true);
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT id FROM users WHERE lower(email) = 'alice@example.com'",
        )
        .get(),
      undefined,
    );

    // 2. Verify OTP creates verified user & signs in
    const outboxRes = await auth.fetch(new Request(`${AUTH}/dev/outbox`), env);
    const { items } = await outboxRes.json();
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, "register");

    const badOtp = await auth.fetch(
      authJson("/api/register/verify", {
        email: "alice@example.com",
        code: "000000",
      }),
      env,
    );
    assert.equal(badOtp.status, 400);
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT id FROM users WHERE lower(email) = 'alice@example.com'",
        )
        .get(),
      undefined,
    );

    const regRes = await auth.fetch(
      authJson("/api/register/verify", {
        email: "alice@example.com",
        code: items[0].code,
      }),
      env,
    );
    assert.equal(regRes.status, 201);
    const centerCookie = getCookie(regRes, COOKIE.center);
    assert.ok(centerCookie);
    const regData = await regRes.json();
    assert.equal(regData.user.email, "alice@example.com");
    assert.ok(regData.user.emailVerifiedAt);

    // Duplicate email & duplicate username rejected once verified account exists
    const dupRes = await auth.fetch(
      authJson("/api/register", {
        email: "ALICE@example.com",
        username: "other_user",
        password: "maple-river-84",
      }),
      env,
    );
    assert.equal(dupRes.status, 409);
    assert.equal((await dupRes.json()).error, "EMAIL_TAKEN");

    const dupUsername = await auth.fetch(
      authJson("/api/register", {
        email: "other@example.com",
        username: "ALICE_DEV",
        password: "maple-river-84",
      }),
      env,
    );
    assert.equal(dupUsername.status, 409);
    assert.equal((await dupUsername.json()).error, "USERNAME_TAKEN");

    // 3. Complete SSO grant into komori.cc website session
    const flow = await startAuthFlow(env, "/account");
    const loginRes = await auth.fetch(
      authJson("/api/login", {
        identifier: "@alice_dev",
        password: "forest-lantern-secret",
        challenge: flow.challenge,
        returnTo: flow.returnTo,
      }),
      env,
    );
    assert.equal(loginRes.status, 200);
    const { redirectTo } = await loginRes.json();
    assert.match(redirectTo, /^https:\/\/komori\.cc\/auth\/complete\?grant=/);

    const redeemRes = await website.fetch(
      new Request(redirectTo, { headers: { Cookie: flow.flowCookie } }),
      env,
    );
    const siteCookie = getCookie(redeemRes, COOKIE.site);
    assert.ok(siteCookie);

    const sessionRes = await website.fetch(
      new Request(`${SITE}/api/auth/session`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    const sessionBody = await sessionRes.json();
    assert.equal(sessionBody.profile.githubLinked, false);
    assert.equal(sessionBody.profile.hasPassword, true);
    assert.equal(sessionBody.profile.emailVerified, true);
    assert.equal(sessionBody.profile.emailPublic, false);
    assert.equal(sessionBody.profile.needsOnboarding, false);

    // Email change keeps old email untouched until OTP confirmed, supports cancel & confirm
    const changeReq = await website.fetch(
      new Request(`${SITE}/api/account/email/change`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "alice-new@example.com",
          currentPassword: "forest-lantern-secret",
        }),
      }),
      env,
    );
    assert.equal(changeReq.status, 200);
    assert.equal(
      (await changeReq.json()).pendingEmail,
      "alice-new@example.com",
    );

    const acctPending = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, { headers: { Cookie: siteCookie } }),
        env,
      )
    ).json();
    assert.equal(acctPending.user.email, "alice@example.com");
    assert.equal(acctPending.security.pendingEmail, "alice-new@example.com");

    // Cancel pending email change clears it cleanly
    const cancelRes = await website.fetch(
      new Request(`${SITE}/api/account/email/change`, {
        method: "DELETE",
        headers: { Origin: SITE, Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(cancelRes.status, 200);
    const acctCleared = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, { headers: { Cookie: siteCookie } }),
        env,
      )
    ).json();
    assert.equal(acctCleared.security.pendingEmail, null);

    // Re-initiate and confirm email change -> atomically updates verified email
    const changeReq2 = await website.fetch(
      new Request(`${SITE}/api/account/email/change`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "alice2@example.com",
          currentPassword: "forest-lantern-secret",
        }),
      }),
      env,
    );
    assert.equal(changeReq2.status, 200);
    const changeOutbox = (
      await (await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)).json()
    ).items;
    const changeCode = changeOutbox.find(
      (item) => item.kind === "email_change" && !item.used,
    )?.code;
    assert.ok(changeCode);
    const confirmChange = await website.fetch(
      new Request(`${SITE}/api/account/email/verify/confirm`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code: changeCode, target: "pending" }),
      }),
      env,
    );
    assert.equal(confirmChange.status, 200);
    assert.equal((await confirmChange.json()).email, "alice2@example.com");
    // Change back via SQL so rest of Alice test uses alice@example.com
    db.sqlite
      .prepare(
        "UPDATE users SET email = 'alice@example.com', email_verified_at = NULL WHERE lower(email) = 'alice2@example.com'",
      )
      .run();

    // Sending verification for an existing unverified email exposes pendingVerifyExpiresAt until confirmed
    const sendCurrentRes = await website.fetch(
      new Request(`${SITE}/api/account/email/verify/send`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ target: "current" }),
      }),
      env,
    );
    assert.equal(sendCurrentRes.status, 200);
    const sendCurrentPayload = await sendCurrentRes.json();
    assert.ok(sendCurrentPayload.expiresAt);
    const acctPendingVerify = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, { headers: { Cookie: siteCookie } }),
        env,
      )
    ).json();
    assert.equal(
      acctPendingVerify.security.pendingVerifyExpiresAt,
      sendCurrentPayload.expiresAt,
    );
    const verifyOutbox = (
      await (await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)).json()
    ).items;
    const currentCode = verifyOutbox.find(
      (item) => item.kind === "email_verify" && !item.used,
    )?.code;
    assert.ok(currentCode);
    const confirmCurrentRes = await website.fetch(
      new Request(`${SITE}/api/account/email/verify/confirm`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code: currentCode, target: "current" }),
      }),
      env,
    );
    assert.equal(confirmCurrentRes.status, 200);
    const acctVerifiedAgain = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, { headers: { Cookie: siteCookie } }),
        env,
      )
    ).json();
    assert.ok(acctVerifiedAgain.security.emailVerifiedAt);
    assert.equal(acctVerifiedAgain.security.pendingVerifyExpiresAt, null);

    // Clearing an existing username via /api/account/profile is rejected
    const clearUsernameRes = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: "" }),
      }),
      env,
    );
    assert.equal(clearUsernameRes.status, 400);
    assert.equal((await clearUsernameRes.json()).error, "INVALID_USERNAME");

    // Pre-ATO guard: forgot-password NEVER issues reset OTP for an unverified legacy email
    db.sqlite
      .prepare(
        `
      INSERT INTO users (id, uid, name, email, email_verified_at, avatar_url, status, created_at, updated_at, last_login_at)
      VALUES ('legacy-unverified', 999, 'Legacy', 'unverified@example.com', NULL, '', 'active', 1, 1, 1)
    `,
      )
      .run();
    const unverifiedForgot = await auth.fetch(
      authJson("/api/forgot-password", { email: "unverified@example.com" }),
      env,
    );
    assert.equal(unverifiedForgot.status, 200);
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT id FROM auth_challenges WHERE kind = 'password_reset' AND lower(email) = 'unverified@example.com'",
        )
        .get(),
      undefined,
    );

    // Toggle emailPublic via /api/account/profile and verify persistence
    const publicEmailRes = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ profileMeta: { emailPublic: true } }),
      }),
      env,
    );
    assert.equal(publicEmailRes.status, 200);
    const updatedProfile = await publicEmailRes.json();
    assert.equal(updatedProfile.user.emailPublic, true);
    const refreshedSession = await (
      await website.fetch(
        new Request(`${SITE}/api/auth/session`, {
          headers: { Cookie: siteCookie },
        }),
        env,
      )
    ).json();
    assert.equal(refreshedSession.profile.emailPublic, true);

    // Sync analyticsConsent via /api/account/profile and verify session + export + validation
    const invalidAnalyticsRes = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profileMeta: { preferences: { analyticsConsent: "yes" } },
        }),
      }),
      env,
    );
    assert.equal(invalidAnalyticsRes.status, 400);
    assert.equal((await invalidAnalyticsRes.json()).error, "INVALID_PROFILE");

    const analyticsPrefRes = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profileMeta: {
            preferences: {
              theme: "forest",
              analyticsConsent: true,
              adminSidebarCollapsed: true,
              sinhalaIme: {
                unicodeMode: "singlish",
                legacyMode: "wijesekara",
                fuzzy: false,
              },
            },
          },
        }),
      }),
      env,
    );
    assert.equal(analyticsPrefRes.status, 200);
    const analyticsUpdated = await analyticsPrefRes.json();
    assert.equal(analyticsUpdated.user.emailPublic, true);
    assert.equal(
      analyticsUpdated.user.profileMeta.preferences.analyticsConsent,
      true,
    );
    assert.equal(
      analyticsUpdated.user.profileMeta.preferences.adminSidebarCollapsed,
      true,
    );
    assert.deepEqual(analyticsUpdated.user.profileMeta.preferences.sinhalaIme, {
      unicodeMode: "singlish",
      legacyMode: "wijesekara",
      fuzzy: false,
    });

    const sessionAfterAnalytics = await (
      await website.fetch(
        new Request(`${SITE}/api/auth/session`, {
          headers: { Cookie: siteCookie },
        }),
        env,
      )
    ).json();
    assert.equal(
      sessionAfterAnalytics.profile.preferences.analyticsConsent,
      true,
    );
    assert.equal(
      sessionAfterAnalytics.profile.preferences.adminSidebarCollapsed,
      true,
    );
    assert.equal(
      sessionAfterAnalytics.profile.preferences.sinhalaIme.unicodeMode,
      "singlish",
    );

    // Sync reading progress, announcement reads, and encrypted game room credentials/notes via /api/account/sync
    const nowTs = Date.now();
    const roomToken = "a".repeat(64);
    const initialSync = await (
      await website.fetch(
        new Request(`${SITE}/api/account/sync`, {
          headers: { Cookie: siteCookie },
        }),
        env,
      )
    ).json();
    assert.deepEqual(initialSync.reading.novel.readChapters, []);
    assert.deepEqual(initialSync.games.rooms, {});

    const invalidSyncRes = await website.fetch(
      new Request(`${SITE}/api/account/sync`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          games: { rooms: { BAD: { code: "BAD", token: "short" } } },
        }),
      }),
      env,
    );
    assert.equal(invalidSyncRes.status, 400);
    assert.equal((await invalidSyncRes.json()).error, "INVALID_SYNC_STATE");

    const patchSyncRes = await website.fetch(
      new Request(`${SITE}/api/account/sync`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reading: {
            clearedAt: 0,
            novel: {
              chapterUuid: "ch-2",
              page: 3,
              pos: "ch-2-12",
              posUpdatedAt: nowTs,
              readChapters: ["ch-1", "ch-2"],
              chaptersUpdatedAt: nowTs,
            },
            blog: {
              "2026-09-25": { pos: "sec-1", updatedAt: nowTs },
            },
          },
          announcements: {
            clearedAt: 0,
            readRevisions: {
              "notice-1": { rev: 2, at: nowTs },
            },
          },
          games: {
            rooms: {
              ABCD2345: {
                code: "ABCD2345",
                gameType: "avalon",
                token: roomToken,
                playerId: "p1",
                updatedAt: nowTs,
              },
            },
            lastRooms: {
              avalon: { code: "ABCD2345", updatedAt: nowTs },
            },
            avalonNotes: {
              "ABCD2345:p1": {
                round: 1,
                marks: { p2: "merlin" },
                updatedAt: nowTs,
              },
            },
          },
        }),
      }),
      env,
    );
    assert.equal(patchSyncRes.status, 200);
    const patchedSync = await patchSyncRes.json();
    assert.deepEqual(patchedSync.reading.novel.readChapters, ["ch-1", "ch-2"]);
    assert.equal(patchedSync.games.rooms.ABCD2345.token, roomToken);

    // Verify game room tokens are encrypted at rest in D1 when TOKEN_ENCRYPTION_KEY is set
    const syncDbRow = db.sqlite
      .prepare("SELECT games_json FROM user_sync_state")
      .get();
    assert.ok(syncDbRow.games_json.startsWith("enc:"));
    assert.ok(!syncDbRow.games_json.includes(roomToken));

    // Verify merge from a second device unions readChapters, keeps higher announcement rev, and respects room tombstones
    const mergeSyncRes = await website.fetch(
      new Request(`${SITE}/api/account/sync`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reading: {
            clearedAt: 0,
            novel: {
              chapterUuid: "ch-1",
              page: 1,
              pos: "ch-1-1",
              posUpdatedAt: nowTs - 10_000,
              readChapters: ["ch-3"],
              chaptersUpdatedAt: nowTs + 1000,
            },
            blog: {
              "2026-10-01": { pos: "sec-2", updatedAt: nowTs + 1000 },
            },
          },
          announcements: {
            clearedAt: 0,
            readRevisions: {
              "notice-1": { rev: 1, at: nowTs - 1000 },
              "notice-2": { rev: 3, at: nowTs + 1000 },
            },
          },
          games: {
            rooms: {
              ABCD2345: {
                code: "ABCD2345",
                deleted: true,
                updatedAt: nowTs + 2000,
              },
            },
            lastRooms: {},
            avalonNotes: {},
          },
        }),
      }),
      env,
    );
    assert.equal(mergeSyncRes.status, 200);
    const mergedSync = await mergeSyncRes.json();
    assert.equal(mergedSync.reading.novel.chapterUuid, "ch-2");
    assert.deepEqual(mergedSync.reading.novel.readChapters.sort(), [
      "ch-1",
      "ch-2",
      "ch-3",
    ]);
    assert.equal(mergedSync.reading.blog["2026-09-25"].pos, "sec-1");
    assert.equal(mergedSync.reading.blog["2026-10-01"].pos, "sec-2");
    assert.equal(mergedSync.announcements.readRevisions["notice-1"].rev, 2);
    assert.equal(mergedSync.announcements.readRevisions["notice-2"].rev, 3);
    assert.equal(mergedSync.games.rooms.ABCD2345.deleted, true);
    assert.equal(mergedSync.games.lastRooms.avalon.code, "");
    assert.equal(mergedSync.games.avalonNotes["ABCD2345:p1"], undefined);

    const exportedAccount = await (
      await website.fetch(
        new Request(`${SITE}/api/account/export`, {
          headers: { Cookie: siteCookie },
        }),
        env,
      )
    ).json();
    assert.equal(
      exportedAccount.account.profileMeta.preferences.analyticsConsent,
      true,
    );
    assert.deepEqual(exportedAccount.syncState.reading.novel.readChapters.sort(), [
      "ch-1",
      "ch-2",
      "ch-3",
    ]);
    assert.equal(
      exportedAccount.syncState.announcements.readRevisions["notice-2"].rev,
      3,
    );
    assert.equal(exportedAccount.syncState.games, undefined);

    assert.equal(
      validateProfilePatch({
        profileMeta: { preferences: { analyticsConsent: false } },
      }).fields.profileMeta.preferences.analyticsConsent,
      false,
    );
    assert.equal(
      parseStoredProfileMeta(
        JSON.stringify({ preferences: { theme: "forest" } }),
      ).preferences.analyticsConsent,
      undefined,
    );

    // Unknown identifier returns uniform 401 INVALID_CREDENTIALS
    const unknownRes = await auth.fetch(
      authJson("/api/login", {
        identifier: "nobody@example.com",
        password: "some-password",
      }),
      env,
    );
    assert.equal(unknownRes.status, 401);
    assert.equal((await unknownRes.json()).error, "INVALID_CREDENTIALS");

    // 4. Forgot password returns uniform 200 for unknown email, resets, revokes old sessions & auto-signs in
    const ghostForgot = await auth.fetch(
      authJson("/api/forgot-password", { email: "ghost@example.com" }),
      env,
    );
    assert.equal(ghostForgot.status, 200);

    const aliceForgot = await auth.fetch(
      authJson("/api/forgot-password", { email: "alice@example.com" }),
      env,
    );
    assert.equal(aliceForgot.status, 200);
    const resetItems = (
      await (await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)).json()
    ).items;
    const resetCode = resetItems.find(
      (item) => item.kind === "password_reset" && !item.used,
    )?.code;
    assert.ok(resetCode);

    db.sqlite
      .prepare(
        "UPDATE users SET email = 'alice-changed@example.com' WHERE email = 'alice@example.com'",
      )
      .run();
    const staleReset = await auth.fetch(
      authJson("/api/reset-password", {
        email: "alice@example.com",
        code: resetCode,
        password: "mossy-bridge-73",
      }),
      env,
    );
    assert.equal(staleReset.status, 400);
    assert.equal((await staleReset.json()).error, "OTP_INVALID");
    db.sqlite
      .prepare(
        "UPDATE users SET email = 'alice@example.com' WHERE email = 'alice-changed@example.com'",
      )
      .run();
    await auth.fetch(
      authJson("/api/forgot-password", { email: "alice@example.com" }),
      env,
    );
    const freshItems = (
      await (await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)).json()
    ).items;
    const freshCode = freshItems.find(
      (item) => item.kind === "password_reset" && !item.used,
    )?.code;
    assert.ok(freshCode);

    const resetFlow = await startAuthFlow(env, "/blog/post-1#comments");
    db.sqlite
      .prepare(
        "UPDATE users SET nickname = 'Stargazer' WHERE email = 'alice@example.com'",
      )
      .run();
    const leakyReset = await auth.fetch(
      authJson("/api/reset-password", {
        email: "alice@example.com",
        code: freshCode,
        password: "Stargazer#2026!",
        challenge: resetFlow.challenge,
        returnTo: resetFlow.returnTo,
      }),
      env,
    );
    assert.equal(leakyReset.status, 400);
    assert.deepEqual(await leakyReset.json(), {
      error: "INVALID_PASSWORD",
      reason: "too_weak",
    });

    const resetRes = await auth.fetch(
      authJson("/api/reset-password", {
        email: "alice@example.com",
        code: freshCode,
        password: "mossy-bridge-73",
        challenge: resetFlow.challenge,
        returnTo: resetFlow.returnTo,
      }),
      env,
    );
    assert.equal(resetRes.status, 200);
    assert.ok(getCookie(resetRes, COOKIE.center));
    const resetData = await resetRes.json();
    assert.match(
      resetData.redirectTo,
      /^https:\/\/komori\.cc\/auth\/complete\?grant=/,
    );
    const postResetRedeem = await website.fetch(
      new Request(resetData.redirectTo, {
        headers: { Cookie: resetFlow.flowCookie },
      }),
      env,
    );
    assert.equal(postResetRedeem.status, 303);
    assert.equal(
      postResetRedeem.headers.get("Location"),
      `${SITE}/blog/post-1#comments`,
    );

    // Existing website session must now be revoked!
    assert.equal(await findSession(env, cookieValue(siteCookie)), null);

    // Old password rejected, new password works; missing challenge falls back via /auth/login?return=...
    const oldLogin = await auth.fetch(
      authJson("/api/login", {
        identifier: "alice@example.com",
        password: "forest-lantern-secret",
      }),
      env,
    );
    assert.equal(oldLogin.status, 401);
    const newLogin = await auth.fetch(
      authJson("/api/login", {
        identifier: "alice@example.com",
        password: "mossy-bridge-73",
        returnTo: "/blog/post-2",
      }),
      env,
    );
    assert.equal(newLogin.status, 200);
    const newLoginData = await newLogin.json();
    assert.equal(
      newLoginData.redirectTo,
      `${SITE}/auth/login?return=%2Fblog%2Fpost-2`,
    );
  } finally {
    db.sqlite.close();
  }
});

test("WebAuthn passkey registration, cross-origin login, rename, and last-method guard", async () => {
  const { db, env } = await createAuthEnv();
  try {
    const reg = await registerLocalVerified(env, {
      username: "passkey_user",
      email: "pk@example.com",
      password: "amber-meadow-42",
    });
    const centerCookie = getCookie(reg, COOKIE.center);
    const flow = await startAuthFlow(env, "/account/security");
    const cont = await auth.fetch(
      authJson(
        "/api/session/continue",
        { challenge: flow.challenge, returnTo: flow.returnTo },
        centerCookie,
      ),
      env,
    );
    const { redirectTo } = await cont.json();
    const siteRes = await website.fetch(
      new Request(redirectTo, { headers: { Cookie: flow.flowCookie } }),
      env,
    );
    const siteCookie = getCookie(siteRes, COOKIE.site);

    // Register a passkey from komori.cc (/account/security)
    const optRes = await website.fetch(
      new Request(`${SITE}/api/account/passkeys/register/options`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
    );
    assert.equal(optRes.status, 200);
    const { challengeId, options } = await optRes.json();
    assert.equal(options.rp.id, "komori.cc");

    const vpk = createVirtualPasskey("komori.cc");
    const attestation = vpk.register(options.challenge, SITE);
    const verRes = await website.fetch(
      new Request(`${SITE}/api/account/passkeys/register/verify`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          challengeId,
          response: attestation,
          name: "Work Laptop",
        }),
      }),
      env,
    );
    assert.equal(verRes.status, 201);
    const { passkey } = await verRes.json();
    assert.equal(passkey.name, "Work Laptop");

    // Authenticate with that exact passkey on auth.komori.cc (cross-subdomain rpID: komori.cc!)
    const loginFlow = await startAuthFlow(env, "/");
    const authOptRes = await auth.fetch(
      authJson("/api/passkeys/login/options", {}),
      env,
    );
    assert.equal(authOptRes.status, 200);
    const authOpt = await authOptRes.json();
    const assertion = vpk.authenticate(authOpt.options.challenge, AUTH);
    const authVerRes = await auth.fetch(
      authJson("/api/passkeys/login/verify", {
        challengeId: authOpt.challengeId,
        response: assertion,
        challenge: loginFlow.challenge,
        returnTo: loginFlow.returnTo,
      }),
      env,
    );
    assert.equal(authVerRes.status, 200);
    assert.match(
      (await authVerRes.json()).redirectTo,
      /^https:\/\/komori\.cc\/auth\/complete\?grant=/,
    );

    // Rename passkey
    const renameRes = await website.fetch(
      new Request(
        `${SITE}/api/account/passkeys/${encodeURIComponent(passkey.id)}`,
        {
          method: "PATCH",
          headers: {
            Origin: SITE,
            Cookie: siteCookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: "Home MacBook" }),
        },
      ),
      env,
    );
    assert.equal(renameRes.status, 200);

    // Remove password hash to simulate passkey-only user -> deleting last passkey must be blocked (409 LAST_AUTH_METHOD)
    db.sqlite.exec("UPDATE users SET password_hash = NULL");
    const blockedDel = await website.fetch(
      new Request(
        `${SITE}/api/account/passkeys/${encodeURIComponent(passkey.id)}`,
        {
          method: "DELETE",
          headers: { Origin: SITE, Cookie: siteCookie },
        },
      ),
      env,
    );
    assert.equal(blockedDel.status, 409);
    assert.equal((await blockedDel.json()).error, "LAST_AUTH_METHOD");

    const pending = await stageProvider(env, loginFlow, "qq", "passkey-qq");
    const passkeyLogin = await auth.fetch(
      pendingRequest(pending, "bind-passkey/options"),
      env,
    );
    const binding = await passkeyLogin.json();
    assert.equal(binding.options.userVerification, "required");
    const bindBody = {
      challengeId: binding.challengeId,
      response: vpk.authenticate(binding.options.challenge, AUTH),
    };
    const other = await stageProvider(env, loginFlow, "qq", "different-qq");
    const mismatched = await auth.fetch(
      pendingRequest(other, "bind-passkey/verify", bindBody),
      env,
    );
    assert.equal((await mismatched.json()).error, "PASSKEY_CHALLENGE_EXPIRED");
    const response = await auth.fetch(
      pendingRequest(pending, "bind-passkey/verify", bindBody),
      env,
    );
    assert.equal(response.status, 200, await response.clone().text());
    await assertBindingGrant(response, env, loginFlow, "qq");
    const user = db.sqlite
      .prepare(
        "SELECT id, email_verified_at FROM users WHERE username = 'passkey_user'",
      )
      .get();
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT user_id FROM identities WHERE provider_user_id = 'passkey-qq'",
        )
        .get().user_id,
      user.id,
    );

    const unlink = () =>
      website.fetch(
        new Request(`${SITE}/api/account/identities/qq`, {
          method: "DELETE",
          headers: { Origin: SITE, Cookie: siteCookie },
        }),
        env,
      );
    db.sqlite
      .prepare("UPDATE users SET email_verified_at = NULL WHERE id = ?")
      .run(user.id);
    const needsEmail = await unlink();
    assert.equal(needsEmail.status, 409);
    assert.equal(
      (await needsEmail.json()).error,
      "UNLINK_LAST_IDENTITY_REQUIRES_EMAIL",
    );
    db.sqlite
      .prepare("UPDATE users SET email_verified_at = ? WHERE id = ?")
      .run(user.email_verified_at, user.id);
    assert.equal((await unlink()).status, 200);
  } finally {
    db.sqlite.close();
  }
});

test("GitHub linking, ATO collision guard, legacy onboarding, owner preservation & comment 409 GITHUB_NOT_LINKED", async () => {
  const { db, env } = await createAuthEnv({
    MORI_ENV: "production",
    MORI_ADMIN_GITHUB_IDS: "777",
  });
  const { bindings, codes } = mockEmailDelivery();
  const mailEnv = { ...env, ...bindings };
  const originalFetch = globalThis.fetch;
  let mockGhUser = {
    id: 777,
    login: "KoMoriSam",
    name: "Mori Owner",
    bio: "Forest keeper",
    blog: "komori.cc",
    location: "Mori Forest",
    email: "owner@example.com",
    avatar_url: "https://avatars.githubusercontent.com/u/777",
  };
  globalThis.fetch = async (url) => {
    if (String(url).startsWith("https://github.com/login/oauth/access_token")) {
      return Response.json({
        access_token: "gh-acc",
        expires_in: 300,
        refresh_token: "gh-ref",
        refresh_token_expires_in: 10000,
      });
    }
    if (String(url) === "https://api.github.com/user")
      return Response.json(mockGhUser);
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    // First-time GitHub authorization reserves neither a user nor a UID.
    const uidFloor = db.sqlite
      .prepare("SELECT value FROM auth_settings WHERE key = 'next_auto_uid'")
      .get().value;
    const flow1 = await startAuthFlow(env, "/admin");
    const ghStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/github/start?${new URLSearchParams({ challenge: flow1.challenge, return: flow1.returnTo })}`,
      ),
      env,
    );
    const oauthCookie = getCookie(ghStart, COOKIE.oauth);
    const ghState = new URL(ghStart.headers.get("Location")).searchParams.get(
      "state",
    );
    const ghCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/github?${new URLSearchParams({ state: ghState, code: "ok" })}`,
        {
          headers: { Cookie: oauthCookie },
        },
      ),
      env,
    );
    assert.equal(ghCb.status, 303);
    assert.match(
      ghCb.headers.get("Location"),
      /^https:\/\/auth\.komori\.cc\/complete\?/,
    );
    assert.equal(
      db.sqlite.prepare("SELECT count(*) AS n FROM users").get().n,
      0,
    );
    assert.equal(
      db.sqlite
        .prepare("SELECT value FROM auth_settings WHERE key = 'next_auto_uid'")
        .get().value,
      uidFloor,
    );
    assert.equal(getCookie(ghCb, COOKIE.center), null);
    assert.match(
      ghCb.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(COOKIE.pending)),
      /Max-Age=1800; Secure; HttpOnly; SameSite=Lax/,
    );
    const staged = db.sqlite
      .prepare(
        "SELECT metadata FROM auth_challenges WHERE kind = 'oauth_pending'",
      )
      .get();
    assert.doesNotMatch(staged.metadata, /gh-acc|gh-ref/);
    const ownerBoot = await pendingBootstrap(env, ghCb);
    assert.equal(ownerBoot.session, null);
    assert.equal(ownerBoot.pendingOAuth.nickname, "Mori Owner");
    assert.equal(ownerBoot.pendingOAuth.suggestedUsername, "KoMoriSam");
    assert.equal(ownerBoot.pendingOAuth.email, "owner@example.com");
    assert.equal(ownerBoot.pendingOAuth.verifiedEmail, null);
    const { pendingId } = pendingFlow(ghCb);
    const forged = await auth.fetch(
      authJson(
        "/api/pending-oauth/create",
        {
          pendingId,
          username: "intruder",
          emailChoice: "skip",
        },
        `${COOKIE.pending}=${"x".repeat(43)}`,
      ),
      env,
    );
    assert.equal(forged.status, 410);
    const badTech = await auth.fetch(
      pendingRequest(ghCb, "create", {
        username: "constructor",
        emailChoice: "skip",
      }),
      env,
    );
    assert.equal(badTech.status, 400);

    for (const emailChoice of ["provider", "verified"]) {
      const blocked = await auth.fetch(
        pendingRequest(ghCb, "create", {
          username: "KoMoriSam",
          emailChoice,
          email: ownerBoot.pendingOAuth.email,
        }),
        env,
      );
      assert.equal(blocked.status, 400);
      assert.equal((await blocked.json()).error, "EMAIL_VERIFICATION_REQUIRED");
    }
    const verifiedOwnerEmail = await verifyPendingAddress(
      mailEnv,
      ghCb,
      ownerBoot.pendingOAuth.email,
      codes,
    );
    const completeOwner = await createPendingAccount(env, ghCb, {
      username: "KoMoriSam",
      nickname: ownerBoot.pendingOAuth.nickname,
      ...verifiedOwnerEmail,
      password: "cedar-lantern-88",
    });
    assert.equal(
      (
        await auth.fetch(
          pendingRequest(ghCb, "create", {
            username: "replayed",
            emailChoice: "skip",
          }),
          env,
        )
      ).status,
      410,
    );
    const ownerImported = db.sqlite
      .prepare("SELECT uid, nickname, bio, website, location FROM users")
      .get();
    assert.deepEqual(
      { ...ownerImported },
      {
        uid: 1,
        nickname: "Mori Owner",
        bio: "Forest keeper",
        website: "https://komori.cc/",
        location: "Mori Forest",
      },
    );
    const ownerComplete = (await completeOwner.json()).redirectTo;
    const ownerSiteRes = await website.fetch(
      new Request(ownerComplete, { headers: { Cookie: flow1.flowCookie } }),
      env,
    );
    const ownerSiteCookie = getCookie(ownerSiteRes, COOKIE.site);

    // Partially migrated user (e.g. missing username) is detected by /api/auth/session, /auth/complete-profile & /api/login
    const ownerIdRow = db.sqlite
      .prepare("SELECT id FROM users WHERE lower(username) = 'komorisam'")
      .get();
    db.sqlite
      .prepare("UPDATE users SET username = NULL WHERE id = ?")
      .run(ownerIdRow.id);
    const partialSession = await (
      await website.fetch(
        new Request(`${SITE}/api/auth/session`, {
          headers: { Cookie: ownerSiteCookie },
        }),
        env,
      )
    ).json();
    assert.deepEqual(partialSession.profile.missingRequiredFields, [
      "username",
    ]);
    assert.equal(partialSession.profile.needsOnboarding, true);
    assert.equal(partialSession.profile.canCompleteOnboarding, true);

    const completeRouteRes = await website.fetch(
      new Request(`${SITE}/auth/complete-profile?return=%2Fadmin`),
      env,
    );
    assert.equal(completeRouteRes.status, 303);
    assert.ok(getCookie(completeRouteRes, COOKIE.flow));
    assert.match(
      completeRouteRes.headers.get("Location"),
      /^https:\/\/auth\.komori\.cc\/complete\?challenge=.*return=%2Fadmin/,
    );

    const loginNeedsComplete = await auth.fetch(
      authJson("/api/login", {
        identifier: "owner@example.com",
        password: "cedar-lantern-88",
        challenge: new URL(
          completeRouteRes.headers.get("Location"),
        ).searchParams.get("challenge"),
        returnTo: "/admin",
      }),
      env,
    );
    assert.equal(loginNeedsComplete.status, 200);
    const loginNeedsData = await loginNeedsComplete.json();
    assert.equal(loginNeedsData.needsComplete, true);
    assert.match(
      loginNeedsData.redirectTo,
      /^https:\/\/auth\.komori\.cc\/complete\?/,
    );

    // Completing ONLY the missing username (without re-sending password) succeeds & restores KoMoriSam
    const finishPartial = await auth.fetch(
      authJson(
        "/api/complete",
        { username: "KoMoriSam", issueGrant: false },
        getCookie(loginNeedsComplete, COOKIE.center),
      ),
      env,
    );
    assert.equal(finishPartial.status, 200);

    // Owner cannot unlink sole GitHub identity when password is absent
    db.sqlite
      .prepare("UPDATE users SET password_hash = NULL WHERE id = ?")
      .run(ownerIdRow.id);
    const blockedUnlink = await website.fetch(
      new Request(`${SITE}/api/account/identities/github`, {
        method: "DELETE",
        headers: { Origin: SITE, Cookie: ownerSiteCookie },
      }),
      env,
    );
    assert.equal(blockedUnlink.status, 409);
    assert.equal((await blockedUnlink.json()).error, "LAST_AUTH_METHOD");

    // Restore password, switch to "admin" and back to "KoMoriSam" without cooldown, then unlink GitHub
    const ownerCenter2 = getCookie(loginNeedsComplete, COOKIE.center);
    const setPwAgain = await auth.fetch(
      authJson(
        "/api/complete",
        {
          email: "owner@example.com",
          password: "cedar-lantern-88",
          issueGrant: false,
        },
        ownerCenter2,
      ),
      env,
    );
    assert.equal(setPwAgain.status, 200);
    const ownerRename = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: ownerSiteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: "admin" }),
      }),
      env,
    );
    assert.equal(ownerRename.status, 200);
    const ownerRenameBack = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: ownerSiteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: "KoMoriSam" }),
      }),
      env,
    );
    assert.equal(ownerRenameBack.status, 200);
    assert.equal(
      (await ownerRenameBack.json()).user.usernameNextChangeAt,
      null,
    );

    const unlinkOk = await website.fetch(
      new Request(`${SITE}/api/account/identities/github`, {
        method: "DELETE",
        headers: { Origin: SITE, Cookie: ownerSiteCookie },
      }),
      env,
    );
    assert.equal(unlinkOk.status, 200);
    const ownerSession = await findSession(env, cookieValue(ownerSiteCookie));
    assert.equal(ownerSession.isOwner, true);
    assert.equal(ownerSession.role, "owner");

    // 2. Without email delivery configured, email registration & changing to unverified email are rejected
    const unconfiguredReg = await auth.fetch(
      authJson("/api/register", {
        username: "bob_site",
        email: "bob@example.com",
        password: "harbor-breeze-51",
      }),
      env,
    );
    assert.equal(unconfiguredReg.status, 503);
    assert.equal(
      (await unconfiguredReg.json()).error,
      "EMAIL_DELIVERY_UNAVAILABLE",
    );

    // Passwordless user cannot bypass email verification via /api/account/profile or /api/account/password
    db.sqlite
      .prepare(
        "UPDATE users SET password_hash = NULL, email = NULL, email_verified_at = NULL WHERE id = ?",
      )
      .run(ownerSession.id);
    const bypassProfile = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: ownerSiteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: "hijack@example.com" }),
      }),
      env,
    );
    assert.equal(bypassProfile.status, 400);
    assert.equal(
      (await bypassProfile.json()).error,
      "EMAIL_CHANGE_REQUIRES_SECURITY",
    );
    const bypassPassword = await website.fetch(
      new Request(`${SITE}/api/account/password`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: ownerSiteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "hijack@example.com",
          newPassword: "bypass-strong-password",
        }),
      }),
      env,
    );
    assert.equal(bypassPassword.status, 400);
    assert.equal((await bypassPassword.json()).error, "EMAIL_REQUIRED");

    const blockedLegacyPassword = await auth.fetch(
      authJson(
        "/api/complete",
        {
          password: "cedar-valley-99",
          issueGrant: false,
        },
        ownerCenter2,
      ),
      mailEnv,
    );
    assert.equal(blockedLegacyPassword.status, 400);
    assert.equal(
      (await blockedLegacyPassword.json()).error,
      "EMAIL_VERIFICATION_REQUIRED",
    );

    const optionalEmail = {
      email: "owner-new@example.com",
      password: "cedar-valley-99",
      issueGrant: false,
    };
    const legacySend = await auth.fetch(
      authJson("/api/complete", optionalEmail, ownerCenter2),
      mailEnv,
    );
    assert.equal(legacySend.status, 202);
    assert.equal((await legacySend.json()).verificationRequired, true);
    assert.equal(
      db.sqlite
        .prepare("SELECT email FROM users WHERE id = ?")
        .get(ownerSession.id).email,
      null,
    );
    const legacyVerify = await auth.fetch(
      authJson(
        "/api/complete",
        {
          ...optionalEmail,
          code: codes.get(optionalEmail.email),
        },
        ownerCenter2,
      ),
      mailEnv,
    );
    assert.equal(legacyVerify.status, 200);
    const secured = db.sqlite
      .prepare("SELECT email, email_verified_at FROM users WHERE id = ?")
      .get(ownerSession.id);
    assert.equal(secured.email, optionalEmail.email);
    assert.ok(secured.email_verified_at);

    const bobStart = await auth.fetch(
      authJson("/api/register", {
        username: "bob_site",
        email: "bob@example.com",
        password: "harbor-breeze-51",
      }),
      mailEnv,
    );
    assert.equal(bobStart.status, 202);
    const bobCode = codes.get("bob@example.com");
    assert.match(bobCode, /^\d{6}$/);
    const bobReg = await auth.fetch(
      authJson("/api/register/verify", {
        email: "bob@example.com",
        code: bobCode,
      }),
      mailEnv,
    );
    assert.equal(bobReg.status, 201);
    const bobCenter = getCookie(bobReg, COOKIE.center);
    const bobFlow = await startAuthFlow(env, "/blog/demo");
    const bobCont = await auth.fetch(
      authJson(
        "/api/session/continue",
        { challenge: bobFlow.challenge, returnTo: bobFlow.returnTo },
        bobCenter,
      ),
      env,
    );
    const bobSiteRes = await website.fetch(
      new Request((await bobCont.json()).redirectTo, {
        headers: { Cookie: bobFlow.flowCookie },
      }),
      env,
    );
    const bobSiteCookie = getCookie(bobSiteRes, COOKIE.site);
    const bobToken = cookieValue(bobSiteCookie);

    const target = {
      scope: "article",
      ...discussionScopes.article,
      term: "/blog/demo",
      url: "https://komori.cc/blog/demo",
      privateRepository: false,
    };
    const commentEnv = {
      ...env,
      COMMENT_WRITE_LIMIT: {
        async limit() {
          return { success: true };
        },
      },
      COMMENT_READ_LIMIT: {
        async limit() {
          return { success: true };
        },
      },
    };
    const commentWrite = await handleComments(
      new Request(`${SITE}/api/comments?scope=article&target=demo`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "post",
          requestId: crypto.randomUUID(),
          body: "Hello!",
        }),
      }),
      commentEnv,
      bobToken,
      target,
    );
    assert.equal(commentWrite.status, 409);
    assert.equal(commentWrite.body.error, "GITHUB_NOT_LINKED");

    const attachRes = await handleCommentAttachment(
      new Request(
        `${SITE}/api/comments/attachments?scope=article&target=demo`,
        {
          method: "POST",
          headers: { Origin: SITE },
        },
      ),
      commentEnv,
      bobToken,
      target,
    );
    assert.equal(attachRes.status, 409);
    assert.equal(attachRes.body.error, "GITHUB_NOT_LINKED");

    // 3. OAuth login with colliding email (bob@example.com) must NEVER auto-merge!
    mockGhUser = {
      id: 888,
      login: "bob_gh",
      name: "Bob GH",
      email: "bob@example.com",
      avatar_url: "https://avatars.githubusercontent.com/u/888",
    };
    const colFlow = await startAuthFlow(env, "/blog/demo?view=all#comments");
    const colStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/github/start?${new URLSearchParams({ challenge: colFlow.challenge, return: colFlow.returnTo })}`,
      ),
      env,
    );
    const colOauthCookie = getCookie(colStart, COOKIE.oauth);
    const colState = new URL(colStart.headers.get("Location")).searchParams.get(
      "state",
    );
    const colCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/github?${new URLSearchParams({ state: colState, code: "ok" })}`,
        {
          headers: { Cookie: colOauthCookie },
        },
      ),
      env,
    );
    assert.equal(colCb.status, 303);
    assert.equal(
      (await pendingBootstrap(env, colCb)).pendingOAuth.emailCollision,
      true,
    );
    const bobId = db.sqlite
      .prepare("SELECT id FROM users WHERE email = 'bob@example.com'")
      .get().id;
    assert.equal(
      db.sqlite
        .prepare("SELECT 1 FROM identities WHERE provider_user_id = '888'")
        .get(),
      undefined,
    );
    const duplicateEmail = await auth.fetch(
      pendingRequest(colCb, "email/send", {
        email: "bob@example.com",
      }),
      mailEnv,
    );
    assert.equal((await duplicateEmail.json()).error, "EMAIL_TAKEN");

    const wrongPassword = await auth.fetch(
      pendingRequest(colCb, "bind-password", {
        identifier: "bob@example.com",
        password: "not-bobs-password",
      }),
      env,
    );
    assert.equal(wrongPassword.status, 401);
    const linked = await auth.fetch(
      pendingRequest(colCb, "bind-password", {
        identifier: "bob@example.com",
        password: "harbor-breeze-51",
      }),
      env,
    );
    assert.equal(linked.status, 200, await linked.clone().text());
    await assertBindingGrant(linked, env, colFlow, "github");
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT user_id FROM identities WHERE provider_user_id = '888'",
        )
        .get().user_id,
      bobId,
    );
    assert.ok(
      db.sqlite
        .prepare("SELECT encrypted FROM oauth_credentials WHERE user_id = ?")
        .get(bobId),
    );

    // 5. Owner trying to link Bob's GitHub 888 must be rejected with auth_error=provider_taken!
    const hijackReq = await website.fetch(
      new Request(`${SITE}/auth/link/github?return=/account/security`, {
        headers: { Cookie: ownerSiteCookie },
      }),
      env,
    );
    const hijackStart = await auth.fetch(
      new Request(hijackReq.headers.get("Location")),
      env,
    );
    const hijackOauthCookie = getCookie(hijackStart, COOKIE.oauth);
    const hijackState = new URL(
      hijackStart.headers.get("Location"),
    ).searchParams.get("state");
    const hijackCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/github?${new URLSearchParams({ state: hijackState, code: "ok" })}`,
        {
          headers: { Cookie: hijackOauthCookie },
        },
      ),
      env,
    );
    assert.equal(hijackCb.status, 303);
    assert.match(hijackCb.headers.get("Location"), /auth_error=provider_taken/);
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("pending OAuth session binding, browser-scoped OTP, and optional password", async () => {
  const { db, env } = await createAuthEnv();
  try {
    const signup = await registerLocalVerified(env, {
      username: "existing_user",
      email: "existing@example.com",
      password: "silver-pine-44",
    });
    const center = getCookie(signup, COOKIE.center);
    const user = db.sqlite
      .prepare("SELECT id FROM users WHERE username = 'existing_user'")
      .get();
    const flow = await startAuthFlow(env, "/account/security");
    const first = await stageProvider(env, flow, "wechat", "existing-wechat");
    const unavailable = await auth.fetch(
      pendingRequest(first, "bind-session", { userId: user.id }),
      env,
    );
    assert.equal(unavailable.status, 401);
    const linked = await auth.fetch(
      pendingRequest(first, "bind-session", { userId: user.id }, center),
      env,
    );
    assert.equal(linked.status, 200, await linked.clone().text());
    await assertBindingGrant(linked, env, flow, "wechat");
    const duplicate = await stageProvider(env, flow, "wechat", "new-wechat");
    const rejected = await auth.fetch(
      pendingRequest(duplicate, "bind-session", { userId: user.id }, center),
      env,
    );
    assert.equal(rejected.status, 409);
    assert.equal((await rejected.json()).error, "PROVIDER_ALREADY_LINKED");
    assert.equal(
      db.sqlite
        .prepare("SELECT provider_user_id FROM identities WHERE user_id = ?")
        .get(user.id).provider_user_id,
      "existing-wechat",
    );

    const unauthPassword = await auth.fetch(
      pendingRequest(duplicate, "create", {
        username: "new_wechat",
        emailChoice: "skip",
        password: "new-password-without-verification",
      }),
      env,
    );
    assert.equal(unauthPassword.status, 400);
    assert.equal(
      (await unauthPassword.json()).error,
      "EMAIL_VERIFICATION_REQUIRED",
    );
    const taken = await auth.fetch(
      pendingRequest(duplicate, "email/send", {
        email: "existing@example.com",
      }),
      env,
    );
    assert.equal(taken.status, 409);

    const email = "fresh@example.com";
    const send = await auth.fetch(
      pendingRequest(duplicate, "email/send", { email }),
      env,
    );
    assert.equal(send.status, 202);
    const { items } = await auth
      .fetch(new Request(`${AUTH}/dev/outbox`), env)
      .then((r) => r.json());
    const { code } = items.find(
      (item) => item.kind === "pending_oauth_email" && item.email === email,
    );
    const wrongBrowser = await stageProvider(
      env,
      flow,
      "qq",
      "another-browser",
    );
    const denied = await auth.fetch(
      pendingRequest(wrongBrowser, "email/verify", { email, code }),
      env,
    );
    assert.equal((await denied.json()).error, "OTP_INVALID");
    const verify = await auth.fetch(
      pendingRequest(duplicate, "email/verify", { email, code }),
      env,
    );
    assert.equal((await verify.json()).verifiedEmail, email);
    assert.equal(
      db.sqlite.prepare("SELECT count(*) AS n FROM users").get().n,
      1,
    );

    const created = await createPendingAccount(env, duplicate, {
      username: "new_wechat",
      emailChoice: "verified",
      email,
      password: "newly-secured-password",
      issueGrant: false,
    });
    assert.equal((await created.json()).redirectTo, undefined);
    const newUser = db.sqlite
      .prepare(
        "SELECT email, email_verified_at, password_hash FROM users WHERE username = 'new_wechat'",
      )
      .get();
    assert.equal(newUser.email, email);
    assert.ok(newUser.email_verified_at);
    assert.ok(
      await verifyPassword(
        "newly-secured-password",
        newUser.password_hash,
        env,
      ),
    );
    const continued = await auth.fetch(
      authJson(
        "/api/session/continue",
        {
          challenge: flow.challenge,
          returnTo: flow.returnTo,
        },
        getCookie(created, COOKIE.center),
      ),
      env,
    );
    assert.match(
      (await continued.json()).redirectTo,
      /\/auth\/complete\?grant=/,
    );

    db.sqlite
      .prepare("UPDATE users SET username = NULL WHERE id = ?")
      .run(user.id);
    const legacy = await stageProvider(env, flow, "qq", "legacy-qq");
    const legacyBinding = await auth.fetch(
      pendingRequest(legacy, "bind-session", { userId: user.id }, center),
      env,
    );
    assert.equal(legacyBinding.status, 200, await legacyBinding.clone().text());
    const legacyDestination = new URL((await legacyBinding.json()).redirectTo);
    assert.equal(legacyDestination.pathname, "/auth-center/complete");
    assert.equal(legacyDestination.searchParams.get("auth_linked"), "qq");
    assert.equal(legacyDestination.searchParams.get("return"), flow.returnTo);
  } finally {
    db.sqlite.close();
  }
});

test("binding start failures reach the site or auth center with the failure notice", async () => {
  const { db, env } = await createAuthEnv({ MORI_ENV: "production" });
  const target = "/account/security#security-password";
  const link = (provider) =>
    new Request(
      `${SITE}/auth/link/${provider}?${new URLSearchParams({ return: target })}`,
    );
  try {
    const expiredSession = await website.fetch(link("github"), env);
    assert.equal(expiredSession.status, 303);
    const login = await website.fetch(
      new Request(expiredSession.headers.get("Location")),
      env,
    );
    const authPage = new URL(login.headers.get("Location"));
    assert.equal(authPage.pathname, "/login");
    assert.equal(authPage.searchParams.get("auth_error"), "link_session");
    assert.equal(authPage.searchParams.get("switch"), "1");
    assert.equal(authPage.searchParams.get("return"), target);

    const unavailableProvider = await website.fetch(
      link("missing-provider"),
      env,
    );
    assert.equal(
      unavailableProvider.headers.get("Location"),
      `${SITE}/account/security?auth_error=link_unavailable#security-password`,
    );

    for (const [provider, overrides, error] of [
      ["github", {}, "state"],
      ["google", {}, "link_unavailable"],
      [
        "github",
        {
          AUTH_START_LIMIT: {
            async limit() {
              return { success: false };
            },
          },
        },
        "link_rate_limited",
      ],
    ]) {
      const response = await auth.fetch(
        new Request(
          `${AUTH}/oauth/${provider}/link?${new URLSearchParams({ return: target, intent: "expired" })}`,
        ),
        { ...env, ...overrides },
      );
      assert.equal(response.status, 303);
      assert.equal(
        response.headers.get("Location"),
        `${SITE}/account/security?auth_error=${error}#security-password`,
      );
    }
  } finally {
    db.sqlite.close();
  }
});

test("local provider buttons delay account creation and keep the development account switcher instant", async () => {
  const origin = "http://localhost:5173";
  const { db, env } = await createAuthEnv({
    MORI_SITE_ORIGIN: origin,
    MORI_AUTH_ORIGIN: origin,
  });
  try {
    const params = new URLSearchParams({
      challenge: "x".repeat(43),
      return: "/account/security",
    });
    for (const provider of [
      "github",
      "qq",
      "wechat",
      "google",
      "discord",
      "apple",
      "microsoft",
    ]) {
      const callback = await localAuth.fetch(
        new Request(`${origin}/oauth/${provider}/start?${params}`),
        env,
      );
      assert.match(
        callback.headers.get("Location"),
        /\/auth-center\/complete\?pending=/,
      );
      assert.equal(getCookie(callback, COOKIE.center), null);
      const { pendingId, cookie } = pendingFlow(callback);
      const summary = await localAuth
        .fetch(
          new Request(`${origin}/api/bootstrap?pending=${pendingId}`, {
            headers: { Cookie: cookie },
          }),
          env,
        )
        .then((result) => result.json());
      assert.equal(summary.pendingOAuth.provider, provider);
    }
    assert.equal(
      db.sqlite.prepare("SELECT count(*) AS n FROM users").get().n,
      0,
    );
    const switched = await localAuth.fetch(
      new Request(`${origin}/login/github?${params}&fixture=admin`),
      env,
    );
    assert.match(switched.headers.get("Location"), /\/auth\/complete\?grant=/);
    assert.ok(getCookie(switched, COOKIE.center));
  } finally {
    db.sqlite.close();
  }
});

test("guest and email-less third-party accounts can create and join board game rooms", async () => {
  const { db, env } = await createAuthEnv();
  try {
    const flow = await startAuthFlow(env, "/games/avalon");
    const pending = await stageProvider(env, flow, "qq", "game-qq");
    const created = await createPendingAccount(env, pending, {
      username: "game_player",
      emailChoice: "skip",
    });
    const site = await website.fetch(
      new Request((await created.json()).redirectTo, {
        headers: { Cookie: flow.flowCookie },
      }),
      env,
    );
    const cookie = getCookie(site, COOKIE.site);
    const view = await env.MORI_AUTH.verify(cookieValue(cookie));
    assert.equal(view.profile.needsBackupSecurity, true);
    assert.equal(view.profile.needsOnboarding, false);
    env.GAME_ROOMS = {
      getByName() {
        return {
          takeRateLimit: async () => true,
          create: async (code, gameType, _profile, account) => ({
            code,
            gameType,
            account,
          }),
          join: async (gameType, _profile, account) => ({ gameType, account }),
        };
      },
    };
    for (const signedIn of [false, true]) {
      const request = (path) =>
        handleGames(
          new Request(`${SITE}${path}`, {
            method: "POST",
            headers: {
              Origin: SITE,
              "Content-Type": "application/json",
              ...(signedIn && { Cookie: cookie }),
            },
            body: JSON.stringify({
              gameType: "avalon",
              profile: { mode: "anonymous", nickname: "Mori" },
            }),
          }),
          env,
        );
      const room = await request("/games/rooms");
      assert.equal(room.status, 201);
      const { code, account } = await room.json();
      assert.equal(account?.userId ?? null, signedIn ? view.profile.id : null);
      const joined = await request(`/games/rooms/${code}/join`);
      assert.equal(joined.status, 201);
      assert.equal(
        (await joined.json()).account?.userId ?? null,
        signedIn ? view.profile.id : null,
      );
    }
  } finally {
    db.sqlite.close();
  }
});

test("Resend quota auto-pause disables new email flows while preserving sign-in & OTP confirmation", async () => {
  const { db, env } = await createAuthEnv({
    MORI_ENV: "test",
    RESEND_API_KEY: "re_test_key",
    MORI_EMAIL_FROM: "noreply@komori.cc",
    MORI_EMAIL_DAILY_LIMIT: "2",
    MORI_EMAIL_MONTHLY_LIMIT: "10",
  });
  const originalFetch = globalThis.fetch;
  let resendCalls = 0;
  let sentOtpCode = "";
  let nextResendResponse = null;

  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    resendCalls += 1;
    const payload = JSON.parse(init.body);
    const match = /\b(\d{6})\b/.exec(payload.text || "");
    if (match) sentOtpCode = match[1];
    if (nextResendResponse) {
      const res = nextResendResponse;
      nextResendResponse = null;
      return res;
    }
    return Response.json(
      { id: `re_msg_${resendCalls}` },
      {
        status: 200,
        headers: {
          "x-resend-daily-quota": String(resendCalls),
          "x-resend-monthly-quota": String(resendCalls),
        },
      },
    );
  };

  try {
    // 1. Initially configured and unpaused
    const boot1 = await (
      await auth.fetch(new Request(`${AUTH}/api/bootstrap`), env)
    ).json();
    assert.equal(boot1.emailDeliveryMode, "resend");
    assert.equal(boot1.emailDeliveryAvailable, true);
    assert.equal(boot1.emailQuotaPaused, false);

    // 2. First registration uses 1/2 daily quota -> verify creates verified user
    const regStart = await auth.fetch(
      authJson("/api/register", {
        username: "quota_user1",
        email: "quota1@example.com",
        password: "autumn-lantern-71",
      }),
      env,
    );
    assert.equal(regStart.status, 202);
    assert.equal(resendCalls, 1);
    assert.match(sentOtpCode, /^\d{6}$/);
    const reg1 = await auth.fetch(
      authJson("/api/register/verify", {
        email: "quota1@example.com",
        code: sentOtpCode,
      }),
      env,
    );
    assert.equal(reg1.status, 201);
    const user1Center = getCookie(reg1, COOKIE.center);

    // Sign into site session so we can test /api/account endpoints too
    const flow = await startAuthFlow(env, "/account/security");
    const cont = await auth.fetch(
      authJson(
        "/api/session/continue",
        { challenge: flow.challenge, returnTo: flow.returnTo },
        user1Center,
      ),
      env,
    );
    const siteRes = await website.fetch(
      new Request((await cont.json()).redirectTo, {
        headers: { Cookie: flow.flowCookie },
      }),
      env,
    );
    const user1Site = getCookie(siteRes, COOKIE.site);

    // 3. Second email (pending email change) consumes 2/2 -> latches daily pause immediately
    const pendingChangeReq = await website.fetch(
      new Request(`${SITE}/api/account/email/change`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: user1Site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "quota-next@example.com",
          currentPassword: "autumn-lantern-71",
        }),
      }),
      env,
    );
    assert.equal(pendingChangeReq.status, 200);
    assert.equal(resendCalls, 2);
    const pendingChangeCode = sentOtpCode;

    const bootPaused = await (
      await auth.fetch(new Request(`${AUTH}/api/bootstrap`), env)
    ).json();
    assert.equal(bootPaused.emailDeliveryAvailable, false);
    assert.equal(bootPaused.emailQuotaPaused, true);
    assert.equal(bootPaused.emailPauseReason, "daily");
    assert.ok(bootPaused.emailPausedUntil > Date.now());

    const acctPaused = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, { headers: { Cookie: user1Site } }),
        env,
      )
    ).json();
    assert.equal(acctPaused.security.emailQuotaPaused, true);
    assert.equal(acctPaused.security.emailPauseReason, "daily");
    assert.equal(acctPaused.security.pendingEmail, "quota-next@example.com");
    assert.equal(acctPaused.user.email, "quota1@example.com");

    // 4. All new email-sending operations are blocked with 503 EMAIL_QUOTA_EXCEEDED without calling Resend
    const callsBeforeBlock = resendCalls;

    const blockedReg = await auth.fetch(
      authJson("/api/register", {
        username: "quota_user2",
        email: "quota2@example.com",
        password: "autumn-lantern-71",
      }),
      env,
    );
    assert.equal(blockedReg.status, 503);
    assert.equal((await blockedReg.json()).error, "EMAIL_QUOTA_EXCEEDED");

    const blockedResend = await auth.fetch(
      authJson("/api/register/resend", { email: "quota2@example.com" }),
      env,
    );
    assert.equal(blockedResend.status, 503);
    assert.equal((await blockedResend.json()).error, "EMAIL_QUOTA_EXCEEDED");

    const blockedForgot = await auth.fetch(
      authJson("/api/forgot-password", { email: "quota1@example.com" }),
      env,
    );
    assert.equal(blockedForgot.status, 503);
    assert.equal((await blockedForgot.json()).error, "EMAIL_QUOTA_EXCEEDED");

    const blockedAcctVerify = await website.fetch(
      new Request(`${SITE}/api/account/email/verify/send`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: user1Site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ target: "pending" }),
      }),
      env,
    );
    assert.equal(blockedAcctVerify.status, 503);
    assert.equal(
      (await blockedAcctVerify.json()).error,
      "EMAIL_QUOTA_EXCEEDED",
    );

    const blockedAcctChange = await website.fetch(
      new Request(`${SITE}/api/account/email/change`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: user1Site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "changed@example.com",
          currentPassword: "autumn-lantern-71",
        }),
      }),
      env,
    );
    assert.equal(blockedAcctChange.status, 503);
    assert.equal(
      (await blockedAcctChange.json()).error,
      "EMAIL_QUOTA_EXCEEDED",
    );
    assert.equal(resendCalls, callsBeforeBlock);

    // 5. Existing password sign-in & confirming already-sent pending-email OTP still work while paused
    const loginWhilePaused = await auth.fetch(
      authJson("/api/login", {
        identifier: "quota1@example.com",
        password: "autumn-lantern-71",
      }),
      env,
    );
    assert.equal(loginWhilePaused.status, 200);

    const confirmWhilePaused = await website.fetch(
      new Request(`${SITE}/api/account/email/verify/confirm`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: user1Site,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code: pendingChangeCode, target: "pending" }),
      }),
      env,
    );
    assert.equal(confirmWhilePaused.status, 200);
    assert.equal(
      (await confirmWhilePaused.json()).email,
      "quota-next@example.com",
    );

    // 6. Advancing past UTC midnight automatically resumes daily quota
    const nextUtcDay = bootPaused.emailPausedUntil + 1000;
    const resumedStatus = await getEmailDeliveryStatus(env, nextUtcDay);
    assert.equal(resumedStatus.quotaPaused, false);
    assert.equal(resumedStatus.available, true);

    // 7. Upstream Resend 429 monthly_quota_exceeded immediately latches monthly pause
    db.sqlite.exec("DELETE FROM auth_settings WHERE key = 'email_quota_state'");
    db.sqlite.exec("DELETE FROM auth_challenges");
    nextResendResponse = Response.json(
      {
        statusCode: 429,
        name: "monthly_quota_exceeded",
        message: "Monthly quota exceeded",
      },
      { status: 429 },
    );
    const monthlyHit = await auth.fetch(
      authJson("/api/forgot-password", { email: "quota-next@example.com" }),
      env,
    );
    assert.equal(monthlyHit.status, 503);
    const monthlyBody = await monthlyHit.json();
    assert.equal(monthlyBody.error, "EMAIL_QUOTA_EXCEEDED");
    assert.equal(monthlyBody.reason, "monthly");

    const statusAfterMonthly = await getEmailDeliveryStatus(env);
    assert.equal(statusAfterMonthly.quotaPaused, true);
    assert.equal(statusAfterMonthly.pauseReason, "monthly");
    const nextMonthStatus = await getEmailDeliveryStatus(
      env,
      statusAfterMonthly.pausedUntil + 1000,
    );
    assert.equal(nextMonthStatus.quotaPaused, false);
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("auth-center onboarding avatar upload & delete reuses shared R2 storage and resolves siteOrigin URL", async () => {
  const store = new Map();
  const mockBucket = {
    async put(key, value, options = {}) {
      store.set(key, { bytes: new Uint8Array(value), options });
    },
    async head(key) {
      return store.has(key)
        ? { key, size: store.get(key).bytes.byteLength }
        : null;
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const objects = [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({ key }));
      return { objects, truncated: false };
    },
  };
  const makeWebp = (seed) => {
    const bytes = new Uint8Array(24);
    bytes.set([
      0x52, 0x49, 0x46, 0x46, 16, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
      0x38, 0x20,
    ]);
    bytes[16] = seed;
    return bytes;
  };

  const { db, env } = await createAuthEnv({ MEDIA_BUCKET: mockBucket });
  try {
    const reg = await registerLocalVerified(env, {
      username: "avatar_newbie",
      email: "avatar@example.com",
      password: "velvet-spruce-63",
    });
    const centerCookie = getCookie(reg, COOKIE.center);

    // Bootstrap advertises avatarUploadAvailable
    const boot1 = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: centerCookie },
        }),
        env,
      )
    ).json();
    assert.equal(boot1.avatarUploadAvailable, true);
    assert.equal(boot1.session.avatarUrl, "");

    // Unauthenticated & invalid media rejected
    const anonUpload = await auth.fetch(
      new Request(`${AUTH}/api/avatar`, {
        method: "POST",
        headers: {
          Origin: AUTH,
          "Content-Type": "image/webp",
          "X-Media-Name": "a.webp",
        },
        body: makeWebp(1),
      }),
      env,
    );
    assert.equal(anonUpload.status, 401);

    const svgUpload = await auth.fetch(
      new Request(`${AUTH}/api/avatar`, {
        method: "POST",
        headers: {
          Origin: AUTH,
          Cookie: centerCookie,
          "Content-Type": "image/svg+xml",
          "X-Media-Name": "bad.svg",
        },
        body: "<svg/>",
      }),
      env,
    );
    assert.equal(svgUpload.status, 415);

    // Valid WebP upload writes R2 & updates users.avatar_url
    const body1 = makeWebp(11);
    const up1 = await auth.fetch(
      new Request(`${AUTH}/api/avatar`, {
        method: "POST",
        headers: {
          Origin: AUTH,
          Cookie: centerCookie,
          "Content-Type": "image/webp",
          "X-Media-Name": "avatar.webp",
          "X-Media-Size": String(body1.byteLength),
        },
        body: body1,
      }),
      env,
    );
    assert.equal(up1.status, 201);
    const up1Data = await up1.json();
    assert.match(
      up1Data.avatarUrl,
      /^\/api\/media\/avatars\/[a-f0-9]{16}\/[a-f0-9]{16}\.webp$/,
    );
    assert.equal(up1Data.previewUrl, `${SITE}${up1Data.avatarUrl}`);
    assert.equal(store.size, 1);

    // Bootstrap resolves relative /api/media/ avatar URL against siteOrigin for cross-subdomain display
    const boot2 = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: centerCookie },
        }),
        env,
      )
    ).json();
    assert.equal(boot2.session.avatarUrl, `${SITE}${up1Data.avatarUrl}`);

    // Re-uploading a second avatar cleans up stale object in R2
    const body2 = makeWebp(22);
    const up2 = await auth.fetch(
      new Request(`${AUTH}/api/avatar`, {
        method: "POST",
        headers: {
          Origin: AUTH,
          Cookie: centerCookie,
          "Content-Type": "image/webp",
          "X-Media-Name": "avatar2.webp",
          "X-Media-Size": String(body2.byteLength),
        },
        body: body2,
      }),
      env,
    );
    assert.equal(up2.status, 201);
    assert.equal(store.size, 1);

    // Deleting avatar removes R2 object & clears D1 avatar_url
    const delRes = await auth.fetch(
      new Request(`${AUTH}/api/avatar`, {
        method: "DELETE",
        headers: { Origin: AUTH, Cookie: centerCookie },
      }),
      env,
    );
    assert.equal(delRes.status, 200);
    assert.equal(store.size, 0);
    const boot3 = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: centerCookie },
        }),
        env,
      )
    ).json();
    assert.equal(boot3.session.avatarUrl, "");
  } finally {
    db.sqlite.close();
  }
});

test("multi-provider OAuth/OIDC: Google, Discord, Apple (ES256+JWKS+form_post), Microsoft (nOAuth), QQ & WeChat", async () => {
  resetProviderCachesForTests();
  const appleClientKey = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const applePrivatePem = appleClientKey.privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  const appleIdKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const applePublicJwk = {
    ...appleIdKey.publicKey.export({ format: "jwk" }),
    kid: "apple-test-kid",
    use: "sig",
    alg: "RS256",
  };

  const signRs256 = (header, payload) => {
    const h = Buffer.from(JSON.stringify(header)).toString("base64url");
    const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const s = sign(
      "RSA-SHA256",
      Buffer.from(`${h}.${p}`),
      appleIdKey.privateKey,
    ).toString("base64url");
    return `${h}.${p}.${s}`;
  };
  const makeUnsignedJwt = (payload) =>
    `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

  const { bindings, codes } = mockEmailDelivery();
  const { db, env } = await createAuthEnv({
    ...bindings,
    MORI_ENV: "production",
    MORI_ADMIN_GITHUB_IDS: "777",
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-sec",
    DISCORD_CLIENT_ID: "d-id",
    DISCORD_CLIENT_SECRET: "d-sec",
    APPLE_CLIENT_ID: "cc.komori.auth",
    APPLE_TEAM_ID: "TEAM123456",
    APPLE_KEY_ID: "KEY1234567",
    APPLE_PRIVATE_KEY: applePrivatePem.replace(/\n/g, "\\n"),
    MICROSOFT_CLIENT_ID: "ms-id",
    MICROSOFT_CLIENT_SECRET: "ms-sec",
    QQ_CLIENT_ID: "qq-id",
    QQ_CLIENT_SECRET: "qq-sec",
    WECHAT_CLIENT_ID: "wx-id",
    WECHAT_CLIENT_SECRET: "wx-sec",
  });

  // Unconfigured check: partial env only enables configured providers
  assert.equal(
    isProviderConfigured(
      { GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b" },
      "github",
    ),
    true,
  );
  assert.equal(
    isProviderConfigured(
      { GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b" },
      "google",
    ),
    false,
  );
  assert.equal(
    isProviderConfigured(
      { MORI_ENV: "local", MORI_LOCAL_MOCK_OAUTH: "1" },
      "wechat",
    ),
    true,
  );

  const partialEnv = { ...env, GOOGLE_CLIENT_SECRET: "" };
  const unconfStart = await auth.fetch(
    new Request(
      `${AUTH}/oauth/google/start?challenge=${"a".repeat(43)}&return=%2F`,
    ),
    partialEnv,
  );
  assert.equal(unconfStart.status, 503);
  assert.equal((await unconfStart.json()).error, "PROVIDER_NOT_CONFIGURED");

  const bootAll = await (
    await auth.fetch(new Request(`${AUTH}/api/bootstrap`), env)
  ).json();
  assert.equal(bootAll.providers.length, 7);
  assert.ok(
    bootAll.providers.every((item) => item.implemented && item.configured),
  );

  const originalFetch = globalThis.fetch;
  let discordUser = {
    id: "777",
    username: "mori_dc",
    discriminator: "0",
    global_name: "Mori DC",
    email: "dc@example.com",
    verified: false,
    avatar: "a1b2c3",
  };
  let appleNonce = "";
  let msNonce = "";
  let msClaims = {
    sub: "ms-sub-org-1",
    aud: "ms-id",
    tid: "org-tenant-uuid",
    email: "spoofed@example.com",
    preferred_username: "user@contoso.com",
    name: "Org User",
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  let qqMePayload =
    'callback( {"client_id":"qq-id","openid":"QQ_OPENID_123"} );';
  let wxProfile = {
    openid: "wx-open-1",
    unionid: "wx-union-1",
    nickname: "小森",
    country: "中国",
    province: "上海",
    city: "上海",
    headimgurl: "http://thirdwx.qlogo.cn/mmopen/abc/132",
  };

  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    // Google
    if (target === "https://oauth2.googleapis.com/token") {
      assert.equal(options.body.get("code_verifier")?.length, 43);
      return Response.json({ access_token: "g-access", expires_in: 3600 });
    }
    if (target === "https://openidconnect.googleapis.com/v1/userinfo") {
      return Response.json({
        sub: "google-sub-1",
        name: "Google Alice",
        email: "galice@gmail.com",
        email_verified: true,
        picture: "https://lh3.googleusercontent.com/a/test-avatar=s96-c",
      });
    }
    // Discord
    if (target === "https://discord.com/api/oauth2/token") {
      assert.equal(options.body.get("code_verifier")?.length, 43);
      return Response.json({ access_token: "d-access", expires_in: 3600 });
    }
    if (target === "https://discord.com/api/v10/users/@me") {
      return Response.json(discordUser);
    }
    // Apple
    if (target === "https://appleid.apple.com/auth/token") {
      const secretJwt = options.body.get("client_secret");
      assert.ok(secretJwt);
      const [h, p, s] = secretJwt.split(".");
      const header = JSON.parse(Buffer.from(h, "base64url").toString());
      const payload = JSON.parse(Buffer.from(p, "base64url").toString());
      assert.equal(header.alg, "ES256");
      assert.equal(header.kid, "KEY1234567");
      assert.equal(payload.iss, "TEAM123456");
      assert.equal(payload.sub, "cc.komori.auth");
      assert.equal(payload.aud, "https://appleid.apple.com");
      const validEs256 = verify(
        "sha256",
        Buffer.from(`${h}.${p}`),
        { key: appleClientKey.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(s, "base64url"),
      );
      assert.equal(validEs256, true);
      const idToken = signRs256(
        { alg: "RS256", kid: "apple-test-kid", typ: "JWT" },
        {
          iss: "https://appleid.apple.com",
          aud: "cc.komori.auth",
          sub: "001234.apple-user-sub",
          email: "apple-user@privaterelay.appleid.com",
          email_verified: "true",
          nonce: appleNonce,
          exp: Math.floor(Date.now() / 1000) + 3600,
        },
      );
      return Response.json({ access_token: "a-access", id_token: idToken });
    }
    if (target === "https://appleid.apple.com/auth/keys") {
      return Response.json({ keys: [applePublicJwk] });
    }
    // Microsoft
    if (
      target === "https://login.microsoftonline.com/common/oauth2/v2.0/token"
    ) {
      assert.ok(options.body.get("code").length > 500);
      return Response.json({
        access_token: "ms-access",
        id_token: makeUnsignedJwt({ ...msClaims, nonce: msNonce }),
      });
    }
    if (target === "https://graph.microsoft.com/v1.0/me") {
      return Response.json({
        id: "ms-graph-1",
        displayName: msClaims.name,
        mail: msClaims.email,
        officeLocation: "Tokyo",
      });
    }
    // QQ
    if (target.startsWith("https://graph.qq.com/oauth2.0/token")) {
      return new Response(
        "access_token=qq-access&expires_in=7776000&refresh_token=qq-ref",
      );
    }
    if (target.startsWith("https://graph.qq.com/oauth2.0/me")) {
      const u = new URL(target);
      assert.equal(
        u.searchParams.get("unionid"),
        env.QQ_USE_UNIONID === "1" ? "1" : null,
      );
      return new Response(qqMePayload);
    }
    if (target.startsWith("https://graph.qq.com/user/get_user_info")) {
      return Response.json({
        ret: 0,
        nickname: "QQ小森",
        figureurl_qq_2: "http://thirdqq.qlogo.cn/g?b=oidb&k=abc&s=100",
      });
    }
    // WeChat
    if (
      target.startsWith("https://api.weixin.qq.com/sns/oauth2/access_token")
    ) {
      return Response.json({
        access_token: "wx-access",
        openid: wxProfile.openid,
        unionid: wxProfile.unionid,
        expires_in: 7200,
      });
    }
    if (target.startsWith("https://api.weixin.qq.com/sns/userinfo")) {
      return Response.json(wxProfile);
    }
    throw new Error(`Unexpected fetch: ${target}`);
  };

  try {
    // 1. Google login (PKCE S256, verified email, googleusercontent avatar, no oauth_credentials stored)
    const gFlow = await startAuthFlow(env, "/account");
    const gStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/google/start?${new URLSearchParams({ challenge: gFlow.challenge, return: gFlow.returnTo })}`,
      ),
      env,
    );
    assert.equal(gStart.status, 303);
    const gAuthUrl = new URL(gStart.headers.get("Location"));
    assert.equal(gAuthUrl.origin, "https://accounts.google.com");
    assert.equal(gAuthUrl.searchParams.get("code_challenge_method"), "S256");
    const gCookie = getCookie(gStart, COOKIE.oauth);
    const gCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/google?${new URLSearchParams({ state: gAuthUrl.searchParams.get("state"), code: "g-code" })}`,
        {
          headers: { Cookie: gCookie },
        },
      ),
      env,
    );
    assert.equal(gCb.status, 303);
    assert.match(
      gCb.headers.get("Location"),
      /^https:\/\/auth\.komori\.cc\/complete\?/,
    );
    assert.equal(
      db.sqlite
        .prepare("SELECT 1 FROM users WHERE email = 'galice@gmail.com'")
        .get(),
      undefined,
    );
    const { pendingOAuth: google } = await pendingBootstrap(env, gCb);
    assert.equal(google.nickname, "Google Alice");
    assert.equal(google.suggestedUsername, "galice");
    assert.equal(google.email, "galice@gmail.com");
    assert.equal(google.verifiedEmail, null);
    assert.equal(
      google.avatarUrl,
      "https://lh3.googleusercontent.com/a/test-avatar=s96-c",
    );

    const gDone = await createPendingAccount(env, gCb, {
      nickname: "Alice Custom",
      username: "google_alice",
      ...(await verifyPendingAddress(env, gCb, google.email, codes)),
      password: "pine-lantern-61",
    });
    const gRow = db.sqlite
      .prepare(
        "SELECT id, email_verified_at FROM users WHERE email = 'galice@gmail.com'",
      )
      .get();
    assert.ok(gRow.email_verified_at);
    assert.equal(
      db.sqlite
        .prepare(
          "SELECT count(*) AS n FROM oauth_credentials WHERE user_id = ?",
        )
        .get(gRow.id).n,
      0,
    );
    const gSiteRes = await website.fetch(
      new Request((await gDone.json()).redirectTo, {
        headers: { Cookie: gFlow.flowCookie },
      }),
      env,
    );
    const gSiteCookie = getCookie(gSiteRes, COOKIE.site);
    const gAcct = await (
      await website.fetch(
        new Request(`${SITE}/api/account`, {
          headers: { Cookie: gSiteCookie },
        }),
        env,
      )
    ).json();
    assert.equal(gAcct.user.nickname, "Alice Custom");
    const googleIdent = gAcct.identities.find((i) => i.provider === "google");
    assert.equal(googleIdent.linked, true);
    assert.equal(googleIdent.authorized, true);
    assert.equal(googleIdent.storesCredentials, false);
    assert.equal(googleIdent.login, "galice@gmail.com");

    // 2. Discord can suggest an email even when its profile marks it unverified.
    const dFlow = await startAuthFlow(env, "/");
    const dStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/discord/start?${new URLSearchParams({ challenge: dFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const dAuthUrl = new URL(dStart.headers.get("Location"));
    assert.equal(dAuthUrl.origin, "https://discord.com");
    const dCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/discord?${new URLSearchParams({ state: dAuthUrl.searchParams.get("state"), code: "d-code" })}`,
        {
          headers: { Cookie: getCookie(dStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.equal(dCb.status, 303);
    const { pendingOAuth: discord } = await pendingBootstrap(env, dCb);
    assert.equal(discord.suggestedUsername, "mori_dc");
    assert.equal(discord.nickname, "Mori DC");
    assert.equal(discord.email, "dc@example.com");
    assert.equal(discord.verifiedEmail, null);
    assert.equal(
      discord.avatarUrl,
      "https://cdn.discordapp.com/avatars/777/a1b2c3.png?size=256",
    );
    await createPendingAccount(env, dCb, {
      username: "mori_dc",
      nickname: discord.nickname,
      emailChoice: "skip",
      clearImportedAvatar: true,
    });
    const dUser = db.sqlite
      .prepare(
        `
      SELECT u.id, u.nickname, u.email, u.avatar_url, u.oauth_avatar_url, u.is_owner, u.uid, i.login
      FROM users u JOIN identities i ON i.user_id = u.id
      WHERE i.provider = 'discord' AND i.provider_user_id = '777'
    `,
      )
      .get();
    assert.equal(dUser.is_owner, 0);
    assert.notEqual(dUser.uid, 1);
    assert.equal(dUser.nickname, "Mori DC");
    assert.equal(dUser.email, null);
    assert.equal(dUser.login, "mori_dc");
    assert.equal(dUser.avatar_url, "");
    assert.equal(dUser.oauth_avatar_url, "");

    // Repeat Discord login MUST NOT re-import the deleted avatar
    const dStart2 = await auth.fetch(
      new Request(
        `${AUTH}/oauth/discord/start?${new URLSearchParams({ challenge: dFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const dAuthUrl2 = new URL(dStart2.headers.get("Location"));
    const dRepeat = await auth.fetch(
      new Request(
        `${AUTH}/callback/discord?${new URLSearchParams({ state: dAuthUrl2.searchParams.get("state"), code: "d-code-2" })}`,
        {
          headers: { Cookie: getCookie(dStart2, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.match(dRepeat.headers.get("Location"), /\/auth\/complete\?grant=/);
    assert.equal(
      db.sqlite
        .prepare("SELECT avatar_url FROM users WHERE id = ?")
        .get(dUser.id).avatar_url,
      "",
    );

    // 3. Apple login: SameSite=None cookie, POST form_post, ES256 client_secret, RS256 JWKS, string email_verified="true", first-login user JSON
    const aFlow = await startAuthFlow(env, "/");
    const aStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/apple/start?${new URLSearchParams({ challenge: aFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    assert.equal(aStart.status, 303);
    const aSetCookie = aStart.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${COOKIE.oauth}=`));
    assert.match(aSetCookie, /SameSite=None/);
    const aAuthUrl = new URL(aStart.headers.get("Location"));
    assert.equal(aAuthUrl.searchParams.get("response_mode"), "form_post");
    appleNonce = aAuthUrl.searchParams.get("nonce");
    assert.ok(appleNonce);

    const aCb = await auth.fetch(
      new Request(`${AUTH}/callback/apple`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: getCookie(aStart, COOKIE.oauth),
        },
        body: new URLSearchParams({
          state: aAuthUrl.searchParams.get("state"),
          code: "apple-code",
          user: JSON.stringify({ name: { firstName: "森", lastName: "远方" } }),
        }),
      }),
      env,
    );
    assert.equal(aCb.status, 303);
    assert.match(
      aCb.headers.get("Location"),
      /^https:\/\/auth\.komori\.cc\/complete\?/,
    );
    const { pendingOAuth: apple } = await pendingBootstrap(env, aCb);
    assert.equal(apple.verifiedEmail, null);
    await createPendingAccount(env, aCb, {
      username: "apple_reader",
      nickname: apple.nickname,
      ...(await verifyPendingAddress(env, aCb, apple.email, codes)),
    });
    const aUser = db.sqlite
      .prepare(
        "SELECT id, name, email, email_verified_at FROM users WHERE email = 'apple-user@privaterelay.appleid.com'",
      )
      .get();
    assert.ok(aUser);
    assert.equal(aUser.name, "远方森");
    assert.ok(aUser.email_verified_at);

    // Apple repeat login WITHOUT user JSON preserves existing name; user_cancelled_authorize maps to denied
    const aStart2 = await auth.fetch(
      new Request(
        `${AUTH}/oauth/apple/start?${new URLSearchParams({ challenge: aFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const aAuthUrl2 = new URL(aStart2.headers.get("Location"));
    appleNonce = aAuthUrl2.searchParams.get("nonce");
    const aCb2 = await auth.fetch(
      new Request(`${AUTH}/callback/apple`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: getCookie(aStart2, COOKIE.oauth),
        },
        body: new URLSearchParams({
          state: aAuthUrl2.searchParams.get("state"),
          code: "apple-code-2",
        }),
      }),
      env,
    );
    assert.equal(aCb2.status, 303);
    assert.equal(
      db.sqlite.prepare("SELECT name FROM users WHERE id = ?").get(aUser.id)
        .name,
      "远方森",
    );

    const aCancelStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/apple/start?${new URLSearchParams({ challenge: aFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const aCancelCb = await auth.fetch(
      new Request(`${AUTH}/callback/apple`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: getCookie(aCancelStart, COOKIE.oauth),
        },
        body: new URLSearchParams({
          state: new URL(aCancelStart.headers.get("Location")).searchParams.get(
            "state",
          ),
          error: "user_cancelled_authorize",
        }),
      }),
      env,
    );
    assert.match(aCancelCb.headers.get("Location"), /auth_error=denied/);

    // 4. Microsoft accepts long OAuth codes and provides email suggestions for both account types.
    const msFlow = await startAuthFlow(env, "/");
    const msStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/microsoft/start?${new URLSearchParams({ challenge: msFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const msAuthUrl = new URL(msStart.headers.get("Location"));
    msNonce = msAuthUrl.searchParams.get("nonce");
    const longMsCode = `0.AQEA${"x".repeat(600)}`;
    const msCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/microsoft?${new URLSearchParams({ state: msAuthUrl.searchParams.get("state"), code: longMsCode })}`,
        {
          headers: { Cookie: getCookie(msStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.equal(msCb.status, 303);
    const { pendingOAuth: organization } = await pendingBootstrap(env, msCb);
    assert.equal(organization.email, "spoofed@example.com");
    assert.equal(organization.verifiedEmail, null);
    await createPendingAccount(env, msCb, {
      username: "ms_business",
      emailChoice: "skip",
    });
    const msOrgUser = db.sqlite
      .prepare(
        `
      SELECT u.email, u.email_verified_at, i.login FROM users u JOIN identities i ON i.user_id = u.id
      WHERE i.provider = 'microsoft' AND i.provider_user_id = 'ms-sub-org-1'
    `,
      )
      .get();
    assert.ok(msOrgUser);
    assert.equal(msOrgUser.email, null);
    assert.equal(msOrgUser.login, "user@contoso.com");

    // Personal Microsoft accounts likewise require the site OTP.
    msClaims = {
      sub: "ms-sub-msa-2",
      aud: "ms-id",
      tid: "9188040d-6c67-4c5b-b112-36a304b66dad",
      email: "mori@outlook.com",
      preferred_username: "mori@outlook.com",
      name: "Mori Outlook",
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const msStart2 = await auth.fetch(
      new Request(
        `${AUTH}/oauth/microsoft/start?${new URLSearchParams({ challenge: msFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const msAuthUrl2 = new URL(msStart2.headers.get("Location"));
    msNonce = msAuthUrl2.searchParams.get("nonce");
    const msPersonalCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/microsoft?${new URLSearchParams({ state: msAuthUrl2.searchParams.get("state"), code: longMsCode })}`,
        {
          headers: { Cookie: getCookie(msStart2, COOKIE.oauth) },
        },
      ),
      env,
    );
    const { pendingOAuth: microsoft } = await pendingBootstrap(
      env,
      msPersonalCb,
    );
    assert.equal(microsoft.nickname, "Mori Outlook");
    assert.equal(microsoft.verifiedEmail, null);
    await createPendingAccount(env, msPersonalCb, {
      nickname: "",
      username: "ms_personal",
      ...(await verifyPendingAddress(
        env,
        msPersonalCb,
        microsoft.email,
        codes,
      )),
      password: "ms-strong-password",
    });
    const msPersonal = db.sqlite
      .prepare(
        "SELECT name, nickname, username, location, email_verified_at FROM users WHERE email = 'mori@outlook.com'",
      )
      .get();
    assert.ok(msPersonal.email_verified_at);
    assert.equal(msPersonal.location, "Tokyo");
    assert.equal(msPersonal.nickname, null);
    assert.equal(msPersonal.name, "ms_personal");
    assert.equal(msPersonal.username, "ms_personal");

    // 5. QQ login: JSONP openid, http->https avatar upgrade, no email, auto-imported nickname
    const qFlow = await startAuthFlow(env, "/");
    const qStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/qq/start?${new URLSearchParams({ challenge: qFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const qAuthUrl = new URL(qStart.headers.get("Location"));
    assert.equal(qAuthUrl.origin, "https://graph.qq.com");
    const qCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/qq?${new URLSearchParams({ state: qAuthUrl.searchParams.get("state"), code: "qq-code" })}`,
        {
          headers: { Cookie: getCookie(qStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.equal(qCb.status, 303);
    const { pendingOAuth: qq } = await pendingBootstrap(env, qCb);
    await createPendingAccount(env, qCb, {
      username: "qq_reader",
      nickname: qq.nickname,
      emailChoice: "skip",
    });
    const qqUser = db.sqlite
      .prepare(
        `
      SELECT u.name, u.nickname, u.avatar_url, u.email, i.provider_user_id, i.login
      FROM users u JOIN identities i ON i.user_id = u.id
      WHERE i.provider = 'qq'
    `,
      )
      .get();
    assert.equal(qqUser.provider_user_id, "QQ_OPENID_123");
    assert.equal(qqUser.name, "QQ小森");
    assert.equal(qqUser.nickname, "QQ小森");
    assert.equal(qqUser.email, null);
    assert.equal(
      qqUser.avatar_url,
      "https://thirdqq.qlogo.cn/g?b=oidb&k=abc&s=100",
    );

    // 6. WeChat link to existing Google user + WeChat empty-code cancel -> denied + unlink
    const wxLinkStart = await website.fetch(
      new Request(`${SITE}/auth/link/wechat?return=%2Faccount%2Fsecurity`, {
        headers: { Cookie: gSiteCookie },
      }),
      env,
    );
    assert.equal(wxLinkStart.status, 303);
    const wxAuthStart = await auth.fetch(
      new Request(wxLinkStart.headers.get("Location")),
      env,
    );
    assert.equal(wxAuthStart.status, 303);
    const wxAuthUrl = new URL(wxAuthStart.headers.get("Location"));
    assert.equal(wxAuthUrl.origin, "https://open.weixin.qq.com");
    assert.equal(wxAuthUrl.hash, "#wechat_redirect");

    // Link succeeds and redirects with auth_linked=wechat without overwriting Google profile or avatar
    const wxLinkCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/wechat?${new URLSearchParams({ state: wxAuthUrl.searchParams.get("state"), code: "wx-code" })}`,
        {
          headers: { Cookie: getCookie(wxAuthStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.equal(wxLinkCb.status, 303);
    assert.equal(
      wxLinkCb.headers.get("Location"),
      `${SITE}/account/security?auth_linked=wechat`,
    );
    const linkedWx = db.sqlite
      .prepare(
        "SELECT provider_user_id, login FROM identities WHERE user_id = ? AND provider = 'wechat'",
      )
      .get(gRow.id);
    assert.equal(linkedWx.provider_user_id, "wx-union-1");
    assert.equal(linkedWx.login, "小森");
    const googleAfterLink = db.sqlite
      .prepare("SELECT nickname, location, avatar_url FROM users WHERE id = ?")
      .get(gRow.id);
    assert.deepEqual(
      { ...googleAfterLink },
      {
        nickname: "Alice Custom",
        location: "",
        avatar_url: "https://lh3.googleusercontent.com/a/test-avatar=s96-c",
      },
    );

    // Removed manual profile/avatar sync endpoints return 404
    const removedProfileSync = await website.fetch(
      new Request(`${SITE}/api/account/profile/sync/google`, {
        method: "POST",
        headers: { Origin: SITE, Cookie: gSiteCookie },
      }),
      env,
    );
    assert.equal(removedProfileSync.status, 404);
    const removedAvatarSync = await website.fetch(
      new Request(`${SITE}/api/account/avatar/sync/wechat`, {
        method: "POST",
        headers: { Origin: SITE, Cookie: gSiteCookie },
      }),
      env,
    );
    assert.equal(removedAvatarSync.status, 404);

    // Unlink WeChat works cleanly, then fresh WeChat registration auto-imports nickname, location & avatar
    const unlinkWx = await website.fetch(
      new Request(`${SITE}/api/account/identities/wechat`, {
        method: "DELETE",
        headers: { Origin: SITE, Cookie: gSiteCookie },
      }),
      env,
    );
    assert.equal(unlinkWx.status, 200);

    const wxRegStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/wechat/start?${new URLSearchParams({ challenge: gFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const wxRegAuthUrl = new URL(wxRegStart.headers.get("Location"));
    const wxRegCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/wechat?${new URLSearchParams({ state: wxRegAuthUrl.searchParams.get("state"), code: "wx-reg-code" })}`,
        {
          headers: { Cookie: getCookie(wxRegStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.equal(wxRegCb.status, 303);
    const { pendingOAuth: wechat } = await pendingBootstrap(env, wxRegCb);
    await createPendingAccount(env, wxRegCb, {
      username: "wx_reader",
      nickname: wechat.nickname,
      emailChoice: "skip",
    });
    const wxRegUser = db.sqlite
      .prepare(
        `
      SELECT u.nickname, u.location, u.avatar_url
      FROM users u JOIN identities i ON i.user_id = u.id
      WHERE i.provider = 'wechat' AND i.provider_user_id = 'wx-union-1'
    `,
      )
      .get();
    assert.deepEqual(
      { ...wxRegUser },
      {
        nickname: "小森",
        location: "中国 上海",
        avatar_url: "https://thirdwx.qlogo.cn/mmopen/abc/132",
      },
    );

    // WeChat cancel without code maps to denied
    const wxCancelStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/wechat/start?${new URLSearchParams({ challenge: gFlow.challenge, return: "/" })}`,
      ),
      env,
    );
    const wxCancelCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/wechat?${new URLSearchParams({ state: new URL(wxCancelStart.headers.get("Location")).searchParams.get("state") })}`,
        {
          headers: { Cookie: getCookie(wxCancelStart, COOKIE.oauth) },
        },
      ),
      env,
    );
    assert.match(wxCancelCb.headers.get("Location"), /auth_error=denied/);
  } finally {
    globalThis.fetch = originalFetch;
    resetProviderCachesForTests();
    db.sqlite.close();
  }
});

test("multi-account session vault: preserve accounts, instant switch, single-account logout, cap eviction & remote revocation", async () => {
  const { db, env } = await createAuthEnv();
  try {
    // 1. Register 6 distinct verified accounts (only signing in sequentially on one browser vault)
    const users = [];
    for (let index = 1; index <= 6; index++) {
      const reg = await registerLocalVerified(env, {
        username: `multi_u${index}`,
        email: `u${index}@example.com`,
        password: `strong-pass-user-${index}`,
      });
      users.push((await reg.json()).user);
    }

    // 2. Sign in Account 1 on browser vault -> redeem website cookie for Account 1
    const flow1 = await startAuthFlow(env, "/account");
    const login1 = await auth.fetch(
      authJson("/api/login", {
        identifier: "multi_u1",
        password: "strong-pass-user-1",
        challenge: flow1.challenge,
        returnTo: flow1.returnTo,
      }),
      env,
    );
    assert.equal(login1.status, 200);
    let vaultCookie = getCookie(login1, COOKIE.center);
    assert.equal(cookieValue(vaultCookie).split(".").length, 1);
    const site1Res = await website.fetch(
      new Request((await login1.json()).redirectTo, {
        headers: { Cookie: flow1.flowCookie },
      }),
      env,
    );
    const site1Cookie = getCookie(site1Res, COOKIE.site);
    assert.equal(
      (await findSession(env, cookieValue(site1Cookie))).username,
      "multi_u1",
    );

    // 3. Switch / add Account 2 while carrying vaultCookie -> BOTH Account 2 (active) & Account 1 preserved!
    const flow2 = await startAuthFlow(env, "/blog");
    const login2 = await auth.fetch(
      authJson(
        "/api/login",
        {
          identifier: "multi_u2",
          password: "strong-pass-user-2",
          challenge: flow2.challenge,
          returnTo: flow2.returnTo,
        },
        vaultCookie,
      ),
      env,
    );
    assert.equal(login2.status, 200);
    vaultCookie = getCookie(login2, COOKIE.center);
    assert.equal(cookieValue(vaultCookie).split(".").length, 2);

    // Redeeming Account 2's grant revokes Account 1's website cookie ONLY, preserving Account 1 in center vault
    const site2Res = await website.fetch(
      new Request((await login2.json()).redirectTo, {
        headers: { Cookie: [flow2.flowCookie, site1Cookie].join("; ") },
      }),
      env,
    );
    const site2Cookie = getCookie(site2Res, COOKIE.site);
    assert.equal(await findSession(env, cookieValue(site1Cookie)), null);
    assert.equal(
      (await findSession(env, cookieValue(site2Cookie))).username,
      "multi_u2",
    );

    // Bootstrap lists both accounts in order with Account 2 current
    const boot2 = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: vaultCookie },
        }),
        env,
      )
    ).json();
    assert.equal(boot2.maxAccounts, 5);
    assert.equal(boot2.session.username, "multi_u2");
    assert.deepEqual(
      boot2.accounts.map((a) => ({ username: a.username, current: a.current })),
      [
        { username: "multi_u2", current: true },
        { username: "multi_u1", current: false },
      ],
    );

    // 4. Instant 1-click switch back to Account 1 via /api/session/switch (no password needed!)
    const flowBack = await startAuthFlow(env, "/account");
    const switchBack = await auth.fetch(
      authJson(
        "/api/session/switch",
        {
          userId: users[0].id,
          challenge: flowBack.challenge,
          returnTo: flowBack.returnTo,
        },
        vaultCookie,
      ),
      env,
    );
    assert.equal(switchBack.status, 200);
    vaultCookie = getCookie(switchBack, COOKIE.center);
    const siteBackRes = await website.fetch(
      new Request((await switchBack.json()).redirectTo, {
        headers: { Cookie: [flowBack.flowCookie, site2Cookie].join("; ") },
      }),
      env,
    );
    const siteBackCookie = getCookie(siteBackRes, COOKIE.site);
    assert.equal(await findSession(env, cookieValue(site2Cookie)), null);
    assert.equal(
      (await findSession(env, cookieValue(siteBackCookie))).username,
      "multi_u1",
    );

    // Cannot switch to an account not signed in on this browser (Account 6)
    const switchForbidden = await auth.fetch(
      authJson("/api/session/switch", { userId: users[5].id }, vaultCookie),
      env,
    );
    assert.equal(switchForbidden.status, 401);

    // 5. Re-logging in as Account 1 deduplicates instead of creating duplicate slot
    const flowRelogin = await startAuthFlow(env, "/account");
    const relogin1 = await auth.fetch(
      authJson(
        "/api/login",
        {
          identifier: "multi_u1",
          password: "strong-pass-user-1",
          challenge: flowRelogin.challenge,
          returnTo: flowRelogin.returnTo,
        },
        vaultCookie,
      ),
      env,
    );
    assert.equal(relogin1.status, 200);
    vaultCookie = getCookie(relogin1, COOKIE.center);
    assert.equal(cookieValue(vaultCookie).split(".").length, 2);
    const siteReloginRes = await website.fetch(
      new Request((await relogin1.json()).redirectTo, {
        headers: {
          Cookie: [flowRelogin.flowCookie, siteBackCookie].join("; "),
        },
      }),
      env,
    );
    const siteReloginCookie = getCookie(siteReloginRes, COOKIE.site);

    // 6. Main-site logout signs out ONLY active Account 1, leaves Account 2 saved with no active pointer (.TOKEN_2)
    const siteLogout = await website.fetch(
      new Request(`${SITE}/api/auth/logout`, {
        method: "POST",
        headers: { Origin: SITE, Cookie: siteReloginCookie },
      }),
      env,
    );
    assert.equal(siteLogout.status, 200);
    const { logoutUrl } = await siteLogout.json();
    const centerLogout = await auth.fetch(
      new Request(`${logoutUrl}?return=%2F`, {
        headers: { Cookie: vaultCookie },
      }),
      env,
    );
    assert.equal(centerLogout.status, 303);
    vaultCookie = getCookie(centerLogout, COOKIE.center);
    assert.ok(cookieValue(vaultCookie).startsWith("."));

    const bootAfterLogout = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: vaultCookie },
        }),
        env,
      )
    ).json();
    assert.equal(bootAfterLogout.session, null);
    assert.deepEqual(
      bootAfterLogout.accounts.map((a) => ({
        username: a.username,
        current: a.current,
      })),
      [{ username: "multi_u2", current: false }],
    );

    // 7. Adding up to 6 accounts caps vault at 5 and evicts the oldest non-active entry (Account 2)
    for (const idx of [3, 4, 5, 6, 1]) {
      const res = await auth.fetch(
        authJson(
          "/api/login",
          { identifier: `multi_u${idx}`, password: `strong-pass-user-${idx}` },
          vaultCookie,
        ),
        env,
      );
      assert.equal(res.status, 200);
      vaultCookie = getCookie(res, COOKIE.center);
    }
    const bootCapped = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: vaultCookie },
        }),
        env,
      )
    ).json();
    assert.equal(bootCapped.accounts.length, 5);
    assert.deepEqual(
      bootCapped.accounts.map((a) => a.username),
      ["multi_u1", "multi_u6", "multi_u5", "multi_u4", "multi_u3"],
    );

    // 8. Remote password reset on Account 6 invalidates it in vault & bootstrap auto-prunes dirty cookie
    await auth.fetch(
      authJson("/api/forgot-password", { email: "u6@example.com" }),
      env,
    );
    const outboxItems = (
      await (await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)).json()
    ).items;
    const resetCode6 = outboxItems.find(
      (item) =>
        item.kind === "password_reset" &&
        item.email === "u6@example.com" &&
        !item.used,
    )?.code;
    assert.ok(resetCode6);
    const resetRes6 = await auth.fetch(
      authJson("/api/reset-password", {
        email: "u6@example.com",
        code: resetCode6,
        password: "brand-new-password-6",
      }),
      env,
    );
    assert.equal(resetRes6.status, 200);

    const bootPrunedRes = await auth.fetch(
      new Request(`${AUTH}/api/bootstrap`, {
        headers: { Cookie: vaultCookie },
      }),
      env,
    );
    const prunedCookie = getCookie(bootPrunedRes, COOKIE.center);
    assert.ok(prunedCookie);
    vaultCookie = prunedCookie;
    const bootPruned = await bootPrunedRes.json();
    assert.deepEqual(
      bootPruned.accounts.map((a) => a.username),
      ["multi_u1", "multi_u5", "multi_u4", "multi_u3"],
    );

    // 9. Remove single account (non-active Account 5) keeps Account 1 active; remove active Account 1 leaves others inactive
    const removeU5 = await auth.fetch(
      authJson("/api/session/remove", { userId: users[4].id }, vaultCookie),
      env,
    );
    assert.equal(removeU5.status, 200);
    assert.equal((await removeU5.json()).remainingCount, 3);
    vaultCookie = getCookie(removeU5, COOKIE.center);
    assert.equal(cookieValue(vaultCookie).startsWith("."), false);

    const removeU1 = await auth.fetch(
      authJson("/api/session/remove", { userId: users[0].id }, vaultCookie),
      env,
    );
    assert.equal(removeU1.status, 200);
    assert.equal((await removeU1.json()).remainingCount, 2);
    vaultCookie = getCookie(removeU1, COOKIE.center);
    assert.equal(cookieValue(vaultCookie).startsWith("."), true);

    // 10. Sign out all revokes every remaining account and clears __Host-mori-center
    const logoutAll = await auth.fetch(
      authJson("/api/session/logout-all", {}, vaultCookie),
      env,
    );
    assert.equal(logoutAll.status, 200);
    assert.match(
      logoutAll.headers.getSetCookie().join("; "),
      /__Host-mori-center=;\s*Path=\/;\s*Max-Age=0/,
    );
    const bootEmpty = await (
      await auth.fetch(
        new Request(`${AUTH}/api/bootstrap`, {
          headers: { Cookie: vaultCookie },
        }),
        env,
      )
    ).json();
    assert.equal(bootEmpty.session, null);
    assert.deepEqual(bootEmpty.accounts, []);
  } finally {
    db.sqlite.close();
  }
});

test("multi-slot __Host-mori-flow isolates concurrent login tabs without weakening grant CSRF or replay checks", async () => {
  const { db, env } = await createAuthEnv();
  try {
    await registerLocalVerified(env, {
      username: "flow_tab_user",
      email: "flow-tabs@example.com",
      password: "copper-brook-81",
    });

    // 1. Tab A initiates login -> flowA
    const resA = await website.fetch(
      new Request(
        `${SITE}/auth/login?${new URLSearchParams({ return: "/account" })}`,
      ),
      env,
    );
    assert.equal(resA.status, 303);
    let flowCookie = getCookie(resA, COOKIE.flow);
    const flowA = cookieValue(flowCookie);
    const challengeA = new URL(resA.headers.get("Location")).searchParams.get(
      "challenge",
    );
    assert.ok(flowA && challengeA);

    // 2. Tab B concurrently initiates login -> appends flowB without overwriting flowA
    const resB = await website.fetch(
      new Request(
        `${SITE}/auth/login?${new URLSearchParams({ return: "/novel" })}`,
        {
          headers: { Cookie: flowCookie },
        },
      ),
      env,
    );
    assert.equal(resB.status, 303);
    flowCookie = getCookie(resB, COOKIE.flow);
    const flowTokensAfterB = cookieValue(flowCookie).split(".");
    assert.equal(flowTokensAfterB.length, 2);
    assert.equal(flowTokensAfterB[1], flowA);
    const flowB = flowTokensAfterB[0];
    const challengeB = new URL(resB.headers.get("Location")).searchParams.get(
      "challenge",
    );
    assert.ok(flowB && challengeB && flowB !== flowA);

    // 3. A failed /auth/complete (bad grant) redirects to /?auth_error=grant and does NOT wipe flowCookie
    const failedComplete = await website.fetch(
      new Request(`${SITE}/auth/complete?grant=${"a".repeat(43)}`, {
        headers: { Cookie: flowCookie },
      }),
      env,
    );
    assert.equal(failedComplete.status, 303);
    assert.equal(
      failedComplete.headers.get("Location"),
      `${SITE}/?auth_error=grant`,
    );
    assert.equal(getCookie(failedComplete, COOKIE.site), null);
    assert.equal(getCookie(failedComplete, COOKIE.flow), null);

    // 4. Tab A signs in with challengeA
    const loginA = await auth.fetch(
      authJson("/api/login", {
        identifier: "flow_tab_user",
        password: "copper-brook-81",
        challenge: challengeA,
        returnTo: "/account",
      }),
      env,
    );
    assert.equal(loginA.status, 200);
    const centerCookieA = getCookie(loginA, COOKIE.center);
    const { redirectTo: completeUrlA } = await loginA.json();
    assert.match(completeUrlA, /^https:\/\/komori\.cc\/auth\/complete\?grant=/);

    // 5. Wrong browser cannot redeem Tab A's grant and does not consume it
    const wrongBrowser = await website.fetch(
      new Request(completeUrlA, {
        headers: { Cookie: `${COOKIE.flow}=${"b".repeat(43)}` },
      }),
      env,
    );
    assert.equal(wrongBrowser.status, 303);
    assert.equal(
      wrongBrowser.headers.get("Location"),
      `${SITE}/?auth_error=grant`,
    );
    assert.equal(getCookie(wrongBrowser, COOKIE.site), null);

    // 6. Tab A redeems grant with combined flowCookie -> succeeds and keeps flowB intact
    const completeA = await website.fetch(
      new Request(completeUrlA, { headers: { Cookie: flowCookie } }),
      env,
    );
    assert.equal(completeA.status, 303);
    assert.equal(completeA.headers.get("Location"), `${SITE}/account`);
    const siteCookieA = getCookie(completeA, COOKIE.site);
    assert.ok(siteCookieA);
    flowCookie = getCookie(completeA, COOKIE.flow);
    assert.equal(cookieValue(flowCookie), flowB);

    // 7. Replaying Tab A's grant is strictly rejected
    const replayA = await website.fetch(
      new Request(completeUrlA, {
        headers: { Cookie: `${COOKIE.flow}=${flowA}.${flowB}` },
      }),
      env,
    );
    assert.equal(replayA.status, 303);
    assert.equal(replayA.headers.get("Location"), `${SITE}/?auth_error=grant`);
    assert.equal(getCookie(replayA, COOKIE.site), null);

    // 8. Logout in another tab clears COOKIE.site without wiping Tab B's pending flowB
    const logoutRes = await website.fetch(
      new Request(`${SITE}/api/auth/logout`, {
        method: "POST",
        headers: { Origin: SITE, Cookie: `${siteCookieA}; ${flowCookie}` },
      }),
      env,
    );
    assert.equal(logoutRes.status, 200);
    assert.equal(getCookie(logoutRes, COOKIE.flow), null);

    // 9. Tab B signs in with challengeB and redeems cleanly -> clears empty COOKIE.flow
    const loginB = await auth.fetch(
      authJson(
        "/api/login",
        {
          identifier: "flow_tab_user",
          password: "copper-brook-81",
          challenge: challengeB,
          returnTo: "/novel",
        },
        centerCookieA,
      ),
      env,
    );
    assert.equal(loginB.status, 200);
    const { redirectTo: completeUrlB } = await loginB.json();
    const completeB = await website.fetch(
      new Request(completeUrlB, { headers: { Cookie: flowCookie } }),
      env,
    );
    assert.equal(completeB.status, 303);
    assert.equal(completeB.headers.get("Location"), `${SITE}/novel`);
    assert.ok(getCookie(completeB, COOKIE.site));
    assert.match(
      completeB.headers.getSetCookie().join("; "),
      /__Host-mori-flow=;\s*Path=\/;\s*Max-Age=0/,
    );
  } finally {
    db.sqlite.close();
  }
});

test("auth-guarded return routes fall back to site home when exiting unauthenticated or logging out", async () => {
  for (const guarded of [
    "/account",
    "/account/",
    "/account?tab=1",
    "/account/security?verifyEmail=1#email",
    "/admin",
    "/admin/",
    "/admin/users?q=mori",
    "/ADMIN/Site-Config",
  ]) {
    assert.equal(isAuthGuardedPath(guarded), true, guarded);
    assert.equal(resolveSafeReturnPath(guarded), "/", guarded);
    assert.equal(
      resolveSafeReturnPath(guarded, { allowGuarded: true }),
      guarded,
      guarded,
    );
  }

  for (const safe of [
    "/",
    "/blog/hello-world?page=2#comments",
    "/novel/vol-1/ch-1",
    "/games/avalon?room=ABCD1234",
    "/accounting",
  ]) {
    assert.equal(isAuthGuardedPath(safe), false, safe);
    assert.equal(resolveSafeReturnPath(safe), safe, safe);
    assert.equal(
      resolveSafeReturnPath(safe, { allowGuarded: true }),
      safe,
      safe,
    );
  }

  for (const invalid of [
    "",
    "//evil.example/account",
    "https://evil.example/blog",
    "/\\evil",
  ]) {
    assert.equal(isAuthGuardedPath(invalid), false, invalid);
    assert.equal(resolveSafeReturnPath(invalid), "/", invalid);
    assert.equal(
      resolveSafeReturnPath(invalid, { allowGuarded: true }),
      "/",
      invalid,
    );
  }

  const { db, env } = await createAuthEnv();
  try {
    const fromAccount = await auth.fetch(
      new Request(
        `${AUTH}/logout?return=${encodeURIComponent("/account/security?verifyEmail=1")}`,
      ),
      env,
    );
    assert.equal(fromAccount.status, 303);
    assert.equal(fromAccount.headers.get("Location"), `${SITE}/`);

    const fromAdmin = await auth.fetch(
      new Request(
        `${AUTH}/logout?return=${encodeURIComponent("/admin/users")}`,
      ),
      env,
    );
    assert.equal(fromAdmin.status, 303);
    assert.equal(fromAdmin.headers.get("Location"), `${SITE}/`);

    const fromBlog = await auth.fetch(
      new Request(
        `${AUTH}/logout?return=${encodeURIComponent("/blog/hello#comments")}`,
      ),
      env,
    );
    assert.equal(fromBlog.status, 303);
    assert.equal(
      fromBlog.headers.get("Location"),
      `${SITE}/blog/hello#comments`,
    );
  } finally {
    db.sqlite.close();
  }
});

test("disabled accounts surface disabledAt & reason across login, passkey, OAuth, reset, vault and active site sessions without leaking on wrong credentials", async () => {
  const { db, env } = await createAuthEnv({
    MORI_CONTACT_EMAIL: "support@komori.cc",
    QQ_CLIENT_ID: "test-qq-id",
    QQ_CLIENT_SECRET: "test-qq-secret",
  });
  const originalFetch = globalThis.fetch;
  try {
    // 1. Register user, verify email, link passkey + QQ identity, redeem site session
    const reg = await registerLocalVerified(env, {
      email: "disabled-case@example.com",
      password: "velvet-cedar-48",
      username: "disabled_case",
      nickname: "Disabled Case",
    });
    const centerCookie = getCookie(reg, COOKIE.center);
    assert.ok(centerCookie);
    const flow1 = await startAuthFlow(env, "/account");
    const cont1 = await auth.fetch(
      authJson(
        "/api/session/continue",
        { challenge: flow1.challenge, returnTo: flow1.returnTo },
        centerCookie,
      ),
      env,
    );
    const { redirectTo: regRedirect } = await cont1.json();
    const complete1 = await website.fetch(
      new Request(regRedirect, { headers: { Cookie: flow1.flowCookie } }),
      env,
    );
    assert.equal(complete1.status, 303);
    const siteCookie = getCookie(complete1, COOKIE.site);
    assert.ok(siteCookie);

    const vpk = createVirtualPasskey("komori.cc");
    const regOptRes = await website.fetch(
      new Request(`${SITE}/api/account/passkeys/register/options`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
    );
    const regOpt = await regOptRes.json();
    const regVerRes = await website.fetch(
      new Request(`${SITE}/api/account/passkeys/register/verify`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          challengeId: regOpt.challengeId,
          response: vpk.register(regOpt.options.challenge, SITE),
          name: "Test Key",
        }),
      }),
      env,
    );
    assert.equal(regVerRes.status, 201);

    const userRow = db.sqlite
      .prepare("SELECT id FROM users WHERE username = 'disabled_case'")
      .get();
    db.sqlite
      .prepare(
        "INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('qq', 'qq-disabled-01', ?, 'qq_disabled')",
      )
      .run(userRow.id);

    // Issue password-reset OTP while user is STILL active (to test disabling before confirm)
    const forgotActive = await auth.fetch(
      authJson("/api/forgot-password", { email: "disabled-case@example.com" }),
      env,
    );
    assert.equal(forgotActive.status, 200);
    const outbox = await (
      await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)
    ).json();
    const resetOtp = outbox.items.find(
      (item) =>
        item.kind === "password_reset" &&
        item.email === "disabled-case@example.com" &&
        !item.used,
    )?.code;
    assert.ok(resetOtp);

    // 2. Disable account with timestamp & reason and revoke sessions
    const disabledAt = Date.now() - 120_000;
    const disabledReason = "测试禁用理由：多次异常操作";
    db.sqlite
      .prepare(
        "UPDATE users SET status = 'disabled', disabled_at = ?, disabled_reason = ?, avatar_url = '/api/avatar/disabled-case.webp' WHERE id = ?",
      )
      .run(disabledAt, disabledReason, userRow.id);
    db.sqlite
      .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ?")
      .run(disabledAt, userRow.id);
    const uid = db.sqlite
      .prepare("SELECT uid FROM users WHERE id = ?")
      .get(userRow.id).uid;
    const expectedSiteAccount = {
      uid,
      displayName: "Disabled Case",
      username: "disabled_case",
      login: null,
      email: "disabled-case@example.com",
      avatarUrl: "/api/avatar/disabled-case.webp",
    };
    const expectedCenterAccount = {
      ...expectedSiteAccount,
      avatarUrl: `${SITE}/api/avatar/disabled-case.webp`,
    };

    // 3. Active site session check: returns 401 ACCOUNT_DISABLED + metadata + clears site cookie
    const midSession = await website.fetch(
      new Request(`${SITE}/api/auth/session`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(midSession.status, 401);
    assert.deepEqual(await midSession.json(), {
      profile: null,
      error: "ACCOUNT_DISABLED",
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedSiteAccount,
    });
    assert.match(
      midSession.headers.getSetCookie().join("; "),
      /__Host-mori-session=;\s*Path=\/;\s*Max-Age=0/,
    );

    // 4. Auth-center vault bootstrap: returns disabledNotice once + clears dead center cookie
    const vaultBoot = await auth.fetch(
      new Request(`${AUTH}/api/bootstrap`, {
        headers: { Cookie: centerCookie },
      }),
      env,
    );
    assert.equal(vaultBoot.status, 200);
    const vaultBody = await vaultBoot.json();
    assert.deepEqual(vaultBody.disabledNotice, {
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedCenterAccount,
    });
    assert.equal(vaultBody.contactEmail, "support@komori.cc");
    assert.equal(vaultBody.session, null);
    assert.match(
      vaultBoot.headers.getSetCookie().join("; "),
      /__Host-mori-center=;\s*Path=\/;\s*Max-Age=0/,
    );

    // 5. Password login: wrong password must NOT leak disabled status; correct password returns full details
    const wrongPass = await auth.fetch(
      authJson("/api/login", {
        identifier: "disabled_case",
        password: "wrong-password-99",
      }),
      env,
    );
    assert.equal(wrongPass.status, 401);
    assert.equal((await wrongPass.json()).error, "INVALID_CREDENTIALS");

    const rightPass = await auth.fetch(
      authJson("/api/login", {
        identifier: "disabled_case",
        password: "velvet-cedar-48",
      }),
      env,
    );
    assert.equal(rightPass.status, 403);
    assert.deepEqual(await rightPass.json(), {
      error: "ACCOUNT_DISABLED",
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedCenterAccount,
    });

    // 6. Passkey login: valid signature returns 403 ACCOUNT_DISABLED + details; forged signature stays 401
    const pkOpt1 = await (
      await auth.fetch(
        authJson("/api/passkeys/login/options", {
          identifier: "disabled_case",
        }),
        env,
      )
    ).json();
    assert.equal(pkOpt1.options.allowCredentials.length, 1);
    const pkBad = await auth.fetch(
      authJson("/api/passkeys/login/verify", {
        challengeId: pkOpt1.challengeId,
        response: vpk.authenticate("wrong-challenge", AUTH),
      }),
      env,
    );
    assert.equal(pkBad.status, 401);
    assert.equal((await pkBad.json()).error, "PASSKEY_VERIFICATION_FAILED");

    const pkOpt2 = await (
      await auth.fetch(authJson("/api/passkeys/login/options", {}), env)
    ).json();
    const pkValid = await auth.fetch(
      authJson("/api/passkeys/login/verify", {
        challengeId: pkOpt2.challengeId,
        response: vpk.authenticate(pkOpt2.options.challenge, AUTH),
      }),
      env,
    );
    assert.equal(pkValid.status, 403);
    assert.deepEqual(await pkValid.json(), {
      error: "ACCOUNT_DISABLED",
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedCenterAccount,
    });

    // 7. Forgot-password send stays uniform 200; confirm with previously issued OTP returns 403 ACCOUNT_DISABLED
    const resetConfirm = await auth.fetch(
      authJson("/api/reset-password", {
        email: "disabled-case@example.com",
        code: resetOtp,
        password: "harbor-maple-93",
      }),
      env,
    );
    assert.equal(resetConfirm.status, 403);
    assert.deepEqual(await resetConfirm.json(), {
      error: "ACCOUNT_DISABLED",
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedCenterAccount,
    });

    // 8. Third-party OAuth callback redirects to /login?disabled=<opaque> and bootstrap consumes it once
    const oauthFlow = await startAuthFlow(env, "/blog");
    const oauthStart = await auth.fetch(
      new Request(
        `${AUTH}/oauth/qq/start?${new URLSearchParams({ challenge: oauthFlow.challenge, return: "/blog" })}`,
      ),
      env,
    );
    assert.equal(oauthStart.status, 303);
    const oauthCookie = getCookie(oauthStart, COOKIE.oauth);
    const oauthState = new URL(
      oauthStart.headers.get("Location"),
    ).searchParams.get("state");
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("oauth2.0/token")) {
        return Response.json({ access_token: "qq-access-token" });
      }
      if (url.includes("oauth2.0/me")) {
        return Response.json({ openid: "qq-disabled-01", unionid: "" });
      }
      if (url.includes("get_user_info")) {
        return Response.json({
          ret: 0,
          nickname: "QQ Disabled",
          figureurl_qq_2: "",
        });
      }
      return originalFetch(input);
    };
    const oauthCb = await auth.fetch(
      new Request(
        `${AUTH}/callback/qq?${new URLSearchParams({ state: oauthState, code: "qq-code" })}`,
        {
          headers: { Cookie: oauthCookie },
        },
      ),
      env,
    );
    assert.equal(oauthCb.status, 303);
    const disabledLoc = new URL(oauthCb.headers.get("Location"));
    assert.equal(disabledLoc.origin, AUTH);
    assert.equal(disabledLoc.pathname, "/auth-center/login");
    assert.equal(disabledLoc.searchParams.get("return"), "/blog");
    const noticeId = disabledLoc.searchParams.get("disabled");
    assert.ok(noticeId);

    const firstBoot = await auth.fetch(
      new Request(
        `${AUTH}/api/bootstrap?${new URLSearchParams({ challenge: oauthFlow.challenge, disabled: noticeId })}`,
      ),
      env,
    );
    assert.deepEqual((await firstBoot.json()).disabledNotice, {
      disabledAt,
      disabledUntil: null,
      disabledReason,
      account: expectedCenterAccount,
    });

    const replayBoot = await auth.fetch(
      new Request(
        `${AUTH}/api/bootstrap?${new URLSearchParams({ challenge: oauthFlow.challenge, disabled: noticeId })}`,
      ),
      env,
    );
    assert.equal((await replayBoot.json()).disabledNotice, null);
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("contact-mail builders pre-fill RFC 6068 mailto links per feedback channel", async () => {
  const zh = JSON.parse(
    await readFile("src/i18n/messages/zh-CN/common.json", "utf8"),
  );
  const t = (key, params = {}) => {
    const raw = key.split(".").reduce((acc, part) => acc?.[part], zh);
    assert.equal(typeof raw, "string", `missing i18n key: ${key}`);
    return raw.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  };
  const date = (ms) => new Date(ms).toISOString();
  const parseMailto = (href) => {
    assert.ok(href.startsWith("mailto:"), `expected mailto URI: ${href}`);
    assert.ok(
      !href.includes("+"),
      `mailto query must use %20 instead of +: ${href}`,
    );
    const qIndex = href.indexOf("?");
    const recipient = qIndex === -1 ? href.slice(7) : href.slice(7, qIndex);
    const params =
      qIndex === -1
        ? {}
        : Object.fromEntries(
            href
              .slice(qIndex + 1)
              .split("&")
              .map((pair) => {
                const [k, v = ""] = pair.split("=");
                return [k, decodeURIComponent(v)];
              }),
          );
    return { recipient, ...params };
  };

  assert.equal(buildAccountDisabledMailHref({ recipient: "  ", t, date }), "");
  assert.equal(
    buildMailtoHref("issue@komori.cc", {
      subject: "Bug report",
      body: "Line 1\nLine 2",
    }),
    "mailto:issue@komori.cc?subject=Bug%20report&body=Line%201%0D%0ALine%202",
  );

  const disabledAt = Date.UTC(2026, 11, 17, 12, 30);
  const fullHref = buildAccountDisabledMailHref({
    recipient: "feedback@komori.cc",
    account: {
      uid: 53,
      displayName: "测试读者",
      username: "disabled_case",
      email: "disabled-case@example.com",
    },
    disabledAt,
    reason: "批量刷评",
    t,
    date,
  });
  assert.ok(
    fullHref.includes("%0D%0A"),
    "mailto body must use CRLF line breaks",
  );
  const disabledParsed = parseMailto(fullHref);
  assert.equal(disabledParsed.recipient, "feedback@komori.cc");
  assert.equal(disabledParsed.subject, "账号禁用申诉（53 · @disabled_case）");
  assert.equal(
    disabledParsed.body,
    [
      "您好，我的账号已被禁用，希望能协助核查：",
      [
        "账号名称：测试读者",
        "账号 UID：53",
        "用户名：@disabled_case",
        "绑定邮箱：disabled-case@example.com",
        "禁用类型：永久禁用",
        `处理时间：${new Date(disabledAt).toISOString()}`,
        "禁用理由：批量刷评",
      ].join("\r\n"),
      "补充说明：\r\n",
    ].join("\r\n\r\n"),
  );

  const disabledUntil = Date.UTC(2026, 11, 20, 12, 30);
  const tempDisabledParsed = parseMailto(
    buildAccountDisabledMailHref({
      recipient: "feedback@komori.cc",
      account: { uid: 53, username: "disabled_case" },
      disabledAt,
      disabledUntil,
      reason: "临时冷却",
      t,
      date,
    }),
  );
  assert.match(tempDisabledParsed.body, /禁用类型：临时禁用/);
  assert.match(
    tempDisabledParsed.body,
    new RegExp(`解禁时间：${new Date(disabledUntil).toISOString()}`),
  );

  const minimalDisabled = parseMailto(
    buildAccountDisabledMailHref({ recipient: "feedback@komori.cc", t, date }),
  );
  assert.equal(minimalDisabled.subject, "账号禁用申诉");
  assert.equal(
    minimalDisabled.body,
    "您好，我的账号已被禁用，希望能协助核查：\r\n\r\n补充说明：\r\n",
  );

  const novel = parseMailto(
    buildNovelAccessMailHref({
      recipient: "contact@komori.cc",
      account: {
        uid: 55,
        name: "林风",
        username: "linfeng",
        email: "lin@example.com",
      },
      t,
    }),
  );
  assert.equal(novel.recipient, "contact@komori.cc");
  assert.equal(novel.subject, "小说阅读权限申请（55 · @linfeng）");
  assert.match(novel.body, /账号 UID：55/);

  const maint = parseMailto(
    buildModuleMaintenanceMailHref({
      recipient: "contact@komori.cc",
      moduleName: "阿瓦隆",
      targetPath: "https://komori.cc/games/avalon",
      t,
    }),
  );
  assert.equal(maint.recipient, "contact@komori.cc");
  assert.equal(maint.subject, "模块维护咨询：阿瓦隆");
  assert.match(maint.body, /来源页面：https:\/\/komori\.cc\/games\/avalon/);

  const contact = parseMailto(
    buildSiteContactMailHref({
      recipient: "contact@komori.cc",
      pageUrl: "https://komori.cc/blog",
      t,
    }),
  );
  assert.equal(contact.recipient, "contact@komori.cc");
  assert.equal(contact.subject, "联系站长");

  const feedback = parseMailto(
    buildSiteFeedbackMailHref({
      recipient: "feedback@komori.cc",
      pageUrl: "https://komori.cc/",
      locale: "zh-CN",
      t,
    }),
  );
  assert.equal(feedback.recipient, "feedback@komori.cc");
  assert.equal(feedback.subject, "站点意见反馈");

  const bug = parseMailto(
    buildBugReportMailHref({
      recipient: "issue@komori.cc",
      pageUrl: "https://komori.cc/tools/image-converter",
      locale: "zh-CN",
      userAgent: "TestBrowser/1.0",
      t,
    }),
  );
  assert.equal(bug.recipient, "issue@komori.cc");
  assert.equal(bug.subject, "站点问题与 Bug 反馈");
  assert.match(bug.body, /浏览器环境：TestBrowser\/1\.0/);
  assert.match(bug.body, /复现步骤：/);

  const security = parseMailto(
    buildSecurityPrivacyMailHref({
      recipient: "security@komori.cc",
      pageUrl: "https://komori.cc/account/privacy",
      scope: "privacy",
      account: { uid: 55, username: "linfeng" },
      t,
    }),
  );
  assert.equal(security.recipient, "security@komori.cc");
  assert.equal(security.subject, "隐私与数据咨询（55 · @linfeng）");

  const copyright = parseMailto(
    buildCopyrightMailHref({
      recipient: "copyright@komori.cc",
      kind: "novel",
      title: "第一章",
      url: "https://komori.cc/novel/1",
      licenseLabel: "All Rights Reserved",
      t,
    }),
  );
  assert.equal(copyright.recipient, "copyright@komori.cc");
  assert.equal(copyright.subject, "版权与授权联系：第一章");
  assert.match(copyright.body, /内容类型：原创小说/);

  // formatRemainingDuration & normalizeDisabledUntil helpers
  assert.equal(formatRemainingDuration(0, t), "");
  assert.equal(formatRemainingDuration(15_000, t), "不足 1 分钟");
  assert.equal(formatRemainingDuration(12 * 60_000, t), "12 分钟");
  assert.equal(formatRemainingDuration(3 * 3_600_000, t), "3 小时");
  assert.equal(
    formatRemainingDuration(2 * 3_600_000 + 25 * 60_000, t),
    "2 小时 25 分钟",
  );
  assert.equal(formatRemainingDuration(4 * 86_400_000, t), "4 天");
  assert.equal(
    formatRemainingDuration(2 * 86_400_000 + 5 * 3_600_000, t),
    "2 天 5 小时",
  );

  const baseNow = 1_700_000_000_000;
  assert.deepEqual(normalizeDisabledUntil(null, baseNow), {
    ok: true,
    value: null,
  });
  assert.deepEqual(
    normalizeDisabledUntil(baseNow + DISABLED_DURATION_MIN_MS - 1, baseNow),
    { ok: false, error: "INVALID_DISABLED_UNTIL", reason: "too_soon" },
  );
  assert.deepEqual(
    normalizeDisabledUntil(baseNow + DISABLED_DURATION_MAX_MS + 1000, baseNow),
    { ok: false, error: "INVALID_DISABLED_UNTIL", reason: "too_far" },
  );
  assert.deepEqual(normalizeDisabledUntil(baseNow + 3_600_000.9, baseNow), {
    ok: false,
    error: "INVALID_DISABLED_UNTIL",
    reason: "format",
  });
  assert.deepEqual(normalizeDisabledUntil(baseNow + 3_600_000, baseNow), {
    ok: true,
    value: baseNow + 3_600_000,
  });
});

test("temporary disable keeps session in restricted mode, gates mutations, allows login & auto-expires", async () => {
  const { db, env } = await createAuthEnv({
    QQ_CLIENT_ID: "test-qq-id",
    QQ_CLIENT_SECRET: "test-qq-secret",
  });
  const originalFetch = globalThis.fetch;
  try {
    // 1. Register user with password + passkey + linked QQ identity
    const reg = await registerLocalVerified(env, {
      email: "temp-case@example.com",
      password: "velvet-cedar-48",
      username: "temp_case",
      nickname: "Temp Case",
    });
    const centerCookie = getCookie(reg, COOKIE.center);
    const flow1 = await startAuthFlow(env, "/account");
    const cont1 = await auth.fetch(
      authJson(
        "/api/session/continue",
        { challenge: flow1.challenge, returnTo: flow1.returnTo },
        centerCookie,
      ),
      env,
    );
    const complete1 = await website.fetch(
      new Request((await cont1.json()).redirectTo, {
        headers: { Cookie: flow1.flowCookie },
      }),
      env,
    );
    const siteCookie = getCookie(complete1, COOKIE.site);
    const siteToken = cookieValue(siteCookie);

    const vpk = createVirtualPasskey("komori.cc");
    const regOpt = await (
      await website.fetch(
        new Request(`${SITE}/api/account/passkeys/register/options`, {
          method: "POST",
          headers: {
            Origin: SITE,
            Cookie: siteCookie,
            "Content-Type": "application/json",
          },
          body: "{}",
        }),
        env,
      )
    ).json();
    assert.equal(
      (
        await website.fetch(
          new Request(`${SITE}/api/account/passkeys/register/verify`, {
            method: "POST",
            headers: {
              Origin: SITE,
              Cookie: siteCookie,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              challengeId: regOpt.challengeId,
              response: vpk.register(regOpt.options.challenge, SITE),
              name: "Temp Key",
            }),
          }),
          env,
        )
      ).status,
      201,
    );

    const userRow = db.sqlite
      .prepare("SELECT id FROM users WHERE username = 'temp_case'")
      .get();
    db.sqlite
      .prepare(
        "UPDATE users SET role = 'member', can_read_novel = 1 WHERE id = ?",
      )
      .run(userRow.id);
    db.sqlite
      .prepare(
        "INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('qq', 'qq-temp-01', ?, 'qq_temp')",
      )
      .run(userRow.id);
    // Add a second active device session so we can test revoking other devices while restricted
    db.sqlite
      .prepare(
        "INSERT INTO sessions VALUES ('other-temp-sess', ?, 'other-temp-fam', 'website', 'Safari', ?, ?, NULL)",
      )
      .run(userRow.id, Date.now(), Date.now() + 600_000);

    // Issue password-reset OTP while active
    await auth.fetch(
      authJson("/api/forgot-password", { email: "temp-case@example.com" }),
      env,
    );
    const outbox = await (
      await auth.fetch(new Request(`${AUTH}/dev/outbox`), env)
    ).json();
    const resetOtp = outbox.items.find(
      (item) =>
        item.kind === "password_reset" &&
        item.email === "temp-case@example.com" &&
        !item.used,
    )?.code;
    assert.ok(resetOtp);

    // 2. Temporarily disable user (2 hours) WITHOUT revoking sessions
    const disabledAt = Date.now() - 60_000;
    const disabledUntil = Date.now() + 2 * 3_600_000;
    const disabledReason = "临时冷却 2 小时";
    db.sqlite
      .prepare(
        "UPDATE users SET status = 'disabled', disabled_at = ?, disabled_until = ?, disabled_reason = ? WHERE id = ?",
      )
      .run(disabledAt, disabledUntil, disabledReason, userRow.id);

    // 3. GET /api/auth/session stays 200 (cookie NOT cleared), downgrades capabilities, includes restriction
    const restrictedSession = await website.fetch(
      new Request(`${SITE}/api/auth/session`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(restrictedSession.status, 200);
    assert.equal(restrictedSession.headers.getSetCookie().length, 0);
    const sessBody = await restrictedSession.json();
    assert.equal(sessBody.profile.username, "temp_case");
    assert.equal(sessBody.canReadNovel, false);
    assert.equal(sessBody.isAdmin, false);
    assert.equal(sessBody.isOwner, false);
    assert.deepEqual(sessBody.capabilities, []);
    assert.deepEqual(sessBody.restriction, {
      disabledAt,
      disabledUntil,
      disabledReason,
    });

    // 4. Option A: fresh password login & passkey login succeed into restricted session
    const pwLogin = await auth.fetch(
      authJson("/api/login", {
        identifier: "temp_case",
        password: "velvet-cedar-48",
      }),
      env,
    );
    assert.equal(pwLogin.status, 200);
    assert.ok(getCookie(pwLogin, COOKIE.center));

    const pkOpt = await (
      await auth.fetch(
        authJson("/api/passkeys/login/options", { identifier: "temp_case" }),
        env,
      )
    ).json();
    const pkLogin = await auth.fetch(
      authJson("/api/passkeys/login/verify", {
        challengeId: pkOpt.challengeId,
        response: vpk.authenticate(pkOpt.options.challenge, AUTH),
      }),
      env,
    );
    assert.equal(pkLogin.status, 200);

    // 5. Password reset is still blocked with 403 ACCOUNT_DISABLED + disabledUntil
    const blockedReset = await auth.fetch(
      authJson("/api/reset-password", {
        email: "temp-case@example.com",
        code: resetOtp,
        password: "harbor-maple-93",
      }),
      env,
    );
    assert.equal(blockedReset.status, 403);
    const resetBody = await blockedReset.json();
    assert.equal(resetBody.error, "ACCOUNT_DISABLED");
    assert.equal(resetBody.disabledUntil, disabledUntil);

    // 6. Account read/export/revoke-others ALLOWED; profile/password/delete BLOCKED with 403 ACCOUNT_DISABLED
    const accRead = await website.fetch(
      new Request(`${SITE}/api/account`, { headers: { Cookie: siteCookie } }),
      env,
    );
    assert.equal(accRead.status, 200);
    const accBody = await accRead.json();
    assert.equal(accBody.user.disabledUntil, disabledUntil);
    assert.deepEqual(accBody.restriction, {
      disabledAt,
      disabledUntil,
      disabledReason,
    });

    const accExport = await website.fetch(
      new Request(`${SITE}/api/account/export`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(accExport.status, 200);

    const revokeOthers = await website.fetch(
      new Request(`${SITE}/api/account/sessions/revoke-others`, {
        method: "POST",
        headers: { Origin: SITE, Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(revokeOthers.status, 200);
    assert.ok((await revokeOthers.json()).revokedCount >= 1);

    const blockedProfile = await website.fetch(
      new Request(`${SITE}/api/account/profile`, {
        method: "PATCH",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ nickname: "Sneaky" }),
      }),
      env,
    );
    assert.equal(blockedProfile.status, 403);
    assert.equal((await blockedProfile.json()).error, "ACCOUNT_DISABLED");

    const blockedPw = await website.fetch(
      new Request(`${SITE}/api/account/password`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: "velvet-cedar-48",
          newPassword: "harbor-maple-93",
        }),
      }),
      env,
    );
    assert.equal(blockedPw.status, 403);
    assert.equal((await blockedPw.json()).error, "ACCOUNT_DISABLED");

    const blockedDelete = await website.fetch(
      new Request(`${SITE}/api/account`, {
        method: "DELETE",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirm: "temp_case" }),
      }),
      env,
    );
    assert.equal(blockedDelete.status, 403);
    assert.equal((await blockedDelete.json()).error, "ACCOUNT_DISABLED");

    // 7. Novel, comments write, comment attachments, and account-identity game room all return 403 ACCOUNT_DISABLED
    const novelRes = await website.fetch(
      new Request(`${SITE}/api/novel/v1/chapters/001.md`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(novelRes.status, 403);
    assert.equal((await novelRes.json()).error, "ACCOUNT_DISABLED");

    const commentTarget = {
      scope: "article",
      ...discussionScopes.article,
      term: "/blog/demo",
      url: "https://komori.cc/blog/demo",
      privateRepository: false,
    };
    const commentEnv = {
      ...env,
      COMMENT_WRITE_LIMIT: {
        async limit() {
          return { success: true };
        },
      },
      COMMENT_READ_LIMIT: {
        async limit() {
          return { success: true };
        },
      },
    };
    const commentWrite = await handleComments(
      new Request(`${SITE}/api/comments?scope=article&target=demo`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "post",
          requestId: crypto.randomUUID(),
          body: "Should be blocked",
        }),
      }),
      commentEnv,
      siteToken,
      commentTarget,
    );
    assert.equal(commentWrite.status, 403);
    assert.equal(commentWrite.body.error, "ACCOUNT_DISABLED");
    assert.equal(commentWrite.body.disabledUntil, disabledUntil);

    const attachBlocked = await handleCommentAttachment(
      new Request(
        `${SITE}/api/comments/attachments?scope=article&target=demo`,
        {
          method: "POST",
          headers: { Origin: SITE },
        },
      ),
      commentEnv,
      siteToken,
      commentTarget,
    );
    assert.equal(attachBlocked.status, 403);
    assert.equal(attachBlocked.body.error, "ACCOUNT_DISABLED");

    // Games: account profile blocked with 403 ACCOUNT_DISABLED; anonymous profile allowed
    const gameEnv = {
      ...env,
      GAME_ROOMS: {
        getByName() {
          return {
            takeRateLimit: async () => true,
            create: async (code, gameType, profile, account) => ({
              code,
              gameType,
              profileSource: profile?.profileSource,
              account,
            }),
          };
        },
      },
    };
    const gameAccount = await handleGames(
      new Request(`${SITE}/games/rooms`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gameType: "avalon",
          profile: { profileSource: "account" },
        }),
      }),
      gameEnv,
    );
    assert.equal(gameAccount.status, 403);
    assert.equal((await gameAccount.json()).error, "ACCOUNT_DISABLED");

    const gameAnon = await handleGames(
      new Request(`${SITE}/games/rooms`, {
        method: "POST",
        headers: {
          Origin: SITE,
          Cookie: siteCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          gameType: "avalon",
          profile: { profileSource: "anonymous", avatarPreset: "leaf" },
        }),
      }),
      gameEnv,
    );
    assert.equal(gameAnon.status, 201);
    const anonPayload = await gameAnon.json();
    assert.equal(anonPayload.profileSource, "anonymous");
    assert.equal(anonPayload.account, null);

    // 8. Lazy auto-release when disabled_until <= now restores full capabilities automatically
    db.sqlite
      .prepare("UPDATE users SET disabled_until = ? WHERE id = ?")
      .run(Date.now() - 1000, userRow.id);
    const restoredSession = await website.fetch(
      new Request(`${SITE}/api/auth/session`, {
        headers: { Cookie: siteCookie },
      }),
      env,
    );
    assert.equal(restoredSession.status, 200);
    const restoredBody = await restoredSession.json();
    assert.equal(restoredBody.restriction, null);
    assert.equal(restoredBody.canReadNovel, true);
    const restoredRow = db.sqlite
      .prepare(
        "SELECT status, disabled_at, disabled_until, disabled_reason FROM users WHERE id = ?",
      )
      .get(userRow.id);
    assert.equal(restoredRow.status, "active");
    assert.equal(restoredRow.disabled_at, null);
    assert.equal(restoredRow.disabled_until, null);
    assert.equal(restoredRow.disabled_reason, "");
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("website proxy forwards site origin for same-origin public API GET/HEAD without relaxing cross-site or upgrade checks", async () => {
  const analyticsDb = database();
  analyticsDb.sqlite.exec(
    await readFile("migrations/analytics/0001_create_analytics.sql", "utf8"),
  );
  const observed = [];
  const apiEnv = {
    ALLOWED_ORIGIN: SITE,
    ANALYTICS_DB: analyticsDb,
  };
  const env = {
    MORI_SITE_ORIGIN: SITE,
    PUBLIC_API: {
      async fetch(req) {
        observed.push({
          path: new URL(req.url).pathname,
          origin: req.headers.get("Origin"),
        });
        if (new URL(req.url).pathname === "/analytics/stats") {
          return handleAnalyticsStats(req, apiEnv, SITE);
        }
        return Response.json({ ok: true });
      },
    },
  };

  try {
    const sameOriginRes = await website.fetch(
      new Request(`${SITE}/api/analytics/stats`, {
        headers: { "Sec-Fetch-Site": "same-origin" },
      }),
      env,
    );
    assert.equal(sameOriginRes.status, 200);
    assert.equal(observed.at(-1)?.origin, SITE);

    const noFetchSiteRes = await website.fetch(
      new Request(`${SITE}/api/analytics/stats`),
      env,
    );
    assert.equal(noFetchSiteRes.status, 200);
    assert.equal(observed.at(-1)?.origin, SITE);

    const foreignOriginRes = await website.fetch(
      new Request(`${SITE}/api/analytics/stats`, {
        headers: { Origin: "https://evil.example" },
      }),
      env,
    );
    assert.equal(foreignOriginRes.status, 403);
    assert.equal((await foreignOriginRes.json()).error, "ORIGIN_NOT_ALLOWED");
    assert.equal(observed.at(-1)?.origin, "https://evil.example");

    const crossSiteRes = await website.fetch(
      new Request(`${SITE}/api/analytics/stats`, {
        headers: { "Sec-Fetch-Site": "cross-site" },
      }),
      env,
    );
    assert.equal(crossSiteRes.status, 403);
    assert.equal((await crossSiteRes.json()).error, "ORIGIN_NOT_ALLOWED");
    assert.equal(observed.at(-1)?.origin, null);

    await website.fetch(
      new Request(`${SITE}/api/games/rooms/ABCD2345/socket`, {
        headers: { Upgrade: "websocket" },
      }),
      env,
    );
    assert.equal(observed.at(-1)?.origin, null);
  } finally {
    analyticsDb.sqlite.close();
  }
});

test("useMoriAuth preserves active session on transient recheck failure while still handling initial error and 401", async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  globalThis.window = {
    location: { pathname: "/account" },
    localStorage: { setItem() {} },
  };
  const authClient = useMoriAuth();

  try {
    // 1. Initial unauthenticated check failing transitions to error
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "SERVICE_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    await authClient.retry({ broadcast: false });
    assert.equal(authClient.state.authenticated, false);
    assert.equal(authClient.state.status, "error");

    // 2. Subsequent check succeeds -> authenticated
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          profile: { id: "u-1", name: "Mori", username: "mori" },
          canReadNovel: true,
          isAdmin: true,
          role: "owner",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    await authClient.retry({ broadcast: false });
    assert.equal(authClient.state.authenticated, true);
    assert.equal(authClient.state.isAdmin, true);
    assert.equal(authClient.state.status, "authenticated");
    assert.equal(authClient.state.profile?.id, "u-1");

    // 3. Transient 503 and network failure during background recheck keep session intact
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "SERVICE_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    await authClient.retry({ broadcast: false });
    assert.equal(authClient.state.authenticated, true);
    assert.equal(authClient.state.isAdmin, true);
    assert.equal(authClient.state.status, "authenticated");
    assert.equal(authClient.state.profile?.id, "u-1");

    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await authClient.retry({ broadcast: false });
    assert.equal(authClient.state.authenticated, true);
    assert.equal(authClient.state.profile?.id, "u-1");

    // 4. Explicit 401 still clears the session immediately
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ profile: null }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    await authClient.retry({ broadcast: false });
    assert.equal(authClient.state.authenticated, false);
    assert.equal(authClient.state.status, "expired");
    assert.equal(authClient.state.profile, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
