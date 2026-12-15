/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       userAccountTesting.js
    description: Test page for verifying UserAccount controller seed/load/create operations
*/

import { UserAccountController } from '../controllers/userAccountController.js';
import { EmployeeController } from '../controllers/employeeController.js';
import { Employee } from '../models/Employee.js';

// Use the controller's default storage key for consistency
const controller = new UserAccountController();

const status = document.querySelector('#status');
const rows = document.querySelector('#accounts-rows');

// Event Listeners
document.getElementById('create').addEventListener('click', (e) => {
    e.preventDefault();
    createAccountFromForm();
});

document.getElementById('seedEmployees').addEventListener('click', async () => {
    try {
        const response = await fetch('../json/employee_seed_data.json');
        if (!response.ok) {
            throw new Error(`Employee seed request failed: HTTP ${response.status}`);
        }
        const data = await response.json();

        // Use the EmployeeController to seed the data
        const employeeController = new EmployeeController();
        const records = employeeController.seed(data.employee, { overwrite: true });

        setStatus(`Loaded ${records.length} employee(s) into localStorage.`);
    } catch (error) {
        console.error(error);
        setStatus(`Employee load failed: ${error.message}`);
    }
});

document.getElementById('seed').addEventListener('click', async () => {
    try {
        const seedData = await loadSeedJson();
        // The JSON file has { "userAccount": [...] } format
        const seedRecords = seedData.userAccount || [];

        // Clear storage first so every seed run starts clean
        localStorage.removeItem(controller.storageKey);

        const records = controller.seed(seedRecords, { overwrite: true });
        render(records);

        setStatus(`Seeded ${records.length} account(s) into localStorage.`);
    } catch (error) {
        console.error(error);
        setStatus(`Seed failed: ${error.message}`);
    }
});

document.getElementById('load').addEventListener('click', () => {
    try {
        const records = controller.load();
        render(records);
    } catch (error) {
        console.error(error);
        setStatus(`Load failed: ${error.message}`);
    }
});

document.getElementById('getByUsername').addEventListener('click', () => {
    const username = prompt('Enter username to look up:');
    if (!username) return;

    try {
        const account = controller.getByUsername(username);
        if (account) {
            setStatus(`Found: ${account.userId} (${account.userRole})`);
        } else {
            setStatus(`No account found for username "${username}".`);
        }
    } catch (error) {
        console.error(error);
        setStatus(`Lookup failed: ${error.message}`);
    }
});

document.getElementById('clear').addEventListener('click', () => {
    localStorage.removeItem(controller.storageKey);
    rows.replaceChildren();
    setStatus('Test storage cleared.');
});

// Functions

function createAccountFromForm() {
    try {
        const username = document.querySelector('#username').value;
        const password = document.querySelector('#password').value;
        const role = document.querySelector('#role').value;
        const employeeId = document.querySelector('#employeeId').value;
        const department = document.querySelector('#department').value;
        const firstName = document.querySelector('#firstName').value;
        const lastName = document.querySelector('#lastName').value;
        const middleName = document.querySelector('#middleName').value || null;

        // Build the linked employee object that the account model requires
        const employee = new Employee({
            id: employeeId,
            firstName,
            lastName,
            department,
            middleName
        });

        controller.load();
        const account = controller.create({
            userName: username,
            userPassword: password,
            userRole: role,
            employee
        });

        setStatus(`Created account ${account.userId} (${account.userRole}).`);
    } catch (error) {
        console.error(error);
        setStatus(`Create failed: ${error.message}`);
    }
}

function render(accounts) {
    rows.replaceChildren();

    // Loop through each account and build a table row
    for (const account of accounts) {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${account.userId}</td>
            <td>${account.userRole}</td>
            <td>${account.department}</td>
            <td>${account.employee.FullName}</td>
        `;
        rows.append(row);
    }

    setStatus(`Loaded ${accounts.length} account(s).`);
}

async function loadSeedJson() {
    const response = await fetch('../json/user_account_seed_data.json');

    if (!response.ok) {
        throw new Error(`Seed request failed: HTTP ${response.status}`);
    }

    return response.json();
}

function setStatus(message) {
    status.textContent = message;
}
