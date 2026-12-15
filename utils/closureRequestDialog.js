/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       closureRequestDialog.js
    description: Shared dialogs for requesting, approving, rejecting, and directly closing an NCR.
*/

import { ClosureRequestController } from '../controllers/closureRequestController.js';
import { ClosureRequestReasonLabels } from '../models/ClosureRequest.js';
import { getStageLabel } from '../models/NCRStage.js';

let dialogCounter = 0;

export function requestClosureAction(record, account) {
    const reason = createSelect(`${nextDialogPartId()}-reason`);
    reason.append(createOption('', 'Select a reason', true));
    for (const [value, label] of Object.entries(ClosureRequestReasonLabels)) {
        reason.append(createOption(value, label));
    }

    const note = createTextArea(`${nextDialogPartId()}-note`, 3);

    return openActionDialog({
        title: 'Request NCR closure',
        description: `${record.NCRNumber} · ${record.itemDescription || 'Untitled NCR'}. This sends the request to Quality/Admin for review.`,
        fields: [
            createField('Reason', reason),
            createField('Note (required for Other)', note)
        ],
        submitLabel: 'Send request',
        focus: reason,
        onSubmit: () => {
            const selectedReason = reason.value;
            const noteValue = note.value.trim();

            if (!selectedReason) {
                throw new Error('Select a reason for the closure request.');
            }
            if (selectedReason === 'OTHER' && !noteValue) {
                throw new Error('Add a note explaining why this NCR should be closed.');
            }

            return new ClosureRequestController().createClosureRequest(
                record,
                account,
                selectedReason,
                noteValue || null
            );
        }
    });
}

export function approveClosureAction(record, account, records = []) {
    const note = createTextArea(`${nextDialogPartId()}-decision-note`, 3);
    const continuation = createContinuationSelect(record, records);
    const fields = [
        createField('Decision note (optional)', note)
    ];

    if (continuation) {
        fields.push(createField('Continuation NCR (optional)', continuation));
    }

    return openActionDialog({
        title: 'Approve closure request',
        description: `This will close and archive ${record.NCRNumber}.`,
        content: buildRequestSummary(record),
        fields,
        submitLabel: 'Approve closure',
        focus: note,
        onSubmit: () => new ClosureRequestController().approveClosureRequest(record, account, {
            decisionNote: note.value.trim() || null,
            continuationNcrNumber: continuation?.value || null
        })
    });
}

export function rejectClosureAction(record, account) {
    const note = createTextArea(`${nextDialogPartId()}-decision-note`, 3, true);

    return openActionDialog({
        title: 'Reject closure request',
        description: 'The NCR stays active and Engineering can request closure again.',
        content: buildRequestSummary(record),
        fields: [
            createField('Decision note', note)
        ],
        submitLabel: 'Reject request',
        focus: note,
        onSubmit: () => {
            const noteValue = note.value.trim();
            if (!noteValue) {
                throw new Error('A decision note is required when rejecting a closure request.');
            }

            return new ClosureRequestController().rejectClosureRequest(record, account, {
                decisionNote: noteValue
            });
        }
    });
}

export function closeDirectlyAction(record, account) {
    const note = createTextArea(`${nextDialogPartId()}-close-note`, 3, true);
    const warning = document.createElement('p');
    warning.className = 'dialog-danger-note';
    warning.textContent = 'This archives the NCR. It does not delete it.';

    return openActionDialog({
        title: 'Close NCR without a request',
        description: `${record.NCRNumber} · ${record.itemDescription || 'Untitled NCR'}.`,
        content: [warning],
        fields: [
            createField('Reason / notes', note)
        ],
        submitLabel: 'Close NCR',
        focus: note,
        danger: true,
        onSubmit: () => {
            const noteValue = note.value.trim();
            if (!noteValue) {
                throw new Error('A reason or note is required when closing an NCR without a request.');
            }

            return new ClosureRequestController().closeDirectly(record, account, {
                note: noteValue
            });
        }
    });
}

function openActionDialog({
    title,
    description,
    content = [],
    fields = [],
    submitLabel,
    focus = null,
    danger = false,
    onSubmit
}) {
    return new Promise(resolve => {
        const id = `closure-dialog-${++dialogCounter}`;
        const previousFocus = document.activeElement;
        const dialog = document.createElement('dialog');
        dialog.className = 'department-dialog unsaved-dialog';
        dialog.setAttribute('aria-labelledby', `${id}-title`);
        dialog.setAttribute('aria-describedby', `${id}-description`);

        const form = document.createElement('form');
        form.noValidate = true;

        const heading = document.createElement('h2');
        heading.id = `${id}-title`;
        heading.textContent = title;

        const copy = document.createElement('p');
        copy.id = `${id}-description`;
        copy.textContent = description;

        const error = document.createElement('p');
        error.className = 'form-message is-error';
        error.setAttribute('role', 'alert');
        error.hidden = true;

        const contentHost = document.createElement('div');
        contentHost.className = 'dialog-content';
        const contentNodes = Array.isArray(content) ? content : [content];
        for (const node of contentNodes.filter(Boolean)) {
            contentHost.append(node);
        }

        const fieldsHost = document.createElement('div');
        fieldsHost.className = 'dialog-fields';
        for (const field of fields) {
            fieldsHost.append(field);
        }

        const actions = document.createElement('div');
        actions.className = 'dialog-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancel';
        const submit = document.createElement('button');
        submit.type = 'submit';
        submit.textContent = submitLabel;
        if (danger) {
            submit.className = 'unsaved-leave';
        }
        actions.append(cancel, submit);

        form.append(heading, copy, error, contentHost, fieldsHost, actions);
        dialog.append(form);

        let settled = false;
        let busy = false;

        dialog.addEventListener('cancel', event => {
            if (busy) {
                event.preventDefault();
            }
        });

        const finish = result => {
            if (settled) {
                return;
            }

            settled = true;
            dialog.close();
            dialog.remove();
            previousFocus?.focus?.();
            resolve(result);
        };

        const setBusy = isBusy => {
            busy = isBusy;
            cancel.disabled = isBusy;
            submit.disabled = isBusy;
            submit.textContent = isBusy ? 'Working…' : submitLabel;
        };

        dialog.addEventListener('close', () => {
            if (settled) {
                return;
            }

            settled = true;
            dialog.remove();
            previousFocus?.focus?.();
            resolve(null);
        }, { once: true });

        cancel.addEventListener('click', () => finish(null));

        form.addEventListener('submit', async event => {
            event.preventDefault();

            if (busy) {
                return;
            }

            error.hidden = true;
            setBusy(true);

            try {
                const result = await onSubmit();
                finish(result);
            } catch (submitError) {
                error.textContent = submitError?.message || 'Unable to complete this action.';
                error.hidden = false;
                setBusy(false);
            }
        });

        document.body.append(dialog);
        dialog.showModal();
        (focus ?? form.querySelector('select, textarea, input, button'))?.focus?.();
    });
}

function buildRequestSummary(record) {
    const request = record.closureRequest;
    const history = Array.isArray(record.closureRequestHistory) ? record.closureRequestHistory : [];
    const summary = document.createElement('div');
    summary.className = 'dialog-history';

    if (request) {
        const current = document.createElement('p');
        current.textContent = `${request.statusLabel} · ${request.reasonLabel} · requested by ${request.requestedBy}`;
        summary.append(current);

        if (request.note) {
            const note = document.createElement('p');
            note.textContent = `Request note: ${request.note}`;
            summary.append(note);
        }
    }

    if (history.length > 0) {
        const heading = document.createElement('p');
        heading.textContent = 'Previous requests';
        const list = document.createElement('ul');

        for (const item of history) {
            const entry = document.createElement('li');
            entry.textContent = [
                item.statusLabel,
                item.reasonLabel,
                item.decidedBy ? `by ${item.decidedBy}` : null,
                item.note ? `request: ${item.note}` : null,
                item.decisionNote ? `— ${item.decisionNote}` : null
            ].filter(Boolean).join(' · ');
            list.append(entry);
        }

        summary.append(heading, list);
    }

    return summary.childNodes.length > 0 ? summary : null;
}

function createContinuationSelect(record, records) {
    const options = (Array.isArray(records) ? records : []).filter(item =>
        item &&
        item.NCRNumber !== record.NCRNumber &&
        !item.IsClosed &&
        !item.HasPendingClosureRequest &&
        (!item.linkedFromNcrNumber || item.linkedFromNcrNumber === record.NCRNumber)
    );

    if (options.length === 0) {
        return null;
    }

    const select = createSelect(`${nextDialogPartId()}-continuation`);
    select.append(createOption('', 'No continuation'));

    for (const item of options) {
        select.append(createOption(
            item.NCRNumber,
            `${item.NCRNumber} · ${getStageLabel(item.CurrentStage)} · ${item.itemDescription || 'Untitled NCR'}`
        ));
    }

    return select;
}

function createField(labelText, control) {
    const field = document.createElement('div');
    field.className = 'field';

    const label = document.createElement('label');
    label.textContent = labelText;
    label.htmlFor = control.id;

    field.append(label, control);
    return field;
}

function createSelect(id) {
    const select = document.createElement('select');
    select.id = id;
    return select;
}

function createOption(value, label, disabled = false) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.disabled = disabled;
    return option;
}

function createTextArea(id, rows, required = false) {
    const textarea = document.createElement('textarea');
    textarea.id = id;
    textarea.rows = rows;
    if (required) {
        textarea.required = true;
        textarea.setAttribute('aria-required', 'true');
    }
    return textarea;
}

function nextDialogPartId() {
    return `closure-field-${++dialogCounter}`;
}
