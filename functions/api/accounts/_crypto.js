function decodeBase64(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

function encodeBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function encryptionKey(env) {
  if (!env.THREADS_TOKEN_ENCRYPTION_KEY) throw new Error("token_encryption_not_configured");
  const raw = decodeBase64(env.THREADS_TOKEN_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("invalid_token_encryption_key");
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptThreadsToken(token, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return "v1." + encodeBase64(iv) + "." + encodeBase64(new Uint8Array(encrypted));
}

export async function decryptThreadsToken(value, env) {
  const parts = String(value || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("invalid_encrypted_token");
  const key = await encryptionKey(env);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64(parts[1]) }, key, decodeBase64(parts[2])
  );
  return new TextDecoder().decode(decrypted);
}
