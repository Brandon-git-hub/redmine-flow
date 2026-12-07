"use strict";
/** Small HTML helpers shared by the webview panels. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeHtml = escapeHtml;
exports.formatTextWithLinks = formatTextWithLinks;
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
/** Escape text and turn bare http(s) URLs into links the webview script forwards to openExternal. */
function formatTextWithLinks(str) {
    const escaped = escapeHtml(str);
    return escaped.replace(/(https?:\/\/[^\s<>"']+)/g, '<a href="$1" data-external="$1">$1</a>');
}
