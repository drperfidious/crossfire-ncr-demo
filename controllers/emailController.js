/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       emailController.js
    description: Stores simulated email activity. No email is actually sent.
*/

export const EMAIL_LOG_KEY = 'crossfire-email-log-data';

export class EmailController {

    loadEmails() {
        const saved = localStorage.getItem(EMAIL_LOG_KEY);
        if (saved === null) return [];

        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved email log is not valid JSON.');
        }

        if (!Array.isArray(records)) {
            throw new TypeError('Saved email log must be an array.');
        }

        return records.filter(isRecord);
    }

    saveEmails(emails) {
        if (!Array.isArray(emails)) {
            throw new TypeError('Email log must be an array.');
        }

        localStorage.setItem(EMAIL_LOG_KEY, JSON.stringify(emails));
    }

    recordEmails(emails) {
        if (!Array.isArray(emails)) {
            throw new TypeError('Emails must be an array.');
        }

        const records = this.loadEmails();
        const seen = new Set(records.map(recordKey));
        const added = [];

        for (const email of emails) {
            if (!isRecord(email)) {
                throw new TypeError('Each email record must be an object.');
            }

            const record = {
                ...email,
                emailId: email.emailId || createEmailId()
            };
            const key = recordKey(record);

            if (seen.has(key)) {
                continue;
            }

            seen.add(key);
            records.push(record);
            added.push(record);
        }

        if (added.length > 0) {
            this.saveEmails(records);
        }

        return added;
    }
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function recordKey(email) {
    if (email.notificationId && email.userId) {
        return `${email.notificationId}:${email.userId}`;
    }

    return email.emailId || '';
}

function createEmailId() {
    if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID();
    }

    return 'email-' + Math.random().toString(16).slice(2);
}
