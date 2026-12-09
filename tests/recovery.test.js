import { convertEvaluationItems, getEvaluationConfig, getEvaluationItems } from "../js/assessment.js";
import { getLevelCompetencyGrade, getLevelCompetencyTrimesterGrade } from "../js/grades.js";
import { getSequenceTotalHours, isValidSubjectSequenceHours } from "../js/data.js";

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
          { activityId: "recovery", hours: 1 }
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
        type: "Recuperació / millora",
        recoveryTarget,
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

try {
  let data = createData("trimester");
  let level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1, "subject"),
    5,
    "La recuperació substitueix la nota del trimestre"
  );
  assertEqual(getSequenceTotalHours(level, data.activities), 2, "Les hores de recuperació no compten a la seqüència");
  const durationLevel = {
    situations: [{ activities: [{ activityId: "first", hours: 11 }, { activityId: "recovery", hours: 4 }] }]
  };
  assertEqual(getSequenceTotalHours(durationLevel, data.activities), 11, "Les recuperacions no alteren la durada planificada vàlida");
  assertEqual(isValidSubjectSequenceHours(durationLevel, data.activities), true, "La durada vàlida ignora les hores de recuperació");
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
  const assessment = { activityId: "test", levels: { question: 3 } };
  convertEvaluationItems(activity, "Recuperació / millora", [assessment]);
  assertEqual(getEvaluationConfig(activity).itemCollection, "questions", "El tipus nou reutilitza preguntes");
  assertEqual(getEvaluationItems(activity)[0], originalItem, "El canvi de tipus conserva les preguntes");
  assertEqual(assessment.levels.question, 3, "El canvi de tipus conserva la qualificació");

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
