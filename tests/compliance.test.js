import { InstitutionalManager } from "../js/institutional.js";
import {
  cloudProfileError, emptyComplianceProfile, passwordPolicyError, pupilProfileError,
  readAudit, recordAudit, workspaceHasPupilData, writeProfile
} from "../js/compliance.js";

const results = document.querySelector("#results");
const assert = (condition, message) => { if (!condition) throw new Error(message); };

function memory() {
  const store = new Map();
  return {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value))
  };
}

const ready = {
  ...emptyComplianceProfile(),
  centreName: "Institut Exemplar",
  contactEmail: "dpd@exemple.cat",
  authority: "apdcat",
  centreIsController: true,
  toolAuthorised: true,
  purposeLimitation: true
};

function run() {
  assert(passwordPolicyError("short") !== "", "Short passwords are rejected");
  assert(passwordPolicyError("correct-password") !== "", "Passwords without a digit are rejected");
  assert(passwordPolicyError("correct-password-1") === "", "A long mixed password is accepted");
  assert(pupilProfileError(emptyComplianceProfile()) !== "", "An empty centre profile blocks pupil data");
  assert(pupilProfileError(ready) === "", "A complete centre profile allows local pupil data");
  assert(cloudProfileError(ready) !== "", "Cloud upload still needs region, contract and impact assessment");
  assert(cloudProfileError({ ...ready, euRegionConfirmed: true, art28Acknowledged: true, dpiaAcknowledged: true }) === "", "Confirmed cloud profile is allowed");
  assert(workspaceHasPupilData({ value: "local" }) === false, "Technical payloads are not pupil files");
  assert(workspaceHasPupilData({ students: [{ firstName: "Ada", lastName: "Lovelace" }] }) === true, "Named students are pupil files");

  const storage = memory();
  recordAudit(storage, { action: "export-json", detail: { purpose: "backup", pupils: 2, firstName: "Ada" } });
  const [entry] = readAudit(storage);
  assert(entry.action === "export-json" && entry.detail.purpose === "backup" && entry.detail.pupils === 2, "Audit keeps purpose and count");
  assert(!("firstName" in entry.detail), "Audit drops pupil names");
  const saved = writeProfile(storage, ready);
  assert(saved.centreName === "Institut Exemplar" && saved.supportDataAuthorised === false, "Support data stays off unless the centre enables it");

  const manager = new InstitutionalManager({});
  let blocked = false;
  try { manager.getInstitutions(); } catch (error) { blocked = error.message.includes("desactivada"); }
  assert(blocked, "Shared institutional access is disabled");
  results.textContent = "PASS: centre profile, cloud gate, audit minimisation and disabled institutional access";
}

try { run(); }
catch (error) { results.textContent = `FAIL: ${error.stack || error.message}`; }
