/*
    author:      Randy Duquette
    date:        2026-11-08
    title:       notificationUi.js
    description: Shared topbar notification bell and panel for pages.
*/

import { NotificationController, NOTIFICATIONS_KEY } from '../controllers/notificationController.js';
import { NCRController, DEFAULT_STORAGE_KEY as NCR_STORAGE_KEY } from '../controllers/ncrController.js';
import { UserAccountController } from '../controllers/userAccountController.js';
import { NCR } from '../models/NCR.js';
import { getStageLabel } from '../models/NCRStage.js';
import { hasStoredRecords } from './ncrUtils.js';

let state = null;
let storageListenerAttached = false;

// This inits the bell/panel for notifs
export function initializeNotificationBell({

    // Get the userId from sessionStorage and the container from the topbar by default, but allow overrides for testing or other purposes.
    userId = sessionStorage.getItem('user'),
    container = document.querySelector('.topbar-actions')
} = {}) {
    if (!userId || !container) {
        return null;
    }

    // If the bell has already been initialized, just update the userId and refresh the bell.
    if (state) {
        state.userId = userId;
        refreshNotificationBell();
        return state.controller;
    }

    // Create the notification center elements
    const center = document.createElement('div');
    center.className = 'notification-center';

    // Create the notification btn
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-button notification-button';
    button.id = 'notification-button';
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'notification-panel');
    button.setAttribute('aria-label', 'Notifications');
    button.append(iconUse('i-bell'));

    // Create the badge visual
    const badge = document.createElement('span');
    badge.className = 'notification-badge';
    badge.id = 'notification-badge';
    badge.hidden = true;
    button.append(badge);

    // Panel
    const panel = document.createElement('div');
    panel.className = 'notification-panel';
    panel.id = 'notification-panel';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Notifications');
    panel.hidden = true;

    const head = document.createElement('div');
    head.className = 'notification-panel-head';

    const title = document.createElement('h2');
    title.textContent = 'Notifications';

    // Mark all read btn
    const markAll = document.createElement('button');
    markAll.type = 'button';
    markAll.className = 'notification-mark-all';
    markAll.textContent = 'Mark all read';
    markAll.hidden = true;

    head.append(title, markAll);

    // List of notifications popout panel
    const list = document.createElement('ul');
    list.className = 'notification-list';

    const status = document.createElement('p');
    status.className = 'notification-panel-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    panel.append(head, list, status);
    center.append(button, panel);

    // Use the user's avatar in the top bar of the page as a ref to insert the notifs at the right spot
    const avatar = container.querySelector('.topbar-avatar');
    container.insertBefore(center, avatar ?? null);

    // Initialize the state object for notifs bell/panel
    state = {
        userId,
        controller: new NotificationController(),
        container,
        center,
        button,
        badge,
        panel,
        markAll,
        list,
        status
    };


    // Listeners 
    button.addEventListener('click', () => {
        setPanelOpen(panel.hidden);
    });

    markAll.addEventListener('click', () => {
        try {
            const changed = state.controller.markAllReadForUser(state.userId);
            refreshNotificationBell();
            state.status.textContent = changed > 0
                ? `${changed} notification${changed === 1 ? '' : 's'} marked as read.`
                : 'No unread notifications.';
        } catch (error) {
            console.error('Error marking notifications as read:', error);
            state.status.textContent = 'Unable to update notifications.';
        }
    });

    document.addEventListener('click', event => {
        if (state && !state.center.contains(event.target)) {
            setPanelOpen(false);
        }
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && state && !state.panel.hidden) {
            setPanelOpen(false);
            state.button.focus();
        }
    });

    // If the bell has already been initialized, just update the userId and refresh the bell.
    if (!storageListenerAttached) {
        storageListenerAttached = true;
        window.addEventListener('storage', event => {
            if (state && (event.key === NOTIFICATIONS_KEY || event.key === null)) {
                refreshNotificationBell();
            }
        });
    }

    refreshNotificationBell();
    return state.controller;
}

// Refresh the notification bell and panel based on the current state and notifications for the user.
export function refreshNotificationBell() {
    if (!state) {
        return;
    }

    const { controller, userId } = state;
    state.status.textContent = '';

    let notifications;
    try {
        notifications = controller.getNotificationsForUser(userId);
    } catch (error) {
        console.error('Error loading notifications:', error);
        state.badge.hidden = true;
        state.markAll.hidden = true;
        state.button.setAttribute('aria-label', 'Notifications');
        state.list.replaceChildren();
        const item = document.createElement('li');
        item.className = 'notification-empty';
        item.textContent = 'Unable to load notifications.';
        state.list.append(item);
        return;
    }

    const unread = notifications.filter(notification => !notification.isReadBy(userId));
    state.badge.hidden = unread.length === 0;
    state.badge.textContent = unread.length > 99 ? '99+' : String(unread.length);
    state.button.setAttribute(
        'aria-label',
        unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'
    );
    state.markAll.hidden = unread.length === 0;

    state.list.replaceChildren();

    if (notifications.length === 0) {
        const item = document.createElement('li');
        item.className = 'notification-empty';
        item.textContent = 'You’re all caught up.';
        state.list.append(item);
        return;
    }

    for (const notification of notifications) {
        const item = document.createElement('li');
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'notification-item';
        action.dataset.notificationId = notification.notificationId;

        const unreadState = !notification.isReadBy(userId);
        if (unreadState) {
            action.classList.add('is-unread');
        }

        const dot = document.createElement('span');
        dot.className = 'notification-unread-dot';
        dot.setAttribute('aria-hidden', 'true');

        const body = document.createElement('span');
        body.className = 'notification-body';

        if (unreadState) {
            const unreadLabel = document.createElement('span');
            unreadLabel.className = 'sr-only';
            unreadLabel.textContent = 'Unread. ';
            body.append(unreadLabel);
        }

        const message = document.createElement('strong');
        message.className = 'notification-message';
        message.textContent = notification.message || 'NCR update';

        const meta = document.createElement('span');
        meta.className = 'notification-meta';
        const stage = notification.stage ? getStageLabel(notification.stage) : '';
        meta.textContent = [notification.ncrNumber, stage].filter(Boolean).join(' · ');

        const time = document.createElement('time');
        time.className = 'notification-time';
        time.dateTime = notification.createdAt;
        time.textContent = formatRelativeTime(notification.createdAt);

        body.append(message, meta, time);
        action.append(dot, body);
        action.addEventListener('click', () => openNotification(notification));

        item.append(action);
        state.list.append(item);
    }
}

function openNotification(notification) {
    if (!state) {
        return;
    }

    try {
        state.controller.markNotificationAsRead(notification.notificationId, state.userId);
    } catch (error) {
        console.error('Error marking notification as read:', error);
    }

    setPanelOpen(false);

    const target = resolveNotificationTarget(notification);
    if (target) {
        window.location.href = target;
    }
}

function resolveNotificationTarget(notification) {
    if (!notification.ncrNumber) {
        return null;
    }

    const fallback = `inspect.html?ncrNumber=${encodeURIComponent(notification.ncrNumber)}`;

    try {
        if (!hasStoredRecords(NCR_STORAGE_KEY)) {
            return fallback;
        }

        const ncrController = new NCRController();
        ncrController.load();
        const record = ncrController.getByNumber(notification.ncrNumber);

        if (!record) {
            return fallback;
        }

        const accountController = new UserAccountController();
        accountController.load();
        const account = accountController.getByUsername(state.userId);

        if (notification.event === 'CLOSURE_REQUESTED') {
            if (account && !account.isReadonly &&
                NCR.isClosureReviewer(account) &&
                record.HasPendingClosureRequest) {
                return `view.html?tab=closure&ncrNumber=${encodeURIComponent(notification.ncrNumber)}`;
            }

            return fallback;
        }

        if (notification.event === 'CLOSURE_APPROVED' ||
            notification.event === 'CLOSURE_REJECTED') {
            return fallback;
        }

        // Issue #114: an admin can act on any NCR through the edit page's admin
        // override, so a stage notification for an admin opens edit — not the
        // read-only inspect fallback (admins often have no employee record).
        if (account?.isAdmin && !account.isReadonly) {
            return `edit.html?ncrNumber=${encodeURIComponent(notification.ncrNumber)}`;
        }

        if (account?.employee && !account.isReadonly && record.canPerformNextAction(account.employee)) {
            return `edit.html?ncrNumber=${encodeURIComponent(notification.ncrNumber)}`;
        }
    } catch (error) {
        console.error('Error resolving notification target:', error);
    }

    return fallback;
}

function setPanelOpen(open) {
    if (!state) {
        return;
    }

    if (open) {
        refreshNotificationBell();
    }

    state.panel.hidden = !open;
    state.button.setAttribute('aria-expanded', String(open));
}

function formatRelativeTime(value) {
    const timestamp = new Date(value).getTime();
    if (Number.isNaN(timestamp)) {
        return '';
    }

    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return 'just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

    return new Date(timestamp).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
    });
}

function iconUse(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');

    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `images/icons.svg#${id}`);
    svg.append(use);
    return svg;
}
