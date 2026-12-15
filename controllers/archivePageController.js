/*
    author: Randy Duquette
    date: 2026-10-12
    title: archivePageController.js
    description: Controller for the archived NCRs page
*/

import { hasStoredRecords } from "../utils/ncrUtils.js";
import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from "./ncrController.js";
import { ArchiveController } from "./archiveController.js";
import { DraftController } from "./draftController.js";
import { EmployeeController, DEFAULT_STORAGE_KEY as EMPLOYEE_STORAGE_KEY } from "./employeeController.js";
import { UserAccountController } from "./userAccountController.js";
import { Department, getDepartmentLabel, isWorkflowDepartment } from "../models/Department.js";
import { NCR } from "../models/NCR.js";
import { getSupplierName } from "../models/Supplier.js";
import {
  getPrimaryOwnerName,
  getRecordStage,
  selectRecords
} from "../utils/sortAndFilter.js";
import {
  createChevron,
  createClosurePill,
  createClosureSummary,
  createNumberCell,
  createStagePill,
  createStackedCell,
  populateTable
} from "../utils/tableUtils.js";
import { openPrintView } from "../utils/printUtils.js";
import { createLinkedNcrAction } from "../utils/linkedNcrDialog.js";
import { createAttachmentAction } from "../utils/attachmentViewer.js";
import { initializeNotificationBell } from "../utils/notificationUi.js";

const PREVIEW_STORAGE_KEY = "previewDepartment";
const DEFAULT_PREVIEW_DEPARTMENT = Department.QUALITY;

let userAccount = null;
let realEmployee = null;
let previewDepartment = DEFAULT_PREVIEW_DEPARTMENT;
let isAdmin = false;
let archivedRecords = [];
let drafts = [];
let allNcrs = [];
let employeeNames = new Map();

const state = {
  search: "",
  sort: { key: "archived", direction: "desc" },
  page: 1,
  selected: null
};

const elements = {
  loadError: document.getElementById("load-error"),
  search: document.getElementById("search"),
  sortSelect: document.getElementById("sort-select"),
  filterSummary: document.getElementById("filter-summary"),
  tableBody: document.getElementById("archiveTableBody"),
  queueCount: document.getElementById("queue-count"),
  pageInfo: document.getElementById("pageInfo"),
  previousButton: document.getElementById("prevPageBtn"),
  nextButton: document.getElementById("nextPageBtn"),
  selectionBody: document.getElementById("selection-body"),
  clearSelection: document.getElementById("clear-selection"),
  previewWrap: document.getElementById("preview-wrap"),
  previewSelect: document.getElementById("preview-department"),
  userName: document.getElementById("current-user-name"),
  userRole: document.getElementById("current-user-role"),
  userAvatar: document.getElementById("current-user-avatar"),
  topbarAvatar: document.getElementById("topbar-avatar"),
  navActiveCount: document.getElementById("nav-active-count"),
  navDraftCount: document.getElementById("nav-draft-count")
};

initializePage();

function initializePage() {
  const account = loadUserAccount();
  if (!account) {
    return;
  }

  userAccount = account;
  realEmployee = account.employee;
  isAdmin = account.isAdmin;
  document.querySelectorAll('[data-nav="administration"]').forEach(link => {
    link.hidden = !isAdmin;
  });
  previewDepartment = loadPreviewDepartment();
  initializeNotificationBell({ userId: account.userId });

  loadData();
  bindEvents();
  renderAll();
}

function loadUserAccount() {
  const user = sessionStorage.getItem("user");

  if (!user) {
    window.location.replace("./login.html");
    return null;
  }

  try {
    const controller = new UserAccountController();
    controller.load();
    const account = controller.getByUsername(user);

    if (!account) {
      sessionStorage.removeItem("user");
      window.location.replace("./login.html");
      return null;
    }

    return account;
  } catch {
    sessionStorage.removeItem("user");
    window.location.replace("./login.html");
    return null;
  }
}

function loadPreviewDepartment() {
  if (!isAdmin) {
    return realEmployee?.department ?? "";
  }

  const saved = sessionStorage.getItem(PREVIEW_STORAGE_KEY);
  if (isWorkflowDepartment(saved)) {
    return saved;
  }

  sessionStorage.setItem(PREVIEW_STORAGE_KEY, DEFAULT_PREVIEW_DEPARTMENT);
  return DEFAULT_PREVIEW_DEPARTMENT;
}

function loadData() {
  const ncrController = new NCRController();

  try {
    if (hasStoredRecords(NCR_STORAGE_KEY)) {
      ncrController.load();
      allNcrs = ncrController.getAll();
      archivedRecords = new ArchiveController(ncrController).load();
    } else {
      allNcrs = [];
      archivedRecords = [];
    }
  } catch (error) {
    console.error("Error loading archived NCR data:", error);
    showLoadError("Unable to load archived NCRs.");
    allNcrs = [];
    archivedRecords = [];
  }

  try {
    drafts = new DraftController().loadDrafts();
  } catch (error) {
    console.error("Error loading draft data:", error);
    drafts = [];
  }

  try {
    const employees = hasStoredRecords(EMPLOYEE_STORAGE_KEY)
      ? new EmployeeController().load()
      : [];
    employeeNames = new Map(employees.map(employee => [String(employee.ID), employee.FullName]));
  } catch (error) {
    console.error("Error loading employee data:", error);
    employeeNames = new Map();
  }

  userAccount?.refreshRelations({ drafts, ncrs: allNcrs });
}

function showLoadError(message) {
  if (elements.loadError) {
    elements.loadError.textContent = message;
    elements.loadError.hidden = false;
  }
}

function renderAll() {
  updateChrome();
  renderList();
  renderSelection();
  syncControls();
}

function updateChrome() {
  const displayName = realEmployee?.FullName || userAccount.userId;
  const roleText = isAdmin
    ? userAccount.roleLabel
    : getDepartmentLabel(realEmployee?.department);

  setText(elements.userName, displayName);
  setText(elements.userRole, roleText);
  setText(elements.userAvatar, initials(displayName));
  setText(elements.topbarAvatar, initials(displayName));
  setText(elements.navActiveCount, String(allNcrs.filter(record => !record.IsClosed).length));
  setText(elements.navDraftCount, String(drafts.length));

  const canCreate = NCR.canCreateNcr(userAccount);
  for (const link of document.querySelectorAll('a[data-nav="create"]')) {
    link.hidden = !canCreate;
  }

  if (elements.previewWrap) {
    elements.previewWrap.hidden = !isAdmin;
  }
  if (elements.previewSelect) {
    elements.previewSelect.value = previewDepartment;
  }
}

function renderList() {
  if (!elements.tableBody) {
    return;
  }

  const result = selectRecords(
    archivedRecords,
    {
      tab: "archive",
      myQueue: false,
      department: previewDepartment,
      stage: "all",
      overdueOnly: false,
      search: state.search,
      sort: state.sort,
      page: state.page
    },
    employeeNames
  );

  state.page = result.page;

  populateTable(elements.tableBody, result.items, buildColumns(), {
    emptyMessage: "No archived NCRs available."
  });

  if (state.selected && !result.items.some(record => String(record.NCRNumber) === state.selected)) {
    state.selected = null;
  }

  markSelectedRow();
  updatePagination(result);
  renderFilterSummary(result.total);
}

function buildColumns() {
  return [
    {
      className: "col-ncr",
      render: record => {
        const wrapper = document.createElement("div");
        wrapper.append(createNumberCell(record.NCRNumber, `Opened ${formatDate(record.qualityDate)}`));
        const closurePill = createClosurePill(record.closureRequest);
        if (closurePill) {
          const stack = document.createElement("span");
          stack.className = "pill-stack";
          stack.append(closurePill);
          wrapper.append(stack);
        }
        return wrapper;
      }
    },
    {
      className: "col-item",
      render: record => createStackedCell(record.itemDescription ?? "", record.process ?? "")
    },
    {
      className: "col-supplier",
      render: record => getSupplierName(record.supplier)
    },
    {
      render: record => formatDate(record.qualityDate) || "—"
    },
    {
      render: record => formatDateTime(record.archivedAt) || "—"
    },
    {
      render: record => record.archivedBy || "—"
    },
    {
      className: "col-chevron",
      render: () => createChevron()
    }
  ];
}

function updatePagination(result) {
  setText(elements.queueCount, result.total === 0
    ? "Showing 0 of 0"
    : `Showing ${result.startIndex + 1}–${result.endIndex} of ${result.total}`);
  setText(elements.pageInfo, `Page ${result.page} of ${result.pageCount}`);

  if (elements.previousButton) {
    elements.previousButton.disabled = result.page <= 1;
  }
  if (elements.nextButton) {
    elements.nextButton.disabled = result.page >= result.pageCount || result.total === 0;
  }
}

function renderFilterSummary(total) {
  if (!elements.filterSummary) {
    return;
  }

  let summary = `All archived NCRs · ${total}`;
  if (state.search.trim()) {
    summary += ` matching “${state.search.trim()}”`;
  }
  elements.filterSummary.textContent = summary;
}

function syncControls() {
  if (elements.sortSelect) {
    const value = `${state.sort.key}:${state.sort.direction}`;
    if (elements.sortSelect.querySelector(`option[value="${value}"]`)) {
      elements.sortSelect.value = value;
    }
  }

  for (const header of document.querySelectorAll("th[aria-sort]")) {
    header.removeAttribute("aria-sort");
  }

  const activeSort = document.querySelector(`th .sort-button[data-sort="${state.sort.key}"]`)?.closest("th");
  if (activeSort) {
    activeSort.setAttribute("aria-sort", state.sort.direction === "asc" ? "ascending" : "descending");
  }
}

function renderSelection() {
  if (!elements.selectionBody) {
    return;
  }

  const record = findSelectedRecord();
  elements.selectionBody.replaceChildren();

  if (elements.clearSelection) {
    elements.clearSelection.hidden = !record;
  }

  if (!record) {
    const empty = el("div", "selection-empty");
    const icon = el("span", "empty-icon");
    icon.append(iconUse("i-inbox"));
    empty.append(
      icon,
      el("strong", "", "No record selected"),
      el("p", "", "Pick an archived NCR to see its details here.")
    );
    elements.selectionBody.append(empty);
    return;
  }

  const stage = getRecordStage(record);
  const card = el("article", "record-card tone-gray");
  card.setAttribute("aria-labelledby", "selected-record-title");
  const cardBody = el("div", "record-body");
  const header = el("header", "record-header");
  const top = el("div", "record-top");

  top.append(
    el("span", "record-number", record.NCRNumber),
    createStagePill(stage)
  );

  const closurePill = createClosurePill(record.closureRequest);
  if (closurePill) {
    top.append(closurePill);
  }

  const title = el("h3", "record-item", record.itemDescription || "Untitled NCR");
  title.id = "selected-record-title";
  const defect = el("p", "record-defect", record.defectDescription || "No defect description recorded.");
  const context = el("p", "record-context");

  [
    "Archived",
    `Qty ${record.quantityDefective ?? "—"}`,
    formatDateTime(record.archivedAt)
  ].filter(Boolean).forEach((item, index) => {
    if (index > 0) {
      context.append(el("span", "record-context-separator", "·"));
    }
    context.append(el("span", "", item));
  });

  header.append(top, title, defect, context);

  const meta = el("dl", "record-meta");
  appendMeta(meta, "Supplier", getSupplierName(record.supplier));
  appendMeta(meta, "Archived", formatDateTime(record.archivedAt));
  appendMeta(meta, "Archived by", record.archivedBy || "—");
  appendMeta(meta, "Owner", getPrimaryOwnerName(record, employeeNames) || "—");

  const closureSummary = createClosureSummary(record);
  if (closureSummary) {
    cardBody.append(closureSummary);
  }

  const links = el("div", "record-links");
  const open = el("button", "record-link");
  open.type = "button";
  open.dataset.action = "open";
  open.append(el("span", "", "View record"), iconUse("i-chevron-right"));
  const print = el("button", "record-link");
  print.type = "button";
  print.dataset.action = "print";
  print.append(el("span", "", "Print / Save PDF"), iconUse("i-printer"));
  const linked = createLinkedNcrAction(record, allNcrs);
  const attachments = createAttachmentAction(record);
  links.append(open, linked, attachments, print);

  if (NCR.canCreateNcr(userAccount)) {
    const continuation = el("button", "record-link");
    continuation.type = "button";
    continuation.dataset.action = "continue";
    continuation.append(el("span", "", "Start continuation"), iconUse("i-plus"));
    links.append(continuation);
  }

  cardBody.append(header, meta, links);
  card.append(cardBody);
  elements.selectionBody.append(card);
}

function appendMeta(list, label, value) {
  const group = el("div");
  group.append(
    el("dt", "", label),
    el("dd", "", value || "—")
  );
  list.append(group);
}

function findSelectedRecord() {
  if (!state.selected) {
    return null;
  }

  return archivedRecords.find(record => String(record.NCRNumber) === String(state.selected)) ?? null;
}

function markSelectedRow() {
  if (!elements.tableBody) {
    return;
  }

  for (const row of elements.tableBody.querySelectorAll("tr[data-record-key]")) {
    row.setAttribute("aria-selected", String(row.dataset.recordKey === state.selected));
  }
}

function bindEvents() {
  elements.search?.addEventListener("input", event => {
    state.search = event.target.value;
    state.page = 1;
    state.selected = null;
    renderAll();
  });

  elements.sortSelect?.addEventListener("change", event => {
    const [key, direction] = event.target.value.split(":");
    state.sort = { key, direction };
    state.page = 1;
    state.selected = null;
    renderAll();
  });

  for (const button of document.querySelectorAll(".sort-button[data-sort]")) {
    button.addEventListener("click", () => sortBy(button.dataset.sort));
  }

  elements.previousButton?.addEventListener("click", () => setPage(state.page - 1));
  elements.nextButton?.addEventListener("click", () => setPage(state.page + 1));

  elements.tableBody?.addEventListener("click", event => {
    const row = event.target.closest("tr[data-record-key]");
    if (row) {
      selectRecord(row.dataset.recordKey);
    }
  });

  elements.tableBody?.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    const row = event.target.closest("tr[data-record-key]");
    if (!row) {
      return;
    }

    event.preventDefault();
    selectRecord(row.dataset.recordKey);
  });

  elements.selectionBody?.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (button?.dataset.action === "open" && state.selected) {
      window.location.href = `inspect.html?ncrNumber=${encodeURIComponent(state.selected)}`;
    } else if (button?.dataset.action === "print" && state.selected) {
      openPrintView(state.selected);
    } else if (button?.dataset.action === "continue" && state.selected) {
      window.location.href = `create.html?linkedFromNcrNumber=${encodeURIComponent(state.selected)}`;
    }
  });

  elements.clearSelection?.addEventListener("click", () => {
    state.selected = null;
    markSelectedRow();
    renderSelection();
  });

  elements.previewSelect?.addEventListener("change", event => {
    if (isAdmin && isWorkflowDepartment(event.target.value)) {
      previewDepartment = event.target.value;
      sessionStorage.setItem(PREVIEW_STORAGE_KEY, previewDepartment);
      elements.previewSelect.value = previewDepartment;
    }
  });
}

function setPage(page) {
  state.page = page;
  state.selected = null;
  renderAll();
}

function sortBy(key) {
  const direction = state.sort.key === key
    ? (state.sort.direction === "asc" ? "desc" : "asc")
    : (key === "number" || key === "archived" || key === "quality" ? "desc" : "asc");

  state.sort = { key, direction };
  state.page = 1;
  state.selected = null;
  renderAll();
}

function selectRecord(key) {
  state.selected = String(key);
  markSelectedRow();
  renderSelection();

  // Selected record lives in the sidebar; open nav on any viewport when closed.
  if (!document.body.classList.contains("sidebar-open")) {
    document.getElementById("menu-button")?.click();
  }
}

function formatDate(value) {
  if (!value) {
    return "";
  }

  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T00:00:00`)
    : new Date(text);

  if (Number.isNaN(date.getTime())) {
    return text;
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function formatDateTime(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function initials(name) {
  return String(name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join("");
}

function setText(element, value) {
  if (element) {
    element.textContent = value;
  }
}

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== null) {
    node.textContent = text;
  }
  return node;
}

function iconUse(id, className = "icon") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");

  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `images/icons.svg#${id}`);
  svg.append(use);
  return svg;
}
