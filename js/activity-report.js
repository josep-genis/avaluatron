import { getActivityOffers, getOfferingStudents, getStudentEvaluationDescriptor } from "./data.js";
import { data, state } from "./state.js";
import {
  SCORE_BY_LEVEL, LEVEL_LABELS, RECOVERED_MAX_SCORE, NOT_SUBMITTED_LEVEL, NOT_SUBMITTED_LABEL, getActivityGrade, getAssessment,
  getActivityGroupEvidenceScore, getActivityGroupGrade,
  getEvidenceActivityWeight, isStudentExemptFromActivity,
  isStudentExemptFromSubjectForActivity, getGradeOverrideMode
} from "./grades.js";
import { escapeHtml, formatDate, formatGradeWithCode, gradeColorClass } from "./formatting.js";
import {
  getEvaluationConfig, getEvaluationItems, getQuestionFormat, isQuestionBasedEvaluation
} from "./assessment.js";

export const RECOVERY_EXPLANATION = `Aquesta activitat s'ha qualificat com a recuperada. Per això la nota de cada evidència, i per tant la nota final de l'activitat, no pot superar ${formatGradeWithCode(RECOVERED_MAX_SCORE)}. Les evidències amb una nota inferior es mantenen sense canvis.`;

function studentName(student) {
  return `${student.firstName} ${student.lastName}`.trim();
}

function studentGroup(student) {
  const group = data.classGroups.find(item => item.id === student.classGroupId);
  const subgroup = group?.subgroups.find(item => item.id === student.subgroupId);
  return [group?.name, subgroup?.name].filter(Boolean).join(" · ") || "Sense grup classe";
}

function evidenceContributionLabel(evidence) {
  const contributions = Object.entries(evidence.contributions).map(([competencyId, weight]) => {
    const competency = data.competencies.find(item => item.id === competencyId);
    return competency ? `${competency.name} (${Number(weight)}%)` : "";
  }).filter(Boolean);
  return contributions.length ? contributions.join(" · ") : "Sense competències vinculades";
}

export function getStudentReportData(activity, student, subjectId, offeringId = null) {
  const config = getEvaluationConfig(activity);
  const items = getEvaluationItems(activity);
  const assessment = getAssessment(data, student.id, activity.id, offeringId);
  const activityExempt = isStudentExemptFromActivity(data, student.id, activity.id);
  const subjectExempt = isStudentExemptFromSubjectForActivity(data, student.id, activity.id, subjectId);
  const exempt = activityExempt || subjectExempt;
  const grade = getActivityGrade(data, student.id, activity, subjectId, offeringId);
  const evaluatedEvidenceCount = items.filter(evidence => {
    const level = assessment?.levels[evidence.id];
    return assessment?.discardedEvidenceIds?.includes(evidence.id) ||
      Number.isInteger(level) && level > 0 && level <= 5;
  }).length;
  const exemptionLabel = subjectExempt
    ? "Exempt/a de l’assignatura"
    : activityExempt ? "Exempt/a de l’activitat" : "";
  const gradeLabel = grade !== null
    ? `${formatGradeWithCode(grade)}${exemptionLabel ? ` (${exemptionLabel})` : ""}`
    : exemptionLabel || "Pendent d’avaluar";
  const sequenceMode = data.subjects
    .flatMap(subject => subject.levels || [])
    .flatMap(level => level.situations || [])
    .flatMap(situation => situation.activities || [])
    .filter(item => item.activityId === activity.id)
    .map(item => getGradeOverrideMode(activity, item))
    .find(mode => mode) || getGradeOverrideMode(activity);
  const adapted = sequenceMode === "adaptation";
  const recovered = Boolean(assessment?.recovered) ||
    ["recovery-situation", "recovery-trimester", "recovery-course"].includes(sequenceMode);
  const evidences = items.map(evidence => {
    const level = assessment?.levels[evidence.id];
    const discarded = assessment?.discardedEvidenceIds?.includes(evidence.id) === true;
    const hasGrade = !discarded && Number.isInteger(level) && level > 0 && level <= 5;
    const testLabel = getQuestionFormat(evidence) === "test"
      ? level === 4 ? "AE" : level === 3 ? "AN" : level === 2 ? "AS" : level === 1 ? "NA" : null
      : null;
    const result = discarded
      ? "Descartada: no computa a la nota"
      : exempt && !activityExempt
      ? "No avaluable (exempció)"
      : hasGrade
        ? `${level === NOT_SUBMITTED_LEVEL ? NOT_SUBMITTED_LABEL : testLabel || LEVEL_LABELS[level]} · ${formatGradeWithCode(SCORE_BY_LEVEL[level])}`
        : "Pendent d’avaluar";
    const descriptor = hasGrade && level !== NOT_SUBMITTED_LEVEL
      ? getStudentEvaluationDescriptor(activity, student, evidence, level)
      : "";
    return {
      name: evidence.name,
      contributions: evidenceContributionLabel(evidence),
      weight: getEvidenceActivityWeight(evidence),
      result,
      descriptor,
      capped: hasGrade && !exempt && assessment?.recovered &&
        SCORE_BY_LEVEL[level] > RECOVERED_MAX_SCORE
    };
  });
  return {
    grade, gradeLabel, exempt,
    recovered,
    adapted,
    evaluatedEvidenceCount, feedback: String(assessment?.feedback || ""), evidences,
    itemLabel: config.itemLabel, itemLabelPlural: config.itemLabelPlural,
    solutionLabel: isQuestionBasedEvaluation(activity) ? "Solucionari" : "Criteri d'assoliment",
    studentName: studentName(student), studentGroup: studentGroup(student)
  };
}

function studentReport(activity, student, subjectId, offeringId = null, editableFeedback = false) {
  const report = getStudentReportData(activity, student, subjectId, offeringId);
  const { grade, gradeLabel, exempt, recovered, adapted, evaluatedEvidenceCount, feedback, itemLabel, itemLabelPlural, solutionLabel } = report;
  const gradeClass = grade === null ? "" : gradeColorClass(grade);
  const gradeNote = recovered ? " (recuperada/millorada)" : adapted ? " (adaptada)" : "";
  const evidenceRows = report.evidences.map(evidence => {
    const cappedNote = evidence.capped
      ? `<small>Nota limitada a ${formatGradeWithCode(RECOVERED_MAX_SCORE)} per recuperació.</small>` : "";
    return `<tr>
      <td><strong>${escapeHtml(evidence.name)}</strong><small>${escapeHtml(evidence.contributions)}</small></td>
      <td>${evidence.weight}%</td>
      <td>${escapeHtml(evidence.result)}${cappedNote}${evidence.descriptor ? `<small>${escapeHtml(solutionLabel)}: ${escapeHtml(evidence.descriptor).replaceAll("\n", "<br>")}</small>` : ""}</td>
    </tr>`;
  }).join("");

  return `<article class="report-page">
    <header class="report-header">
      <div><p class="report-eyebrow">Informe d’avaluació</p><h1>${escapeHtml(activity.title)}</h1></div>
      <span class="report-type">${escapeHtml(activity.type)}</span>
    </header>
    <div class="report-student">
      <div><span>Alumne/a</span><strong>${escapeHtml(studentName(student))}</strong></div>
      <div><span>Grup classe</span><strong>${escapeHtml(studentGroup(student))}</strong></div>
      <div><span>Data de l’activitat</span><strong>${escapeHtml(formatDate(activity.date))}</strong></div>
    </div>
    <section class="report-final-grade">
      <div><span>Nota final de l’element</span><small>${exempt ? "Aquest element no es compta en la qualificació de l’alumne/a." : `${evaluatedEvidenceCount} de ${report.evidences.length} ${itemLabelPlural} avaluades`}</small></div>
      <strong class="${gradeClass}">${escapeHtml(gradeLabel + (grade === null ? "" : gradeNote))}</strong>
    </section>
    ${recovered && !exempt ? `<section class="report-recovery"><h2>Activitat recuperada</h2><p>${escapeHtml(RECOVERY_EXPLANATION)}</p></section>` : ""}
    ${adapted && !exempt ? `<section class="report-recovery"><h2>Activitat adaptada</h2><p>La qualificació d’aquesta adaptació substitueix la contribució de la situació d’aprenentatge a les competències.</p></section>` : ""}
    <section class="report-evidence">
      <h2>Progrés per ${itemLabel}</h2>
      <p>La nota de cada ${itemLabel} es mostra sobre 10 amb la seva qualificació textual.</p>
      <table><thead><tr><th>${itemLabel} i competències</th><th>Pes</th><th>Resultat</th></tr></thead><tbody>${evidenceRows || `<tr><td colspan="3">Aquest element encara no té ${itemLabelPlural}.</td></tr>`}</tbody></table>
    </section>
    ${editableFeedback
      ? `<section class="report-feedback"><label for="activity-student-feedback">Retroacció per a ${escapeHtml(studentName(student))}</label><p>Es desa amb l'avaluació d'aquest alumne per a l'element.</p><textarea id="activity-student-feedback" data-activity-feedback data-activity-id="${escapeHtml(activity.id)}" data-student-id="${escapeHtml(student.id)}" data-offering-id="${escapeHtml(offeringId || "")}" maxlength="2000" rows="5" placeholder="Escriu una retroacció específica per a aquest alumne…">${escapeHtml(feedback)}</textarea><small>Fins a 2.000 caràcters</small></section>`
      : feedback.trim() ? `<section class="report-feedback"><h2>Retroacció</h2><p>${escapeHtml(feedback)}</p></section>` : ""}
    <footer class="report-footer"><span>Avaluatró · Informe generat el ${new Intl.DateTimeFormat("ca-ES", { dateStyle: "long" }).format(new Date())}</span><span>NA: No assolit · AS: Assoliment satisfactori · AN: Assoliment notable · AE: Assoliment excel·lent</span></footer>
  </article>`;
}

function reportDocument(activity, students, subjectId, offeringId, reportMarkup = null, titleOverride = null) {
  const title = titleOverride || (students.length === 1
    ? `Informe ${studentName(students[0])} - ${activity.title}`
    : `Informes de l’activitat - ${activity.title}`);
  const reports = reportMarkup ?? students.map(student => studentReport(activity, student, subjectId, offeringId)).join("");
  return `<!doctype html>
<html lang="ca">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; font-family: Arial, sans-serif; color: #303832; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #f2f5f2; font-size: 13px; }
    .report-toolbar { position: sticky; top: 0; z-index: 1; display: flex; justify-content: center; gap: 12px; padding: 14px; border-bottom: 1px solid #dfe5df; background: #fff; }
    .report-toolbar button { padding: 10px 16px; border: 0; border-radius: 6px; background: #2c604b; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
    .report-toolbar span { align-self: center; color: #68736b; font-size: 12px; }
    .report-page { display: flex; min-height: 260mm; flex-direction: column; width: min(210mm, calc(100% - 32px)); margin: 20px auto; padding: 18mm 17mm 14mm; background: #fff; box-shadow: 0 3px 20px #24372d18; page-break-after: always; break-after: page; }
    .report-page:last-child { page-break-after: auto; break-after: auto; }
    .report-header { display: flex; justify-content: space-between; gap: 20px; padding-bottom: 18px; border-bottom: 2px solid #2c604b; }
    .report-eyebrow { margin: 0 0 7px; color: #708177; font-size: 10px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; }
    h1 { margin: 0; font-size: 23px; line-height: 1.25; }
    .report-type { align-self: start; padding: 6px 9px; border-radius: 5px; background: #edf4ef; color: #315d46; font-size: 10px; font-weight: 700; }
    .report-student { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 14px; margin: 20px 0; }
    .report-student div { display: grid; gap: 5px; }
    .report-student span, .report-final-grade span { color: #758078; font-size: 10px; }
    .report-student strong { font-size: 12px; }
    .report-final-grade { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 24px; padding: 16px 18px; border: 1px solid #e6ebe6; border-radius: 8px; background: #fbfcfb; }
    .report-final-grade div { display: grid; gap: 6px; }
    .report-final-grade > strong { padding: 8px 11px; border-radius: 6px; background: #f1f3f1; font-size: 17px; white-space: nowrap; }
    .report-final-grade > strong.grade-warning { background: #fff0ef; color: #a63d37; }
    .report-final-grade > strong.grade-developing { background: #fff8e6; color: #8e6b1f; }
    .report-final-grade > strong.grade-achieved { background: #edf6ef; color: #356847; }
    .report-final-grade > strong.grade-advanced { background: #edf4fb; color: #315f8d; }
    .report-evidence h2 { margin: 0 0 5px; font-size: 15px; }
    .report-evidence > p { margin: 0 0 12px; color: #758078; font-size: 10px; line-height: 1.5; }
    .report-feedback { margin-top: 24px; padding: 14px; border: 1px solid #e6ebe6; border-radius: 8px; background: #fbfcfb; }
    .report-recovery { margin-top: 18px; padding: 12px 14px; border: 1px solid #e8d9a8; border-radius: 8px; background: #fff9e6; }
    .report-recovery h2 { margin: 0 0 6px; font-size: 14px; }
    .report-recovery p { margin: 0; color: #5c4a10; font-size: 11px; line-height: 1.6; }
    .report-feedback h2 { margin: 0 0 7px; font-size: 14px; }
    .report-feedback p { margin: 0; color: #49534b; font-size: 11px; line-height: 1.6; white-space: pre-wrap; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 10px 9px; border-bottom: 1px solid #e9ede9; text-align: left; vertical-align: top; }
    th { background: #f6f8f6; color: #667269; font-size: 9px; text-transform: uppercase; }
    td { font-size: 10px; line-height: 1.5; }
    td strong, td small { display: block; }
    td small { margin-top: 4px; color: #7d877f; font-size: 9px; }
    .report-footer { display: flex; flex-direction: column; gap: 5px; margin-top: auto; padding-top: 18px; color: #89928b; font-size: 8px; }
    @media (max-width: 600px) {
      .report-page { width: 100%; min-height: 0; margin: 0 auto 12px; padding: 22px 16px; }
      .report-student { grid-template-columns: 1fr 1fr; }
      .report-student div:first-child { grid-column: 1 / -1; }
      .report-final-grade { align-items: flex-start; flex-direction: column; gap: 12px; }
    }
    @page { size: A4; margin: 12mm; }
    @media print {
      body { background: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .report-toolbar { display: none; }
      .report-page { width: auto; min-height: 273mm; margin: 0; padding: 5mm 4mm; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="report-toolbar"><button type="button" onclick="window.print()">Imprimeix o desa com a PDF</button><span>Tria «Desa com a PDF» al diàleg d’impressió.</span></div>
  ${reports}
</body>
</html>`;
}

export function getActivityStudentReportMarkup(activityId, studentId, subjectId = null) {
  const activity = data.activities.find(item => item.id === activityId);
  const student = data.students.find(item => item.id === studentId);
  const offerings = getActivityOffers(data, activityId).filter(offer =>
    (!subjectId || offer.subjectId === subjectId) &&
    getOfferingStudents(data, offer).some(item => item.id === studentId)
  );
  const offeringId = offerings.some(offer => offer.id === state.selectedOfferingId)
    ? state.selectedOfferingId
    : offerings.length === 1 ? offerings[0].id : null;
  return activity && student ? studentReport(activity, student, subjectId, offeringId, true) : "";
}

export function openActivityReport(studentId = null) {
  const activity = data.activities.find(item => item.id === state.selectedActivityId);
  if (!activity) return false;

  const offerings = getActivityOffers(data, activity.id).filter(offer =>
    (!state.selectedSubjectId || offer.subjectId === state.selectedSubjectId) &&
    (!state.selectedLevelId || offer.levelId === state.selectedLevelId)
  );
  const selectedOfferingId = offerings.some(offer => offer.id === state.selectedOfferingId)
    ? state.selectedOfferingId
    : offerings.length === 1 ? offerings[0].id : null;
  const selectedOffering = offerings.find(offer => offer.id === selectedOfferingId);
  const classStudents = selectedOffering ? getOfferingStudents(data, selectedOffering) : [];
  const students = studentId
    ? classStudents.filter(student => student.id === studentId)
    : classStudents;
  if (!students.length) return false;

  const reportWindow = window.open("", "_blank");
  if (!reportWindow) return false;
  reportWindow.document.open();
  reportWindow.document.write(reportDocument(activity, students, state.selectedSubjectId, selectedOfferingId));
  reportWindow.document.close();
  return true;
}

function activityGroupReport(activity, group, students, offeringId) {
  const config = getEvaluationConfig(activity);
  const items = getEvaluationItems(activity);
  const grade = getActivityGroupGrade(data, activity, group, offeringId);
  const evidenceRows = items.map(evidence => {
    const score = getActivityGroupEvidenceScore(data, activity, group, offeringId, evidence.id);
    return `<tr><td><strong>${escapeHtml(evidence.name)}</strong><small>${escapeHtml(evidenceContributionLabel(evidence))}</small></td>
      <td>${getEvidenceActivityWeight(evidence)}%</td><td>${score === null ? "Pendent d'avaluar" : formatGradeWithCode(score)}</td></tr>`;
  }).join("");
  const membersMarkup = students.map(student => escapeHtml(studentName(student))).join(", ");
  const gradeLabel = grade === null ? "Pendent d’avaluar" : formatGradeWithCode(grade);
  const gradeClass = grade === null ? "" : gradeColorClass(grade);
  return `<article class="report-page">
    <header class="report-header"><div><p class="report-eyebrow">Informe d’avaluació de l’agrupament</p><h1>${escapeHtml(activity.title)}</h1></div><span class="report-type">${escapeHtml(activity.type)}</span></header>
    <div class="report-student"><div><span>Agrupament</span><strong>${escapeHtml(group.name)}</strong></div><div><span>Membres</span><strong>${membersMarkup || "Sense membres"}</strong></div><div><span>Data de l’activitat</span><strong>${escapeHtml(formatDate(activity.date))}</strong></div></div>
    <section class="report-final-grade"><div><span>Nota mitjana de l'agrupament</span><small>Mitjana de les avaluacions individuals dels components, ponderada per evidència</small></div><strong class="${gradeClass}">${escapeHtml(gradeLabel)}</strong></section>
    <section class="report-evidence"><h2>Progrés mitjà per ${config.itemLabel}</h2><p>Mitjana de les avaluacions individuals dels membres que tenen nota per a cada ${config.itemLabel}.</p>
      <table><thead><tr><th>${config.itemLabel} i competències</th><th>Pes</th><th>Mitjana</th></tr></thead><tbody>${evidenceRows || `<tr><td colspan="3">Aquest element encara no té ${config.itemLabelPlural}.</td></tr>`}</tbody></table>
    </section>
    <footer class="report-footer"><span>Avaluatró · Informe generat el ${new Intl.DateTimeFormat("ca-ES", { dateStyle: "long" }).format(new Date())}</span><span>NA: No assolit · AS: Assoliment satisfactori · AN: Assoliment notable · AE: Assoliment excel·lent</span></footer>
  </article>`;
}

export function openActivityGroupReports() {
  const activity = data.activities.find(item => item.id === state.selectedActivityId);
  if (!activity?.isGroup) return false;
  const offerings = getActivityOffers(data, activity.id).filter(offer =>
    (!state.selectedSubjectId || offer.subjectId === state.selectedSubjectId) &&
    (!state.selectedLevelId || offer.levelId === state.selectedLevelId)
  );
  const offering = offerings.find(item => item.id === state.selectedOfferingId) ||
    (offerings.length === 1 ? offerings[0] : null);
  if (!offering) return false;
  const students = getOfferingStudents(data, offering);
  const reports = activity.groups.map(group => {
    const members = students.filter(student => group.studentIds.includes(student.id));
    return members.length ? activityGroupReport(activity, group, members, offering.id) : "";
  }).filter(Boolean).join("");
  if (!reports) return false;

  const reportWindow = window.open("", "_blank");
  if (!reportWindow) return false;
  reportWindow.document.open();
  reportWindow.document.write(reportDocument(
    activity, [], offering.subjectId, offering.id, reports, `Informes dels agrupaments - ${activity.title}`
  ));
  reportWindow.document.close();
  return true;
}

export function openGroupAssessmentForms(components) {
  const activity = data.activities.find(item => item.id === state.selectedActivityId);
  if (!activity?.isGroup) return false;
  const offerings = getActivityOffers(data, activity.id).filter(offer =>
    (!state.selectedSubjectId || offer.subjectId === state.selectedSubjectId) &&
    (!state.selectedLevelId || offer.levelId === state.selectedLevelId)
  );
  const offering = offerings.find(item => item.id === state.selectedOfferingId) ||
    (offerings.length === 1 ? offerings[0] : null);
  if (!offering) return false;
  const students = getOfferingStudents(data, offering).sort((a, b) => studentName(a).localeCompare(studentName(b), "ca"));
  if (!students.length) return false;

  const scaleHeaders = LEVEL_LABELS.slice(1).map((label, index) =>
    `<th>${escapeHtml(label)}<small>${formatGradeWithCode(SCORE_BY_LEVEL[index + 1])}</small></th>`
  ).join("");
  const config = getEvaluationConfig(activity);
  const evaluationItems = getEvaluationItems(activity);
  const ratingRows = (items, student) => `<table class="worksheet-rating"><thead><tr><th>${config.itemLabel}</th>${scaleHeaders}</tr></thead><tbody>${items.map(evidence =>
    `<tr><th>${escapeHtml(evidence.name)}<small>${getEvidenceActivityWeight(evidence)}% de l'element</small></th>${LEVEL_LABELS.slice(1).map((_, index) => {
      const descriptor = isQuestionBasedEvaluation(activity)
        ? ""
        : getStudentEvaluationDescriptor(activity, student, evidence, index + 1);
      return `<td><span class="worksheet-radio"></span>${descriptor ? `<small class="worksheet-level-descriptor">${escapeHtml(descriptor)}</small>` : ""}</td>`;
    }).join("")}</tr>`
  ).join("")}</tbody></table>`;
  const overallRating = `<table class="worksheet-rating worksheet-overall"><thead><tr><th>Valoració global</th>${scaleHeaders}</tr></thead><tbody><tr><th>Com valores l'acompanyament del docent en aquesta activitat?</th>${LEVEL_LABELS.slice(1).map(() => `<td><span class="worksheet-radio"></span></td>`).join("")}</tr></tbody></table>`;
  const commentSpace = `<div class="worksheet-comment"><strong>Comentari</strong><div></div><div></div></div>`;
  const evidenceWorksheet = (student, group, title, description, target, assessedStudent = student) => worksheetPage(
    student,
    group,
    title,
    description,
    target,
    evaluationItems.length
      ? ratingRows(evaluationItems, assessedStudent)
      : `<p class="worksheet-no-peers">Aquest element encara no té ${config.itemLabelPlural}.</p>`,
    commentSpace
  );
  const worksheetPage = (student, group, title, description, target, body, comments = "") => `<article class="worksheet-page">
    <header class="worksheet-header"><div><p>FITXA D'AVALUACIÓ · ${escapeHtml(title)}</p><h1>${escapeHtml(activity.title)}</h1></div></header>
    <div class="worksheet-student"><span>Alumne/a</span><strong>${escapeHtml(studentName(student))}</strong><span>Agrupament</span><strong>${escapeHtml(group?.name || "Sense agrupament")}</strong>${target ? `<span>${escapeHtml(target.label)}</span><strong>${escapeHtml(target.name)}</strong>` : ""}</div>
    <section class="worksheet-section"><p>${escapeHtml(description)}</p>${body}${comments}</section>
    <footer>Escala de la rúbrica: ${LEVEL_LABELS.slice(1).map((label, index) => `${escapeHtml(label)} (${formatGradeWithCode(SCORE_BY_LEVEL[index + 1])})`).join(" · ")}</footer>
  </article>`;
  const pages = students.map(student => {
    const group = activity.groups.find(item => item.studentIds.includes(student.id));
    const peers = group
      ? students.filter(peer => peer.id !== student.id && group.studentIds.includes(peer.id))
      : [];
    const parts = [];
    if (components.self) {
      parts.push(evidenceWorksheet(student, group, "Autoavaluació", "Valora el teu treball per a cada evidència de la rúbrica.", null));
    }
    if (components.peers) {
      if (peers.length) {
        parts.push(peers.map(peer => evidenceWorksheet(
          student, group, "Coavaluació", "Valora l'aportació d'aquest company o companya per a cada evidència.",
          { label: "Company/a avaluat/da", name: studentName(peer) }, peer
        )).join(""));
      } else {
        parts.push(worksheetPage(
          student, group, "Coavaluació", "Valora per separat l'aportació de cada company o companya del teu agrupament.",
          null, '<p class="worksheet-no-peers">No tens companys assignats a un agrupament d’aquesta activitat.</p>'
        ));
      }
    }
    if (components.teacher) {
      parts.push(worksheetPage(
        student, group, "Avaluació de l'actuació docent", "Valora globalment l'acompanyament del docent durant aquesta activitat.",
        null, overallRating, commentSpace
      ));
    }
    return parts.join("");
  }).join("");

  const reportWindow = window.open("", "_blank");
  if (!reportWindow) return false;
  const title = `Fitxes d'avaluació - ${activity.title}`;
  reportWindow.document.open();
  reportWindow.document.write(`<!doctype html><html lang="ca"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; font-family: Arial, sans-serif; color: #303832; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #f2f5f2; font-size: 12px; }
    .worksheet-toolbar { position: sticky; top: 0; z-index: 1; display: flex; justify-content: center; gap: 12px; padding: 14px; border-bottom: 1px solid #dfe5df; background: #fff; }
    .worksheet-toolbar button { padding: 10px 16px; border: 0; border-radius: 6px; background: #2c604b; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
    .worksheet-toolbar span { align-self: center; color: #68736b; font-size: 11px; }
    .worksheet-page { min-height: 194mm; width: min(281mm, calc(100% - 32px)); margin: 20px auto; padding: 8mm; background: #fff; box-shadow: 0 3px 20px #24372d18; page-break-after: always; break-after: page; }
    .worksheet-page:last-child { page-break-after: auto; break-after: auto; }
    .worksheet-header { display: flex; align-items: end; justify-content: space-between; gap: 12px; padding-bottom: 7px; border-bottom: 2px solid #2c604b; }
    .worksheet-header p { margin: 0 0 4px; color: #708177; font-size: 9px; font-weight: 700; letter-spacing: 1px; }
    h1 { margin: 0; font-size: 19px; }
    .worksheet-student { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1.4fr); gap: 5px 8px; align-items: baseline; margin: 8px 0; }
    .worksheet-student span { color: #758078; font-size: 9px; }
    .worksheet-student strong { font-size: 10px; }
    .worksheet-section { min-height: 0; margin: 0 0 8px; }
    .worksheet-section > p { margin: 0 0 5px; color: #68736b; font-size: 9px; }
    .worksheet-rating { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .worksheet-rating th, .worksheet-rating td { padding: 2px 3px; border: 1px solid #dfe5df; text-align: center; vertical-align: top; overflow-wrap: anywhere; }
    .worksheet-rating th:first-child { width: 15%; text-align: left; }
    .worksheet-rating thead { display: table-header-group; }
    .worksheet-rating tbody tr { break-inside: avoid; page-break-inside: avoid; }
    .worksheet-rating thead th { background: #f3f6f3; font-size: 9px; }
    .worksheet-rating tbody th { font-size: 9px; font-weight: 600; }
    .worksheet-rating small { display: block; margin-top: 1px; color: #78827a; font-size: 7px; font-weight: 400; }
    .worksheet-rating .worksheet-level-descriptor { font-size: 8px; line-height: 1.2; text-align: left; }
    .worksheet-radio { display: inline-block; width: 11px; height: 11px; border: 1px solid #79867c; border-radius: 50%; }
    .worksheet-comment { margin-top: 6px; }
    .worksheet-comment strong { font-size: 9px; }
    .worksheet-comment div { height: 15px; border-bottom: 1px solid #cfd7d0; }
    .worksheet-no-peers { padding: 8px; border: 1px dashed #cfd7d0; color: #68736b; font-size: 10px; }
    .worksheet-page footer { margin-top: 7mm; padding-top: 5px; border-top: 1px solid #e6ebe6; color: #78827a; font-size: 8px; }
    @page { size: A4 landscape; margin: 8mm; }
    @media print {
      html, body { width: 100%; margin: 0; background: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .worksheet-toolbar { display: none; }
      .worksheet-page { width: 100%; min-height: 194mm; margin: 0; padding: 2mm; box-shadow: none; }
      .worksheet-page:last-child { break-after: auto; page-break-after: auto; }
    }
  </style></head><body><div class="worksheet-toolbar"><button type="button" onclick="window.print()">Imprimeix o desa com a PDF</button><span>Tria «Desa com a PDF» al diàleg d’impressió.</span></div>${pages}</body></html>`);
  reportWindow.document.close();
  return true;
}
