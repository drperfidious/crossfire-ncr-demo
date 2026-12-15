/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       viewPageController.js
    description: Controller for the All NCRs page with tabs, filtering, sorting, pagination, and selection.
*/

import { hasStoredRecords } from "../utils/ncrUtils.js";
import { isOverdue } from "../utils/statsHelper.js";
import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from "./ncrController.js";
import { DraftController, DRAFT_KIND } from "./draftController.js";
import { deleteAttachmentsIfUnreferenced } from "../utils/attachmentCleanup.js";
import { EmployeeController, DEFAULT_STORAGE_KEY as EMPLOYEE_STORAGE_KEY } from "./employeeController.js";
import { UserAccountController } from "./userAccountController.js";
import { Department, getDepartmentLabel, isWorkflowDepartment } from "../models/Department.js";
import { NCR } from "../models/NCR.js";
import { NCRStage, getStageLabel, canUserWorkOnDraft, getNextAction } from "../models/NCRStage.js";
import { getSupplierName } from "../models/Supplier.js";
import {
  filterRecords,
  getPrimaryOwnerName,
  getRecordStage,
  hasPendingClosureRequest,
  isDraftRecord,
  isInDepartmentQueue,
  selectRecords
} from "../utils/sortAndFilter.js";
import {
  createChevron,
  createClosurePill,
  createClosureSummary,
  createNumberCell,
  createOwnerCell,
   createStagePillForRecord,
   createStageStatusCell,
  createStackedCell,
  getStageTone,
  populateTable
} from "../utils/tableUtils.js";
import { openPrintView } from "../utils/printUtils.js";
import { createLinkedNcrAction } from "../utils/linkedNcrDialog.js";
import { createAttachmentAction } from "../utils/attachmentViewer.js";
import { createWatchAction } from "../utils/subscriptionUi.js";
import { initializeNotificationBell, refreshNotificationBell } from "../utils/notificationUi.js";
import {
  approveClosureAction,
  closeDirectlyAction,
  rejectClosureAction,
  requestClosureAction
} from "../utils/closureRequestDialog.js";

const PREVIEW_STORAGE_KEY = "previewDepartment";
const DEFAULT_PREVIEW_DEPARTMENT = Department.QUALITY;

let userAccount = null;
let realEmployee = null;
let workflowEmployee = null;
let previewDepartment = DEFAULT_PREVIEW_DEPARTMENT;
let isAdmin = false;
let isReadonly = false;
let ncrs = [];
let drafts = [];
let employeeNames = new Map();

const params = new URLSearchParams(window.location.search);
const requestedTab = params.get("tab");
const initialTab = requestedTab === "drafts" || requestedTab === "closure"
  ? requestedTab
  : "active";
const initialSelected = params.get("ncrNumber");

const state = {
  tab: initialTab,
  stage: "all",
  overdueOnly: initialTab === "active" && params.get("filter") === "overdue",
  search: "",
  sort: initialTab === "drafts"
    ? { key: "date", direction: "desc" }
    : { key: "number", direction: "desc" },
  page: 1,
  selected: initialSelected ? String(initialSelected) : null
};

const elements = {
  pageTitle: document.querySelector(".page-title"),
  pageSubtitle: document.getElementById("page-subtitle"),
  breadcrumb: document.querySelector(".breadcrumb strong"),
  newNcrLink: document.getElementById("newNcrLink"),
  loadError: document.getElementById("load-error"),
  overdueBanner: document.getElementById("overdue-banner"),
  overdueCopy: document.getElementById("overdue-copy"),
  allClear: document.getElementById("all-clear"),
  reviewOverdue: document.getElementById("review-overdue"),
  activeTab: document.getElementById("active-tab"),
  draftsTab: document.getElementById("drafts-tab"),
  closureTab: document.getElementById("closure-tab"),
  activeCount: document.getElementById("active-count"),
  draftCount: document.getElementById("draft-count"),
  closureCount: document.getElementById("closure-count"),
  overdueChip: document.getElementById("overdue-chip"),
  overdueChipCount: document.getElementById("overdue-chip-count"),
  search: document.getElementById("search"),
  sortSelect: document.getElementById("sort-select"),
  filterChips: document.getElementById("filter-chips"),
  filterSummary: document.getElementById("filter-summary"),
  tableBody: document.getElementById("queue-body"),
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
  navDraftCount: document.getElementById("nav-draft-count"),
  departmentDialog: document.getElementById("department-dialog"),
  departmentCopy: document.getElementById("department-dialog-copy"),
  departmentChoice: document.getElementById("department-choice")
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
  isReadonly = account.isReadonly;
  previewDepartment = loadPreviewDepartment();
  initializeNotificationBell({ userId: account.userId });

  if (initialSelected) {
    state.search = initialSelected;
    if (elements.search) {
      elements.search.value = initialSelected;
    }
  }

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

function updateWorkflowEmployee() {
  workflowEmployee = realEmployee
    ? { ...realEmployee, department: previewDepartment }
    : null;
}

function loadData() {
  try {
    ncrs = hasStoredRecords(NCR_STORAGE_KEY)
      ? (new NCRController().load() ?? [])
      : [];
  } catch (error) {
    console.error("Error loading NCR data:", error);
    showLoadError("Unable to load NCR data.");
    ncrs = [];
  }

  try {
    drafts = new DraftController().loadDrafts().map(draft => {
      const linkedNcr = draft.ncrNumber
        ? ncrs.find(record => String(record.NCRNumber) === String(draft.ncrNumber))
        : null;
      return linkedNcr ? { ...linkedNcr.toJSON(), ...draft } : draft;
    });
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

  updateWorkflowEmployee();
  userAccount?.refreshRelations({ drafts, ncrs });
}

function showLoadError(message) {
  if (elements.loadError) {
    elements.loadError.textContent = message;
    elements.loadError.hidden = false;
  }
}

function renderAll() {
  updateChrome();
  renderBanner();
  renderList();
  renderSelection();
  syncControls();
  syncUrl();
}

function updateChrome() {
  const displayName = realEmployee?.FullName || userAccount.userId;
  const roleText = (isAdmin || userAccount.isReadonly)
    ? userAccount.roleLabel
    : getDepartmentLabel(realEmployee?.department);
  const activeCount = ncrs.filter(record => !record.IsClosed).length;
  const isDrafts = state.tab === "drafts";
  const isClosure = state.tab === "closure";

  setText(elements.userName, displayName);
  setText(elements.userRole, roleText);
  setText(elements.userAvatar, initials(displayName));
  setText(elements.topbarAvatar, initials(displayName));
  setText(elements.navActiveCount, String(activeCount));
  setText(elements.navDraftCount, String(drafts.length));
  setText(elements.activeCount, String(activeCount));
  setText(elements.draftCount, String(drafts.length));
  setText(elements.closureCount, String(ncrs.filter(record => !record.IsClosed && hasPendingClosureRequest(record)).length));

  if (elements.pageTitle) {
    elements.pageTitle.textContent = isDrafts
      ? "Drafts"
      : isClosure
        ? "Closure requests"
        : "All NCRs";
  }
  if (elements.pageSubtitle) {
    elements.pageSubtitle.textContent = isDrafts
      ? "Saved NCR work you can resume."
      : isClosure
        ? "NCRs waiting for Quality/Admin closure review."
        : "Every active NCR, across all stages.";
  }
  if (elements.breadcrumb) {
    elements.breadcrumb.textContent = isDrafts
      ? "Drafts"
      : isClosure
        ? "Closure requests"
        : "All NCRs";
  }
  const canCreate = NCR.canCreateNcr(userAccount);
  if (elements.newNcrLink) {
    elements.newNcrLink.hidden = !canCreate;
  }
  for (const link of document.querySelectorAll('a[data-nav="create"]')) {
    link.hidden = !canCreate;
  }

  const allNav = document.querySelector('a[data-nav="all"]');
  const draftsNav = document.querySelector('a[data-nav="drafts"]');

  if (allNav) {
    if (isDrafts) {
      allNav.removeAttribute("aria-current");
    } else {
      allNav.setAttribute("aria-current", "page");
    }
  }

  if (draftsNav) {
    if (isDrafts) {
      draftsNav.setAttribute("aria-current", "page");
    } else {
      draftsNav.removeAttribute("aria-current");
    }
  }

  if (elements.previewWrap) {
    elements.previewWrap.hidden = !isAdmin;
  }
  if (elements.previewSelect) {
    elements.previewSelect.value = previewDepartment;
  }
}

function renderBanner() {
  if (!elements.overdueBanner || !elements.allClear || !elements.reviewOverdue) {
    return;
  }

  if (state.tab === "drafts" || state.tab === "closure" || !previewDepartment) {
    elements.overdueBanner.hidden = true;
    elements.allClear.hidden = true;
    elements.reviewOverdue.hidden = true;
    return;
  }

  const departmentLabel = getDepartmentLabel(previewDepartment);
  const count = ncrs.filter(record =>
    isInDepartmentQueue(record, previewDepartment) && isOverdue(record)
  ).length;

  elements.overdueBanner.hidden = count === 0;
  elements.allClear.hidden = count !== 0;
  elements.reviewOverdue.hidden = count === 0;
  elements.allClear.textContent = `No overdue items in the ${departmentLabel} queue.`;

  if (count > 0) {
    elements.overdueCopy.textContent =
      `${count} NCR${count === 1 ? "" : "s"} in the ${departmentLabel} queue ${count === 1 ? "is" : "are"} overdue.`;
  }
}

function renderList() {
  if (!elements.tableBody) {
    return;
  }

  const result = selectRecords(
    [...ncrs, ...drafts],
    {
      tab: state.tab,
      myQueue: false,
      department: previewDepartment,
      stage: state.stage,
      overdueOnly: state.overdueOnly,
      search: state.search,
      sort: state.sort,
      page: state.page
    },
    employeeNames
  );

  state.page = result.page;

  populateTable(elements.tableBody, result.items, buildColumns(), {
    emptyMessage: state.tab === "drafts"
      ? "No drafts match this view."
      : state.tab === "closure"
        ? "No pending closure requests match this view."
        : "No NCRs match this view."
  });

  if (state.selected && !result.items.some(record => getRecordKey(record) === state.selected)) {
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
      render: record => createNumberCell(getNumberPrimary(record), getNumberSecondary(record))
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
      render: record => createStageStatusCell(record, getRecordStage(record))
    },
    {
      className: "col-due",
      render: record => createDateCell(record)
    },
    {
      className: "col-owner",
      render: record => createOwnerCell(getPrimaryOwnerName(record, employeeNames))
    },
    {
      className: "col-chevron",
      render: () => createChevron()
    }
  ];
}

function createDateCell(record) {
  const wrapper = document.createElement("span");
  const draft = isDraftRecord(record);
  const value = draft ? record.savedAt : record.dueDate || record.qualityDate;
  const primary = document.createElement("span");
  const secondary = document.createElement("small");

  if (!draft && isOverdue(record)) {
    wrapper.className = "due-overdue";
  }

  primary.textContent = formatDate(value) || "—";
  secondary.textContent = draft ? "Saved" : record.dueDate ? "Due" : "Created";
  wrapper.append(primary, secondary);
  return wrapper;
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

  const stageLabel = state.stage === "all" ? "" : getStageLabel(state.stage);
  const noun = state.tab === "drafts" ? "draft" : "NCR";
  const plural = total === 1 ? noun : `${noun}s`;
  let summary;

  if (state.tab === "closure") {
    const requestNoun = total === 1 ? "request" : "requests";
    summary = state.stage === "all"
      ? `Pending closure ${requestNoun} · ${total}`
      : `Closure requests · ${stageLabel} · ${total}`;
  } else if (state.tab === "drafts") {
    summary = state.stage === "all"
      ? `All drafts · ${total}`
      : `Current stage: ${stageLabel} · ${total} ${plural}`;
  } else if (state.overdueOnly) {
    summary = state.stage === "all"
      ? `Overdue NCRs · ${total}`
      : `Current stage: ${stageLabel} · ${total} overdue ${plural}`;
  } else if (state.stage !== "all") {
    summary = `Current stage: ${stageLabel} · ${total} ${plural}`;
  } else {
    summary = `All active NCRs · ${total}`;
  }

  if (state.search.trim()) {
    summary += ` matching “${state.search.trim()}”`;
  }

  elements.filterSummary.textContent = summary;
}

function syncControls() {
  if (elements.activeTab) {
    elements.activeTab.setAttribute("aria-selected", String(state.tab === "active"));
    elements.activeTab.tabIndex = state.tab === "active" ? 0 : -1;
  }

  if (elements.draftsTab) {
    elements.draftsTab.setAttribute("aria-selected", String(state.tab === "drafts"));
    elements.draftsTab.tabIndex = state.tab === "drafts" ? 0 : -1;
  }

  if (elements.closureTab) {
    elements.closureTab.setAttribute("aria-selected", String(state.tab === "closure"));
    elements.closureTab.tabIndex = state.tab === "closure" ? 0 : -1;
  }

  if (elements.search) {
    elements.search.placeholder = state.tab === "drafts"
      ? "Search drafts, items, suppliers..."
      : state.tab === "closure"
        ? "Search closure requests, items, requesters..."
        : "Search NCRs, items, suppliers...";
  }

  if (elements.overdueChip) {
    elements.overdueChip.hidden = state.tab === "drafts" || state.tab === "closure";
    elements.overdueChip.setAttribute("aria-pressed", String(state.overdueOnly));
  }

  if (elements.overdueChipCount) {
    const scoped = filterRecords(
      [...ncrs, ...drafts],
      {
        tab: state.tab,
        myQueue: false,
        department: previewDepartment,
        stage: state.stage,
        overdueOnly: false,
        search: ""
      },
      employeeNames
    );
    setText(elements.overdueChipCount, String(scoped.filter(isOverdue).length));
  }

  if (elements.filterChips) {
    for (const chip of elements.filterChips.querySelectorAll("[data-filter]")) {
      chip.setAttribute("aria-pressed", String(chip.dataset.filter === state.stage));
    }
  }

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
      el("p", "", "Pick an NCR or draft from the queue to see its details and actions here.")
    );
    elements.selectionBody.append(empty);
    return;
  }

  const draft = isDraftRecord(record);
  const stage = getRecordStage(record);
  const tone = getStageTone(stage);
  const card = el("article", `record-card tone-${tone}`);
  card.setAttribute("aria-labelledby", "selected-record-title");
  const cardBody = el("div", "record-body");
  const header = el("header", "record-header");
  const top = el("div", "record-top");

  top.append(
    el("span", "record-number", getSelectionNumber(record)),
    createStagePillForRecord(record)
  );

  const closurePill = createClosurePill(record.closureRequest);
  if (closurePill) {
    top.append(closurePill);
  }

  if (record.adminAction) {
    top.append(el("span", "pill tone-blue", "Admin action"));
  }

  const title = el("h3", "record-item", record.itemDescription || "Untitled NCR");
  title.id = "selected-record-title";
  const defect = el("p", "record-defect", record.defectDescription || "No defect description recorded.");
  const context = el("p", "record-context");

  const contextItems = draft
    ? ["Draft", `Qty ${record.quantityDefective ?? "—"}`, formatDate(record.savedAt)]
    : [
        `Stage ${stageStep(stage)} of 4`,
        `Qty ${record.quantityDefective ?? "—"}`,
        `Opened ${formatDate(record.qualityDate)}`
      ];

  contextItems.filter(Boolean).forEach((item, index) => {
    if (index > 0) {
      context.append(el("span", "record-context-separator", "·"));
    }
    context.append(el("span", "", item));
  });

  header.append(top, title, defect, context);

  const meta = el("dl", "record-meta");
  appendMeta(meta, "Supplier", getSupplierName(record.supplier));
  appendMeta(
    meta,
    draft ? "Saved" : "Due",
    draft ? formatDate(record.savedAt) : formatDate(record.dueDate || record.qualityDate),
    !draft && isOverdue(record)
  );
  appendMeta(meta, "Process", record.process || "—");
  appendMeta(meta, "Owner", getPrimaryOwnerName(record, employeeNames) || "—");

  cardBody.append(header, meta);

  const closureSummary = createClosureSummary(record);
  if (closureSummary) {
    cardBody.append(closureSummary);
  }

  if (draft) {
    // Resume and delete are both gated by the same permission gate. Admins
    // bypass; otherwise only the department(s) authorized to act on this
    // draft's stage may act on it (see canUserWorkOnDraft). Everyone can still
    // see the draft itself.
    const canAct = (isAdmin && !isReadonly) || canUserWorkOnDraft(workflowEmployee, record);
    if (canAct) {
      const actions = el("div", "record-actions");
      const resume = el("button", "btn btn-primary");
      resume.type = "button";
      resume.dataset.action = "resume";
      resume.append(document.createTextNode("Resume report"), iconUse("i-arrow-right", "icon icon-sm"));
      actions.append(resume);
      cardBody.append(actions);
    } else {
      cardBody.append(el("p", "record-action-note", "Waiting on the authorized department to resume this draft."));
    }

    if (canAct) {
      const danger = el("div", "record-danger");
      const remove = el("button", "record-link record-link-danger");
      remove.type = "button";
      remove.dataset.action = "delete";
      remove.append(el("span", "", "Delete draft"), iconUse("i-trash"));
      danger.append(remove);
      cardBody.append(danger);
    }
  } else {
    const action = record.NextAction;
    const canAct = record.canPerformNextAction(workflowEmployee);
    const canAttempt = canAct || (isAdmin && !isReadonly);
    const pendingClosure = record.HasPendingClosureRequest === true;
    const canReviewClosure = record.canDecideClosure(userAccount);
    const canRequestClosure = record.canRequestClosure(userAccount);
    const canCloseDirectly = record.canCloseDirectly(userAccount);
    // Only the final Archive transition is blocked by the model while a
    // closure request is pending. Earlier stage actions remain available.
    const pendingBlocksAction = pendingClosure &&
      record.CurrentStage === NCRStage.VERIFICATION;

    if (action && canAttempt && !pendingBlocksAction) {
      const actions = el("div", "record-actions");
      const next = el("button", "btn btn-primary");
      next.type = "button";
      next.dataset.action = "next";
      next.append(document.createTextNode(action.label), iconUse("i-arrow-right", "icon icon-sm"));
      actions.append(next);
      cardBody.append(actions);
    } else if (action && !isReadonly && pendingBlocksAction && canReviewClosure) {
      cardBody.append(el("p", "record-action-note", "Closure pending. Approve or reject the request before closing this NCR."));
    } else if (action && !isReadonly && !pendingBlocksAction) {
      const required = (action.requiredDepartments ?? []).map(getDepartmentLabel).join(" or ");
      cardBody.append(el("p", "record-action-note", `Waiting on ${required || "another team"}.`));
    }

    if (canReviewClosure) {
      const actions = el("div", "record-actions record-actions-split");
      const approve = el("button", "btn btn-primary");
      approve.type = "button";
      approve.dataset.action = "approve-closure";
      approve.append(document.createTextNode("Approve closure"), iconUse("i-check", "icon icon-sm"));
      const reject = el("button", "record-link record-link-danger");
      reject.type = "button";
      reject.dataset.action = "reject-closure";
      reject.append(el("span", "", "Reject request"), iconUse("i-close"));
      actions.append(approve, reject);
      cardBody.append(actions);
    } else if (pendingClosure && !isReadonly) {
      cardBody.append(el("p", "record-action-note", "Closure pending review by Quality/Admin."));
    }

    const links = el("div", "record-links");
    const open = el("button", "record-link");
    open.type = "button";
    open.dataset.action = "open";
    open.append(el("span", "", "Open full record"), iconUse("i-chevron-right"));
    const print = el("button", "record-link");
    print.type = "button";
    print.dataset.action = "print";
    print.append(el("span", "", "Print / Save PDF"), iconUse("i-printer"));
    const linked = createLinkedNcrAction(record, ncrs);
    const attachments = createAttachmentAction(record);
    links.append(open, linked, attachments, print);

    if (canRequestClosure) {
      const request = el("button", "record-link");
      request.type = "button";
      request.dataset.action = "request-closure";
      request.append(
        el("span", "", record.closureRequest?.isRejected ? "Request closure again" : "Request closure"),
        iconUse("i-arrow-right")
      );
      links.append(request);
    }

    if (canCloseDirectly) {
      const close = el("button", "record-link record-link-danger");
      close.type = "button";
      close.dataset.action = "close-directly";
      close.append(el("span", "", "Close NCR"), iconUse("i-archive"));
      links.append(close);
    }

    // Issue #85: Watch/Unwatch for users not linked to this NCR. Hidden for
    // read-only sessions; the button updates itself in place (keeps keyboard focus).
    const watch = createWatchAction(record, {
      userAccount,
      isReadonly
    });
    if (watch) {
      links.append(watch);
    }

    cardBody.append(links);
  }

  card.append(cardBody);
  elements.selectionBody.append(card);
}

function getSelectionNumber(record) {
  if (isDraftRecord(record)) {
    return record.ncrNumber ? `NCR ${record.ncrNumber} · Draft` : `Draft ${record.draftId}`;
  }
  return record.NCRNumber;
}

function appendMeta(list, label, value, danger = false) {
  const group = el("div");
  group.append(
    el("dt", "", label),
    el("dd", danger ? "text-danger" : "", value || "—")
  );
  list.append(group);
}

function findSelectedRecord() {
  if (!state.selected) {
    return null;
  }

  const key = String(state.selected);
  return ncrs.find(record => String(record.NCRNumber) === key)
    ?? drafts.find(record => String(record.draftId) === key)
    ?? null;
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
  elements.activeTab?.addEventListener("click", () => setTab("active"));
  elements.draftsTab?.addEventListener("click", () => setTab("drafts"));
  elements.closureTab?.addEventListener("click", () => setTab("closure"));
  elements.activeTab?.addEventListener("keydown", handleTabKey);
  elements.draftsTab?.addEventListener("keydown", handleTabKey);
  elements.closureTab?.addEventListener("keydown", handleTabKey);

  elements.filterChips?.addEventListener("click", event => {
    const chip = event.target.closest("[data-filter]");
    if (chip) {
      setStage(chip.dataset.filter);
    }
  });

  elements.overdueChip?.addEventListener("click", () => {
    state.overdueOnly = !state.overdueOnly;
    resetListPosition();
    renderAll();
  });

  elements.search?.addEventListener("input", event => {
    state.search = event.target.value;
    resetListPosition();
    renderAll();
  });

  elements.sortSelect?.addEventListener("change", event => {
    const [key, direction] = event.target.value.split(":");
    state.sort = { key, direction };
    resetListPosition();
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
    if (!button) {
      return;
    }

    const record = findSelectedRecord();
    if (!record) {
      return;
    }

    if (button.dataset.action === "next") {
      navigateToAction(record);
    } else if (button.dataset.action === "request-closure") {
      handleClosureAction(record, () => requestClosureAction(record, userAccount));
    } else if (button.dataset.action === "approve-closure") {
      handleClosureAction(record, () => approveClosureAction(record, userAccount, ncrs));
    } else if (button.dataset.action === "reject-closure") {
      handleClosureAction(record, () => rejectClosureAction(record, userAccount));
    } else if (button.dataset.action === "close-directly") {
      handleClosureAction(record, () => closeDirectlyAction(record, userAccount));
    } else if (button.dataset.action === "open") {
      window.location.href = `inspect.html?ncrNumber=${encodeURIComponent(record.NCRNumber)}`;
    } else if (button.dataset.action === "print") {
      openPrintView(record.NCRNumber);
    } else if (button.dataset.action === "resume") {
      resumeDraft(record);
    } else if (button.dataset.action === "delete") {
      deleteDraft(record);
    }
  });

  elements.clearSelection?.addEventListener("click", () => {
    state.selected = null;
    markSelectedRow();
    renderSelection();
  });

  elements.previewSelect?.addEventListener("change", event => {
    setPreviewDepartment(event.target.value);
  });

  elements.reviewOverdue?.addEventListener("click", () => {
    state.overdueOnly = true;
    state.stage = "all";
    state.search = "";
    if (elements.search) {
      elements.search.value = "";
    }
    state.page = 1;
    state.selected = null;
    renderAll();
    document.getElementById("queue")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function handleTabKey(event) {
  const tabs = [elements.activeTab, elements.draftsTab, elements.closureTab].filter(Boolean);
  const index = tabs.indexOf(event.target);

  if (index === -1) {
    return;
  }

  let next = null;

  if (event.key === "ArrowRight") {
    next = tabs[(index + 1) % tabs.length];
  } else if (event.key === "ArrowLeft") {
    next = tabs[(index - 1 + tabs.length) % tabs.length];
  } else if (event.key === "Home") {
    next = tabs[0];
  } else if (event.key === "End") {
    next = tabs[tabs.length - 1];
  }

  if (!next) {
    return;
  }

  event.preventDefault();
  next.focus();
  next.click();
}

function setTab(tab) {
  state.tab = tab;
  state.stage = "all";
  state.overdueOnly = false;
  state.search = "";
  state.page = 1;
  state.selected = null;
  state.sort = tab === "drafts"
    ? { key: "date", direction: "desc" }
    : { key: "number", direction: "desc" };

  if (elements.search) {
    elements.search.value = "";
  }

  renderAll();
}

function setStage(stage) {
  state.stage = stage;
  resetListPosition();
  renderAll();
}

function resetListPosition() {
  state.page = 1;
  state.selected = null;
}

function setPage(page) {
  state.page = page;
  state.selected = null;
  renderAll();
}

function sortBy(key) {
  const direction = state.sort.key === key
    ? (state.sort.direction === "asc" ? "desc" : "asc")
    : (key === "number" || key === "date" ? "desc" : "asc");

  state.sort = { key, direction };
  resetListPosition();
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

function setPreviewDepartment(value) {
  if (!isAdmin || !isWorkflowDepartment(value)) {
    return;
  }

  previewDepartment = value;
  sessionStorage.setItem(PREVIEW_STORAGE_KEY, value);
  updateWorkflowEmployee();
  resetListPosition();
  renderAll();
}

function clearInitialDeepLinkSearch() {
  if (!initialSelected || state.search !== initialSelected) {
    return;
  }

  state.search = "";
  if (elements.search) {
    elements.search.value = "";
  }
}

async function handleClosureAction(record, action) {
  if (isReadonly) {
    return;
  }

  try {
    const result = await action();

    if (!result) {
      return;
    }

    loadData();
    clearInitialDeepLinkSearch();
    renderAll();
    refreshNotificationBell();
  } catch (error) {
    console.error(`Error updating closure request for ${record.NCRNumber}:`, error);
    alert(error.message || "Unable to update the closure request.");
  }
}

function navigateToAction(record) {
  if (!record?.NextAction || isReadonly) {
    return;
  }

  if (record.canPerformNextAction(workflowEmployee)) {
    window.location.href = `edit.html?ncrNumber=${encodeURIComponent(record.NCRNumber)}`;
    return;
  }

  if (!isAdmin) {
    return;
  }

  requestDepartment(record.NextAction.requiredDepartments).then(department => {
    if (!department) {
      return;
    }

    setPreviewDepartment(department);
    window.location.href = `edit.html?ncrNumber=${encodeURIComponent(record.NCRNumber)}`;
  });
}

function requestDepartment(requiredDepartments) {
  const dialog = elements.departmentDialog;
  const choice = elements.departmentChoice;

  if (!dialog || !choice || typeof dialog.showModal !== "function") {
    return Promise.resolve(null);
  }

  choice.replaceChildren();

  for (const department of requiredDepartments ?? []) {
    const option = document.createElement("option");
    option.value = department;
    option.textContent = getDepartmentLabel(department);
    choice.append(option);
  }

  if (elements.departmentCopy) {
    const labels = (requiredDepartments ?? []).map(getDepartmentLabel).join(" or ");
    elements.departmentCopy.textContent =
      `This action requires ${labels || "another department"}. Choose a preview department to continue.`;
  }

  dialog.showModal();

  return new Promise(resolve => {
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "confirm" ? choice.value : null);
    }, { once: true });
  });
}

function resumeDraft(record) {
  if (!isDraftRecord(record) || isReadonly) {
    return;
  }

  const navigateToEdit = () => {
    if (record.kind === DRAFT_KIND.STAGE_ACTION || record.ncrNumber) {
      window.location.href =
        `edit.html?ncrNumber=${encodeURIComponent(record.ncrNumber)}&draftId=${encodeURIComponent(record.draftId)}`;
    } else {
      window.location.href = `edit.html?draftId=${encodeURIComponent(record.draftId)}`;
    }
  };

  // Resume is authorized for the department(s) that can act on this draft's
  // stage (see canUserWorkOnDraft). An admin previewing a different department
  // is offered the "switch department" dialog instead of failing, matching
  // navigateToAction for the normal next-action button.
  if (canUserWorkOnDraft(workflowEmployee, record)) {
    navigateToEdit();
    return;
  }

  if (!isAdmin) {
    return;
  }

  const required = getNextAction(record.currentStage)?.requiredDepartments;
  requestDepartment(required).then(department => {
    if (!department) {
      return;
    }

    setPreviewDepartment(department);
    navigateToEdit();
  });
}

async function deleteDraft(record) {
  if (!isDraftRecord(record)) {
    return;
  }

  // Admins can delete any draft; other departments only delete drafts they're
  // authorized for (same gate as the resume action, see canUserWorkOnDraft).
  if (!(isAdmin && !isReadonly) && !canUserWorkOnDraft(workflowEmployee, record)) {
    return;
  }

  if (!confirm("Delete this draft permanently?")) {
    return;
  }

  const attachmentIds = record.kind === DRAFT_KIND.CREATE ? (record.attachments ?? []) : [];

  try {
    new DraftController().delete(record.draftId);

    if (attachmentIds.length > 0) {
      await deleteAttachmentsIfUnreferenced(attachmentIds);
    }

    loadData();
    state.selected = null;
    renderAll();
  } catch (error) {
    console.error("Error deleting draft:", error);
    alert("Unable to delete that draft.");
  }
}

function syncUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("tab");
  url.searchParams.delete("filter");

  if (state.tab === "drafts") {
    url.searchParams.set("tab", "drafts");
  } else if (state.tab === "closure") {
    url.searchParams.set("tab", "closure");
  } else if (state.overdueOnly) {
    url.searchParams.set("filter", "overdue");
  }

  if (state.selected) {
    url.searchParams.set("ncrNumber", state.selected);
  } else {
    url.searchParams.delete("ncrNumber");
  }

  window.history.replaceState(null, "", url);
}

function getRecordKey(record) {
  return String(record?.draftId ?? record?.NCRNumber ?? record?.ncrNumber ?? "");
}

function getNumberPrimary(record) {
  if (isDraftRecord(record)) {
    return record.ncrNumber ? `NCR ${record.ncrNumber}` : `Draft ${record.draftId}`;
  }
  return record.NCRNumber;
}

function getNumberSecondary(record) {
  if (isDraftRecord(record)) {
    return record.ncrNumber ? `Draft · NCR ${record.ncrNumber}` : "Draft";
  }
  return `Opened ${formatDate(record.qualityDate)}`;
}

function stageStep(stage) {
  const index = Object.values(NCRStage).indexOf(stage);
  return Math.min(Math.max(index + 1, 1), 4);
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
