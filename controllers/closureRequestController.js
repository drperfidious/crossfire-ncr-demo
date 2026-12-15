/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       closureRequestController.js
    description: Controller for managing NCR closure requests (for Engineering, Purchasing, Ops)

    Quality/Admin can approve or reject closure requests, while other departments can only view them.

    Admin will skip this; they can close without request

    Quality can close so long as the NCR is not in ENG_REVIEW, EXECUTION, VERIFICATION stages.

    ENG_REVIEW: The NCR is already reviewd by engineering, should not allow closure without request.
    EXECUTION: The NCR is being acted upon, should not allow closure without request.
    VERIFICATION: The NCR is being verified, normal life cycle should be followed by verifying the investigation and closing normally.
*/

import { NCRController } from './ncrController.js';
import { notifyClosureDecision, notifyClosureRequested, notifyNCRStageChanged } from '../utils/notificationEvents.js';

export class ClosureRequestController {

    createClosureRequest(ncr, account, reason, note = null) {
        if (!ncr) {
            throw new Error('NCR is required to create a closure request.');
        }

        if (!account) {
            throw new Error('Account is required to create a closure request.');
        }

        if (!reason || String(reason).trim() === '') {
            throw new Error('Reason is required to create a closure request and cannot be left blank.');
        }

        if (!ncr.canRequestClosure(account)) {
            throw new Error(`You cannot request closure for NCR ${ncr.NCRNumber}.`);
        }

        const controller = new NCRController();
        controller.load();

        const updated = controller.requestClosure(ncr.NCRNumber, {
            requestedBy: account.userId,
            reason: String(reason).trim(),
            note,
            expectedVersion: Number(ncr.version) || 0
        });

        try {
            notifyClosureRequested(updated);
        } catch (error) {
            console.error('Error creating closure request notification:', error);
        }

        return updated;
    }

    closeDirectly(ncr, account, { note = null } = {}) {
        this.#requireDirectCloseTarget(ncr, account);

        const trimmedNote = String(note ?? '').trim();
        if (!trimmedNote) {
            throw new Error('A note is required when closing an NCR without a request.');
        }

        const controller = new NCRController();
        controller.load();

        const updated = controller.closeDirectly(ncr.NCRNumber, {
            closedBy: account.userId,
            note: trimmedNote,
            expectedVersion: Number(ncr.version) || 0
        });

        // Fire the generic CLOSED stage notice (subscribers watch closure too).
        // Separate try so a notification failure never undoes the saved closure.
        try {
            notifyNCRStageChanged(updated);
        } catch (error) {
            console.error('Error creating closure notification:', error);
        }

        return updated;
    }

    approveClosureRequest(ncr, account, { decisionNote = null, continuationNcrNumber = null } = {}) {
        this.#requireDecisionTarget(ncr, account, 'approve');

        const controller = new NCRController();
        controller.load();

        const result = controller.approveClosureRequest(ncr.NCRNumber, {
            decidedBy: account.userId,
            decisionNote,
            continuationNcrNumber,
            expectedVersion: Number(ncr.version) || 0
        });

        try {
            notifyClosureDecision(result.ncr);
        } catch (error) {
            console.error('Error creating closure decision notification:', error);
        }

        // The NCR moved to CLOSED — fire the generic stage notice too (subscribers
        // watch closure; the personal decision notice above stays requester-only).
        try {
            notifyNCRStageChanged(result.ncr);
        } catch (error) {
            console.error('Error creating closure stage notification:', error);
        }

        return result;
    }

    rejectClosureRequest(ncr, account, { decisionNote = null } = {}) {
        this.#requireDecisionTarget(ncr, account, 'reject');

        const note = String(decisionNote ?? '').trim();
        if (!note) {
            throw new Error('A decision note is required when rejecting a closure request.');
        }

        const controller = new NCRController();
        controller.load();

        const updated = controller.rejectClosureRequest(ncr.NCRNumber, {
            decidedBy: account.userId,
            decisionNote: note,
            expectedVersion: Number(ncr.version) || 0
        });

        try {
            notifyClosureDecision(updated);
        } catch (error) {
            console.error('Error creating closure decision notification:', error);
        }

        return updated;
    }

    #requireDecisionTarget(ncr, account, action) {
        if (!ncr) {
            throw new Error('NCR is required to decide a closure request.');
        }

        if (!account) {
            throw new Error('Account is required to decide a closure request.');
        }

        if (!ncr.canDecideClosure(account)) {
            throw new Error(`You cannot ${action} the closure request for NCR ${ncr.NCRNumber}.`);
        }
    }

    #requireDirectCloseTarget(ncr, account) {
        if (!ncr) {
            throw new Error('NCR is required to close a record.');
        }

        if (!account) {
            throw new Error('Account is required to close a record.');
        }

        if (!ncr.canCloseDirectly(account)) {
            throw new Error(`You cannot close NCR ${ncr.NCRNumber} without a closure request.`);
        }
    }
}
