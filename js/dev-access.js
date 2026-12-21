const STORAGE_KEY = "avaluatro.dev-access";

export function devAccessEnabled(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDevAccess(enabled, storage = globalThis.localStorage) {
  if (!storage) return devAccessEnabled();
  if (enabled) storage.setItem(STORAGE_KEY, "1");
  else storage.removeItem(STORAGE_KEY);
  return Boolean(enabled);
}

export function applyDevAccessQuery(location = globalThis.location, storage = globalThis.localStorage) {
  const value = new URLSearchParams(location?.search || "").get("dev");
  if (value === "1") return setDevAccess(true, storage);
  if (value === "0") return setDevAccess(false, storage);
  return devAccessEnabled(storage);
}
