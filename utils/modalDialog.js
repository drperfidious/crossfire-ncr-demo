/*
    author:      Randy Duquette
    date:        2026-12-06
    title:       modalDialog.js
    description: Helpers for the app's styled pop-up dialogs.

    Each helper builds a <dialog class="department-dialog unsaved-dialog"> modal, the
    same styled popup used by the navigate-without-saving guard (unsavedChanges.js),
    the closure-request dialogs (closureRequestDialog.js), and the additional-info
    warning (createPageController.js). Used on the create/edit pages in place of the
    native window.alert() / window.confirm() popups.
*/

const dialogIdSeq = { value: 0 };

function nextDialogId(prefix) {
    return `${prefix}-${++dialogIdSeq.value}`;
}

// Styled confirmation modal. Resolves true if the user confirms, false otherwise.
export function showConfirm({
    title,
    message,
    content = [],
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    danger = false
}) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'department-dialog unsaved-dialog';
        const titleId = nextDialogId('confirm-title');
        const copyId = nextDialogId('confirm-copy');
        dialog.setAttribute('aria-labelledby', titleId);
        dialog.setAttribute('aria-describedby', copyId);

        dialog.innerHTML = `
            <form method="dialog">
                <h2 id="${titleId}"></h2>
                <p id="${copyId}"></p>
                <div class="dialog-content"></div>
                <div class="dialog-actions unsaved-dialog-actions">
                    <button type="submit" value="cancel"></button>
                    <button type="submit" value="confirm" class="${danger ? 'unsaved-leave' : 'btn btn-primary'}"></button>
                </div>
            </form>
        `;

        dialog.querySelector(`#${titleId}`).textContent = title;
        dialog.querySelector(`#${copyId}`).textContent = message;
        dialog.querySelector('button[value="cancel"]').textContent = cancelLabel;
        dialog.querySelector('button[value="confirm"]').textContent = confirmLabel;

        const contentHost = dialog.querySelector('.dialog-content');
        const nodes = (Array.isArray(content) ? content : [content]).filter(Boolean);
        for (const node of nodes) {
            contentHost.append(node);
        }

        dialog.addEventListener('close', () => {
            dialog.remove();
            resolve(dialog.returnValue === 'confirm');
        }, { once: true });

        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector('[value="confirm"]')?.focus();
    });
}

// Styled informational modal (success / error / info). Resolves when dismissed.
export function showMessage({ title, message }) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'department-dialog unsaved-dialog';
        const titleId = nextDialogId('message-title');
        const copyId = nextDialogId('message-copy');
        dialog.setAttribute('aria-labelledby', titleId);
        dialog.setAttribute('aria-describedby', copyId);

        dialog.innerHTML = `
            <form method="dialog">
                <h2 id="${titleId}"></h2>
                <p id="${copyId}"></p>
                <div class="dialog-actions unsaved-dialog-actions">
                    <button type="submit" value="ok" class="btn btn-primary">OK</button>
                </div>
            </form>
        `;

        dialog.querySelector(`#${titleId}`).textContent = title;
        dialog.querySelector(`#${copyId}`).textContent = message;

        dialog.addEventListener('close', () => {
            dialog.remove();
            resolve();
        }, { once: true });

        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector('[value="ok"]')?.focus();
    });
}
