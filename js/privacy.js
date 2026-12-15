const PRIVACY_FORMAT = "avaluatro-workspace-v1";
const PBKDF2_ITERATIONS = 210000;
const KEY_CACHE_PREFIX = "avaluatro.cloud.privacy-key.v1:";

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function cacheKey(url, userId) {
  return KEY_CACHE_PREFIX + encodeURIComponent(url) + ":" + encodeURIComponent(userId);
}

function randomBytes(length) {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

async function deriveWrappingKey(password, salt, iterations = PBKDF2_ITERATIONS) {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function importDataKey(raw) {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]);
}

async function exportDataKey(key) {
  return crypto.subtle.exportKey("raw", key);
}

async function wrapDataKey(dataKey, wrappingKey) {
  const raw = await exportDataKey(dataKey);
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    wrappingKey,
    raw
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext))
  };
}

async function unwrapDataKey(wrappedKey, wrappingKey) {
  const raw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(wrappedKey.iv) },
    wrappingKey,
    base64ToBytes(wrappedKey.ciphertext)
  );
  return importDataKey(new Uint8Array(raw));
}

export function isPrivacyEnvelope(payload) {
  return Boolean(payload && typeof payload === "object" && payload._privacyFormat === PRIVACY_FORMAT);
}

export function loadPrivacyKey(url, userId) {
  const stored = localStorage.getItem(cacheKey(url, userId));
  if (!stored) return null;
  try {
    return importDataKey(base64ToBytes(stored));
  } catch {
    localStorage.removeItem(cacheKey(url, userId));
    return null;
  }
}

async function savePrivacyKey(url, userId, key) {
  const raw = await exportDataKey(key);
  localStorage.setItem(cacheKey(url, userId), bytesToBase64(new Uint8Array(raw)));
}

export async function createPrivacyEnvelope(payload, password, url, userId, existingEnvelope = null, existingKey = null) {
  let dataKey = existingKey || await loadPrivacyKey(url, userId);
  let kdf;
  let wrappedKey;

  if (dataKey && existingEnvelope) {
    kdf = existingEnvelope.kdf;
    wrappedKey = existingEnvelope.wrappedKey;
  } else if (dataKey) {
    kdf = {
      name: "PBKDF2",
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
      salt: bytesToBase64(randomBytes(16))
    };
    const wrappingKey = await deriveWrappingKey(password, base64ToBytes(kdf.salt), kdf.iterations);
    wrappedKey = await wrapDataKey(dataKey, wrappingKey);
  } else {
    dataKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    kdf = {
      name: "PBKDF2",
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
      salt: bytesToBase64(randomBytes(16))
    };
    const wrappingKey = await deriveWrappingKey(password, base64ToBytes(kdf.salt), kdf.iterations);
    wrappedKey = await wrapDataKey(dataKey, wrappingKey);
  }

  await savePrivacyKey(url, userId, dataKey);
  const payloadIv = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: payloadIv },
    dataKey,
    plaintext
  );

  return {
    _privacyFormat: PRIVACY_FORMAT,
    kdf,
    wrappedKey,
    payload: {
      iv: bytesToBase64(payloadIv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext))
    }
  };
}

export async function decryptPrivacyEnvelope(envelope, password, url, userId) {
  if (!isPrivacyEnvelope(envelope)) throw new Error("El format del núvol no és compatible.");

  let dataKey = await loadPrivacyKey(url, userId);
  if (!dataKey && password) {
    const iterations = Number(envelope.kdf?.iterations);
    if (iterations !== PBKDF2_ITERATIONS) throw new Error("El format de protecció del núvol no és compatible.");
    const wrappingKey = await deriveWrappingKey(
      password,
      base64ToBytes(envelope.kdf.salt),
      iterations
    );
    try {
      dataKey = await unwrapDataKey(envelope.wrappedKey, wrappingKey);
      await savePrivacyKey(url, userId, dataKey);
    } catch {
      throw new Error("La contrasenya no pot desxifrar aquesta còpia. Utilitza la contrasenya del compte.");
    }
  }
  if (!dataKey) {
    throw new Error("Cal iniciar sessió amb la contrasenya per desbloquejar les dades del núvol.");
  }

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.payload.iv) },
      dataKey,
      base64ToBytes(envelope.payload.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error("No s'ha pogut desxifrar la còpia del núvol.");
  }
}
