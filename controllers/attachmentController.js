/*
    author: Randy Duquette
    date: 2026-11-09
    title: attachmentController.js
    description: Controller for managing attachment Blobs in IndexedDB.
*/

/*
    Sources: 
    
    https://web.dev/articles/indexeddb - Great article on IndexedDB usage that also uses promise based helpers close to what we have here.
    https://github.com/mdn/dom-examples/blob/main/indexeddb-api/main.js - Example of using IndexedDB to store blobs (files) referenced to complete this script

 */

import { Attachment } from '../models/Attachment.js';

// Because we use IndexedDB as opposed to localStorage in this controller, we need to setup a database/storage

// Instead of key we use a DB and store name
export const ATTACHMENT_DB_NAME = 'crossfire-attachments';
export const ATTACHMENT_STORE_NAME = 'attachments';

// DB_VERSION is IndexedDB's concurrency version number
const DB_VERSION = 1;
let databasePromise = null; // Later resolves to the opened IndexedDB database instance

export class AttachmentController {

    // Saves an attachment Blob to IndexedDB and returns the Attachment instance.
    async saveAttachment(file, { uploadedBy = null } = {}) {

        // Valide the file is a Blob or File
        if (!(file instanceof Blob)) {
            throw new TypeError('Attachment file must be a Blob or File.');
        }

        // Create an Attachment instance from the file and metadata using our Attachment model
        const attachment = new Attachment({
            name: file.name,
            type: file.type,
            size: file.size,
            data: file,
            uploadedBy
        });

        // Async get the DB
        const db = await getDatabase();

        // Prep transaction, tell the DB we want to write to the store and put the attachment record in it
        const transaction = db.transaction(ATTACHMENT_STORE_NAME, 'readwrite');
        transaction.objectStore(ATTACHMENT_STORE_NAME).put(attachment.toRecord());

        // This waits for the transaction to complete before returning the attachment instance
        await transactionComplete(transaction);
        return attachment;
    }

    async getAttachmentById(id) {
        // Normalize the id to a string and trim whitespace to avoid issues with IndexedDB key lookups
        const attachmentId = normalizeId(id);
        if (!attachmentId) {
            return null;
        }

        // Async get the DB
        const db = await getDatabase();
        // We prep the transaction (like SQL, more secure, easy to use after)
        const transaction = db.transaction(ATTACHMENT_STORE_NAME, 'readonly');

        // Promise.all to wait for both the get request and the transaction to complete
        const [record] = await Promise.all([
            requestResult(transaction.objectStore(ATTACHMENT_STORE_NAME).get(attachmentId)),
            transactionComplete(transaction)
        ]);

        // If the record exists, we convert it back to an Attachment instance using our model's fromRecord method, if not, we return null
        return record ? Attachment.fromRecord(record) : null;
    }


    // Multi version of getAttachmentById, returns an array of Attachment instances for the given ids
    async getAttachmentsByIds(ids) {

        // Our helper returns a normalized array of unique ids, filtering out any invalid or empty values
        const attachmentIds = normalizeIds(ids);
        if (attachmentIds.length === 0) {
            return [];
        }

        const db = await getDatabase();
        const transaction = db.transaction(ATTACHMENT_STORE_NAME, 'readonly');
        const store = transaction.objectStore(ATTACHMENT_STORE_NAME);

        // Same as before but here we map since we have multiple ids to get, and still use Promise.all to wait for all the requests to complete
        const requests = attachmentIds.map(id => requestResult(store.get(id)));
        const [records] = await Promise.all([
            Promise.all(requests),
            transactionComplete(transaction)
        ]);

        // If the record exists, we convert it back to an Attachment instance using our model's fromRecord method and return it, if not an empty array comes back
        return records
            .filter(Boolean)
            .map(record => Attachment.fromRecord(record));
    }

    async deleteAttachmentById(id) {
        const attachmentId = normalizeId(id);
        if (!attachmentId) {
            return false;
        }

        const db = await getDatabase();
        const transaction = db.transaction(ATTACHMENT_STORE_NAME, 'readwrite');
        transaction.objectStore(ATTACHMENT_STORE_NAME).delete(attachmentId);

        await transactionComplete(transaction);
        return true;
    }

    // Brute force delete all attachments, use with caution
    async clearAllAttachments() {
        const db = await getDatabase();
        const transaction = db.transaction(ATTACHMENT_STORE_NAME, 'readwrite');
        transaction.objectStore(ATTACHMENT_STORE_NAME).clear();

        await transactionComplete(transaction);
    }
}

// Helpers (dont try to call these outside the controller)

function getDatabase() {
    if (!globalThis.indexedDB) {
        return Promise.reject(new Error('IndexedDB is not available in this browser.'));
    }

    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            const request = globalThis.indexedDB.open(ATTACHMENT_DB_NAME, DB_VERSION);

            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(ATTACHMENT_STORE_NAME)) {
                    db.createObjectStore(ATTACHMENT_STORE_NAME, { keyPath: 'id' });
                }
            };

            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => {
                    db.close();
                    databasePromise = null;
                };
                resolve(db);
            };

            request.onerror = () => reject(
                request.error ?? new Error('Unable to open the attachment database.')
            );
            request.onblocked = () => reject(
                new Error('The attachment database is blocked by another tab.')
            );
        });

        databasePromise.catch(() => {
            databasePromise = null;
        });
    }

    return databasePromise;
}

function requestResult(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(
            request.error ?? new Error('Attachment request failed.')
        );
    });
}

function transactionComplete(transaction) {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(
            transaction.error ?? new Error('Attachment transaction failed.')
        );
        transaction.onabort = () => reject(
            transaction.error ?? new Error('Attachment transaction was aborted.')
        );
    });
}

function normalizeId(id) {
    return String(id ?? '').trim();
}

function normalizeIds(ids) {
    if (!Array.isArray(ids)) {
        return [];
    }

    const seen = new Set();
    const result = [];

    for (const value of ids) {
        const id = normalizeId(value);
        if (id && !seen.has(id)) {
            seen.add(id);
            result.push(id);
        }
    }

    return result;
}
