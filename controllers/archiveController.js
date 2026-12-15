/*
    author:      Randy Duquette
    date:        2026-10-12
    title:       archiveController.js
    description: Controller responsible for managing archived NCRs in localStorage
 */

import { DEFAULT_STORAGE_KEY, NCRController } from './ncrController.js';
import { NCRStage } from '../models/NCRStage.js';


// Archived are just closed NCRs, so this controller utilizes NCRController to load then filter to get only closed/archived
export class ArchiveController {
    #ncrController;

    // Takes in a controller rather than creating one so we can use the one the page uses with the data already loaded
    constructor(ncrController = new NCRController()) {
        this.#ncrController = ncrController;
    }

    load() {
        if (localStorage.getItem(DEFAULT_STORAGE_KEY) === null) {
            return [];
        }

        const records = this.#ncrController.load();
        return (records ?? []).filter(record => record.CurrentStage === NCRStage.CLOSED);
    }

    getAll() {
        return this.load();
    }
}
