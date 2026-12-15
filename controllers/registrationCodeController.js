/*
    author:      Randy Duquette
    date:        2026-12-06
    title:       registrationCodeController.js
    description: Controller for one-time registration codes used by the employee/user
                 registry flow. An admin generates a code tied to an employee (and a
                 role); the code is valid only until it expires (12h default) or is
                 consumed. The register page validates a code through this controller
                 before letting a user continue to account setup.

    Follows the same template as EmployeeController / UserAccountController: private
    #_records / #_storageKey / #_loaded, load()/seed()/getAll()/save(), production key
    "crossfire-registration-codes-data". Codes are stored as plain records (like
    drafts) rather than a dedicated model — the only derived behaviour is expiry.
*/

import { Role, normalizeRole } from '../models/Role.js';

export const DEFAULT_STORAGE_KEY = 'crossfire-registration-codes-data';

// Codes are valid for 12 hours from creation unless an admin overrides the duration.
const REGISTRATION_EXPIRY_MS = 12 * 60 * 60 * 1000;

// 8-char uppercase alphanumeric, drawn from a cryptographically-strong source. The
// excluded characters (0/O, 1/I/L) reduce transcription mistakes when an admin reads a
// code aloud or writes it down.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateCode() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);

    // 8 chars from 16 random bytes (2 bits wasted per byte is fine).
    let code = '';
    for (let i = 0; i < 8; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return code;
}

export class RegistrationCodeController {
    #_records = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            // No codes yet (fresh dev machine). Start empty rather than throwing so the
            // register page reports "invalid code" instead of crashing on an empty store.
            this.#_records = [];
            this.#_loaded = true;
            this.save();
            return this.getAll();
        }

        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved registration code data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved registration code data must be an array.');
        }

        this.#_records = records.filter(
            record => record && typeof record.code === 'string'
        );
        this.#_loaded = true;

        return this.getAll();
    }

    seed(records, { overwrite = false } = {}) {
        if (!Array.isArray(records)) {
            throw new TypeError('Seed data must be an array.');
        }

        const existingData = localStorage.getItem(this.#_storageKey);
        if (existingData !== null && !overwrite) {
            throw new Error('Registration code data already exists. Seeding would overwrite it.');
        }

        this.#_records = records.map(record => ({ ...record }));
        this.#_loaded = true;
        this.save();

        return this.getAll();
    }

    getAll() {
        this.#requireLoaded();
        return [...this.#_records];
    }

    // Case-insensitive lookup. Returns the raw record (or null when the code is unknown,
    // already used, or expired — callers decide which message to show).
    getByCode(code) {
        this.#requireLoaded();
        const target = String(code ?? '').trim().toUpperCase();
        return this.#_records.find(record => record.code === target) ?? null;
    }

    // Creates a code tied to an employee and a role (e.g. the EMPLOYEE a supervisor
    // prepped for). The code expires after durationMs (default 12h).
    create({ employeeId, role, durationMs = REGISTRATION_EXPIRY_MS } = {}) {
        this.#requireLoaded();

        if (employeeId === null || employeeId === undefined || String(employeeId).trim() === '') {
            throw new Error('A registration code must be tied to an employee.');
        }

        // Defaults the role to EMPLOYEE so an admin forget to pick one still produces a
        // usable employee account rather than throwing.
        let normalizedRole;
        try {
            normalizedRole = normalizeRole(role ?? Role.EMPLOYEE);
        } catch {
            normalizedRole = Role.EMPLOYEE;
        }

        const now = Date.now();
        const record = {
            code: this.#uniqueCode(),
            employeeId: String(employeeId),
            role: normalizedRole,
            createdAt: now,
            expiresAt: now + durationMs,
            usedAt: null
        };

        this.#_records.push(record);
        this.save();

        return record;
    }

    // Marks a code consumed the moment a user finishes account setup.
    use(code) {
        this.#requireLoaded();

        const record = this.getByCode(code);
        if (!record) {
            throw new Error(`Registration code "${code}" was not found.`);
        }
        record.usedAt = Date.now();
        this.save();

        return record;
    }

    // Removes a code entirely (admin cleanup). Idempotent.
    revoke(code) {
        this.#requireLoaded();

        const target = String(code ?? '').trim().toUpperCase();
        const before = this.#_records.length;
        this.#_records = this.#_records.filter(record => record.code !== target);

        // Persist so the deletion survives a reload — mirrors `use()`. Without this,
        // the record vanishes from memory but reappears on the next `load()`.
        this.save();

        return this.#_records.length !== before;
    }

    // A code is usable only when it exists, hasn't been used, and hasn't expired.
    static isValid(record, now = Date.now()) {
        return Boolean(
            record &&
            record.usedAt == null &&
            now < record.expiresAt
        );
    }

    static isExpired(record, now = Date.now()) {
        return Boolean(record && record.usedAt == null && now >= record.expiresAt);
    }

    #uniqueCode() {
        const existing = new Set(this.#_records.map(record => record.code));
        let code;
        do {
            code = generateCode();
        } while (existing.has(code));
        return code;
    }

    save() {
        this.#requireLoaded();

        localStorage.setItem(this.#_storageKey, JSON.stringify(this.#_records));
    }

    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load or seed registration code data before using the controller.');
        }
    }
}
