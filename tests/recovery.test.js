import { convertEvaluationItems, getEvaluationConfig, getEvaluationItems } from "../js/assessment.js";
import { getLevelCompetencyGrade, getLevelCompetencyTrimesterGrade } from "../js/grades.js";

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
    students: [{ id: "student" }],
    subjects: [{ id: "subject", levels: [level] }],
    teachingOffers: [{
      id: "offer",
      subjectId: "subject",
      levelId: "level",
      academicYearId: "year",
      status: "active",
      studentIds: ["student"]
    }],
    subjectExemptions: [],
    activityExemptions: [],
    dailyAssessments: [],
    activities: [
      {
        id: "first",
        type: "Activitat",
        evidences: [{ id: "first-item", contributions: { competency: 100 }, descriptors: {} }]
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
      { offeringId: "offer", studentId: "student", activityId: "first", levels: { "first-item": 4 } },
      ...(recoveryAssessed ? [{
        offeringId: "offer",
        studentId: "student",
        activityId: "recovery",
        levels: { "recovery-item": recoveryLevel },
        recovered: false
      }] : []),
      { offeringId: "offer", studentId: "student", activityId: "second", levels: { "second-item": 3 } }
    ]
  };
}

try {
  let data = createData("trimester");
  let level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1),
    5,
    "La recuperació substitueix la nota del trimestre"
  );
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency"),
    8.75,
    "La recuperació trimestral no substitueix la nota del curs"
  );
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 2),
    7.5,
    "La recuperació trimestral no modifica altres trimestres"
  );

  data = createData("course");
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency"),
    5,
    "La recuperació de curs substitueix la nota anual"
  );
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1),
    10,
    "La recuperació de curs no modifica la nota trimestral"
  );

  data = createData("course", 4);
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyGrade(data, level, "student", "competency"),
    10,
    "La recuperació permet millorar per damunt de 5/10"
  );

  data = createData("trimester", 2, false);
  level = data.subjects[0].levels[0];
  assertEqual(
    getLevelCompetencyTrimesterGrade(data, level, "student", "competency", 1),
    10,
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

  results.textContent = "PASS";
} catch (error) {
  results.textContent = `FAIL: ${error.message}`;
  throw error;
}
