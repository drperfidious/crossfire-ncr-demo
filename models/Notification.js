/*
  author:      Randy Duquette
  date:        2026-11-08
  title:       Notification.js
  description: Model for NCR notifications and their per-user read state.
*/

export class Notification {

    // Backing fields
    #_notificationId;
    #_dedupeKey;
    #_createdAt;

    #_ncrNumber;
    #_stage;
    #_event;
    #_message;
    #_recipients = [];
    #_readBy = [];


    // Getters
    get notificationId() {
        return this.#_notificationId;
    }

    get dedupeKey() {
        return this.#_dedupeKey;
    }

    get createdAt() {
        return this.#_createdAt;
    }

    get ncrNumber() {
        return this.#_ncrNumber;
    }

    get stage() {
        return this.#_stage;
    }

    get event() {
        return this.#_event;
    }

    get message() {
        return this.#_message;
    }

    get recipients() {
        return [...this.#_recipients];
    }

    get readBy() {
        return [...this.#_readBy];
    }

    // Constructor
    constructor(
        message,
        ncrNumber,
        stage,
        event,
        recipients,
        dedupeKey = null,
        { notificationId = null, createdAt = null, readBy = [] } = {}
    ){
        this.#_message = message;
        this.#_ncrNumber = ncrNumber;
        this.#_stage = stage;
        this.#_event = event;
        this.#_recipients = this.#normalizeRecipients(recipients);
        this.#_readBy = this.#normalizeReadBy(readBy);

        this.#_notificationId = notificationId || this.#generateNotificationId();
        this.#_createdAt = createdAt || new Date().toISOString();
        this.#_dedupeKey = dedupeKey || this.#buildDedupeKey();
    }

    // Methods
    markRead(userId) {
        const id = String(userId ?? '').trim();
        if (!id || this.#_readBy.includes(id)) {
            return false;
        }

        this.#_readBy.push(id);
        return true;
    }

    isReadBy(userId) {
        return this.#_readBy.includes(String(userId ?? '').trim());
    }

    toJSON() {
        return {
            notificationId: this.#_notificationId,
            ncrNumber: this.#_ncrNumber,
            stage: this.#_stage,
            event: this.#_event,
            message: this.#_message,
            recipients: [...this.#_recipients],
            createdAt: this.#_createdAt,
            dedupeKey: this.#_dedupeKey,
            readBy: [...this.#_readBy]
        };
    }

    static fromJSON(data) {
        if (data === null || typeof data !== 'object' || Array.isArray(data)) {
            throw new TypeError('Notification data must be an object.');
        }

        return new Notification(
            data.message,
            data.ncrNumber,
            data.stage,
            data.event,
            data.recipients,
            data.dedupeKey,
            {
                notificationId: data.notificationId,
                createdAt: data.createdAt,
                readBy: data.readBy
            }
        );
    }

    // Helpers
    #generateNotificationId() {
        if (globalThis.crypto?.randomUUID) {
            return globalThis.crypto.randomUUID();
        }
        return 'notif-' + Math.random().toString(16).slice(2); // Fallback for device envs without crypto.randomUUID
    }

    // Dedupe is an id that checks if a notif was already sent to a user so they don't get spammed with things they already got
    #buildDedupeKey() {
        const recipientKey = this.#_recipients
            .map(recipient => this.#getRecipientKey(recipient))
            .sort()
            .join(',');

        return [this.#_ncrNumber, this.#_stage, this.#_event, recipientKey].join('|');
    }

    #normalizeRecipients(recipients) {
        if (!Array.isArray(recipients)) {
            return [];
        }

        const seen = new Set();
        const normalized = [];

        for (const recipient of recipients) {
            const key = this.#getRecipientKey(recipient);
            if (!key || seen.has(key)) {
                continue;
            }

            seen.add(key);
            normalized.push(recipient);
        }

        return normalized;
    }

    #normalizeReadBy(readBy) {
        if (!Array.isArray(readBy)) {
            return [];
        }

        const seen = new Set();
        const normalized = [];

        for (const userId of readBy) {
            const id = String(userId ?? '').trim();
            if (!id || seen.has(id)) {
                continue;
            }

            seen.add(id);
            normalized.push(id);
        }

        return normalized;
    }

    #getRecipientKey(recipient) {
        if (recipient && typeof recipient === 'object') {
            return String(recipient.userId ?? recipient.id ?? recipient).trim();
        }

        return String(recipient ?? '').trim();
    }
}
