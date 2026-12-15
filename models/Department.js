/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       Department.js
  description: Basic model containing hardcoded department names. Used for seeding and referencing departments in NCR model.
*/

export const Department = Object.freeze({
  QUALITY: "QUALITY",
  ENGINEERING: "ENGINEERING",
  OPERATIONS: "OPERATIONS",
  PROCUREMENT: "PROCUREMENT",
});

export const DepartmentLabels = Object.freeze({
  [Department.QUALITY]: "Quality",
  [Department.ENGINEERING]: "Engineering",
  [Department.OPERATIONS]: "Operations",
  [Department.PROCUREMENT]: "Purchasing"
});

export const WORKFLOW_DEPARTMENTS = Object.freeze(Object.values(Department));

export function getDepartmentLabel(value) {
  if (!value) {
    return "";
  }

  const department = String(value).trim();
  if (DepartmentLabels[department]) {
    return DepartmentLabels[department];
  }

  return department.charAt(0) + department.slice(1).toLowerCase();
}

export function isWorkflowDepartment(value) {
  return WORKFLOW_DEPARTMENTS.includes(value);
}
