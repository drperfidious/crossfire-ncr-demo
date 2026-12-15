/*
  author:      Team-Repo
  date:        2026-11-27
  title:       demoMode.js
  description: Shared "demo mode" helpers for the Crossfire NCR app.
               When demo mode is on, pages expose a top-bar "prefill" button that
               fills the current stage's fields (expanding any conditional fields)
                so the NCR lifecycle can be shown quickly. The flag is toggled on
                login.html and stored in sessionStorage (cleared each session).
                A second "invalid" button fills the same fields with values that
                fail validation, so the form's error state can be demonstrated.
*/

import {
    fillNcrForm,
    applyConditionalVisibility,
    FORM_FIELDS,
    setSelectBoolean
} from './ncrFormUtils.js';

// sessionStorage key for the demo-mode flag.
export const DEMO_STORAGE_KEY = 'demoModeEnabled';
// id for the shared top-bar button container.
export const DEMO_BAR_ID = 'demo-mode-bar';

// --- flag ---

export function isDemoModeActive() {
  return sessionStorage.getItem(DEMO_STORAGE_KEY) === 'true';
}

export function setDemoMode(active) {
  if (active) {
    sessionStorage.setItem(DEMO_STORAGE_KEY, 'true');
  } else {
    sessionStorage.removeItem(DEMO_STORAGE_KEY);
  }
}

// --- top-bar button container ---

// Creates (or returns) the demo-mode button container inside `.topbar-actions`,
// sitting next to the department-preview switcher so it shows for every role.
// Returns the bar element, or null if the page has no topbar to attach to.
export function ensureDemoBar() {
  const existing = document.getElementById(DEMO_BAR_ID);
  if (existing) {
    return existing;
  }

  const target = document.querySelector('.topbar-actions');
  if (!target) {
    return null;
  }

  const bar = document.createElement('div');
  bar.id = DEMO_BAR_ID;
  bar.className = 'demo-mode-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Demo mode helpers');

  // Insert before the avatar so the bar groups with the preview switcher.
  const avatar = document.getElementById('topbar-avatar');
  target.insertBefore(bar, avatar ?? null);

  return bar;
}

export function clearDemoBar() {
  document.getElementById(DEMO_BAR_ID)?.remove();
}

// --- buttons ---

export function addDemoButton(bar, { label, onClick, type = 'button' }) {
  const button = document.createElement('button');
  button.type = type;
  button.className = 'btn demo-mode-prefill';
  button.textContent = label;
  button.addEventListener('click', onClick);
  bar.appendChild(button);
  return button;
}

// --- form filling ---

// Fill a form with a record, then refresh any conditional (expand-on-toggle)
// fields so the demo shows the fully-expanded form. Reuses the app's existing
// fill + conditional helpers, so there is no per-page field logic to maintain.
export function prefillForm(root, record) {
  fillNcrForm(root, record);
  applyConditionalVisibility(root, record);
}

// Fill only the given field keys on a form, then refresh conditional visibility.
// Used by the edit page so that auto-filled / readonly fields (e.g. engineer
// name + date) that the controller sets during init are left untouched.
export function prefillStageForm(root, record, fieldKeys) {
  for (const key of fieldKeys ?? []) {
    const field = FORM_FIELDS.find(candidate => candidate.key === key);
    // Look up by the field's element id (hyphenated, e.g. 'notify-customer'),
    // not its camelCase key.
    const element = root.getElementById?.(field?.id) ?? root.querySelector?.(`#${field?.id}`);
    if (!element) {
      continue;
    }

    const value = record?.[key];
    if (field?.type === 'boolean') {
      setSelectBoolean(element, value);
    } else {
      element.value = value === null || value === undefined ? '' : String(value);
    }
  }

  applyConditionalVisibility(root, record ?? {});
}

// Fill the given fields with values that will FAIL validation, then refresh
// conditional visibility. Mirrors the field set a valid prefill touches, but
// injects an invalid value per field type: empty where a required select/string
// is expected, unselected for a boolean, and non-numeric for a number. This lets
// the demo exercise the form's error/invalid state. Uses the same field lookup
// and conditional-refresh helpers as prefillStageForm, so there's no per-page
// field logic to maintain.
export function prefillStageFormInvalid(root, fieldKeys) {
  for (const key of fieldKeys ?? []) {
    const field = FORM_FIELDS.find(candidate => candidate.key === key);
    // Look up by the field's element id (hyphenated, e.g. 'notify-customer'),
    // not its camelCase key.
    const element = root.getElementById?.(field?.id) ?? root.querySelector?.(`#${field?.id}`);
    if (!element) {
      continue;
    }

    const value = invalidFieldValue(field);
    if (field?.type === 'boolean') {
      setSelectBoolean(element, value);
    } else {
      element.value = value === null || value === undefined ? '' : String(value);
    }
  }

  // No truthy values remain, so every conditional (toggle-expanded) field is
  // hidden, matching what applyConditionalVisibility does with an empty record.
  applyConditionalVisibility(root, {});
}

// The value to write for an "invalid" prefill, derived purely from the field's
// declared type. An empty string fails required selects/strings (native
// `:invalid` + the app's required checks); 'invalid' is a non-numeric token that
// breaks numeric inputs; a cleared boolean select (placeholder) is unselected.
function invalidFieldValue(field) {
  if (!field) return '';
  if (field.type === 'number') return 'invalid';
  return '';
}
