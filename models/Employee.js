/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       Employee.js
  description: Employee model with all basic properties and formatted methods.
*/

import { Department } from './Department.js';

export class Employee {
  // Private
  #_id;
  #_accountId; // Nullable: links to UserAccount.userId for accounts associated with this employee

  // Constructor - JS classes don't need to predefine public properties for objects
  constructor({ id, firstName, lastName, department, middleName = null, accountId = null } = {}) {
    if (!firstName || firstName.trim() === '') {
      throw new Error('First name is required.');
    }
    if (!lastName || lastName.trim() === '') {
      throw new Error('Last name is required.');
    }
    if (!department || department.trim() === '') {
      throw new Error('Department is required.');
    }

    this.#_id = id;
    this.firstName = firstName.trim();
    this.middleName = middleName?.trim() || null;
    this.lastName = lastName.trim();
    this.department = department.trim();
    this.#_accountId = accountId ?? null;
  }

  // Getters
  get ID() {
    return this.#_id;
  }

  get accountId() {
    return this.#_accountId;
  }

  set accountId(value) {
    this.#_accountId = value;
  }

  get FullName() {
    const middle = this.middleName ? ` ${this.middleName}` : '';
    return `${this.firstName}${middle} ${this.lastName}`;
  }

  // Formatted toString akin to C#
  toString() {
    return `ID: ${this.#_id}, Name: ${this.firstName} ${this.lastName}, Department: ${this.department}`;
  }

  // Called by controllers to make a JSON object to send to localStorage
  toJSON() {
    return {
      id: this.#_id,
      accountId: this.#_accountId,
      firstName: this.firstName,
      middleName: this.middleName,
      lastName: this.lastName,
      department: this.department
    };
  }
}

// NCR/draft employee references are stored as a unique list of IDs.
export function normalizeEmployeeIds(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set();
  const ids = [];

  for (const id of value) {
    if (id === null || id === undefined) {
      continue;
    }
    const key = String(id);
    if (!seen.has(key)) {
      seen.add(key);
      ids.push(id);
    }
  }

  return ids;
}

export function isSameEmployeeId(left, right) {
  return left !== null && left !== undefined &&
    right !== null && right !== undefined &&
    String(left) === String(right);
}
