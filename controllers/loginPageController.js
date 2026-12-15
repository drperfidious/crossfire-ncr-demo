/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       loginPageController.js
    description: Controller for login.html page - handles authentication and session management
*/

import {
  seedData,
  seedNCRData,
  seedEmployeeData,
  seedUserAccountData,
  seedNotificationData,
  seedDraftData,
  seedRegistrationCodeData,
  unseedData,
  clearAllData
} from "../scripts/seedData.js";
import { UserAccountController } from "./userAccountController.js";
import { setDemoMode } from "../utils/demoMode.js";
import { showConfirm } from "../utils/modalDialog.js";

// ---- Quick-login (demo) buttons ----
const QUICK_LOGINS = [
  { label: "Quality — Noah Anderson",     username: "qalead",  password: "qalead12345678901" },
  { label: "Engineering — Ethan Walker",    username: "englead",  password: "englead12345678901" },
  { label: "Operations — Sophia Patel",     username: "opmgr",   password: "opmgr12345678901" },
  { label: "Purchasing — Liam Thompson",    username: "buyer",   password: "buyer12345678901" },
  { label: "Administration — Randy Duquette", username: "admin", password: "admin" }
];

const quickSection = document.getElementById("quick-login-actions");

QUICK_LOGINS.forEach(({ label, username, password }) => {
  const btn = document.createElement("button");
  btn.className = "btn btn-primary";   // reuses the main Sign-in button style — no new CSS
  btn.type = "button";                 // important: not "submit"
  btn.textContent = label;
  btn.addEventListener("click", () => {
    document.getElementById("login-error").textContent = "";
    document.getElementById("username").value = username;
    document.getElementById("password").value = password;
    // The quick-login buttons sit below the form, so return focus to the
    // password field: the browser scrolls the prefilled form (and Sign in) back
    // into view and the user can press Enter to sign in without scrolling up.
    document.getElementById("password").focus();
  });
  quickSection.appendChild(btn);
});

// The quick-login buttons are a demo-only surface, so only show them while
// demo mode is on. Wired to the demo-mode checkbox (the same control the login
// submit reads via setDemoMode) so toggling shows/hides the section live.
const quickLoginSection = quickSection?.closest("section.quick-login");
const demoModeCheckbox = document.getElementById("demo-mode-checkbox");

function syncQuickLoginVisibility() {
  if (quickLoginSection) {
    quickLoginSection.hidden = !demoModeCheckbox?.checked;
  }
}

demoModeCheckbox?.addEventListener("change", syncQuickLoginVisibility);
syncQuickLoginVisibility(); // initial state (hidden until demo mode is checked)

/* Page init */

// Check if user is already logged in - redirect to index if so
const existingUser = sessionStorage.getItem("user");
if (existingUser) {
  window.location.href = "index.html";
}

/* Event Listeners */

// Handle login form submission
document.getElementById("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value.trim();

  // Validate credentials against the persisted account data.
  try {
    const controller = new UserAccountController();
    controller.load();
    const userAccount = controller.getByUsername(username);
    if (userAccount && userAccount.userPassword === password) {
      // Reflect the checkbox on every login: on clears the key so a previous
      // demo session never lingers and keeps the button showing.
      setDemoMode(!!document.getElementById("demo-mode-checkbox")?.checked);
      sessionStorage.setItem("user", userAccount.userId);
      window.location.href = "index.html";
    } else {
      document.getElementById("login-error").textContent = "Invalid username or password.";
    }
  } catch {
    document.getElementById("login-error").textContent = "Unable to verify credentials. Please try again.";
  }
});

// "Login as Guest (read only)" — starts an ephemeral read-only session. No
// password is validated and nothing is written to localStorage; the guest
// account is rebuilt from sessionStorage on every page (see
// userAccountController.js), so the session ends when the browser closes. Every
// write path is already gated by userAccount.isReadonly, so a guest can browse
// and print but can never create, edit, or perform an action.
const GUEST_STORAGE_KEY = 'crossfire-guest-account';

// Confirm before entering read-only mode so the guest button can't be tripped
// by accident. A native alert() can't offer a cancel path, so reuse the app's
// <dialog> + <form method="dialog"> pattern: Cancel cancels, Proceed sets the
// session and navigates. Resolves to "proceed" or "cancel".
function showGuestWarning() {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'guest-warning-dialog';
    dialog.setAttribute('aria-labelledby', 'guest-warning-title');
    dialog.setAttribute('aria-describedby', 'guest-warning-copy');
    dialog.innerHTML = `
        <form method="dialog">
            <h2 id="guest-warning-title">Proceed as a read-only guest?</h2>
            <p id="guest-warning-copy">You can open, read, print, and view attachments of existing records, but as a guest you can't create, edit, advance, or take any action on an NCR. Choose Proceed to sign in as read-only, or Cancel to use a full account.</p>
            <div class="dialog-actions">
                <button type="submit" value="cancel">Cancel</button>
                <button type="submit" value="proceed" class="btn btn-primary">Proceed</button>
            </div>
        </form>
    `;

    dialog.addEventListener('close', () => {
      const choice = dialog.returnValue === 'proceed' ? 'proceed' : 'cancel';
      dialog.remove();
      resolve(choice);
    }, { once: true });

    document.body.append(dialog);
    dialog.showModal();
    // Default to the safe path — Cancel — since this dialog exists to guard
    // against accidental entry.
    dialog.querySelector('[value="cancel"]')?.focus();
  });
}

document.getElementById('login-guest')?.addEventListener('click', async () => {
  if ((await showGuestWarning()) !== 'proceed') {
    return;
  }

  const guestEmployee = { ID: 'GUEST', FullName: 'Guest Viewer', department: null };
  sessionStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify({
    userId: 'guest',
    roleRaw: 'READONLY',
    employee: guestEmployee
  }));
  sessionStorage.setItem('user', 'guest');
  window.location.href = 'view.html';
});

// Development seed controls
document.getElementById("btn-seed")?.addEventListener("click", () => {
  runSeedAction(seedData, "Seed data loaded successfully.");
});

document.getElementById("btn-seed-employees")?.addEventListener("click", () => {
  runSeedAction(seedEmployeeData, "Employee data seeded successfully.");
});

document.getElementById("btn-seed-accounts")?.addEventListener("click", () => {
  runSeedAction(seedUserAccountData, "Account data seeded successfully.");
});

document.getElementById("btn-seed-ncrs")?.addEventListener("click", () => {
  runSeedAction(seedNCRData, "NCR data seeded successfully.");
});

document.getElementById("btn-seed-drafts")?.addEventListener("click", () => {
  runSeedAction(seedDraftData, "Draft data seeded successfully.");
});

document.getElementById("btn-seed-notifications")?.addEventListener("click", () => {
  runSeedAction(seedNotificationData, "Notification data seeded successfully.");
});

document.getElementById("btn-seed-registration-codes")?.addEventListener("click", () => {
  runSeedAction(seedRegistrationCodeData, "Registration codes seeded successfully.");
});

document.getElementById("btn-unseed")?.addEventListener("click", async () => {
  try {
    await unseedData();
    setStatus("Seed data unloaded.");
  } catch (error) {
    console.error(error);
    setStatus(`Unseed failed: ${error.message}`);
  }
});

// "Clear All Data" — the dev reset that wipes every store (clearAllData in
// scripts/seedData.js): all crossfire-* localStorage keys, the whole session,
// and the attachment blobs. Destructive and irreversible, so confirm first via
// the app's styled danger dialog.
document.getElementById("btn-clear-all")?.addEventListener("click", async () => {
  const confirmed = await showConfirm({
    title: "Clear all data?",
    message: "This permanently wipes every Crossfire store — NCRs, drafts, employees, accounts, notifications, the email log, registration codes, subscriptions, the completed-NCR history, attachments, and your sign-in session. It cannot be undone.",
    confirmLabel: "Clear everything",
    cancelLabel: "Cancel",
    danger: true
  });
  if (!confirmed) {
    return;
  }

  setSeedControlsDisabled(true);
  setStatus("Clearing all data...");
  try {
    await clearAllData();
    setStatus("All data cleared.");
  } catch (error) {
    console.error(error);
    setStatus(`Clear failed: ${error.message}`);
  } finally {
    setSeedControlsDisabled(false);
  }
});

async function runSeedAction(seed, successMessage) {
  setSeedControlsDisabled(true);
  setStatus("Seeding data...");

  try {
    await seed();
    setStatus(successMessage);
    document.getElementById("login-error").textContent = "";
  } catch (error) {
    console.error(error);
    setStatus(`Seed failed: ${error.message}`);
  } finally {
    setSeedControlsDisabled(false);
  }
}

function setSeedControlsDisabled(disabled) {
  for (const button of document.querySelectorAll(".dev-actions button")) {
    button.disabled = disabled;
  }
}

function setStatus(message) {
  const status = document.getElementById("status");
  if (status) {
    status.textContent = message;
  }
}
