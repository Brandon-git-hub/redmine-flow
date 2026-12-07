"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MARKDOWN_CSS = void 0;
exports.renderMarkdown = renderMarkdown;
/**
 * Minimal, safe Markdown renderer for Redmine notes / descriptions shown in webviews.
 *
 * Supports: headings, fenced code, inline code, bold, italic, strikethrough, links, bare URLs,
 * images (resolved through a callback, e.g. to attachment data URIs), bullet / numbered lists,
 * block quotes, horizontal rules and simple tables. All text is HTML-escaped before any markup
 * is added, so note content can never inject HTML.
 */
const html_1 = require("./html");
const FENCE_RE = /^\s*(```|~~~)/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const UL_RE = /^(\s*)[-*+]\s+(.*)$/;
const OL_RE = /^(\s*)\d+[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function renderInline(text, opts) {
    const tokens = [];
    const keep = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
    // Work on raw text for code spans / images / links so their contents are escaped exactly once.
    let s = text.replace(/`([^`]+)`/g, (_m, code) => keep(`<code>${(0, html_1.escapeHtml)(code)}</code>`));
    s = s.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_m, alt, ref) => {
        const img = opts.resolveImage?.(ref);
        if (img) {
            return keep(`<img class="md-img" src="${(0, html_1.escapeHtml)(img.src)}" alt="${(0, html_1.escapeHtml)(alt || img.name)}" data-name="${(0, html_1.escapeHtml)(img.name)}" />`);
        }
        return keep(`<span class="md-missing" title="${(0, html_1.escapeHtml)(ref)}">🖼 ${(0, html_1.escapeHtml)(alt || ref)}</span>`);
    });
    s = s.replace(/\[([^\]]+)\]\(\s*<?(https?:\/\/[^)\s>]+)>?\s*\)/g, (_m, label, url) => keep(`<a href="${(0, html_1.escapeHtml)(url)}" data-external="${(0, html_1.escapeHtml)(url)}">${(0, html_1.escapeHtml)(label)}</a>`));
    s = s.replace(/https?:\/\/[^\s<>"'\u0000]+/g, (url) => {
        // Leave trailing punctuation outside the link.
        const m = /^(.*?)([.,;:!?)）。，；]*)$/.exec(url);
        return (keep(`<a href="${(0, html_1.escapeHtml)(m[1])}" data-external="${(0, html_1.escapeHtml)(m[1])}">${(0, html_1.escapeHtml)(m[1])}</a>`) + m[2]);
    });
    s = (0, html_1.escapeHtml)(s)
        .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/__(?=\S)([^_]*?\S)__/g, '<strong>$1</strong>')
        .replace(/~~(?=\S)([^~]*?\S)~~/g, '<del>$1</del>')
        // single * only (underscores are common in identifiers such as pa_reg_mtp)
        .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, '$1<em>$2</em>');
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => tokens[Number(i)]);
}
function renderTable(rows, opts) {
    const cells = (row) => row
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => renderInline(c.trim(), opts));
    const hasHeader = rows.length > 1 && TABLE_SEP_RE.test(rows[1]);
    const head = hasHeader ? `<thead><tr>${cells(rows[0]).map((c) => `<th>${c}</th>`).join('')}</tr></thead>` : '';
    const body = (hasHeader ? rows.slice(2) : rows)
        .map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('');
    return `<table class="md-table">${head}<tbody>${body}</tbody></table>`;
}
function renderMarkdown(text, opts = {}) {
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let para = [];
    let list;
    const flushPara = () => {
        if (para.length) {
            out.push(`<p>${para.map((l) => renderInline(l, opts)).join('<br>')}</p>`);
            para = [];
        }
    };
    const flushList = () => {
        if (list) {
            out.push(`<${list.type}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${list.type}>`);
            list = undefined;
        }
    };
    const flushAll = () => {
        flushPara();
        flushList();
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (FENCE_RE.test(line)) {
            flushAll();
            const fence = FENCE_RE.exec(line)[1];
            const code = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith(fence)) {
                code.push(lines[i]);
                i++;
            }
            out.push(`<pre class="md-code"><code>${(0, html_1.escapeHtml)(code.join('\n'))}</code></pre>`);
            continue;
        }
        if (!line.trim()) {
            flushAll();
            continue;
        }
        const h = HEADING_RE.exec(line);
        if (h) {
            flushAll();
            out.push(`<div class="md-h md-h${h[1].length}">${renderInline(h[2], opts)}</div>`);
            continue;
        }
        if (HR_RE.test(line)) {
            flushAll();
            out.push('<hr class="md-hr" />');
            continue;
        }
        if (TABLE_ROW_RE.test(line)) {
            flushAll();
            const rows = [];
            while (i < lines.length && TABLE_ROW_RE.test(lines[i])) {
                rows.push(lines[i]);
                i++;
            }
            i--;
            out.push(renderTable(rows, opts));
            continue;
        }
        const q = QUOTE_RE.exec(line);
        if (q) {
            flushAll();
            const quoted = [q[1]];
            while (i + 1 < lines.length && QUOTE_RE.test(lines[i + 1])) {
                quoted.push(QUOTE_RE.exec(lines[++i])[1]);
            }
            out.push(`<blockquote class="md-quote">${renderMarkdown(quoted.join('\n'), opts)}</blockquote>`);
            continue;
        }
        const ul = UL_RE.exec(line);
        const ol = ul ? undefined : OL_RE.exec(line);
        const item = ul || ol;
        if (item) {
            flushPara();
            const type = ul ? 'ul' : 'ol';
            if (!list || list.type !== type) {
                flushList();
                list = { type, items: [] };
            }
            const indent = item[1].replace(/\t/g, '  ').length;
            const nested = indent >= 2 ? ` class="md-indent" style="margin-left:${Math.min(indent, 8) * 0.6}em"` : '';
            list.items.push(nested ? `<span${nested}>${renderInline(item[2], opts)}</span>` : renderInline(item[2], opts));
            continue;
        }
        if (list && /^\s{2,}\S/.test(line)) {
            // continuation line of the previous list item
            list.items[list.items.length - 1] += `<br>${renderInline(line.trim(), opts)}`;
            continue;
        }
        flushList();
        para.push(line);
    }
    flushAll();
    return out.join('\n');
}
/** CSS for rendered Markdown; include inside a webview <style>. */
exports.MARKDOWN_CSS = `
  .md p { margin: 0 0 6px; }
  .md p:last-child { margin-bottom: 0; }
  .md .md-h { font-weight: 600; margin: 10px 0 4px; }
  .md .md-h:first-child { margin-top: 0; }
  .md .md-h1 { font-size: 1.15em; }
  .md .md-h2 { font-size: 1.07em; }
  .md .md-h3, .md .md-h4, .md .md-h5, .md .md-h6 { font-size: 1em; }
  .md ul, .md ol { margin: 2px 0 6px; padding-left: 1.5em; }
  .md li { margin: 1px 0; }
  .md code {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.92em;
    background: var(--vscode-textCodeBlock-background, rgba(127,127,127,0.15));
    padding: 1px 4px;
    border-radius: 3px;
  }
  .md pre.md-code {
    background: var(--vscode-textCodeBlock-background, rgba(127,127,127,0.15));
    border: 1px solid var(--vscode-panel-border);
    border-radius: 4px;
    padding: 8px 10px;
    margin: 4px 0 8px;
    overflow-x: auto;
    white-space: pre;
  }
  .md pre.md-code code { background: none; padding: 0; font-size: 0.9em; }
  .md blockquote.md-quote {
    margin: 4px 0 8px;
    padding: 2px 10px;
    border-left: 3px solid var(--vscode-textBlockQuote-border, var(--vscode-panel-border));
    color: var(--vscode-descriptionForeground);
  }
  .md .md-hr { border: none; border-top: 1px solid var(--vscode-panel-border); margin: 8px 0; }
  .md .md-img {
    display: block;
    max-width: min(100%, 640px);
    max-height: 360px;
    margin: 6px 0;
    border: 1px solid var(--vscode-panel-border);
    border-radius: 4px;
    cursor: zoom-in;
  }
  .md .md-missing {
    font-size: 0.85em;
    color: var(--vscode-descriptionForeground);
    border: 1px dashed var(--vscode-panel-border);
    border-radius: 3px;
    padding: 0 5px;
  }
  .md table.md-table { border-collapse: collapse; margin: 4px 0 8px; font-size: 0.92em; }
  .md table.md-table th, .md table.md-table td { border: 1px solid var(--vscode-panel-border); padding: 3px 8px; text-align: left; }
`;
