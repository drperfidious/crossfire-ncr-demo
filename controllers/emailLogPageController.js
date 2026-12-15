/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       emailLogPageController.js
    description: Displays the simulated email activity log.
*/

import { EmailController, EMAIL_LOG_KEY } from './emailController.js';
import { UserAccountController } from './userAccountController.js';

const elements = {
    message: document.getElementById('email-log-message'),
    summary: document.getElementById('email-log-summary'),
    list: document.getElementById('email-log-list')
};

initialize();

function initialize() {
    if (!requireSignedInUser()) {
        return;
    }

    renderEmails();
    window.addEventListener('storage', event => {
        if (event.key === EMAIL_LOG_KEY) {
            renderEmails();
        }
    });
}

function requireSignedInUser() {
    const user = sessionStorage.getItem('user');

    if (!user) {
        window.location.replace('./login.html');
        return false;
    }

    try {
        const controller = new UserAccountController();
        controller.load();

        if (!controller.getByUsername(user)) {
            throw new Error('Account not found.');
        }
    } catch (error) {
        console.error('Unable to verify email log access:', error);
        sessionStorage.removeItem('user');
        window.location.replace('./login.html');
        return false;
    }

    return true;
}

function renderEmails() {
    setMessage('');

    let emails;
    try {
        emails = new EmailController().loadEmails();
    } catch (error) {
        console.error('Unable to load email log:', error);
        setMessage('Unable to load the simulated email log.');
        return;
    }

    emails.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    setText(elements.summary, `${emails.length} simulated email${emails.length === 1 ? '' : 's'}`);
    elements.list.replaceChildren();

    if (emails.length === 0) {
        elements.list.append(createEmptyState());
        return;
    }

    emails.forEach((email, index) => {
        elements.list.append(createEmailEntry(email, index === 0));
    });
}

function createEmailEntry(email, open) {
    const entry = document.createElement('details');
    entry.className = 'email-log-entry';
    entry.open = open;

    const summary = document.createElement('summary');

    const heading = document.createElement('span');
    heading.className = 'email-log-entry-heading';

    const subject = document.createElement('strong');
    subject.className = 'email-log-subject';
    subject.textContent = email.subject || 'NCR update';

    const recipient = document.createElement('span');
    recipient.className = 'email-log-recipient';
    recipient.textContent = `To: ${email.recipientName || email.userId || 'Unknown user'} <${email.to || 'no email'}>`;

    const meta = document.createElement('span');
    meta.className = 'email-log-meta';
    meta.textContent = [
        email.ncrNumber,
        email.templateId,
        formatDate(email.createdAt)
    ].filter(Boolean).join(' · ');

    heading.append(subject, recipient, meta);

    const status = document.createElement('span');
    status.className = 'email-log-status';
    status.textContent = email.status || 'SIMULATED';

    summary.append(heading, status);

    const body = document.createElement('pre');
    body.className = 'email-log-body';
    body.textContent = email.body || 'No message body recorded.';

    entry.append(summary, body);
    return entry;
}

function createEmptyState() {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const title = document.createElement('strong');
    title.textContent = 'No simulated emails yet.';

    const copy = document.createElement('span');
    copy.textContent = 'Create or advance an NCR for a user with email notifications enabled.';

    empty.append(title, copy);
    return empty;
}

function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

function setMessage(message) {
    if (!elements.message) {
        return;
    }

    elements.message.textContent = message;
    elements.message.hidden = !message;
}

function setText(element, value) {
    if (element) {
        element.textContent = value;
    }
}
