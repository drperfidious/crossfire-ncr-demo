/*
    author:      Randy Duquette
    date:        2026-11-08
    title:       notificationEvents.js
    description: Shared notification helper for pages to handle events related notification actions.
*/

import { Notification } from '../models/Notification.js';
import { NotificationController } from '../controllers/notificationController.js';
import { EmailController } from '../controllers/emailController.js';
import { UserAccountController } from '../controllers/userAccountController.js';
import { SubscriptionController, SUBSCRIPTION_SOURCES } from '../controllers/subscriptionController.js';
import { NCRStage, getNextAction, getStageLabel } from '../models/NCRStage.js';
import { Department, getDepartmentLabel } from '../models/Department.js';
import { EMAIL_TEMPLATE_IDS, buildEmail } from './emailTemplates.js';

const STAGE_MESSAGES = Object.freeze({
    [NCRStage.IDENTIFIED]: ncr =>
        `NCR ${ncr.NCRNumber} was created and is waiting for Engineering Review.`,
    [NCRStage.ENGINEERING_REVIEW]: ncr =>
        `NCR ${ncr.NCRNumber} moved to Engineering Review and is waiting for Purchasing / Operations.`,
    [NCRStage.REWORK_EXECUTION]: ncr =>
        `NCR ${ncr.NCRNumber} moved to Purchasing / Operations and is waiting for Quality verification.`,
    [NCRStage.VERIFICATION]: ncr =>
        `NCR ${ncr.NCRNumber} moved to Verification and is waiting for Quality closure.`,
    [NCRStage.CLOSED]: ncr =>
        `NCR ${ncr.NCRNumber} was closed and archived.`
});

// Auto-subscribe the creator of an NCR (issue #85). Call from every creation site
// AFTER the record is saved and BEFORE notifications fire — never from inside the
// notify* helpers, so a failed notification can't skip the subscription and a failed
// subscription write can't prevent the creation notice (matters for linked NCRs,
// whose stage notice fires first). Idempotent, so re-fires and a manual Watch click
// never duplicate the record; only creation auto-subscribes, so an unsubscribe
// sticks. Errors are logged, never thrown: subscription failure must not drop
// baseline delivery.
export function autoSubscribeCreator(ncr) {
    if (!ncr?.createdBy || !ncr?.NCRNumber) {
        return;
    }

    try {
        const subscriptions = new SubscriptionController();
        subscriptions.load();
        subscriptions.subscribe(ncr.createdBy, ncr.NCRNumber, SUBSCRIPTION_SOURCES.AUTO);
    } catch (error) {
        console.error('Could not auto-subscribe the NCR creator:', error);
    }
}

export function notifyNCRCreated(ncr) {
    return createStageNotification(ncr, { isNew: true });
}

export function notifyNCRStageChanged(updatedNCR, { oldStage } = {}) {
    if (oldStage && oldStage === updatedNCR?.CurrentStage) {
        return null;
    }

    return createStageNotification(updatedNCR, { isNew: false });
}

export function notifyClosureRequested(ncr) {
    requireNcr(ncr);

    const request = ncr.closureRequest;
    if (!request?.isPending) {
        return null;
    }

    const requester = getUserAccount(request.requestedBy);
    const requesterName = requester?.employee?.FullName ?? request.requestedBy;
    // Subscribers get closure-request notices too: the message is third-person, so it
    // reads correctly for people outside Quality/Admin. (Decisions stay requester-only —
    // see notifyClosureDecision.)
    const recipients = withSubscribers(
        getClosureReviewerAccounts({ excludeUserId: request.requestedBy }),
        ncr.NCRNumber
    );

    if (recipients.length === 0) {
        return null;
    }

    const message = `${requesterName} requested closure of NCR ${ncr.NCRNumber}: ${request.reasonLabel}.`;
    const notification = new Notification(
        message,
        ncr.NCRNumber,
        ncr.CurrentStage,
        'CLOSURE_REQUESTED',
        recipients.map(account => account.userId),
        buildClosureDedupeKey('CLOSURE_REQUESTED', ncr, 'reviewers')
    );

    const created = new NotificationController().createNotification(notification);
    recordSimulatedEmails(created, recipients, ncr, {
        templateId: EMAIL_TEMPLATE_IDS.CLOSURE_REQUESTED,
        data: {
            requesterName,
            reasonLabel: request.reasonLabel,
            requestNote: request.note
        }
    });

    return created;
}

export function notifyClosureDecision(ncr) {
    // Subscribers are deliberately NOT added here: the message is second-person
    // ("Your closure request…") and only makes sense for the requester (issue #85).
    requireNcr(ncr);

    const request = ncr.closureRequest;
    if (!request || request.isPending || request.requestedBy === request.decidedBy) {
        return null;
    }

    const requester = getUserAccount(request.requestedBy);
    const approved = request.isApproved;
    const event = approved ? 'CLOSURE_APPROVED' : 'CLOSURE_REJECTED';
    const message = approved
        ? `Your closure request for NCR ${ncr.NCRNumber} was approved.`
        : `Your closure request for NCR ${ncr.NCRNumber} was rejected.`;

    const notification = new Notification(
        message,
        ncr.NCRNumber,
        ncr.CurrentStage,
        event,
        [request.requestedBy],
        buildClosureDedupeKey(event, ncr, 'requester')
    );

    const created = new NotificationController().createNotification(notification);
    recordSimulatedEmails(created, requester ? [requester] : [], ncr, {
        templateId: approved
            ? EMAIL_TEMPLATE_IDS.CLOSURE_APPROVED
            : EMAIL_TEMPLATE_IDS.CLOSURE_REJECTED,
        data: {
            reasonLabel: request.reasonLabel,
            requestNote: request.note,
            decisionNote: request.decisionNote,
            continuationNcrNumber: request.continuationNcrNumber
        }
    });

    return created;
}

function createStageNotification(ncr, { isNew }) {
    requireNcr(ncr);

    const action = getNextAction(ncr.CurrentStage);
    // Subscribers are merged BEFORE the empty check so an NCR whose only audience is
    // subscribers still fires, and before the Notification is built because the
    // dedupeKey is fixed at construction.
    const recipients = withSubscribers(
        getDepartmentAccounts(action?.requiredDepartments),
        ncr.NCRNumber
    );

    if (recipients.length === 0) {
        return null;
    }

    const notification = new Notification(
        buildMessage(ncr, { isNew }),
        ncr.NCRNumber,
        ncr.CurrentStage,
        'STAGE_CHANGED',
        recipients.map(account => account.userId),
        buildDedupeKey(ncr)
    );

    const created = new NotificationController().createNotification(notification);
    recordSimulatedEmails(created, recipients, ncr, { isNew });

    return created;
}

function getDepartmentAccounts(departments) {
    if (!Array.isArray(departments) || departments.length === 0) {
        return [];
    }

    const controller = new UserAccountController();
    controller.load();

    const seen = new Set();
    const recipients = [];

    for (const account of controller.getAll()) {
        if (!account.employee || !departments.includes(account.employee.department)) {
            continue;
        }
        if (seen.has(account.userId)) {
            continue;
        }

        seen.add(account.userId);
        recipients.push(account);
    }

    return recipients;
}

// Resolves the accounts behind an NCR's subscriptions (issue #85). Skips subscribers
// whose account no longer exists. String-compared, matching the repo's id convention.
// A corrupt/missing subscription store logs and yields NO extra recipients — it must
// never drop the baseline department/reviewer notification.
function getSubscriberAccounts(ncrNumber) {
    try {
        const subscriptions = new SubscriptionController();
        subscriptions.load();

        const subscriberIds = subscriptions.getSubscribersForNcr(ncrNumber);
        if (subscriberIds.length === 0) {
            return [];
        }

        const accountController = new UserAccountController();
        accountController.load();
        const accounts = accountController.getAll();

        const resolved = [];
        for (const id of subscriberIds) {
            const account = accounts.find(candidate => String(candidate.userId) === id);
            if (account) {
                resolved.push(account);
            }
        }

        return resolved;
    } catch (error) {
        console.error('Could not read NCR subscriptions:', error);
        return [];
    }
}

// The ONE composition point for subscriber recipients: department/reviewer recipients
// first, then subscribers who aren't already listed (deduped by userId). Every notify*
// entry that should reach subscribers calls this — no per-event recipient duplication.
function withSubscribers(recipients, ncrNumber) {
    const seen = new Set(recipients.map(account => String(account.userId)));
    const merged = [...recipients];

    for (const account of getSubscriberAccounts(ncrNumber)) {
        const id = String(account.userId);
        if (seen.has(id)) {
            continue;
        }
        seen.add(id);
        merged.push(account);
    }

    return merged;
}

function getClosureReviewerAccounts({ excludeUserId = null } = {}) {
    const controller = new UserAccountController();
    controller.load();

    const seen = new Set();
    const recipients = [];

    for (const account of controller.getAll()) {
        if (excludeUserId && account.userId === excludeUserId) {
            continue;
        }
        if (!account.isAdmin && account.employee?.department !== Department.QUALITY) {
            continue;
        }
        if (seen.has(account.userId)) {
            continue;
        }

        seen.add(account.userId);
        recipients.push(account);
    }

    return recipients;
}

function getUserAccount(userId) {
    if (!userId) {
        return null;
    }

    const controller = new UserAccountController();
    controller.load();
    return controller.getByUsername(userId);
}

function recordSimulatedEmails(notification, accounts, ncr, { isNew = false, templateId = null, data = {} } = {}) {
    const emailAccounts = accounts.filter(account =>
        account.notifyByEmail === true && account.email
    );

    if (emailAccounts.length === 0) {
        return;
    }

    const selectedTemplateId = templateId
        ?? (isNew ? EMAIL_TEMPLATE_IDS.NCR_CREATED : EMAIL_TEMPLATE_IDS.NCR_STAGE_CHANGED);
    const stageLabel = getStageLabel(ncr.CurrentStage);
    const nextActionLabel = getNextAction(ncr.CurrentStage)?.label ?? 'the next action';

    const emails = emailAccounts.map(account => {
        const recipientName = account.employee?.FullName ?? account.userId;
        const template = buildEmail(selectedTemplateId, {
            recipientName,
            ncrNumber: ncr.NCRNumber,
            itemDescription: ncr.itemDescription,
            stageLabel,
            nextActionLabel,
            message: notification.message,
            ...data
        });

        return {
            notificationId: notification.notificationId,
            userId: account.userId,
            recipientName,
            to: account.email,
            from: template.from,
            templateId: selectedTemplateId,
            subject: template.subject,
            body: template.body,
            ncrNumber: ncr.NCRNumber,
            stage: ncr.CurrentStage,
            event: notification.event,
            createdAt: notification.createdAt,
            status: 'SIMULATED'
        };
    });

    new EmailController().recordEmails(emails);
}

function buildMessage(ncr, { isNew }) {
    if (isNew && ncr.CurrentStage === NCRStage.IDENTIFIED) {
        return STAGE_MESSAGES[NCRStage.IDENTIFIED](ncr);
    }

    const template = STAGE_MESSAGES[ncr.CurrentStage];
    if (template) {
        return template(ncr);
    }

    const stage = getStageLabel(ncr.CurrentStage);
    const departments = (getNextAction(ncr.CurrentStage)?.requiredDepartments ?? [])
        .map(getDepartmentLabel)
        .filter(Boolean)
        .join(' / ');

    return departments
        ? `NCR ${ncr.NCRNumber} moved to ${stage}. ${departments} is next.`
        : `NCR ${ncr.NCRNumber} moved to ${stage}.`;
}

function buildDedupeKey(ncr) {
    return `STAGE_CHANGED:${ncr.NCRNumber}:${ncr.CurrentStage}:${ncr.version ?? 0}`;
}

function buildClosureDedupeKey(event, ncr, audience) {
    return `${event}:${ncr.NCRNumber}:${ncr.version ?? 0}:${audience}`;
}

function requireNcr(ncr) {
    if (!ncr || !ncr.NCRNumber || !ncr.CurrentStage) {
        throw new TypeError('A valid NCR record is required to create a notification.');
    }
}
