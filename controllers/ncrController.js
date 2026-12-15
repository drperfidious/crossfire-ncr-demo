/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       ncrController.js
  description: Controller responsible for managing NCRs in localStorage. Manages loading, saving, creating, seeding NCR data.
*/

import { NCR } from '../models/NCR.js';
import { NCRStage, getStageLabel } from '../models/NCRStage.js';

export const DEFAULT_STORAGE_KEY = 'crossfire-ncrs-data';

export class NCRController {
    #_ncrs = []; // Holds NCRs in private field (array) for retrieval and manipulation
    #_skippedRecords = []; // Malformed raw records preserved so save() does not delete them
    #_loadWarnings = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    // Getters
    get NextNCRNumber() {
        return this.#nextNCRNumber();
    }

    get LoadWarnings() {
        return [...this.#_loadWarnings];
    }

    // Load the current list from localStorage.
    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) { // No saved data found, cannot load
            let choice = confirm("No data found. Would you like to proceed with creating the first NCR?");
            if (!choice) {
                return;
            }
            else {
                this.#_ncrs = []; // Initialize an empty array if no data is found
                this.#_skippedRecords = [];
                this.#_loadWarnings = [];
                this.#_loaded = true;
                this.save(); // Save the empty array to localStorage to init the key
                return this.getAll();
            }
        }

        // Parse JSON and save into a var
        let records;
        try {
            records = JSON.parse(saved);
        } 

        // Validate that the saved data is valid JSON and an array. 
        catch {
            throw new Error('Saved NCR data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved NCR data must be an array.');
        }

        // Map saved records to NCR objects. Malformed records are kept in
        // storage so a later save() does not silently delete user data.
        this.#_ncrs = [];
        this.#_skippedRecords = [];
        this.#_loadWarnings = [];

        for (const data of records) {
            try {
                this.#_ncrs.push(new NCR(data));
            } catch (error) {
                this.#_skippedRecords.push(data);
                const number = data?.ncrNumber ? ` ${data.ncrNumber}` : '';
                this.#_loadWarnings.push(`Skipped NCR record${number}: ${error.message}`);
            }
        }

        this.#_loaded = true;

        return this.getAll();
    }

    // Initialize storage from the separate seed script.
    seed(records, { overwrite = false } = {}) { // overwrite false means that if data already exists, it will not be overwritten (avoids accidental data loss)
        if (!Array.isArray(records)) {
            throw new TypeError('Seed data must be an array.');
        }

        const existingData = localStorage.getItem(this.#_storageKey);

        // Overwrite logic/protection
        if (existingData !== null && !overwrite) {
            throw new Error('NCR data already exists. Seeding would overwrite it.');
        }

        if (overwrite) {
            this.#_ncrs = []; // Clear the list if overwrite is true
            this.#_skippedRecords = [];
            this.#_loadWarnings = [];
        }

        for (const data of records) {
            const ncrNumber = data.ncrNumber ?? this.#nextNCRNumber();
            const ncr = new NCR({ ...data, ncrNumber});

            this.#_ncrs.push(ncr);
        }
        this.#_loaded = true;
        this.save();

        return this.getAll();
    }


    /* Helpers */

    getAll() { // Retrieves all NCRs from the private field
        this.#requireLoaded();
        return [...this.#_ncrs]; //... makes a copy so we don't accidently modify the private field outside of the controller
    }

    getByNumber(ncrNumber) {
        this.#requireLoaded();
        return this.#_ncrs.find(ncr => ncr.NCRNumber === String(ncrNumber)) ?? null;
    }

    // Advance an NCR through its current stage action. When a re-inspection is
    // not acceptable, this also creates and links a continuation NCR.
    performNextAction(ncrNumber, employee, updates = {}, options = {}) {
        this.#requireLoaded();

        // The edit page keeps this controller alive, so its cached records can
        // be stale by submit time. Always start from the latest stored array.
        const reloaded = this.load();
        if (reloaded === undefined) {
            throw new Error('NCR data could not be reloaded. Reload the page and try again.');
        }

        const ncr = this.getByNumber(ncrNumber);
        if (!ncr) {
            throw new Error(`NCR ${ncrNumber} could not be found.`);
        }

        if (options.expectedStage && ncr.CurrentStage !== options.expectedStage) {
            throw new Error(
                `This NCR is now at ${getStageLabel(ncr.CurrentStage)}; you opened it at ${getStageLabel(options.expectedStage)}. Reload the page and try again.`
            );
        }

        if (options.expectedVersion !== undefined &&
            Number(ncr.version) !== Number(options.expectedVersion)) {
            throw new Error('This NCR was updated by another tab. Reload the page and try again.');
        }

        const loadedVersion = Number(ncr.version) || 0;

        // Validate before allocating a linked NCR number so a permission or
        // workflow failure does not leave an orphan record.
        if (!ncr.canPerformNextAction(employee)) {
            ncr._validatePermission(employee, ncr.NextAction?.requiredDepartments ?? [], ncr.CurrentStage);
        }

        const acceptableValue = 'acceptable' in updates ? updates.acceptable : ncr.acceptable;
        const acceptable = typeof acceptableValue === 'string'
            ? acceptableValue.trim().toLowerCase()
            : acceptableValue;
        const isFailedInspection = ncr.CurrentStage === NCRStage.REWORK_EXECUTION &&
            [false, 0, 'false', 'no', 'n', '0'].includes(acceptable);

        let linkedNcr = null;
        if (isFailedInspection) {
            if (ncr.newNCRNumber) {
                throw new Error(`NCR ${ncr.NCRNumber} already has a linked NCR (${ncr.newNCRNumber}).`);
            }

            // Allocate from the freshly reloaded records, not the page's cache.
            const linkedNumber = this.#nextNCRNumber();
            linkedNcr = NCR.createLinkedFrom(ncr, {
                ncrNumber: linkedNumber,
                employee,
                actingUsername: options.actingUsername ?? null
            });
            updates = { ...updates, newNCRNumber: linkedNumber };
        }

        ncr.performNextAction(employee, updates, options);

        // Detect another tab changing this record or taking the linked number
        // between our reload and save. Do not overwrite newer data.
        const latestRecords = this.#getStoredRecords();
        const latestTarget = latestRecords.find(record => String(record.ncrNumber) === String(ncr.NCRNumber));

        if (!latestTarget) {
            throw new Error('This NCR was removed by another tab. Reload the page and try again.');
        }

        if (Number(latestTarget.version ?? 0) !== loadedVersion) {
            throw new Error('This NCR was updated by another tab. Reload the page and try again.');
        }

        if (linkedNcr && latestRecords.some(record => String(record.ncrNumber) === String(linkedNcr.NCRNumber))) {
            throw new Error('The linked NCR number was allocated by another tab. Reload the page and try again.');
        }

        if (linkedNcr) {
            this.#_ncrs.push(linkedNcr);
        }

        // Only write the records this action changed; everything else in the
        // latest stored array is preserved.
        this.#saveMerged(latestRecords, linkedNcr ? [ncr, linkedNcr] : [ncr]);

        return { ncr, linkedNcr };
    }

    create(data) {
        // Refresh first so number allocation sees records created by other tabs.
        const reloaded = this.load();
        if (reloaded === undefined) {
            throw new Error('NCR data could not be reloaded. Please retry.');
        }

        const linkedFromNcrNumber = String(data?.linkedFromNcrNumber ?? '').trim();
        let linkedParent = null;
        let linkedParentVersion = 0;

        if (linkedFromNcrNumber) {
            linkedParent = this.getByNumber(linkedFromNcrNumber);

            if (!linkedParent) {
                throw new Error(`NCR ${linkedFromNcrNumber} could not be found.`);
            }
            if (!linkedParent.IsClosed) {
                throw new Error(`NCR ${linkedFromNcrNumber} must be closed before starting a continuation.`);
            }

            linkedParentVersion = Number(linkedParent.version) || 0;
        }

        const ncrNumber = this.#nextNCRNumber();
        const ncr = new NCR({ ...data, ncrNumber, version: 0 });

        if (linkedParent) {
            ncr.linkedFromNcrNumber = linkedParent.NCRNumber;
        }

        const latestRecords = this.#getStoredRecords();
        if (latestRecords.some(record => String(record.ncrNumber) === ncrNumber)) {
            throw new Error(`NCR number ${ncrNumber} was allocated by another tab. Please retry.`);
        }

        if (linkedParent) {
            const latestParent = latestRecords.find(record =>
                String(record.ncrNumber) === linkedParent.NCRNumber
            );

            if (!latestParent) {
                throw new Error(`NCR ${linkedParent.NCRNumber} was removed by another tab. Please retry.`);
            }
            if (Number(latestParent.version ?? 0) !== linkedParentVersion) {
                throw new Error('The linked NCR was updated by another tab. Reload the page and try again.');
            }

            linkedParent.version = linkedParentVersion + 1;
            if (!linkedParent.linkedNcrNumbers.includes(ncrNumber)) {
                linkedParent.linkedNcrNumbers.push(ncrNumber);
            }
        }

        this.#_ncrs.push(ncr);
        this.#saveMerged(latestRecords, linkedParent ? [ncr, linkedParent] : [ncr]);

        return ncr;
    }

    requestClosure(ncrNumber, {
        requestedBy,
        reason,
        note = null,
        expectedVersion
    } = {}) {
        const { ncr, loadedVersion } = this.#loadClosureTarget(ncrNumber, expectedVersion);

        ncr.startClosureRequest({
            requestedBy,
            reason,
            note
        });
        ncr.version = loadedVersion + 1;

        this.#saveClosureChanges(ncr, loadedVersion);
        return ncr;
    }

    closeDirectly(ncrNumber, {
        closedBy,
        note = null,
        expectedVersion
    } = {}) {
        const { ncr, loadedVersion } = this.#loadClosureTarget(ncrNumber, expectedVersion);

        ncr.closeDirectly({ closedBy, note });

        this.#saveClosureChanges(ncr, loadedVersion);
        return ncr;
    }

    rejectClosureRequest(ncrNumber, {
        decidedBy,
        decisionNote = null,
        expectedVersion
    } = {}) {
        const { ncr, loadedVersion } = this.#loadClosureTarget(ncrNumber, expectedVersion);

        if (!ncr.closureRequest?.isPending) {
            throw new Error(`NCR ${ncr.NCRNumber} does not have a pending closure request.`);
        }

        ncr.closureRequest.reject({ decidedBy, decisionNote });
        ncr.version = loadedVersion + 1;

        this.#saveClosureChanges(ncr, loadedVersion);
        return ncr;
    }

    approveClosureRequest(ncrNumber, {
        decidedBy,
        decisionNote = null,
        continuationNcrNumber = null,
        expectedVersion
    } = {}) {
        const { ncr, loadedVersion } = this.#loadClosureTarget(ncrNumber, expectedVersion);

        if (!ncr.closureRequest?.isPending) {
            throw new Error(`NCR ${ncr.NCRNumber} does not have a pending closure request.`);
        }

        const continuationNumber = continuationNcrNumber === null || continuationNcrNumber === undefined
            ? null
            : String(continuationNcrNumber).trim();
        let continuationNcr = null;
        let continuationVersion = null;

        if (continuationNumber) {
            if (continuationNumber === ncr.NCRNumber) {
                throw new Error('An NCR cannot be its own continuation.');
            }

            continuationNcr = this.getByNumber(continuationNumber);
            if (!continuationNcr) {
                throw new Error(`Continuation NCR ${continuationNumber} could not be found.`);
            }
            if (continuationNcr.IsClosed) {
                throw new Error(`Continuation NCR ${continuationNumber} is already closed.`);
            }
            if (continuationNcr.HasPendingClosureRequest) {
                throw new Error(`Continuation NCR ${continuationNumber} has a pending closure request. Resolve it before linking.`);
            }
            if (continuationNcr.linkedFromNcrNumber &&
                continuationNcr.linkedFromNcrNumber !== ncr.NCRNumber) {
                throw new Error(
                    `Continuation NCR ${continuationNumber} is already linked from ${continuationNcr.linkedFromNcrNumber}.`
                );
            }

            continuationVersion = Number(continuationNcr.version) || 0;
        }

        ncr.closureRequest.approve({
            decidedBy,
            decisionNote,
            continuationNcrNumber: continuationNumber
        });
        ncr.closeForClosureRequest({
            decidedBy,
            note: decisionNote,
            continuationNcrNumber: continuationNumber
        });

        if (continuationNcr) {
            continuationNcr.linkedFromNcrNumber = ncr.NCRNumber;
            continuationNcr.version = continuationVersion + 1;
        }

        const latestRecords = this.#getStoredRecords();
        this.#verifyClosureTarget(latestRecords, ncr, loadedVersion);

        if (continuationNcr) {
            const latestContinuation = latestRecords.find(record =>
                String(record.ncrNumber) === continuationNumber
            );

            if (!latestContinuation ||
                (Number(latestContinuation.version ?? 0) !== continuationVersion)) {
                throw new Error('The continuation NCR was updated by another tab. Reload the page and try again.');
            }
        }

        this.#saveMerged(latestRecords, continuationNcr ? [ncr, continuationNcr] : [ncr]);

        return { ncr, continuationNcr };
    }

    getPendingClosureRequests() {
        this.#requireLoaded();
        return this.#_ncrs.filter(ncr => !ncr.IsClosed && ncr.HasPendingClosureRequest);
    }

    getNextNCRNumber() {
        this.#requireLoaded();
        return this.#nextNCRNumber();
    }

    #loadClosureTarget(ncrNumber, expectedVersion) {
        this.#requireLoaded();

        const reloaded = this.load();
        if (reloaded === undefined) {
            throw new Error('NCR data could not be reloaded. Reload the page and try again.');
        }

        const ncr = this.getByNumber(ncrNumber);
        if (!ncr) {
            throw new Error(`NCR ${ncrNumber} could not be found.`);
        }

        const loadedVersion = Number(ncr.version) || 0;
        if (expectedVersion !== undefined && loadedVersion !== Number(expectedVersion)) {
            throw new Error('This NCR was updated by another tab. Reload the page and try again.');
        }

        return { ncr, loadedVersion };
    }

    #saveClosureChanges(ncr, loadedVersion) {
        const latestRecords = this.#getStoredRecords();
        this.#verifyClosureTarget(latestRecords, ncr, loadedVersion);
        this.#saveMerged(latestRecords, [ncr]);
    }

    #verifyClosureTarget(latestRecords, ncr, loadedVersion) {
        const latestTarget = latestRecords.find(record =>
            String(record.ncrNumber) === String(ncr.NCRNumber)
        );

        if (!latestTarget) {
            throw new Error('This NCR was removed by another tab. Reload the page and try again.');
        }
        if (Number(latestTarget.version ?? 0) !== loadedVersion) {
            throw new Error('This NCR was updated by another tab. Reload the page and try again.');
        }
    }

    // Next NCR number logic
    #nextNCRNumber() {
        const year = new Date().getFullYear();
        let lastHighest = 0;

        // Find the highest sequence number for the current year. Include raw
        // skipped records so their numbers are not reused.
        const records = [
            ...this.#_ncrs.map(ncr => ({ ncrNumber: ncr.NCRNumber })),
            ...this.#_skippedRecords
        ];

        for (const record of records) {
            const number = String(record?.ncrNumber ?? '');
            const match = number.match(new RegExp(`^${year}-(\\d{3})$`)); // We're interested in the digits, () around the digits splits match into groups, and we target [1] in the result

            // A match means a valid NCR number. Run max to find what's bigger - the last highest or the current match. This will give us the highest sequence number for the current year.
            if (match) {
                lastHighest = Math.max(lastHighest, Number(match[1])); // [1] targets the digits as we want
            }
        }
        // YYYY-XXX, where XXX is a padded number 3 digits long, starting at 001, ending at 999
        if (lastHighest >= 999) {
            throw new Error(`NCR number limit reached for year ${year}.`);
        }
        return `${year}-${String(lastHighest + 1).padStart(3, '0')}`;
    }

    save() { // Replaces the stored array; used by seed() and full reloads.
        this.#requireLoaded();

        const records = [
            ...this.#_ncrs.map(ncr => ncr.toJSON()),
            ...this.#_skippedRecords
        ];
        localStorage.setItem(this.#_storageKey, JSON.stringify(records));
    }

    // Read the current storage array without mutating controller state.
    #getStoredRecords() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            return [];
        }

        const records = JSON.parse(saved);

        if (!Array.isArray(records)) {
            throw new TypeError('Saved NCR data must be an array.');
        }

        return records;
    }

    // Merge only the records this action changed into the latest stored array.
    // Other tabs' records and unrelated changes are preserved.
    #saveMerged(records = this.#getStoredRecords(), updatedNcrs = this.#_ncrs) {
        const merged = new Map();
        const extras = [];

        for (const record of records) {
            const number = record?.ncrNumber;
            if (number !== undefined && number !== null) {
                merged.set(String(number), record);
            } else {
                extras.push(record);
            }
        }

        for (const ncr of updatedNcrs) {
            merged.set(ncr.NCRNumber, ncr.toJSON());
        }

        localStorage.setItem(this.#_storageKey, JSON.stringify([...merged.values(), ...extras]));
    }

    // Validation helper
    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load or seed NCR data before using the controller.');
        }
    }
}
