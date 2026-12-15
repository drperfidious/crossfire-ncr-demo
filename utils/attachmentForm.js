/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       attachmentForm.js

    description: 
    This helper keeps the create and edit pages from repeating the same attachment
    code. It owns three groups of files:

    - savedAttachments: already stored in IndexedDB
    - pendingFiles: selected in the browser but not uploaded yet
    - missingAttachmentIds: referenced by the record, but no blob exists locally

    Files are only uploaded during prepareSave(). That gives the page controller
    a chance to save the NCR/draft first and roll back the upload if saving fails.
*/
import { AttachmentController } from '../controllers/attachmentController.js';
import {
    formatAttachmentSize,
    formatAttachmentType,
    isPreviewableImage
} from './attachmentUtils.js';
import { openAttachmentPreview } from './attachmentViewer.js';
import { deleteAttachmentsIfUnreferenced } from './attachmentCleanup.js';


export class AttachmentForm {
    #controller;
    #fileInput;
    #list;
    #itemTemplate;
    #emptyStatePrototype;
    #uploaderUserId;
    #onChange;

    #savedAttachments = [];
    #pendingFiles = [];
    #removedAttachmentIds = new Set();
    #missingAttachmentIds = [];
    #thumbnailUrls = [];
    #loadPromise = Promise.resolve();
    #saveInProgress = false;

    constructor({
        controller = new AttachmentController(),
        input,
        button,
        list,
        template,
        uploadedBy = null,
        onChange = null
    } = {}) {
        if (!input || !button || !list || !template) {
            throw new TypeError('Attachment form elements are required.');
        }

        this.#controller = controller;
        this.#fileInput = input;
        this.#list = list;
        this.#itemTemplate = template;
        this.#uploaderUserId = uploadedBy;
        this.#onChange = onChange;

        // The HTML already contains a "No files attached yet" item. Keep a copy before the first render clears the list, then reuse that copy later.
        this.#emptyStatePrototype = list.querySelector('.attachment-empty')?.cloneNode(true) ?? null;

        // fileInput is the html page's input[type=file] element, but we hide it and let the user click the button instead. 
        // When the button is clicked, we trigger a click on the hidden file input. When the user selects files, we handle them in #handleSelectedFiles().
        button.addEventListener('click', () => this.#fileInput.click());
        input.addEventListener('change', () => this.#handleSelectedFiles());
        window.addEventListener('pagehide', () => this.#revokeThumbnailUrls());

        this.#render();
    }

    /*
        Loads attachments from IndexedDB using the IDs stored on the NCR/draft.
        IDs that no longer have a blob are kept so the UI can show them as missing.
    */
    load(ids = []) {
        this.#loadPromise = this.#loadAttachments(ids);
        return this.#loadPromise;
    }

    async #loadAttachments(ids) {
        const attachmentIds = normalizeIds(ids);

        if (attachmentIds.length === 0) {
            this.#savedAttachments = [];
            this.#missingAttachmentIds = [];
            this.#render();
            return;
        }

        try {
            this.#savedAttachments = await this.#controller.getAttachmentsByIds(attachmentIds);
            const foundIds = new Set(this.#savedAttachments.map(attachment => attachment.id));
            this.#missingAttachmentIds = attachmentIds.filter(id => !foundIds.has(id));
        } catch (error) {
            console.error('Error loading attachments:', error);
            this.#savedAttachments = [];
            this.#missingAttachmentIds = attachmentIds;
        }

        this.#render();
    }

    /*
        Uploads pending files and returns a save transaction:

        - attachmentIds: put these IDs on the NCR or draft
        - commit(): call after the record save succeeds
        - rollback(): call if the record save fails

        Nothing is deleted from IndexedDB until commit() runs. That way an
        existing attachment survives if the user cancels or the save fails.
    */
    async prepareSave() {
        if (this.#saveInProgress) {
            throw new Error('An attachment save is already in progress.');
        }

        this.#saveInProgress = true;

        try {
            // A draft's attachments may still be loading when the user saves.
            // Wait for that read so we do not overwrite the draft with an empty list.
            await this.#loadPromise;

            const uploadedAttachments = await this.#uploadPendingFiles();

            return {
                attachmentIds: normalizeIds([
                    ...this.#savedAttachments.map(attachment => attachment.id),
                    ...this.#missingAttachmentIds,
                    ...uploadedAttachments.map(attachment => attachment.id)
                ]),

                commit: async () => {
                    try {
                        this.#savedAttachments.push(...uploadedAttachments);
                        this.#pendingFiles = [];
                        this.#render();

                        // The record no longer references these IDs, so their blobs can go.
                        await this.#deleteRemovedAttachments();
                    } finally {
                        this.#saveInProgress = false;
                    }
                },

                rollback: async () => {
                    try {
                        // Only remove files uploaded for this save attempt. Keep pending
                        // files in the form so the user can retry.
                        await this.#deleteUploadedAttachments(uploadedAttachments);
                    } finally {
                        this.#saveInProgress = false;
                    }
                }
            };
        } catch (error) {
            this.#saveInProgress = false;
            throw error;
        }
    }

    #render() {
        this.#revokeThumbnailUrls();
        this.#list.replaceChildren();

        const hasAnythingToShow =
            this.#savedAttachments.length > 0 ||
            this.#pendingFiles.length > 0 ||
            this.#missingAttachmentIds.length > 0;

        if (!hasAnythingToShow) {
            this.#list.append(this.#createEmptyState());
            return;
        }

        for (const attachment of this.#savedAttachments) {
            this.#list.append(this.#createAttachmentItem({
                name: attachment.name,
                meta: `${formatAttachmentType(attachment.type)} · ${formatAttachmentSize(attachment.size)}`,
                preview: isPreviewableImage(attachment.type)
                    ? { type: attachment.type, data: attachment.data }
                    : null,
                onRemove: () => this.#removeSavedAttachment(attachment.id)
            }));
        }

        for (const id of this.#missingAttachmentIds) {
            this.#list.append(this.#createAttachmentItem({
                name: 'File unavailable',
                meta: 'Missing from this browser',
                onRemove: () => this.#removeMissingAttachment(id)
            }));
        }

        for (const file of this.#pendingFiles) {
            this.#list.append(this.#createAttachmentItem({
                name: file.name,
                meta: `${formatAttachmentType(file.type)} · ${formatAttachmentSize(file.size)}`,
                preview: isPreviewableImage(file.type)
                    ? { type: file.type, data: file }
                    : null,
                onRemove: () => this.#removePendingFile(file)
            }));
        }
    }

    #handleSelectedFiles() {
        const files = Array.from(this.#fileInput.files ?? []);

        if (files.length > 0) {
            this.#pendingFiles.push(...files);
            this.#render();
            this.#onChange?.();
        }

        // Clearing the input lets the user select the same file again later.
        this.#fileInput.value = '';
    }

    async #uploadPendingFiles() {
        const uploadedAttachments = [];

        try {
            // Sequential uploads make rollback straightforward: we always know
            // exactly which attachments succeeded before the failure.
            for (const file of this.#pendingFiles) {
                const attachment = await this.#controller.saveAttachment(file, {
                    uploadedBy: this.#uploaderUserId
                });
                uploadedAttachments.push(attachment);
            }
        } catch (error) {
            await this.#deleteUploadedAttachments(uploadedAttachments);
            throw error;
        }

        return uploadedAttachments;
    }

    #removeSavedAttachment(id) {
        this.#savedAttachments = this.#savedAttachments.filter(attachment => attachment.id !== id);
        this.#removedAttachmentIds.add(id);
        this.#render();
        this.#onChange?.();
    }

    #removeMissingAttachment(id) {
        this.#missingAttachmentIds = this.#missingAttachmentIds.filter(attachmentId => attachmentId !== id);
        this.#removedAttachmentIds.add(id);
        this.#render();
        this.#onChange?.();
    }

    #removePendingFile(file) {
        this.#pendingFiles = this.#pendingFiles.filter(pendingFile => pendingFile !== file);
        this.#render();
        this.#onChange?.();
    }

    /*
        Called only after the NCR/draft has been saved successfully. If deleting
        a blob fails, log it and keep the ID in the set so a later save can retry.
    */
    async #deleteRemovedAttachments() {
        const { deleted, referenced } = await deleteAttachmentsIfUnreferenced(
            [...this.#removedAttachmentIds],
            this.#controller
        );

        for (const id of [...deleted, ...referenced]) {
            this.#removedAttachmentIds.delete(id);
        }
    }

    /*
        Used only for rollback. Cleanup failures are logged rather than thrown,
        because the original save error is the more useful error for the caller.
    */
    async #deleteUploadedAttachments(attachments) {
        await Promise.all(attachments.map(async attachment => {
            try {
                await this.#controller.deleteAttachmentById(attachment.id);
            } catch (error) {
                console.error('Error rolling back attachment upload:', error);
            }
        }));
    }

    /*
        The <template> in the HTML is never displayed directly. Clone its content
        to make a fresh row, fill in the file information, and attach the remove
        action. cloneNode(true) copies the row and all of its children.
    */
    #createAttachmentItem({ name, meta, preview = null, onRemove }) {
        const fragment = this.#itemTemplate.content.cloneNode(true);
        const nameElement = fragment.querySelector('.attachment-item-name');
        const metaElement = fragment.querySelector('.attachment-item-meta');
        const removeButton = fragment.querySelector('.attachment-remove');
        const icon = fragment.querySelector('.attachment-item-icon');

        if (!nameElement || !metaElement || !removeButton || !icon) {
            throw new Error('Attachment item template is missing required elements.');
        }

        nameElement.textContent = name;
        metaElement.textContent = meta;
        removeButton.setAttribute('aria-label', `Remove ${name}`);
        removeButton.addEventListener('click', onRemove);

        if (preview && preview.data instanceof Blob) {
            const thumbnailUrl = URL.createObjectURL(preview.data);
            this.#thumbnailUrls.push(thumbnailUrl);

            // This is intentionally a span with role="button", not a real
            // <button>. Edit pages disable entire fieldsets for read-only stages,
            // which would also disable a native button. Preview should still work
            // when the surrounding form fields are locked.
            const thumbnail = document.createElement('span');
            thumbnail.className = 'attachment-item-thumb';
            thumbnail.setAttribute('role', 'button');
            thumbnail.setAttribute('tabindex', '0');
            thumbnail.setAttribute('aria-label', `Preview ${name}`);

            const image = document.createElement('img');
            image.src = thumbnailUrl;
            image.alt = '';
            image.loading = 'lazy';

            const openPreview = () => openAttachmentPreview({
                name,
                type: preview.type,
                data: preview.data
            });

            thumbnail.append(image);
            thumbnail.addEventListener('click', openPreview);
            thumbnail.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openPreview();
                }
            });

            icon.replaceWith(thumbnail);
        }

        return fragment;
    }

    #revokeThumbnailUrls() {
        for (const url of this.#thumbnailUrls) {
            URL.revokeObjectURL(url);
        }
        this.#thumbnailUrls = [];
    }

    #createEmptyState() {
        if (this.#emptyStatePrototype) {
            return this.#emptyStatePrototype.cloneNode(true);
        }

        // Fallback if the page does not include the empty-state markup.
        const item = document.createElement('li');
        item.className = 'attachment-empty';
        item.textContent = 'No files attached yet.';
        return item;
    }
}

// Remove duplicates and ignore empty IDs before asking IndexedDB for records.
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