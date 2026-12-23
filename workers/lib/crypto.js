const encoder = new TextEncoder();

export const base64url = (value) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

export const randomToken = () =>
  base64url(crypto.getRandomValues(new Uint8Array(32)));

export const hash = async (value) =>
  base64url(await crypto.subtle.digest("SHA-256", encoder.encode(value)));

export async function digestHex(value, algorithm = "SHA-256") {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest(algorithm, bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function sha256Hex(value) {
  return digestHex(value, "SHA-256");
}
