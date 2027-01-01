import { convertEvaluationItems, getEvaluationConfig, getEvaluationItems } from "../js/assessment.js";
import {
  normalizeGradeOverrideMode, getLevelCompetencyGrade, getLevelCompetencyTrimesterGrade,
  getLevelCompetencyGradeDetails, getLevelCompetencyTrimesterGradeDetails,
  getCompetencyGrade, getCompetencyGradeDetails, getStudentCompetencyAverage
} from "../js/grades.js";
import { getSequenceTotalHours, isValidSubjectSequenceHours, validateData } from "../js/data.js";
import { sampleData } from "../js/sample-data.js";

const results = document.querySelector("#results");

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: s'esperava ${expected}, s'ha obtingut ${actual}`);
  }
}

function createData(recoveryTarget, recoveryLevel = 2, recoveryAssessed = true) {
  const level = {
    id: "level",
    situations: [
      {
        trimester: 1,
        activities: [
          { activityId: "first", hours: 1 },
          { activityId: "recovery", hours: 1, overrideMode: recoveryTarget === "course" ? "recovery-course" : recoveryTarget === "situation" ? "recovery-situation" : "recovery-trimester" }
        ]
      },
      { trimester: 2, activities: [{ activityId: "second", hours: 1 }] }
    ]
  };
  return {
    currentAcademicYearId: "year",
    students: [{ id: "student" }, { id: "student-2" }],
    subjects: [{ id: "subject", levels: [level] }],
    teachingOffers: [{
      id: "offer",
      subjectId: "subject",
      levelId: "level",
      academicYearId: "year",
      status: "active",
      studentIds: ["student", "student-2"]
    }],
    subjectExemptions: [],
    activityExemptions: [],
    dailyAssessments: [],
    activities: [
      {
        id: "first",
        type: "Activitat",
        evidences: [
          { id: "first-item-low", contributions: { competency: 60 }, descriptors: {} },
          { id: "first-item-high", contributions: { competency: 40 }, descriptors: {} }
        ]
      },
      {
        id: "recovery",
        type: "Prova",
        questions: [{
          id: "recovery-item",
          contributions: { competency: 100 },
          answerKey: "",
          questionFormat: "desenvolupament"
        }]
      },
      {
        id: "second",
        type: "Activitat",
        evidences: [{ id: "second-item", contributions: { competency: 100 }, descriptors: {} }]
      }
    ],
    assessments: [
      {
        offeringId: "offer",
        studentId: "student",
        activityId: "first",
        levels: { "first-item-low": 1, "first-item-high": 2 }
      },
      ...(recoveryAssessed ? [{
        offeringId: "offer",
        studentId: "student",
        activityId: "recovery",
        levels: { "recovery-item": recoveryLevel },
        recovered: false
      }] : []),
      { offeringId: "offer", studentId: "student", activityId: "second", levels: { "second-item": 3 } },
      {
        offeringId: "offer",
        studentId: "student-2",
        activityId: "first",
        levels: { "first-item-low": 1, "first-item-high": 2 }
      },
      ...(recoveryAssessed ? [{
        offeringId: "offer",
        studentId: "student-2",
        activityId: "recovery",
        levels: { "recovery-item": recoveryLevel },
        recovered: false
      }] : []),
      { offeringId: "offer", studentId: "student-2", activityId: "second", levels: { "second-item": 3 } }
    ]
  };
}

function createCompetencyTypeData() {
  const createLevel = (id, activityId, specificCompetencyId) => ({
    id,
    competencyIds: [specificCompetencyId, "transversal"],
    situations: [{ trimester: 1, activities: [{ activityId, hours: 1 }] }]
  });
  return {
    currentAcademicYearId: "year",
    students: [{
      id: "student",
      enrollments: [{ academicYearId: "year", classGroupId: "group-a", additionalGroupIds: ["group-b"] }]
    }],
    competencies: [
      { id: "specific-a", competencyType: "specific" },
      { id: "specific-b", competencyType: "specific" },
      { id: "transversal", competencyType: "transversal" }
    ],
    subjects: [
      { id: "subject-a", levels: [createLevel("level-a", "activity-a", "specific-a")] },
      { id: "subject-b", levels: [createLevel("level-b", "activity-b", "specific-b")] }
    ],
    teachingOffers: [
      {
        id: "offer-a", subjectId: "subject-a", levelId: "level-a", academicYearId: "year",
        status: "active", classGroupIds: ["group-a"], additionalGroupIds: []
      },
      {
        id: "offer-b", subjectId: "subject-b", levelId: "level-b", academicYearId: "year",
        status: "active", classGroupIds: [], additionalGroupIds: ["group-b"]
      }
    ],
    activities: [
      {
        id: "activity-a", type: "Activitat",
        evidences: [{ id: "evidence-a", contributions: { "specific-a": 100, transversal: 100 }, descriptors: {} }]
      },
      {
        id: "activity-b", type: "Activitat",
        evidences: [{ id: "evidence-b", contributions: { "specific-b": 100, transversal: 300 }, descriptors: {} }]
      }
    ],
    assessments: [
      { offeringId: "offer-a", studentId: "student", activityId: "activity-a", levels: { "evidence-a": 1 } },
      { offeringId: "offer-b", studentId: "student", activityId: "activity-b", levels: { "evidence-b": 3 } }
    ],
    subjectExemptions: [],
    activityExemptions: [],
    dailyAssessments: []
  };
}

try {
  assertEqual(normalizeGradeOverrideMode({ overrideMode: "adaptation" }), "adaptation", "El formulari recupera l'adaptació desada");
  assertEqual(normalizeGradeOverrideMode({ overrideMode: "recovery-trimester" }), "recovery-trimester", "El formulari recupera la recuperació trimestral desada");
  const adaptedData = JSON.parse(JSON.stringify(sampleData));
  adaptedData.subjects[0].levels[0].situations[1].activities[0].overrideMode = "adaptation";
  const adaptedAssessment = adaptedData.assessments.find(assessment =>
    assessment.studentId === "al-1" && assessment.activityId === "ac-2"
  );
  adaptedAssessment.levels["cr-3"] = 2;
  adaptedAssessment.levels["cr-4"] = 3;
  validateData(adaptedData, prefix => `${prefix}-test`);
  assertEqual(
    adaptedData.subjects[0].levels[0].situations[1].activities[0].overrideMode,
    "adaptation",
    "La validació conserva el mecanisme d'adaptació"
  );
  const reloadedAdaptedAssessment = adaptedData.assessments.find(assessment =>
    assessment.studentId === "al-1" && assessment.activityId === "ac-2"
  );
  assertEqual(reloadedAdaptedAssessment.levels["cr-3"], 2, "La nota d'una activitat adaptada es conserva després de validar les dades");
  assertEqual(reloadedAdaptedAssessment.levels["cr-4"], 3, "La nota AN d'una activitat adaptada no es converteix en AE");

  const conversionData = JSON.parse(JSON.stringify(sampleData));
  const conversionActivity = conversionData.activities.find(activity => activity.id === "ac-2");
  const retainedItemId = conversionActivity.evidences[0].id;
  conversionActivity.conversionData = {
    Activitat: {
      [retainedItemId]: { descriptors: { "1": "Ítem conservat", "5": "Nivell obsolet" } },
      "removed-item": { descriptors: { "1": "Ítem eliminat" } }
    },
    "tipus-inexistent": { value: "obsolet" }
  };
  validateData(conversionData, prefix => `${prefix}-test`);
  assertEqual(
    conversionActivity.conversionData.Activitat["removed-item"],
    undefined,
    "La validació elimina les dades de conversió d'ítems que ja no existeixen"
  );
  assertEqual(
    conversionActivity.conversionData.Activitat[retainedItemId].descriptors["5"],
    undefined,
    "La validació elimina camps obsolets dins d'una conversió vàlida"
  );
  assertEqual(
    conversionActivity.conversionData["tipus-inexistent"],
    undefined,
    "La validació elimina tipus de conversió desconeguts"
  );

  const recoveryData = JSON.parse(JSON.stringify(sampleData));
  validateData(recoveryData, prefix => `${prefix}-test`);
  const recoveryActivity = recoveryData.activities.find(activity => activity.id === "ac-2");
  const recoveryAssessment = recoveryData.assessments.find(assessment =>
    assessment.studentId === "al-1" && assessment.activityId === "ac-2"
  );
  recoveryAssessment.levels["cr-3"] = 2;
  recoveryAssessment.levels["cr-4"] = 3;
  assertEqual(getEvaluationConfig(recoveryActivity).itemCollection, "evidences", "La funcionalitat de recuperació no determina el tipus de l'element");
  validateData(recoveryData, prefix => `${prefix}-test`);
  const reloadedRecoveryAssessment = recoveryData.assessments.find(assessment =>
    assessment.studentId === "al-1" && assessment.activityId === "ac-2"
  );
  assertEqual(reloadedRecoveryAssessment.levels["cr-3"], 2, "La nota de recuperació AS es conserva després de refrescar");
  assertEqual(reloadedRecoveryAssessment.levels["cr-4"], 3, "La nota de recuperació AN no es converteix en AE");

  const competencyData = createCompetencyTypeData();
  assertEqual(
    getCompetencyGrade(competencyData, "student", "transversal"),
    6.25,
    "La nota transversal agrega les contribucions ponderades de totes les assignatures"
  );
  assertEqual(
    getStudentCompetencyAverage(competencyData, "student"),
    65 / 12,
    "La mitjana general agrupa les específiques per assignatura i afegeix la transversal agregada"
  );

  let data = createData("trimester");
  let level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    5,
    "La recuperació substitueix la nota del trimestre"
  );
  assertEqual(getSequenceTotalHours(level, data.activities), 2, "Les hores de recuperació no compten a la seqüència");
  const durationLevel = {
    situations: [{ activities: [{ activityId: "first", hours: 11 }, { activityId: "recovery", hours: 4, overrideMode: "recovery-trimester" }] }]
  };
  assertEqual(getSequenceTotalHours(durationLevel, data.activities), 11, "Les recuperacions no alteren la durada planificada vàlida");
  assertEqual(isValidSubjectSequenceHours(durationLevel, data.activities), true, "La durada vàlida ignora les hores de recuperació");
  const weeklyDurationLevel = { weeklyHours: 2, situations: durationLevel.situations };
  assertEqual(isValidSubjectSequenceHours(weeklyDurationLevel, data.activities), false, "11 h no basten si el nivell s'imparteix 2 h a la setmana");
  weeklyDurationLevel.situations = [{ activities: [{ activityId: "first", hours: 22 }] }];
  assertEqual(isValidSubjectSequenceHours(weeklyDurationLevel, data.activities), true, "22 h són un trimestre vàlid amb 2 h setmanals");
  const groupGrade = ["student", "student-2"]
    .map(studentId => getLevelCompetencyTrimesterGrade(data, level, studentId, "competency", 1, "subject"))
    .reduce((total, grade) => total + grade, 0) / 2;
  assertEqual(groupGrade, 5, "La mitjana del grup reflecteix la recuperació de tot l'alumnat");
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency", "subject"),
    5.5,
    "La recuperació trimestral no substitueix la nota del curs"
  );
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 2, "subject"),
    7.5,
    "La recuperació trimestral no modifica altres trimestres"
  );

  data = createData("course");
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency", "subject"),
    5,
    "La recuperació de curs substitueix la nota anual"
  );
  assertEqual(
    getLevelCompetencyGradeDetails(data, level, "student", "competency", "subject").source,
    "recovered",
    "La nota anual identifica la recuperació de curs"
  );
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    3.5,
    "La recuperació de curs no modifica la nota trimestral"
  );

  data = createData("course", 4);
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency", "subject"),
    10,
    "La recuperació permet millorar per damunt de 5/10"
  );

  data = createData("trimester", 2, false);
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    3.5,
    "Una recuperació sense qualificació no esborra la nota existent"
  );

  const originalItem = {
    id: "question",
    name: "Pregunta",
    contributions: { competency: 100 },
    answerKey: "Resposta",
    questionFormat: "test"
  };
  const activity = { id: "test", type: "Prova", questions: [originalItem] };
  assertEqual(getEvaluationConfig(activity).itemCollection, "questions", "Una prova continua sent un element avaluable independent");
  assertEqual(getEvaluationItems(activity)[0], originalItem, "Les preguntes es conserven sense tipus de recuperació");

  data = createData("trimester", 2, false);
  level = data.subjects[0].levels[0];
  data.activities.push({
    id: "adapted",
    type: "Activitat",
    evidences: [{ id: "adapted-item", contributions: { competency: 100 }, descriptors: {} }]
  });
  level.situations[0].activities.push({ activityId: "adapted", hours: 1, overrideMode: "adaptation" });
  data.assessments.push({
    offeringId: "offer",
    studentId: "student",
    activityId: "adapted",
    levels: { "adapted-item": 4 }
  });
  assertEqual(
    getLevelCompetencyTrimesterGradeDetails(data, level, "student", "competency", 1, "subject").source,
    "adapted",
    "La nota trimestral identifica l'adaptació quan no hi ha recuperació avaluada"
  );
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    10,
    "L'adaptació substitueix les activitats normals de la situació"
  );
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency", "subject"),
    8.75,
    "La mitjana d'assignatura combina l'adaptació amb les altres situacions"
  );
  assertEqual(
    getLevelCompetencyGradeDetails(data, level, "student", "competency", "subject").source,
    "adapted",
    "La nota d'assignatura identifica l'adaptació"
  );
  const adaptationScoreAssessment = data.assessments.find(item => item.activityId === "adapted");
  delete adaptationScoreAssessment.levels["adapted-item"];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    3.5,
    "Una adaptació sense nota no elimina les aportacions normals de la situació"
  );
  adaptationScoreAssessment.levels["adapted-item"] = 4;
  level.competencyIds = ["competency"];
  assertEqual(
    getCompetencyGradeDetails(data, "student", "competency").source,
    "adapted",
    "La nota transversal o global conserva la marca d'adaptació"
  );
  data.assessments.push({
    offeringId: "offer",
    studentId: "student",
    activityId: "recovery",
    levels: { "recovery-item": 2 },
    recovered: false
  });
  data.activities.push({
    id: "recovery-2",
    type: "Prova",
    questions: [{
      id: "recovery-item-2",
      contributions: { competency: 100 },
      answerKey: "",
      questionFormat: "desenvolupament"
    }]
  });
  level.situations[0].activities.push({ activityId: "recovery-2", hours: 1, overrideMode: "recovery-trimester" });
  data.assessments.push({
    offeringId: "offer",
    studentId: "student",
    activityId: "recovery-2",
    levels: { "recovery-item-2": 4 },
    recovered: false
  });
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    7.5,
    "La mitjana trimestral agrega les contribucions de les recuperacions avaluades"
  );
  assertEqual(
    getLevelCompetencyTrimesterGradeDetails(data, level, "student", "competency", 1, "subject").source,
    "recovered",
    "La recuperació té prioritat sobre l'adaptació i queda identificada"
  );
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency", "subject"),
    8.75,
    "La recuperació trimestral no canvia la mitjana d'assignatura"
  );

  data = createData("trimester");
  level = data.subjects[0].levels[0];
  level.situations[0].activities[0].overrideMode = "adaptation";
  level.situations[0].activities[1].overrideMode = "recovery-situation";
  assertEqual(getSequenceTotalHours(level, data.activities), 1, "Les hores d'adaptació i recuperació no compten a la seqüència");
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    5,
    "La recuperació de situació substitueix l'adaptació i les activitats normals"
  );

  results.textContent = "PASS";
} catch (error) {
  results.textContent = `FAIL: ${error.message}`;
  throw error;
}
