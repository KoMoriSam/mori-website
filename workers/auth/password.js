import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { validatePassword } from "../../shared/auth-providers.js";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

// Precomputed dummy scrypt hash used to equalize timing when the identifier is unknown.
const DUMMY_SALT = Buffer.from("mori-auth-dummy!");
const DUMMY_DERIVED = Buffer.alloc(KEY_LENGTH, 0x5a);

function applyPepper(password, env) {
  const pepper = typeof env?.PASSWORD_PEPPER === "string" ? env.PASSWORD_PEPPER.trim() : "";
  if (!pepper) return password;
  return createHmac("sha256", pepper).update(password, "utf8").digest("base64");
}

function deriveKey(secret, salt, options) {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, KEY_LENGTH, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password, env) {
  const checked = validatePassword(password);
  if (!checked.ok) {
    throw Object.assign(new Error("INVALID_PASSWORD"), { code: "INVALID_PASSWORD", reason: checked.reason });
  }
  const salt = randomBytes(SALT_BYTES);
  const derived = await deriveKey(applyPepper(password, env), salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 32 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password, storedHash, env) {
  if (typeof password !== "string" || typeof storedHash !== "string" || !storedHash) {
    return false;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isSafeInteger(N) || !Number.isSafeInteger(r) || !Number.isSafeInteger(p) || N < 1024 || N > 65536) {
    return false;
  }
  const salt = Buffer.from(parts[4], "base64url");
  const expected = Buffer.from(parts[5], "base64url");
  if (salt.length < 8 || expected.length !== KEY_LENGTH) return false;
  const actual = await deriveKey(applyPepper(password, env), salt, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function verifyDummyPassword(password, env) {
  const actual = await deriveKey(applyPepper(String(password || ""), env), DUMMY_SALT, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 32 * 1024 * 1024,
  });
  timingSafeEqual(actual, DUMMY_DERIVED);
  return false;
}
