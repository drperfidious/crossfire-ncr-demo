/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       UserAccount.js
  description: User account model with authentication data, contact preferences, and linked employee/NCR data.
*/

import { Role, getRoleLabel, normalizeRole } from './Role.js';
import { isSameEmployeeId } from './Employee.js';

function normalizeEmail(value) {
    const email = String(value ?? '').trim();
    return email ? email.toLowerCase() : null;
}

function isSameUser(value, userId) {
    return String(value ?? '') === String(userId ?? '');
}

export class UserAccount {
    #_userId;
    #_userPassword;
    #_userRole; // Admin/Employee/ReadOnly
    #_employee; // Employee reference
    #_email = null;
    #_notifyByEmail = false;
    #_draftList = []; // Holds draft NCRs for this user
    #_createdNCRs = []; // Holds created NCRs for this user
    #_associatedNCRs = []; // Holds NCRs associated with this user

    constructor(userName, userPassword, userRole, employee, { email = null, notifyByEmail = false } = {}) {
        if (!userName || userName.trim() === '') {
            throw new Error('Username is required.');
        }
        if (!userPassword || userPassword.trim() === '') {
            throw new Error('Password is required.');
        }
        if (!userRole || userRole.trim() === '') {
            throw new Error('User role is required.');
        }
        if (!employee) {
            throw new Error('Employee reference is required.');
        }

        this.#_userId = userName.trim();
        this.#_userPassword = userPassword;
        this.#_userRole = normalizeRole(userRole);
        this.#_employee = employee;
        this.#_email = normalizeEmail(email);
        this.#_notifyByEmail = notifyByEmail === true;
    }

    get userId() {
        return this.#_userId;
    }

    get userRole() {
        return this.#_userRole;
    }

    get roleLabel() {
        return getRoleLabel(this.#_userRole);
    }

    get isAdmin() {
        return this.#_userRole === Role.ADMIN;
    }

    get isEmployee() {
        return this.#_userRole === Role.EMPLOYEE;
    }

    get isReadonly() {
        return this.#_userRole === Role.READONLY;
    }

    get userPassword() {
        return this.#_userPassword;
    }

    setPassword(value) {
        if (!value || String(value).trim() === '') {
            throw new Error('Password is required.');
        }
        this.#_userPassword = String(value);
    }

    get email() {
        return this.#_email;
    }

    setEmail(value) {
        this.#_email = normalizeEmail(value);
    }

    get notifyByEmail() {
        return this.#_notifyByEmail;
    }

    setNotifyByEmail(value) {
        this.#_notifyByEmail = value === true;
    }

    get department() {
        return this.employee.department;
    }

    get employee() {
        return this.#_employee;
    }

    set employee(value) {
        this.#_employee = value;
    }

    get drafts() {
        return [...this.#_draftList];
    }

    get createdNCRs() {
        return [...this.#_createdNCRs];
    }

    get associatedNCRs() {
        return [...this.#_associatedNCRs];
    }

    refreshRelations({ drafts = [], ncrs = [] } = {}) {
        const draftList = Array.isArray(drafts) ? drafts : [];
        const ncrList = Array.isArray(ncrs) ? ncrs : [];
        const employeeId = this.#_employee?.ID;

        this.#_draftList = draftList.filter(draft =>
            isSameUser(draft.createdBy, this.#_userId)
        );

        this.#_createdNCRs = ncrList.filter(ncr =>
            isSameUser(ncr.createdBy, this.#_userId)
        );

        this.#_associatedNCRs = ncrList.filter(ncr =>
            isSameUser(ncr.createdBy, this.#_userId) ||
            (Array.isArray(ncr.employees) &&
                ncr.employees.some(id => isSameEmployeeId(id, employeeId)))
        );

        return this;
    }
}
