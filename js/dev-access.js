const LEGACY_KEY = "avaluatro.dev-access";

let enabled = false;

try {
  globalThis.localStorage?.removeItem(LEGACY_KEY);
} catch {
  // The previous browser flag is ignored even if storage is unavailable.
}

export function devAccessEnabled() {
  return enabled;
}

export function applyDevAccessUser(user) {
  enabled = user?.app_metadata?.avaluatro_dev === true;
  return enabled;
}

export function clearDevAccess() {
  enabled = false;
}
