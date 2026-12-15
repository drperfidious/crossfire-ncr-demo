/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       createPageController.js
    description: Controller for creating new NCRs and saving drafts.
*/

import { DraftController, DRAFT_KIND } from './draftController.js';
import { NCRController } from './ncrController.js';
import { UserAccountController } from './userAccountController.js';
import { CompletedNcrController } from './completedNcrController.js';
import { NCR } from '../models/NCR.js';
import { Disposition } from '../models/Disposition.js';
import { NCRStage, getStageLabel } from '../models/NCRStage.js';
import { Department, getDepartmentLabel, isWorkflowDepartment } from '../models/Department.js';
import {
    FORM_FIELDS,
    getTodayISO,
    populateProcessSelect,
    populateSupplierSelect,
    readNcrForm,
    reviewSummaryNode,
    setValue
} from '../utils/ncrFormUtils.js';
import { initializeNotificationBell } from '../utils/notificationUi.js';
import { notifyNCRCreated, autoSubscribeCreator } from '../utils/notificationEvents.js';
import { AttachmentForm } from '../utils/attachmentForm.js';
import { UnsavedChangesGuard } from '../utils/unsavedChanges.js';
import { showConfirm, showMessage } from '../utils/modalDialog.js';
import {
    isDemoModeActive,
    ensureDemoBar,
    addDemoButton,
    prefillForm
} from '../utils/demoMode.js';

const PREVIEW_STORAGE_KEY = 'previewDepartment';
const DEFAULT_PREVIEW_DEPARTMENT = Department.QUALITY;

let userAccount = null;
let actingEmployee = null;
let isAdmin = false;
let previewDepartment = DEFAULT_PREVIEW_DEPARTMENT;

/* Elements */
const createForm = document.getElementById('create-form');
const saveButton = document.getElementById('save');
const submitButton = document.getElementById('submit');
const cancelButton = document.getElementById('cancel');
const formTabs = document.getElementById('create-form-tabs');
const formSteps = [...createForm.querySelectorAll('.form-step')];
const formMessage = document.getElementById('form-message');
const continuationNotice = document.getElementById('continuation-notice');
const backButton = document.getElementById('form-back');
const continueButton = document.getElementById('form-continue');
const previewWrap = document.getElementById('preview-wrap');
const previewSelect = document.getElementById('preview-department');
const userName = document.getElementById('current-user-name');
const userRole = document.getElementById('current-user-role');
const userAvatar = document.getElementById('current-user-avatar');
const topbarAvatar = document.getElementById('topbar-avatar');
const navActiveCount = document.getElementById('nav-active-count');
const navDraftCount = document.getElementById('nav-draft-count');
const formCompleteCheckbox = document.getElementById('form-complete-checkbox');

let attachmentForm = null;
let unsavedChangesGuard = null;
let saveInProgress = false;
let linkedFromNcrNumber = null;

const urlParams = new URLSearchParams(window.location.search);
const requestedLinkedFromNcrNumber = urlParams.get('linkedFromNcrNumber');

const account = loadUserAccount();
if (account) {
    initializeController(account);
}

function loadUserAccount() {
    const user = sessionStorage.getItem('user');

    if (!user) {
        window.location.replace('./login.html');
        return null;
    }

    try {
        const controller = new UserAccountController();
        controller.load();
        const loaded = controller.getByUsername(user);

        if (!loaded) {
            sessionStorage.removeItem('user');
            window.location.replace('./login.html');
            return null;
        }

        return loaded;
    } catch {
        sessionStorage.removeItem('user');
        window.location.replace('./login.html');
        return null;
    }
}

function initializeController(loadedAccount) {
    userAccount = loadedAccount;
    actingEmployee = userAccount.employee;
    isAdmin = userAccount.isAdmin;

    if (userAccount.isReadonly) {
        window.location.replace('./view.html');
        return;
    }

    if (!NCR.canCreateNcr(userAccount)) {
        window.location.replace('./view.html');
        return;
    }

    previewDepartment = loadPreviewDepartment();
    initializeNotificationBell({ userId: userAccount.userId });
    unsavedChangesGuard = new UnsavedChangesGuard({
        form: createForm,
        onSaveDraft: () => saveDraft({ confirmSave: false })
    });
    attachmentForm = new AttachmentForm({
        input: document.getElementById('attachment-file-input'),
        button: document.getElementById('attachment-upload-button'),
        list: document.getElementById('attachment-list'),
        template: document.getElementById('attachment-item-template'),
        uploadedBy: userAccount.userId,
        onChange: () => unsavedChangesGuard?.markDirty()
    });
    bindEvents();
    updateChrome();
    initializePage();
    registerDemoPrefill();
}

function loadPreviewDepartment() {
    if (!isAdmin) {
        return actingEmployee?.department ?? '';
    }

    const saved = sessionStorage.getItem(PREVIEW_STORAGE_KEY);
    if (isWorkflowDepartment(saved)) {
        return saved;
    }

    sessionStorage.setItem(PREVIEW_STORAGE_KEY, DEFAULT_PREVIEW_DEPARTMENT);
    return DEFAULT_PREVIEW_DEPARTMENT;
}

function updateChrome() {
    const displayName = actingEmployee?.FullName || userAccount.userId;
    const roleText = isAdmin
        ? userAccount.roleLabel
        : getDepartmentLabel(actingEmployee?.department);

    setText(userName, displayName);
    setText(userRole, roleText);
    setText(userAvatar, initials(displayName));
    setText(topbarAvatar, initials(displayName));

    if (previewWrap) {
        previewWrap.hidden = !isAdmin;
    }
    document.querySelectorAll('[data-nav="administration"]').forEach(link => {
        link.hidden = !isAdmin;
    });
    if (previewSelect) {
        previewSelect.value = previewDepartment;
    }
}

function bindEvents() {
    formTabs?.addEventListener('click', handleFormTabClick);
    formTabs?.addEventListener('keydown', handleFormTabKeydown);
    createForm.addEventListener('invalid', handleInvalidField, true);
    backButton?.addEventListener('click', () => moveFormStep(-1));
    continueButton?.addEventListener('click', () => moveFormStep(1));
    activateFormStep('quality-section');

    saveButton.addEventListener('click', () => saveDraft());
    formCompleteCheckbox?.addEventListener('change', updateSubmitEnabled);
    updateSubmitEnabled();

    submitButton.addEventListener('click', async event => {
        event.preventDefault();

        if (saveInProgress) {
            return;
        }

        if (!createForm.reportValidity()) {
            return;
        }

        const values = readNcrForm(createForm);
        const errors = NCR.validateQualitySection(values);

        if (errors.length > 0) {
            activateFormStep('quality-section');
            setMessage(errors.join(' '), true);
            return;
        }

        let skipSubmitConfirm = false;

        // Only warn when submitting from the Quality page. If the user is
        // already looking at the empty Additional Info page, they know it is empty.
        if (getActiveFormSection() === 'quality-section' &&
            shouldWarnAboutMissingAdditionalInfo(values)) {
            const choice = await showMissingAdditionalInfoWarning();

            if (choice === 'add-information') {
                activateFormStep('additional-information-section');
                document.getElementById('additional-information')?.focus();
                return;
            }

            if (choice !== 'submit-anyway') {
                activateFormStep('quality-section');
                document.getElementById('process')?.focus();
                return;
            }

            skipSubmitConfirm = true;
        }

        if (!skipSubmitConfirm &&
            !(await showConfirm({
                title: 'Submit NCR',
                message: 'Are you sure you want to submit this NCR? This action cannot be undone.',
                content: reviewSummaryNode(createForm, FORM_FIELDS.map(field => field.key))
            }))) {
            return;
        }

        let prepared = null;
        setSaveBusy(true);

        try {
            prepared = await attachmentForm.prepareSave();

            const ncr = new NCRController().create({
                ...buildNcrData(values),
                attachments: prepared.attachmentIds
            });

            const transaction = prepared;
            prepared = null;
            await transaction.commit();

            let notificationWarning = '';

            // Issue #85: auto-subscribe the creator before notifying, in its own
            // error path (the helper logs, never throws).
            autoSubscribeCreator(ncr);

            // Track the creator's completed work (ledger on save). kind "created"
            // keeps this distinct from the Engineering Review action also performed
            // at the IDENTIFIED stage. Its own try so a ledger failure can never
            // fail an already-created NCR.
            try {
                const completedNcrController = new CompletedNcrController();
                completedNcrController.load();
                completedNcrController.recordCompletion(userAccount.userId, ncr.NCRNumber, NCRStage.IDENTIFIED, 'created');
            } catch (ledgerError) {
                console.error('Error recording completed NCR:', ledgerError);
            }

            try {
                notifyNCRCreated(ncr);
            } catch (notificationError) {
                console.error('Error creating NCR notification:', notificationError);
                notificationWarning = ' The notification or email simulation could not be completed.';
            }

            unsavedChangesGuard?.markClean();
            await showMessage({
                title: 'NCR submitted',
                message: `NCR ${ncr.NCRNumber} submitted successfully.${notificationWarning}`
            });
            // Issue #114: return to the overview with the new NCR highlighted.
            window.location.replace(`./index.html?highlight=${encodeURIComponent(ncr.NCRNumber)}`);
        } catch (error) {
            await prepared?.rollback();
            console.error('Error submitting NCR:', error);
            await showMessage({
                title: 'Submission failed',
                message: `Error submitting NCR: ${error.message}`
            });
        } finally {
            setSaveBusy(false);
        }
    });

    cancelButton.addEventListener('click', async () => {
        if (await showConfirm({
            title: 'Cancel NCR',
            message: 'All unsaved changes will be lost.'
        })) {
            unsavedChangesGuard?.markClean();
            window.location.replace('./index.html');
        }
    });

    previewSelect?.addEventListener('change', event => {
        if (isAdmin && isWorkflowDepartment(event.target.value)) {
            previewDepartment = event.target.value;
            sessionStorage.setItem(PREVIEW_STORAGE_KEY, previewDepartment);
        }
    });
}

async function saveDraft({ confirmSave = true } = {}) {
    if (saveInProgress || !userAccount || !actingEmployee) {
        return false;
    }

    if (confirmSave &&
        !(await showConfirm({
            title: 'Save draft',
            message: 'Are you sure you want to save this NCR as a draft? This does not submit the NCR.'
        }))) {
        return false;
    }

    let prepared = null;
    setSaveBusy(true);

    try {
        const values = readNcrForm(createForm);
        prepared = await attachmentForm.prepareSave();

        const draft = new DraftController().create({
            ...values,
            attachments: prepared.attachmentIds,
            kind: DRAFT_KIND.CREATE,
            currentStage: NCRStage.IDENTIFIED,
            createdBy: userAccount.userId,
            creatorDepartment: actingEmployee.department,
            createdAt: new Date().toISOString(),
            employees: [actingEmployee.ID],
            ...(linkedFromNcrNumber ? { linkedFromNcrNumber } : {})
        });

        const transaction = prepared;
        prepared = null;
        await transaction.commit();
        unsavedChangesGuard?.markClean();

        await showMessage({
            title: 'Draft saved',
            message: `Draft ${draft.draftId} saved successfully.`
        });
        updateDraftCount();
        return true;
    } catch (error) {
        await prepared?.rollback();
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

function shouldWarnAboutMissingAdditionalInfo(values) {
    if (NCR.validateQualitySection(values).length > 0) {
        return false;
    }

    if (values.additionalInformation || values.defectAttachments) {
        return false;
    }

    return !document.querySelector('#attachment-list .attachment-item');
}

function showMissingAdditionalInfoWarning() {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'department-dialog unsaved-dialog';
        dialog.setAttribute('aria-labelledby', 'additional-info-warning-title');
        dialog.setAttribute('aria-describedby', 'additional-info-warning-copy');
        dialog.innerHTML = `
            <form method="dialog">
                <h2 id="additional-info-warning-title">Additional information is empty</h2>
                <p id="additional-info-warning-copy">You filled out the Quality section but have not added any attachments, file notes, or additional information. Submit this NCR without it?</p>
                <div class="dialog-content"></div>
                <div class="dialog-actions unsaved-dialog-actions">
                    <button type="submit" value="go-back">Go back</button>
                    <button type="submit" value="submit-anyway">Submit anyway</button>
                    <button type="submit" value="add-information" class="btn btn-primary">Add information</button>
                </div>
            </form>
        `;

        const summaryNode = reviewSummaryNode(createForm, FORM_FIELDS.map(field => field.key));
        if (summaryNode) {
            dialog.querySelector('.dialog-content').append(summaryNode);
        }

        dialog.addEventListener('close', () => {
            const choice = dialog.returnValue || 'go-back';
            dialog.remove();
            resolve(choice);
        }, { once: true });

        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector('[value="add-information"]')?.focus();
    });
}

function updateSubmitEnabled() {
    submitButton.disabled = saveInProgress || !formCompleteCheckbox?.checked;
}

function setSaveBusy(busy) {
    saveInProgress = busy;
    saveButton.disabled = busy;
    cancelButton.disabled = busy;
    updateSubmitEnabled();
    createForm.inert = busy;
    createForm.setAttribute('aria-busy', String(busy));
}

function getActiveFormSection() {
    return formSteps.find(step => !step.hidden)?.dataset.section ?? null;
}

function activateFormStep(sectionId) {
    if (!formTabs) {
        return;
    }

    const buttons = [...formTabs.querySelectorAll('.form-step-button')];
    const activeIndex = buttons.findIndex(button => button.dataset.section === sectionId);

    buttons.forEach((button, index) => {
        const selected = index === activeIndex;
        if (selected) {
            button.setAttribute('aria-current', 'step');
        } else {
            button.removeAttribute('aria-current');
        }

        const status = button.querySelector('.form-step-status');
        if (status) {
            status.textContent = selected ? 'Current' : index < activeIndex ? 'Review' : 'Next';
        }
    });

    for (const step of formSteps) {
        step.hidden = step.dataset.section !== sectionId;
    }

    updateFormNavigation();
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

function buildNcrData(values) {
    return {
        ...values,
        currentStage: NCRStage.IDENTIFIED,
        createdBy: userAccount.userId,
        creatorDepartment: actingEmployee.department,
        createdAt: new Date().toISOString(),
        employees: [actingEmployee.ID],
        disposition: Disposition.DEFAULT,
        engineerNeeded: true,
        ...(linkedFromNcrNumber ? { linkedFromNcrNumber } : {}),
        ...(isAdmin ? { adminAction: buildAdminAction() } : {})
    };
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
    populateProcessSelect('process');
    populateSupplierSelect('supplier');

    const currentStage = document.getElementById('current-stage');
    if (currentStage) {
        currentStage.textContent = getStageLabel(NCRStage.IDENTIFIED);
    }

    setValue('quality-representative', actingEmployee?.FullName ?? '');
    setValue('quality-date', getTodayISO());

    try {
        const ncrController = new NCRController();
        ncrController.load();
        setValue('ncr-number', ncrController.getNextNCRNumber());
        updateNavCounts(ncrController.getAll());

        if (requestedLinkedFromNcrNumber) {
            configureContinuation(ncrController, requestedLinkedFromNcrNumber);
        }
    } catch {
        setValue('ncr-number', 'Assigned on submission');
        updateNavCounts([]);

        if (requestedLinkedFromNcrNumber) {
            showContinuationError('The archived NCR to continue from could not be loaded. This will be created as a standard NCR.');
        }
    }
}

// --- Demo mode (issue #94) ---

function buildPrefillCreateRecord() {
    return {
        process: 'Supplier or Rec-Insp',
        supplier: 'Northern Steel Works',
        productionNumber: 'PR101',
        salesOrderNumber: '001122',
        itemDescription: 'Steel Mounting Bracket SAP-1001',
        quantityReceived: 500,
        quantityDefective: 12,
        defectDescription: 'Hole pattern out of tolerance by 2 mm.',
        itemNonconforming: true,
        defectAttachments: '',
        additionalInformation: 'See attached photos of the out-of-tolerance hole pattern.',
        qualityRepresentative: actingEmployee?.FullName ?? '',
        qualityDate: getTodayISO()
    };
}

function prefillQualityForm() {
    prefillForm(createForm, buildPrefillCreateRecord());
    // Advance to the Additional info step so the demo also shows page 2 populated.
    continueButton?.click();
}

function registerDemoPrefill() {
    if (!isDemoModeActive()) {
        return;
    }

    const bar = ensureDemoBar();
    if (!bar) {
        return;
    }

    addDemoButton(bar, {
        label: 'Prefill Quality Form',
        onClick: prefillQualityForm
    });
}

function configureContinuation(ncrController, ncrNumber) {
    const parent = ncrController.getByNumber(ncrNumber);

    if (!parent) {
        showContinuationError('That archived NCR could not be found. This will be created as a standard NCR.');
        return;
    }

    if (!parent.IsClosed) {
        showContinuationError(`NCR ${parent.NCRNumber} is not archived, so it cannot be used as a continuation source. This will be created as a standard NCR.`);
        return;
    }

    linkedFromNcrNumber = parent.NCRNumber;
    showContinuationNotice(parent);
}

function showContinuationNotice(parent) {
    if (!continuationNotice) {
        return;
    }

    continuationNotice.classList.remove('is-error');
    continuationNotice.setAttribute('role', 'status');

    const link = document.createElement('a');
    link.href = `inspect.html?ncrNumber=${encodeURIComponent(parent.NCRNumber)}`;
    link.textContent = parent.NCRNumber;

    continuationNotice.replaceChildren(
        document.createTextNode('Continuing from archived NCR '),
        link,
        document.createTextNode(` — ${parent.itemDescription || 'Untitled NCR'}. This NCR will be linked when submitted.`)
    );
    continuationNotice.hidden = false;
}

function showContinuationError(message) {
    linkedFromNcrNumber = null;

    if (!continuationNotice) {
        setMessage(message, true);
        return;
    }

    continuationNotice.textContent = message;
    continuationNotice.classList.add('is-error');
    continuationNotice.setAttribute('role', 'alert');
    continuationNotice.hidden = false;
}

function updateNavCounts(ncrs) {
    setText(navActiveCount, String(ncrs.filter(record => !record.IsClosed).length));
    updateDraftCount();
}

function updateDraftCount() {
    try {
        const drafts = new DraftController().loadDrafts();
        setText(navDraftCount, String(drafts.length));
    } catch {
        setText(navDraftCount, '0');
    }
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

function setMessage(message, isError = false) {
    if (formMessage) {
        formMessage.textContent = message;
        formMessage.classList.toggle('is-error', isError);
        formMessage.setAttribute('role', isError ? 'alert' : 'status');
    }
}
