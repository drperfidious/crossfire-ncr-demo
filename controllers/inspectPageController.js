/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       inspectPageController.js
    description: Controller for viewing the grouped details of a single NCR record.
*/

import { NCRController } from './ncrController.js';
import { DraftController } from './draftController.js';
import { EmployeeController } from './employeeController.js';
import { UserAccountController } from './userAccountController.js';
import { AttachmentController } from './attachmentController.js';
import { Department, getDepartmentLabel, isWorkflowDepartment } from '../models/Department.js';
import { NCR } from '../models/NCR.js';
import { NCRStage, getStageLabel } from '../models/NCRStage.js';
import { getDispositionLabel } from '../models/Disposition.js';
import { getPurchasingDecisionLabel } from '../models/PurchasingDecision.js';
import { getSupplierName } from '../models/Supplier.js';
import { DocumentInfo } from '../models/DocumentInfo.js';
import { renderDocumentInfo } from '../utils/ncrFormUtils.js';
import { initializeNotificationBell } from '../utils/notificationUi.js';
import { createClosurePill } from '../utils/tableUtils.js';
import {
    formatAttachmentSize,
    formatAttachmentType,
    isPreviewableImage
} from '../utils/attachmentUtils.js';

const PREVIEW_STORAGE_KEY = 'previewDepartment';

const pageOneDetails = document.getElementById('ncrDetailsPageOne');
const pageTwoDetails = document.getElementById('ncrDetailsPageTwo');
const documentNcrNumber = document.getElementById('documentNcrNumber');
const documentItem = document.getElementById('documentItem');
const documentStage = document.getElementById('documentStage');
const documentOwner = document.getElementById('documentOwner');
const documentContinuationNumber = document.getElementById('documentContinuationNumber');
const documentContinuationTitle = document.getElementById('documentContinuationTitle');
const documentRecordLabel = document.getElementById('documentRecordLabel');
const printButton = document.getElementById('inspectPrintButton');
const printTitle = document.getElementById('inspectPrintTitle');
const shouldAutoPrint = new URLSearchParams(window.location.search).get('print') === '1';
const message = document.getElementById('inspectMessage');
const ncrNumber = new URLSearchParams(window.location.search).get('ncrNumber');
const previewWrap = document.getElementById('preview-wrap');
const previewSelect = document.getElementById('preview-department');
const userName = document.getElementById('current-user-name');
const userRole = document.getElementById('current-user-role');
const userAvatar = document.getElementById('current-user-avatar');
const topbarAvatar = document.getElementById('topbar-avatar');
const navActiveCount = document.getElementById('nav-active-count');
const navDraftCount = document.getElementById('nav-draft-count');
const attachmentPreviewDialog = document.getElementById('attachment-preview-dialog');
const attachmentPreviewImage = document.getElementById('attachment-preview-image');
const attachmentPreviewTitle = document.getElementById('attachment-preview-title');
const attachmentPreviewClose = document.getElementById('attachment-preview-close');
const attachmentAppendix = document.getElementById('attachment-appendix');
const attachmentAppendixNcr = document.getElementById('attachment-appendix-ncr');
const attachmentAppendixBody = document.getElementById('attachment-appendix-body');

const EMPTY = '—';
const attachmentUrls = new Map();

const userAccount = loadUserAccount();

function loadUserAccount() {
    const user = sessionStorage.getItem('user');

    if (!user) {
        window.location.replace('./login.html');
        return null;
    }

    try {
        const controller = new UserAccountController();
        controller.load();
        const account = controller.getByUsername(user);

        if (!account) {
            sessionStorage.removeItem('user');
            window.location.replace('./login.html');
            return null;
        }

        return account;
    } catch {
        sessionStorage.removeItem('user');
        window.location.replace('./login.html');
        return null;
    }
}

function initializeChrome(account) {
    const employee = account.employee;
    const displayName = employee?.FullName || account.userId;

    setText(userName, displayName);
    setText(userRole, account.isAdmin ? account.roleLabel : getDepartmentLabel(employee?.department));
    setText(userAvatar, initials(displayName));
    setText(topbarAvatar, initials(displayName));

    const canCreate = NCR.canCreateNcr(account);
    for (const link of document.querySelectorAll('a[data-nav="create"]')) {
        link.hidden = !canCreate;
    }

    document.querySelectorAll('[data-nav="administration"]').forEach(link => {
        link.hidden = !account.isAdmin;
    });

    if (previewWrap) {
        previewWrap.hidden = !account.isAdmin;
    }

    if (account.isAdmin && previewSelect) {
        const saved = sessionStorage.getItem(PREVIEW_STORAGE_KEY);
        previewSelect.value = isWorkflowDepartment(saved) ? saved : Department.QUALITY;
        previewSelect.addEventListener('change', event => {
            if (isWorkflowDepartment(event.target.value)) {
                sessionStorage.setItem(PREVIEW_STORAGE_KEY, event.target.value);
            }
        });
    }

    try {
        const drafts = new DraftController().loadDrafts();
        setText(navDraftCount, String(drafts.length));
    } catch {
        setText(navDraftCount, '0');
    }
}

function loadRecord() {
    renderDocumentInfo();
    renderDocumentChrome();

    if (!ncrNumber) {
        showMessage('No NCR was selected.');
        return;
    }

    try {
        const controller = new NCRController();
        const records = controller.load();
        setText(navActiveCount, String((records ?? []).filter(record => !record.IsClosed).length));

        userAccount?.refreshRelations({ drafts: new DraftController().loadDrafts(), ncrs: records });

        const record = records?.find(item => String(item.NCRNumber) === String(ncrNumber));

        if (!record) {
            showMessage('That NCR could not be found.');
            return;
        }

        renderRecord(record);
    } catch (error) {
        console.error('Error loading NCR details:', error);
        showMessage('Unable to load NCR details.');
    }
}

function renderDocumentChrome() {
    setText(documentRecordLabel, DocumentInfo.title);
    setText(documentContinuationTitle, `${DocumentInfo.company} — ${DocumentInfo.title}`);

    for (const element of document.querySelectorAll('.document-footer-doc')) {
        element.textContent = `${DocumentInfo.number} · Rev. ${DocumentInfo.revision}`;
    }

}

function renderRecord(record) {
    const employees = resolveEmployeeNames(record.employees);
    const documentMeta = document.getElementById('document-meta');
    let attachmentsReady = Promise.resolve();

    pageOneDetails.replaceChildren();
    pageTwoDetails.replaceChildren();
    setText(documentNcrNumber, record.NCRNumber || 'NCR');
    setText(documentItem, record.itemDescription || '');
    setText(documentStage, getStageLabel(record.CurrentStage));
    setText(documentOwner, record.qualityRepresentative ? `Quality rep · ${record.qualityRepresentative}` : '');
    setText(documentContinuationNumber, `${record.NCRNumber} · ${getStageLabel(record.CurrentStage)}`);
    setText(printTitle, `NCR ${record.NCRNumber}`);
    document.title = `NCR ${record.NCRNumber} | Crossfire NCR`;

    if (record.adminAction && documentMeta) {
        const adminTag = document.createElement('p');
        adminTag.className = 'admin-tag';
        const department = record.adminAction.previewDepartment
            ? ` · ${getDepartmentLabel(record.adminAction.previewDepartment)}`
            : '';
        adminTag.textContent = `Admin action · ${record.adminAction.by ?? 'Administrator'}${department}`;
        documentMeta.append(adminTag);
    }

    const closurePill = createClosurePill(record.closureRequest);
    if (closurePill && documentMeta) {
        documentMeta.append(closurePill);
    }

    renderSection(pageOneDetails, 'NCR Identification', [
        ['NCR number', record.NCRNumber],
        ['Current stage', getStageLabel(record.CurrentStage)],
        ['Created by', display(record.createdBy)],
        ['Created at', formatDateTime(record.createdAt)],
        ['Linked employees', employees],
        ['Linked from NCR', linkedNcrNode(record.linkedFromNcrNumber)],
        ['Linked NCRs', linkedNcrList(record.linkedNcrNumbers)]
    ]);

    renderSection(pageOneDetails, 'Quality Representative', [
        ['Process', display(record.process)],
        ['Supplier', display(getSupplierName(record.supplier))],
        ['PO or Prod. No.', display(record.productionNumber)],
        ['Sales order no.', display(record.salesOrderNumber)],
        ['Description of item (including SAP No.)', display(record.itemDescription)],
        ['Quantity received', display(record.quantityReceived)],
        ['Quantity defective', display(record.quantityDefective)],
        ['Description of defect', display(record.defectDescription), true],
        ['Item marked nonconforming', yesNo(record.itemNonconforming)],
        ['Quality representative', display(record.qualityRepresentative)],
        ['Date', display(record.qualityDate)],
        ['Due date', display(record.dueDate)],
        ['Engineering required', yesNo(record.engineerNeeded)]
    ]);

    renderSection(pageOneDetails, 'Additional Information', [
        ['Drawings, sketches, pictures, or links', display(record.defectAttachments), true],
        ['Additional information', display(record.additionalInformation), true]
    ]);

    if (attachmentAppendix && attachmentAppendixBody) {
        if (Array.isArray(record.attachments) && record.attachments.length > 0) {
            setText(attachmentAppendixNcr, record.NCRNumber);
            attachmentAppendix.hidden = false;
            attachmentsReady = renderAttachments(record.attachments, attachmentAppendixBody);
        } else {
            attachmentAppendix.hidden = true;
            attachmentAppendixBody.replaceChildren();
        }
    }

    renderSection(pageTwoDetails, 'Engineering Review', [
        ['Disposition', getDispositionLabel(record.disposition)],
        ['Customer notification required', yesNo(record.notifyCustomer)],
        ['Customer notification details', display(record.customerNotificationDetails), true],
        ['Disposition / sequence of work steps', display(record.nextStep), true],
        ['Drawing update required', yesNo(record.updateDrawing)],
        ['Original revision number', display(record.revisionNumber)],
        ['Updated revision number', display(record.updatedRevisionNum)],
        ['Revision date', display(record.revisionDate)],
        ['Name of engineer', display(record.engineerName)],
        ['Engineering date', display(record.engineerDate)]
    ]);

    renderSection(pageTwoDetails, 'Purchasing / Operations', [
        ['Purchasing preliminary decision', getPurchasingDecisionLabel(record.decision)],
        ['CAR raised', yesNo(record.carRaised)],
        ['CAR number', display(record.carNumber)],
        ['Follow-up required', yesNo(record.followUpRequired)],
        ['Follow-up type', display(record.followUpType)],
        ['Follow-up expected date', display(record.followUpDate)],
        ['Purchasing / Operations notes', display(record.operationsNotes), true],
        ['Operations representative', display(record.operationName)],
        ['Purchasing / Operations date', display(record.purchasingDate)]
    ]);

    renderSection(pageTwoDetails, 'Verification', [
        ['Re-inspected acceptable', yesNo(record.acceptable)],
        ['New NCR number', linkedNcrNode(record.newNCRNumber)],
        ['Inspector name', display(record.inspectorName)],
        ['Inspection date', display(record.inspectionDate)]
    ]);

    renderSection(pageTwoDetails, 'Closure', [
        ['NCR closed', yesNo(record.ncrClosed || record.CurrentStage === NCRStage.CLOSED)],
        ['Quality department', formatQualityDepartment(record.qualityDept)],
        ['Closure date', display(record.qualityDeptDate)],
        ['Closing notes', display(record.closingNotes), true],
        ['Archived at', formatDateTime(record.archivedAt)],
        ['Archived by', display(record.archivedBy)]
    ]);

    if (record.closureRequest) {
        const request = record.closureRequest;

        renderSection(pageTwoDetails, 'Closure Request', [
            ['Status', request.statusLabel],
            ['Reason', request.reasonLabel],
            ['Requested by', display(request.requestedBy)],
            ['Requested at', formatDateTime(request.requestedAt)],
            ['Request note', display(request.note), true],
            ['Decided by', display(request.decidedBy)],
            ['Decided at', formatDateTime(request.decidedAt)],
            ['Decision note', display(request.decisionNote), true],
            ['Continuation NCR', linkedNcrNode(request.continuationNcrNumber)]
        ]);
    }

    if (record.closureRequestHistory?.length) {
        const history = document.createElement('ul');
        history.className = 'inspect-history';

        for (const request of record.closureRequestHistory) {
            const item = document.createElement('li');
            item.textContent = [
                request.statusLabel,
                request.reasonLabel,
                `requested by ${request.requestedBy}`,
                request.note ? `request: ${request.note}` : null,
                request.decidedBy ? `decided by ${request.decidedBy}` : null,
                request.decisionNote ? `— ${request.decisionNote}` : null
            ].filter(Boolean).join(' · ');
            history.append(item);
        }

        renderSection(pageTwoDetails, 'Previous Closure Requests', [
            ['History', history]
        ]);
    }

    enablePrintWhenReady(attachmentsReady);
}

function enablePrintWhenReady(attachmentsReady) {
    if (printButton) {
        printButton.disabled = true;
    }

    attachmentsReady.then(() => {
        if (printButton) {
            printButton.disabled = false;
        }

        if (shouldAutoPrint) {
            const triggerPrint = () => window.setTimeout(() => window.print(), 50);
            if (document.readyState === 'complete') {
                triggerPrint();
            } else {
                window.addEventListener('load', triggerPrint, { once: true });
            }
        }
    });
}

function renderSection(target, title, rows) {
    if (!target) {
        return;
    }

    const section = document.createElement('section');
    section.className = 'inspect-section';

    const heading = document.createElement('h2');
    heading.textContent = title;

    const list = document.createElement('dl');
    list.className = 'inspect-details';
    const fields = [];
    let column = 0;

    for (const [label, value, preWrap = false] of rows) {
        const term = document.createElement('dt');
        term.textContent = label;

        const description = document.createElement('dd');
        if (value instanceof Node) {
            description.append(value);
        } else {
            description.textContent = value ?? EMPTY;
        }
        if (preWrap) {
            description.classList.add('pre-wrap');
        }

        const field = document.createElement('div');
        field.className = 'inspect-field';
        field.append(term, description);

        if (preWrap) {
            if (column === 1 && fields.length > 0) {
                fields[fields.length - 1].classList.add('is-wide');
            }
            field.classList.add('is-wide');
            column = 0;
        } else {
            column = column === 0 ? 1 : 0;
        }

        fields.push(field);
    }

    if (column === 1 && fields.length > 0) {
        fields[fields.length - 1].classList.add('is-wide');
    }

    list.append(...fields);
    section.append(heading, list);
    target.append(section);
}

async function renderAttachments(ids, container) {
    const attachmentIds = [...new Set(
        (Array.isArray(ids) ? ids : [])
            .map(id => String(id ?? '').trim())
            .filter(Boolean)
    )];

    if (attachmentIds.length === 0) {
        container.textContent = EMPTY;
        return;
    }

    container.textContent = 'Loading attachments…';

    try {
        const controller = new AttachmentController();
        const attachments = await controller.getAttachmentsByIds(attachmentIds);
        const foundIds = new Set(attachments.map(attachment => attachment.id));
        const missingIds = attachmentIds.filter(id => !foundIds.has(id));

        const list = document.createElement('div');
        list.className = 'inspect-attachments';

        for (const attachment of attachments) {
            list.append(createAttachmentPreview(attachment));
        }

        for (const id of missingIds) {
            list.append(createMissingAttachmentPreview(id));
        }

        container.replaceChildren(list);
        await waitForImages(list);
    } catch (error) {
        console.error('Error loading attachments:', error);
        container.textContent = 'Unable to load attachments.';
    }
}

async function waitForImages(container) {
    const images = [...container.querySelectorAll('img')];

    await Promise.all(images.map(image => {
        if (image.complete) {
            return Promise.resolve();
        }

        return new Promise(resolve => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
        });
    }));
}

function createAttachmentPreview(attachment) {
    const card = document.createElement('figure');
    card.className = 'attachment-preview-card';

    const name = attachment.name || 'Attachment';
    const url = getAttachmentUrl(attachment);

    if (url && isPreviewableImage(attachment.type)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'attachment-preview-thumb';
        button.setAttribute('aria-label', `Open ${name}`);

        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.loading = 'lazy';

        button.append(image);
        button.addEventListener('click', () => openAttachmentPreview(attachment, url));
        card.append(button);
    } else {
        const file = document.createElement('a');
        file.className = 'attachment-preview-file';
        file.title = `Download ${name}`;
        file.setAttribute('aria-label', `Download ${name}`);

        if (url) {
            file.href = url;
            file.download = name;
        } else {
            file.setAttribute('aria-disabled', 'true');
        }

        file.append(iconUse('i-file'));
        card.append(file);
    }

    const caption = document.createElement('figcaption');
    caption.className = 'attachment-preview-caption';

    const nameElement = document.createElement('span');
    nameElement.className = 'attachment-preview-name';
    nameElement.textContent = name;

    const meta = document.createElement('span');
    meta.className = 'attachment-preview-meta';
    meta.textContent = `${formatAttachmentType(attachment.type)} · ${formatAttachmentSize(attachment.size)}`;

    caption.append(nameElement, meta);
    card.append(caption);
    return card;
}

function createMissingAttachmentPreview(id) {
    const card = document.createElement('figure');
    card.className = 'attachment-preview-card';

    const file = document.createElement('div');
    file.className = 'attachment-preview-file attachment-preview-missing';
    file.append(iconUse('i-file'));
    card.append(file);

    const caption = document.createElement('figcaption');
    caption.className = 'attachment-preview-caption';

    const name = document.createElement('span');
    name.className = 'attachment-preview-name';
    name.textContent = 'File unavailable';

    const meta = document.createElement('span');
    meta.className = 'attachment-preview-meta';
    meta.textContent = `Missing from this browser · ${id}`;

    caption.append(name, meta);
    card.append(caption);
    return card;
}

function openAttachmentPreview(attachment, url) {
    if (!attachmentPreviewDialog ||
        !attachmentPreviewImage ||
        typeof attachmentPreviewDialog.showModal !== 'function') {
        window.open(url, '_blank', 'noopener');
        return;
    }

    setText(attachmentPreviewTitle, attachment.name || 'Attachment preview');
    attachmentPreviewImage.src = url;
    attachmentPreviewImage.alt = attachment.name || 'Attachment preview';

    if (!attachmentPreviewDialog.open) {
        attachmentPreviewDialog.showModal();
    }
}

function getAttachmentUrl(attachment) {
    if (!(attachment.data instanceof Blob)) {
        return null;
    }

    if (!attachmentUrls.has(attachment.id)) {
        attachmentUrls.set(attachment.id, URL.createObjectURL(attachment.data));
    }

    return attachmentUrls.get(attachment.id);
}

function iconUse(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');

    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `images/icons.svg#${id}`);
    svg.append(use);
    return svg;
}

function linkedNcrNode(number) {
    if (!number) {
        return EMPTY;
    }

    const link = document.createElement('a');
    link.href = `inspect.html?ncrNumber=${encodeURIComponent(number)}`;
    link.textContent = number;
    return link;
}

function linkedNcrList(numbers) {
    if (!Array.isArray(numbers) || numbers.length === 0) {
        return EMPTY;
    }

    const wrapper = document.createElement('span');
    numbers.forEach((number, index) => {
        if (index > 0) {
            wrapper.append(', ');
        }
        wrapper.append(linkedNcrNode(number));
    });
    return wrapper;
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
        return EMPTY;
    }

    const employees = getEmployees();
    return ids.map(id => {
        const employee = employees.find(candidate => String(candidate.ID) === String(id));
        return employee?.FullName ?? `Employee #${id}`;
    }).join(', ');
}

function display(value) {
    return value === null || value === undefined || value === '' ? EMPTY : String(value);
}

function yesNo(value) {
    if (value === true) return 'Yes';
    if (value === false) return 'No';
    return EMPTY;
}

function formatDateTime(value) {
    if (!value) {
        return EMPTY;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function formatQualityDepartment(value) {
    if (!value) {
        return EMPTY;
    }
    return value === 'QUALITY' ? 'Quality Department' : String(value);
}

function showMessage(text) {
    message.textContent = text;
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

attachmentPreviewClose?.addEventListener('click', () => {
    attachmentPreviewDialog?.close();
});

attachmentPreviewDialog?.addEventListener('click', event => {
    if (event.target === attachmentPreviewDialog) {
        attachmentPreviewDialog.close();
    }
});

attachmentPreviewDialog?.addEventListener('close', () => {
    attachmentPreviewImage?.removeAttribute('src');
});

window.addEventListener('pagehide', () => {
    for (const url of attachmentUrls.values()) {
        URL.revokeObjectURL(url);
    }
    attachmentUrls.clear();
});

printButton?.addEventListener('click', () => window.print());

if (userAccount) {
    initializeNotificationBell({ userId: userAccount.userId });
    initializeChrome(userAccount);
    loadRecord();
}
