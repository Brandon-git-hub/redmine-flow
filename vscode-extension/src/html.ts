/** Small HTML helpers shared by the webview panels. */

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape text and turn bare http(s) URLs into links the webview script forwards to openExternal. */
export function formatTextWithLinks(str: string): string {
  const escaped = escapeHtml(str);
  return escaped.replace(
    /(https?:\/\/[^\s<>"']+)/g,
    '<a href="$1" data-external="$1">$1</a>'
  );
}
