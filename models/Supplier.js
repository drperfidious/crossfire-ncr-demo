/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       Supplier.js
  description: Basic model containing hardcoded suppliers and their IDs. Used for seeding and referencing suppliers by ID in NCR model.
*/

// IDs mapped to the ones in seed data so we can refer to them by ID when seeding
export const Supplier = Object.freeze({
  1: "Northern Steel Works",
  2: "Internal Manufacturing",
  3: "Precision Fasteners Ltd.",
  4: "Apex Industrial Plastics",
  5: "Elite Metal Fabrication",
  6: "Ontario Components Inc."
});

export function getSupplierName(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string" && value.trim() === "") {
    return "";
  }
  return Supplier[value] ?? String(value).trim();
}