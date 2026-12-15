/*
  author:      Randy Duquette
  date:        2026-11-07
  title:       PurchasingDecision.js
  description: Purchasing preliminary decision values from the NCR form.
*/

export const PurchasingDecision = Object.freeze({
  RETURN_TO_SUPPLIER: "RETURN_TO_SUPPLIER",
  REWORK_IN_HOUSE: "REWORK_IN_HOUSE",
  SCRAP_IN_HOUSE: "SCRAP_IN_HOUSE",
  DEFER_TO_ENGINEERING: "DEFER_TO_ENGINEERING"
});

export const PurchasingDecisionOptions = Object.freeze([
  Object.freeze({
    value: PurchasingDecision.RETURN_TO_SUPPLIER,
    label: "Return to Supplier for Rework or Replacement"
  }),
  Object.freeze({ value: PurchasingDecision.REWORK_IN_HOUSE, label: 'Rework "In-House"' }),
  Object.freeze({ value: PurchasingDecision.SCRAP_IN_HOUSE, label: "Scrap in House" }),
  Object.freeze({ value: PurchasingDecision.DEFER_TO_ENGINEERING, label: "Defer for Engineering Review" })
]);

const PURCHASING_DECISION_LABELS = Object.freeze({
  [PurchasingDecision.RETURN_TO_SUPPLIER]: "Return to Supplier for Rework or Replacement",
  [PurchasingDecision.REWORK_IN_HOUSE]: 'Rework "In-House"',
  [PurchasingDecision.SCRAP_IN_HOUSE]: "Scrap in House",
  [PurchasingDecision.DEFER_TO_ENGINEERING]: "Defer for Engineering Review"
});

export function getPurchasingDecisionLabel(value) {
  return PURCHASING_DECISION_LABELS[value] ?? value ?? "—";
}
