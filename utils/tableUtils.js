/*
    author: Randy Duquette
    date: 2026-10-12
    title: tableUtils.js
    description: Utility functions for populating HTML tables with NCR and draft data.
*/

import { NCRStage, getStageLabel } from '../models/NCRStage.js';
import { ClosureRequestStatus } from '../models/ClosureRequest.js';
import { getSupplierName } from '../models/Supplier.js';

function isStageDraft(record) {
    return Boolean(record?.draftId && (record.kind === 'STAGE_ACTION' || record.ncrNumber));
}

// A creation draft is a brand-new NCR being drafted from the "create an NCR"
// page (it has a draftId but is not a stage-action draft tied to a record).
export function isCreationDraft(record) {
    return Boolean(record?.draftId) && !isStageDraft(record);
}

function formatDateTime(value) {
    if (!value) {
        return '';
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function formatCell(key, record) {
    switch (key) {
        case 'NCRNumber':
            if (record.draftId) {
                return isStageDraft(record)
                    ? `NCR ${record.ncrNumber} (draft)`
                    : `Draft ${record.draftId}`;
            }
            return record.NCRNumber ?? record.ncrNumber ?? '';

        case 'CurrentStage': {
            if (isStageDraft(record)) {
                return `Draft · ${getStageLabel(record.currentStage)}`;
            }
            if (record.draftId) {
                return 'Draft';
            }
            const stage = record.CurrentStage ?? record.currentStage;
            return stage ? getStageLabel(stage) : '';
        }

        case 'supplier':
            return getSupplierName(record.supplier);

        case 'qualityDate':
            return record.qualityDate ?? (record.savedAt ? new Date(record.savedAt).toLocaleDateString() : '');

        case 'archivedAt':
            return formatDateTime(record.archivedAt);

        default:
            return record[key] ?? '';
    }
}

function getInitials(name) {
    return String(name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0].toUpperCase())
        .join('');
}

export function getStageTone(stage) {
    switch (stage) {
        case NCRStage.IDENTIFIED:
            return 'amber';
        case NCRStage.ENGINEERING_REVIEW:
            return 'blue';
        case NCRStage.REWORK_EXECUTION:
            return 'violet';
        case NCRStage.VERIFICATION:
            return 'green';
        default:
            return 'gray';
    }
}

export function createStagePill(stage) {
    const pill = document.createElement('span');
    pill.className = `pill tone-${getStageTone(stage)}`;
    pill.textContent = getStageLabel(stage);
    return pill;
}

// Display-only stage label/tone for the stage pill. Creation drafts read as
// "Creating" rather than their underlying stage (IDENTIFIED). The underlying
// stage is left untouched, so filtering/sorting/queue logic is unaffected.
function stageLabelForDisplay(record) {
    return isCreationDraft(record) ? 'Creating' : getStageLabel(record.CurrentStage ?? record.currentStage);
}

function stageToneForDisplay(record) {
    return isCreationDraft(record) ? 'creating' : getStageTone(record.CurrentStage ?? record.currentStage);
}

export function createStagePillForRecord(record) {
    const pill = document.createElement('span');
    pill.className = `pill tone-${stageToneForDisplay(record)}`;
    pill.textContent = stageLabelForDisplay(record);
    return pill;
}

export function getClosureTone(request) {
    switch (request?.status) {
        case ClosureRequestStatus.PENDING:
            return 'amber';
        case ClosureRequestStatus.APPROVED:
            return 'green';
        case ClosureRequestStatus.REJECTED:
            return 'red';
        default:
            return 'gray';
    }
}

export function createClosurePill(request) {
    if (!request) {
        return null;
    }

    const labels = {
        [ClosureRequestStatus.PENDING]: 'Closure pending',
        [ClosureRequestStatus.APPROVED]: 'Closure approved',
        [ClosureRequestStatus.REJECTED]: 'Closure rejected'
    };

    const pill = document.createElement('span');
    pill.className = `pill tone-${getClosureTone(request)}`;
    pill.textContent = labels[request.status] ?? 'Closure request';
    return pill;
}

export function createStageStatusCell(record, stage = null) {
    const wrapper = document.createElement('span');
    wrapper.className = 'pill-stack';
    wrapper.append(createStagePillForRecord(record));

    const closurePill = createClosurePill(record?.closureRequest);
    if (closurePill) {
        wrapper.append(closurePill);
    }

    return wrapper;
}

export function createClosureSummary(record) {
    const request = record?.closureRequest;
    if (!request) {
        return null;
    }

    const parts = [
        request.statusLabel ?? request.status ?? 'Closure request',
        request.reasonLabel ?? request.reason ?? null,
        request.requestedBy ? `Requested by ${request.requestedBy}` : null
    ];

    if (request.decidedBy) {
        parts.push(`Decided by ${request.decidedBy}`);
    }
    if (record.closureRequestHistory?.length) {
        parts.push(`${record.closureRequestHistory.length} previous request${record.closureRequestHistory.length === 1 ? '' : 's'}`);
    }

    const summary = document.createElement('p');
    summary.className = 'record-closure-summary';
    summary.textContent = parts.filter(Boolean).join(' · ');
    return summary;
}

export function createOwnerCell(name) {
    const owner = document.createElement('span');
    owner.className = 'owner';

    const avatar = document.createElement('span');
    avatar.className = 'mini-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = getInitials(name);

    const label = document.createElement('span');
    label.textContent = name || '—';

    owner.append(avatar, label);
    return owner;
}

export function createNumberCell(primary, secondary) {
    const wrapper = document.createElement('div');

    const number = document.createElement('span');
    number.className = 'ncr-number';
    number.textContent = primary ?? '';
    wrapper.append(number);

    if (secondary) {
        const small = document.createElement('small');
        small.textContent = secondary;
        wrapper.append(small);
    }

    return wrapper;
}

export function createStackedCell(primary, secondary) {
    const wrapper = document.createElement('div');

    const strong = document.createElement('strong');
    strong.textContent = primary ?? '';
    wrapper.append(strong);

    if (secondary) {
        const small = document.createElement('small');
        small.textContent = secondary;
        wrapper.append(small);
    }

    return wrapper;
}

export function createChevron() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');

    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', 'images/icons.svg#i-chevron-right');
    svg.append(use);

    return svg;
}

// `selectable: false` opts a table out of row selection affordances: rows with a
// record key would otherwise get a tab stop and aria-selected even when no row-click
// handler exists (e.g. the Administration tables), forcing keyboard users to tab past
// inert rows before reaching the action buttons. Default keeps selection behavior.
export function populateTable(tableBody, records, columns, { emptyMessage = 'No records found.', selectable = true } = {}) {
    const descriptors = columns?.[0]?.nodeType === 1
        ? [...columns].map(header => ({ key: header.dataset.key }))
        : (columns ?? []);

    tableBody.replaceChildren();

    if (!records || records.length === 0) {
        const row = document.createElement('tr');
        row.className = 'empty-row';

        const cell = document.createElement('td');
        cell.colSpan = Math.max(1, descriptors.length);

        const empty = document.createElement('div');
        empty.className = 'empty-state';

        const message = document.createElement('strong');
        message.textContent = emptyMessage;

        empty.append(message);
        cell.append(empty);
        row.append(cell);
        tableBody.append(row);
        return;
    }

    for (const record of records) {
        const row = document.createElement('tr');
        const recordKey = record.draftId ?? record.NCRNumber ?? record.ncrNumber;

        if (selectable && recordKey !== undefined && recordKey !== null) {
            row.dataset.recordKey = recordKey;
            row.setAttribute('aria-selected', 'false');
            row.tabIndex = 0;
        }

        for (const column of descriptors) {
            const cell = document.createElement('td');

            if (column.className) {
                cell.className = column.className;
            }

            const value = column.render
                ? column.render(record)
                : formatCell(column.key, record);

            if (value instanceof Node) {
                cell.append(value);
            } else {
                cell.textContent = value ?? '';
            }

            row.append(cell);
        }

        tableBody.append(row);
    }
}
