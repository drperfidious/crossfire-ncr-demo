/*
  author:      Randy Duquette
  date:        2026-11-07
  title:       NCRProcess.js
  description: Process categories from the Quality Representative section of the NCR form.
*/

export const NCRProcess = Object.freeze({
  SUPPLIER_OR_REC_INSP: "Supplier or Rec-Insp",
  WIP_PRODUCTION_ORDER: "WIP (Production Order)"
});

export const NCRProcessOptions = Object.freeze(Object.values(NCRProcess));
