import {
  canEditSubjectRecords, canSeeStudent, canSeeSubject, canTeacherEditSubjectRubric, canTeacherGradeEvidence
} from "../js/data.js";
import { applyDevAccessUser, clearDevAccess } from "../js/dev-access.js";

const results = document.querySelector("#results");
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const key = "avaluatro.institution-access";
const previous = localStorage.getItem(key);

const workspace = {
  currentAcademicYearId: "curs-1",
  teacherProfile: { name: "Maria Puig" },
  classGroups: [
    { id: "gc-1", name: "2n A", academicYearId: "curs-1" },
    { id: "gc-2", name: "2n B", academicYearId: "curs-1" }
  ],
  students: [
    { id: "al-1", firstName: "Ada", lastName: "A", classGroupId: "gc-1", enrollments: [{ academicYearId: "curs-1", classGroupId: "gc-1", additionalGroupIds: [] }] },
    { id: "al-2", firstName: "Bea", lastName: "B", classGroupId: "gc-2", enrollments: [{ academicYearId: "curs-1", classGroupId: "gc-2", additionalGroupIds: [] }] }
  ],
  subjects: [
    { id: "as-1", name: "Matemàtiques", ownerId: null, responsibleTeacherIds: [] },
    { id: "as-2", name: "Català", ownerId: null, responsibleTeacherIds: [] }
  ],
  teachingOffers: [
    { id: "of-1", subjectId: "as-1", academicYearId: "curs-1", classGroupIds: ["gc-1"], additionalGroupIds: [], status: "active", studentIds: [] },
    { id: "of-2", subjectId: "as-2", academicYearId: "curs-1", classGroupIds: ["gc-1", "gc-2"], additionalGroupIds: [], status: "active", studentIds: [] }
  ],
  subjectTeachers: [
    { subjectId: "as-1", classGroupId: "gc-1", offeringId: "of-1", teacherName: "Maria Puig", teacherAccountId: null }
  ],
  classTutors: []
};

function run() {
  localStorage.removeItem(key);
  clearDevAccess();
  assert(canSeeStudent(workspace, "al-1", null) === true, "A subject teacher sees a student in the assigned group");
  assert(canSeeStudent(workspace, "al-2", null) === false, "A subject teacher does not see a student from another group");
  assert(canSeeSubject(workspace, "as-1", null) === true, "A subject teacher sees the assigned subject");
  assert(canSeeSubject(workspace, "as-2", null) === false, "A subject teacher does not see another subject");
  assert(canTeacherEditSubjectRubric(workspace, "as-1", null) === true, "A subject teacher can edit the assigned rubric");
  assert(canTeacherEditSubjectRubric(workspace, "as-2", null) === false, "A subject teacher cannot edit another rubric");
  assert(canTeacherGradeEvidence(workspace, "as-1", "of-1", "gc-1", [], null, "Maria Puig") === true, "A subject teacher can grade the assigned group");
  assert(canTeacherGradeEvidence(workspace, "as-2", "of-2", "gc-1", [], null, "Maria Puig") === false, "A subject teacher cannot grade another subject");

  const tutor = {
    ...workspace,
    teacherProfile: { name: "Joan Martí" },
    subjectTeachers: [],
    classTutors: [{ classGroupId: "gc-1", tutorName: "Joan Martí", tutorAccountId: null }]
  };
  assert(canSeeStudent(tutor, "al-1", null) === true, "A tutor sees a student in the assigned class");
  assert(canSeeStudent(tutor, "al-2", null) === false, "A tutor does not see another class");
  assert(canSeeSubject(tutor, "as-1", null) === true && canSeeSubject(tutor, "as-2", null) === true, "A tutor can open every subject taught to the class");
  assert(canTeacherEditSubjectRubric(tutor, "as-1", null) === false, "A tutor cannot edit a rubric");
  assert(canEditSubjectRecords(tutor, "as-1", null) === false, "A tutor cannot edit subject records");
  assert(canTeacherGradeEvidence(tutor, "as-1", "of-1", "gc-1", [], null, "Joan Martí") === false, "A tutor cannot grade");

  const open = { ...workspace, teacherProfile: { name: "Centre" }, subjectTeachers: [], classTutors: [] };
  assert(canSeeStudent(open, "al-1", null) && canSeeStudent(open, "al-2", null), "A person without a duty still sees the whole workspace");

  applyDevAccessUser({ app_metadata: { avaluatro_dev: true } });
  assert(canSeeStudent(tutor, "al-2", null) === true, "Development access shows every student");
  assert(canTeacherEditSubjectRubric(tutor, "as-1", null) === true, "Development access can edit every rubric");
  assert(canTeacherGradeEvidence(tutor, "as-1", "of-1", "gc-1", [], null, "Joan Martí") === true, "Development access can edit every grade");
  applyDevAccessUser({ app_metadata: { avaluatro_dev: "true" } });
  assert(canSeeStudent(tutor, "al-2", null) === false, "A text claim does not grant development access");
  clearDevAccess();

  results.textContent = "PASS: subject teacher writes only their students; class tutor reads the class and cannot edit";
}

try { run(); }
catch (error) { results.textContent = `FAIL: ${error.stack || error.message}`; }
finally {
  if (previous === null) localStorage.removeItem(key);
  else localStorage.setItem(key, previous);
  clearDevAccess();
}
