/*
    author:      Randy Duquette
    date:        2026-12-06
    title:       registerSetupPageController.js
    description: Handles the "set up your account" page. A user arrives here only after
                 the register page validated a code (it left a pending record in
                 sessionStorage). This page pre-fills the employee the admin tied to the
                 code, collects username/password/email, creates the account through
                 UserAccountController, marks the code used, and returns to login.
*/

import { RegistrationCodeController } from './registrationCodeController.js';
import { EmployeeController } from './employeeController.js';
import { UserAccountController } from './userAccountController.js';
import { getDepartmentLabel } from '../models/Department.js';
import { getRoleLabel } from '../models/Role.js';

const elements = {
  form: document.getElementById("setup-form"),
  employeeId: document.getElementById("setup-employee-id"),
  name: document.getElementById("setup-name"),
  department: document.getElementById("setup-department"),
  role: document.getElementById("setup-role"),
  username: document.getElementById("username"),
  email: document.getElementById("email"),
  password: document.getElementById("password"),
  confirmPassword: document.getElementById("confirm-password"),
  error: document.getElementById("setup-error")
};

// Set by start(); the submit handler bails if these are null.
let pending = null;
let employeeController = null;

const PENDING_KEY = "crossfire-registration-pending";

// Same guard as the register page: setup is pre-auth, so an already-logged-in user
// has no business here (prevents completing a signup by direct URL while signed in).
if (sessionStorage.getItem("user")) {
  window.location.replace("index.html");
}

function showError(message) {
  if (elements.error) {
    elements.error.textContent = message;
  }
}

function setText(element, value) {
  if (element) {
    element.textContent = value ?? "—";
  }
}

// Guard + populate. Returns { code, employee, role } or null after redirecting /
// showing a fatal error. employeeController is captured so the same store that holds
// the employee can persist the accountId back-link.
function start() {
  let parsed;
  try {
    parsed = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
  } catch {
    parsed = null;
  }

  // No fresh, well-formed pending record → can't set up an account. Send them back.
  if (!parsed || !parsed.code || !parsed.employeeId) {
    window.location.replace("register.html");
    return null;
  }

  // Resolve the employee the admin tied to the code. Loading throws on an empty store,
  // so distinguish "no employees" from "employee missing".
  let employee = null;
  let employeeLoadError = false;
  employeeController = new EmployeeController();
  try {
    employeeController.load();

    // Registration codes store the employee id as a string (String(employee.ID)).
    // Seed data uses numeric ids, but employees created from the admin "Add employee"
    // form carry a *string* id — so compare as strings. getById's strict `===` would
    // fail for the string-id case ("69" !== 69).
    employee = employeeController.getAll().find(
        e => String(e.ID) === String(parsed.employeeId)
    ) ?? null;
  } catch {
    employeeLoadError = true;
  }

  if (employeeLoadError) {
    showError("We couldn't load the employee tied to this code. Try again.");
    return null;
  }
  if (!employee) {
    showError("This registration code is no longer valid. Ask your administrator for a new one.");
    return null;
  }

  // Employee info is read-only here — the admin set it up.
  setText(elements.employeeId, employee.ID);
  setText(elements.name, employee.FullName);
  setText(elements.department, getDepartmentLabel(employee.department));
  setText(elements.role, getRoleLabel(parsed.role));

  return { code: parsed.code, employee, role: parsed.role };
}

elements.form?.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!pending) {
    return;
  }

  const username = (elements.username?.value ?? "").trim();
  const email = (elements.email?.value ?? "").trim();
  // Login trims the password before comparing (loginPageController), so setup must
  // store the trimmed value — otherwise accounts with surrounding whitespace could
  // never sign in with the password they registered.
  const password = (elements.password?.value ?? "").trim();
  const confirm = (elements.confirmPassword?.value ?? "").trim();

  if (username === "") {
    showError("Enter a username.");
    return;
  }
  if (email === "") {
    showError("Enter an email address.");
    return;
  }
  if (password.length < 8) {
    showError("Password must be at least 8 characters.");
    return;
  }
  if (password !== confirm) {
    showError("Passwords do not match.");
    return;
  }

  // Re-validate the code at submit time — it may have expired or been revoked between
  // the register page and now. Capture the controller once: load() returns an array,
  // not the controller, so use() must be called on the captured instance.
  const codeController = new RegistrationCodeController();
  try {
    codeController.load();
  } catch (error) {
    console.error(error);
    showError("We couldn't verify the registration code. Please try again.");
    return;
  }

  const codeRecord = codeController.getByCode(pending.code);
  if (!codeRecord || codeRecord.usedAt != null || RegistrationCodeController.isExpired(codeRecord)) {
    sessionStorage.removeItem(PENDING_KEY);
    showError("This registration code is no longer valid. Ask your administrator for a new one.");
    return;
  }

  // Bind the pending details to the reloaded code record: the pending object came from
  // sessionStorage, so it must not be able to carry a different role or employee than
  // the code the admin actually minted.
  if (String(codeRecord.employeeId) !== String(pending.employeeId) || codeRecord.role !== pending.role) {
    sessionStorage.removeItem(PENDING_KEY);
    showError("This registration code no longer matches the account details. Please register again.");
    return;
  }

  // Resolve the employee FRESH — the list loaded when the page opened can be stale (an
  // admin may have added or removed employees in another tab meanwhile), and saving that
  // old list would clobber their changes.
  const freshEmployeeController = new EmployeeController();
  let employee;
  try {
    freshEmployeeController.load();
    employee = freshEmployeeController.getAll().find(
      candidate => String(candidate.ID) === String(codeRecord.employeeId)
    ) ?? null;
  } catch (error) {
    console.error(error);
    showError("We couldn't load the employee tied to this code. Please try again.");
    return;
  }

  if (!employee) {
    sessionStorage.removeItem(PENDING_KEY);
    showError("This registration code is no longer valid. Ask your administrator for a new one.");
    return;
  }

  try {
    const accountController = new UserAccountController();
    accountController.load();

    // Two codes minted for the same employee could both be used: the second signup
    // would create another account and overwrite the employee's single accountId
    // back-link. Reject when an account already references this employee.
    if (accountController.getAll().some(
      existing => String(existing.employee?.ID) === String(employee.ID)
    )) {
      showError("This employee already has an account. Ask your administrator if that looks wrong.");
      return;
    }

    // create() validates the username/email against existing accounts; surface its
    // message (duplicate username, duplicate identity, etc.) instead of a generic error.
    // Role and employee come from the verified code record, not the pending object.
    const account = accountController.create({
      userName: username,
      userPassword: password,
      userRole: codeRecord.role,
      employee,
      email: email
    });

    // Wire the account back to the employee through the fresh controller instance so
    // the change persists against the current store contents.
    employee.accountId = account.userId;
    freshEmployeeController.save();
  } catch (error) {
    console.error(error);
    showError(error.message);
    return;
  }

  // Consume the code (already re-validated above) so it can't be reused.
  try {
    codeController.use(pending.code);
  } catch (error) {
    console.error(error);
  }

  // Clear the ephemeral pending record, then hand off to login.
  sessionStorage.removeItem(PENDING_KEY);
  window.location.replace("login.html");
});

pending = start();
