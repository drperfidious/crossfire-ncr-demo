/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       attachmentViewer.js
    description: Shared attachment gallery action and full-size image preview.
*/

import { AttachmentController } from '../controllers/attachmentController.js';
import {
    formatAttachmentSize,
    formatAttachmentType,
    isPreviewableImage
} from './attachmentUtils.js';

let previewDialog = null;
let previewUrl = null;
let galleryDialog = null;
let galleryUrls = [];
let galleryLoadToken = 0;

export function createAttachmentAction(record) {
    const attachmentIds = normalizeIds(record?.attachments);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'record-link';

    const label = document.createElement('span');
    label.textContent = attachmentIds.length > 0 ? 'View attachments' : 'No attachments';

    button.append(label, iconUse('i-file'));

    if (attachmentIds.length === 0) {
        button.disabled = true;
        return button;
    }

    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => {
        openAttachmentGallery({
            title: `NCR ${record.NCRNumber ?? record.ncrNumber ?? 'attachments'}`,
            attachmentIds
        });
    });

    return button;
}

export function openAttachmentPreview({ name, type, data } = {}) {
    if (!(data instanceof Blob) || !isPreviewableImage(type)) {
        return;
    }

    const dialog = ensurePreviewDialog();
    const title = dialog.querySelector('#attachment-viewer-title');
    const image = dialog.querySelector('#attachment-viewer-image');

    if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
    }

    previewUrl = URL.createObjectURL(data);
    title.textContent = name || 'Attachment preview';
    image.src = previewUrl;
    image.alt = name || 'Attachment preview';

    if (!dialog.open) {
        dialog.showModal();
    }
}

async function openAttachmentGallery({ title, attachmentIds }) {
    const ids = normalizeIds(attachmentIds);
    if (ids.length === 0) {
        return;
    }

    const dialog = ensureGalleryDialog();
    const summary = dialog.querySelector('.attachment-gallery-summary');
    const list = dialog.querySelector('.attachment-gallery-list');
    const loadToken = ++galleryLoadToken;

    revokeGalleryUrls();
    list.replaceChildren();
    summary.textContent = `Loading attachments for ${title}…`;

    if (!dialog.open) {
        dialog.showModal();
    }

    try {
        const controller = new AttachmentController();
        const attachments = await controller.getAttachmentsByIds(ids);

        // Ignore a stale read if the gallery was closed or replaced by another record.
        if (loadToken !== galleryLoadToken || !dialog.open) {
            return;
        }

        const foundIds = new Set(attachments.map(attachment => attachment.id));
        const missingIds = ids.filter(id => !foundIds.has(id));

        summary.textContent = `${title} · ${attachments.length} ${attachments.length === 1 ? 'file' : 'files'}`;

        for (const attachment of attachments) {
            list.append(createGalleryCard(attachment));
        }

        for (const id of missingIds) {
            list.append(createMissingGalleryCard(id));
        }
    } catch (error) {
        if (loadToken !== galleryLoadToken || !dialog.open) {
            return;
        }

        console.error('Error loading attachments:', error);
        summary.textContent = 'Unable to load attachments.';
    }
}

function ensurePreviewDialog() {
    if (previewDialog) {
        return previewDialog;
    }

    previewDialog = document.createElement('dialog');
    previewDialog.className = 'attachment-preview-dialog';
    previewDialog.setAttribute('aria-labelledby', 'attachment-viewer-title');

    const bar = document.createElement('div');
    bar.className = 'attachment-preview-bar';

    const title = document.createElement('h2');
    title.id = 'attachment-viewer-title';
    title.textContent = 'Attachment preview';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-button';
    close.setAttribute('aria-label', 'Close preview');
    close.append(iconUse('i-close'));

    const body = document.createElement('div');
    body.className = 'attachment-preview-body';

    const image = document.createElement('img');
    image.id = 'attachment-viewer-image';
    image.alt = '';

    bar.append(title, close);
    body.append(image);
    previewDialog.append(bar, body);
    document.body.append(previewDialog);

    close.addEventListener('click', () => previewDialog.close());
    previewDialog.addEventListener('click', event => {
        if (event.target === previewDialog) {
            previewDialog.close();
        }
    });
    previewDialog.addEventListener('close', () => {
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }
        image.removeAttribute('src');
    });

    return previewDialog;
}

function ensureGalleryDialog() {
    if (galleryDialog) {
        return galleryDialog;
    }

    galleryDialog = document.createElement('dialog');
    galleryDialog.className = 'department-dialog attachment-gallery-dialog';
    galleryDialog.setAttribute('aria-labelledby', 'attachment-gallery-title');

    const head = document.createElement('div');
    head.className = 'attachment-gallery-head';

    const title = document.createElement('h2');
    title.id = 'attachment-gallery-title';
    title.textContent = 'Attachments';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-button';
    close.setAttribute('aria-label', 'Close attachments');
    close.append(iconUse('i-close'));

    const summary = document.createElement('p');
    summary.className = 'attachment-gallery-summary';

    const list = document.createElement('div');
    list.className = 'inspect-attachments attachment-gallery-list';

    head.append(title, close);
    galleryDialog.append(head, summary, list);
    document.body.append(galleryDialog);

    close.addEventListener('click', () => galleryDialog.close());
    galleryDialog.addEventListener('click', event => {
        if (event.target === galleryDialog) {
            galleryDialog.close();
        }
    });
    galleryDialog.addEventListener('close', () => {
        galleryLoadToken += 1;
        revokeGalleryUrls();
        list.replaceChildren();
    });

    return galleryDialog;
}

function createGalleryCard(attachment) {
    const card = document.createElement('figure');
    card.className = 'attachment-preview-card';

    const name = attachment.name || 'Attachment';
    const url = getGalleryUrl(attachment);

    if (url && isPreviewableImage(attachment.type)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'attachment-preview-thumb';
        button.setAttribute('aria-label', `Preview ${name}`);

        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.loading = 'lazy';

        button.append(image);
        button.addEventListener('click', () => openAttachmentPreview({
            name,
            type: attachment.type,
            data: attachment.data
        }));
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

    card.append(createCaption(name, attachment));
    return card;
}

function createMissingGalleryCard(id) {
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

function createCaption(name, attachment) {
    const caption = document.createElement('figcaption');
    caption.className = 'attachment-preview-caption';

    const nameElement = document.createElement('span');
    nameElement.className = 'attachment-preview-name';
    nameElement.textContent = name;

    const meta = document.createElement('span');
    meta.className = 'attachment-preview-meta';
    meta.textContent = `${formatAttachmentType(attachment.type)} · ${formatAttachmentSize(attachment.size)}`;

    caption.append(nameElement, meta);
    return caption;
}

function getGalleryUrl(attachment) {
    if (!(attachment.data instanceof Blob)) {
        return null;
    }

    const url = URL.createObjectURL(attachment.data);
    galleryUrls.push(url);
    return url;
}

function revokeGalleryUrls() {
    for (const url of galleryUrls) {
        URL.revokeObjectURL(url);
    }
    galleryUrls = [];
}

function normalizeIds(ids) {
    if (!Array.isArray(ids)) {
        return [];
    }

    const seen = new Set();
    const result = [];

    for (const value of ids) {
        const id = String(value ?? '').trim();
        if (id && !seen.has(id)) {
            seen.add(id);
            result.push(id);
        }
    }

    return result;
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
