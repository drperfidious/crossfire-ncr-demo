/*
  author:      Randy Duquette
  date:        2026-10-12
  title:       dataKeyFunctions.js
  description: Utility functions for working with localStorage data keys.
*/

import { NCRController } from "../controllers/ncrController.js";
import { DraftController } from "../controllers/draftController.js";

export function hasStoredRecords(storageKey) {
  const saved = localStorage.getItem(storageKey);

  if (saved === null) {
    return false;
  }

  try {
    const records = JSON.parse(saved);
    return Array.isArray(records) && records.length > 0;
  } catch {
    return false;
  }
}