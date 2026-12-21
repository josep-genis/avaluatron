const STORAGE_KEY = "avaluatro.institution-access";

export const INSTITUTION_ROLES = [
  { id: "school_admin", name: "Administració" },
  { id: "teacher", name: "Professorat" },
  { id: "student", name: "Alumnat" },
  { id: "parent", name: "Famílies" }
];

export const INSTITUTION_RESOURCES = [
  { id: "members", name: "Membres del centre", detail: "Altes, baixes i canvi de rol" },
  { id: "invitations", name: "Invitacions", detail: "Convidar professorat, alumnat i famílies" },
  { id: "workspace", name: "Espai compartit", detail: "Còpia institucional del centre" },
  { id: "subject-grades", name: "Qualificacions d'assignatura", detail: "Rúbriques i notes de l'assignatura assignada" },
  { id: "group-grades", name: "Qualificacions del grup", detail: "Notes que consulta el tutor del grup" },
  { id: "pupil-reports", name: "Informes de l'alumnat", detail: "Progrés propi o de l'alumnat a càrrec" },
  { id: "pupil-sync", name: "Sincronització d'alumnat", detail: "Pujar dades d'alumnat al núvol del centre" }
];

// The server rejects any other role for these actions. The checkboxes stay on.
const FIXED_WRITE = {
  school_admin: ["members", "invitations", "workspace", "pupil-sync"]
};

// A class tutor can consult grades. The checkbox cannot grant editing.
const FIXED_READ_ONLY = {
  teacher: ["group-grades"]
};

const DEFAULT_ACCESS = {
  members: { teacher: "none", student: "none", parent: "none" },
  invitations: { teacher: "none", student: "none", parent: "none" },
  workspace: { teacher: "read", student: "none", parent: "none" },
  "subject-grades": { teacher: "write", student: "none", parent: "none" },
  "group-grades": { teacher: "read", student: "none", parent: "none" },
  "pupil-reports": { teacher: "read", student: "read", parent: "read" },
  "pupil-sync": { teacher: "none", student: "none", parent: "none" }
};

function blankAccess() {
  return Object.fromEntries(INSTITUTION_ROLES.map(role => [role.id, "none"]));
}

export function defaultInstitutionAccess() {
  const access = Object.fromEntries(INSTITUTION_RESOURCES.map(resource => [resource.id, {
    ...blankAccess(),
    school_admin: "write"
  }]));
  for (const [resourceId, grants] of Object.entries(DEFAULT_ACCESS)) {
    Object.assign(access[resourceId], grants);
  }
  return applyFixedInstitutionAccess(access);
}

export function isFixedInstitutionAccess(roleId, resourceId) {
  return (FIXED_WRITE[roleId] || []).includes(resourceId);
}

export function isReadOnlyInstitutionAccess(roleId, resourceId) {
  return (FIXED_READ_ONLY[roleId] || []).includes(resourceId);
}

function normalizeLevel(value) {
  return value === "write" || value === "read" ? value : "none";
}

export function applyFixedInstitutionAccess(access) {
  const next = {};
  for (const resource of INSTITUTION_RESOURCES) {
    next[resource.id] = blankAccess();
    for (const role of INSTITUTION_ROLES) {
      const level = isFixedInstitutionAccess(role.id, resource.id)
        ? "write"
        : normalizeLevel(access?.[resource.id]?.[role.id]);
      next[resource.id][role.id] = isReadOnlyInstitutionAccess(role.id, resource.id) && level === "write"
        ? "read"
        : level;
    }
  }
  return next;
}

export function loadInstitutionAccess(storage = globalThis.localStorage) {
  try {
    const stored = storage?.getItem(STORAGE_KEY);
    return applyFixedInstitutionAccess(stored ? JSON.parse(stored) : defaultInstitutionAccess());
  } catch {
    return defaultInstitutionAccess();
  }
}

export function saveInstitutionAccess(access, storage = globalThis.localStorage) {
  const next = applyFixedInstitutionAccess(access);
  storage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function institutionAccessFromChecks(checks) {
  const access = defaultInstitutionAccess();
  for (const resource of INSTITUTION_RESOURCES) {
    for (const role of INSTITUTION_ROLES) {
      if (isFixedInstitutionAccess(role.id, resource.id)) continue;
      access[resource.id][role.id] = "none";
    }
  }
  for (const check of checks) {
    if (isFixedInstitutionAccess(check.roleId, check.resourceId)) continue;
    if (!access[check.resourceId] || !(check.roleId in access[check.resourceId])) continue;
    const current = access[check.resourceId][check.roleId];
    if (check.level === "write") access[check.resourceId][check.roleId] = "write";
    else if (check.level === "read" && current !== "write") access[check.resourceId][check.roleId] = "read";
  }
  return applyFixedInstitutionAccess(access);
}

export function institutionAccessLevel(access, roleId, resourceId) {
  return applyFixedInstitutionAccess(access)[resourceId]?.[roleId] || "none";
}
