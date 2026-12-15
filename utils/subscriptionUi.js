/*
    author:      Randy Duquette
    date:        2026-12-07
    title:       subscriptionUi.js
    description: Shared Watch/Unwatch action for the NCR selection panels (issue #85).
                 Lets any signed-in user subscribe to updates on an NCR they are not
                 linked to (department/owner). Returns null when the control should not
                 render: drafts (no NCR number yet) and read-only/guest sessions.

    Follows the createLinkedNcrAction pattern (utils/linkedNcrDialog.js): a shared
    util that builds its own record-link button and carries a local iconUse helper.
*/

import { SubscriptionController } from '../controllers/subscriptionController.js';

function iconUse(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');

    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `images/icons.svg#${id}`);
    svg.append(use);
    return svg;
}

/**
 * Builds the Watch/Unwatch button for a selected record.
 *
 * The button updates itself IN PLACE after a toggle (label + aria-pressed), so the
 * focused element is never replaced — keyboard activation keeps focus. No re-render
 * callback: nothing else in the selection panel reflects subscription state.
 *
 * @param {object} record        Selected NCR (or draft — drafts return null).
 * @param {object} options
 * @param {object} options.userAccount  Current UserAccount (session user).
 * @param {boolean} options.isReadonly  True for guest/read-only sessions — control hidden.
 * @returns {HTMLButtonElement|null}
 */
export function createWatchAction(record, { userAccount, isReadonly = false } = {}) {
    const ncrNumber = record?.NCRNumber;
    const userId = userAccount?.userId;

    if (!ncrNumber || !userId || isReadonly) {
        return null;
    }

    // A corrupt/missing subscription store must hide ONLY this control — the read
    // failure must not propagate and take the whole selection panel (Open, Print,
    // closure actions) down with it.
    let subscribed;
    try {
        const controller = new SubscriptionController();
        controller.load();
        subscribed = controller.isSubscribed(userId, ncrNumber);
    } catch (error) {
        console.error('Could not read NCR subscriptions:', error);
        return null;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'record-link';
    button.dataset.action = subscribed ? 'unwatch' : 'watch';
    button.setAttribute('aria-pressed', String(subscribed));

    const label = document.createElement('span');
    label.textContent = subscribed ? 'Unwatch' : 'Watch';
    button.append(label, iconUse('i-bell'));

    button.addEventListener('click', () => {
        // Act on the state the button SHOWED, not the freshly-read state: if another
        // tab already flipped the subscription, an idempotent subscribe/unsubscribe
        // honors the user's intent instead of silently undoing their neighbour's
        // change. Subscribe/unsubscribe re-read the store at mutation time, so the
        // write still lands against the latest persisted records.
        try {
            const fresh = new SubscriptionController();
            fresh.load();

            if (subscribed) {
                fresh.unsubscribe(userId, ncrNumber);
            } else {
                fresh.subscribe(userId, ncrNumber);
            }
        } catch (error) {
            console.error('Could not update the NCR subscription:', error);
            return;
        }

        subscribed = !subscribed;
        button.dataset.action = subscribed ? 'unwatch' : 'watch';
        button.setAttribute('aria-pressed', String(subscribed));
        label.textContent = subscribed ? 'Unwatch' : 'Watch';
    });

    return button;
}