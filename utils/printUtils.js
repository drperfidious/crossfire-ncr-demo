/*
    author:      Randy Duquette
    date:        2026-11-08
    title:       printUtils.js
    description: Helpers for opening a printable NCR document.
*/

export function openPrintView(ncrNumber) {
    if (!ncrNumber) {
        return;
    }

    const url = `inspect.html?ncrNumber=${encodeURIComponent(ncrNumber)}&print=1`;
    const printWindow = window.open(url, "_blank");

    if (!printWindow) {
        window.location.href = url;
    }
}
