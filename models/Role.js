/*
  author:      Randy Duquette
  date:        2026-11-08
  title:       Role.js
  description: Basic model containing hardcoded role names. Used for seeding and referencing roles in UserAccount model.
*/

export const Role = Object.freeze({
  ADMIN: "ADMIN",
  EMPLOYEE: "EMPLOYEE",
  READONLY: "READONLY"
});

export const RoleLabels = Object.freeze({
  [Role.ADMIN]: "Administrator",
  [Role.EMPLOYEE]: "Employee",
  [Role.READONLY]: "Read-only"
});

export function normalizeRole(value) {
  const role = String(value ?? "").trim().toUpperCase();

  if (role === Role.ADMIN || role === Role.EMPLOYEE || role === Role.READONLY) {
    return role;
  }

  throw new Error(`Unknown user role: ${value}`);
}

export function getRoleLabel(value) {
  return RoleLabels[value] ?? String(value ?? "");
}
