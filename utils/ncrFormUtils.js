/*
  author:      Randy Duquette
  date:        2026-11-07
  title:       ncrFormUtils.js
  description: Shared helpers for reading, filling, and validating the NCR create/edit forms.
*/

import { Disposition, DispositionOptions, getDispositionLabel } from '../models/Disposition.js';
import { NCRProcessOptions } from '../models/NCRProcess.js';
import { PurchasingDecisionOptions, getPurchasingDecisionLabel } from '../models/PurchasingDecision.js';
import { Supplier, getSupplierName } from '../models/Supplier.js';
import { NCRWorkflow } from '../models/NCRStage.js';
import { DocumentInfo } from '../models/DocumentInfo.js';

// Form id -> model property and value type.
export const FORM_FIELDS = Object.freeze([
  { id: 'process', key: 'process', type: 'string' },
  { id: 'supplier', key: 'supplier', type: 'string' },
  { id: 'production-number', key: 'productionNumber', type: 'string' },
  { id: 'sales-order-number', key: 'salesOrderNumber', type: 'string' },
  { id: 'item-description', key: 'itemDescription', type: 'string' },
  { id: 'quantity-received', key: 'quantityReceived', type: 'number' },
  { id: 'quantity-defective', key: 'quantityDefective', type: 'number' },
  { id: 'defect-description', key: 'defectDescription', type: 'string' },
  { id: 'item-nonconforming', key: 'itemNonconforming', type: 'boolean' },
  { id: 'defect-attachments', key: 'defectAttachments', type: 'string' },
  { id: 'additional-information', key: 'additionalInformation', type: 'string' },
  { id: 'quality-representative', key: 'qualityRepresentative', type: 'string' },
  { id: 'quality-date', key: 'qualityDate', type: 'string' },

  { id: 'disposition', key: 'disposition', type: 'string' },
  { id: 'notify-customer', key: 'notifyCustomer', type: 'boolean' },
  { id: 'customer-notification-details', key: 'customerNotificationDetails', type: 'string' },
  { id: 'next-step', key: 'nextStep', type: 'string' },
  { id: 'update-drawing', key: 'updateDrawing', type: 'boolean' },
  { id: 'revision-number', key: 'revisionNumber', type: 'string' },
  { id: 'updated-revision-num', key: 'updatedRevisionNum', type: 'string' },
  { id: 'revision-date', key: 'revisionDate', type: 'string' },
  { id: 'engineer-name', key: 'engineerName', type: 'string' },
  { id: 'engineer-date', key: 'engineerDate', type: 'string' },

  { id: 'decision', key: 'decision', type: 'string' },
  { id: 'car-raised', key: 'carRaised', type: 'boolean' },
  { id: 'car-number', key: 'carNumber', type: 'string' },
  { id: 'follow-up-required', key: 'followUpRequired', type: 'boolean' },
  { id: 'follow-up-type', key: 'followUpType', type: 'string' },
  { id: 'follow-up-date', key: 'followUpDate', type: 'string' },
  { id: 'operations-notes', key: 'operationsNotes', type: 'string' },
  { id: 'operation-name', key: 'operationName', type: 'string' },
  { id: 'purchasing-date', key: 'purchasingDate', type: 'string' },

  { id: 'acceptable', key: 'acceptable', type: 'boolean' },
  { id: 'new-ncr-number', key: 'newNCRNumber', type: 'string' },
  { id: 'inspector-name', key: 'inspectorName', type: 'string' },
  { id: 'inspection-date', key: 'inspectionDate', type: 'string' },
  { id: 'ncr-closed', key: 'ncrClosed', type: 'string' },
  { id: 'quality-dept', key: 'qualityDept', type: 'string' },
  { id: 'quality-dept-date', key: 'qualityDeptDate', type: 'string' },
  { id: 'closing-notes', key: 'closingNotes', type: 'string' }
]);

export function getTodayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Since HTML form inputs are strings, we need to convert certain values for them to read as their native types.

export function readBoolean(value) {
  if (value === true || value === 'true' || value === 'yes' || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === 'no' || value === '0') {
    return false;
  }
  return null;
}

export function setValue(elementId, value, root = document) {
  const element = root.getElementById?.(elementId) ?? root.querySelector?.(`#${elementId}`);
  if (!element) {
    return;
  }
  element.value = value === null || value === undefined ? '' : String(value);
}

export function setSelectBoolean(select, value) {
  if (!select) {
    return;
  }
  select.value = value === true ? 'true' : value === false ? 'false' : '';
}

export function readField(element, type) {
  if (!element) {
    return null;
  }

  if (type === 'boolean') {
    return readBoolean(element.value);
  }
  if (type === 'number') {
    return element.value === '' ? null : Number(element.value);
  }
  return element.value.trim();
}

export function readNcrForm(root = document) {
  const values = {};

  for (const field of FORM_FIELDS) {
    const element = root.getElementById?.(field.id) ?? root.querySelector?.(`#${field.id}`);
    if (element) {
      values[field.key] = readField(element, field.type);
    }
  }

  if ('supplier' in values) {
    values.supplier = getSupplierName(values.supplier);
  }

  return values;
}

export function fillNcrForm(root, record) {
  for (const field of FORM_FIELDS) {
    const element = root.getElementById?.(field.id) ?? root.querySelector?.(`#${field.id}`);
    if (!element) {
      continue;
    }

    let value = record?.[field.key];

    if (field.key === 'supplier') {
      value = getSupplierName(value);
    }

    if (field.key === 'disposition' && value === Disposition.DEFAULT) {
      value = '';
    }

    if (field.type === 'boolean') {
      setSelectBoolean(element, value);
    } else {
      element.value = value === null || value === undefined ? '' : String(value);
    }
  }
}

function appendOption(select, value, label, selected = false) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  option.selected = selected;
  select.append(option);
  return option;
}

function populateSelect(elementId, options, currentValue, { includePlaceholder = false } = {}) {
  const select = document.getElementById(elementId);
  if (!select) {
    return;
  }

  // Keep any existing placeholder option, remove the rest.
  const placeholder = select.querySelector('option[value=""]');
  select.replaceChildren();
  if (includePlaceholder || placeholder) {
    const placeholderOption = appendOption(select, '', placeholder?.textContent ?? 'Select an option');
    if (placeholder?.disabled) {
      placeholderOption.disabled = true;
    }
  }

  const values = [];
  for (const option of options) {
    const value = typeof option === 'object' ? option.value : option;
    const label = typeof option === 'object' ? option.label : option;
    values.push(String(value));
    appendOption(select, value, label);
  }

  if (currentValue !== null && currentValue !== undefined && String(currentValue).trim() !== '') {
    const value = String(currentValue);
    if (!values.includes(value)) {
      appendOption(select, value, `${value} (legacy)`);
    }
    select.value = value;
  }
}

export function populateSupplierSelect(elementId = 'supplier', currentValue = '') {
  populateSelect(elementId, Object.values(Supplier), getSupplierName(currentValue), {
    includePlaceholder: true
  });
}

export function populateProcessSelect(elementId = 'process', currentValue = '') {
  populateSelect(elementId, NCRProcessOptions, currentValue, { includePlaceholder: true });
}

export function populateDispositionSelect(elementId = 'disposition', currentValue = '') {
  // DEFAULT is a sentinel, not a selectable state; RMA is legacy and may be shown.
  const value = currentValue === Disposition.DEFAULT ? '' : currentValue;
  populateSelect(elementId, DispositionOptions, value, { includePlaceholder: true });
}

export function populateDecisionSelect(elementId = 'decision', currentValue = '') {
  populateSelect(elementId, PurchasingDecisionOptions, currentValue, { includePlaceholder: true });
}

export function applyConditionalVisibility(root, values) {
  const visibility = {
    'notify-customer': values.notifyCustomer === true,
    'next-step': values.disposition === Disposition.REPAIR || values.disposition === Disposition.REWORK,
    'update-drawing': values.updateDrawing === true,
    'car-number': values.carRaised === true,
    'follow-up': values.followUpRequired === true,
    'new-ncr': values.acceptable === false
  };

  for (const element of root.querySelectorAll('[data-conditional]')) {
    const visible = Boolean(visibility[element.dataset.conditional]);
    element.hidden = !visible;

    if ('disabled' in element) {
      element.disabled = !visible || element.dataset.alwaysDisabled === 'true';
    }

    if (element.dataset.conditionalRequired === 'true') {
      element.required = visible;
    }
  }
}

export function getStageUpdates(stage, values) {
  const action = NCRWorkflow[stage];
  if (!action) {
    return {};
  }

  const updates = {};
  for (const key of action.fields) {
    if (key in values) {
      updates[key] = values[key];
    }
  }
  return updates;
}

export function renderDocumentInfo(container = document.getElementById('document-meta')) {
  if (!container) {
    return;
  }

  const rows = [
    ['Document No.', DocumentInfo.number],
    ['Document Title', DocumentInfo.title],
    ['Document Author', DocumentInfo.author],
    ['Document Date', DocumentInfo.documentDate],
    ['Approved By', DocumentInfo.approvedBy],
    ['Revision No.', DocumentInfo.revision],
    ['Revision Date', DocumentInfo.revisionDate],
    ['Page', `1 of ${DocumentInfo.pageCount}`]
  ];

  container.replaceChildren();
  const title = document.createElement('h2');
  title.textContent = `${DocumentInfo.company} — ${DocumentInfo.title}`;
  const list = document.createElement('dl');

  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    list.append(term, description);
  }

  container.append(title, list);
}

export function formatDisposition(value) {
  return getDispositionLabel(value);
}

export function formatDecision(value) {
  return getPurchasingDecisionLabel(value);
}

// Builds a condensed review summary of the non-blank fields in `keys`, read from
// the live form. Labels come from each field's <label> element. Returns an array
// of [label, value] rows, or [] when nothing is filled.
export function buildReviewSummary(root, keys) {
  const values = readNcrForm(root);
  const keySet = new Set(keys);
  const rows = [];

  for (const field of FORM_FIELDS) {
    if (!keySet.has(field.key)) {
      continue;
    }

    const value = values[field.key] === false ? 'No' : values[field.key];
    const isBlank =
      value === null || value === undefined || value === '';
    if (isBlank) {
      continue;
    }

    const label = summaryFieldLabel(root, field.id) || field.key;
    rows.push([label, formatReviewValue(value, field.key)]);
  }

  return rows;
}

// Renders review rows into a <dl class="dialog-summary"> node for a dialog.
// Returns null when there is nothing to show, so callers can render nothing.
export function reviewSummaryNode(root, keys) {
  const rows = buildReviewSummary(root, keys);
  if (rows.length === 0) {
    return null;
  }

  const list = document.createElement('dl');
  list.className = 'dialog-summary';
  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = label;
    const desc = document.createElement('dd');
    desc.textContent = value;
    list.append(term, desc);
  }
  return list;
}

function summaryFieldLabel(root, fieldId) {
  const labelEl = root.querySelector(`label[for="${fieldId}"]`);
  if (!labelEl) {
    return null;
  }
  return labelEl.textContent.trim().replace(/[:\s]+$/, '');
}

function formatReviewValue(value, key) {
  if (key === 'disposition') {
    return formatDisposition(value);
  }
  if (value === true) {
    return 'Yes';
  }
  return String(value);
}
