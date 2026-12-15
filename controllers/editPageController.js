/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       editPageController.js
    description: Controller for editing drafts and performing NCR stage actions.
*/

import { DraftController, DRAFT_KIND } from './draftController.js';
import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from './ncrController.js';
import { UserAccountController } from './userAccountController.js';
import { EmployeeController } from './employeeController.js';
import { CompletedNcrController } from './completedNcrController.js';
import { NCR } from '../models/NCR.js';
import { Disposition } from '../models/Disposition.js';
import { PurchasingDecision } from '../models/PurchasingDecision.js';
import { Department, getDepartmentLabel, isWorkflowDepartment } from '../models/Department.js';
import {
    NCRStage,
    NCRWorkflow,
    getNextAction,
    getStageLabel,
    getSubmitButtonLabel,
    getVisibleSections,
    validateStageRequirements
} from '../models/NCRStage.js';
import { hasStoredRecords } from '../utils/ncrUtils.js';
import { showConfirm, showMessage } from '../utils/modalDialog.js';
import {
    FORM_FIELDS,
    applyConditionalVisibility,
    fillNcrForm,
    getStageUpdates,
    getTodayISO,
    populateDecisionSelect,
    populateDispositionSelect,
    populateProcessSelect,
    populateSupplierSelect,
    readNcrForm,
    reviewSummaryNode,
    setSelectBoolean,
    setValue
} from '../utils/ncrFormUtils.js';
import { initializeNotificationBell } from '../utils/notificationUi.js';
import { notifyNCRCreated, notifyNCRStageChanged, autoSubscribeCreator } from '../utils/notificationEvents.js';
import { AttachmentForm } from '../utils/attachmentForm.js';
import { UnsavedChangesGuard } from '../utils/unsavedChanges.js';
import {
    isDemoModeActive,
    ensureDemoBar,
    addDemoButton,
    prefillStageForm,
    prefillStageFormInvalid
} from '../utils/demoMode.js';

// Security check - verify user exists in UserAccount data
const user = sessionStorage.getItem('user');
let userAccount = null;

if (!user) {
    window.location.replace('./login.html');
}

const userAccountController = new UserAccountController();
try {
    userAccountController.load();
    userAccount = userAccountController.getByUsername(user);
    if (!userAccount) {
        sessionStorage.removeItem('user');
        window.location.replace('./login.html');
    }
} catch {
    sessionStorage.removeItem('user');
    window.location.replace('./login.html');
}

const actingEmployee = userAccount?.employee ?? null;
const isAdmin = userAccount?.isAdmin ?? false;
document.querySelectorAll('[data-nav="administration"]').forEach(link => {
    link.hidden = !isAdmin;
});
let workflowEmployee = actingEmployee;
let previewDepartment = Department.QUALITY;

if (userAccount?.isReadonly) {
    window.location.replace('./view.html');
}

// Page elements
const PREVIEW_STORAGE_KEY = 'previewDepartment';

const FORM_TAB_LABELS = Object.freeze({
    'quality-section': 'Quality',
    'additional-information-section': 'Additional info',
    'engineering-section': 'Engineering',
    'purchasing-operations-section': 'Purchasing / Ops',
    'verification-section': 'Verification',
    'closure-section': 'Closure'
});

const CREATE_RESTRICTED_MESSAGE =
    'Only Quality can submit a new NCR. A Quality representative can resume this draft to submit it.';
const PENDING_CLOSURE_ARCHIVE_MESSAGE =
    'Closure pending. Approve or reject the request before this NCR can be archived.';

const editForm = document.getElementById('edit-form');
const saveButton = document.getElementById('save');
const submitButton = document.getElementById('submit');
const formMessage = document.getElementById('form-message');
const previewWrap = document.getElementById('preview-wrap');
const previewSelect = document.getElementById('preview-department');
const departmentDialog = document.getElementById('department-dialog');
const departmentCopy = document.getElementById('department-dialog-copy');
const departmentChoice = document.getElementById('department-choice');
const userName = document.getElementById('current-user-name');
const userRole = document.getElementById('current-user-role');
const userAvatar = document.getElementById('current-user-avatar');
const topbarAvatar = document.getElementById('topbar-avatar');
const navActiveCount = document.getElementById('nav-active-count');
const navDraftCount = document.getElementById('nav-draft-count');
const formTabs = document.getElementById('edit-form-tabs');
const backButton = document.getElementById('form-back');
const continueButton = document.getElementById('form-continue');
const formCompleteCheckbox = document.getElementById('form-complete-checkbox');

// A follow-up cannot be booked in the past — mirror the stage-validation guard
// in the date picker itself (the validator rejects the same dates on submit).
const followUpDateInput = document.getElementById('follow-up-date');
if (followUpDateInput) {
    followUpDateInput.min = getTodayISO();
}

// Params (fetched from URL)
const urlParams = new URLSearchParams(window.location.search);
const draftId = urlParams.get('draftId');
const ncrNumber = urlParams.get('ncrNumber');

const draftController = new DraftController();
const completedNcrController = new CompletedNcrController();
let draft = null;
let ncr = null;
let ncrController = null;
let attachmentForm = null;
let unsavedChangesGuard = null;
let saveInProgress = false;
let mode = 'CREATE_DRAFT';
let stage = null;
let canSubmit = true;

editForm.addEventListener('change', () => {
    applyConditionalVisibility(editForm, readNcrForm(editForm));
});

formTabs?.addEventListener('click', handleFormTabClick);
formTabs?.addEventListener('keydown', handleFormTabKeydown);
backButton?.addEventListener('click', () => moveFormStep(-1));
continueButton?.addEventListener('click', () => moveFormStep(1));
editForm.addEventListener('invalid', handleInvalidField, true);

function initializeChrome() {
    previewDepartment = loadPreviewDepartment();
    workflowEmployee = actingEmployee
        ? { ...actingEmployee, department: previewDepartment }
        : null;

    updateChrome();
    updateNavCounts();

    previewSelect?.addEventListener('change', event => {
        if (isAdmin && isWorkflowDepartment(event.target.value)) {
            setPreviewDepartment(event.target.value);
        }
    });
}

function loadPreviewDepartment() {
    if (!isAdmin) {
        return actingEmployee?.department ?? '';
    }

    const saved = sessionStorage.getItem(PREVIEW_STORAGE_KEY);
    if (isWorkflowDepartment(saved)) {
        return saved;
    }

    sessionStorage.setItem(PREVIEW_STORAGE_KEY, Department.QUALITY);
    return Department.QUALITY;
}

function setPreviewDepartment(value) {
    previewDepartment = value;
    sessionStorage.setItem(PREVIEW_STORAGE_KEY, value);
    workflowEmployee = actingEmployee
        ? { ...actingEmployee, department: value }
        : null;

    if (previewSelect) {
        previewSelect.value = value;
    }

    refreshStagePermission();
}

function updateChrome() {
    const displayName = actingEmployee?.FullName || userAccount?.userId || '';
    const roleText = isAdmin
        ? userAccount?.roleLabel ?? ''
        : getDepartmentLabel(actingEmployee?.department);

    setText(userName, displayName);
    setText(userRole, roleText);
    setText(userAvatar, initials(displayName));
    setText(topbarAvatar, initials(displayName));

    const canCreate = NCR.canCreateNcr(userAccount);
    for (const link of document.querySelectorAll('a[data-nav="create"]')) {
        link.hidden = !canCreate;
    }

    if (previewWrap) {
        previewWrap.hidden = !isAdmin;
    }
    if (previewSelect) {
        previewSelect.value = previewDepartment;
    }
}

function updateNavCounts() {
    let ncrs = [];
    let drafts = [];

    try {
        if (hasStoredRecords(NCR_STORAGE_KEY)) {
            const controller = new NCRController();
            controller.load();
            ncrs = controller.getAll();
        }
    } catch {
        ncrs = [];
    }

    try {
        drafts = new DraftController().loadDrafts();
    } catch {
        drafts = [];
    }

    setText(navActiveCount, String(ncrs.filter(record => !record.IsClosed).length));
    setText(navDraftCount, String(drafts.length));
}

function stageActionBlockedByClosure() {
    return Boolean(ncr?.HasPendingClosureRequest &&
        ncr.NextAction?.nextStage === NCRStage.CLOSED);
}

function refreshStagePermission() {
    if (mode !== 'STAGE_ACTION' || !ncr?.NextAction) {
        return;
    }

    const permitted = ncr.canPerformNextAction(workflowEmployee);
    const pendingBlocksArchive = stageActionBlockedByClosure();
    canSubmit = (permitted || isAdmin) && !pendingBlocksArchive;
    setSubmitState(getSubmitButtonLabel(ncr.CurrentStage), canSubmit);

    if (pendingBlocksArchive) {
        setMessage(PENDING_CLOSURE_ARCHIVE_MESSAGE, true);
    } else if (!permitted && isAdmin) {
        const required = (ncr.NextAction.requiredDepartments ?? [])
            .map(getDepartmentLabel)
            .join(' or ');
        setMessage(`This action requires ${required}. You will be asked to switch preview when submitting.`);
    } else if (!permitted) {
        const required = (ncr.NextAction.requiredDepartments ?? [])
            .map(getDepartmentLabel)
            .join(' or ');
        setMessage(`You can save a draft, but only ${required} can submit this action.`);
    } else if (draft) {
        setMessage(`Resuming saved ${getStageLabel(stage)} draft.`);
    } else {
        setMessage('');
    }
}

function requestDepartment(requiredDepartments) {
    if (!departmentDialog || !departmentChoice || typeof departmentDialog.showModal !== 'function') {
        return Promise.resolve(null);
    }

    departmentChoice.replaceChildren();

    for (const department of requiredDepartments ?? []) {
        const option = document.createElement('option');
        option.value = department;
        option.textContent = getDepartmentLabel(department);
        departmentChoice.append(option);
    }

    if (departmentCopy) {
        const labels = (requiredDepartments ?? []).map(getDepartmentLabel).join(' or ');
        departmentCopy.textContent =
            `This action requires ${labels || 'another department'}. Choose a preview department to continue.`;
    }

    departmentDialog.returnValue = '';
    departmentDialog.showModal();

    return new Promise(resolve => {
        departmentDialog.addEventListener('close', () => {
            resolve(departmentDialog.returnValue === 'confirm' ? departmentChoice.value : null);
        }, { once: true });
    });
}

function buildAdminAction() {
    return {
        by: userAccount.userId,
        at: new Date().toISOString(),
        department: actingEmployee?.department ?? null,
        previewDepartment
    };
}

function initializePage() {
    if (draftId) {
        initializeFromDraft();
        return;
    }

    if (ncrNumber) {
        initializeFromNcr();
        return;
    }

    showError('No draft or NCR was selected.');
}

function initializeFromDraft() {
    try {
        draft = draftController.getById(draftId);
    } catch (error) {
        showError(`Unable to load drafts: ${error.message}`);
        return;
    }

    if (!draft) {
        showError('That draft could not be found.');
        return;
    }

    if (draft.kind === DRAFT_KIND.STAGE_ACTION) {
        const linkedDraft = ensureEmployeeLinked(draft);
        if (!linkedDraft) {
            return;
        }
        draft = linkedDraft;
        initializeStageAction(draft);
        return;
    }

    mode = 'CREATE_DRAFT';

    const linkedDraft = ensureEmployeeLinked(draft);
    if (!linkedDraft) {
        return;
    }
    draft = linkedDraft;

    populateSelects(draft);
    fillNcrForm(editForm, draft);
    setAutoFields(draft);
    renderMeta(draft);
    showCreateDraftSections();
    attachmentForm?.load(draft.attachments ?? []);
    const canCreate = NCR.canCreateNcr(userAccount);
    const continuation = draft.linkedFromNcrNumber
        ? ` Continuing from NCR ${draft.linkedFromNcrNumber}.`
        : '';
    setSubmitState('Submit NCR', canCreate);
    setMessage(canCreate
        ? `Editing draft ${draft.draftId}.${continuation}`
        : CREATE_RESTRICTED_MESSAGE);
}

function initializeFromNcr() {
    ncrController = new NCRController();

    try {
        ncrController.load();
        ncr = ncrController.getByNumber(ncrNumber);
    } catch (error) {
        showError(`Unable to load NCR data: ${error.message}`);
        return;
    }

    if (!ncr) {
        showError(`NCR ${ncrNumber} could not be found.`);
        return;
    }

    if (!ncr.NextAction) {
        showError(`NCR ${ncr.NCRNumber} is closed and has no next action.`);
        return;
    }

    // Re-check on this page; the URL is user-editable.
    const permitted = ncr.canPerformNextAction(workflowEmployee);
    canSubmit = (permitted || isAdmin) && !stageActionBlockedByClosure();

    // Resume an existing stage draft for this NCR/stage, if one exists.
    let stageDraft = null;
    try {
        stageDraft = draftController.findStageDraft(ncr.NCRNumber, ncr.CurrentStage);
    } catch (error) {
        showError(`Unable to load drafts: ${error.message}`);
        return;
    }

    if (stageDraft) {
        const linkedDraft = ensureEmployeeLinked(stageDraft);
        if (!linkedDraft) {
            return;
        }
        draft = linkedDraft;
    }

    initializeStageAction(draft);
}

function initializeStageAction(stageDraft = null) {
    if (!ncr) {
        ncrController = new NCRController();

        try {
            ncrController.load();
            ncr = ncrController.getByNumber(stageDraft?.ncrNumber);
        } catch (error) {
            showError(`Unable to load NCR data: ${error.message}`);
            return;
        }
    }

    if (!ncr) {
        showError(`NCR ${stageDraft?.ncrNumber ?? ncrNumber} could not be found. The draft may be stale.`);
        return;
    }

    if (!ncr.NextAction) {
        showError(`NCR ${ncr.NCRNumber} is closed and has no next action.`);
        return;
    }

    if (stageDraft && stageDraft.currentStage !== ncr.CurrentStage) {
        showError(`This draft was saved for ${getStageLabel(stageDraft.currentStage)}, but the NCR is now at ${getStageLabel(ncr.CurrentStage)}.`);
        return;
    }

    mode = 'STAGE_ACTION';
    stage = ncr.CurrentStage;
    const permitted = ncr.canPerformNextAction(workflowEmployee);
    const pendingBlocksArchive = stageActionBlockedByClosure();
    canSubmit = (permitted || isAdmin) && !pendingBlocksArchive;

    populateSelects(ncr);
    fillNcrForm(editForm, ncr);
    setAutoFields(ncr);
    renderMeta(ncr);
    showStageSections(stage);
    attachmentForm?.load(ncr.attachments ?? []);

    if (stageDraft) {
        overlayDraftValues(stageDraft);
        draft = stageDraft;
        setValue(
            'employees-display',
            resolveEmployeeNames(unionEmployeeIds(ncr.employees, stageDraft.employees))
        );
    }

    applyConditionalVisibility(editForm, readNcrForm(editForm));
    setSubmitState(getSubmitButtonLabel(ncr.CurrentStage), canSubmit);

    const messages = [];
    if (stageDraft) {
        messages.push(`Resuming saved ${getStageLabel(stage)} draft.`);
    }
    if (pendingBlocksArchive) {
        messages.push(PENDING_CLOSURE_ARCHIVE_MESSAGE);
    } else if (!permitted && isAdmin) {
        const required = (ncr.NextAction.requiredDepartments ?? [])
            .map(getDepartmentLabel)
            .join(' or ');
        messages.push(`This action requires ${required}. You will be asked to switch preview when submitting.`);
    } else if (!permitted) {
        const required = (ncr.NextAction.requiredDepartments ?? [])
            .map(getDepartmentLabel)
            .join(' or ');
        messages.push(`You can save a draft, but only ${required} can submit this action.`);
    }
    setMessage(messages.join(' '), pendingBlocksArchive);
}

function ensureEmployeeLinked(draftRecord) {
    if (!draftRecord) {
        return null;
    }

    if (!actingEmployee) {
        window.location.replace('./login.html');
        return null;
    }

    if (draftController.isEmployeeLinked(draftRecord, actingEmployee.ID)) {
        return draftRecord;
    }

    const shouldLink = confirm(
        `Resuming this draft will link ${actingEmployee.FullName} (${actingEmployee.department}) to it. Continue?`
    );

    if (!shouldLink) {
        // Stop initialization instead of continuing without the saved draft.
        window.location.replace('./view.html');
        return null;
    }

    const changes = { employees: [...(draftRecord.employees ?? []), actingEmployee.ID] };

    // A create draft's quality representative follows the employee who takes it over.
    if (draftRecord.kind === DRAFT_KIND.CREATE) {
        changes.qualityRepresentative = actingEmployee.FullName;
        changes.qualityDate = draftRecord.qualityDate ?? getTodayISO();
    }

    try {
        draft = draftController.update(draftRecord.draftId, changes);
        return draft;
    } catch (error) {
        showError(`Unable to link the draft: ${error.message}`);
        return null;
    }
}

function populateSelects(record) {
    populateProcessSelect('process', record?.process ?? '');
    populateSupplierSelect('supplier', record?.supplier ?? '');
    populateDispositionSelect('disposition', record?.disposition ?? '');
    populateDecisionSelect('decision', record?.decision ?? '');
}

function setAutoFields(record) {
    setValue('quality-representative', record?.qualityRepresentative || actingEmployee?.FullName || '');
    setValue('quality-date', record?.qualityDate || getTodayISO());

    const today = getTodayISO();

    setValue('engineer-name', record?.engineerName || (stage === NCRStage.IDENTIFIED && canSubmit ? actingEmployee?.FullName : ''));
    setValue('engineer-date', record?.engineerDate || (stage === NCRStage.IDENTIFIED && canSubmit ? today : ''));
    setValue('operation-name', record?.operationName || (stage === NCRStage.ENGINEERING_REVIEW && canSubmit ? actingEmployee?.FullName : ''));
    setValue('purchasing-date', record?.purchasingDate || (stage === NCRStage.ENGINEERING_REVIEW && canSubmit ? today : ''));
    setValue('inspector-name', record?.inspectorName || (stage === NCRStage.REWORK_EXECUTION && canSubmit ? actingEmployee?.FullName : ''));
    setValue('inspection-date', record?.inspectionDate || (stage === NCRStage.REWORK_EXECUTION && canSubmit ? today : ''));
    setValue('quality-dept', record?.qualityDept || (stage === NCRStage.VERIFICATION && canSubmit ? 'QUALITY' : ''));
    setValue('quality-dept-date', record?.qualityDeptDate || (stage === NCRStage.VERIFICATION && canSubmit ? today : ''));

    const closed = document.getElementById('ncr-closed');
    if (closed) {
        closed.textContent = record?.ncrClosed || record?.CurrentStage === NCRStage.CLOSED ? 'Yes' : 'No';
    }
}

function renderMeta(record) {
    const isDraft = !record.NCRNumber;

    setValue('ncr-number', record.NCRNumber ?? (record.draftId ? `Draft ${record.draftId}` : ''));
    setValue('employees-display', resolveEmployeeNames(record.employees));
    setValue('linked-from-ncr', record.linkedFromNcrNumber ?? '—');
    setValue('linked-ncr-numbers', record.linkedNcrNumbers?.length ? record.linkedNcrNumbers.join(', ') : '—');
    setValue('created-by', record.createdBy ?? '—');
    setValue('created-at', record.createdAt ? new Date(record.createdAt).toLocaleString() : '—');

    const currentStage = document.getElementById('current-stage');
    if (currentStage) {
        currentStage.textContent = getStageLabel(record.CurrentStage ?? record.currentStage ?? NCRStage.IDENTIFIED);
    }

    if (isDraft) {
        setValue('ncr-closed', 'No');
    }
}

let employeeCache = null;

function getEmployees() {
    if (employeeCache === null) {
        try {
            employeeCache = new EmployeeController().load();
        } catch {
            employeeCache = [];
        }
    }
    return employeeCache;
}

function resolveEmployeeNames(ids) {
    if (!Array.isArray(ids) || ids.length === 0) {
        return '—';
    }

    const employees = getEmployees();
    return ids.map(id => {
        const employee = employees.find(candidate => String(candidate.ID) === String(id));
        return employee?.FullName ?? `Employee #${id}`;
    }).join(', ');
}

function overlayDraftValues(record) {
    for (const field of FORM_FIELDS) {
        if (!(field.key in record)) {
            continue;
        }

        const element = document.getElementById(field.id);
        if (!element) {
            continue;
        }

        if (field.type === 'boolean') {
            setSelectBoolean(element, record[field.key]);
        } else {
            element.value = record[field.key] === null || record[field.key] === undefined
                ? ''
                : String(record[field.key]);
        }
    }
}

function showCreateDraftSections() {
    for (const section of editForm.querySelectorAll('.edit-section')) {
        const isEditable = section.id === 'quality-section' || section.id === 'additional-information-section';
        section.hidden = !isEditable;
        section.disabled = !isEditable;
    }

    renderFormTabs(
        new Set(['quality-section', 'additional-information-section']),
        'quality-section'
    );
}

function showStageSections(currentStage) {
    const action = getNextAction(currentStage);
    const actionSection = action?.actionSection ?? null;
    const visibleSections = new Set(getVisibleSections(currentStage));

    for (const section of editForm.querySelectorAll('.edit-section')) {
        const isVisible = visibleSections.has(section.id);
        section.hidden = !isVisible;
        section.disabled = !isVisible || section.id !== actionSection;
    }

    renderFormTabs(
        visibleSections,
        actionSection ?? [...visibleSections][0]
    );
}

function renderFormTabs(visibleSections, activeSection) {
    if (!formTabs) {
        return;
    }

    formTabs.replaceChildren();
    let stepNumber = 0;

    for (const step of editForm.querySelectorAll('.form-step')) {
        const section = step.querySelector('.edit-section');

        if (!section || !visibleSections.has(section.id)) {
            step.hidden = true;
            continue;
        }

        stepNumber += 1;

        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'form-step-button';
        button.id = `edit-tab-${section.id}`;
        button.dataset.section = section.id;
        button.setAttribute('aria-controls', step.id);

        const number = document.createElement('span');
        number.className = 'form-step-number';
        number.textContent = String(stepNumber);

        const copy = document.createElement('span');
        copy.className = 'form-step-copy';

        const label = document.createElement('span');
        label.className = 'form-step-label';
        label.textContent = FORM_TAB_LABELS[section.id]
            ?? section.querySelector('legend')?.textContent.trim()
            ?? section.id;

        const status = document.createElement('span');
        status.className = 'form-step-status';
        status.textContent = mode === 'CREATE_DRAFT'
            ? (section.id === activeSection ? 'Current' : 'Edit')
            : section.disabled ? 'Review' : 'Action needed';

        copy.append(label, status);
        button.append(number, copy);
        item.append(button);
        formTabs.append(item);
        step.setAttribute('aria-labelledby', button.id);
    }

    activateFormStep(activeSection);
}

function activateFormStep(sectionId) {
    if (!formTabs) {
        return;
    }

    const buttons = [...formTabs.querySelectorAll('.form-step-button')];

    for (const button of buttons) {
        const selected = button.dataset.section === sectionId;

        if (selected) {
            button.setAttribute('aria-current', 'step');
        } else {
            button.removeAttribute('aria-current');
        }

        if (mode === 'CREATE_DRAFT') {
            const status = button.querySelector('.form-step-status');
            if (status) {
                status.textContent = selected ? 'Current' : 'Edit';
            }
        }
    }

    for (const step of editForm.querySelectorAll('.form-step')) {
        step.hidden = step.dataset.section !== sectionId;
    }

    updateFormNavigation();

    const activeButton = buttons.find(button => button.dataset.section === sectionId);
    activeButton?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function moveFormStep(offset) {
    if (!formTabs) {
        return;
    }

    const buttons = [...formTabs.querySelectorAll('.form-step-button')];
    const index = buttons.findIndex(button => button.getAttribute('aria-current') === 'step');
    const next = buttons[index + offset];

    if (!next) {
        return;
    }

    activateFormStep(next.dataset.section);
    next.focus();
}

function updateFormNavigation() {
    if (!formTabs) {
        return;
    }

    const buttons = [...formTabs.querySelectorAll('.form-step-button')];
    const index = buttons.findIndex(button => button.getAttribute('aria-current') === 'step');

    if (backButton) {
        backButton.disabled = index <= 0;
    }

    if (continueButton) {
        const next = buttons[index + 1];
        continueButton.hidden = !next;
        if (next) {
            const label = next.querySelector('.form-step-label')?.textContent ?? 'next step';
            continueButton.textContent = `Continue to ${label}`;
        }
    }
}

function handleFormTabClick(event) {
    const tab = event.target.closest('.form-step-button');
    if (tab) {
        activateFormStep(tab.dataset.section);
    }
}

function handleFormTabKeydown(event) {
    const tabs = [...formTabs.querySelectorAll('.form-step-button')];
    const current = event.target.closest('.form-step-button');
    const index = tabs.indexOf(current);

    if (index === -1) {
        return;
    }

    let next = null;

    if (event.key === 'ArrowRight') {
        next = tabs[(index + 1) % tabs.length];
    } else if (event.key === 'ArrowLeft') {
        next = tabs[(index - 1 + tabs.length) % tabs.length];
    } else if (event.key === 'Home') {
        next = tabs[0];
    } else if (event.key === 'End') {
        next = tabs[tabs.length - 1];
    }

    if (!next) {
        return;
    }

    event.preventDefault();
    next.focus();
    activateFormStep(next.dataset.section);
}

function handleInvalidField(event) {
    const step = event.target.closest('.form-step');
    if (step) {
        activateFormStep(step.dataset.section);
    }
}

function updateSubmitEnabled() {
    submitButton.disabled = saveInProgress || !canSubmit || !formCompleteCheckbox?.checked;
}

function setSubmitState(label, allowed = true) {
    canSubmit = allowed;
    submitButton.textContent = label;
    updateSubmitEnabled();
}

function setMessage(message, isError = false) {
    if (formMessage) {
        formMessage.textContent = message;
        formMessage.classList.toggle('is-error', isError);
        formMessage.setAttribute('role', isError ? 'alert' : 'status');
    }
}

function showError(message) {
    setMessage('');
    editForm.replaceChildren();

    const errorMessage = document.createElement('p');
    errorMessage.className = 'load-error';
    errorMessage.textContent = message;
    editForm.append(errorMessage);

    submitButton.disabled = true;
    saveButton.disabled = true;
}

saveButton.addEventListener('click', () => saveDraftForNavigation());

formCompleteCheckbox?.addEventListener('change', updateSubmitEnabled);
updateSubmitEnabled();

submitButton.addEventListener('click', async event => {
    event.preventDefault();

    if (mode === 'CREATE_DRAFT') {
        await submitCreateDraft();
    } else {
        await submitStageAction();
    }
});

async function saveDraftForNavigation() {
    if (saveInProgress) {
        return false;
    }

    setSaveBusy(true);

    try {
        if (mode === 'CREATE_DRAFT') {
            await saveCreateDraft();
        } else {
            await saveStageDraft();
        }

        unsavedChangesGuard?.markClean();
        return true;
    } catch (error) {
        console.error('Error saving draft:', error);
        await showMessage({
            title: 'Draft save failed',
            message: `Error saving draft: ${error.message}`
        });
        return false;
    } finally {
        setSaveBusy(false);
    }
}

async function saveCreateDraft() {
    const values = readNcrForm(editForm);
    let prepared = null;

    try {
        prepared = await attachmentForm.prepareSave();

        const payload = {
            ...values,
            attachments: prepared.attachmentIds,
            kind: DRAFT_KIND.CREATE,
            currentStage: NCRStage.IDENTIFIED,
            createdBy: draft?.createdBy ?? userAccount.userId,
            creatorDepartment: draft?.creatorDepartment ?? actingEmployee.department,
            createdAt: draft?.createdAt ?? new Date().toISOString(),
            employees: draft?.employees ?? [actingEmployee.ID],
            ...(draft?.linkedFromNcrNumber ? { linkedFromNcrNumber: draft.linkedFromNcrNumber } : {})
        };

        draft = draft
            ? draftController.update(draft.draftId, payload)
            : draftController.create(payload);

        const transaction = prepared;
        prepared = null;
        await transaction.commit();

        setMessage(`Draft ${draft.draftId} saved.`);
        await showMessage({
            title: 'Draft saved',
            message: `Draft ${draft.draftId} saved. Resume it from View > Drafts.`
        });
    } catch (error) {
        await prepared?.rollback();
        throw error;
    }
}

async function saveStageDraft() {
    const values = readNcrForm(editForm);
    const updates = getStageUpdates(stage, values);

    if (draft && draft.kind === DRAFT_KIND.CREATE) {
        throw new Error('A creation draft cannot be saved as a stage draft.');
    }

    const employees = unionEmployeeIds(draft?.employees ?? [], ncr.employees, [actingEmployee.ID]);
    const payload = {
        kind: DRAFT_KIND.STAGE_ACTION,
        ncrNumber: ncr.NCRNumber,
        currentStage: stage,
        createdBy: userAccount.userId,
        creatorDepartment: actingEmployee.department,
        employees,
        ...updates
    };

    draft = draft
        ? draftController.update(draft.draftId, payload)
        : draftController.create(payload);

    setMessage(`Stage draft ${draft.draftId} saved.`);
    await showMessage({
        title: 'Draft saved',
        message: `Draft ${draft.draftId} saved. Resume it from View > Drafts.`
    });
}

async function submitCreateDraft() {
    if (!NCR.canCreateNcr(userAccount)) {
        setMessage(CREATE_RESTRICTED_MESSAGE, true);
        return;
    }

    if (saveInProgress || !editForm.reportValidity()) {
        return;
    }

    const values = readNcrForm(editForm);
    const errors = NCR.validateQualitySection(values);

    if (errors.length > 0) {
        setMessage(errors.join(' '), true);
        activateFormStep('quality-section');
        return;
    }

    if (!(await showConfirm({
        title: 'Submit NCR',
        message: 'Submit this NCR? This action cannot be undone.',
        content: reviewSummaryNode(editForm, FORM_FIELDS.map(field => field.key))
    }))) {
        return;
    }

    let prepared = null;
    setSaveBusy(true);

    try {
        prepared = await attachmentForm.prepareSave();

        const data = {
            ...values,
            attachments: prepared.attachmentIds,
            currentStage: NCRStage.IDENTIFIED,
            createdBy: draft?.createdBy ?? userAccount.userId,
            creatorDepartment: draft?.creatorDepartment ?? actingEmployee.department,
            createdAt: draft?.createdAt ?? new Date().toISOString(),
            employees: unionEmployeeIds(draft?.employees ?? [], [actingEmployee.ID]),
            qualityRepresentative: values.qualityRepresentative || actingEmployee.FullName,
            qualityDate: values.qualityDate || getTodayISO(),
            disposition: Disposition.DEFAULT,
            engineerNeeded: true,
            ...(draft?.linkedFromNcrNumber ? { linkedFromNcrNumber: draft.linkedFromNcrNumber } : {}),
            ...(isAdmin ? { adminAction: buildAdminAction() } : {})
        };

        const ncrControllerInstance = new NCRController();
        const created = ncrControllerInstance.create(data);

        let draftWarning = '';

        if (draft) {
            try {
                draftController.delete(draft.draftId);
            } catch (draftError) {
                console.error('Error deleting submitted draft:', draftError);
                draftWarning = ' The original draft could not be deleted.';
            }
        }

        const transaction = prepared;
        prepared = null;
        await transaction.commit();
        unsavedChangesGuard?.markClean();

        let notificationWarning = '';

        // Issue #85: auto-subscribe the creator before notifying, in its own
        // error path (the helper logs, never throws).
        autoSubscribeCreator(created);

        try {
            notifyNCRCreated(created);
        } catch (notificationError) {
            console.error('Error creating NCR notification:', notificationError);
            notificationWarning = ' The notification or email simulation could not be completed.';
        }

        await showMessage({
            title: 'NCR submitted',
            message: `NCR ${created.NCRNumber} submitted successfully.${draftWarning}${notificationWarning}`
        });
        window.location.replace('./view.html');
    } catch (error) {
        await prepared?.rollback();
        console.error('Error submitting draft:', error);
        await showMessage({
            title: 'Submission failed',
            message: `Error submitting draft: ${error.message}`
        });
    } finally {
        setSaveBusy(false);
    }
}

async function submitStageAction() {
    if (saveInProgress || !ncr?.NextAction) {
        return;
    }

    if (stageActionBlockedByClosure()) {
        setMessage(PENDING_CLOSURE_ARCHIVE_MESSAGE, true);
        return;
    }

    let employee = workflowEmployee;

    if (!ncr.canPerformNextAction(employee)) {
        if (!isAdmin) {
            await showMessage({
                title: 'Permission denied',
                message: 'You do not have permission to submit this action.'
            });
            return;
        }

        const department = await requestDepartment(ncr.NextAction.requiredDepartments);
        if (!department) {
            return;
        }

        setPreviewDepartment(department);
        employee = workflowEmployee;
    }

    if (!ncr.canPerformNextAction(employee)) {
        await showMessage({
            title: 'Permission denied',
            message: 'You do not have permission to submit this action.'
        });
        return;
    }

    if (!editForm.reportValidity()) {
        return;
    }

    const values = readNcrForm(editForm);
    const updates = getStageUpdates(stage, values);
    const errors = validateStageRequirements(stage, { ...ncr.toJSON(), ...updates }, getTodayISO());

    if (errors.length > 0) {
        setMessage(errors.join(' '), true);
        activateFormStep(ncr.NextAction.actionSection);
        return;
    }

    if (!(await showConfirm({
        title: `Proceed with ${getSubmitButtonLabel(ncr.CurrentStage)}?`,
        message: `${getSubmitButtonLabel(ncr.CurrentStage)} for NCR ${ncr.NCRNumber}?`,
        content: reviewSummaryNode(editForm, NCRWorkflow[stage].fields)
    }))) {
        return;
    }

    setSaveBusy(true);

    try {
        const result = ncrController.performNextAction(
            ncr.NCRNumber,
            { ...employee, ID: actingEmployee.ID, FullName: actingEmployee.FullName },
            updates,
            {
                actingUsername: userAccount.userId,
                expectedStage: stage,
                expectedVersion: ncr.version,
                ...(isAdmin ? { adminAction: buildAdminAction() } : {})
            }
        );

        if (draft && draft.kind === DRAFT_KIND.STAGE_ACTION) {
            draftController.delete(draft.draftId);
        }

        // Track completed stage work per user (ledger on save). Its own try so a
        // ledger failure can never fail an already-saved stage advance.
        try {
            completedNcrController.load();
            completedNcrController.recordCompletion(userAccount.userId, result.ncr.NCRNumber, stage);
        } catch (ledgerError) {
            console.error('Error recording completed NCR stage:', ledgerError);
        }

        unsavedChangesGuard?.markClean();
        let notificationWarning = '';

        // Issue #85: auto-subscribe the linked NCR's creator OUTSIDE the shared
        // notification try — if the parent stage notice fails below, the linked
        // NCR is already saved and its creator must still be subscribed.
        if (result.linkedNcr) {
            autoSubscribeCreator(result.linkedNcr);
        }

        try {
            notifyNCRStageChanged(result.ncr, { oldStage: stage });

            if (result.linkedNcr) {
                notifyNCRCreated(result.linkedNcr);
            }
        } catch (notificationError) {
            console.error('Error creating NCR notification:', notificationError);
            notificationWarning = ' Notifications or email simulation could not be completed.';
        }

        const linkedMessage = result.linkedNcr
            ? ` Linked NCR ${result.linkedNcr.NCRNumber} was created.`
            : '';

        await showMessage({
            title: 'NCR updated',
            message: `NCR ${result.ncr.NCRNumber} moved to ${getStageLabel(result.ncr.CurrentStage)}.${linkedMessage}${notificationWarning}`
        });
        // Issue #114: return to the overview with the acted-on NCR highlighted.
        window.location.replace(`./index.html?highlight=${encodeURIComponent(result.ncr.NCRNumber)}`);
    } catch (error) {
        console.error('Error submitting stage action:', error);
        await showMessage({
            title: 'Update failed',
            message: `Error updating NCR: ${error.message}`
        });
    } finally {
        setSaveBusy(false);
    }
}

function setSaveBusy(busy) {
    saveInProgress = busy;
    saveButton.disabled = busy;
    updateSubmitEnabled();
    editForm.inert = busy;
    editForm.setAttribute('aria-busy', String(busy));
}

function unionEmployeeIds(...lists) {
    const seen = new Set();
    const result = [];

    for (const list of lists) {
        for (const id of list) {
            if (id === null || id === undefined) {
                continue;
            }
            const key = String(id);
            if (!seen.has(key)) {
                seen.add(key);
                result.push(id);
            }
        }
    }

    return result;
}

function initials(name) {
    return String(name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0].toUpperCase())
        .join('');
}

function setText(element, value) {
    if (element) {
        element.textContent = value;
    }
}

// --- Demo mode (issue #94): per-stage prefills for the edit page ---

// Stage -> builder returning a rich record that flips the Yes/selection toggles
// so the conditional fields visibly expand. Later stages fill in here (the same
// pattern as IDENTIFIED); only implemented stages get a button.
const STAGE_PREFILLS = Object.freeze({
    [NCRStage.IDENTIFIED]: () => ({
        disposition: Disposition.REWORK,
        notifyCustomer: true,
        customerNotificationDetails: "Notify the customer of the rework plan within 2 business days.",
        nextStep: "Re-machine the mounting holes back within tolerance, then re-inspect against the SAP-1001 drawing.",
        updateDrawing: true,
        revisionNumber: "A3",
        updatedRevisionNum: "A4",
        revisionDate: getTodayISO()
    }),

    [NCRStage.ENGINEERING_REVIEW]: () => ({
        // Purchasing / Operations action for the identified stage. Returning to
        // the supplier for a machining failure also raises a CAR and needs a
        // follow-up, so both conditional groups expand to exercise those fields.
        decision: PurchasingDecision.RETURN_TO_SUPPLIER,
        carRaised: true,
        carNumber: "CAR-2026-0114",
        followUpRequired: true,
        followUpType: "Supplier corrective action and machining-process audit",
        followUpDate: getTodayISO(),
        operationsNotes: "Quarantine the remaining Steel Mounting Bracket stock (SAP-1001) pending the supplier corrective-action review. No release without QA sign-off."
    }),

    // Archive (final) stage: the only editable field is the free-text
    // closing-notes textarea (not required), so a valid prefill is enough.
    // No invalid button here because clearing a non-required field isn't
    // actually invalid.
    [NCRStage.VERIFICATION]: () => ({
        closingNotes: "Verified against the SAP-1001 drawing. Root cause confirmed and supplier corrective action closed. NCR archived."
    }),

    // Verify & Close: the only editable field is the required re-inspection
    // checkbox. "Yes" keeps the (read-only) "new linked NCR" conditional
    // collapsed, so the demo shows the clean pass-through-to-Verification flow.
    [NCRStage.REWORK_EXECUTION]: () => ({
        acceptable: true
    })
});

// Stages that support the "Fill With Invalid Data" button — i.e. stages whose
// action edits at least one required/numeric field that an invalid value could
// meaningfully break. Verification/close only edit a non-required free-text
// field, so they get the valid prefill button only.
const INVALID_CAPABLE_STAGES = Object.freeze([
    NCRStage.IDENTIFIED,
    NCRStage.ENGINEERING_REVIEW,
    NCRStage.REWORK_EXECUTION
]);

function registerDemoPrefill() {
    if (mode !== 'STAGE_ACTION' || !isDemoModeActive() || !stage) {
        return;
    }

    const build = STAGE_PREFILLS[stage];
    if (!build) {
        return;
    }

    const fieldKeys = Object.keys(build());
    const bar = ensureDemoBar();
    if (!bar) {
        return;
    }

    addDemoButton(bar, {
        label: 'Prefill This Stage',
        onClick: () => {
            prefillStageForm(editForm, build(), fieldKeys);
        }
    });

    // Second button: fill the same fields with invalid data (empty where
    // required, non-numeric numbers) so the demo can exercise the form's
    // validation / error state. Only shown for stages that edit a field an
    // invalid value can actually break.
    if (INVALID_CAPABLE_STAGES.includes(stage)) {
        addDemoButton(bar, {
            label: 'Fill With Invalid Data',
            onClick: () => {
                prefillStageFormInvalid(editForm, fieldKeys);
            }
        });
    }
}

// Run after all top-level declarations.
if (userAccount && !userAccount.isReadonly) {
    initializeNotificationBell({ userId: userAccount.userId });
    unsavedChangesGuard = new UnsavedChangesGuard({
        form: editForm,
        onSaveDraft: saveDraftForNavigation
    });
    attachmentForm = new AttachmentForm({
        input: document.getElementById('attachment-file-input'),
        button: document.getElementById('attachment-upload-button'),
        list: document.getElementById('attachment-list'),
        template: document.getElementById('attachment-item-template'),
        uploadedBy: userAccount.userId,
        onChange: () => unsavedChangesGuard?.markDirty()
    });
    initializeChrome();
    initializePage();
    registerDemoPrefill();
}
