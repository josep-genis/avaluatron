import { hasLimitedAccess } from "./data.js";
import { institutionAccessLevel, loadInstitutionAccess } from "./institution-access.js";
import { data, state } from "./state.js";

const SECTION_KEY = "avaluatro.nav-sections";

const PROFESSOR_VIEWS = ["students", "subjects", "activities", "daily-followup", "competencies", "activity-rubric", "activity-report"];
const CENTRE_VIEWS = {
  "institution-students": ["school_admin"],
  groups: ["school_admin", "teacher"],
  "institution-members": ["school_admin"],
  "institution-invitations": ["school_admin"],
  "institution-permissions": ["school_admin"],
  "institution-privacy": ["school_admin"],
  institution: ["school_admin"]
};

export function currentNavRole() {
  if (state.institutionRole) return state.institutionRole;
  if (hasLimitedAccess(data, state.accountId)) return "teacher";
  return "school_admin";
}

function teacherCanRead(resourceId) {
  return institutionAccessLevel(loadInstitutionAccess(), "teacher", resourceId) !== "none";
}

export function canSeeNavView(view, role = currentNavRole()) {
  if (view === "overview" || view === "teacher-profile") return true;
  if (PROFESSOR_VIEWS.includes(view)) return role === "teacher" || role === "school_admin";
  if (view === "groups" && role === "teacher") {
    return teacherCanRead("group-grades") || teacherCanRead("subject-grades");
  }
  return (CENTRE_VIEWS[view] || []).includes(role);
}

function readSections() {
  try {
    const stored = JSON.parse(localStorage.getItem(SECTION_KEY) || "{}");
    return {
      professor: stored.professor !== false,
      centre: stored.centre !== false
    };
  } catch {
    return { professor: true, centre: true };
  }
}

function writeSections(sections) {
  localStorage.setItem(SECTION_KEY, JSON.stringify(sections));
}

export function setNavSectionOpen(sectionId, open) {
  const sections = readSections();
  sections[sectionId] = open;
  writeSections(sections);
  applySidebarNav();
}

export function applySidebarNav() {
  const role = currentNavRole();
  const sections = readSections();
  const activeView = state.currentView === "activity-report"
    ? state.activityReportReturnView || "activities"
    : state.currentView === "activity-rubric" ? "activities" : state.currentView;

  document.querySelectorAll("[data-nav-section]").forEach(section => {
    const sectionId = section.dataset.navSection;
    const links = [...section.querySelectorAll("[data-view]")];
    links.forEach(link => {
      link.hidden = !canSeeNavView(link.dataset.view, role);
    });
    const visible = links.some(link => !link.hidden);
    section.hidden = !visible;
    const open = sections[sectionId] !== false;
    const toggle = section.querySelector(".nav-section-toggle");
    const items = section.querySelector(".nav-section-items");
    if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
    if (items) items.hidden = !open;
    section.classList.toggle("has-active", links.some(link => !link.hidden && link.dataset.view === activeView));
  });

  const brand = document.querySelector(".brand");
  if (brand) {
    if (state.currentView === "overview") brand.setAttribute("aria-current", "page");
    else brand.removeAttribute("aria-current");
  }
}

export function guardNavView(view) {
  return canSeeNavView(view) ? view : "overview";
}
