/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       attachmentCleanup.js
    description: Deletes stored attachment blobs only when no record still references them.
*/

import { AttachmentController } from '../controllers/attachmentController.js';
import { DRAFTS_KEY } from '../controllers/draftController.js';
import { DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from '../controllers/ncrController.js';

export function isAttachmentReferenced(id) {
    const attachmentId = String(id ?? '').trim();
    if (!attachmentId) {
        return false;
    }

    const ncrs = readRecords(NCR_STORAGE_KEY);
    const drafts = readRecords(DRAFTS_KEY);

    // If either store cannot be read, keep the blob rather than risking data loss.
    if (ncrs === null || drafts === null) {
        return true;
    }

    return [...ncrs, ...drafts].some(record =>
        Array.isArray(record.attachments) && record.attachments.includes(attachmentId)
    );
}

export async function deleteAttachmentsIfUnreferenced(ids, controller = new AttachmentController()) {
    const attachmentIds = normalizeIds(ids);
    const deleted = [];
    const referenced = [];
    const failed = [];

    for (const id of attachmentIds) {
        if (isAttachmentReferenced(id)) {
            referenced.push(id);
            continue;
        }

        try {
            await controller.deleteAttachmentById(id);
            deleted.push(id);
        } catch (error) {
            console.error('Error deleting attachment:', error);
            failed.push(id);
        }
    }

    return { deleted, referenced, failed };
}

function readRecords(storageKey) {
    const saved = localStorage.getItem(storageKey);
    if (saved === null) {
        return [];
    }

    try {
        const records = JSON.parse(saved);
        return Array.isArray(records) ? records : null;
    } catch (error) {
        console.error(`Unable to read attachment references from ${storageKey}:`, error);
        return null;
    }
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
