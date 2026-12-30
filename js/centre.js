const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,31}$/;

export function centreError(error) {
  const message = error?.message || String(error || "");
  if (message.includes("already exists")) return "Aquest codi de centre ja existeix.";
  if (message.includes("Email confirmation required")) return "Cal confirmar el correu del compte abans de crear el centre.";
  if (message.includes("Authentication required")) return "Cal iniciar sessió per crear el centre.";
  if (message.includes("Institution name is required")) return "Cal el nom del centre.";
  if (message.includes("Institution code must be")) return "El codi ha de tenir entre 2 i 32 lletres, xifres o guions.";
  if (message.includes("Developer access required")) return "Només un compte de desenvolupament pot crear el centre.";
  if (message.includes("Admin email is not valid")) return "El correu de l'administració del centre no és vàlid.";
  if (message.includes("permission denied") || message.includes("Could not find the function")) {
    return "El servidor del centre no està disponible en aquest projecte.";
  }
  return "No s'ha pogut parlar amb el servidor del centre.";
}

export function normalizeCentreCode(code) {
  return String(code || "").trim().toUpperCase();
}

export function centreFormError(name, code, email) {
  const trimmedName = String(name || "").trim();
  const trimmedCode = normalizeCentreCode(code);
  const trimmedEmail = String(email || "").trim();
  if (!trimmedName) return "Cal el nom del centre.";
  if (trimmedName.length > 120) return "El nom del centre és massa llarg.";
  if (!CODE_PATTERN.test(trimmedCode)) return "El codi ha de tenir entre 2 i 32 lletres, xifres o guions.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) return "Cal el correu del compte que gestionarà el centre.";
  return "";
}

export async function loadMyCentres(client) {
  const [{ data: institutions, error: institutionError }, { data: members, error: memberError }] = await Promise.all([
    client.from("institutions").select("id, name, code"),
    client.from("institution_members").select("institution_id, role")
  ]);
  if (institutionError) throw institutionError;
  if (memberError) throw memberError;
  const roles = new Map((members || []).map(member => [member.institution_id, member.role]));
  return (institutions || [])
    .filter(institution => roles.has(institution.id))
    .map(institution => ({ ...institution, role: roles.get(institution.id) }));
}

export async function createCentre(client, name, code, email) {
  const problem = centreFormError(name, code, email);
  if (problem) throw new Error(problem);
  const { data, error } = await client.rpc("avaluatro_create_institution", {
    name: String(name).trim(),
    code: normalizeCentreCode(code),
    admin_email: String(email).trim()
  });
  if (error) throw error;
  return data;
}
