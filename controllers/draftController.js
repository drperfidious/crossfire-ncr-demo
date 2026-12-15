/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       draftController.js
    description: Controller for managing NCR drafts in localStorage
*/

import { NCRStage } from '../models/NCRStage.js';
import { normalizeEmployeeIds, isSameEmployeeId } from '../models/Employee.js';

export const DRAFTS_KEY = 'crossfire-ncr-drafts-data';

export const DRAFT_KIND = Object.freeze({
    CREATE: 'CREATE',
    STAGE_ACTION: 'STAGE_ACTION'
});

export class DraftController {

    // Functions copied and adapted from NCRController for draft management
    // See the NCRController for more details on the original functions

    loadDrafts() {
        const savedDrafts = localStorage.getItem(DRAFTS_KEY);

        if (savedDrafts === null) {
            return [];
        }

        const drafts = JSON.parse(savedDrafts);

        if (!Array.isArray(drafts)) {
            throw new TypeError('Saved drafts must be an array.');
        }

        return drafts
            .map(draft => this.#normalizeDraft(draft))
            .filter(Boolean);
    }

    getById(draftId) {
        return this.loadDrafts().find(draft => draft.draftId === draftId) ?? null;
    }

    findStageDraft(ncrNumber, stage) {
        return this.loadDrafts().find(draft =>
            draft.kind === DRAFT_KIND.STAGE_ACTION &&
            String(draft.ncrNumber) === String(ncrNumber) &&
            draft.currentStage === stage
        ) ?? null;
    }

    isEmployeeLinked(draft, employeeId) {
        return Boolean(draft && Array.isArray(draft.employees) &&
            draft.employees.some(id => isSameEmployeeId(id, employeeId)));
    }

    linkEmployee(draftId, employeeId) {
        const draft = this.getById(draftId);

        if (!draft) {
            throw new Error(`Draft ${draftId} was not found.`);
        }

        const employees = normalizeEmployeeIds(draft.employees);
        if (!employees.some(id => isSameEmployeeId(id, employeeId))) {
            employees.push(employeeId);
        }

        return this.update(draftId, { employees });
    }

    create(data) {
        if (data === null || typeof data !== 'object' || Array.isArray(data)) {
            throw new TypeError('Draft data must be an object.');
        }

        const normalized = this.#normalizeDraft(data);
        const draft = {
            ...normalized,
            draftId: normalized.draftId ?? this.#createDraftId(),
            savedAt: new Date().toISOString(),
            employees: normalizeEmployeeIds(normalized.employees)
        };

        const drafts = this.loadDrafts();
        drafts.push(draft);
        this.saveDrafts(drafts);

        return draft;
    }

    saveDraft(draft) {
        return this.create(draft);
    }

    update(draftId, changes) {
        const drafts = this.loadDrafts();
        const index = drafts.findIndex(draft => draft.draftId === draftId);

        if (index === -1) {
            throw new Error(`Draft ${draftId} was not found.`);
        }

        const updatedDraft = this.#normalizeDraft({
            ...drafts[index],
            ...changes,
            draftId,
            savedAt: new Date().toISOString()
        });
        updatedDraft.employees = normalizeEmployeeIds(updatedDraft.employees);
        drafts[index] = updatedDraft;
        this.saveDrafts(drafts);
        return updatedDraft;
    }

    delete(draftId) {
        const drafts = this.loadDrafts();
        const remainingDrafts = drafts.filter(draft => draft.draftId !== draftId);

        if (remainingDrafts.length === drafts.length) {
            return false;
        }

        this.saveDrafts(remainingDrafts);
        return true;
    }

    saveDrafts(drafts) {
        if (!Array.isArray(drafts)) {
            throw new TypeError('Drafts must be an array.');
        }

        localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    }

    #normalizeDraft(draft) {
        if (draft === null || typeof draft !== 'object' || Array.isArray(draft)) {
            return null;
        }

        return {
            ...draft,
            kind: draft.kind ?? (draft.ncrNumber ? DRAFT_KIND.STAGE_ACTION : DRAFT_KIND.CREATE),
            currentStage: draft.currentStage ?? NCRStage.IDENTIFIED,
            employees: normalizeEmployeeIds(draft.employees)
        };
    }

    #createDraftId() {
        if (globalThis.crypto?.randomUUID) {
            return globalThis.crypto.randomUUID();
        }

        return `draft-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
}
