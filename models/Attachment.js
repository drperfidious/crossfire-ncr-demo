/*
  author:      Randy Duquette
  date:        2026-11-09
  title:       Attachment.js
  description: File attachment metadata and in-memory Blob wrapper.
*/

export class Attachment {
    #_id;

    // Getters
    get id() {
        return this.#_id;
    }

    constructor({ id = null, name, type, size, data, uploadedAt = null, uploadedBy = null } = {}) {
        if (!(data instanceof Blob)) {
            throw new Error('Data must be a Blob.');
        }
        // We normalize some data for validation and storage behavior.
        const normalizedName = String(name ?? '').trim();
        if (!normalizedName) {
            throw new Error('Name is required.');
        }

        const normalizedType = String(type ?? data.type ?? '').trim() || 'application/octet-stream';
        const normalizedSize = Number(size ?? data.size);

        if (!Number.isSafeInteger(normalizedSize) || normalizedSize < 0) {
            throw new Error('Size must be a non-negative integer.');
        }

        this.#_id = id || this.#generateRandomId();
        this.name = normalizedName;
        this.type = normalizedType;
        this.size = normalizedSize;
        this.data = data;
        this.uploadedAt = uploadedAt || new Date().toISOString();
        this.uploadedBy = uploadedBy ? String(uploadedBy).trim() || null : null;
    }

    // Helpers

    // Metadata only, safe for JSON/localStorage.
    toJSON() {
        return {
            id: this.#_id,
            name: this.name,
            type: this.type,
            size: this.size,
            uploadedAt: this.uploadedAt,
            uploadedBy: this.uploadedBy
        };
    }

    // Full record for IndexedDB, which can store Blobs.
    toRecord() {
        return {
            ...this.toJSON(),
            data: this.data
        };
    }

    // Returns a new Attachment instance from a record object. Records are retrieved from IndexedDB
    static fromRecord(record) {
        if (record === null || typeof record !== 'object' || Array.isArray(record)) {
            throw new TypeError('Attachment record must be an object.');
        }

        return new Attachment(record);
    }

    #generateRandomId() {
        if (globalThis.crypto?.randomUUID) {
            return globalThis.crypto.randomUUID();
        }

        return Math.random().toString(36).substring(2, 15) +
            Math.random().toString(36).substring(2, 15);
    }
}
