/*
    author:      Randy Duquette
    date:        2026-12-06
    title:       adminRegistryPageController.js
    description: Controller for admin-registry.html — the Administration page. Only
                 reachable by an administrator. Lets an admin manage employees, generate
                 one-time registration codes (tied to an employee + role), manage
                 user accounts, and — per issue #85 — review NCR subscriptions (revoke
                 allowed) and every notification event the system has fired. All data goes
                 through the existing controllers; tables are rendered with populateTable.
*/

import { UserAccountController } from './userAccountController.js';
import { EmployeeController } from './employeeController.js';
import { RegistrationCodeController } from './registrationCodeController.js';
import { SubscriptionController } from './subscriptionController.js';
import { NotificationController } from './notificationController.js';
import { getDepartmentLabel } from '../models/Department.js';
import { getRoleLabel } from '../models/Role.js';
import { populateTable } from '../utils/tableUtils.js';

const els = {
  adminMessage: document.getElementById("admin-message"),
  employeeStatus: document.getElementById("employee-status"),
  codeStatus: document.getElementById("code-status"),

  employeeBody: document.getElementById("employees-tbody"),
  codeBody: document.getElementById("codes-tbody"),
  accountBody: document.getElementById("accounts-tbody"),
  subscriptionBody: document.getElementById("subscriptions-tbody"),
  notificationBody: document.getElementById("notifications-tbody"),
  codeEmployeeSelect: document.getElementById("code-employee"),

  addEmployeeForm: document.getElementById("add-employee-form"),
  addFirstName: document.getElementById("add-employee-first"),
  addMiddleName: document.getElementById("add-employee-middle"),
  addLastName: document.getElementById("add-employee-last"),
  addDepartment: document.getElementById("add-employee-department"),
  addId: document.getElementById("add-employee-id"),

  generateCodeForm: document.getElementById("generate-code-form"),
  codeRole: document.getElementById("code-role"),

  userName: document.getElementById("current-user-name"),
  userRole: document.getElementById("current-user-role"),
  avatar: document.getElementById("current-user-avatar"),
  topbarAvatar: document.getElementById("topbar-avatar")
};

let account = null;

/* ---- Page guard ---- */

function init() {
  const user = sessionStorage.getItem("user");
  if (!user) {
    redirectToLogin();
    return;
  }

  let controller;
  try {
    controller = new UserAccountController();
    controller.load();
    account = controller.getByUsername(user);
  } catch {
    redirectToLogin();
    return;
  }

  if (!account) {
    redirectToLogin();
    return;
  }
  // Read-only guests and non-admins have no administration surface.
  if (account.isReadonly) {
    window.location.replace("view.html");
    return;
  }
  if (!account.isAdmin) {
    window.location.replace("index.html");
    return;
  }

  renderChrome();
  loadEmployees();
  loadCodes();
  loadAccounts();
  loadSubscriptions();
  loadNotifications();
  bindForms();
  bindTabs();
}

function redirectToLogin() {
  sessionStorage.removeItem("user");
  sessionStorage.removeItem("previewDepartment");
  window.location.replace("login.html");
}

function renderChrome() {
  const displayName = account.employee?.FullName || account.userId;
  setText(els.userName, displayName);
  setText(els.userRole, account.isAdmin ? account.roleLabel : getDepartmentLabel(account.employee?.department));
  setText(els.avatar, initials(displayName));
  setText(els.topbarAvatar, initials(displayName));
}

/* ---- Tables ---- */

function loadEmployees() {
  let employees = [];
  try {
    const controller = new EmployeeController();
    controller.load();
    employees = controller.getAll();
  } catch {
    employees = [];
  }

  const accountsByEmployee = employeeIdsWithAccounts();

  populateTable(els.employeeBody, employees, [
    { key: "ID" },
    { render: employee => employee.FullName || "—" },
    { render: employee => getDepartmentLabel(employee.department) },
    { render: employee => accountsByEmployee.has(String(employee.ID)) ? "linked" : "—" }
  ]);

  // The generate-code dropdown only offers employees who can still register —
  // anyone who already has an account is skipped.
  const assignable = employees.filter(e => !accountsByEmployee.has(String(e.ID)));
  populateEmployeeSelect(assignable);
}

function loadCodes() {
  let codes = [];
  try {
    const controller = new RegistrationCodeController();
    controller.load();
    codes = controller.getAll();
  } catch {
    codes = [];
  }

  const employeeMap = buildEmployeeMap();

  // Newest first.
  const sorted = [...codes].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

  populateTable(els.codeBody, sorted, [
    { key: "code" },
    { render: record => {
      const emp = employeeMap.get(String(record.employeeId));
      return emp?.FullName ?? `Employee ${record.employeeId}`;
    } },
    { render: record => getRoleLabel(record.role) },
    { render: record => {
      let status = "Active";
      let tone = "green";
      if (record.usedAt != null) { status = "Used"; tone = "gray"; }
      else if (RegistrationCodeController.isExpired(record)) { status = "Expired"; tone = "red"; }
      const pill = document.createElement("span");
      pill.className = `pill tone-${tone}`;
      pill.textContent = status;
      return pill;
    } },
    { render: record => new Date(record.expiresAt).toLocaleString() },
    { render: record => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button btn-sm admin-revoke";
      button.setAttribute("aria-label", `Revoke registration code ${record.code}`);
      button.dataset.code = record.code;
      button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="images/icons.svg#i-trash"></use></svg>';
      button.addEventListener("click", () => revokeCode(record.code));
      return button;
    } }
  ]);
}

function loadAccounts() {
  let accounts = [];
  try {
    const controller = new UserAccountController();
    controller.load();
    accounts = controller.getAll();
  } catch {
    accounts = [];
  }

  populateTable(els.accountBody, accounts, [
    { key: "userId" },
    { render: account => account.roleLabel },
    { render: account => getDepartmentLabel(account.employee?.department) },
    { render: account => account.email ?? "—" },
    { render: account => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button btn-sm admin-delete";
      button.setAttribute("aria-label", `Delete account ${account.userId}`);
      button.dataset.userId = account.userId;
      button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="images/icons.svg#i-trash"></use></svg>';
      button.addEventListener("click", () => deleteAccount(account.userId));
      return button;
    } }
  ]);
}

// Issue #85: subscription management. Shows every (user, NCR) subscription with its
// source (auto = creator auto-subscribe, manual = Watch button) and allows revoking.
function loadSubscriptions() {
  let subscriptions = [];
  try {
    const controller = new SubscriptionController();
    controller.load();
    subscriptions = controller.getAll();
  } catch {
    subscriptions = [];
  }

  const nameByUserId = buildAccountNameMap();

  // Newest first (createdAt is an ISO string; date compare keeps it honest).
  const sorted = [...subscriptions].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );

  populateTable(els.subscriptionBody, sorted, [
    { render: record => nameByUserId.get(String(record.userId)) ?? record.userId },
    { key: "ncrNumber" },
    { render: record => {
      const auto = record.source === "auto";
      const pill = document.createElement("span");
      pill.className = `pill tone-${auto ? "blue" : "gray"}`;
      pill.textContent = auto ? "Auto" : "Manual";
      return pill;
    } },
    { render: record => new Date(record.createdAt).toLocaleString() },
    { render: record => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button btn-sm admin-revoke";
      button.setAttribute("aria-label", `Revoke subscription for ${record.userId} on NCR ${record.ncrNumber}`);
      button.dataset.userId = record.userId;
      button.dataset.ncrNumber = record.ncrNumber;
      button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="images/icons.svg#i-trash"></use></svg>';
      button.addEventListener("click", () => revokeSubscription(record.userId, record.ncrNumber));
      return button;
    } }
  ], { emptyMessage: "No subscriptions yet.", selectable: false });
}

// Issue #85 admin view: every notification event, newest first, read-only.
function loadNotifications() {
  let notifications = [];
  try {
    const controller = new NotificationController();
    notifications = controller.loadNotifications();
  } catch {
    notifications = [];
  }

  const nameByUserId = buildAccountNameMap();
  const sorted = [...notifications].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );

  populateTable(els.notificationBody, sorted, [
    { render: record => new Date(record.createdAt).toLocaleString() },
    { key: "ncrNumber" },
    { render: record => EVENT_LABELS[record.event] ?? record.event ?? "—" },
    { render: record => {
      const recipients = (record.recipients ?? []).map(id =>
        nameByUserId.get(String(id)) ?? String(id)
      );
      return recipients.length === 0 ? "—" : recipients.join(", ");
    } },
    { render: record => record.message ?? "—" }
  ], { emptyMessage: "No notifications yet.", selectable: false });
}

const EVENT_LABELS = Object.freeze({
  STAGE_CHANGED: "Stage changed",
  CLOSURE_REQUESTED: "Closure requested",
  CLOSURE_APPROVED: "Closure approved",
  CLOSURE_REJECTED: "Closure rejected"
});

/* ---- Actions ---- */

async function revokeSubscription(userId, ncrNumber) {
  const confirmed = await dialogConfirm({
    title: "Revoke subscription?",
    message: `This removes ${userId}'s subscription to NCR ${ncrNumber}. They will stop receiving its updates.`
  });
  if (!confirmed) {
    return;
  }

  try {
    const controller = new SubscriptionController();
    controller.load();
    controller.unsubscribe(userId, ncrNumber);
    loadSubscriptions();
    adminMessage(`Subscription revoked for ${userId} on NCR ${ncrNumber}.`);
  } catch (error) {
    adminMessage(error.message, true);
  }
}

async function revokeCode(code) {
  const confirmed = await dialogConfirm({
    title: "Revoke registration code?",
    message: `This permanently deletes the code "${code}". It cannot be recovered.`
  });
  if (!confirmed) {
    return;
  }

  try {
    const codeController = new RegistrationCodeController();
    codeController.load();
    codeController.revoke(code);
    loadCodes();
    adminMessage(`Code ${code} revoked.`);
  } catch (error) {
    adminMessage(error.message, true);
  }
}

async function deleteAccount(userId) {
  const confirmed = await dialogConfirm({
    title: "Delete user account?",
    message: `This permanently deletes the account "${userId}" and cannot be undone.`
  });
  if (!confirmed) {
    return;
  }

  try {
    const accountController = new UserAccountController();
    accountController.load();
    accountController.delete(userId);

    // Deleting the signed-in admin's own account: the cached account and the page's
    // handlers would otherwise stay live until navigation, letting a deleted account
    // keep administering. End the session immediately instead.
    if (account && String(account.userId) === String(userId)) {
      sessionStorage.removeItem("user");
      sessionStorage.removeItem("previewDepartment");
      window.location.replace("login.html");
      return;
    }

    loadAccounts();
    loadEmployees(); // the employee's "Account" column just went back to "—"
    adminMessage(`Account ${userId} deleted.`);
  } catch (error) {
    adminMessage(error.message, true);
  }
}

/* ---- Forms ---- */

function bindForms() {
  els.addEmployeeForm?.addEventListener("submit", event => {
    event.preventDefault();

    const firstName = els.addFirstName?.value.trim() ?? "";
    const lastName = els.addLastName?.value.trim() ?? "";
    const middleName = (els.addMiddleName?.value ?? "").trim() || null;
    const department = els.addDepartment?.value ?? "";
    const idOverride = (els.addId?.value ?? "").trim();

    if (!firstName || !lastName || !department) {
      setStatus(els.employeeStatus, "First name, last name, and department are required.", true);
      return;
    }

    try {
      const controller = new EmployeeController();
      controller.load();

      const data = { firstName, lastName, department };
      if (middleName) {
        data.middleName = middleName;
      }
      if (idOverride) {
        data.id = idOverride;
      }

      controller.create(data);

      setStatus(els.employeeStatus, `Added ${firstName} ${lastName}.`);
      els.addEmployeeForm.reset();
      loadEmployees();
    } catch (error) {
      setStatus(els.employeeStatus, error.message, true);
    }
  });

  els.generateCodeForm?.addEventListener("submit", event => {
    event.preventDefault();

    const employeeId = els.codeEmployeeSelect?.value ?? "";
    const role = els.codeRole?.value ?? "EMPLOYEE";

    if (!employeeId) {
      setStatus(els.codeStatus, "Select an employee before generating a code.", true);
      return;
    }

    try {
      const codeController = new RegistrationCodeController();
      codeController.load();
      const record = codeController.create({ employeeId, role });
      setStatus(els.codeStatus, `Generated code ${record.code} — valid for 12 hours.`);
      loadCodes();
    } catch (error) {
      setStatus(els.codeStatus, error.message, true);
    }
  });
}

/* ---- Tabs ---- */

// Switches the administration panels. Arrow keys move between tabs for
// keyboard users. The active panel is marked with .is-active (CSS shows/hides it).
// Data-driven panels refresh when their tab opens so changes made elsewhere
// (a Watch click in another tab, a new notification) are visible on first visit —
// both mouse and keyboard paths go through activate().
function bindTabs() {
  const tabs = [...document.querySelectorAll(".admin-tab")];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute("aria-controls")));
  const refreshers = {
    "tab-subscriptions": loadSubscriptions,
    "tab-notifications": loadNotifications
  };

  const activate = index => {
    tabs.forEach((tab, i) => {
      tab.classList.toggle("is-active", i === index);
      tab.setAttribute("aria-selected", String(i === index));
    });
    panels.forEach((panel, i) => {
      panel.classList.toggle("is-active", i === index);
    });
    refreshers[tabs[index]?.id]?.();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activate(index));
    tab.addEventListener("keydown", event => {
      let next = -1;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next === -1) return;
      event.preventDefault();
      tabs[next].focus();
      activate(next);
    });
  });
}

/* ---- Helpers ---- */

// A fresh, unauthenticated <dialog> confirmation. Mirrors the inline dialog pattern used
// elsewhere (createPageController) instead of the native confirm(). Built entirely from
// DOM nodes + textContent — never innerHTML — because `message` embeds user-chosen values
// (usernames, codes) and must not be parsed as markup.
function dialogConfirm({ title, message }) {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "department-dialog";
    dialog.setAttribute("aria-labelledby", "admin-dialog-title");
    dialog.setAttribute("aria-describedby", "admin-dialog-copy");

    const form = document.createElement("form");
    form.method = "dialog";

    const heading = document.createElement("h2");
    heading.id = "admin-dialog-title";
    heading.textContent = title;

    const copy = document.createElement("p");
    copy.id = "admin-dialog-copy";
    copy.textContent = message;

    const actions = document.createElement("div");
    actions.className = "dialog-actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "submit";
    cancelButton.value = "cancel";
    cancelButton.textContent = "Cancel";

    const confirmButton = document.createElement("button");
    confirmButton.type = "submit";
    confirmButton.value = "confirm";
    confirmButton.className = "btn btn-primary admin-dialog-confirm";
    confirmButton.textContent = "Confirm";

    actions.append(cancelButton, confirmButton);
    form.append(heading, copy, actions);
    dialog.append(form);

    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    }, { once: true });

    document.body.append(dialog);
    dialog.showModal();
    cancelButton.focus();
  });
}

function populateEmployeeSelect(employees) {
  const select = els.codeEmployeeSelect;
  if (!select) {
    return;
  }

  const current = select.value;
  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.disabled = true;
  placeholder.textContent = "Employee";
  select.append(placeholder);

  const sorted = [...employees].sort((a, b) => String(a.ID).localeCompare(String(b.ID)));
  for (const employee of sorted) {
    const option = document.createElement("option");
    option.value = employee.ID;
    option.textContent = `${employee.FullName} (${employee.ID})`;
    select.append(option);
  }

  if (current && [...select.options].some(o => o.value === current)) {
    select.value = current;
  }
}

// userId -> display name (FullName when the account has an employee, else the userId).
function buildAccountNameMap() {
  const map = new Map();
  try {
    const controller = new UserAccountController();
    controller.load();
    for (const account of controller.getAll()) {
      map.set(String(account.userId), account.employee?.FullName || account.userId);
    }
  } catch {
    // No accounts yet — names fall back to raw userIds.
  }
  return map;
}

function buildEmployeeMap() {
  const map = new Map();
  let employees = [];
  try {
    const controller = new EmployeeController();
    controller.load();
    employees = controller.getAll();
  } catch {
    employees = [];
  }
  for (const employee of employees) {
    map.set(String(employee.ID), employee);
  }
  return map;
}

function employeeIdsWithAccounts() {
  const ids = new Set();
  try {
    const controller = new UserAccountController();
    controller.load();
    const accounts = controller.getAll();
    for (const account of accounts) {
      if (account.employee?.ID) {
        ids.add(String(account.employee.ID));
      }
    }
  } catch {
    // No accounts yet — nothing linked.
  }
  return ids;
}

function setStatus(element, message, isError = false) {
  if (!element) {
    return;
  }

  element.textContent = message;
  element.classList.toggle("is-error", !!isError);
  element.classList.toggle("is-success", !!message && !isError);
}

let adminMessageTimer;
function adminMessage(message, isError = false) {
  const element = els.adminMessage;
  if (!element) {
    return;
  }

  clearTimeout(adminMessageTimer);
  element.textContent = message;
  element.classList.toggle("is-error", !!isError);
  element.hidden = false;

  adminMessageTimer = setTimeout(() => {
    element.hidden = true;
  }, 4000);
}

function setText(element, value) {
  if (element) {
    element.textContent = value;
  }
}

function initials(name) {
  return String(name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join("");
}

init();
