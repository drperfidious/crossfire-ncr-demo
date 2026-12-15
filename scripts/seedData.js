/*
  author:      Randy Duquette
  date:        2026-10-10
  title:       seedData.js
  description: Seeds localStorage from JSON files for development.
*/

import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from '../controllers/ncrController.js';
import { EmployeeController, DEFAULT_STORAGE_KEY as EMPLOYEE_STORAGE_KEY } from '../controllers/employeeController.js';
import { UserAccountController, DEFAULT_STORAGE_KEY as USER_ACCOUNT_STORAGE_KEY } from '../controllers/userAccountController.js';
import { DraftController, DRAFTS_KEY } from '../controllers/draftController.js';
import { NotificationController, NOTIFICATIONS_KEY } from '../controllers/notificationController.js';
import { AttachmentController } from '../controllers/attachmentController.js';
import { RegistrationCodeController, DEFAULT_STORAGE_KEY as REGISTRATION_CODES_KEY } from '../controllers/registrationCodeController.js';
import { DEFAULT_STORAGE_KEY as SUBSCRIPTIONS_KEY } from '../controllers/subscriptionController.js';
import { EMAIL_LOG_KEY } from '../controllers/emailController.js';
import { Notification } from '../models/Notification.js';
import { hasStoredRecords } from '../utils/ncrUtils.js';

// Resolve seed files from this module so the app works from any deployment path.
const SEED_JSON_BASE = new URL('../json/', import.meta.url);

async function loadJson(path) {
  const response = await fetch(path);

  if (!response.ok) {
    throw new Error(`Could not load seed file: ${path}`);
  }

  return response.json();
}

/*
    RESET WARNING: These are dev functions. Running them again intentionally
    RESETS the NCR/Employee/UserAccount/Notification data they cover. Make sure
    you really want to run them before doing so. SeedDraftData links to NCRs,
    so it seeds them when none are present.
*/

export async function seedNCRData() {
  const payload = await loadJson(new URL('ncr_seed_data.json', SEED_JSON_BASE));
  await new AttachmentController().clearAllAttachments();
  localStorage.removeItem(DRAFTS_KEY);
  // NCR numbers are reused by the seed, so old subscriptions could attach to a
  // different NCR after the reset — clear them like drafts are cleared.
  localStorage.removeItem(SUBSCRIPTIONS_KEY);
  new NCRController().seed(payload.ncr, { overwrite: true });
}

export async function seedEmployeeData() {
  const payload = await loadJson(new URL('employee_seed_data.json', SEED_JSON_BASE));
  new EmployeeController().seed(payload.employee, { overwrite: true });
}

export async function seedUserAccountData() {
  // Accounts reference employees by ID, so make sure the employee seed exists.
  if (!hasStoredRecords(EMPLOYEE_STORAGE_KEY)) {
    await seedEmployeeData();
  }

  const payload = await loadJson(new URL('user_account_seed_data.json', SEED_JSON_BASE));
  new UserAccountController().seed(payload.userAccount, { overwrite: true });
}

export async function seedNotificationData() {
  const payload = await loadJson(new URL('notification_seed_data.json', SEED_JSON_BASE));

  if (!Array.isArray(payload.notification)) {
    throw new TypeError('Notification seed data must be an array.');
  }

  const notifications = payload.notification.map(notification => Notification.fromJSON(notification));
  new NotificationController().saveNotifications(notifications);
}

export async function seedDraftData() {
  const payload = await loadJson(new URL('draft_seed_data.json', SEED_JSON_BASE));

  if (!Array.isArray(payload.draft)) {
    throw new TypeError('Draft seed data must be an array.');
  }

  // Drafts are linked to real NCRs, so make sure NCR data is present. Only
  // seed the NCRs when none exist, so a standalone "Seed Drafts" run leaves
  // existing records untouched.
  if (!hasStoredRecords(NCR_STORAGE_KEY)) {
    await seedNCRData();
  }

  new DraftController().saveDrafts(payload.draft);
}

export async function seedRegistrationCodeData() {
  // Codes are tied to employees by ID, so make sure the employee seed exists.
  if (!hasStoredRecords(EMPLOYEE_STORAGE_KEY)) {
    await seedEmployeeData();
  }

  const payload = await loadJson(new URL('registerCode_seed_data.json', SEED_JSON_BASE));

  if (!Array.isArray(payload.registrationCode)) {
    throw new TypeError('Registration code seed data must be an array.');
  }

  // Seed files are static, so the 12h validity window is stamped at seed time — codes
  // are valid on a fresh machine and expire 12h after seeding.
  const now = Date.now();
  const records = payload.registrationCode.map(entry => ({
    code: String(entry.code ?? '').trim().toUpperCase(),
    employeeId: String(entry.employeeId ?? ''),
    role: entry.role ?? 'EMPLOYEE',
    createdAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000,
    usedAt: null
  }));

  new RegistrationCodeController().seed(records, { overwrite: true });
}

export async function seedData() {
  localStorage.removeItem(EMAIL_LOG_KEY);
  await seedEmployeeData();
  await seedUserAccountData();
  await seedRegistrationCodeData();
  await seedNCRData();
  await seedNotificationData();
  await seedDraftData();
}

export async function unseedData() {
  localStorage.removeItem(NCR_STORAGE_KEY);
  localStorage.removeItem(EMPLOYEE_STORAGE_KEY);
  localStorage.removeItem(USER_ACCOUNT_STORAGE_KEY);
  localStorage.removeItem(DRAFTS_KEY);
  localStorage.removeItem(NOTIFICATIONS_KEY);
  localStorage.removeItem(EMAIL_LOG_KEY);
  localStorage.removeItem(REGISTRATION_CODES_KEY);
  localStorage.removeItem(SUBSCRIPTIONS_KEY);
  await new AttachmentController().clearAllAttachments();
}

/*
    CLEAR WARNING: clearAllData() is the dev reset that wipes EVERYTHING, not just
    the seeded dataset. Unlike unseedData() it also clears the completed-NCR
    ledger, the seed-test key, and the whole session, so nothing lingers between
    demo runs. It is irreversible — confirm before wiring it to a button.
*/
export async function clearAllData() {
  // 1) Every crossfire-* localStorage key: NCRs, drafts, employees, accounts,
  //    notifications, email log, registration codes, subscriptions, the
  //    completed-NCR ledger, and the seed-test key. Iterate rather than list the
  //    keys so anything added later is wiped too — the point of this button is
  //    that NOTHING lingers. Only crossfire-* keys are removed, so a shared
  //    origin (e.g. GitHub Pages) keeps other projects' storage intact.
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('crossfire-')) {
      keys.push(key);
    }
  }
  for (const key of keys) {
    localStorage.removeItem(key);
  }

  // 2) Session state — the session guard (user), preview department, demo flag,
  //    guest account, and pending registration. sessionStorage is per-tab and
  //    ephemeral, so clearing it wholesale is safe and catches anything else.
  sessionStorage.clear();

  // 3) Attachment blobs in IndexedDB (the NCR records hold attachment IDs only;
  //    the bytes live here).
  await new AttachmentController().clearAllAttachments();
}
