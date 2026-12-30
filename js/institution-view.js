import { escapeHtml, icon } from "./formatting.js";
import { loadComplianceProfile, pupilProfileError } from "./compliance.js";
import {
  INSTITUTION_RESOURCES, INSTITUTION_ROLES, isFixedInstitutionAccess, isReadOnlyInstitutionAccess, loadInstitutionAccess
} from "./institution-access.js";

function heading(eyebrow, title, subtitle, action = "") {
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="page-subtitle">${subtitle}</p></div>${action ? `<div class="heading-actions">${action}</div>` : ""}</div>`;
}

function centreCards() {
  const cards = [
    ["institution-students", "community", "Alumnat", "Consulta tots els perfils i afegeix alumnes nous."],
    ["institution-members", "group", "Membres", "Docents d'assignatura i tutors de grup d'aquest espai."],
    ["institution-invitations", "mail", "Invitacions", "Convida professorat, alumnat i famílies al centre."],
    ["institution-permissions", "lock", "Permisos", "Decideix què pot llegir i escriure cada rol."],
    ["institution-privacy", "shield-check", "Privacitat", "Centre responsable, autoritzacions i condicions per pujar alumnat al núvol."]
  ];
  return `<div class="card-grid">${cards.map(([view, glyph, title, text]) =>
    `<button class="record-card centre-nav-card" type="button" data-navigate="${view}"><span class="metric-icon">${icon(glyph)}</span><h2 class="section-title">${title}</h2><p>${text}</p></button>`
  ).join("")}</div>`;
}

function memberRows(data) {
  const subjectName = id => data.subjects.find(subject => subject.id === id)?.name || "Assignatura";
  const groupName = id => data.classGroups.find(group => group.id === id)?.name
    || data.additionalGroups.find(group => group.id === id)?.name
    || "Grup";
  const teachers = (data.subjectTeachers || []).map(item => ({
    name: item.teacherName || "Sense nom",
    duty: "Docent d'assignatura",
    scope: `${subjectName(item.subjectId)} · ${groupName(item.classGroupId)}`,
    access: "Lectura i escriptura"
  }));
  const tutors = (data.classTutors || []).map(item => ({
    name: item.tutorName || "Sense nom",
    duty: "Tutor de grup",
    scope: groupName(item.classGroupId),
    access: "Només lectura"
  }));
  return [...teachers, ...tutors];
}

function membersMarkup(data) {
  const rows = memberRows(data);
  const table = rows.length
    ? `<div class="permission-table-wrap"><table class="permission-table"><thead><tr><th scope="col">Persona</th><th scope="col">Encarrego</th><th scope="col">Àmbit</th><th scope="col">Accés</th></tr></thead><tbody>${rows.map(row =>
      `<tr><th scope="row">${escapeHtml(row.name)}</th><td>${escapeHtml(row.duty)}</td><td>${escapeHtml(row.scope)}</td><td>${escapeHtml(row.access)}</td></tr>`
    ).join("")}</tbody></table></div>`
    : `<div class="empty-state"><strong>Encara no hi ha encàrrecs</strong>Assigna un docent a l'oferta d'una assignatura o un tutor en editar el grup classe.</div>`;
  return `${heading("CENTRE", "Membres", "Els encàrrecs d'aquest espai. El llistat de comptes del núvol s'obre quan la capa institucional del client està connectada.")}
    ${table}`;
}

export function administrationMarkup() {
  return `${heading("ADMINISTRACIÓ", "Centres", "Crea el centre al servidor. El correu indicat és el compte que el gestiona i la base de les invitacions.")}
    <section class="panel" id="centre-setup"><div class="panel-heading"><div><h2 class="section-title">Crea el centre</h2><span class="section-caption">Només un compte de desenvolupament pot crear-lo.</span></div></div><p class="field-hint">Carregant…</p></section>`;
}

function invitationsMarkup() {
  return `${heading("CENTRE", "Invitacions", "Les invitacions es desen al centre i caduquen al cap de set dies.")}
    <div class="empty-state"><strong>Les invitacions del núvol no es poden consultar</strong>El client institucional està desactivat en aquest navegador. Quan es connecti, aquí podràs convidar un rol i seguir les invitacions pendents.</div>`;
}

function permissionCell(access, roleId, resourceId) {
  const level = access[resourceId][roleId];
  const fixed = isFixedInstitutionAccess(roleId, resourceId);
  const readOnly = isReadOnlyInstitutionAccess(roleId, resourceId);
  const role = INSTITUTION_ROLES.find(item => item.id === roleId).name;
  const resource = INSTITUTION_RESOURCES.find(item => item.id === resourceId).name;
  const box = (kind, label, checked) => {
    const locked = fixed || (readOnly && kind === "write") ? " disabled" : "";
    const note = fixed
      ? " L'administració del centre ha de conservar aquest accés."
      : readOnly && kind === "write"
        ? " El tutor del grup només pot consultar les qualificacions."
        : "";
    return `<label class="check-inline permission-check"><input type="checkbox" data-role="${roleId}" data-resource="${resourceId}" data-access="${kind}"${checked ? " checked" : ""}${locked} aria-label="${label}, ${role}, ${resource}.${note}"> ${label}</label>`;
  };
  return `<div class="permission-checks">${box("read", "Lectura", level === "read" || level === "write")}${box("write", "Escriptura", level === "write")}</div>`;
}

function privacyMarkup() {
  const profile = loadComplianceProfile();
  const missing = pupilProfileError(profile);
  const check = (name, checked, text) => `<label class="check-inline"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}> ${text}</label>`;
  return `${heading("CENTRE", "Privacitat", "El nom del centre d'aquesta fitxa és el que desbloqueja l'edició de l'alumnat. El centre del perfil docent no compta.")}
    ${missing ? `<p class="field-hint">${escapeHtml(missing)}</p>` : `<p class="field-hint">La fitxa està completa per treballar en aquest dispositiu.</p>`}
    <form id="compliance-form" class="panel"><div class="form-grid">
      <div class="field full"><label for="compliance-centre">Centre responsable</label><input id="compliance-centre" name="centreName" required maxlength="160" value="${escapeHtml(profile.centreName)}"></div>
      <div class="field"><label for="compliance-contact">Correu del responsable</label><input id="compliance-contact" name="contactEmail" type="email" required maxlength="160" value="${escapeHtml(profile.contactEmail)}"></div>
      <div class="field"><label for="compliance-dpo">Delegat de protecció de dades (opcional)</label><input id="compliance-dpo" name="dpoEmail" type="email" maxlength="160" value="${escapeHtml(profile.dpoEmail)}"></div>
      <div class="field full"><label for="compliance-authority">Autoritat de control</label><select id="compliance-authority" name="authority" required>
        <option value="" ${profile.authority ? "" : "selected"}>Tria una autoritat</option>
        <option value="apdcat" ${profile.authority === "apdcat" ? "selected" : ""}>APDCAT — centre públic de Catalunya</option>
        <option value="aepd" ${profile.authority === "aepd" ? "selected" : ""}>AEPD — centre concertat o privat</option>
      </select></div>
      <div class="field full">${check("centreIsController", profile.centreIsController, "El centre és el responsable del tractament i aquesta eina no ho és.")}</div>
      <div class="field full">${check("toolAuthorised", profile.toolAuthorised, "El centre ha autoritzat per escrit l'ús d'aquesta eina per a l'avaluació.")}</div>
      <div class="field full">${check("purposeLimitation", profile.purposeLimitation, "Les observacions es limiten a la funció docent i no hi incorporo dades de salut, família o diagnòstics.")}</div>
      <div class="field full">${check("supportDataAuthorised", profile.supportDataAuthorised, "El centre autoritza etiquetes d'adaptació, només visibles per al professorat que intervé.")}</div>
      <div class="field full">${check("euRegionConfirmed", profile.euRegionConfirmed, "He comprovat que el projecte Supabase és a l'Espai Econòmic Europeu.")}</div>
      <div class="field full">${check("art28Acknowledged", profile.art28Acknowledged, "El centre té un contracte de l'article 28 amb qui hostatja el núvol.")}</div>
      <div class="field full">${check("dpiaAcknowledged", profile.dpiaAcknowledged, "El centre ha fet l'avaluació d'impacte d'aquest tractament.")}</div>
      <p class="field-hint">Les tres darreres confirmacions són obligatòries abans de pujar alumnat al núvol. Consulta la <a href="privacitat.html" target="_blank" rel="noopener">política de privacitat</a>.</p>
      <div class="form-actions"><span></span><button class="button button-primary" type="submit">${icon("check")} Desa la fitxa</button></div>
    </div></form>`;
}

function permissionsMarkup() {
  const access = loadInstitutionAccess();
  const head = INSTITUTION_ROLES.map(role => `<th scope="col">${escapeHtml(role.name)}</th>`).join("");
  const body = INSTITUTION_RESOURCES.map(resource => `<tr><th scope="row">${escapeHtml(resource.name)}<span>${escapeHtml(resource.detail)}</span></th>${
    INSTITUTION_ROLES.map(role => `<td>${permissionCell(access, role.id, resource.id)}</td>`).join("")
  }</tr>`).join("");
  return `${heading("CENTRE", "Permisos", "Marca la lectura i l'escriptura de cada rol. L'escriptura inclou la lectura. El docent d'una assignatura edita la rúbrica i les notes del seu alumnat. El tutor del grup només les consulta.")}
    <form id="institution-access-form" class="panel">
      <div class="permission-table-wrap"><table class="permission-table"><thead><tr><th scope="col">Què</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
      <p class="field-hint">Els permisos es desen en aquest navegador. El servidor del centre continua exigint un administrador per als membres, les invitacions, l'espai compartit i la sincronització d'alumnat.</p>
      <div class="form-actions"><button class="button" type="button" data-action="restore-institution-access">Restaura els permisos inicials</button><button class="button button-primary" type="submit">${icon("check")} Desa els permisos</button></div>
    </form>`;
}

export function institutionMarkup(view, data) {
  if (view === "institution-members") return membersMarkup(data);
  if (view === "institution-invitations") return invitationsMarkup();
  if (view === "institution-permissions") return permissionsMarkup();
  if (view === "institution-privacy") return privacyMarkup();
  const teachers = data.subjectTeachers?.length || 0;
  const tutors = data.classTutors?.length || 0;
  return `${heading("CENTRE", "Centre", "Organitza qui forma part del centre, què pot llegir o escriure cada rol i com es protegeixen les dades.")}
    <div class="metric-grid">
      <div class="metric-card"><div class="metric-top"><span>Docents d'assignatura</span>${icon("book-stack", "metric-icon")}</div><div class="metric-value">${teachers}</div></div>
      <div class="metric-card"><div class="metric-top"><span>Tutors de grup</span>${icon("group", "metric-icon")}</div><div class="metric-value">${tutors}</div></div>
    </div>
    ${centreCards()}`;
}
