/*
    author:      Randy Duquette
    date:        2026-12-15
    title:       completedNcrController.js
    description: Per-user ledger of completed NCR stage work. Every successful save
                 (a stage advance on the edit page, an NCR creation on the create
                 page) records one entry so each user can see "My completed NCRs"
                 on the hub page. Each entry carries a `kind`: "created" for an NCR
                 creation, "stage" for a workflow action performed at a stage.
                 Records are plain objects keyed by the (userId, ncrNumber, stage,
                 kind) quadruple; recordCompletion() is idempotent on that quadruple
                 so repeated saves never duplicate an entry. The kind keeps an NCR's
                 creation (which sits at stage IDENTIFIED) from collapsing with the
                 Engineering Review action also performed at IDENTIFIED.

    Follows the same template as SubscriptionController: private #_records /
    #_storageKey / #_loaded, load()/getAll()/save(), production key
    "crossfire-completed-ncrs-data". The store starts empty when the key is
    missing (no seed file needed). Mutations re-read the store first so two tabs
    saving different NCRs cannot overwrite each other's entries.
*/

export const DEFAULT_STORAGE_KEY = 'crossfire-completed-ncrs-data';

export class CompletedNcrController {
    #_records = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            // No completed entries yet (fresh dev machine). Start empty rather
            // than throwing so the first save can record its entry.
            this.#_records = [];
            this.#_loaded = true;
            this.save();
            return this.getAll();
        }

        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved completed-NCR data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved completed-NCR data must be an array.');
        }

        this.#_records = this.#normalize(records);
        this.#_loaded = true;

        return this.getAll();
    }

    getAll() {
        this.#requireLoaded();
        return [...this.#_records];
    }

    // Idempotent on (userId, ncrNumber, stage, kind): re-saving the same kind at
    // the same stage keeps one entry. `kind` distinguishes an NCR creation
    // ("created") from a workflow action ("stage"), so a creation at IDENTIFIED
    // never collapses with the Engineering Review action also performed at
    // IDENTIFIED. Returns the record that is in effect after the call.
    recordCompletion(userId, ncrNumber, stage, kind = 'stage') {
        this.#requireLoaded();
        this.#refreshFromStorage();

        const id = String(userId ?? '').trim();
        const number = String(ncrNumber ?? '').trim();
        const stageValue = String(stage ?? '').trim();
        const kindValue = kind === 'created' ? 'created' : 'stage';

        if (!id || !number || !stageValue) {
            throw new Error('A completed-NCR entry must have a userId, an NCR number, and a stage.');
        }

        const existing = this.#find(id, number, stageValue, kindValue);
        if (existing) {
            return existing;
        }

        const record = {
            userId: id,
            ncrNumber: number,
            stage: stageValue,
            kind: kindValue,
            completedAt: new Date().toISOString()
        };

        this.#_records.push(record);
        this.save();

        return record;
    }

    // Entries for one user (String-compared), in insertion order.
    getCompletionsForUser(userId) {
        this.#requireLoaded();
        const id = String(userId ?? '').trim();
        return this.#_records
            .filter(record => record.userId === id)
            .map(record => ({ ...record }));
    }

    save() {
        this.#requireLoaded();
        localStorage.setItem(this.#_storageKey, JSON.stringify(this.#_records));
    }

    // Keep only well-formed records; String-normalize the fields so numeric and
    // string ids compare consistently (established repo convention). `kind`
    // defaults to "stage" for records saved before kinds existed. Shared by
    // load() and #refreshFromStorage().
    #normalize(records) {
        return records
            .filter(record => record
                && record.userId != null
                && record.ncrNumber != null
                && record.stage != null
                && String(record.userId).trim() !== ''
                && String(record.ncrNumber).trim() !== ''
                && String(record.stage).trim() !== '')
            .map(record => ({
                userId: String(record.userId).trim(),
                ncrNumber: String(record.ncrNumber).trim(),
                stage: String(record.stage).trim(),
                kind: record.kind === 'created' ? 'created' : 'stage',
                completedAt: record.completedAt ?? new Date().toISOString()
            }));
    }

    // Re-read the persisted store immediately before a mutation so concurrent
    // tabs cannot clobber each other: two tabs saving different NCRs each add to
    // the freshest snapshot. Never writes — a missing key means "empty", a
    // corrupt key keeps the in-memory records (load() would have thrown;
    // mutations just work against what they have).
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

    #find(userId, ncrNumber, stage, kind) {
        return this.#_records.find(
            record => record.userId === userId
                && record.ncrNumber === ncrNumber
                && record.stage === stage
                && record.kind === kind
        ) ?? null;
    }

    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load completed-NCR data before using the controller.');
        }
    }
}