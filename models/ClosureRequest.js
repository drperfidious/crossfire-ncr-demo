/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       ClosureRequest.js
    description: Pending/decided closure request attached to an NCR.
*/

export const ClosureRequestStatus = Object.freeze({
    PENDING: 'PENDING',
    APPROVED: 'APPROVED',
    REJECTED: 'REJECTED'
});

export const ClosureRequestReason = Object.freeze({
    DUPLICATE: 'DUPLICATE',
    INVALID: 'INVALID',
    SUPERSEDED: 'SUPERSEDED',
    OTHER: 'OTHER'
});

export const ClosureRequestReasonLabels = Object.freeze({
    [ClosureRequestReason.DUPLICATE]: 'Duplicate NCR',
    [ClosureRequestReason.INVALID]: 'Invalid NCR',
    [ClosureRequestReason.SUPERSEDED]: 'Superseded by another NCR',
    [ClosureRequestReason.OTHER]: 'Other'
});

export const ClosureRequestStatusLabels = Object.freeze({
    [ClosureRequestStatus.PENDING]: 'Pending review',
    [ClosureRequestStatus.APPROVED]: 'Approved',
    [ClosureRequestStatus.REJECTED]: 'Rejected'
});

const VALID_REASONS = new Set(Object.values(ClosureRequestReason));
const VALID_STATUSES = new Set(Object.values(ClosureRequestStatus));

export class ClosureRequest {

    constructor({
        requestedBy,
        requestedAt = null,
        reason,
        note = null,
        status = ClosureRequestStatus.PENDING,
        decidedBy = null,
        decidedAt = null,
        decisionNote = null,
        continuationNcrNumber = null
    } = {}) {
        this.requestedBy = requiredString(requestedBy, 'Requested by');
        this.requestedAt = dateString(requestedAt) ?? new Date().toISOString();
        this.reason = normalizeReason(reason);
        this.note = nullableString(note);
        this.status = normalizeStatus(status);
        this.decidedBy = nullableString(decidedBy);
        this.decidedAt = dateString(decidedAt);
        this.decisionNote = nullableString(decisionNote);
        this.continuationNcrNumber = nullableString(continuationNcrNumber);

        if (this.status === ClosureRequestStatus.PENDING) {
            this.decidedBy = null;
            this.decidedAt = null;
            this.decisionNote = null;
            this.continuationNcrNumber = null;
        } else {
            if (!this.decidedBy) {
                throw new Error('A decided closure request requires a decided-by user.');
            }
            if (!this.decidedAt) {
                this.decidedAt = new Date().toISOString();
            }
        }

        if (this.status !== ClosureRequestStatus.APPROVED) {
            this.continuationNcrNumber = null;
        }
    }

    get isPending() {
        return this.status === ClosureRequestStatus.PENDING;
    }

    get isApproved() {
        return this.status === ClosureRequestStatus.APPROVED;
    }

    get isRejected() {
        return this.status === ClosureRequestStatus.REJECTED;
    }

    get statusLabel() {
        return ClosureRequestStatusLabels[this.status] ?? this.status;
    }

    get reasonLabel() {
        return getClosureRequestReasonLabel(this.reason);
    }

    approve({
        decidedBy,
        decisionNote = null,
        continuationNcrNumber = null,
        decidedAt = null
    } = {}) {
        return this.#decide(ClosureRequestStatus.APPROVED, {
            decidedBy,
            decisionNote,
            continuationNcrNumber,
            decidedAt
        });
    }

    reject({ decidedBy, decisionNote = null, decidedAt = null } = {}) {
        return this.#decide(ClosureRequestStatus.REJECTED, {
            decidedBy,
            decisionNote,
            decidedAt
        });
    }

    toJSON() {
        return {
            requestedBy: this.requestedBy,
            requestedAt: this.requestedAt,
            reason: this.reason,
            note: this.note,
            status: this.status,
            decidedBy: this.decidedBy,
            decidedAt: this.decidedAt,
            decisionNote: this.decisionNote,
            continuationNcrNumber: this.continuationNcrNumber
        };
    }

    static fromJSON(data) {
        if (data === null || data === undefined) {
            return null;
        }

        if (data instanceof ClosureRequest) {
            return data;
        }

        if (typeof data !== 'object' || Array.isArray(data)) {
            throw new TypeError('Closure request data must be an object.');
        }

        return new ClosureRequest(data);
    }

    #decide(status, { decidedBy, decisionNote, continuationNcrNumber, decidedAt }) {
        if (!this.isPending) {
            throw new Error('This closure request has already been decided.');
        }

        this.status = status;
        this.decidedBy = requiredString(decidedBy, 'Decided by');
        this.decidedAt = dateString(decidedAt) ?? new Date().toISOString();
        this.decisionNote = nullableString(decisionNote);
        this.continuationNcrNumber = status === ClosureRequestStatus.APPROVED
            ? nullableString(continuationNcrNumber)
            : null;

        return this;
    }
}

export function getClosureRequestReasonLabel(value) {
    return ClosureRequestReasonLabels[value] ?? 'Unknown reason';
}

function normalizeReason(value) {
    const reason = requiredString(value, 'Closure reason').toUpperCase();
    if (!VALID_REASONS.has(reason)) {
        throw new Error(`Invalid closure reason: ${value}`);
    }
    return reason;
}

function normalizeStatus(value) {
    const status = requiredString(value, 'Closure request status').toUpperCase();
    if (!VALID_STATUSES.has(status)) {
        throw new Error(`Invalid closure request status: ${value}`);
    }
    return status;
}

function requiredString(value, label) {
    const normalized = nullableString(value);
    if (!normalized) {
        throw new Error(`${label} is required.`);
    }
    return normalized;
}

function nullableString(value) {
    if (value === null || value === undefined) {
        return null;
    }

    const normalized = String(value).trim();
    return normalized || null;
}

function dateString(value) {
    if (value === null || value === undefined || value === '') {
        return null;
    }

    return String(value);
}
