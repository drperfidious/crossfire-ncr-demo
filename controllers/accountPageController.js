/*
    author:      Randy Duquette
    date:        2026-11-08
    title:       accountPageController.js
    description: Controller for the current user's account settings.
*/

import { UserAccountController } from './userAccountController.js';
import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from './ncrController.js';
import { DraftController } from './draftController.js';
import { NCR } from '../models/NCR.js';
import { getDepartmentLabel } from '../models/Department.js';
import { hasStoredRecords } from '../utils/ncrUtils.js';
import { initializeNotificationBell } from '../utils/notificationUi.js';

const elements = {
    userName: document.getElementById('current-user-name'),
    userRole: document.getElementById('current-user-role'),
    userAvatar: document.getElementById('current-user-avatar'),
    topbarAvatar: document.getElementById('topbar-avatar'),
    navActiveCount: document.getElementById('nav-active-count'),
    navDraftCount: document.getElementById('nav-draft-count'),
    accountMessage: document.getElementById('accountMessage'),
    username: document.getElementById('account-username'),
    role: document.getElementById('account-role'),
    department: document.getElementById('account-department'),
    employeeId: document.getElementById('account-employee-id'),
    firstName: document.getElementById('account-first-name'),
    middleName: document.getElementById('account-middle-name'),
    lastName: document.getElementById('account-last-name'),
    email: document.getElementById('account-email'),
    profileForm: document.getElementById('profile-form'),
    profileStatus: document.getElementById('profile-status'),
    passwordForm: document.getElementById('password-form'),
    currentPassword: document.getElementById('current-password'),
    newPassword: document.getElementById('new-password'),
    confirmPassword: document.getElementById('confirm-password'),
    passwordStatus: document.getElementById('password-status'),
    notifyEmail: document.getElementById('notify-email'),
    notificationStatus: document.getElementById('notification-status'),
    draftCount: document.getElementById('account-draft-count'),
    createdCount: document.getElementById('account-created-count'),
    associatedCount: document.getElementById('account-associated-count')
};

let account = null;
let accountController = null;

initialize();

function initialize() {
    const user = sessionStorage.getItem('user');

    if (!user) {
        redirectToLogin();
        return;
    }

    try {
        accountController = new UserAccountController();
        accountController.load();
        account = accountController.getByUsername(user);
    } catch (error) {
        console.error('Error loading account settings:', error);
        redirectToLogin();
        return;
    }

    if (!account) {
        redirectToLogin();
        return;
    }

    // Read-only guests cannot manage account settings. They can browse and
    // print, but there is no settings surface for them, so send them back to
    // the read-only dashboard (consistent with edit.html/create.html).
    if (account.isReadonly) {
        window.location.replace('./view.html');
        return;
    }

    document.querySelectorAll('[data-nav="administration"]').forEach(link => {
        link.hidden = !account.isAdmin;
    });

    initializeNotificationBell({ userId: account.userId });
    renderChrome();
    renderAccount();
    loadActivity();
    bindEvents();
}

function redirectToLogin() {
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('previewDepartment');
    window.location.replace('./login.html');
}

function renderChrome() {
    const displayName = account.employee?.FullName || account.userId;
    const roleText = account.isAdmin
        ? account.roleLabel
        : getDepartmentLabel(account.employee?.department);

    setText(elements.userName, displayName);
    setText(elements.userRole, roleText);
    setText(elements.userAvatar, initials(displayName));
    setText(elements.topbarAvatar, initials(displayName));

    const canCreate = NCR.canCreateNcr(account);
    for (const link of document.querySelectorAll('a[data-nav="create"]')) {
        link.hidden = !canCreate;
    }

    document.title = 'Account Settings | Crossfire NCR';
}

function renderAccount() {
    setText(elements.username, account.userId);
    setText(elements.role, account.roleLabel);
    setText(elements.department, getDepartmentLabel(account.employee?.department));
    setText(elements.employeeId, account.employee?.ID ?? '—');

    if (elements.firstName) elements.firstName.value = account.employee?.firstName ?? '';
    if (elements.middleName) elements.middleName.value = account.employee?.middleName ?? '';
    if (elements.lastName) elements.lastName.value = account.employee?.lastName ?? '';
    if (elements.email) elements.email.value = account.email ?? '';
    if (elements.notifyEmail) elements.notifyEmail.checked = account.notifyByEmail === true;
}

function loadActivity() {
    let ncrs = [];
    let drafts = [];

    try {
        if (hasStoredRecords(NCR_STORAGE_KEY)) {
            const ncrController = new NCRController();
            ncrController.load();
            ncrs = ncrController.getAll();
        }
    } catch (error) {
        console.error('Error loading NCR activity:', error);
    }

    try {
        drafts = new DraftController().loadDrafts();
    } catch (error) {
        console.error('Error loading draft activity:', error);
    }

    account.refreshRelations({ drafts, ncrs });

    setText(elements.navActiveCount, String(ncrs.filter(record => !record.IsClosed).length));
    setText(elements.navDraftCount, String(drafts.length));
    setText(elements.draftCount, String(account.drafts.length));
    setText(elements.createdCount, String(account.createdNCRs.length));
    setText(elements.associatedCount, String(account.associatedNCRs.length));
}

function bindEvents() {
    elements.profileForm?.addEventListener('submit', event => {
        event.preventDefault();

        try {
            account = accountController.updateProfile(account.userId, {
                firstName: elements.firstName?.value ?? '',
                middleName: elements.middleName?.value ?? '',
                lastName: elements.lastName?.value ?? '',
                email: elements.email?.value ?? ''
            });

            renderChrome();
            renderAccount();
            setStatus(elements.profileStatus, 'Profile updated.');
        } catch (error) {
            setStatus(elements.profileStatus, error.message, true);
        }
    });

    elements.passwordForm?.addEventListener('submit', event => {
        event.preventDefault();

        const currentPassword = elements.currentPassword?.value ?? '';
        const newPassword = elements.newPassword?.value ?? '';
        const confirmPassword = elements.confirmPassword?.value ?? '';

        if (newPassword !== confirmPassword) {
            setStatus(elements.passwordStatus, 'New passwords do not match.', true);
            return;
        }

        try {
            accountController.changePassword(account.userId, currentPassword, newPassword);
            elements.currentPassword.value = '';
            elements.newPassword.value = '';
            elements.confirmPassword.value = '';
            setStatus(elements.passwordStatus, 'Password updated.');
        } catch (error) {
            setStatus(elements.passwordStatus, error.message, true);
        }
    });

    elements.notifyEmail?.addEventListener('change', event => {
        const desired = event.target.checked;

        try {
            accountController.setNotifyByEmail(account.userId, desired);
            setStatus(
                elements.notificationStatus,
                desired ? 'Email notifications enabled.' : 'Email notifications disabled.'
            );
        } catch (error) {
            event.target.checked = !desired;
            setStatus(elements.notificationStatus, error.message, true);
        }
    });
}

function setStatus(element, message, isError = false) {
    if (!element) {
        return;
    }

    element.textContent = message;
    element.classList.toggle('is-error', isError);
    element.classList.toggle('is-success', Boolean(message) && !isError);
}

function initials(name) {
    return String(name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0].toUpperCase())
        .join('');
}

function setText(element, value) {
    if (element) {
        element.textContent = value;
    }
}
