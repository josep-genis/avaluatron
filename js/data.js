import { DEFAULT_APPEARANCE, isValidAppearance } from "./themes.js";
import { supportDataAuthorised } from "./compliance.js";
import { institutionAccessLevel, loadInstitutionAccess } from "./institution-access.js";
import { devAccessEnabled } from "./dev-access.js";
import { EDUCATIONAL_LEVEL_NAMES } from "./education.js";
import { mergeCompetencyBank, migrateLegacyTransversalCompetencies, upgradePlaceholderTechnologyCompetencies } from "./competency-bank.js";
import {
  EVALUATION_TYPES, getEvaluationItems, getQuestionFormat, isQuestionBasedEvaluation
} from "./assessment.js";

export const DAILY_FOLLOWUP_CRITERIA = [
  { id: "participation", name: "Participació" },
  { id: "preparation", name: "Preparació" },
  { id: "autonomy", name: "Autonomia" },
  { id: "collaboration", name: "Col·laboració" }
];

export function getDefaultDailyRubric() {
  return {
    weight: 0,
    items: DAILY_FOLLOWUP_CRITERIA.map(criterion => ({
      id: criterion.id,
      name: criterion.name,
      contributions: {}
    }))
  };
}

export const STUDENT_ADAPTATIONS = {
  methodological: "Adaptació metodològica",
  curricular: "Adaptació curricular"
};

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function getSequenceItems(level) {
  return (level.situations || []).flatMap(situation => situation.activities || []);
}

export function isSequenceOverrideItem(item, activities = []) {
  const mode = String(item?.overrideMode || item?.gradeOverrideMode || item?.mechanism || "")
    .toLowerCase().trim().replaceAll(" ", "-").replaceAll("_", "-");
  if (["adaptation", "adaptacio", "adaptació", "adapted", "recovery-situation", "recovery-learning-situation",
    "recuperacio-situacio", "recuperació-situació", "recovery-trimester", "recovery-trimestral", "trimester",
    "recuperacio-trimestre", "recuperació-trimestral", "recovery-course", "recovery-curs", "course",
    "recuperacio-curs", "recuperació-curs"].includes(mode)) return true;
  return false;
}

export function getSequenceItemsHours(items, activities = []) {
  return items.reduce((total, item) =>
    total + (isSequenceOverrideItem(item, activities) ? 0 : Number(item.hours || 0)), 0);
}

export const TRIMESTER_HOURS = 11;
export const DEFAULT_WEEKLY_HOURS = 1;
export const VALID_SUBJECT_SEQUENCE_HOURS = [11, 22, 33];

export function getLevelWeeklyHours(level) {
  const hours = Number(level?.weeklyHours);
  return Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_WEEKLY_HOURS;
}

export function getTrimesterExpectedHours(level) {
  return TRIMESTER_HOURS * getLevelWeeklyHours(level);
}

export function getValidSubjectSequenceHours(level) {
  const trimesterHours = getTrimesterExpectedHours(level);
  return [trimesterHours, trimesterHours * 2, trimesterHours * 3];
}

export function normalizeTrimester(value) {
  const trimester = Number(value);
  return trimester === 2 || trimester === 3 ? trimester : 1;
}

export function getSituationTrimester(situation) {
  return normalizeTrimester(situation?.trimester);
}

export function getSequenceTotalHours(level, activities = []) {
  return getSequenceItemsHours(getSequenceItems(level), activities);
}

export function getSubjectDurationLabel(level, activities = []) {
  const hours = getSequenceTotalHours(level, activities);
  const trimesterHours = getTrimesterExpectedHours(level);
  if (hours === trimesterHours) return "Assignatura trimestral";
  if (hours === trimesterHours * 2) return "Assignatura bitrimestral";
  if (hours === trimesterHours * 3) return "Assignatura anual";
  return null;
}

export function isValidSubjectSequenceHours(level, activities = []) {
  return getValidSubjectSequenceHours(level).includes(getSequenceTotalHours(level, activities));
}

export function getTrimesterSequenceItems(level, trimester) {
  const target = normalizeTrimester(trimester);
  return (level.situations || []).flatMap(situation =>
    getSituationTrimester(situation) === target ? (situation.activities || []) : []
  );
}

export function isLectureItem(item) {
  return item.kind === "lecture";
}

// Només els elements de seqüència que apunten a una activitat avaluable.
export function getSequenceActivities(level) {
  return getSequenceItems(level).filter(item => !isLectureItem(item));
}

export function getCurrentAcademicYear(data) {
  return data.academicYears.find(year => year.id === data.currentAcademicYearId) || null;
}

export function getStudentEnrollment(student, academicYearId) {
  return student.enrollments?.find(enrollment => enrollment.academicYearId === academicYearId) ||
    (student.academicYearId === academicYearId
      ? {
          academicYearId,
          classGroupId: student.classGroupId,
          subgroupId: student.subgroupId,
          additionalGroupIds: student.additionalGroupIds || []
        }
      : null);
}

function personName(value) {
  return String(value || "").trim().toLocaleLowerCase("ca");
}

function sameTeacher(accountId, profileName, dutyAccountId, dutyName) {
  if (accountId && dutyAccountId && accountId === dutyAccountId) return true;
  const left = personName(profileName);
  const right = personName(dutyName);
  return Boolean(left && right && left === right);
}

function teacherDuties(data, accountId) {
  const profileName = data.teacherProfile?.name || "";
  const teaches = (data.subjectTeachers || []).filter(item =>
    sameTeacher(accountId, profileName, item.teacherAccountId, item.teacherName)
  );
  const tutors = (data.classTutors || []).filter(item =>
    sameTeacher(accountId, profileName, item.tutorAccountId, item.tutorName)
  );
  return { teaches, tutors, restricted: teaches.length > 0 || tutors.length > 0 };
}

function teacherResourceLevel(resourceId) {
  return institutionAccessLevel(loadInstitutionAccess(), "teacher", resourceId);
}

export function hasLimitedAccess(data, accountId) {
  if (devAccessEnabled()) return false;
  return teacherDuties(data, accountId).restricted;
}

export function isTeacherStudent(data, studentId, accountId) {
  if (!canSeeStudent(data, studentId, accountId)) return false;
  if (hasLimitedAccess(data, accountId)) return true;
  const student = data.students.find(item => item.id === studentId);
  const enrollment = student && getStudentEnrollment(student, data.currentAcademicYearId);
  return Boolean(enrollment?.classGroupId || enrollment?.additionalGroupIds?.length);
}

export function canSeeStudent(data, studentId, accountId) {
  if (devAccessEnabled()) return true;
  const access = teacherDuties(data, accountId);
  if (!access.restricted) return true;
  const student = data.students.find(item => item.id === studentId);
  if (!student) return false;
  const seeGroups = teacherResourceLevel("group-grades") !== "none";
  const seeSubjects = teacherResourceLevel("subject-grades") !== "none";
  for (const duty of access.tutors) {
    if (!seeGroups) break;
    const group = data.classGroups.find(item => item.id === duty.classGroupId);
    if (group && getStudentEnrollment(student, group.academicYearId)?.classGroupId === group.id) return true;
  }
  for (const duty of access.teaches) {
    if (!seeSubjects) break;
    const offers = data.teachingOffers.filter(offer =>
      offer.subjectId === duty.subjectId &&
      (!duty.offeringId || offer.id === duty.offeringId) &&
      [...(offer.classGroupIds || []), ...(offer.additionalGroupIds || [])].includes(duty.classGroupId)
    );
    for (const offer of offers) {
      const enrollment = getStudentEnrollment(student, offer.academicYearId);
      if (!enrollment) continue;
      if (enrollment.classGroupId === duty.classGroupId ||
        (enrollment.additionalGroupIds || []).includes(duty.classGroupId)) return true;
    }
  }
  return false;
}

export function canSeeSubject(data, subjectId, accountId) {
  if (devAccessEnabled()) return true;
  const access = teacherDuties(data, accountId);
  if (!access.restricted) return true;
  if (teacherResourceLevel("subject-grades") !== "none" &&
    access.teaches.some(item => item.subjectId === subjectId)) return true;
  if (teacherResourceLevel("group-grades") === "none") return false;
  const tutorGroups = new Set(access.tutors.map(item => item.classGroupId));
  return data.teachingOffers.some(offer =>
    offer.subjectId === subjectId && offer.classGroupIds.some(id => tutorGroups.has(id))
  );
}

export function canSeeClassGroup(data, classGroupId, accountId) {
  if (devAccessEnabled()) return true;
  const access = teacherDuties(data, accountId);
  if (!access.restricted) return true;
  const tutors = teacherResourceLevel("group-grades") !== "none" &&
    access.tutors.some(item => item.classGroupId === classGroupId);
  const teaches = teacherResourceLevel("subject-grades") !== "none" &&
    access.teaches.some(item => item.classGroupId === classGroupId);
  return tutors || teaches;
}

export function canEditSubjectRecords(data, subjectId, accountId) {
  if (devAccessEnabled()) return true;
  const access = teacherDuties(data, accountId);
  if (!access.restricted) return true;
  return teacherResourceLevel("subject-grades") === "write" &&
    access.teaches.some(item => item.subjectId === subjectId);
}

export function canTeacherEditSubjectRubric(data, subjectId, accountId) {
  if (devAccessEnabled()) return Boolean(subjectId);
  if (!subjectId) return false;
  const access = teacherDuties(data, accountId);
  if (access.restricted) {
    return teacherResourceLevel("subject-grades") === "write" &&
      access.teaches.some(item => item.subjectId === subjectId);
  }
  const subject = data.subjects.find(item => item.id === subjectId);
  if (!subject) return false;
  if (!accountId) return true;
  if (!subject.ownerId) return true;
  if (subject.ownerId === accountId) return true;
  return (subject.responsibleTeacherIds || []).includes(accountId);
}

export function canTeacherGradeEvidence(data, subjectId, offeringId, classGroupId, additionalGroupIds, accountId, teacherName) {
  if (!subjectId || !offeringId) return false;
  const subject = data.subjects.find(item => item.id === subjectId);
  if (!subject) return false;
  const offering = data.teachingOffers.find(item =>
    item.id === offeringId &&
    item.subjectId === subjectId &&
    item.status === "active" &&
    item.academicYearId === data.currentAcademicYearId
  );
  if (!offering) return false;
  if (devAccessEnabled()) return true;
  if (teacherDuties(data, accountId).restricted && teacherResourceLevel("subject-grades") !== "write") return false;

  const studentGroupIds = new Set([
    ...(classGroupId ? [classGroupId] : []),
    ...(additionalGroupIds || [])
  ]);
  const configuredGroupIds = new Set([
    ...offering.classGroupIds,
    ...(offering.additionalGroupIds || [])
  ]);
  const assignments = (data.subjectTeachers || []).filter(item =>
    item.subjectId === subjectId &&
    studentGroupIds.has(item.classGroupId) &&
    configuredGroupIds.has(item.classGroupId) &&
    (!item.offeringId || item.offeringId === offeringId)
  );

  if (accountId && assignments.some(item => item.teacherAccountId === accountId)) return true;
  if (!teacherName?.trim()) return false;

  return assignments.some(item =>
    item.teacherName?.trim().toLocaleLowerCase("ca") === teacherName.trim().toLocaleLowerCase("ca")
  );
}

export function getStudentEvaluationDescriptor(activity, student, evidence, level) {
  const isQuestion = isQuestionBasedEvaluation(activity);
  const commonDescriptor = isQuestion
    ? evidence.answerKey || ""
    : evidence.descriptors?.[String(level)] || "";
  if (isQuestion || !supportDataAuthorised()) return commonDescriptor;
  const adaptations = student.adaptations || [];
  const specificDescriptors = adaptations.map(adaptation =>
    activity.adaptedDescriptors?.[adaptation]?.[evidence.id]?.[String(level)] || ""
  );
  if (!specificDescriptors.some(Boolean)) return commonDescriptor;
  return adaptations.map((adaptation, index) => {
    const descriptor = specificDescriptors[index] || commonDescriptor;
    return descriptor ? `${STUDENT_ADAPTATIONS[adaptation]}: ${descriptor}` : "";
  }).filter(Boolean).join("\n");
}

export function getOfferingStudents(data, offering) {
  const classGroupIds = new Set(offering.classGroupIds);
  const additionalGroupIds = new Set(offering.additionalGroupIds);
  return data.students.filter(student => {
    const enrollment = getStudentEnrollment(student, offering.academicYearId);
    return enrollment && (
      classGroupIds.has(enrollment.classGroupId) ||
      enrollment.additionalGroupIds.some(groupId => additionalGroupIds.has(groupId))
    );
  });
}

export function isStudentAssociatedWithOffering(data, offering, studentId) {
  return offering.studentIds?.includes(studentId) ||
    getOfferingStudents(data, offering).some(student => student.id === studentId);
}

export function getActivityOffers(data, activityId, currentOnly = true) {
  return data.teachingOffers.filter(offering => {
    if (currentOnly && (offering.status !== "active" || offering.academicYearId !== data.currentAcademicYearId)) return false;
    const level = data.subjects.find(subject => subject.id === offering.subjectId)
      ?.levels.find(item => item.id === offering.levelId);
    return level && getSequenceActivities(level).some(item => item.activityId === activityId);
  });
}

export function getLevelOffers(data, levelId, subjectId = null, currentOnly = true) {
  return data.teachingOffers.filter(offer =>
    offer.levelId === levelId &&
    (!subjectId || offer.subjectId === subjectId) &&
    (!currentOnly || offer.status === "active" && offer.academicYearId === data.currentAcademicYearId)
  );
}

export function getLevelStudents(students, level, academicYearId = null) {
  const classGroupIds = new Set(level.classGroupIds);
  const additionalGroupIds = new Set(level.additionalGroupIds || []);
  return students.filter(student => {
    const enrollment = academicYearId ? getStudentEnrollment(student, academicYearId) : student;
    return enrollment && (
      classGroupIds.has(enrollment.classGroupId) ||
      (enrollment.additionalGroupIds || []).some(groupId => additionalGroupIds.has(groupId))
    );
  });
}

function currentAcademicYearName(date = new Date()) {
  const startYear = date.getMonth() >= 8 ? date.getFullYear() : date.getFullYear() - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
}

function migrateVersionOne(value, makeId) {
  const academicYear = { id: makeId("curs"), name: currentAcademicYearName(), isCurrent: true };
  value.academicYears = [academicYear];
  value.currentAcademicYearId = academicYear.id;
  value.classGroups ??= [];
  for (const group of value.classGroups) group.academicYearId = academicYear.id;
  for (const student of value.students) {
    student.academicYearId = academicYear.id;
    student.enrollments = [{
      academicYearId: academicYear.id,
      classGroupId: student.classGroupId || "",
      subgroupId: student.subgroupId || "",
      additionalGroupIds: student.additionalGroupIds || []
    }];
  }
  value.teachingOffers = [];
  for (const subject of value.subjects || []) {
    for (const level of subject.levels || []) {
      const classGroupIds = [...new Set(level.classGroupIds || [])];
      const additionalGroupIds = [...new Set(level.additionalGroupIds || [])];
      if (!classGroupIds.length && !additionalGroupIds.length) continue;
      value.teachingOffers.push({
        id: makeId("oferta"),
        subjectId: subject.id,
        levelId: level.id,
        academicYearId: academicYear.id,
        classGroupIds,
        additionalGroupIds,
        studentIds: [],
        status: "active"
      });
    }
  }
  for (const offer of value.teachingOffers) {
    offer.studentIds = getOfferingStudents(value, offer).map(student => student.id);
  }
  const assessments = value.assessments || [];
  value.assessments = assessments.flatMap(assessment => {
    const matchingOffers = value.teachingOffers.filter(offer => {
      const level = value.subjects.find(subject => subject.id === offer.subjectId)?.levels.find(item => item.id === offer.levelId);
      const legacyItems = Array.isArray(level?.sequence) ? level.sequence : [];
      const nestedItems = (Array.isArray(level?.situations) ? level.situations : [])
        .flatMap(situation => Array.isArray(situation?.activities) ? situation.activities : []);
      return [...legacyItems, ...nestedItems].some(item => item?.activityId === assessment.activityId)
        && getOfferingStudents(value, offer).some(student => student.id === assessment.studentId);
    });
    return matchingOffers.length
      ? matchingOffers.map(offer => ({ ...assessment, levels: { ...assessment.levels }, offeringId: offer.id }))
      : [{ ...assessment, offeringId: "" }];
  });
  for (const subject of value.subjects) {
    for (const level of subject.levels || []) {
      delete level.classGroupIds;
      delete level.additionalGroupIds;
    }
  }
  value.schemaVersion = 2;
}

export function validateData(value, makeId) {
  if (!value || ![1, 2].includes(value.schemaVersion) || !["students", "competencies", "activities", "assessments"].every(key => Array.isArray(value[key]))) {
    throw new Error("el fitxer no té un format Avaluatró vàlid (versió 1 o 2).");
  }
  if (value.schemaVersion === 2 && (!Array.isArray(value.academicYears) || !Array.isArray(value.teachingOffers))) {
    throw new Error("les llistes de cursos acadèmics i ofertes docents no són vàlides.");
  }
  if (value.schemaVersion === 2) value.currentAcademicYearId ??= "";
  value.classGroups ??= [];
  value.additionalGroups ??= [];
  value.subjects ??= [];
  value.subjectTeachers ??= [];
  value.classTutors ??= [];
  value.dailyAssessments ??= [];
  value.subjectExemptions ??= [];
  value.activityExemptions ??= [];
  value.teacherProfile ??= { name: "", role: "", institution: "" };
  if (value.teacherProfile && typeof value.teacherProfile === "object") value.teacherProfile.appearance ??= { ...DEFAULT_APPEARANCE };
  if (!Array.isArray(value.classGroups)) throw new Error("la llista de grups classe no és vàlida.");
  if (!Array.isArray(value.additionalGroups)) throw new Error("la llista de grups addicionals no és vàlida.");
  if (!Array.isArray(value.subjects)) throw new Error("la llista d'assignatures no és vàlida.");
  if (!Array.isArray(value.subjectTeachers)) throw new Error("la llista de professors per assignatura no és vàlida.");
  if (!Array.isArray(value.classTutors)) throw new Error("la llista de tutors de grup no és vàlida.");
  if (!Array.isArray(value.dailyAssessments)) throw new Error("la llista de seguiments diaris no és vàlida.");
  if (!Array.isArray(value.subjectExemptions)) throw new Error("la llista d'exempcions d'assignatura no és vàlida.");
  if (!Array.isArray(value.activityExemptions)) throw new Error("la llista d'exempcions d'activitat no és vàlida.");
  if (!value.teacherProfile || typeof value.teacherProfile !== "object" || Array.isArray(value.teacherProfile) ||
    ["name", "role", "institution"].some(key =>
      typeof value.teacherProfile[key] !== "string" || value.teacherProfile[key].length > 120
    )) {
    throw new Error("el perfil docent no és vàlid.");
  }
  if (!isValidAppearance(value.teacherProfile.appearance)) {
    throw new Error("l'aparença del perfil docent no és vàlida.");
  }
  for (const subject of value.subjects) {
    if (!subject || typeof subject !== "object") continue;
    if (typeof subject.ownerId !== "string") subject.ownerId = null;
    if (!subject.dailyRubric || typeof subject.dailyRubric !== "object" || Array.isArray(subject.dailyRubric)) {
      subject.dailyRubric = getDefaultDailyRubric();
    } else {
      const weight = Number(subject.dailyRubric.weight);
      subject.dailyRubric.weight = Number.isFinite(weight) ? Math.max(0, Math.min(100, Math.round(weight))) : 0;
      if (!Array.isArray(subject.dailyRubric.items)) subject.dailyRubric.items = getDefaultDailyRubric().items;
      for (const criterion of DAILY_FOLLOWUP_CRITERIA) {
        let item = subject.dailyRubric.items.find(entry => entry?.id === criterion.id);
        if (!item) {
          item = { id: criterion.id, name: criterion.name, contributions: {} };
          subject.dailyRubric.items.push(item);
        }
        item.name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : criterion.name;
        if (!item.contributions || typeof item.contributions !== "object" || Array.isArray(item.contributions)) item.contributions = {};
        for (const [competencyId, contribution] of Object.entries(item.contributions)) {
          const amount = Number(contribution);
          if (!Number.isFinite(amount) || amount <= 0 || amount > 100) delete item.contributions[competencyId];
          else item.contributions[competencyId] = Math.round(amount);
        }
      }
      subject.dailyRubric.items = subject.dailyRubric.items.filter(item =>
        item && DAILY_FOLLOWUP_CRITERIA.some(criterion => criterion.id === item.id)
      );
    }
    if (!Array.isArray(subject.responsibleTeacherIds)) {
      subject.responsibleTeacherIds = [];
    } else {
      subject.responsibleTeacherIds = [...new Set(subject.responsibleTeacherIds
        .filter(id => typeof id === "string")
        .map(id => id.trim())
        .filter(Boolean))];
    }
    if (!Array.isArray(subject.responsibleTeachers)) {
      subject.responsibleTeachers = [];
    } else {
      subject.responsibleTeachers = [...new Set(subject.responsibleTeachers
        .filter(name => typeof name === "string")
        .map(name => name.trim())
        .filter(Boolean))];
    }
    const hasLegacyLevelData = subject && typeof subject === "object" &&
      ["level", "classGroupIds", "sequence"].some(key => Object.hasOwn(subject, key));
    if (subject && typeof subject === "object" && !Object.hasOwn(subject, "levels") && hasLegacyLevelData) {
      subject.levels = [{
        id: makeId("niv"),
        name: subject.level || "",
        classGroupIds: subject.classGroupIds || [],
        sequence: subject.sequence || [],
        situations: subject.situations || []
      }];
      delete subject.level;
      delete subject.classGroupIds;
      delete subject.sequence;
    }
  }
  const legacyGroupNames = [...new Set(value.students.map(student => student.group?.trim()).filter(Boolean))];
  for (const name of legacyGroupNames) {
    let classGroup = value.classGroups.find(item => item.name === name);
    if (!classGroup) {
      classGroup = { id: makeId("gc"), name, subgroups: [] };
      value.classGroups.push(classGroup);
    }
    for (const student of value.students) {
      if (student.group?.trim() === name && !student.classGroupId) {
        student.classGroupId = classGroup.id;
        student.subgroupId = "";
      }
    }
  }
  for (const student of value.students) {
    if (typeof student.firstName !== "string" || typeof student.lastName !== "string") {
      const legacyName = String(student.name || "").trim();
      const [firstName = "", ...lastNames] = legacyName.split(/\s+/);
      student.firstName ??= firstName;
      student.lastName ??= lastNames.join(" ");
    }
    delete student.name;
    student.classGroupId ||= "";
    student.subgroupId ||= "";
    student.additionalGroupIds ||= [];
    if (student.adaptations === undefined) {
      student.adaptations = student.adaptation === undefined || student.adaptation === ""
        ? []
        : Object.hasOwn(STUDENT_ADAPTATIONS, student.adaptation)
          ? [student.adaptation]
          : student.adaptation;
    }
    if (Array.isArray(student.adaptations) &&
      student.adaptations.includes("curricular") &&
      !student.adaptations.includes("methodological")) {
      student.adaptations.unshift("methodological");
    }
    delete student.adaptation;
    delete student.group;
  }
  for (const classGroup of value.classGroups) classGroup.subgroups ||= [];
  if (value.schemaVersion === 1) migrateVersionOne(value, makeId);
  migrateLegacyTransversalCompetencies(value);
  mergeCompetencyBank(value.competencies);
  upgradePlaceholderTechnologyCompetencies(value.competencies);
  for (const competency of value.competencies) {
    if (!competency || typeof competency !== "object") continue;
    competency.description ??= "";
    if (!["transversal", "specific"].includes(competency.competencyType)) {
      competency.competencyType = (competency.subjects || []).includes("Competències transversals")
        ? "transversal"
        : "specific";
    }
    competency.learningOutcomes ??= [];
    competency.sabers ??= [];
    if (!Array.isArray(competency.sabers) || competency.sabers.some(saber => typeof saber?.id !== "string" || typeof saber.block !== "string" || typeof saber.text !== "string")) {
      throw new Error("hi ha una competència amb sabers invàlids.");
    }
    for (const tagList of ["educationalLevels", "subjects"]) {
      competency[tagList] ??= [];
      if (!Array.isArray(competency[tagList]) || competency[tagList].some(tag => typeof tag !== "string")) throw new Error("hi ha una competència amb etiquetes invàlides.");
    }
    if (!Array.isArray(competency.learningOutcomes)) throw new Error("hi ha una competència amb resultats d'aprenentatge invàlids.");
    for (const outcome of competency.learningOutcomes) {
      outcome.description ??= "";
      outcome.criteria ??= [];
      if (typeof outcome.id !== "string" || typeof outcome.name !== "string" || !Array.isArray(outcome.criteria) || outcome.criteria.some(criterion => typeof criterion?.id !== "string" || typeof criterion.text !== "string")) {
        throw new Error("hi ha un resultat d'aprenentatge invàlid.");
      }
    }
  }
  const ids = new Set();
  for (const listName of ["students", "competencies", "activities", "classGroups", "additionalGroups", "academicYears", "teachingOffers"]) {
    for (const record of value[listName]) {
      if (!record || typeof record.id !== "string" || !record.id || typeof record.name !== "string" && !["activities", "students", "teachingOffers"].includes(listName)) {
        throw new Error(`hi ha un registre invàlid a «${listName}».`);
      }
      if (ids.has(record.id)) throw new Error("hi ha identificadors duplicats.");
      ids.add(record.id);
      if (listName === "classGroups") {
        if (!Array.isArray(record.subgroups)) throw new Error("hi ha un grup classe invàlid.");
        for (const subgroup of record.subgroups) {
          if (!subgroup || typeof subgroup.id !== "string" || !subgroup.id || typeof subgroup.name !== "string" || ids.has(subgroup.id)) {
            throw new Error("hi ha un desdoblament invàlid o amb un identificador duplicat.");
          }
          ids.add(subgroup.id);
        }
      }
      if (listName === "academicYears" && (typeof record.name !== "string" || !record.name.trim())) {
        throw new Error("hi ha un curs acadèmic invàlid.");
      }
    }
    for (const student of value.students) {
      if (typeof student.firstName !== "string" || !student.firstName.trim() || typeof student.lastName !== "string") {
        throw new Error("cada alumne ha de tenir noms i cognoms vàlids.");
      }
      if (!Array.isArray(student.adaptations) ||
        new Set(student.adaptations).size !== student.adaptations.length ||
        student.adaptations.some(adaptation => !Object.hasOwn(STUDENT_ADAPTATIONS, adaptation))) {
        throw new Error("hi ha etiquetes d'adaptació d'alumne no vàlides.");
      }
    }
  }
  const studentIds = new Set(value.students.map(student => student.id));
  const classGroupIds = new Set(value.classGroups.map(classGroup => classGroup.id));
  const tutorGroups = new Set();
  for (const tutor of value.classTutors) {
    const tutorName = typeof tutor?.tutorName === "string" ? tutor.tutorName.trim() : "";
    const tutorAccountId = tutor?.tutorAccountId == null || tutor.tutorAccountId === ""
      ? null
      : String(tutor.tutorAccountId);
    if (!tutor || typeof tutor.classGroupId !== "string" || !classGroupIds.has(tutor.classGroupId) ||
      !tutorName || tutorName.length > 120 || tutorAccountId && tutorAccountId.length > 80 ||
      tutorGroups.has(tutor.classGroupId)) {
      throw new Error("hi ha un tutor de grup invàlid o duplicat.");
    }
    tutor.tutorName = tutorName;
    tutor.tutorAccountId = tutorAccountId;
    tutorGroups.add(tutor.classGroupId);
  }
  const subgroupIds = new Set(value.classGroups.flatMap(classGroup => classGroup.subgroups.map(subgroup => subgroup.id)));
  const additionalGroupIds = new Set(value.additionalGroups.map(group => group.id));
  const academicYearIds = new Set(value.academicYears.map(year => year.id));
  if (!value.academicYears.length || !academicYearIds.has(value.currentAcademicYearId) ||
    value.academicYears.filter(year => year.isCurrent).length !== 1 ||
    !value.academicYears.find(year => year.id === value.currentAcademicYearId)?.isCurrent) {
    throw new Error("cal que hi hagi exactament un curs acadèmic vigent.");
  }
  for (const group of value.classGroups) group.academicYearId ||= value.currentAcademicYearId;
  if (value.classGroups.some(group => !academicYearIds.has(group.academicYearId))) {
    throw new Error("hi ha un grup classe sense curs acadèmic vàlid.");
  }
  for (const student of value.students) {
    student.academicYearId ||= value.currentAcademicYearId;
    student.positiveNegativeBalances ??= {};
    student.positiveNegativeCounts ??= {};
    if (!student.positiveNegativeBalances || typeof student.positiveNegativeBalances !== "object" ||
      Array.isArray(student.positiveNegativeBalances) ||
      Object.entries(student.positiveNegativeBalances).some(([yearId, balance]) =>
        !academicYearIds.has(yearId) || !Number.isInteger(balance))) {
      throw new Error("hi ha un saldo de positius i negatius invàlid.");
    }
    if (!student.positiveNegativeCounts || typeof student.positiveNegativeCounts !== "object" ||
      Array.isArray(student.positiveNegativeCounts)) {
      throw new Error("hi ha un recompte de positius i negatius invàlid.");
    }
    if (!Object.keys(student.positiveNegativeBalances).length) {
      const migratedBalance = (value.dailyAssessments || [])
        .filter(assessment => assessment.studentId === student.id)
        .reduce((total, assessment) => total + (Number.isInteger(assessment.positiveNegativeBalance) ? assessment.positiveNegativeBalance : 0), 0);
      if (migratedBalance) student.positiveNegativeBalances[value.currentAcademicYearId] = migratedBalance;
    }
    for (const [yearId, balance] of Object.entries(student.positiveNegativeBalances)) {
      if (!student.positiveNegativeCounts[yearId]) {
        student.positiveNegativeCounts[yearId] = {
          positives: Math.max(balance, 0),
          negatives: Math.max(-balance, 0)
        };
      }
      const counts = student.positiveNegativeCounts[yearId];
      if (!counts || !Number.isInteger(counts.positives) || !Number.isInteger(counts.negatives) ||
        counts.positives < 0 || counts.negatives < 0) {
        throw new Error("hi ha un recompte de positius i negatius invàlid.");
      }
    }
    student.enrollments ??= [{
      academicYearId: student.academicYearId,
      classGroupId: student.classGroupId || "",
      subgroupId: student.subgroupId || "",
      additionalGroupIds: student.additionalGroupIds || []
    }];
    if (!Array.isArray(student.enrollments) || student.enrollments.some(enrollment =>
      !academicYearIds.has(enrollment.academicYearId) ||
      enrollment.classGroupId && !classGroupIds.has(enrollment.classGroupId) ||
      enrollment.subgroupId && !subgroupIds.has(enrollment.subgroupId) ||
      !Array.isArray(enrollment.additionalGroupIds) ||
      enrollment.additionalGroupIds.some(id => !additionalGroupIds.has(id)) ||
      new Set(enrollment.additionalGroupIds).size !== enrollment.additionalGroupIds.length
    )) {
      throw new Error("hi ha una matrícula d'alumne invàlida.");
    }
    if (new Set(student.enrollments.map(enrollment => enrollment.academicYearId)).size !== student.enrollments.length ||
      student.enrollments.some(enrollment => {
        const group = value.classGroups.find(item => item.id === enrollment.classGroupId);
        const subgroup = group?.subgroups.find(item => item.id === enrollment.subgroupId);
        return enrollment.classGroupId && group?.academicYearId !== enrollment.academicYearId ||
          enrollment.subgroupId && (!subgroup || !group?.subgroups.some(item => item.id === enrollment.subgroupId));
      })) {
      throw new Error("un alumne té matrícules duplicades o una assignació de grup invàlida.");
    }
    const currentEnrollment = getStudentEnrollment(student, value.currentAcademicYearId);
    Object.assign(student, {
      academicYearId: value.currentAcademicYearId,
      classGroupId: currentEnrollment?.classGroupId || "",
      subgroupId: currentEnrollment?.subgroupId || "",
      additionalGroupIds: currentEnrollment?.additionalGroupIds || []
    });
  }
  for (const student of value.students) {
    if (!Array.isArray(student.additionalGroupIds) || student.additionalGroupIds.some(id => !additionalGroupIds.has(id)) ||
      new Set(student.additionalGroupIds).size !== student.additionalGroupIds.length) {
      throw new Error("hi ha un alumne assignat a un grup addicional inexistent o repetit.");
    }
    if (student.classGroupId && !classGroupIds.has(student.classGroupId)) throw new Error("hi ha un alumne assignat a un grup classe inexistent.");
    if (student.subgroupId && !subgroupIds.has(student.subgroupId)) throw new Error("hi ha un alumne assignat a un desdoblament inexistent.");
    const assignedClassGroup = value.classGroups.find(classGroup => classGroup.id === student.classGroupId);
    if (student.subgroupId && !assignedClassGroup?.subgroups.some(subgroup => subgroup.id === student.subgroupId)) {
      throw new Error("el desdoblament d'un alumne no correspon al seu grup classe.");
    }
  }
  const competencyIds = new Set(value.competencies.map(competency => competency.id));
  const legacyLectures = new Map(value.activities.filter(activity => activity?.type === "Magistral").map(activity => [activity.id, activity]));
  const convertedLectureIds = new Set();
  const legacyRecoveryTargets = new Map();
  const legacyAdaptationIds = new Set();
  for (const activity of value.activities) {
    if (activity?.type === "Recuperació / millora") {
      const target = ["situation", "course"].includes(activity.recoveryTarget) ? activity.recoveryTarget : "trimester";
      legacyRecoveryTargets.set(activity.id, target);
      activity.type = "Prova";
      delete activity.recoveryTarget;
    } else if (activity?.type === "Adaptació" || activity?.adapted === true || activity?.adaptation === true) {
      legacyAdaptationIds.add(activity.id);
      activity.type = "Activitat";
      delete activity.adapted;
      delete activity.adaptation;
    }
    if (activity && typeof activity === "object" && !EVALUATION_TYPES[activity.type]) activity.type = "Activitat";
  }
  const activityIds = new Set(value.activities.map(activity => activity.id));
  for (const activity of value.activities) {
    const isQuestion = isQuestionBasedEvaluation(activity);
    if (Array.isArray(activity.criteria) && !Array.isArray(activity.evidences) && !Array.isArray(activity.questions)) {
      const legacyItems = activity.criteria.map(criterion => criterion && ({
        id: criterion.id,
        name: criterion.name,
        contributions: { [criterion.competencyId]: criterion.weight }
      }));
      if (isQuestion) {
        activity.questions = legacyItems.map(item => ({ ...item, answerKey: "", questionFormat: "desenvolupament" }));
      } else {
        activity.evidences = legacyItems;
      }
    }
    if (isQuestion && !Array.isArray(activity.questions) && Array.isArray(activity.evidences)) {
      activity.conversionData ??= {};
      activity.conversionData.Activitat = Object.fromEntries(activity.evidences.map(evidence => [
        evidence.id, { descriptors: evidence.descriptors || {} }
      ]));
      activity.questions = activity.evidences.map(evidence => ({
        id: evidence.id,
        name: evidence.name,
        contributions: evidence.contributions,
        answerKey: evidence.descriptors?.["4"] || "",
        questionFormat: "desenvolupament"
      }));
      delete activity.evidences;
    }
    delete activity.criteria;
    const itemCollection = isQuestion ? "questions" : "evidences";
    if (typeof activity.title !== "string" || !Array.isArray(activity[itemCollection]) ||
      isQuestion && Array.isArray(activity.evidences) ||
      !isQuestion && Array.isArray(activity.questions)) {
      throw new Error("hi ha un element avaluable invàlid.");
    }
    for (const item of getEvaluationItems(activity)) {
      if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id) ||
        typeof item.name !== "string" || !item.name.trim() ||
        !item.contributions || typeof item.contributions !== "object" || Array.isArray(item.contributions) ||
        !Object.keys(item.contributions).length ||
        Object.entries(item.contributions).some(([competencyId, weight]) => !competencyIds.has(competencyId) || !Number.isFinite(Number(weight)) || Number(weight) <= 0 || Number(weight) > 100)) {
        throw new Error("hi ha una evidència o pregunta invàlida o sense competències associades.");
      }
      if (isQuestion) {
        item.answerKey ??= "";
        item.questionFormat ??= "desenvolupament";
        if (typeof item.answerKey !== "string" || item.answerKey.length > 2000 ||
          !["test", "desenvolupament"].includes(item.questionFormat) ||
          "descriptors" in item || "preservedAchievementLevels" in item) {
          throw new Error("hi ha un solucionari invàlid a la prova.");
        }
      } else {
        item.descriptors ??= {};
        if (!item.descriptors || typeof item.descriptors !== "object" || Array.isArray(item.descriptors) ||
          Object.entries(item.descriptors).some(([level, descriptor]) =>
            !["1", "2", "3", "4"].includes(level) || typeof descriptor !== "string" || descriptor.length > 500
          ) || "answerKey" in item) {
          throw new Error("hi ha criteris d'avaluació invàlids a la rúbrica.");
        }
      }
      delete item.weight;
      ids.add(item.id);
    }
    if (activity.adaptedDescriptors !== undefined) {
      const currentItemIds = new Set(getEvaluationItems(activity).map(item => item.id));
      if (!activity.adaptedDescriptors || typeof activity.adaptedDescriptors !== "object" ||
        Array.isArray(activity.adaptedDescriptors) ||
        Object.entries(activity.adaptedDescriptors).some(([adaptation, items]) =>
          !Object.hasOwn(STUDENT_ADAPTATIONS, adaptation) ||
          !items || typeof items !== "object" || Array.isArray(items) ||
          Object.entries(items).some(([itemId, descriptors]) =>
            !currentItemIds.has(itemId) || !descriptors || typeof descriptors !== "object" ||
            Array.isArray(descriptors) || Object.entries(descriptors).some(([level, descriptor]) =>
              !["1", "2", "3", "4"].includes(level) ||
              typeof descriptor !== "string" || descriptor.length > 500
            )
          )
        )) {
        throw new Error("hi ha descriptors adaptats invàlids a la rúbrica.");
      }
    }
    if (activity.conversionData !== undefined) {
      const currentItemIds = new Set(getEvaluationItems(activity).map(item => item.id));
      if (!activity.conversionData || typeof activity.conversionData !== "object" || Array.isArray(activity.conversionData)) {
        delete activity.conversionData;
      } else {
      for (const [type, snapshots] of Object.entries(activity.conversionData)) {
        const config = EVALUATION_TYPES[type];
        if (!config || !snapshots || typeof snapshots !== "object" || Array.isArray(snapshots)) {
          delete activity.conversionData[type];
          continue;
        }
        for (const [id, fields] of Object.entries(snapshots)) {
          if (!currentItemIds.has(id) || !fields || typeof fields !== "object" || Array.isArray(fields)) {
            delete snapshots[id];
            continue;
          }
          for (const field of Object.keys(fields)) {
            if (!config.itemFields.includes(field)) {
              delete fields[field];
              continue;
            }
            if (field === "descriptors") {
              if (!fields[field] || typeof fields[field] !== "object" || Array.isArray(fields[field])) {
                delete fields[field];
              } else {
                for (const [level, descriptor] of Object.entries(fields[field])) {
                  if (!["1", "2", "3", "4"].includes(level) || typeof descriptor !== "string" || descriptor.length > 500) {
                    delete fields[field][level];
                  }
                }
              }
            } else if (typeof fields[field] !== "string") {
              delete fields[field];
            }
          }
          if (fields.answerKey?.length > 2000) fields.answerKey = fields.answerKey.slice(0, 2000);
          if (fields.questionFormat !== undefined && !["test", "desenvolupament"].includes(fields.questionFormat)) {
            fields.questionFormat = "desenvolupament";
          }
        }
        if (!Object.keys(snapshots).length) delete activity.conversionData[type];
      }
      if (!Object.keys(activity.conversionData).length) delete activity.conversionData;
      }
    }
    activity.groups ??= [];
    activity.isGroup = activity.isGroup === true || (activity.isGroup === undefined && activity.groups.length > 0);
    activity.groupGrading = activity.groupGrading === "group" ? "group" : "individual";
    if (!Array.isArray(activity.groups)) throw new Error("els agrupaments d'una activitat no són vàlids.");
    const groupedStudentIds = new Set();
    for (const group of activity.groups) {
      if (!group || typeof group.id !== "string" || !group.id || ids.has(group.id) ||
        typeof group.name !== "string" || !group.name.trim() || group.name.trim().length > 60 ||
        !Array.isArray(group.studentIds) || new Set(group.studentIds).size !== group.studentIds.length || group.studentIds.some(id => !studentIds.has(id) || groupedStudentIds.has(id))) {
        throw new Error("hi ha un agrupament d'activitat invàlid o amb alumnes repetits.");
      }
      group.name = group.name.trim();
      group.studentIds.forEach(id => groupedStudentIds.add(id));
      ids.add(group.id);
    }
  }
  for (const subject of value.subjects) {
    if (!subject || typeof subject.id !== "string" || !subject.id || typeof subject.name !== "string") {
      throw new Error("hi ha una assignatura invàlida.");
    }
    if (subject.dailyRubric?.items) {
      for (const item of subject.dailyRubric.items) {
        if (!item || typeof item !== "object" || !DAILY_FOLLOWUP_CRITERIA.some(criterion => criterion.id === item.id) ||
          typeof item.name !== "string" || !item.name.trim() ||
          !item.contributions || typeof item.contributions !== "object" || Array.isArray(item.contributions)) {
          throw new Error("hi ha una rúbrica diària invàlida.");
        }
      }
    }
    if (ids.has(subject.id)) throw new Error("hi ha identificadors duplicats.");
    ids.add(subject.id);
  }
  const activitySequenceIds = new Set();
  for (const subject of value.subjects) {
    if (!Array.isArray(subject.levels)) throw new Error("la llista de nivells d'una assignatura no és vàlida.");
    const levelNames = new Set();
    for (const level of subject.levels) {
      if (!level || typeof level.id !== "string" || !level.id || typeof level.name !== "string" || level.name && !EDUCATIONAL_LEVEL_NAMES.includes(level.name) || ids.has(level.id)) {
        throw new Error("hi ha un nivell educatiu invàlid o amb un identificador duplicat.");
      }
      level.competencyIds ??= [...competencyIds];
      if (level.name && levelNames.has(level.name)) throw new Error("hi ha nivells repetits en una assignatura.");
      ids.add(level.id);
      if (level.name) levelNames.add(level.name);
      if (!Array.isArray(level.competencyIds) || level.competencyIds.some(id => !competencyIds.has(id)) || new Set(level.competencyIds).size !== level.competencyIds.length) {
        throw new Error("hi ha una llista de competències invàlida per a un nivell.");
      }
      if (level.weeklyHours !== undefined) {
        const weeklyHours = Number(level.weeklyHours);
        if (!Number.isFinite(weeklyHours) || weeklyHours <= 0 || weeklyHours > 20) {
          throw new Error("les hores setmanals d'un nivell no són vàlides.");
        }
        level.weeklyHours = weeklyHours;
      } else {
        level.weeklyHours = DEFAULT_WEEKLY_HOURS;
      }
      delete level.classGroupIds;
      delete level.additionalGroupIds;
      if (level.situations !== undefined && !Array.isArray(level.situations)) throw new Error("la llista de situacions d'aprenentatge no és vàlida.");
      const situationRecords = [];
      const situationsByName = new Map();
      const addSituation = (name, id = makeId("sit"), activities = []) => {
        if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
          throw new Error("hi ha una situació d'aprenentatge invàlida.");
        }
        const normalizedName = name.trim();
        const key = normalizedName.toLocaleLowerCase("ca");
        if (situationsByName.has(key)) return situationsByName.get(key);
        const situation = { id, name: normalizedName, trimester: null, activities };
        situationRecords.push(situation);
        situationsByName.set(key, situation);
        return situation;
      };
      const storedSituations = level.situations || [];
      const isNestedSequence = storedSituations.length
        ? storedSituations.every(situation =>
          situation && typeof situation === "object" && !Array.isArray(situation) && Array.isArray(situation.activities)
        )
        : !Array.isArray(level.sequence);
      if (isNestedSequence) {
        for (const situation of storedSituations) {
          if (typeof situation.name === "string" && situationsByName.has(situation.name.trim().toLocaleLowerCase("ca"))) {
            throw new Error("hi ha situacions d'aprenentatge repetides en un nivell.");
          }
          const record = addSituation(situation.name, situation.id, situation.activities);
          if (situation.trimester !== undefined) record.trimester = normalizeTrimester(situation.trimester);
        }
      } else {
        for (const situation of storedSituations) {
          if (typeof situation !== "string") throw new Error("hi ha una situació d'aprenentatge invàlida.");
          addSituation(situation);
        }
        if (!Array.isArray(level.sequence)) throw new Error("la seqüència d'un nivell no és vàlida.");
        for (const item of level.sequence) {
          const name = typeof item?.situation === "string" && item.situation.trim()
            ? item.situation.trim()
            : "Situació d'aprenentatge 1";
          addSituation(name).activities.push(item);
        }
      }
      delete level.sequence;
      const sequenceActivityIds = new Set();
      for (const situation of situationRecords) {
        if (Array.isArray(situation.activities)) {
          situation.activities = situation.activities.map(item => {
            const legacy = item && legacyLectures.get(item.activityId);
            if (!legacy) return item;
            convertedLectureIds.add(legacy.id);
            return { id: item.id, kind: "lecture", title: legacy.title, hours: item.hours };
          });
        }
        if (typeof situation.id !== "string" || !situation.id || ids.has(situation.id) || !Array.isArray(situation.activities)) {
          throw new Error("hi ha una situació d'aprenentatge invàlida o amb un identificador duplicat.");
        }
        ids.add(situation.id);
        for (const item of situation.activities) {
          if (item?.kind === "lecture") {
            if (typeof item.id !== "string" || !item.id || ids.has(item.id) || typeof item.title !== "string" || !item.title.trim() ||
              !Number.isFinite(Number(item.hours)) || Number(item.hours) <= 0) {
              throw new Error("hi ha una classe de la seqüència invàlida.");
            }
            ids.add(item.id);
            item.title = item.title.trim();
            continue;
          }
          if (!item || typeof item.id !== "string" || !item.id || !activityIds.has(item.activityId) || !Number.isFinite(Number(item.hours)) || Number(item.hours) <= 0) {
            throw new Error("hi ha un element de seqüència d'assignatura invàlid.");
          }
          if (ids.has(item.id) || sequenceActivityIds.has(item.activityId)) {
            throw new Error("hi ha identificadors duplicats o activitats repetides a la seqüència del nivell.");
          }
          ids.add(item.id);
          sequenceActivityIds.add(item.activityId);
          activitySequenceIds.add(`${subject.id}:${level.id}:${item.activityId}`);
          if (!item.overrideMode && legacyAdaptationIds.has(item.activityId)) {
            item.overrideMode = "adaptation";
          }
          if (!item.overrideMode && legacyRecoveryTargets.has(item.activityId)) {
            const target = legacyRecoveryTargets.get(item.activityId);
            item.overrideMode = target === "course"
              ? "recovery-course"
              : target === "situation"
                ? "recovery-situation"
                : "recovery-trimester";
          }
          if (item.overrideMode !== undefined) {
            const overrideModes = ["adaptation", "recovery-situation", "recovery-trimester", "recovery-course"];
            const aliases = {
              adaptacio: "adaptation", adaptació: "adaptation", adapted: "adaptation",
              "recuperacio-situacio": "recovery-situation", "recuperació-situació": "recovery-situation",
              "recovery-learning-situation": "recovery-situation", "recuperacio-trimestre": "recovery-trimester",
              "recuperació-trimestral": "recovery-trimester", trimestre: "recovery-trimester",
              "recuperacio-curs": "recovery-course", "recuperació-curs": "recovery-course", curs: "recovery-course"
            };
            const rawMode = String(item.overrideMode).toLowerCase().replaceAll(" ", "-").replaceAll("_", "-");
            item.overrideMode = aliases[rawMode] || rawMode;
            if (!overrideModes.includes(item.overrideMode)) throw new Error("el mecanisme d'adaptació o recuperació no és vàlid.");
          }
          delete item.contributions;
        }
      }
      let cumulativeHours = 0;
      const allDefaultTrimester = situationRecords.every(situation => situation.trimester === null || situation.trimester === 1);
      const trimesterHours = getTrimesterExpectedHours(level);
      const inferredFromLegacy = allDefaultTrimester &&
        [trimesterHours * 2, trimesterHours * 3].includes(situationRecords.reduce((total, record) =>
          total + getSequenceItemsHours(record.activities || [], value.activities)
        , 0));
      for (const situation of situationRecords) {
        if (situation.trimester === null || inferredFromLegacy) {
          const totalHours = situationRecords.reduce((total, record) =>
            total + getSequenceItemsHours(record.activities || [], value.activities)
          , 0);
          const inferredBoundary = cumulativeHours + getSequenceItemsHours(situation.activities || [], value.activities);
          if (totalHours === trimesterHours * 2) {
            situation.trimester = inferredBoundary <= trimesterHours ? 1 : 2;
          } else if (totalHours === trimesterHours * 3) {
            situation.trimester = inferredBoundary <= trimesterHours ? 1 : inferredBoundary <= trimesterHours * 2 ? 2 : 3;
          } else {
            situation.trimester = 1;
          }
        }
        cumulativeHours += getSequenceItemsHours(situation.activities || [], value.activities);
      }
      level.situations = situationRecords;
    }
  }
  if (convertedLectureIds.size) {
    value.activities = value.activities.filter(activity => !convertedLectureIds.has(activity.id));
    value.assessments = (value.assessments || []).filter(item => !convertedLectureIds.has(item.activityId));
    value.activityExemptions = (value.activityExemptions || []).filter(item => !convertedLectureIds.has(item.activityId));
    for (const id of convertedLectureIds) activityIds.delete(id);
  }
  const offerKeys = new Set();
  for (const offer of value.teachingOffers) {
    if (!offer || typeof offer !== "object") throw new Error("hi ha una oferta docent invàlida.");
    const subject = value.subjects.find(item => item.id === offer.subjectId);
    const level = subject?.levels.find(item => item.id === offer.levelId);
    const key = `${offer.subjectId}\u0000${offer.levelId}\u0000${offer.academicYearId}`;
    offer.studentIds ??= [];
    if (!level || !academicYearIds.has(offer.academicYearId) ||
      !Array.isArray(offer.classGroupIds) || offer.classGroupIds.some(id => !classGroupIds.has(id)) ||
      new Set(offer.classGroupIds).size !== offer.classGroupIds.length ||
      !Array.isArray(offer.additionalGroupIds) || offer.additionalGroupIds.some(id => !additionalGroupIds.has(id)) ||
      new Set(offer.additionalGroupIds).size !== offer.additionalGroupIds.length ||
      !offer.classGroupIds.length && !offer.additionalGroupIds.length ||
      !Array.isArray(offer.studentIds) || offer.studentIds.some(id => !studentIds.has(id)) ||
      new Set(offer.studentIds).size !== offer.studentIds.length ||
      !["active", "archived"].includes(offer.status) || offerKeys.has(key)) {
      throw new Error("hi ha una oferta docent invàlida o duplicada.");
    }
    if (offer.classGroupIds.some(id => value.classGroups.find(group => group.id === id)?.academicYearId !== offer.academicYearId)) {
      throw new Error("una oferta docent inclou un grup classe d'un altre curs acadèmic.");
    }
    offerKeys.add(key);
  }
  const assessmentKeys = new Set();
  for (const assessment of value.assessments) {
    if (!assessment || !studentIds.has(assessment.studentId) || !activityIds.has(assessment.activityId) ||
      assessment.offeringId && !value.teachingOffers.some(offer => offer.id === assessment.offeringId) ||
      !assessment.levels || typeof assessment.levels !== "object" ||
      assessment.discardedEvidenceIds !== undefined && (!Array.isArray(assessment.discardedEvidenceIds) ||
        assessment.discardedEvidenceIds.some(id => typeof id !== "string")) ||
      assessment.recovered !== undefined && typeof assessment.recovered !== "boolean" ||
      assessment.feedback !== undefined && (typeof assessment.feedback !== "string" || assessment.feedback.length > 2000)) {
      throw new Error("hi ha una avaluació sense alumne o activitat vàlids.");
    }
    if (assessment.offeringId) {
      const offer = value.teachingOffers.find(item => item.id === assessment.offeringId);
      const level = value.subjects.find(subject => subject.id === offer.subjectId)?.levels.find(item => item.id === offer.levelId);
      if (!offer.studentIds.includes(assessment.studentId) &&
        !getOfferingStudents(value, offer).some(student => student.id === assessment.studentId) ||
        !getSequenceActivities(level).some(item => item.activityId === assessment.activityId)) {
        throw new Error("hi ha una avaluació fora de la matrícula o la seqüència de l'oferta docent.");
      }
    }
    const key = `${assessment.offeringId || "legacy"}\u0000${assessment.studentId}\u0000${assessment.activityId}`;
    if (assessmentKeys.has(key)) throw new Error("hi ha avaluacions duplicades per alumne, activitat i oferta docent.");
    assessmentKeys.add(key);
    const assessmentActivity = value.activities.find(activity => activity.id === assessment.activityId);
    assessment.discardedEvidenceIds ??= [];
    if (assessment.discardedEvidenceIds.some(id => !getEvaluationItems(assessmentActivity).some(item => item.id === id)) ||
      new Set(assessment.discardedEvidenceIds).size !== assessment.discardedEvidenceIds.length) {
      throw new Error("hi ha evidències descartades invàlides.");
    }
    for (const level of Object.values(assessment.levels)) {
      if (!Number.isInteger(level) || level < 0 || level > 6) throw new Error("hi ha un nivell d'avaluació invàlid.");
    }
  }
  const subjectIds = new Set(value.subjects.map(subject => subject.id));
  const subjectExemptionKeys = new Set();
  for (const exemption of value.subjectExemptions) {
    if (!exemption || !studentIds.has(exemption.studentId) || !subjectIds.has(exemption.subjectId)) {
      throw new Error("hi ha una exempció d'assignatura sense alumne o assignatura vàlids.");
    }
    const key = `${exemption.subjectId}\u0000${exemption.studentId}`;
    if (subjectExemptionKeys.has(key)) throw new Error("hi ha exempcions d'assignatura duplicades.");
    subjectExemptionKeys.add(key);
  }
  const activityExemptionKeys = new Set();
  for (const exemption of value.activityExemptions) {
    if (!exemption || !studentIds.has(exemption.studentId) || !activityIds.has(exemption.activityId)) {
      throw new Error("hi ha una exempció d'activitat sense alumne o activitat vàlids.");
    }
    const key = `${exemption.activityId}\u0000${exemption.studentId}`;
    if (activityExemptionKeys.has(key)) throw new Error("hi ha exempcions d'activitat duplicades.");
    activityExemptionKeys.add(key);
  }
  const dailyAssessmentKeys = new Set();
  const dailyCriterionIds = new Set(DAILY_FOLLOWUP_CRITERIA.map(criterion => criterion.id));
  for (const assessment of value.dailyAssessments) {
    if (!assessment || !studentIds.has(assessment.studentId) || !subjectIds.has(assessment.subjectId) ||
      typeof assessment.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(assessment.date) ||
      !assessment.levels || typeof assessment.levels !== "object" || Array.isArray(assessment.levels) ||
      assessment.absent !== undefined && typeof assessment.absent !== "boolean" ||
      assessment.note !== undefined && (typeof assessment.note !== "string" || assessment.note.length > 500)) {
      throw new Error("hi ha un seguiment diari sense dades vàlides.");
    }
    assessment.positiveNegativeBalance ??= 0;
    if (!Number.isInteger(assessment.positiveNegativeBalance)) {
      throw new Error("hi ha un saldo de positius i negatius invàlid.");
    }
    const legacyBalanceOnly = assessment.positiveNegativeBalance !== 0 &&
      !Object.keys(assessment.levels).length && !assessment.note?.trim() && !assessment.absent;
    delete assessment.positiveNegativeBalance;
    const [year, month, day] = assessment.date.split("-").map(Number);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));
    if (parsedDate.getUTCFullYear() !== year || parsedDate.getUTCMonth() !== month - 1 || parsedDate.getUTCDate() !== day) {
      throw new Error("hi ha una data invàlida en un seguiment diari.");
    }
    const key = `${assessment.subjectId}\u0000${assessment.studentId}\u0000${assessment.date}`;
    if (dailyAssessmentKeys.has(key)) throw new Error("hi ha seguiments diaris duplicats per alumne, assignatura i data.");
    dailyAssessmentKeys.add(key);
    const levels = Object.entries(assessment.levels);
    if (levels.some(([criterionId, level]) => !dailyCriterionIds.has(criterionId) || !Number.isInteger(level) || level < 1 || level > 4) ||
      assessment.absent && levels.length ||
      !levels.length && !assessment.note?.trim() && !assessment.absent && !legacyBalanceOnly) {
      throw new Error("hi ha un nivell o una observació invàlids en un seguiment diari.");
    }
  }
  value.dailyAssessments = value.dailyAssessments.filter(assessment =>
    Object.keys(assessment.levels || {}).length || assessment.note?.trim() || assessment.absent
  );
  value.schemaVersion = 2;
  return value;
}
