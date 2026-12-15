/*
  author:      Randy Duquette
  date:        2026-10-11
  title:       employeeController.js
  description: Controller responsible for managing Employee data in localStorage. Manages loading, saving, creating, seeding Employee data.
*/

import { Employee } from '../models/Employee.js';

export const DEFAULT_STORAGE_KEY = 'crossfire-employee-data';

export class EmployeeController {
    #_employees = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) { // No saved data found, cannot load
            throw new Error('No saved Employee data found. (Dev: Did you forget to run seed script?)');
        }

        // Parse JSON and save into a var
        let records;
        try {
            records = JSON.parse(saved);
        } 

        // Validate that the saved data is valid JSON and an array. 
        catch {
            throw new Error('Saved Employee data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved Employee data must be an array.');
        }

        // Map employee data to Employee objects, then set the loaded flag to true.
        this.#_employees = records.map(data => new Employee(data));
        this.#_loaded = true;

        return this.getAll();
    }

    seed(records, { overwrite = false } = {}) { // overwrite false means that if data already exists, it will not be overwritten (avoids accidental data loss)
        if (!Array.isArray(records)) {
            throw new TypeError('Seed data must be an array.');
        }

        const existingData = localStorage.getItem(this.#_storageKey);

        if (existingData !== null && !overwrite) {
            throw new Error('Employee data already exists. Seeding would overwrite it.');
        }

        for (const data of records) {
            const employee = new Employee({...data});

            this.#_employees.push(employee);
        }
        
        this.#_loaded = true;
        this.save();

        return this.getAll();
    }

    getAll() { // Retrieves all employees from the private field
        this.#requireLoaded();
        return [...this.#_employees]; //... makes a copy so we don't accidently modify the private field outside of the controller
    }

    getById(id) {
        this.#requireLoaded();
        return this.#_employees.find(e => e.ID === id) ?? null;
    }

    create(data) {
        this.#requireLoaded(); // Can only create if a controller is loaded

        // Registration codes and account back-links key off the employee ID, so every
        // employee must have one. Generate the next numeric id when the caller doesn't
        // supply one, and reject a supplied id that collides with an existing employee.
        const suppliedId = data.id === null || data.id === undefined || String(data.id).trim() === ''
            ? null
            : String(data.id).trim();

        if (suppliedId !== null
            && this.#_employees.some(employee => String(employee.ID) === suppliedId)) {
            throw new Error(`An employee with ID "${suppliedId}" already exists.`);
        }

        let id = suppliedId;
        if (id === null) {
            id = this.#_nextId();

            // Numeric precision guard: if the store's highest id is at (or past)
            // MAX_SAFE_INTEGER, +1 silently collapses onto an existing id. Refuse to
            // guess and ask for a manual id instead.
            if (!Number.isSafeInteger(id)
                || this.#_employees.some(employee => String(employee.ID) === String(id))) {
                throw new Error('Could not generate a unique employee ID automatically. Supply an unused ID instead.');
            }
        }

        const employee = new Employee({...data, id});

        this.#_employees.push(employee);
        this.save();

        return employee;
    }

    // Next id = highest numeric id in the store + 1. Non-numeric ids are ignored here;
    // uniqueness of a *supplied* id is always checked by String comparison in create().
    #_nextId() {
        const highest = this.#_employees.reduce((max, employee) => {
            const numeric = Number(employee.ID);
            return Number.isFinite(numeric) && numeric > max ? numeric : max;
        }, 0);

        return highest + 1;
    }

    save() { // Can only save if a controller is loaded
        this.#requireLoaded();

        const records = this.#_employees.map(employee => employee.toJSON());
        localStorage.setItem(this.#_storageKey, JSON.stringify(records));
    }

    // Validation helper
    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load or seed Employee data before using the controller.');
        }
    }
}
