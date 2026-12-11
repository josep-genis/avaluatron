import { getActivityOffers, getLevelOffers, getOfferingStudents, getSequenceActivities, getTrimesterSequenceItems, isStudentAssociatedWithOffering, normalizeTrimester, isLectureItem, getSituationTrimester, isSequenceOverrideItem, getSequenceItemsHours } from "./data.js";
import { getEvaluationItems } from "./assessment.js";

export const SCORE_BY_LEVEL = [null, 2.5, 5, 7.5, 10, 0, null];
export const RECOVERED_MAX_SCORE = 5;
export const NOT_SUBMITTED_LEVEL = 5;
export const NOT_SUBMITTED_LABEL = "NP";
export const DISCARDED_LEVEL = 6;
export const DISCARDED_LABEL = "Descartada";
export const LEVEL_LABELS = ["Sense evidència", "NA", "AS", "AN", "AE"];

export function getAssessment(data, studentId, activityId, offeringId = null) {
  if (offeringId) {
    return data.assessments.find(item =>
      item.studentId === studentId && item.activityId === activityId && item.offeringId === offeringId
    );
  }
  const legacyAssessment = data.assessments.find(item =>
    item.studentId === studentId && item.activityId === activityId && !item.offeringId
  );
  if (legacyAssessment) return legacyAssessment;
  const matchingOffers = getActivityOffers(data, activityId).filter(offer =>
    isStudentAssociatedWithOffering(data, offer, studentId)
  );
  if (matchingOffers.length !== 1) return undefined;
  return getAssessment(data, studentId, activityId, matchingOffers[0].id);
}

export function isStudentExemptFromSubject(data, studentId, subjectId) {
  return data.subjectExemptions.some(item => item.studentId === studentId && item.subjectId === subjectId);
}

export function isStudentExemptFromActivity(data, studentId, activityId) {
  return data.activityExemptions.some(item => item.studentId === studentId && item.activityId === activityId);
}

export function isStudentExemptFromSubjectForActivity(data, studentId, activityId, subjectId = null) {
  if (subjectId) return isStudentExemptFromSubject(data, studentId, subjectId);
  const subjectIds = data.subjects
    .filter(subject => subject.levels.some(level => getSequenceActivities(level).some(item => item.activityId === activityId)))
    .map(subject => subject.id);
  return subjectIds.length > 0 && subjectIds.every(id => isStudentExemptFromSubject(data, studentId, id));
}

export function isActivityIncludedInStudentGrades(data, studentId, activityId) {
  const hasActiveOffering = getActivityOffers(data, activityId).some(offer =>
    isStudentAssociatedWithOffering(data, offer, studentId)
  );
  if (!hasActiveOffering) return false;
  if (isStudentExemptFromActivity(data, studentId, activityId)) return false;
  return !isStudentExemptFromSubjectForActivity(data, studentId, activityId);
}

function getRelevantOfferings(data, activityId, studentId, subjectId = null) {
  return getActivityOffers(data, activityId).filter(offer =>
    (!subjectId || offer.subjectId === subjectId) &&
    isStudentAssociatedWithOffering(data, offer, studentId)
  );
}

export function getEvidenceActivityWeight(evidence) {
  return Object.values(evidence.contributions).reduce((total, contribution) => total + Number(contribution), 0);
}

export function getActivityCompetencyContribution(activity, competencyId) {
  return getEvaluationItems(activity).reduce(
    (total, evidence) => total + Number(evidence.contributions[competencyId] || 0),
    0
  );
}

export function getSequenceCompetencyContribution(data, level, competencyId) {
  const items = getSequenceActivities(level).filter(item => !isSequenceOverrideItem(item, data.activities));
  const totalHours = getSequenceItemsHours(items, data.activities);
  if (!totalHours) return 0;
  const weightedContribution = items.reduce((total, item) => {
    const activity = data.activities.find(record => record.id === item.activityId);
    if (!activity) return total;
    return total + getActivityCompetencyContribution(activity, competencyId) * Number(item.hours);
  }, 0);
  return weightedContribution / totalHours;
}

export function getSequenceActivityCompetencyContribution(data, level, item, competencyId) {
  if (isSequenceOverrideItem(item, data.activities)) return 0;
  const normalItems = getSequenceActivities(level).filter(sequenceItem => !isSequenceOverrideItem(sequenceItem, data.activities));
  const totalHours = getSequenceItemsHours(normalItems, data.activities);
  if (!totalHours) return 0;
  const activity = data.activities.find(record => record.id === item.activityId);
  if (!activity) return 0;
  return getActivityCompetencyContribution(activity, competencyId) * Number(item.hours) / totalHours;
}

export function isNonAssessedActivity(activity) {
  return !getEvaluationItems(activity).length;
}

function isRecoveryActivity(activity) {
  return activity?.type === "Recuperació / millora";
}

export function normalizeGradeOverrideMode(value) {
  const normalized = String(value || "").toLowerCase().trim()
    .replaceAll(" ", "-").replaceAll("_", "-");
  if (["adaptation", "adaptacio", "adaptació", "adapted"].includes(normalized)) return "adaptation";
  if (["recovery-situation", "recuperacio-situacio", "recuperació-situació", "recovery-learning-situation", "recovery-situacio"].includes(normalized)) return "recovery-situation";
  if (["recovery-trimester", "recuperacio-trimestre", "recuperació-trimestral", "recovery-trimestral", "trimester"].includes(normalized)) return "recovery-trimester";
  if (["recovery-course", "recuperacio-curs", "recuperació-curs", "recovery-curs", "course"].includes(normalized)) return "recovery-course";
  return "";
}

export function getGradeOverrideMode(activity, item = null) {
  const itemMode = normalizeGradeOverrideMode(item?.overrideMode || item?.gradeOverrideMode || item?.mechanism);
  if (itemMode) return itemMode;
  const activityMode = normalizeGradeOverrideMode(activity?.gradeOverrideMode || activity?.overrideMode || activity?.adaptationMode);
  if (activityMode) return activityMode;
  if (activity?.type === "Adaptació") return "adaptation";
  if (activity?.adapted || activity?.adaptation) return "adaptation";
  if (isRecoveryActivity(activity)) {
    const target = String(activity.recoveryTarget || "trimester").toLowerCase();
    if (["situation", "situacio", "situació", "learning-situation"].includes(target)) return "recovery-situation";
    if (["course", "curs"].includes(target)) return "recovery-course";
    return "recovery-trimester";
  }
  return "";
}

function getRecoveryCompetencyResult(data, level, studentId, competencyId, subjectId, target, trimester = null) {
  const sequenceItems = target === "course"
    ? getSequenceActivities(level)
    : getTrimesterSequenceItems(level, trimester).filter(item => !isLectureItem(item));
  let weightedScore = 0;
  let totalContribution = 0;
  for (const item of sequenceItems) {
    const activity = data.activities.find(record => record.id === item.activityId);
    if (!activity) continue;
    const mode = getGradeOverrideMode(activity, item);
    if (target === "course" ? mode !== "recovery-course" : mode !== "recovery-trimester") {
      if (!isRecoveryActivity(activity) || (activity.recoveryTarget || "trimester") !== target) continue;
    }
    const grade = getActivityCompetencyGrade(data, studentId, activity, competencyId, subjectId);
    const contribution = getActivityCompetencyContribution(activity, competencyId);
    if (grade !== null && contribution > 0) {
      weightedScore += grade * contribution;
      totalContribution += contribution;
    }
  }
  return totalContribution ? { grade: weightedScore / totalContribution, source: "recovered" } : null;
}

export function isEvidenceDiscarded(assessment, evidenceId) {
  return Array.isArray(assessment?.discardedEvidenceIds) &&
    assessment.discardedEvidenceIds.includes(evidenceId);
}

export function areAllActivityEvidencesAssessed(activity, assessment) {
  const items = getEvaluationItems(activity);
  return items.length > 0 && items.every(evidence => {
    if (isEvidenceDiscarded(assessment, evidence.id)) return true;
    const level = assessment?.levels[evidence.id];
    return Number.isInteger(level) && level > 0 && level <= 5;
  });
}

// Una activitat recuperada mai pot superar 5/10.
function capRecoveredScore(score, assessment) {
  return assessment?.recovered ? Math.min(score, RECOVERED_MAX_SCORE) : score;
}

function isValidLevel(level) {
  return Number.isInteger(level) && level > 0 && level <= 5;
}

export function getActivityGroupEvidenceScore(data, activity, group, offeringId, evidenceId) {
  const offering = data.teachingOffers.find(item => item.id === offeringId);
  const scores = [];
  for (const memberId of group.studentIds) {
    if (offering && !isStudentAssociatedWithOffering(data, offering, memberId)) continue;
    if (isStudentExemptFromActivity(data, memberId, activity.id) ||
      offering && isStudentExemptFromSubject(data, memberId, offering.subjectId)) continue;
    const memberAssessment = getAssessment(data, memberId, activity.id, offeringId);
    if (isEvidenceDiscarded(memberAssessment, evidenceId)) continue;
    const level = memberAssessment?.levels[evidenceId];
    if (isValidLevel(level)) scores.push(capRecoveredScore(SCORE_BY_LEVEL[level], memberAssessment));
  }
  return scores.length ? scores.reduce((total, score) => total + score, 0) / scores.length : null;
}

export function getActivityGroupGrade(data, activity, group, offeringId) {
  let weightedScore = 0;
  let totalWeight = 0;
  for (const evidence of getEvaluationItems(activity)) {
    const score = getActivityGroupEvidenceScore(data, activity, group, offeringId, evidence.id);
    const weight = getEvidenceActivityWeight(evidence);
    if (score !== null) {
      weightedScore += score * weight;
      totalWeight += weight;
    }
  }
  return totalWeight ? weightedScore / totalWeight : null;
}

// En mode grupal, la nota d'una evidència és la mitjana de les avaluacions individuals dels membres de l'agrupament.
export function getEvidenceScore(data, activity, studentId, offeringId, evidenceId) {
  const group = activity.isGroup && activity.groupGrading === "group"
    ? (activity.groups || []).find(item => item.studentIds.includes(studentId))
    : null;
  if (!group) {
    const assessment = getAssessment(data, studentId, activity.id, offeringId);
    if (isEvidenceDiscarded(assessment, evidenceId)) return null;
    const level = assessment?.levels[evidenceId];
    return isValidLevel(level) ? capRecoveredScore(SCORE_BY_LEVEL[level], assessment) : null;
  }
  return getActivityGroupEvidenceScore(data, activity, group, offeringId, evidenceId);
}

export function getCompetencyGrade(data, studentId, competencyId) {
  return getCompetencyGradeDetails(data, studentId, competencyId).grade;
}

function getLevelCompetencyContributionWeight(data, level, competencyId) {
  const normalContribution = getSequenceCompetencyContribution(data, level, competencyId);
  if (normalContribution > 0) return normalContribution;
  const overrideContributions = getSequenceActivities(level)
    .filter(item => isSequenceOverrideItem(item, data.activities))
    .map(item => data.activities.find(activity => activity.id === item.activityId))
    .filter(Boolean)
    .map(activity => getActivityCompetencyContribution(activity, competencyId))
    .filter(contribution => contribution > 0);
  return overrideContributions.length
    ? overrideContributions.reduce((total, contribution) => total + contribution, 0) / overrideContributions.length
    : 1;
}

export function getCompetencyGradeDetails(data, studentId, competencyId) {
  let weightedScore = 0;
  let totalWeight = 0;
  let source = null;
  for (const subject of data.subjects) {
    for (const level of subject.levels) {
      if (!level.competencyIds.includes(competencyId) ||
        !getLevelOffers(data, level.id, subject.id).some(offer =>
          isStudentAssociatedWithOffering(data, offer, studentId)
        )) continue;
      const result = getLevelCompetencyGradeDetails(data, level, studentId, competencyId, subject.id);
      if (result.grade === null) continue;
      const weight = getLevelCompetencyContributionWeight(data, level, competencyId);
      weightedScore += result.grade * weight;
      totalWeight += weight;
      if (result.source === "recovered") source = "recovered";
      else if (result.source === "adapted" && source !== "recovered") source = "adapted";
    }
  }
  return {
    grade: totalWeight ? weightedScore / totalWeight : null,
    source
  };
}

export function getActivityGrade(data, studentId, activity, subjectId = null, offeringId = null) {
  if (!isActivityIncludedInStudentGrades(data, studentId, activity.id) ||
    subjectId && isStudentExemptFromSubject(data, studentId, subjectId)) return null;
  const offerings = offeringId
    ? getRelevantOfferings(data, activity.id, studentId, subjectId).filter(offer => offer.id === offeringId)
    : getRelevantOfferings(data, activity.id, studentId, subjectId);
  if (offerings.length !== 1) return null;
  let weightedScore = 0;
  let totalWeight = 0;
  for (const evidence of getEvaluationItems(activity)) {
    const score = getEvidenceScore(data, activity, studentId, offerings[0].id, evidence.id);
    const weight = getEvidenceActivityWeight(evidence);
    if (score !== null) {
      weightedScore += score * weight;
      totalWeight += weight;
    }
  }
  return totalWeight ? weightedScore / totalWeight : null;
}

export function getActivityCompetencyGrade(data, studentId, activity, competencyId, subjectId = null, offeringId = null) {
  if (!isActivityIncludedInStudentGrades(data, studentId, activity.id) ||
    subjectId && isStudentExemptFromSubject(data, studentId, subjectId)) return null;
  const offerings = offeringId
    ? getRelevantOfferings(data, activity.id, studentId, subjectId).filter(offer => offer.id === offeringId)
    : getRelevantOfferings(data, activity.id, studentId, subjectId);
  if (offerings.length !== 1) return null;
  let weightedScore = 0;
  let totalWeight = 0;
  for (const evidence of getEvaluationItems(activity)) {
    const score = getEvidenceScore(data, activity, studentId, offerings[0].id, evidence.id);
    const contribution = Number(evidence.contributions[competencyId] || 0);
    if (contribution > 0 && score !== null) {
      weightedScore += score * contribution;
      totalWeight += contribution;
    }
  }
  return totalWeight ? weightedScore / totalWeight : null;
}

export function getSubjectDailyCompetencyGrade(data, subjectId, studentId, competencyId) {
  const subject = data.subjects.find(item => item.id === subjectId);
  if (!subject?.dailyRubric || subject.dailyRubric.weight <= 0) return null;
  let weightedScore = 0;
  let totalContribution = 0;
  for (const assessment of data.dailyAssessments.filter(item =>
    item.subjectId === subjectId && item.studentId === studentId && !item.absent
  )) {
    for (const item of subject.dailyRubric.items || []) {
      const contribution = Number(item.contributions?.[competencyId] || 0);
      const level = assessment.levels[item.id];
      if (contribution <= 0 || !SCORE_BY_LEVEL[level]) continue;
      weightedScore += SCORE_BY_LEVEL[level] * contribution;
      totalContribution += contribution;
    }
  }
  return totalContribution ? weightedScore / totalContribution : null;
}

function getSituationAwareCompetencyResult(data, level, studentId, competencyId, subjectId, trimester = null) {
  let weightedScore = 0;
  let totalContribution = 0;
  let source = null;
  for (const situation of level.situations || []) {
    if (trimester !== null && getSituationTrimester(situation) !== normalizeTrimester(trimester)) continue;
    const items = (situation.activities || []).filter(item => !isLectureItem(item));
    const overrides = items
      .map(item => ({
        item,
        activity: data.activities.find(record => record.id === item.activityId),
        mode: getGradeOverrideMode(data.activities.find(record => record.id === item.activityId), item)
      }))
      .filter(entry => entry.activity && ["recovery-situation", "adaptation"].includes(entry.mode));
    const situationHours = getSequenceItemsHours(situation.activities || [], data.activities);
    const evaluatedOverrides = overrides.map(override => {
      const grade = getActivityCompetencyGrade(data, studentId, override.activity, competencyId, subjectId);
      const contribution = getActivityCompetencyContribution(override.activity, competencyId) * situationHours;
      return { ...override, grade, contribution };
    }).filter(override => override.grade !== null && override.contribution > 0);
    const winningMode = evaluatedOverrides.some(override => override.mode === "recovery-situation")
      ? "recovery-situation"
      : "adaptation";
    const winningOverrides = evaluatedOverrides.filter(override => override.mode === winningMode);
    if (winningOverrides.length) {
      for (const override of winningOverrides) {
        weightedScore += override.grade * override.contribution;
        totalContribution += override.contribution;
      }
      source = winningMode === "recovery-situation" ? "recovered" : source || "adapted";
      continue;
    }
    for (const item of items) {
      const activity = data.activities.find(record => record.id === item.activityId);
      if (!activity || isRecoveryActivity(activity)) continue;
      const mode = getGradeOverrideMode(activity, item);
      if (["recovery-situation", "adaptation", "recovery-trimester", "recovery-course"].includes(mode) ||
        isSequenceOverrideItem(item, data.activities)) continue;
      const contribution = getActivityCompetencyContribution(activity, competencyId) * Number(item.hours);
      if (contribution <= 0) continue;
      const grade = getActivityCompetencyGrade(data, studentId, activity, competencyId, subjectId);
      if (grade !== null && grade !== undefined) {
        weightedScore += grade * contribution;
        totalContribution += contribution;
      }
    }
  }
  return totalContribution ? { grade: weightedScore / totalContribution, source } : { grade: null, source: null };
}

function getCompetencyGradeWithDailyWeight(data, baseGrade, studentId, competencyId, subjectId) {
  if (!subjectId) return baseGrade;
  const dailyGrade = getSubjectDailyCompetencyGrade(data, subjectId, studentId, competencyId);
  const subject = data.subjects.find(item => item.id === subjectId);
  const dailyWeight = subject?.dailyRubric?.weight;
  const normalizedDailyWeight = Number.isFinite(Number(dailyWeight))
    ? Math.max(0, Math.min(100, Number(dailyWeight)))
    : 0;
  if (baseGrade !== null && dailyGrade !== null) {
    return baseGrade * (100 - normalizedDailyWeight) / 100 + dailyGrade * normalizedDailyWeight / 100;
  }
  return baseGrade ?? dailyGrade;
}

export function getLevelCompetencyGradeDetails(data, level, studentId, competencyId, subjectId = null) {
  if (subjectId && isStudentExemptFromSubject(data, studentId, subjectId)) return { grade: null, source: null };
  const activityResult = getSituationAwareCompetencyResult(data, level, studentId, competencyId, subjectId);
  const grade = getCompetencyGradeWithDailyWeight(data, activityResult.grade, studentId, competencyId, subjectId);
  return getRecoveryCompetencyResult(data, level, studentId, competencyId, subjectId, "course") || {
    grade,
    source: activityResult.source
  };
}

export function getLevelCompetencyGrade(data, level, studentId, competencyId, subjectId = null) {
  return getLevelCompetencyGradeDetails(data, level, studentId, competencyId, subjectId).grade;
}

function getDailyAssessmentTrimester(dateValue) {
  const month = Number(String(dateValue || "").slice(5, 7));
  if (month >= 1 && month <= 3) return 2;
  if (month >= 4 && month <= 6) return 3;
  if (month >= 7 && month <= 8) return 3;
  return 1;
}

export function getLevelCompetencyTrimesterGradeDetails(data, level, studentId, competencyId, trimester, subjectId = null) {
  if (subjectId && isStudentExemptFromSubject(data, studentId, subjectId)) return { grade: null, source: null };
  const targetTrimester = normalizeTrimester(trimester);
  const activityResult = getSituationAwareCompetencyResult(data, level, studentId, competencyId, subjectId, targetTrimester);
  let dailyGrade = null;
  if (subjectId) {
    const subject = data.subjects.find(item => item.id === subjectId);
    if (subject?.dailyRubric && subject.dailyRubric.weight > 0) {
      let dailyWeightedScore = 0;
      let dailyContribution = 0;
      for (const assessment of data.dailyAssessments.filter(item =>
        item.subjectId === subjectId &&
        item.studentId === studentId &&
        !item.absent &&
        getDailyAssessmentTrimester(item.date) === targetTrimester
      )) {
        for (const item of subject.dailyRubric.items || []) {
          const contribution = Number(item.contributions?.[competencyId] || 0);
          const levelValue = assessment.levels[item.id];
          if (contribution <= 0 || !SCORE_BY_LEVEL[levelValue]) continue;
          dailyWeightedScore += SCORE_BY_LEVEL[levelValue] * contribution;
          dailyContribution += contribution;
        }
      }
      dailyGrade = dailyContribution ? dailyWeightedScore / dailyContribution : null;
    }
  }
  let grade = activityResult.grade;
  if (subjectId) {
    const subject = data.subjects.find(item => item.id === subjectId);
    const dailyWeight = Number(subject?.dailyRubric?.weight || 0);
    if (grade !== null && dailyGrade !== null) {
      grade = grade * (100 - dailyWeight) / 100 + dailyGrade * dailyWeight / 100;
    } else {
      grade = grade ?? dailyGrade;
    }
  }
  return getRecoveryCompetencyResult(data, level, studentId, competencyId, subjectId, "trimester", targetTrimester) || {
    grade,
    source: activityResult.source
  };
}

export function getLevelCompetencyTrimesterGrade(data, level, studentId, competencyId, trimester, subjectId = null) {
  return getLevelCompetencyTrimesterGradeDetails(data, level, studentId, competencyId, trimester, subjectId).grade;
}

export function getLevelCompetencyAssessmentProgress(data, level, studentId, competencyId, subjectId) {
  if (isStudentExemptFromSubject(data, studentId, subjectId)) return null;
  let totalWeight = 0;
  let assessedWeight = 0;
  for (const item of getSequenceActivities(level)) {
    const activity = data.activities.find(record => record.id === item.activityId);
    if (!activity || isSequenceOverrideItem(item, data.activities) ||
      isStudentExemptFromActivity(data, studentId, item.activityId)) continue;
    const offerings = getRelevantOfferings(data, activity.id, studentId, subjectId);
    if (!offerings.length) continue;
    for (const evidence of getEvaluationItems(activity)) {
      const weight = Number(evidence.contributions[competencyId] || 0) * Number(item.hours);
      if (weight <= 0) continue;
      totalWeight += weight;
      if (offerings.length === 1 && getEvidenceScore(data, activity, studentId, offerings[0].id, evidence.id) !== null) {
        assessedWeight += weight;
      }
    }
  }
  const activityProgress = totalWeight ? assessedWeight / totalWeight * 100 : null;
  const subject = data.subjects.find(item => item.id === subjectId);
  const dailyWeight = Number(subject?.dailyRubric?.weight || 0);
  const dailyGrade = subjectId
    ? getSubjectDailyCompetencyGrade(data, subjectId, studentId, competencyId)
    : null;
  if (activityProgress !== null && dailyGrade !== null) {
    return activityProgress * (100 - dailyWeight) / 100 + 100 * dailyWeight / 100;
  }
  if (dailyGrade !== null) return 100;
  return activityProgress;
}

export function getStudentCompetencyAverage(data, studentId) {
  const subjectLevels = data.subjects.flatMap(subject => subject.levels
    .filter(level => getLevelOffers(data, level.id, subject.id).some(offer =>
      getOfferingStudents(data, offer).some(student => student.id === studentId)
    ))
    .map(level => ({ subject, level }))
  );

  const subjectGrades = subjectLevels.map(({ subject, level }) => {
    const grades = data.competencies
      .filter(competency => competency.competencyType !== "transversal" &&
        level.competencyIds.includes(competency.id))
      .map(competency => getLevelCompetencyGrade(data, level, studentId, competency.id, subject.id))
      .filter(grade => grade !== null);
    return grades.length ? grades.reduce((total, grade) => total + grade, 0) / grades.length : null;
  });
  const transversalGrades = data.competencies
    .filter(competency => competency.competencyType === "transversal")
    .map(competency => getCompetencyGrade(data, studentId, competency.id));
  const grades = [...subjectGrades, ...transversalGrades].filter(grade => grade !== null);
  return grades.length ? grades.reduce((total, grade) => total + grade, 0) / grades.length : null;
}

export function getStudentActivityCount(data, studentId) {
  return data.activities.filter(activity => {
    if (isStudentExemptFromActivity(data, studentId, activity.id)) return false;
    return getRelevantOfferings(data, activity.id, studentId).some(offering => {
      if (isStudentExemptFromSubject(data, studentId, offering.subjectId)) return false;
      const assessment = getAssessment(data, studentId, activity.id, offering.id);
      return areAllActivityEvidencesAssessed(activity, assessment);
    });
  }).length;
}
