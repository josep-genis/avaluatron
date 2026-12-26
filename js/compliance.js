import { devAccessEnabled } from "./dev-access.js";

const PROFILE_KEY = "avaluatro.compliance.v1";
const AUDIT_KEY = "avaluatro.audit.v1";
const AUDIT_LIMIT = 200;
const DETAIL_KEYS = new Set(["purpose", "format", "pupils", "assessments", "daily"]);

export function passwordPolicyError(password) {
  if (typeof password !== "string" || password.length < 12) {
    return "La contrasenya ha de tenir almenys 12 caràcters.";
  }
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) {
    return "La contrasenya ha de combinar lletres i xifres.";
  }
  return "";
}

export function emptyComplianceProfile() {
  return {
    centreName: "",
    contactEmail: "",
    dpoEmail: "",
    authority: "",
    centreIsController: false,
    toolAuthorised: false,
    purposeLimitation: false,
    supportDataAuthorised: false,
    euRegionConfirmed: false,
    art28Acknowledged: false,
    dpiaAcknowledged: false,
    updatedAt: ""
  };
}

function checked(value) {
  return value === true;
}

export function normalizeComplianceProfile(value) {
  const profile = emptyComplianceProfile();
  if (!value || typeof value !== "object") return profile;
  profile.centreName = String(value.centreName || "").trim().slice(0, 160);
  profile.contactEmail = String(value.contactEmail || "").trim().slice(0, 160);
  profile.dpoEmail = String(value.dpoEmail || "").trim().slice(0, 160);
  profile.authority = value.authority === "apdcat" || value.authority === "aepd" ? value.authority : "";
  profile.centreIsController = checked(value.centreIsController);
  profile.toolAuthorised = checked(value.toolAuthorised);
  profile.purposeLimitation = checked(value.purposeLimitation);
  profile.supportDataAuthorised = checked(value.supportDataAuthorised);
  profile.euRegionConfirmed = checked(value.euRegionConfirmed);
  profile.art28Acknowledged = checked(value.art28Acknowledged);
  profile.dpiaAcknowledged = checked(value.dpiaAcknowledged);
  profile.updatedAt = typeof value.updatedAt === "string" ? value.updatedAt : "";
  return profile;
}

function emailLooksValid(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function pupilProfileError(profile) {
  const current = normalizeComplianceProfile(profile);
  if (!current.centreName) return "Cal el nom del centre responsable del tractament.";
  if (!emailLooksValid(current.contactEmail)) return "Cal un correu de contacte del responsable.";
  if (current.dpoEmail && !emailLooksValid(current.dpoEmail)) return "El correu del delegat de protecció de dades no és vàlid.";
  if (!current.authority) return "Cal indicar si l'autoritat de control és l'APDCAT o l'AEPD.";
  if (!current.centreIsController || !current.toolAuthorised || !current.purposeLimitation) {
    return "Cal confirmar que el centre és el responsable, que ha autoritzat l'eina i que les dades es limiten a la funció docent.";
  }
  return "";
}

export function cloudProfileError(profile) {
  const pupilError = pupilProfileError(profile);
  if (pupilError) return pupilError;
  const current = normalizeComplianceProfile(profile);
  if (!current.euRegionConfirmed) return "Cal confirmar que el projecte Supabase és a l'Espai Econòmic Europeu.";
  if (!current.art28Acknowledged) return "Cal confirmar que el centre té un contracte de l'article 28 amb l'encarregat del tractament.";
  if (!current.dpiaAcknowledged) return "Cal confirmar que el centre ha fet l'avaluació d'impacte abans de pujar dades d'alumnat.";
  return "";
}

export function supportDataAuthorised(profile = readProfile(globalThis.localStorage)) {
  if (devAccessEnabled()) return true;
  return normalizeComplianceProfile(profile).supportDataAuthorised && !pupilProfileError(profile);
}

export function workspaceHasPupilData(payload) {
  if (!payload || typeof payload !== "object") return false;
  if (Array.isArray(payload.students) && payload.students.some(student =>
    student && (String(student.firstName || "").trim() || String(student.lastName || "").trim() || String(student.name || "").trim())
  )) return true;
  if (Array.isArray(payload.assessments) && payload.assessments.length > 0) return true;
  if (Array.isArray(payload.dailyAssessments) && payload.dailyAssessments.length > 0) return true;
  return false;
}

export function readProfile(storage) {
  if (!storage) return emptyComplianceProfile();
  try {
    return normalizeComplianceProfile(JSON.parse(storage.getItem(PROFILE_KEY) || "null"));
  } catch {
    return emptyComplianceProfile();
  }
}

export function writeProfile(storage, profile) {
  const next = normalizeComplianceProfile({ ...profile, updatedAt: new Date().toISOString() });
  storage.setItem(PROFILE_KEY, JSON.stringify(next));
  return next;
}

export function loadComplianceProfile() {
  return readProfile(globalThis.localStorage);
}

export function saveComplianceProfile(profile) {
  return writeProfile(globalThis.localStorage, profile);
}

function auditDetail(detail) {
  const safe = {};
  if (!detail || typeof detail !== "object") return safe;
  for (const [key, value] of Object.entries(detail)) {
    if (!DETAIL_KEYS.has(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
    if (typeof value === "string") safe[key] = value.slice(0, 40);
  }
  return safe;
}

export function recordAudit(storage, entry) {
  if (!storage || !entry?.action) return;
  let list = [];
  try {
    const parsed = JSON.parse(storage.getItem(AUDIT_KEY) || "[]");
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    list = [];
  }
  list.push({
    at: new Date().toISOString(),
    action: String(entry.action).slice(0, 80),
    detail: auditDetail(entry.detail)
  });
  storage.setItem(AUDIT_KEY, JSON.stringify(list.slice(-AUDIT_LIMIT)));
}

export function readAudit(storage) {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(AUDIT_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
