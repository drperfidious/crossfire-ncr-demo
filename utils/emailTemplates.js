/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       emailTemplates.js
    description: Plain-text email templates used by the simulated email log.
*/

export const EMAIL_TEMPLATE_IDS = Object.freeze({
    NCR_CREATED: 'NCR_CREATED',
    NCR_STAGE_CHANGED: 'NCR_STAGE_CHANGED',
    CLOSURE_REQUESTED: 'CLOSURE_REQUESTED',
    CLOSURE_APPROVED: 'CLOSURE_APPROVED',
    CLOSURE_REJECTED: 'CLOSURE_REJECTED'
});

const FROM = 'Crossfire NCR <no-reply@crossfire.local>';

export function buildEmail(templateId, data) {
    const builders = {
        [EMAIL_TEMPLATE_IDS.NCR_CREATED]: buildNcrCreated,
        [EMAIL_TEMPLATE_IDS.NCR_STAGE_CHANGED]: buildNcrStageChanged,
        [EMAIL_TEMPLATE_IDS.CLOSURE_REQUESTED]: buildClosureRequested,
        [EMAIL_TEMPLATE_IDS.CLOSURE_APPROVED]: buildClosureApproved,
        [EMAIL_TEMPLATE_IDS.CLOSURE_REJECTED]: buildClosureRejected
    };

    const builder = builders[templateId];
    if (!builder) {
        throw new Error(`Unknown email template: ${templateId}`);
    }

    return {
        from: FROM,
        ...builder(data)
    };
}

function buildNcrCreated(data) {
    return {
        subject: `New NCR ${data.ncrNumber} is waiting for ${data.nextActionLabel}`,
        body: buildBody(data)
    };
}

function buildNcrStageChanged(data) {
    return {
        subject: `NCR ${data.ncrNumber} moved to ${data.stageLabel}`,
        body: buildBody(data)
    };
}

function buildClosureRequested(data) {
    return {
        subject: `Closure requested for NCR ${data.ncrNumber}`,
        body: buildClosureBody(data)
    };
}

function buildClosureApproved(data) {
    return {
        subject: `Closure approved for NCR ${data.ncrNumber}`,
        body: buildClosureBody(data)
    };
}

function buildClosureRejected(data) {
    return {
        subject: `Closure rejected for NCR ${data.ncrNumber}`,
        body: buildClosureBody(data)
    };
}

function buildBody(data) {
    const lines = [
        `Hi ${data.recipientName || 'there'},`,
        '',
        data.message,
        '',
        `NCR: ${data.ncrNumber}`,
        data.itemDescription ? `Item: ${data.itemDescription}` : null,
        `Current stage: ${data.stageLabel}`,
        `Next action: ${data.nextActionLabel}`,
        '',
        'You are receiving this because email notifications are enabled for your Crossfire account.',
        '',
        '— Crossfire NCR'
    ];

    return lines.filter(line => line !== null).join('\n');
}

function buildClosureBody(data) {
    const lines = [
        `Hi ${data.recipientName || 'there'},`,
        '',
        data.message,
        '',
        `NCR: ${data.ncrNumber}`,
        data.itemDescription ? `Item: ${data.itemDescription}` : null,
        `Current stage: ${data.stageLabel}`,
        data.reasonLabel ? `Reason: ${data.reasonLabel}` : null,
        data.requesterName ? `Requested by: ${data.requesterName}` : null,
        data.requestNote ? `Request note: ${data.requestNote}` : null,
        data.decisionNote ? `Decision note: ${data.decisionNote}` : null,
        data.continuationNcrNumber ? `Continuation NCR: ${data.continuationNcrNumber}` : null,
        '',
        'You are receiving this because email notifications are enabled for your Crossfire account.',
        '',
        '— Crossfire NCR'
    ];

    return lines.filter(line => line !== null).join('\n');
}
