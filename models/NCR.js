/*
  author:      Randy Duquette
  date:        2026-11-07
  title:       NCR.js
  description: NCR data model. This is the main data model for NCRs, and is used to create new NCRs, update existing NCRs, and validate NCRs.
*/

import { Department } from './Department.js';
import { Disposition } from './Disposition.js';
import { ClosureRequest } from './ClosureRequest.js';
import { NCRStage, getNextAction, getStageLabel, getActionLabel, canPerformNextAction, validateStageRequirements } from './NCRStage.js';
import { normalizeEmployeeIds, isSameEmployeeId } from './Employee.js';

const STAGE_ALIASES = Object.freeze({
  ENGINEERING_REVIEW: NCRStage.ENGINEERING_REVIEW,
  REWORK_EXECUTION: NCRStage.REWORK_EXECUTION,
  ARCHIVED: NCRStage.CLOSED
});

export class NCR {
  // Backing fields
  #_ncrNumber;
  #_currentStage;
  #_closureRequestHistoryUnreadable = [];

  constructor(data) {
    if (!data.ncrNumber || (typeof data.ncrNumber === 'string' && data.ncrNumber.trim() === '')) {
      throw new Error('NCR number is required.');
    }
    if (!data.process || (typeof data.process === 'string' && data.process.trim() === '')) {
      throw new Error('Process is required.');
    }
    if (!data.supplier || (typeof data.supplier === 'string' && data.supplier.trim() === '')) {
      throw new Error('Supplier is required.');
    }
    if (!data.productionNumber || (typeof data.productionNumber === 'string' && data.productionNumber.trim() === '')) {
      throw new Error('Production number is required.');
    }
    if (!data.salesOrderNumber || (typeof data.salesOrderNumber === 'string' && data.salesOrderNumber.trim() === '')) {
      throw new Error('Sales order number is required.');
    }
    if (!data.quantityDefective || (typeof data.quantityDefective === 'string' && data.quantityDefective.trim() === '') || (typeof data.quantityDefective === 'number' && isNaN(data.quantityDefective))) {
      throw new Error('Quantity defective is required.');
    }
    if (!data.itemDescription || (typeof data.itemDescription === 'string' && data.itemDescription.trim() === '')) {
      throw new Error('Item description is required.');
    }
    if (!data.defectDescription || (typeof data.defectDescription === 'string' && data.defectDescription.trim() === '')) {
      throw new Error('Defect description is required.');
    }
    if (!data.qualityDate || (typeof data.qualityDate === 'string' && data.qualityDate.trim() === '')) {
      throw new Error('Quality date is required.');
    }

    // Identity / workflow
    this.#_ncrNumber = toRequiredString(data.ncrNumber);
    this.#_currentStage = normalizeStage(data.currentStage);

    // Record version used to reject stale submissions from other tabs.
    const version = Number(data.version);
    this.version = Number.isSafeInteger(version) && version >= 0 ? version : 0;

    // Quality Representative section
    this.process = toRequiredString(data.process);
    this.supplier = typeof data.supplier === 'string' ? data.supplier.trim() : data.supplier;
    this.productionNumber = toRequiredString(data.productionNumber);
    this.salesOrderNumber = toRequiredString(data.salesOrderNumber);
    this.quantityReceived = toNullableInteger(data.quantityReceived);
    if (this.quantityReceived !== null && (!Number.isSafeInteger(this.quantityReceived) || this.quantityReceived < 0)) {
      throw new Error('Quantity received must be a non-negative integer.');
    }

    const quantityDefective = Number(data.quantityDefective);
    if (!Number.isSafeInteger(quantityDefective) || quantityDefective < 1) {
      throw new Error('Quantity defective must be a positive integer.');
    }
    this.quantityDefective = quantityDefective;
    this.itemDescription = toRequiredString(data.itemDescription);
    this.defectDescription = toRequiredString(data.defectDescription);
    this.qualityDate = toRequiredString(data.qualityDate);
    this.qualityRepresentative = toNullableString(data.qualityRepresentative);
    this.itemNonconforming = toNullableBoolean(data.itemNonconforming);
    this.defectAttachments = toNullableString(data.defectAttachments);
    this.attachments = toUniqueStringArray(data.attachments);
    this.additionalInformation = toNullableString(data.additionalInformation);
    this.dueDate = data.dueDate ?? null;

    // Engineering section
    const disposition = typeof data.disposition === 'string'
      ? data.disposition.trim().toUpperCase()
      : data.disposition;
    this.disposition = disposition || Disposition.DEFAULT;
    this.notifyCustomer = toNullableBoolean(data.notifyCustomer);
    this.customerNotificationDetails = toNullableString(data.customerNotificationDetails);
    this.nextStep = toNullableString(data.nextStep ?? data.engineeringNotes);
    this.updateDrawing = toNullableBoolean(data.updateDrawing);
    this.revisionNumber = toNullableString(data.revisionNumber);
    this.updatedRevisionNum = toNullableString(data.updatedRevisionNum);
    this.revisionDate = toNullableString(data.revisionDate);
    this.engineerName = toNullableString(data.engineerName);
    this.engineerDate = toNullableString(data.engineerDate);
    this.engineerNeeded = toNullableBoolean(data.engineerNeeded) ?? true;

    // Purchasing / Operations section
    this.decision = toNullableString(data.decision);
    this.carRaised = toNullableBoolean(data.carRaised);
    this.carNumber = toNullableString(data.carNumber);
    this.followUpRequired = toNullableBoolean(data.followUpRequired);
    this.followUpType = toNullableString(data.followUpType);
    this.followUpDate = toNullableString(data.followUpDate);
    this.operationsNotes = toNullableString(data.operationsNotes);
    this.operationName = toNullableString(data.operationName);
    this.purchasingDate = toNullableString(data.purchasingDate);

    // Verification / Closure section
    this.acceptable = toNullableBoolean(data.acceptable);
    this.newNCRNumber = toNullableString(data.newNCRNumber);
    this.inspectorName = toNullableString(data.inspectorName);
    this.inspectionDate = toNullableString(data.inspectionDate);
    this.ncrClosed = toNullableBoolean(data.ncrClosed) ?? false;
    this.qualityDept = toNullableString(data.qualityDept);
    this.qualityDeptDate = toNullableString(data.qualityDeptDate);
    this.closingNotes = toNullableString(data.closingNotes);

    // Archive metadata is optional so older seed/import records remain valid.
    this.archivedAt = data.archivedAt ?? null;
    this.archivedBy = data.archivedBy ?? null;

    // Attribution / ownership
    this.employees = normalizeEmployeeIds(data.employees);
    this.createdBy = toNullableString(data.createdBy);
    this.creatorDepartment = toNullableString(data.creatorDepartment);
    this.createdAt = toNullableString(data.createdAt);
    this.linkedFromNcrNumber = toNullableString(data.linkedFromNcrNumber);
    this.linkedNcrNumbers = toUniqueStringArray(data.linkedNcrNumbers);

    // Keep one malformed closure value from making the whole NCR unloadable.
    // Unreadable entries are still written back through toJSON() so a later
    // save cannot silently delete them.
    const closureRequest = parseClosureRequest(data.closureRequest);
    this.closureRequest = closureRequest.request;
    const closureHistory = normalizeClosureRequestHistory(data.closureRequestHistory);
    this.closureRequestHistory = closureHistory.requests;
    this.#_closureRequestHistoryUnreadable = closureHistory.unreadable;
    const unreadableHistoryCount = closureHistory.unreadable.length;

    if (closureRequest.unreadable) {
      this.#_closureRequestHistoryUnreadable.push(closureRequest.unreadable);
      console.warn(`NCR ${this.NCRNumber} has an unreadable closure request; it was preserved in closure history.`);
    }
    if (unreadableHistoryCount > 0) {
      console.warn(`NCR ${this.NCRNumber} has ${unreadableHistoryCount} unreadable closure history entr${unreadableHistoryCount === 1 ? 'y' : 'ies'}; they were preserved.`);
    }

    this.adminAction = data.adminAction ?? null;
  }

  // Getters
  get NCRNumber() {
    return this.#_ncrNumber.trim();
  }

  get CurrentStage() {
    return String(this.#_currentStage ?? NCRStage.IDENTIFIED).trim() || NCRStage.IDENTIFIED;
  }

  get StageLabel() {
    return getStageLabel(this.CurrentStage);
  }

  get ActionLabel() {
    return getActionLabel(this.CurrentStage);
  }

  get IsClosed() {
    return this.CurrentStage === NCRStage.CLOSED;
  }

  get HasPendingClosureRequest() {
    return this.closureRequest?.isPending === true;
  }

  get NextAction() {
    return getNextAction(this.CurrentStage);
  }

  // Legacy alias: engineering notes are now represented by nextStep.
  get engineeringNotes() {
    return this.nextStep;
  }

  set engineeringNotes(value) {
    this.nextStep = toNullableString(value);
  }

  canPerformNextAction(employee) {
    return canPerformNextAction(employee, this.CurrentStage);
  }

  canRequestClosure(account) {
    return NCR.isClosureRequester(account) &&
      !this.IsClosed &&
      !this.closureRequest?.isPending &&
      !this.closureRequest?.isApproved;
  }

  canDecideClosure(account) {
    return NCR.isClosureReviewer(account) && this.HasPendingClosureRequest;
  }

  canCloseDirectly(account) {
    if (!NCR.isDirectCloser(account) || this.IsClosed || this.HasPendingClosureRequest) {
      return false;
    }

    return account.isAdmin || this.CurrentStage === NCRStage.IDENTIFIED;
  }

  /* Stages of submission logic */

  // Stage 2: Engineering Review (kept as a compatibility wrapper).
  engineeringReviewCheck(employee, disposition, engineeringNotes, extras = {}) {
    if (this.CurrentStage !== NCRStage.IDENTIFIED) {
      throw new Error(`Workflow Error: Engineering review is only available at ${NCRStage.IDENTIFIED}.`);
    }

    return this.performNextAction(employee, {
      disposition,
      nextStep: engineeringNotes,
      ...extras
    });
  }

  // Generic stage action: validate, apply the stage's fields, set auto fields,
  // append the acting employee, and advance the stage.
  performNextAction(employee, updates = {}, options = {}) {
    const action = this.NextAction;
    if (!action) {
      throw new Error(`Error: NCR #${this.#_ncrNumber} is closed and cannot be changed. To report a continuation, please open a new NCR Report and link it to this NCR's number.`);
    }

    this._validatePermission(employee, action.requiredDepartments, this.CurrentStage);

    const isExecutionStage = this.CurrentStage === NCRStage.REWORK_EXECUTION;
    const allowedKeys = new Set(action.fields);
    if (isExecutionStage) {
      allowedKeys.add('newNCRNumber');
    }

    const normalizedUpdates = {};
    for (const key of allowedKeys) {
      if (!(key in updates)) {
        continue;
      }
      const value = updates[key];
      if (['notifyCustomer', 'updateDrawing', 'carRaised', 'followUpRequired', 'acceptable'].includes(key)) {
        normalizedUpdates[key] = toNullableBoolean(value);
      } else {
        normalizedUpdates[key] = toNullableString(value);
      }
    }

    const candidate = { ...this.toJSON(), ...normalizedUpdates };

    // Clear fields whose controlling answer is not true/selected.
    if (candidate.notifyCustomer !== true) {
      candidate.customerNotificationDetails = null;
    }
    if (candidate.disposition !== Disposition.REPAIR && candidate.disposition !== Disposition.REWORK) {
      candidate.nextStep = null;
    }
    if (candidate.updateDrawing !== true) {
      candidate.revisionNumber = null;
      candidate.updatedRevisionNum = null;
      candidate.revisionDate = null;
    }
    if (candidate.carRaised !== true) {
      candidate.carNumber = null;
    }
    if (candidate.followUpRequired !== true) {
      candidate.followUpType = null;
      candidate.followUpDate = null;
    }

    const errors = validateStageRequirements(this.CurrentStage, candidate, getTodayISO());
    if (errors.length > 0) {
      throw new Error(errors.join(' '));
    }

    // A pending closure request must be decided before the normal workflow can
    // archive the NCR, otherwise the request would stay pending forever.
    let nextStage = action.nextStage;

    // Failed re-inspection: the original NCR closes immediately and the linked
    // continuation NCR becomes the active record.
    if (this.CurrentStage === NCRStage.REWORK_EXECUTION &&
        candidate.acceptable === false &&
        candidate.newNCRNumber) {
      nextStage = NCRStage.CLOSED;
    }

    if (nextStage === NCRStage.CLOSED && this.HasPendingClosureRequest) {
      throw new Error(`NCR ${this.NCRNumber} has a pending closure request. Quality or an administrator must approve or reject it before the NCR can be archived.`);
    }

    for (const key of action.fields) {
      if (key === 'nextStep') {
        this.nextStep = candidate.nextStep;
      } else if (key in candidate) {
        this[key] = candidate[key];
      }
    }

    if (isExecutionStage && candidate.newNCRNumber) {
      this.newNCRNumber = toNullableString(candidate.newNCRNumber);
      if (this.newNCRNumber && !this.linkedNcrNumbers.includes(this.newNCRNumber)) {
        this.linkedNcrNumbers.push(this.newNCRNumber);
      }
    }

    if (employee?.ID !== null && employee?.ID !== undefined &&
        !this.employees.some(id => isSameEmployeeId(id, employee.ID))) {
      this.employees.push(employee.ID);
    }

    const today = getTodayISO();

    switch (this.CurrentStage) {
      case NCRStage.IDENTIFIED:
        this.engineerName = employee?.FullName ?? null;
        this.engineerDate = today;
        break;
      case NCRStage.ENGINEERING_REVIEW:
        this.operationName = employee?.FullName ?? null;
        this.purchasingDate = today;
        break;
      case NCRStage.REWORK_EXECUTION:
        this.inspectorName = employee?.FullName ?? null;
        this.inspectionDate = today;
        break;
      case NCRStage.VERIFICATION:
        this.qualityDept = Department.QUALITY;
        this.qualityDeptDate = today;
        break;
      default:
        break;
    }

    const previousStage = this.CurrentStage;
    this.#_currentStage = nextStage;

    if (nextStage === NCRStage.CLOSED) {
      this.ncrClosed = true;
      this.qualityDept = this.qualityDept ?? Department.QUALITY;
      this.qualityDeptDate = this.qualityDeptDate ?? today;
      this.archivedAt = new Date().toISOString();
      this.archivedBy = options.actingUsername ?? employee?.FullName ?? null;
    }

    this.version = (Number(this.version) || 0) + 1;

    if (options.adminAction) {
      this.adminAction = options.adminAction;
    }

    return { previousStage, currentStage: this.CurrentStage };
  }

  // Permissions/Security Helpers, stricter type validation on sec related logic
  _validatePermission(employee, requiredDepartments, stageRequirement) {
    // Case: NCR Closed
    if (this.#_currentStage === NCRStage.CLOSED) {
      throw new Error(`Error: NCR #${this.#_ncrNumber} is closed and cannot be changed. To report a continuation, please open a new NCR Report and link it to this NCR's number.`);
    }
    // Case: Action does not meet the stage requirement to process the employee's request
    if (stageRequirement !== null && stageRequirement !== undefined && this.#_currentStage !== stageRequirement) {
      throw new Error(`Workflow Error: NCR is currently in ${this.#_currentStage}. Please wait until ${stageRequirement} to update this NCR, or contact your administrator.`);
    }

    const departments = normalizeRequiredDepartments(requiredDepartments);

    // Case: Unauthorized employee tries to change an NCR
    if (!employee || !departments.includes(employee.department)) {
      const departmentName = employee?.department ?? 'Unknown department';
      throw new Error(`Security Error (${departmentName} is not ${departments.join(' or ')}): You do not currently have permission to execute actions on this NCR. If you believe this is a mistake, please contact your administrator.`);
    }
  }

  toJSON() {
    return {
      ncrNumber: this.#_ncrNumber,
      currentStage: this.#_currentStage,
      version: this.version,

      // Quality Representative
      process: this.process,
      supplier: this.supplier,
      productionNumber: this.productionNumber,
      salesOrderNumber: this.salesOrderNumber,
      quantityReceived: this.quantityReceived,
      quantityDefective: this.quantityDefective,
      itemDescription: this.itemDescription,
      defectDescription: this.defectDescription,
      itemNonconforming: this.itemNonconforming,
      defectAttachments: this.defectAttachments,
      attachments: [...this.attachments],
      additionalInformation: this.additionalInformation,
      qualityRepresentative: this.qualityRepresentative,
      qualityDate: this.qualityDate,
      engineerNeeded: this.engineerNeeded,
      dueDate: this.dueDate,

      // Engineering
      disposition: this.disposition,
      notifyCustomer: this.notifyCustomer,
      customerNotificationDetails: this.customerNotificationDetails,
      nextStep: this.nextStep,
      engineeringNotes: this.nextStep,
      updateDrawing: this.updateDrawing,
      revisionNumber: this.revisionNumber,
      updatedRevisionNum: this.updatedRevisionNum,
      revisionDate: this.revisionDate,
      engineerName: this.engineerName,
      engineerDate: this.engineerDate,

      // Purchasing / Operations
      decision: this.decision,
      carRaised: this.carRaised,
      carNumber: this.carNumber,
      followUpRequired: this.followUpRequired,
      followUpType: this.followUpType,
      followUpDate: this.followUpDate,
      operationsNotes: this.operationsNotes,
      operationName: this.operationName,
      purchasingDate: this.purchasingDate,

      // Verification / Closure
      acceptable: this.acceptable,
      newNCRNumber: this.newNCRNumber,
      inspectorName: this.inspectorName,
      inspectionDate: this.inspectionDate,
      ncrClosed: this.ncrClosed,
      qualityDept: this.qualityDept,
      qualityDeptDate: this.qualityDeptDate,
      closingNotes: this.closingNotes,

      // Archive / attribution / links
      archivedAt: this.archivedAt,
      archivedBy: this.archivedBy,
      employees: [...this.employees],
      createdBy: this.createdBy,
      creatorDepartment: this.creatorDepartment,
      createdAt: this.createdAt,
      linkedFromNcrNumber: this.linkedFromNcrNumber,
      linkedNcrNumbers: [...this.linkedNcrNumbers],
      closureRequest: this.closureRequest ? this.closureRequest.toJSON() : null,
      closureRequestHistory: [
        ...this.closureRequestHistory.map(request => request.toJSON()),
        ...this.#_closureRequestHistoryUnreadable
      ],
      adminAction: this.adminAction
    };
  }

  closeForClosureRequest({
    decidedBy,
    note = null,
    continuationNcrNumber = null,
    closedAt = null
  } = {}) {
    if (this.IsClosed) {
      throw new Error(`NCR ${this.NCRNumber} is already closed.`);
    }

    const decidedByValue = toNullableString(decidedBy);
    if (!decidedByValue) {
      throw new Error('A user is required to close this NCR.');
    }

    const continuation = toNullableString(continuationNcrNumber);
    const timestamp = closedAt ? String(closedAt) : new Date().toISOString();

    this.#_currentStage = NCRStage.CLOSED;
    this.ncrClosed = true;
    this.qualityDept = Department.QUALITY;
    this.qualityDeptDate = getTodayISO();
    this.archivedAt = timestamp;
    this.archivedBy = decidedByValue;
    this.closingNotes = toNullableString(note) ?? this.closingNotes;

    if (continuation) {
      this.newNCRNumber = continuation;
      if (!this.linkedNcrNumbers.includes(continuation)) {
        this.linkedNcrNumbers.push(continuation);
      }
    }

    this.version = (Number(this.version) || 0) + 1;
    return this;
  }

  startClosureRequest(data) {
    if (this.IsClosed) {
      throw new Error(`NCR ${this.NCRNumber} is already closed.`);
    }
    if (this.closureRequest?.isPending) {
      throw new Error(`NCR ${this.NCRNumber} already has a pending closure request.`);
    }
    if (this.closureRequest?.isApproved) {
      throw new Error(`NCR ${this.NCRNumber} already has an approved closure request.`);
    }

    const request = ClosureRequest.fromJSON(data);
    if (!request) {
      throw new Error('A closure request is required.');
    }

    if (this.closureRequest) {
      this.closureRequestHistory.push(this.closureRequest);
    }

    this.closureRequest = request;
    return request;
  }

  closeDirectly({ closedBy, note = null, closedAt = null } = {}) {
    if (this.HasPendingClosureRequest) {
      throw new Error(`NCR ${this.NCRNumber} has a pending closure request. Resolve it before closing.`);
    }

    return this.closeForClosureRequest({
      decidedBy: closedBy,
      note,
      closedAt
    });
  }

  // NCR creation is a Quality responsibility. Admins may create from any
  // preview; employees in other departments report issues to Quality instead.
  static canCreateNcr(account) {
    if (!account || account.isReadonly) {
      return false;
    }

    return account.isAdmin || account.employee?.department === Department.QUALITY;
  }

  // Engineering, Purchasing, and Operations may ask Quality/Admin to close an
  // NCR; they do not close the record directly themselves. Admin closes
  // directly instead of filing a request.
  static isClosureRequester(account) {
    if (!account || account.isReadonly) {
      return false;
    }

    return [
      Department.ENGINEERING,
      Department.PROCUREMENT,
      Department.OPERATIONS
    ].includes(account.employee?.department);
  }

  // Quality/Admin decide closure requests.
  static isClosureReviewer(account) {
    if (!account || account.isReadonly) {
      return false;
    }

    return account.isAdmin || account.employee?.department === Department.QUALITY;
  }

  // Admin may close any active NCR directly. Quality may close directly only
  // before Engineering Review starts.
  static isDirectCloser(account) {
    if (!account || account.isReadonly) {
      return false;
    }

    return account.isAdmin || account.employee?.department === Department.QUALITY;
  }

  // Validate the Quality Representative section for a new submission.
  static validateQualitySection(data) {
    const errors = [];

    for (const [key, label] of [
      ['process', 'Process'],
      ['supplier', 'Supplier'],
      ['productionNumber', 'PO or Prod. No.'],
      ['salesOrderNumber', 'Sales order number'],
      ['itemDescription', 'Description of item'],
      ['defectDescription', 'Description of defect'],
      ['qualityDate', 'Quality date']
    ]) {
      if (isMissing(data[key])) {
        errors.push(`${label} is required.`);
      }
    }

    const quantityDefective = Number(data.quantityDefective);
    if (!Number.isSafeInteger(quantityDefective) || quantityDefective < 1) {
      errors.push('Quantity defective must be a positive integer.');
    }

    const quantityReceived = Number(data.quantityReceived);
    if (isMissing(data.quantityReceived) ||
        !Number.isSafeInteger(quantityReceived) || quantityReceived < 0) {
      errors.push('Quantity received must be a non-negative integer.');
    }

    if (typeof data.itemNonconforming !== 'boolean') {
      errors.push('Item marked nonconforming is required.');
    }

    return errors;
  }

  // Build a new NCR from the Quality section of a parent whose re-inspection failed.
  static createLinkedFrom(parent, { ncrNumber, employee = null, actingUsername = null } = {}) {
    if (!parent || !ncrNumber) {
      throw new Error('A parent NCR and a new NCR number are required.');
    }

    return new NCR({
      ncrNumber,
      currentStage: NCRStage.IDENTIFIED,
      process: parent.process,
      supplier: parent.supplier,
      productionNumber: parent.productionNumber,
      salesOrderNumber: parent.salesOrderNumber,
      quantityReceived: parent.quantityReceived,
      quantityDefective: parent.quantityDefective,
      itemDescription: parent.itemDescription,
      defectDescription: parent.defectDescription,
      itemNonconforming: parent.itemNonconforming,
      defectAttachments: parent.defectAttachments,
      attachments: [...parent.attachments],
      additionalInformation: parent.additionalInformation,
      qualityRepresentative: employee?.FullName ?? null,
      qualityDate: getTodayISO(),
      disposition: Disposition.DEFAULT,
      employees: employee?.ID !== null && employee?.ID !== undefined ? [employee.ID] : [],
      createdBy: actingUsername,
      creatorDepartment: employee?.department ?? null,
      createdAt: new Date().toISOString(),
      linkedFromNcrNumber: parent.NCRNumber
    });
  }
}

function isMissing(value) {
  return value === null || value === undefined ||
    (typeof value === 'string' && value.trim() === '');
}

function toNullableString(value) {
  if (isMissing(value)) {
    return null;
  }
  return String(value).trim() || null;
}

function toRequiredString(value) {
  return typeof value === 'string' ? value.trim() : String(value).trim();
}

function toNullableBoolean(value) {
  if (value === true || value === false) {
    return value;
  }
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(normalized)) return true;
    if (['false', 'no', 'n', '0'].includes(normalized)) return false;
  }
  return null;
}

function toNullableInteger(value) {
  if (isMissing(value)) {
    return null;
  }
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : NaN;
}

function toUniqueStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set();
  const result = [];

  for (const item of value) {
    if (isMissing(item)) {
      continue;
    }
    const normalized = String(item).trim();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
}

function parseClosureRequest(value) {
  if (value === null || value === undefined) {
    return { request: null, unreadable: null };
  }

  try {
    return { request: ClosureRequest.fromJSON(value), unreadable: null };
  } catch {
    return { request: null, unreadable: value };
  }
}

function normalizeClosureRequestHistory(value) {
  if (value === null || value === undefined) {
    return { requests: [], unreadable: [] };
  }

  // Preserve a non-array container as one entry instead of dropping it.
  const entries = Array.isArray(value) ? value : [value];
  const requests = [];
  const unreadable = [];

  for (const item of entries) {
    if (item === null || item === undefined) {
      continue;
    }

    try {
      const request = ClosureRequest.fromJSON(item);
      if (request) {
        requests.push(request);
      }
    } catch {
      // Preserve malformed entries in storage instead of dropping them.
      unreadable.push(item);
    }
  }

  return { requests, unreadable };
}

function normalizeStage(value) {
  const stage = String(value ?? NCRStage.IDENTIFIED).trim().toUpperCase();
  if (!stage) {
    return NCRStage.IDENTIFIED;
  }
  return STAGE_ALIASES[stage] ?? stage;
}

function getTodayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeRequiredDepartments(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (value === null || value === undefined) {
    return [];
  }
  return [value];
}
