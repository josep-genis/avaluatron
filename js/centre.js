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

export function invitationError(error) {
  const message = error?.message || String(error || "");
  if (message.includes("School admin required")) return "Només l'administració del centre pot enviar invitacions.";
  if (message.includes("already pending")) return "Ja hi ha una invitació pendent per a aquest correu.";
  if (message.includes("Already a member")) return "Aquest correu ja forma part del centre.";
  if (message.includes("Invitation email is not valid")) return "El correu de la invitació no és vàlid.";
  if (message.includes("Unknown role")) return "Aquest rol no es pot convidar.";
  if (message.includes("Email confirmation required")) return "Cal confirmar el correu del compte.";
  if (message.includes("Authentication required")) return "Cal iniciar sessió.";
  if (message.includes("Invitation is not valid")) return "Aquesta invitació no és vàlida per a aquest compte.";
  if (message.includes("permission denied") || message.includes("Could not find the function")) {
    return "El servidor d'invitacions no està disponible en aquest projecte.";
  }
  return "No s'ha pogut parlar amb el servidor d'invitacions.";
}

export function invitationFormError(email, role) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim())) return "Cal un correu vàlid.";
  if (!["school_admin", "teacher", "student", "parent"].includes(role)) return "Tria el rol de la invitació.";
  return "";
}

export async function loadCentreInvitations(client, institutionId) {
  const { data, error } = await client
    .from("institution_invitations")
    .select("id, email, role, expires_at, created_at")
    .eq("institution_id", institutionId)
    .is("redeemed_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function sendCentreInvitation(client, institutionId, email, role) {
  const problem = invitationFormError(email, role);
  if (problem) throw new Error(problem);
  const trimmed = String(email).trim();
  const result = role === "school_admin"
    ? await client.rpc("avaluatro_invite_admin", { institution_id: institutionId, email: trimmed })
    : await client.rpc("avaluatro_invite", { institution_id: institutionId, email: trimmed, role });
  if (result.error) throw result.error;
  return result.data;
}

export async function loadMyPendingInvitations(client) {
  const { data, error } = await client.rpc("avaluatro_my_pending_invitations");
  if (error) throw error;
  return data || [];
}

export async function redeemCentreInvitation(client, invitationId) {
  const { data, error } = await client.rpc("avaluatro_redeem_invitation", { invitation_id: invitationId });
  if (error) throw error;
  return data;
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
