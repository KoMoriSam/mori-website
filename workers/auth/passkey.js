import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { normalizePasskeyName } from "../../shared/auth-providers.js";
import { formatUid, resolveDisplayName } from "../../shared/users.js";
import { AUTH, SITE } from "../lib/auth-http.js";
import { consumeOpaqueChallenge, createOpaqueChallenge } from "./challenges.js";
import { isDisableExpired, isTemporarilyDisabled } from "../../shared/users.js";
import { releaseExpiredUserDisable, serializeDisabledAccount } from "./session.js";

const RP_NAME = "KoMori";
const MAX_PASSKEYS_PER_USER = 10;

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

function fromBase64Url(text) {
  return new Uint8Array(Buffer.from(text, "base64url"));
}

function resolveWebAuthnConfig(env) {
  const siteOrigin = env.MORI_SITE_ORIGIN || SITE;
  const authOrigin = env.MORI_AUTH_ORIGIN || AUTH;
  const origins = [...new Set([authOrigin, siteOrigin])];
  if (env.MORI_WEBAUTHN_RP_ID) {
    return { rpID: env.MORI_WEBAUTHN_RP_ID, rpName: RP_NAME, expectedOrigins: origins };
  }
  const host = new URL(siteOrigin).hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return { rpID: host, rpName: RP_NAME, expectedOrigins: origins };
  }
  const authHost = new URL(authOrigin).hostname;
  if (host === authHost) {
    return { rpID: host, rpName: RP_NAME, expectedOrigins: origins };
  }
  const siteParts = host.split(".");
  const authParts = authHost.split(".");
  const shared = [];
  while (siteParts.length && authParts.length && siteParts[siteParts.length - 1] === authParts[authParts.length - 1]) {
    shared.unshift(siteParts.pop());
    authParts.pop();
  }
  const rpID = shared.length >= 2 ? shared.join(".") : host;
  return { rpID, rpName: RP_NAME, expectedOrigins: origins };
}

function defaultPasskeyName(userAgent = "", backedUp = false) {
  const ua = String(userAgent || "");
  if (/iPhone|iPad/i.test(ua)) return backedUp ? "iCloud Passkey (iOS)" : "iOS Passkey";
  if (/Macintosh|Mac OS X/i.test(ua)) return backedUp ? "iCloud Passkey (macOS)" : "macOS Passkey";
  if (/Windows/i.test(ua)) return "Windows Hello";
  if (/Android/i.test(ua)) return backedUp ? "Google Passkey (Android)" : "Android Passkey";
  if (/Linux/i.test(ua)) return "Linux Passkey";
  return "Passkey";
}

export async function listUserPasskeys(db, userId) {
  const res = await db.prepare(`
    SELECT id, name, device_type AS deviceType, backed_up AS backedUp, transports,
      created_at AS createdAt, last_used_at AS lastUsedAt
    FROM passkeys
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).bind(userId).all();
  return res.results.map((row) => ({
    id: row.id,
    name: row.name,
    deviceType: row.deviceType,
    backedUp: Boolean(row.backedUp),
    transports: JSON.parse(row.transports || "[]"),
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt ?? null,
  }));
}

export async function beginPasskeyRegistration(env, user) {
  const db = env.AUTH_DB;
  const existing = await db.prepare(
    "SELECT id, transports FROM passkeys WHERE user_id = ?",
  ).bind(user.id).all();
  if (existing.results.length >= MAX_PASSKEYS_PER_USER) {
    return { ok: false, status: 400, error: "PASSKEY_LIMIT_REACHED" };
  }

  const { rpID, rpName } = resolveWebAuthnConfig(env);
  const userName = user.email || user.username || user.login || (user.uid != null ? formatUid(user.uid) : user.id);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userID: new TextEncoder().encode(user.id),
    userName,
    userDisplayName: resolveDisplayName(user),
    attestationType: "none",
    excludeCredentials: existing.results.map((row) => ({
      id: row.id,
      transports: JSON.parse(row.transports || "[]"),
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "preferred",
    },
  });

  const stored = await createOpaqueChallenge(env, {
    kind: "passkey_reg",
    userId: user.id,
    secret: options.challenge,
    metadata: { challenge: options.challenge, rpID },
  });
  return { ok: true, challengeId: stored.id, options };
}

export async function finishPasskeyRegistration(env, user, { challengeId, response, name, userAgent = "" }) {
  if (!response || typeof response !== "object") {
    return { ok: false, status: 400, error: "INVALID_PASSKEY_RESPONSE" };
  }
  const challenge = await consumeOpaqueChallenge(env, {
    id: challengeId,
    kind: "passkey_reg",
    userId: user.id,
  });
  if (!challenge?.metadata?.challenge) {
    return { ok: false, status: 400, error: "PASSKEY_CHALLENGE_EXPIRED" };
  }

  const { rpID, expectedOrigins } = resolveWebAuthnConfig(env);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.metadata.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: challenge.metadata.rpID || rpID,
      requireUserVerification: false,
    });
  } catch {
    return { ok: false, status: 400, error: "PASSKEY_VERIFICATION_FAILED" };
  }
  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false, status: 400, error: "PASSKEY_VERIFICATION_FAILED" };
  }

  const { credential, credentialDeviceType, credentialBackedUp, aaguid } = verification.registrationInfo;
  const normalizedName = name ? normalizePasskeyName(name) : { ok: false, value: "" };
  const label = normalizedName.ok
    ? normalizedName.value
    : defaultPasskeyName(userAgent, credentialBackedUp);
  const now = Date.now();
  const transports = Array.isArray(credential.transports) ? credential.transports : [];

  try {
    await env.AUTH_DB.prepare(`
      INSERT INTO passkeys (id, user_id, public_key, counter, device_type, backed_up, transports, aaguid, name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      credential.id,
      user.id,
      toBase64Url(credential.publicKey),
      credential.counter ?? 0,
      credentialDeviceType || "singleDevice",
      credentialBackedUp ? 1 : 0,
      JSON.stringify(transports),
      aaguid || null,
      label,
      now,
    ).run();
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error?.message || ""))) {
      return { ok: false, status: 409, error: "PASSKEY_ALREADY_REGISTERED" };
    }
    throw error;
  }

  return {
    ok: true,
    passkey: {
      id: credential.id,
      name: label,
      deviceType: credentialDeviceType || "singleDevice",
      backedUp: Boolean(credentialBackedUp),
      transports,
      createdAt: now,
      lastUsedAt: null,
    },
  };
}

export async function beginPasskeyAuthentication(env, { identifier = "", pendingId = null } = {}) {
  const { rpID } = resolveWebAuthnConfig(env);
  let allowCredentials;
  const cleaned = typeof identifier === "string" ? identifier.trim().replace(/^@+/, "") : "";
  if (cleaned) {
    const rows = await env.AUTH_DB.prepare(`
      SELECT p.id, p.transports
      FROM passkeys p JOIN users u ON u.id = p.user_id
      WHERE lower(u.email) = lower(?) OR lower(u.username) = lower(?)
    `).bind(cleaned, cleaned).all();
    if (rows.results.length) {
      allowCredentials = rows.results.map((row) => ({
        id: row.id,
        transports: JSON.parse(row.transports || "[]"),
      }));
    }
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: pendingId ? "required" : "preferred",
    ...(allowCredentials && { allowCredentials }),
  });

  const stored = await createOpaqueChallenge(env, {
    kind: "passkey_auth",
    secret: options.challenge,
    metadata: { challenge: options.challenge, rpID, pendingId },
  });
  return { ok: true, challengeId: stored.id, options };
}

export async function finishPasskeyAuthentication(
  env,
  { challengeId, response, pendingId = null, allowTempDisabled = !pendingId },
) {
  if (!response || typeof response !== "object" || typeof response.id !== "string") {
    return { ok: false, status: 400, error: "INVALID_PASSKEY_RESPONSE" };
  }
  const challenge = await consumeOpaqueChallenge(env, {
    id: challengeId,
    kind: "passkey_auth",
    pendingId,
  });
  if (!challenge?.metadata?.challenge) {
    return { ok: false, status: 400, error: "PASSKEY_CHALLENGE_EXPIRED" };
  }

  const row = await env.AUTH_DB.prepare(`
    SELECT p.id, p.user_id AS userId, p.public_key AS publicKey, p.counter, p.transports,
      u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil,
      u.disabled_reason AS disabledReason,
      u.uid, u.name, u.nickname, u.username, u.email, u.avatar_url AS avatarUrl, i.login
    FROM passkeys p JOIN users u ON u.id = p.user_id
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE p.id = ?
  `).bind(response.id).first();
  if (!row) {
    return { ok: false, status: 401, error: "PASSKEY_NOT_FOUND" };
  }

  const { rpID, expectedOrigins } = resolveWebAuthnConfig(env);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.metadata.challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: challenge.metadata.rpID || rpID,
      requireUserVerification: Boolean(pendingId),
      credential: {
        id: row.id,
        publicKey: fromBase64Url(row.publicKey),
        counter: row.counter,
        transports: JSON.parse(row.transports || "[]"),
      },
    });
  } catch {
    return { ok: false, status: 401, error: "PASSKEY_VERIFICATION_FAILED" };
  }
  if (!verification.verified) {
    return { ok: false, status: 401, error: "PASSKEY_VERIFICATION_FAILED" };
  }
  const now = Date.now();
  if (isDisableExpired(row, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, row.userId, now);
  } else if (row.status !== "active" && !(allowTempDisabled && isTemporarilyDisabled(row, now))) {
    return {
      ok: false,
      status: 403,
      error: "ACCOUNT_DISABLED",
      disabledAt: row.disabledAt ?? null,
      disabledUntil: row.disabledUntil ?? null,
      disabledReason: row.disabledReason || "",
      account: serializeDisabledAccount(env, row),
    };
  }
  const { newCounter, credentialDeviceType, credentialBackedUp } = verification.authenticationInfo;
  await env.AUTH_DB.prepare(`
    UPDATE passkeys
    SET counter = ?, device_type = ?, backed_up = ?, last_used_at = ?
    WHERE id = ?
  `).bind(
    newCounter,
    credentialDeviceType || "singleDevice",
    credentialBackedUp ? 1 : 0,
    now,
    row.id,
  ).run();

  return { ok: true, userId: row.userId, credentialId: row.id };
}
