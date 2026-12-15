/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       unsavedChanges.js
    description: Warns before leaving create/edit pages with unsaved form changes.
*/

/*
    In-page navigation (sidebar links, account links, logout) gets the custom
    three-choice dialog. Closing the tab, refreshing, or using browser back/forward
    can only show the browser's native "changes may not be saved" prompt.

    The page controller supplies onSaveDraft. It should return true when the draft
    saved successfully and false/throw when it did not.
*/
export class UnsavedChangesGuard {
    #_onSaveDraft;
    #_dialog;
    #_saveButton;
    #_actionButtons = [];
    #_dirty = false;
    #_saving = false;
    #_allowNavigation = false;
    #_pendingLink = null;
    #_lastFocusedElement = null;

    constructor({
        form,
        onSaveDraft = null,
        message = 'You have unsaved changes on this page.'
    } = {}) {
        if (!form) {
            throw new TypeError('A form element is required.');
        }

        this.#_onSaveDraft = onSaveDraft;
        this.#_dialog = this.#_createDialog(message);

        document.body.append(this.#_dialog);

        // Any real user edit in the form marks the page dirty.
        form.addEventListener('input', () => this.markDirty());
        form.addEventListener('change', () => this.markDirty());

        // Capture phase lets us stop sidebar/logout navigation before their own
        // click handlers run.
        document.addEventListener('click', event => this.#_handleLinkClick(event), true);
        window.addEventListener('beforeunload', event => this.#_handleBeforeUnload(event));

        this.#_dialog.addEventListener('cancel', event => {
            event.preventDefault();
            if (!this.#_saving) {
                this.#_closeDialog();
            }
        });
    }

    markDirty() {
        this.#_dirty = true;
    }

    markClean() {
        this.#_dirty = false;
    }

    #_handleLinkClick(event) {
        if (!this.#_dirty || this.#_allowNavigation) {
            return;
        }

        if (event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey) {
            return;
        }

        const link = event.target.closest('a[href]');
        if (!link) {
            return;
        }

        const href = link.getAttribute('href');
        if (!href ||
            href.startsWith('#') ||
            href.startsWith('javascript:') ||
            link.target === '_blank' ||
            link.hasAttribute('download')) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();

        this.#_pendingLink = link;
        this.#_openDialog();
    }

    #_handleBeforeUnload(event) {
        if (!this.#_dirty || this.#_allowNavigation) {
            return;
        }

        // Modern browsers show their own message and ignore custom text.
        event.preventDefault();
        event.returnValue = '';
    }

    #_createDialog(message) {
        const dialog = document.createElement('dialog');
        dialog.className = 'department-dialog unsaved-dialog';
        dialog.setAttribute('aria-labelledby', 'unsaved-dialog-title');
        dialog.innerHTML = `
            <h2 id="unsaved-dialog-title">Unsaved changes</h2>
            <p id="unsaved-dialog-message"></p>
            <div class="dialog-actions unsaved-dialog-actions">
                <button type="button" data-action="stay">Go back</button>
                <button type="button" class="unsaved-leave" data-action="leave">Leave without saving</button>
                <button type="button" class="unsaved-save" data-action="save">Save draft</button>
            </div>
        `;

        dialog.querySelector('#unsaved-dialog-message').textContent = message;
        this.#_actionButtons = [...dialog.querySelectorAll('[data-action]')];
        this.#_saveButton = dialog.querySelector('[data-action="save"]');
        this.#_saveButton.dataset.label = this.#_saveButton.textContent;

        if (!this.#_onSaveDraft) {
            this.#_saveButton.hidden = true;
        }

        dialog.querySelector('[data-action="stay"]')
            .addEventListener('click', () => this.#_closeDialog());

        dialog.querySelector('[data-action="leave"]')
            .addEventListener('click', () => this.#_leaveWithoutSaving());

        this.#_saveButton.addEventListener('click', () => this.#_saveDraftAndLeave());

        return dialog;
    }

    #_openDialog() {
        if (this.#_dialog.open) {
            return;
        }

        this.#_lastFocusedElement = document.activeElement;
        this.#_setSaving(false);
        this.#_dialog.showModal();
        this.#_saveButton.focus();
    }

    #_closeDialog() {
        if (this.#_saving) {
            return;
        }

        this.#_pendingLink = null;

        if (this.#_dialog.open) {
            this.#_dialog.close();
        }

        this.#_restoreFocus();
    }

    #_restoreFocus() {
        this.#_lastFocusedElement?.focus();
        this.#_lastFocusedElement = null;
    }

    #_leaveWithoutSaving() {
        const link = this.#_pendingLink;
        this.#_pendingLink = null;
        this.#_allowNavigation = true;
        this.#_dialog.close();

        // Re-click the original link so its own handlers (such as logout)
        // still run. The guard now allows navigation through.
        link?.click();
    }

    #_setSaving(saving) {
        this.#_saving = saving;

        for (const button of this.#_actionButtons) {
            button.disabled = saving;
        }

        if (this.#_saveButton) {
            this.#_saveButton.textContent = saving
                ? 'Saving…'
                : this.#_saveButton.dataset.label;
        }
    }

    async #_saveDraftAndLeave() {
        if (this.#_saving) {
            return;
        }

        const link = this.#_pendingLink;
        this.#_setSaving(true);

        try {
            const saved = await this.#_onSaveDraft();

            if (saved === false) {
                this.#_setSaving(false);
                return;
            }

            this.#_pendingLink = null;
            this.#_dialog.close();
            this.#_allowNavigation = true;
            link?.click();
        } catch (error) {
            console.error('Unable to save draft before leaving:', error);
            this.#_setSaving(false);
        }
    }
}
