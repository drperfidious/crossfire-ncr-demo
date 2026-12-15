/*
    author:      Randy Duquette
    date:        2026-11-08
    title:       linkedNcrDialog.js
    description: Shared action and dialog for viewing an NCR's linked records.
*/

import { createStagePill } from './tableUtils.js';

let linkedDialog = null;

function getLinkedEntries(record, records) {
    const entries = [];
    const seen = new Set();

    const add = (number, relation) => {
        const key = String(number ?? '').trim();
        if (!key || seen.has(key)) {
            return;
        }

        seen.add(key);
        const linkedRecord = (records ?? []).find(candidate =>
            String(candidate.NCRNumber) === key
        ) ?? null;

        entries.push({ number: key, relation, record: linkedRecord });
    };

    add(record.linkedFromNcrNumber, 'Linked from');
    for (const number of record.linkedNcrNumbers ?? []) {
        add(number, 'Linked NCR');
    }

    return entries;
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

function ensureDialog() {
    if (linkedDialog) {
        return linkedDialog;
    }

    linkedDialog = document.createElement('dialog');
    linkedDialog.className = 'department-dialog linked-dialog';
    linkedDialog.setAttribute('aria-labelledby', 'linked-dialog-title');

    const head = document.createElement('div');
    head.className = 'linked-dialog-head';

    const title = document.createElement('h2');
    title.id = 'linked-dialog-title';
    title.textContent = 'Linked NCRs';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-button linked-dialog-close';
    close.setAttribute('aria-label', 'Close linked NCRs');
    close.append(iconUse('i-close'));

    head.append(title, close);

    const summary = document.createElement('p');
    summary.className = 'linked-dialog-summary';

    const list = document.createElement('ul');
    list.className = 'linked-dialog-list';

    linkedDialog.append(head, summary, list);
    document.body.append(linkedDialog);

    close.addEventListener('click', () => linkedDialog.close());
    linkedDialog.addEventListener('click', event => {
        if (event.target === linkedDialog) {
            linkedDialog.close();
        }
    });

    return linkedDialog;
}

function openLinkedDialog(record, records) {
    const entries = getLinkedEntries(record, records);
    if (entries.length === 0) {
        return;
    }

    const dialog = ensureDialog();
    const summary = dialog.querySelector('.linked-dialog-summary');
    const list = dialog.querySelector('.linked-dialog-list');
    summary.textContent = `${record.NCRNumber} · ${entries.length} linked ${entries.length === 1 ? 'record' : 'records'}`;
    list.replaceChildren();

    for (const entry of entries) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.className = 'linked-dialog-link';
        link.href = `inspect.html?ncrNumber=${encodeURIComponent(entry.number)}`;

        const main = document.createElement('span');
        main.className = 'linked-dialog-main';

        const numberLine = document.createElement('span');
        numberLine.className = 'linked-dialog-number';
        numberLine.append(document.createTextNode(entry.number));
        if (entry.record) {
            numberLine.append(createStagePill(entry.record.CurrentStage));
        }

        const description = document.createElement('span');
        description.className = 'linked-dialog-item';
        description.textContent = entry.record?.itemDescription || 'Record not available.';

        main.append(numberLine, description);

        const relation = document.createElement('span');
        relation.className = 'linked-dialog-relation';
        relation.textContent = entry.relation;

        link.append(main, relation);
        item.append(link);
        list.append(item);
    }

    if (typeof dialog.showModal === 'function') {
        dialog.showModal();
    } else {
        dialog.show();
    }
}

export function createLinkedNcrAction(record, records) {
    const entries = getLinkedEntries(record, records);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'record-link';

    const label = document.createElement('span');
    label.textContent = entries.length === 0 ? 'No linked NCRs' : 'View linked NCRs';

    button.append(label, iconUse('i-list'));

    if (entries.length === 0) {
        button.disabled = true;
        return button;
    }

    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => openLinkedDialog(record, records));
    return button;
}
