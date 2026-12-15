/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       NCRStage.js
  description: NCR stage values, display labels, workflow rules, and stage validation.
*/

import { Department } from './Department.js';
import { Disposition } from './Disposition.js';

export const NCRStage = Object.freeze({
  IDENTIFIED: "IDENTIFIED",         // 1. Quality reports a problem
  ENGINEERING_REVIEW: "ENG_REVIEW", // 2. Engineering determines the appropriate action
  REWORK_EXECUTION: "EXECUTION",    // 3. Purchasing/Operations decide and execute
  VERIFICATION: "VERIFICATION",     // 4. Quality verifies and closes the NCR
  CLOSED: "CLOSED"                  // 5. Completed and archived
});

export const NCRStageLabels = Object.freeze({
  [NCRStage.IDENTIFIED]: "Identified",
  [NCRStage.ENGINEERING_REVIEW]: "Engineering Review",
  [NCRStage.REWORK_EXECUTION]: "Purchasing / Operations",
  [NCRStage.VERIFICATION]: "Verification",
  [NCRStage.CLOSED]: "Closed"
});

// The order of the editable sections on the form. The current stage's action
// section is editable; earlier sections are visible read-only; later sections
// stay hidden until the NCR reaches that stage.
export const SECTION_ORDER = Object.freeze([
  "quality-section",
  "additional-information-section",
  "engineering-section",
  "purchasing-operations-section",
  "verification-section",
  "closure-section"
]);

// Workflow mapping for stages.
export const NCRWorkflow = Object.freeze({
  [NCRStage.IDENTIFIED]: Object.freeze({
    label: "Engineering Review",
    requiredDepartments: Object.freeze([Department.ENGINEERING]),
    ownerDepartments: Object.freeze([Department.QUALITY]),
    nextStage: NCRStage.ENGINEERING_REVIEW,
    actionSection: "engineering-section",
    fields: Object.freeze([
      "disposition",
      "notifyCustomer",
      "customerNotificationDetails",
      "nextStep",
      "updateDrawing",
      "revisionNumber",
      "updatedRevisionNum",
      "revisionDate"
    ]),
    requiredFields: Object.freeze(["disposition", "notifyCustomer", "updateDrawing"])
  }),

  [NCRStage.ENGINEERING_REVIEW]: Object.freeze({
    label: "Purchasing / Operations",
    requiredDepartments: Object.freeze([Department.PROCUREMENT, Department.OPERATIONS]),
    ownerDepartments: Object.freeze([Department.ENGINEERING]),
    nextStage: NCRStage.REWORK_EXECUTION,
    actionSection: "purchasing-operations-section",
    fields: Object.freeze([
      "decision",
      "carRaised",
      "carNumber",
      "followUpRequired",
      "followUpType",
      "followUpDate",
      "operationsNotes"
    ]),
    requiredFields: Object.freeze(["decision", "carRaised", "followUpRequired"])
  }),

  [NCRStage.REWORK_EXECUTION]: Object.freeze({
    label: "Verify & Close",
    requiredDepartments: Object.freeze([Department.QUALITY]),
    ownerDepartments: Object.freeze([Department.PROCUREMENT, Department.OPERATIONS]),
    nextStage: NCRStage.VERIFICATION,
    actionSection: "verification-section",
    fields: Object.freeze(["acceptable"]),
    requiredFields: Object.freeze(["acceptable"])
  }),

  [NCRStage.VERIFICATION]: Object.freeze({
    label: "Archive",
    requiredDepartments: Object.freeze([Department.QUALITY]),
    ownerDepartments: Object.freeze([Department.QUALITY]),
    nextStage: NCRStage.CLOSED,
    actionSection: "closure-section",
    fields: Object.freeze(["closingNotes"]),
    requiredFields: Object.freeze([])
  }),

  [NCRStage.CLOSED]: null
});

const FIELD_LABELS = Object.freeze({
  disposition: "Disposition",
  notifyCustomer: "Customer notification decision",
  customerNotificationDetails: "Customer notification details",
  nextStep: "Disposition / sequence of work steps",
  updateDrawing: "Drawing update decision",
  revisionNumber: "Original revision number",
  updatedRevisionNum: "Updated revision number",
  revisionDate: "Revision date",
  decision: "Purchasing preliminary decision",
  carRaised: "CAR raised decision",
  carNumber: "CAR number",
  followUpRequired: "Follow-up required decision",
  followUpType: "Follow-up type",
  followUpDate: "Follow-up expected date",
  acceptable: "Re-inspection result"
});

function isMissing(value) {
  return value === null || value === undefined ||
    (typeof value === "string" && value.trim() === "");
}

function isBoolean(value) {
  return value === true || value === false;
}

function normalizeDepartments(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (value === null || value === undefined) {
    return [];
  }
  return [value];
}

export function getNextAction(stage) {
  return NCRWorkflow[stage] ?? null;
}

export function getStageLabel(stage) {
  return NCRStageLabels[stage] ?? stage ?? "Unknown";
}

export function getActionLabel(stage) {
  return getNextAction(stage)?.label ?? "Next Step";
}

// Primary submit control on the edit page. Keeps workflow action names
// (used in queues/notifications) separate from button copy.
export const NCRSubmitButtonLabels = Object.freeze({
  [NCRStage.IDENTIFIED]: "Submit Review",
  [NCRStage.ENGINEERING_REVIEW]: "Submit Decision",
  [NCRStage.REWORK_EXECUTION]: "Submit Inspection",
  [NCRStage.VERIFICATION]: "Close NCR"
});

export function getSubmitButtonLabel(stage) {
  return NCRSubmitButtonLabels[stage] ?? "Submit";
}

export function getVisibleSections(stage) {
  const action = getNextAction(stage);
  if (!action) {
    return [...SECTION_ORDER];
  }

  const actionIndex = SECTION_ORDER.indexOf(action.actionSection);
  return actionIndex === -1 ? [...SECTION_ORDER] : SECTION_ORDER.slice(0, actionIndex + 1);
}

export function canPerformNextAction(employee, stage) {
  const action = getNextAction(stage);
  if (!action || !employee) {
    return false;
  }

  return normalizeDepartments(action.requiredDepartments).includes(employee.department);
}

// Used by the later department sorting/filtering work. Draft creation and
// stage-action drafts use different ownership rules; see canUserWorkOnDraft
// in the draft controller.
export function canUserWorkOnStage(employee, stage) {
  const action = getNextAction(stage);
  if (!action || !employee) {
    return false;
  }

  return normalizeDepartments(action.ownerDepartments).includes(employee.department);
}

// Draft ownership rules differ by draft kind:
// - CREATE drafts belong to the current stage's owner department (Quality for IDENTIFIED).
// - STAGE_ACTION drafts belong to the department that can perform the next action.
export function canUserWorkOnDraft(employee, draft) {
  if (!employee || !draft) {
    return false;
  }

  const stage = draft.currentStage ?? NCRStage.IDENTIFIED;

  if (draft.kind === 'STAGE_ACTION' || draft.ncrNumber) {
    return canPerformNextAction(employee, stage);
  }

  return canUserWorkOnStage(employee, stage);
}

// `todayISO` (optional, "YYYY-MM-DD") turns on the past-date guard: a follow-up
// booked before today is rejected. The save paths pass the current date; leaving
// it out keeps the guard off (pure-model callers and tests stay unchanged).
export function validateStageRequirements(stage, record, todayISO = null) {
  const action = getNextAction(stage);
  if (!action || !record) {
    return [];
  }

  const errors = [];
  const requireField = (key) => {
    if (isMissing(record[key])) {
      errors.push(`${FIELD_LABELS[key] ?? key} is required.`);
    }
  };
  const requireBoolean = (key) => {
    if (!isBoolean(record[key])) {
      errors.push(`${FIELD_LABELS[key] ?? key} is required.`);
    }
  };

  switch (stage) {
    case NCRStage.IDENTIFIED:
      if (isMissing(record.disposition) || record.disposition === Disposition.DEFAULT) {
        errors.push(`${FIELD_LABELS.disposition} is required.`);
      }
      requireBoolean("notifyCustomer");
      if (record.notifyCustomer === true) {
        requireField("customerNotificationDetails");
      }
      if (record.disposition === Disposition.REPAIR || record.disposition === Disposition.REWORK) {
        requireField("nextStep");
      }
      requireBoolean("updateDrawing");
      if (record.updateDrawing === true) {
        requireField("revisionNumber");
        requireField("updatedRevisionNum");
        requireField("revisionDate");
      }
      break;

    case NCRStage.ENGINEERING_REVIEW:
      requireField("decision");
      requireBoolean("carRaised");
      if (record.carRaised === true) {
        requireField("carNumber");
      }
      requireBoolean("followUpRequired");
      if (record.followUpRequired === true) {
        requireField("followUpType");
        requireField("followUpDate");
        // A follow-up cannot be booked in the past. Compare the date part so a
        // stored datetime still matches the picker's YYYY-MM-DD value.
        if (!isMissing(record.followUpDate) && todayISO &&
            String(record.followUpDate).slice(0, 10) < String(todayISO).slice(0, 10)) {
          errors.push(`${FIELD_LABELS.followUpDate} cannot be in the past.`);
        }
      }
      break;

    case NCRStage.REWORK_EXECUTION:
      requireBoolean("acceptable");
      break;

    case NCRStage.VERIFICATION:
      break;

    default:
      break;
  }

  return errors;
}
