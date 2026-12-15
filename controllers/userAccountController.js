import { UserAccount } from '../models/UserAccount.js';
import { Role } from '../models/Role.js';
import { EmployeeController } from './employeeController.js';
import { SubscriptionController } from './subscriptionController.js';

export const DEFAULT_STORAGE_KEY = 'crossfire-accounts-data';

// Key under which the ephemeral read-only guest account is stashed in
// sessionStorage. The guest is never written to localStorage, so it disappears
// when the browser session ends (see loginPageController.js).
const GUEST_STORAGE_KEY = 'crossfire-guest-account';

// Rebuilds the read-only guest account from sessionStorage, or returns null if
// no active guest session exists. Keeping resolution here means every page
// (index/view/edit/inspect) transparently resolves a guest the same way it
// resolves any seeded account, so the guest hits the same permission gates.
function resolveGuestAccount() {
  let raw;
  try {
    raw = sessionStorage.getItem(GUEST_STORAGE_KEY);
  } catch {
    return null;
  }

  if (!raw) {
    return null;
  }

  try {
    const data = JSON.parse(raw);
    const employee = data?.employee;
    if (!employee || !employee.ID || !data?.userId) {
      return null;
    }

    return new UserAccount(
      data.userId,
      'guest',
      data.roleRaw ?? Role.READONLY,
      employee
    );
  } catch {
    return null;
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
    return String(value ?? '').trim().toLowerCase();
}

function identityKey(employee, email) {
    return [
        employee?.firstName,
        employee?.middleName,
        employee?.lastName,
        email
    ].map(value => String(value ?? '').trim().toLowerCase()).join('|');
}

function assertUniqueUsernames(accounts) {
    const seen = new Set();

    for (const account of accounts) {
        if (seen.has(account.userId)) {
            throw new Error(`The username "${account.userId}" is already in use.`);
        }
        seen.add(account.userId);
    }
}

function assertUniqueIdentities(accounts) {
    const seen = new Map();

    for (const account of accounts) {
        const key = identityKey(account.employee, account.email);
        if (seen.has(key)) {
            const name = account.employee?.FullName
                ?? ([account.employee?.firstName, account.employee?.middleName, account.employee?.lastName]
                    .filter(Boolean)
                    .join(' ') || account.userId);
            throw new Error(`An account for ${name} with that email already exists.`);
        }

        seen.set(key, account.userId);
    }
}

export class UserAccountController {
    #_accounts = [];
    #_storageKey;
    #_loaded = false;

    constructor(storageKey = DEFAULT_STORAGE_KEY) {
        this.#_storageKey = storageKey;
    }

    load() {
        const saved = localStorage.getItem(this.#_storageKey);

        if (saved === null) {
            this.#_accounts = [];
            this.#_loaded = true;
            this.save();
            return this.getAll();
        }

        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved user account data is not valid JSON.');
        }
        if (!Array.isArray(records)) {
            throw new TypeError('Saved user account data must be an array.');
        }

        const employeeController = new EmployeeController();
        const employees = employeeController.load();

        this.#_accounts = records.map(data => {
            const employee = employees.find(e => e.ID === data.employeeId);
            if (!employee) {
                throw new Error(`Employee with ID ${data.employeeId} not found for user account ${data.userName}`);
            }
            return new UserAccount(
                data.userName,
                data.userPassword,
                data.userRole,
                employee,
                {
                    email: data.email ?? null,
                    notifyByEmail: data.notifyByEmail ?? false
                }
            );
        });

        assertUniqueUsernames(this.#_accounts);
        assertUniqueIdentities(this.#_accounts);
        this.#_loaded = true;

        return this.getAll();
    }

    seed(records, { overwrite = false } = {}) {
        if (!Array.isArray(records)) {
            throw new TypeError('Seed data must be an array.');
        }

        const existingData = localStorage.getItem(this.#_storageKey);

        if (existingData !== null && !overwrite) {
            throw new Error('User account data already exists. Seeding would overwrite it.');
        }

        const employeeController = new EmployeeController();
        const employees = employeeController.load();
        const seededAccounts = [];

        for (const data of records) {
            const employee = employees.find(e => e.ID === data.employeeId);
            if (!employee) {
                throw new Error(`Employee with ID ${data.employeeId} not found for user account ${data.userName}`);
            }
            seededAccounts.push(new UserAccount(
                data.userName,
                data.userPassword,
                data.userRole,
                employee,
                {
                    email: data.email ?? null,
                    notifyByEmail: data.notifyByEmail ?? false
                }
            ));
        }

        assertUniqueUsernames(seededAccounts);
        assertUniqueIdentities(seededAccounts);
        this.#_accounts = seededAccounts;
        this.#_loaded = true;
        this.save();

        return this.getAll();
    }

    getAll() {
        this.#requireLoaded();
        return [...this.#_accounts];
    }

    getByUsername(username) {
      this.#requireLoaded();

      const guest = resolveGuestAccount();
      if (guest && String(guest.userId) === String(username)) {
        return guest;
      }

      return this.#_accounts.find(a => a.userId === username) ?? null;
    }

    create(data) {
        this.#requireLoaded();

        if (this.#_accounts.some(account => account.userId === data.userName?.trim())) {
            throw new Error(`An account with the username "${data.userName}" already exists.`);
        }

        const account = new UserAccount(
            data.userName,
            data.userPassword,
            data.userRole,
            data.employee,
            {
                email: data.email ?? null,
                notifyByEmail: data.notifyByEmail ?? false
            }
        );

        assertUniqueIdentities([...this.#_accounts, account]);
        this.#_accounts.push(account);
        this.save();

        return account;
    }

    updateProfile(userId, { firstName, middleName, lastName, email }) {
        this.#requireLoaded();

        const account = this.getByUsername(userId);
        if (!account) {
            throw new Error(`Account "${userId}" was not found.`);
        }

        const nextFirstName = String(firstName ?? '').trim();
        const nextMiddleName = String(middleName ?? '').trim() || null;
        const nextLastName = String(lastName ?? '').trim();
        const nextEmail = normalizeEmail(email);

        if (!nextFirstName) {
            throw new Error('First name is required.');
        }
        if (!nextLastName) {
            throw new Error('Last name is required.');
        }
        if (!nextEmail) {
            throw new Error('Email is required.');
        }
        if (!EMAIL_PATTERN.test(nextEmail)) {
            throw new Error('Enter a valid email address.');
        }

        const employeeController = new EmployeeController();
        const employees = employeeController.load();
        const employee = employees.find(candidate => String(candidate.ID) === String(account.employee.ID));

        if (!employee) {
            throw new Error('The employee linked to this account could not be found.');
        }

        const candidateEmployee = {
            ...employee,
            ID: employee.ID,
            firstName: nextFirstName,
            middleName: nextMiddleName,
            lastName: nextLastName
        };

        assertUniqueIdentities([
            ...this.#_accounts.filter(existing => existing.userId !== userId),
            { userId, employee: candidateEmployee, email: nextEmail }
        ]);

        employee.firstName = nextFirstName;
        employee.middleName = nextMiddleName;
        employee.lastName = nextLastName;
        employeeController.save();

        account.employee = employee;
        account.setEmail(nextEmail);
        this.save();

        return account;
    }

    changePassword(userId, currentPassword, newPassword) {
        this.#requireLoaded();

        const account = this.getByUsername(userId);
        if (!account) {
            throw new Error(`Account "${userId}" was not found.`);
        }
        if (account.userPassword !== currentPassword) {
            throw new Error('Current password is incorrect.');
        }

        const nextPassword = String(newPassword ?? '').trim();
        if (nextPassword.length < 8) {
            throw new Error('New password must be at least 8 characters.');
        }
        if (nextPassword.length > 55) {
            throw new Error('New password must be 55 characters or fewer.');
        }

        account.setPassword(nextPassword);
        this.save();

        return account;
    }

    setNotifyByEmail(userId, value) {
        this.#requireLoaded();

        const account = this.getByUsername(userId);
        if (!account) {
            throw new Error(`Account "${userId}" was not found.`);
        }

        account.setNotifyByEmail(value === true);
        this.save();

        return account;
    }

    // Removes an account, clears the employee's accountId back-reference so the
    // registry never shows a stale link, and removes the account's NCR subscriptions
    // so a reused username can't inherit them. Guest accounts are not stored, so this
    // only covers persisted accounts.
    delete(userId) {
        this.#requireLoaded();

        const target = String(userId ?? '');
        const account = this.#_accounts.find(a => a.userId === target);
        if (!account) {
            throw new Error(`Account "${userId}" was not found.`);
        }

        this.#_accounts = this.#_accounts.filter(a => a !== account);

        // Clear the back-link on the employee record (string-id compare: seed ids are
        // numeric, admin-created ids are strings — same rule as load()/updateProfile()).
        const employeeController = new EmployeeController();
        const employees = employeeController.load();
        const employee = employees.find(e => String(e.ID) === String(account.employee.ID));
        if (employee && String(employee.accountId) === String(account.userId)) {
            employee.accountId = null;
            employeeController.save();
        }

        // Remove the account's NCR subscriptions (issue #85) so a reused username
        // never inherits the previous account's Watch list.
        try {
            const subscriptions = new SubscriptionController();
            subscriptions.load();
            for (const record of subscriptions.getAll()) {
                if (String(record.userId) === target) {
                    subscriptions.unsubscribe(record.userId, record.ncrNumber);
                }
            }
        } catch {
            // No subscription store (or it's unreadable) — nothing to clean up.
        }

        this.save();

        return account;
    }

    save() {
        this.#requireLoaded();

        const records = this.#_accounts.map(account => ({
            userName: account.userId,
            userPassword: account.userPassword,
            userRole: account.userRole,
            employeeId: account.employee.ID,
            email: account.email,
            notifyByEmail: account.notifyByEmail
        }));

        localStorage.setItem(this.#_storageKey, JSON.stringify(records));
    }

    #requireLoaded() {
        if (!this.#_loaded) {
            throw new Error('Load or seed user account data before using the controller.');
        }
    }

    get storageKey() {
        return this.#_storageKey;
    }
}
