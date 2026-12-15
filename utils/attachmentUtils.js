/*
    author:      Randy Duquette
    date:        2026-11-09
    title:       attachmentUtils.js
    description: Small formatting and type helpers shared by attachment views.
*/

// Raster images can be shown in an <img>. SVG is kept as a download because
// SVG files can contain active content and need separate sanitization.
export function isPreviewableImage(type) {
    const normalized = String(type ?? '').toLowerCase();
    return normalized.startsWith('image/') && !normalized.includes('svg');
}

export function formatAttachmentType(type) {
    const subtype = String(type ?? '').split('/').pop()?.trim();
    return subtype ? subtype.toUpperCase() : 'FILE';
}

export function formatAttachmentSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) {
        return 'Unknown size';
    }

    const units = ['B', 'KB', 'MB', 'GB'];
    let value = size;
    let unitIndex = 0;

    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }

    const decimals = unitIndex === 0 || value >= 10 ? 0 : 1;
    return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}
