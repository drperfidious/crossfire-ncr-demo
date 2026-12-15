/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       Disposition.js
  description: Basic model containing hardcoded disposition possibilities. Used in NCR model.
*/

export const Disposition = Object.freeze({
  SCRAP: "SCRAP",
  REPAIR: "REPAIR",
  REWORK: "REWORK",
  RMA: "RMA", // legacy value, kept loadable for older records
  USE: "USE AS IS",
  DEFAULT: "DEFAULT"
});

// The four valid paper-form dispositions. RMA/DEFAULT remain loadable but are
// not offered for new selections.
export const DispositionOptions = Object.freeze([
  Object.freeze({ value: Disposition.USE, label: "Use As Is" }),
  Object.freeze({ value: Disposition.REPAIR, label: "Repair" }),
  Object.freeze({ value: Disposition.REWORK, label: "Rework" }),
  Object.freeze({ value: Disposition.SCRAP, label: "Scrap" })
]);

const DISPOSITION_LABELS = Object.freeze({
  [Disposition.USE]: "Use As Is",
  [Disposition.REPAIR]: "Repair",
  [Disposition.REWORK]: "Rework",
  [Disposition.SCRAP]: "Scrap",
  [Disposition.RMA]: "RMA (legacy)",
  [Disposition.DEFAULT]: "Not set"
});

export function getDispositionLabel(value) {
  return DISPOSITION_LABELS[value] ?? value ?? "—";
}
