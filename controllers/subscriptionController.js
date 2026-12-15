/*
    author:      Randy Duquette
    date:        2026-12-07
    title:       subscriptionController.js
    description: Controller for NCR subscriptions (issue #85). Lets any signed-in user
                 subscribe to updates on an NCR they are not linked to (department/owner),
                 and auto-subscribes an NCR's creator when it is created. Records are plain
                 objects keyed by (userId, ncrNumber) pairs; subscribe() is idempotent so
                 auto- and manual subscriptions never duplicate.

    Follows the same template as RegistrationCodeController: private #_records /
    #_storageKey / #_loaded, load()/getAll()/save(), production key
    "crossfire-ncr-subscriptions-data". The store starts empty when the key is missing
    (no seed file needed). Unlike the snapshot-save template, subscribe()/unsubscribe()
    re-read the store at mutation time so two tabs watching different NCRs cannot
    overwrite each other's changes.
*/

export const DEFAULT_STORAGE_KEY = 'crossfire-ncr-subscriptions-data';

// Where a subscription came from. 'auto' = creator auto-subscribe on NCR creation,
// 'manual' = the user clicked Watch. Shown in the admin subscriptions tab.
// (Kept as a frozen constant so call sites can't typo the pair.)
export const SUBSCRIPTION_SOURCES = Object.freeze({
    AUTO: 'auto',
    MANUAL: 'manual'
});

export class SubscriptionController {
    #_records = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            // No subscriptions yet (fresh dev machine). Start empty rather than throwing
            // so notification events simply fire without subscriber recipients.
            this.#_records = [];
            this.#_loaded = true;
            this.save();
            return this.getAll();
        }

        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved subscription data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved subscription data must be an array.');
        }

        this.#_records = this.#normalize(records);
        this.#_loaded = true;

        return this.getAll();
    }

    getAll() {
        this.#requireLoaded();
        return [...this.#_records];
    }

    // Idempotent: subscribing twice (auto + manual, or repeated fires) keeps one record.
    // Returns the record that is in effect after the call.
    subscribe(userId, ncrNumber, source = SUBSCRIPTION_SOURCES.MANUAL) {
        this.#requireLoaded();
        this.#refreshFromStorage();

        const id = String(userId ?? '').trim();
        const number = String(ncrNumber ?? '').trim();

        if (!id || !number) {
            throw new Error('A subscription must have a userId and an NCR number.');
        }

        const existing = this.#find(id, number);
        if (existing) {
            return existing;
        }

        const record = {
            userId: id,
            ncrNumber: number,
            createdAt: new Date().toISOString(),
            source: source === SUBSCRIPTION_SOURCES.AUTO
                ? SUBSCRIPTION_SOURCES.AUTO
                : SUBSCRIPTION_SOURCES.MANUAL
        };

        this.#_records.push(record);
        this.save();

        return record;
    }

    // Removes a subscription entirely. Idempotent — returns whether anything was removed.
    unsubscribe(userId, ncrNumber) {
        this.#requireLoaded();
        this.#refreshFromStorage();

        const id = String(userId ?? '').trim();
        const number = String(ncrNumber ?? '').trim();
        const before = this.#_records.length;

        this.#_records = this.#_records.filter(
            record => !(record.userId === id && record.ncrNumber === number)
        );

        // Persist so the removal survives a reload — mirrors RegistrationCodeController.revoke().
        this.save();

        return this.#_records.length !== before;
    }

    isSubscribed(userId, ncrNumber) {
        this.#requireLoaded();
        return this.#find(String(userId ?? '').trim(), String(ncrNumber ?? '').trim()) !== null;
    }

    // userIds subscribed to a given NCR (String-compared).
    getSubscribersForNcr(ncrNumber) {
        this.#requireLoaded();
        const number = String(ncrNumber ?? '').trim();
        return this.#_records
            .filter(record => record.ncrNumber === number)
            .map(record => record.userId);
    }

    save() {
        this.#requireLoaded();
        localStorage.setItem(this.#_storageKey, JSON.stringify(this.#_records));
    }

    // Keep only well-formed records; String-normalize the pair so numeric and
    // string ids compare consistently (established repo convention). Shared by
    // load() and #refreshFromStorage().
    #normalize(records) {
        return records
            .filter(record => record
                && record.userId != null
                && record.ncrNumber != null
                && String(record.userId).trim() !== ''
                && String(record.ncrNumber).trim() !== '')
            .map(record => ({
                userId: String(record.userId).trim(),
                ncrNumber: String(record.ncrNumber).trim(),
                createdAt: record.createdAt ?? new Date().toISOString(),
                source: record.source === SUBSCRIPTION_SOURCES.AUTO
                    ? SUBSCRIPTION_SOURCES.AUTO
                    : SUBSCRIPTION_SOURCES.MANUAL
            }));
    }

    // Re-read the persisted store immediately before a mutation so concurrent tabs
    // cannot clobber each other: two tabs watching different NCRs each add to the
    // freshest snapshot, and an admin revoke that landed after this controller was
    // loaded is not silently restored by a later unrelated save. Never writes —
    // a missing key means "empty", a corrupt key keeps the in-memory records
    // (load() would have thrown; mutations just work against what they have).
    #refreshFromStorage() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            this.#_records = [];
            return;
        }

        try {
            const records = JSON.parse(saved);
            if (Array.isArray(records)) {
                this.#_records = this.#normalize(records);
            }
        } catch {
            // Corrupt store — keep the records already held.
        }
    }

    #find(userId, ncrNumber) {
        return this.#_records.find(
            record => record.userId === userId && record.ncrNumber === ncrNumber
        ) ?? null;
    }

    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load subscription data before using the controller.');
        }
    }
}