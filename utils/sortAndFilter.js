import { NCRStage, NCRWorkflow } from '../models/NCRStage.js';
import { getSupplierName } from '../models/Supplier.js';
import { isOverdue } from './statsHelper.js';

export const PAGE_SIZE = 10;

export function isDraftRecord(record) {
  return Boolean(record?.draftId);
}

export function getRecordStage(record) {
  return String(record?.CurrentStage ?? record?.currentStage ?? NCRStage.IDENTIFIED).trim().toUpperCase();
}

export function isClosedRecord(record) {
  return getRecordStage(record) === NCRStage.CLOSED;
}

export function getRecordNumber(record) {
  if (!record) {
    return '';
  }

  if (isDraftRecord(record)) {
    return record.ncrNumber ? `NCR ${record.ncrNumber} (draft)` : `Draft ${record.draftId}`;
  }

  return String(record.NCRNumber ?? record.ncrNumber ?? '');
}

export function toTimestamp(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }

  const text = String(value);

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T00:00:00`);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

export function getRecordDate(record, key = 'date') {
  if (!record) {
    return null;
  }

  if (key === 'archived') {
    return toTimestamp(record.archivedAt);
  }

  if (key === 'quality') {
    return toTimestamp(record.qualityDate);
  }

  if (isDraftRecord(record)) {
    return toTimestamp(record.savedAt ?? record.createdAt);
  }

  if (key === 'date') {
    return toTimestamp(record.dueDate ?? record.qualityDate);
  }

  return toTimestamp(record[key]);
}

export function getDepartmentQueueStages(department) {
  if (!department) {
    return [];
  }

  return Object.entries(NCRWorkflow)
    .filter(([, action]) => action?.requiredDepartments?.includes(department))
    .map(([stage]) => stage);
}

export function isInDepartmentQueue(record, department) {
  if (!department || isDraftRecord(record) || isClosedRecord(record)) {
    return false;
  }

  return getDepartmentQueueStages(department).includes(getRecordStage(record));
}

function getEmployeeName(id, employeeNames) {
  if (id === null || id === undefined) {
    return '';
  }

  const key = String(id);

  if (employeeNames instanceof Map) {
    return employeeNames.get(key) ?? '';
  }

  if (employeeNames && typeof employeeNames === 'object') {
    return employeeNames[key] ?? '';
  }

  return '';
}

function getOwnerNames(record, employeeNames) {
  const names = [];

  if (record?.qualityRepresentative) {
    names.push(record.qualityRepresentative);
  }

  if (Array.isArray(record?.employees)) {
    for (const id of record.employees) {
      const name = getEmployeeName(id, employeeNames);
      if (name) {
        names.push(name);
      }
    }
  }

  if (record?.createdBy) {
    names.push(record.createdBy);
  }

  return names;
}

export function getPrimaryOwnerName(record, employeeNames) {
  if (!record) {
    return '';
  }

  if (record.qualityRepresentative) {
    return record.qualityRepresentative;
  }

  if (Array.isArray(record.employees)) {
    for (const id of record.employees) {
      const name = getEmployeeName(id, employeeNames);
      if (name) {
        return name;
      }
    }
  }

  return record.createdBy ?? '';
}

export function matchesSearch(record, query, employeeNames) {
  const term = String(query ?? '').trim().toLowerCase();

  if (!term) {
    return true;
  }

  const values = [
    getRecordNumber(record),
    record?.draftId,
    record?.itemDescription,
    record?.defectDescription,
    getSupplierName(record?.supplier),
    record?.process,
    record?.qualityRepresentative,
    record?.createdBy,
    record?.archivedBy,
    record?.closureRequest?.requestedBy,
    record?.closureRequest?.reason,
    record?.closureRequest?.note,
    record?.closureRequest?.decidedBy,
    record?.closureRequest?.decisionNote,
    ...getOwnerNames(record, employeeNames)
  ];

  return values.some(value => String(value ?? '').toLowerCase().includes(term));
}

export function hasPendingClosureRequest(record) {
  return record?.HasPendingClosureRequest === true ||
    record?.closureRequest?.isPending === true;
}

export function filterRecords(records, filters = {}, employeeNames) {
  const tab = filters.tab ?? 'active';
  const stage = filters.stage ?? 'all';
  const queueStages = filters.department ? getDepartmentQueueStages(filters.department) : [];
  const list = Array.isArray(records) ? records : [];

  return list.filter(record => {
    if (!record) {
      return false;
    }

    if (tab === 'drafts' && !isDraftRecord(record)) {
      return false;
    }

    if (tab === 'active' && (isDraftRecord(record) || isClosedRecord(record))) {
      return false;
    }

    if (tab === 'archive' && (isDraftRecord(record) || !isClosedRecord(record))) {
      return false;
    }

    if (tab === 'closure' &&
        (isDraftRecord(record) || isClosedRecord(record) || !hasPendingClosureRequest(record))) {
      return false;
    }

    if (tab === 'active' && filters.myQueue && !queueStages.includes(getRecordStage(record))) {
      return false;
    }

    if (stage !== 'all' && getRecordStage(record) !== stage) {
      return false;
    }

    if (filters.overdueOnly && !isOverdue(record)) {
      return false;
    }

    return matchesSearch(record, filters.search, employeeNames);
  });
}

function compareValue(left, right, direction) {
  if (left === null || left === undefined) {
    return right === null || right === undefined ? 0 : 1;
  }

  if (right === null || right === undefined) {
    return -1;
  }

  let result;

  if (typeof left === 'number' && typeof right === 'number') {
    result = left - right;
  } else {
    result = String(left).localeCompare(String(right), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }

  return direction === 'asc' ? result : -result;
}

function getSortValue(record, key, employeeNames) {
  switch (key) {
    case 'item':
      return record?.itemDescription ?? '';
    case 'supplier':
      return getSupplierName(record?.supplier);
    case 'stage': {
      const index = Object.values(NCRStage).indexOf(getRecordStage(record));
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    }
    case 'date':
      return getRecordDate(record, 'date');
    case 'quality':
      return getRecordDate(record, 'quality');
    case 'archived':
      return getRecordDate(record, 'archived');
    case 'archivedBy':
      return record?.archivedBy ?? '';
    case 'owner':
      return getPrimaryOwnerName(record, employeeNames);
    case 'number':
    default:
      return getRecordNumber(record);
  }
}

export function sortRecords(records, sort = {}, employeeNames) {
  const key = sort.key ?? 'number';
  const direction = sort.direction === 'asc' ? 'asc' : 'desc';
  const list = Array.isArray(records) ? records : [];

  return list
    .map((record, index) => ({ record, index }))
    .sort((left, right) => {
      const result = compareValue(
        getSortValue(left.record, key, employeeNames),
        getSortValue(right.record, key, employeeNames),
        direction
      );

      return result !== 0 ? result : left.index - right.index;
    })
    .map(item => item.record);
}

export function paginateRecords(records, page = 1, pageSize = PAGE_SIZE) {
  const list = Array.isArray(records) ? records : [];
  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), pageCount);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);

  return {
    items: list.slice(startIndex, endIndex),
    total,
    page: currentPage,
    pageCount,
    startIndex,
    endIndex
  };
}

export function selectRecords(records, state = {}, employeeNames) {
  const filtered = filterRecords(records, state, employeeNames);
  const sorted = sortRecords(filtered, state.sort, employeeNames);
  return paginateRecords(sorted, state.page, PAGE_SIZE);
}
