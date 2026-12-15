import { Notification } from '../models/Notification.js';

export const NOTIFICATIONS_KEY = 'crossfire-notifications-data';

export class NotificationController {

    loadNotifications() {
        // Retrieve data from localStorage at key
        const saved = localStorage.getItem(NOTIFICATIONS_KEY);

        // If no saved data found, return an empty array
        if (saved === null) return [];

        // If record exists, parse the JSON and validate that it is an array
        let records;
        try {
            records = JSON.parse(saved);
        } catch {
            throw new Error('Saved notification data is not valid JSON.');
        }

        if (!Array.isArray(records)) {
            throw new TypeError('Saved notifications must be an array.');
        }

        // Map the records to Notification objects, skipping any malformed records
        return records
            .map(record => {
                try { return Notification.fromJSON(record); }
                catch (error) {
                    console.warn('Skipping malformed notification:', error);
                    return null;
                }
            }).filter(Boolean);
    }

    saveNotifications(notifications) {

        if (!Array.isArray(notifications)) {
            throw new TypeError('Notifications must be an array.');
        }

        const records = notifications.map(notification => {
            if (!(notification instanceof Notification)) { // Make sure each item is a Notification obj
                throw new TypeError('Notifications must be Notification instances.');
            }
            return notification.toJSON();
        });

        localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(records));
    }

    getNotificationsForUser(userId) {
        return this.loadNotifications()
            .filter(notification => hasRecipient(notification, userId)) // Filter to only those that include the userId in recipients
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); // Sort by createdAt descending
    }

    getUnreadNotificationsForUser(userId) {
        return this.getNotificationsForUser(userId)
            .filter(notification => !notification.isReadBy(userId)); // Filter to only those that have not been read by the user
    }

    createNotification(notification) {

        if (!(notification instanceof Notification)) {
            throw new TypeError('notification must be an instance of Notification.');
        }

        const notifications = this.loadNotifications(); // Get master list of notifications
        const existing = notifications.find(n =>
            n.dedupeKey === notification.dedupeKey
        );

        if (existing) {
            return existing;
        }

        notifications.push(notification); // Add the new notification to the list
        this.saveNotifications(notifications); // Save the updated list back to localStorage

        return notification;
    }

    markNotificationAsRead(notificationId, userId) {
        const notifications = this.loadNotifications(); // Get master list
        const notification = notifications.find(n => String(n.notificationId) === String(notificationId)); // Find the notification by ID

        if (!notification) {
            throw new Error(`Notification with ID ${notificationId} not found.`);
        }

        if (!hasRecipient(notification, userId)) {
            return false;
        }

        const wasMarked = notification.markRead(userId); // Mark as read for the user taking advantage of the Notification model's method

        if (wasMarked) {
            this.saveNotifications(notifications); // Save only if it was marked as read
        }

        return wasMarked; // Return whether it was marked as read
    }

    markAllReadForUser(userId) {
        const notifications = this.loadNotifications(); // Get the full master list
        let changed = 0;

        for (const notification of notifications) {
            if (!hasRecipient(notification, userId)) continue; // Skip notifications that don't include the userId in recipients
            if (notification.isReadBy(userId)) continue; // Skip notifications that are already marked as read by the user

            notification.markRead(userId); // Any surviving the checks get marked as read
            changed++; // Count goes up
        }

        if (changed > 0) { // If at least one notification was marked as read, save the updated list back to localStorage
            this.saveNotifications(notifications); // Save the full list
        }

        return changed;
    }
}

// This helper function checks if a given notification has a specific userId in its recipients list. (Used to filter notifications for a specific user)
function hasRecipient(notification, userId) {
    const id = String(userId ?? '').trim();

    return notification.recipients.some(recipient => {
        const value = recipient && typeof recipient === 'object'
            ? recipient.userId ?? recipient.id
            : recipient;

        return String(value ?? '').trim() === id;
    });
}