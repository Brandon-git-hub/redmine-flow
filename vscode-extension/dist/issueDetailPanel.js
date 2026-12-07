"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.IssueDetailManager = void 0;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const html_1 = require("./html");
const markdown_1 = require("./markdown");
const redmineClient_1 = require("./redmineClient");
const types_1 = require("./types");
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024;
const STATUS_BY_ID = Object.fromEntries(Object.entries(types_1.STATUS_IDS).map(([name, id]) => [String(id), name]));
const PRIORITY_BY_ID = Object.fromEntries(Object.entries(types_1.PRIORITY_IDS).map(([name, id]) => [String(id), name]));
const FIELD_LABELS = {
    status_id: '狀態',
    priority_id: '優先權',
    done_ratio: '完成百分比',
    due_date: '預計完成日',
    start_date: '開始日期',
    subject: '主旨',
    category_id: '分類',
    assigned_to_id: '指派給',
    tracker_id: 'Tracker',
    description: '描述',
};
function formatBytes(bytes) {
    if (!bytes && bytes !== 0) {
        return '';
    }
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function formatDateTime(iso) {
    if (!iso) {
        return '';
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
        return iso;
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
}
function formatJournalDetail(d) {
    if (d.property === 'attachment') {
        return `新增附件：${d.new_value || d.name}`;
    }
    const label = FIELD_LABELS[d.name] || d.name;
    let oldVal = d.old_value ?? '';
    let newVal = d.new_value ?? '';
    if (d.name === 'status_id') {
        oldVal = STATUS_BY_ID[String(oldVal)] || oldVal;
        newVal = STATUS_BY_ID[String(newVal)] || newVal;
    }
    else if (d.name === 'priority_id') {
        oldVal = PRIORITY_BY_ID[String(oldVal)] || oldVal;
        newVal = PRIORITY_BY_ID[String(newVal)] || newVal;
    }
    else if (d.name === 'done_ratio') {
        oldVal = oldVal !== '' ? `${oldVal}%` : '';
        newVal = newVal !== '' ? `${newVal}%` : '';
    }
    if (oldVal && newVal) {
        return `${label}：${oldVal} → ${newVal}`;
    }
    if (newVal) {
        return `${label} 設為 ${newVal}`;
    }
    if (oldVal) {
        return `${label} 已清除（原 ${oldVal}）`;
    }
    return `${label} 已變更`;
}
function isImageAttachment(att) {
    const ct = String(att.content_type || '').toLowerCase();
    if (ct.startsWith('image/')) {
        return true;
    }
    const ext = path.extname(att.filename || '').toLowerCase();
    return IMAGE_EXTS.has(ext);
}
function mimeForAttachment(att) {
    if (att.content_type) {
        return att.content_type;
    }
    const ext = path.extname(att.filename || '').toLowerCase();
    if (ext === '.png') {
        return 'image/png';
    }
    if (ext === '.jpg' || ext === '.jpeg') {
        return 'image/jpeg';
    }
    if (ext === '.gif') {
        return 'image/gif';
    }
    if (ext === '.webp') {
        return 'image/webp';
    }
    return 'application/octet-stream';
}
class IssueDetailManager {
    constructor(client, onIssueUpdated) {
        this.client = client;
        this.onIssueUpdated = onIssueUpdated;
        this.panels = new Map();
    }
    async openIssue(issueId) {
        const existing = this.panels.get(issueId);
        if (existing) {
            existing.reveal(vscode.ViewColumn.Active);
            await this.renderPanel(existing, issueId);
            return;
        }
        const panel = vscode.window.createWebviewPanel('redmineFlow.issueDetail', `#${issueId} 載入中...`, vscode.ViewColumn.Active, {
            enableScripts: true,
            retainContextWhenHidden: true,
        });
        this.panels.set(issueId, panel);
        panel.onDidDispose(() => {
            this.panels.delete(issueId);
        });
        panel.webview.onDidReceiveMessage(async (msg) => {
            await this.handleMessage(panel, issueId, msg);
        });
        await this.renderPanel(panel, issueId);
    }
    async handleMessage(panel, issueId, msg) {
        try {
            if (msg.type === 'refresh') {
                await this.renderPanel(panel, issueId);
                return;
            }
            if (msg.type === 'openChild') {
                const childId = Number(msg.issueId);
                if (childId) {
                    await this.openIssue(childId);
                }
                return;
            }
            if (msg.type === 'openBrowser') {
                const cfg = (0, redmineClient_1.loadConfig)();
                await vscode.env.openExternal(vscode.Uri.parse(`${cfg.url}/issues/${issueId}`));
                return;
            }
            if (msg.type === 'openExternal') {
                if (msg.url) {
                    await vscode.env.openExternal(vscode.Uri.parse(String(msg.url)));
                }
                return;
            }
            if (msg.type === 'downloadAttachment') {
                const att = msg.attachment;
                if (!att || !att.content_url) {
                    return;
                }
                await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: `正在下載附件：${att.filename}...`,
                    cancellable: false,
                }, async () => {
                    const buf = await this.client.downloadAttachmentBuffer(att.content_url);
                    const dir = path.join(os.tmpdir(), 'redmine-flow-attachments');
                    fs.mkdirSync(dir, { recursive: true });
                    const safeName = String(att.filename || 'file').replace(/[\\/:*?"<>|]/g, '_');
                    const localPath = path.join(dir, `${att.id}_${safeName}`);
                    fs.writeFileSync(localPath, buf);
                    await vscode.env.openExternal(vscode.Uri.file(localPath));
                });
                return;
            }
            if (msg.type === 'saveUpdate') {
                const { status, priority, doneRatio, dueDate, notes } = msg.payload || {};
                await this.client.updateIssue(issueId, {
                    status,
                    priority,
                    doneRatio: Number(doneRatio),
                    dueDate: dueDate ?? '',
                    notes: notes && notes.trim() ? notes.trim() : undefined,
                });
                vscode.window.showInformationMessage(`已儲存更新 #${issueId}`);
                await this.renderPanel(panel, issueId);
                if (this.onIssueUpdated) {
                    await this.onIssueUpdated();
                }
                return;
            }
            if (msg.type === 'quickClose') {
                const notes = msg.notes && String(msg.notes).trim() ? String(msg.notes).trim() : undefined;
                await this.client.updateIssue(issueId, {
                    status: 'Closed',
                    doneRatio: 100,
                    dueDate: (0, redmineClient_1.todayIso)(),
                    notes,
                });
                vscode.window.showInformationMessage(`已結案 #${issueId} (Closed / 100%)`);
                await this.renderPanel(panel, issueId);
                if (this.onIssueUpdated) {
                    await this.onIssueUpdated();
                }
            }
        }
        catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            vscode.window.showErrorMessage(`操作失敗：${message}`);
            panel.webview.postMessage({ type: 'busy', value: false });
        }
    }
    async renderPanel(panel, issueId) {
        panel.webview.html = this.buildLoadingHtml(issueId);
        try {
            const issue = await this.client.getIssueDetail(issueId);
            const shortTitle = issue.subject.length > 24 ? `${issue.subject.slice(0, 24)}…` : issue.subject;
            panel.title = `#${issue.id} ${shortTitle}`;
            // Fetch inline base64 previews for image attachments
            const attachments = Array.isArray(issue.attachments) ? issue.attachments : [];
            const enrichedAttachments = await Promise.all(attachments.map(async (att) => {
                const isImg = isImageAttachment(att);
                let dataUri = null;
                if (isImg && att.content_url && (!att.filesize || att.filesize <= MAX_INLINE_IMAGE_BYTES)) {
                    try {
                        const buf = await this.client.downloadAttachmentBuffer(att.content_url);
                        dataUri = `data:${mimeForAttachment(att)};base64,${buf.toString('base64')}`;
                    }
                    catch {
                        dataUri = null;
                    }
                }
                return { ...att, isImg, dataUri };
            }));
            panel.webview.html = this.buildDetailHtml(issue, enrichedAttachments);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            panel.webview.html = this.buildErrorHtml(issueId, msg);
        }
    }
    buildLoadingHtml(issueId) {
        return `<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="UTF-8"><style>
body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 24px; }
</style></head>
<body><p>正在載入 #${issueId} 詳細資料...</p></body>
</html>`;
    }
    buildErrorHtml(issueId, msg) {
        return `<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="UTF-8"><style>
body { font-family: var(--vscode-font-family); color: var(--vscode-errorForeground); padding: 24px; }
</style></head>
<body><h3>無法載入 #${issueId}</h3><p>${(0, html_1.escapeHtml)(msg)}</p></body>
</html>`;
    }
    buildDetailHtml(issue, attachments) {
        const nonce = crypto.randomBytes(16).toString('hex');
        const statuses = Object.keys(types_1.STATUS_IDS);
        const priorities = Object.keys(types_1.PRIORITY_IDS);
        const doneOptions = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
        if (!doneOptions.includes(issue.done_ratio)) {
            doneOptions.push(issue.done_ratio);
            doneOptions.sort((a, b) => a - b);
        }
        const statusOptsHtml = statuses
            .map((s) => `<option value="${(0, html_1.escapeHtml)(s)}" ${s === issue.status.name ? 'selected' : ''}>${(0, html_1.escapeHtml)(s)}</option>`)
            .join('');
        const priorityOptsHtml = priorities
            .map((p) => `<option value="${(0, html_1.escapeHtml)(p)}" ${p === issue.priority.name ? 'selected' : ''}>${(0, html_1.escapeHtml)(p)}</option>`)
            .join('');
        const doneOptsHtml = doneOptions
            .map((d) => `<option value="${d}" ${d === issue.done_ratio ? 'selected' : ''}>${d}%</option>`)
            .join('');
        const children = Array.isArray(issue.children) ? issue.children : [];
        const childrenHtml = children.length === 0
            ? ''
            : `<section class="card">
            <div class="section-title">子議題 (${children.length})</div>
            <div class="children-list">
              ${children
                .map((ch) => `<button class="child-item" data-child-id="${ch.id}">
                    <span class="child-id">#${ch.id}</span>
                    <span class="child-tracker">${(0, html_1.escapeHtml)((ch.tracker && ch.tracker.name) || '')}</span>
                    <span class="child-subj">${(0, html_1.escapeHtml)(ch.subject)}</span>
                  </button>`)
                .join('')}
            </div>
          </section>`;
        const imgAttachments = attachments.filter((a) => a.isImg && a.dataUri);
        const fileAttachments = attachments.filter((a) => !a.isImg || !a.dataUri);
        const attachmentsHtml = attachments.length === 0
            ? ''
            : `<section class="card">
            <div class="section-title">附件 (${attachments.length})</div>
            ${imgAttachments.length > 0
                ? `<div class="img-grid">
                    ${imgAttachments
                    .map((a) => `<div class="img-card">
                          <img src="${a.dataUri}" alt="${(0, html_1.escapeHtml)(a.filename)}" class="thumb" data-name="${(0, html_1.escapeHtml)(a.filename)}" />
                          <div class="img-meta">
                            <span class="att-name" title="${(0, html_1.escapeHtml)(a.filename)}">${(0, html_1.escapeHtml)(a.filename)}</span>
                            <button class="link-btn" data-att='${(0, html_1.escapeHtml)(JSON.stringify({
                    id: a.id,
                    filename: a.filename,
                    content_url: a.content_url,
                }))}'>開啟</button>
                          </div>
                        </div>`)
                    .join('')}
                  </div>`
                : ''}
            ${fileAttachments.length > 0
                ? `<div class="file-list">
                    ${fileAttachments
                    .map((a) => `<div class="file-row">
                          <span class="file-name">${(0, html_1.escapeHtml)(a.filename)}</span>
                          <span class="file-size">${formatBytes(a.filesize)}</span>
                          <button class="secondary-btn small-btn" data-att='${(0, html_1.escapeHtml)(JSON.stringify({
                    id: a.id,
                    filename: a.filename,
                    content_url: a.content_url,
                }))}'>下載並開啟</button>
                        </div>`)
                    .join('')}
                  </div>`
                : ''}
          </section>`;
        // Inline images in notes reference attachments by filename (e.g. ![](clipboard-xxx.png)).
        const imageByName = new Map();
        for (const a of attachments) {
            if (a.isImg && a.dataUri) {
                imageByName.set(a.filename, { src: a.dataUri, name: a.filename });
            }
        }
        const mdOpts = {
            resolveImage: (ref) => {
                let name = ref;
                try {
                    name = decodeURIComponent(ref);
                }
                catch {
                    // keep raw ref
                }
                return imageByName.get(name) || imageByName.get(name.split('/').pop() || name);
            },
        };
        const journals = (Array.isArray(issue.journals) ? issue.journals : [])
            .filter((j) => (j.notes && j.notes.trim()) || (j.details && j.details.length > 0))
            .slice()
            .reverse();
        const journalsHtml = journals.length === 0
            ? '<p class="muted">目前尚無歷史留言或變更紀錄。</p>'
            : journals
                .map((j) => {
                const author = (j.user && j.user.name) || 'Unknown';
                const dt = formatDateTime(j.created_on);
                const details = Array.isArray(j.details) ? j.details : [];
                const detailBadges = details
                    .map((d) => `<span class="change-pill">${(0, html_1.escapeHtml)(formatJournalDetail(d))}</span>`)
                    .join('');
                const noteHtml = j.notes && j.notes.trim()
                    ? `<div class="journal-note md">${(0, markdown_1.renderMarkdown)(j.notes.trim(), mdOpts)}</div>`
                    : '';
                return `<div class="journal-item">
                <div class="journal-head">
                  <span class="journal-author">${(0, html_1.escapeHtml)(author)}</span>
                  <span class="journal-date">${(0, html_1.escapeHtml)(dt)}</span>
                </div>
                ${detailBadges ? `<div class="journal-changes">${detailBadges}</div>` : ''}
                ${noteHtml}
              </div>`;
            })
                .join('');
        const descHtml = issue.description && issue.description.trim()
            ? `<div class="desc-body md">${(0, markdown_1.renderMarkdown)(issue.description.trim(), mdOpts)}</div>`
            : '<p class="muted">（無描述內容）</p>';
        const catName = (issue.category && issue.category.name) || '-';
        const trackerName = (issue.tracker && issue.tracker.name) || '-';
        const assignee = (issue.assigned_to && issue.assigned_to.name) || '-';
        return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<style>
  * { box-sizing: border-box; }
  body {
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    margin: 0;
    padding: 18px 22px 48px;
    line-height: 1.55;
  }
  .topbar {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 14px;
  }
  .title-wrap h1 {
    margin: 0 0 6px;
    font-size: 1.35em;
    font-weight: 600;
  }
  .meta-line {
    color: var(--vscode-descriptionForeground);
    font-size: 0.9em;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .top-actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }
  .card {
    background: var(--vscode-sideBar-background);
    border: 1px solid var(--vscode-panel-border);
    border-radius: 6px;
    padding: 14px 16px;
    margin-bottom: 14px;
  }
  .section-title {
    font-weight: 600;
    margin-bottom: 10px;
    font-size: 0.98em;
    color: var(--vscode-foreground);
  }
  .grid-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px;
    margin-bottom: 12px;
  }
  .field label {
    display: block;
    font-size: 0.82em;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 4px;
  }
  select, input[type="date"], textarea {
    width: 100%;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
    border-radius: 4px;
    padding: 5px 8px;
    font-family: inherit;
    font-size: inherit;
  }
  textarea {
    min-height: 76px;
    resize: vertical;
  }
  .progress-bar-bg {
    height: 6px;
    background: var(--vscode-panel-border);
    border-radius: 3px;
    overflow: hidden;
    margin-top: 6px;
  }
  .progress-bar-fill {
    height: 100%;
    background: var(--vscode-progressBar-background, #0e70c0);
    width: ${issue.done_ratio}%;
    transition: width 0.2s;
  }
  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  button {
    cursor: pointer;
    border: none;
    border-radius: 4px;
    padding: 6px 12px;
    font-family: inherit;
    font-size: 0.92em;
  }
  .primary-btn {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  .primary-btn:hover { background: var(--vscode-button-hoverBackground); }
  .secondary-btn {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
  }
  .secondary-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .close-btn {
    background: #2e7d32;
    color: #fff;
  }
  .close-btn:hover { opacity: 0.9; }
  .small-btn { padding: 3px 9px; font-size: 0.85em; }
  .link-btn {
    background: transparent;
    color: var(--vscode-textLink-foreground);
    padding: 2px 4px;
    font-size: 0.85em;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .link-btn:hover { text-decoration: underline; }
  .desc-body, .journal-note {
    word-break: break-word;
  }
${markdown_1.MARKDOWN_CSS}
  a { color: var(--vscode-textLink-foreground); }
  .muted { color: var(--vscode-descriptionForeground); margin: 0; }
  .children-list { display: flex; flex-direction: column; gap: 6px; }
  .child-item {
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    background: var(--vscode-editor-background);
    color: var(--vscode-foreground);
    border: 1px solid var(--vscode-panel-border);
    padding: 6px 10px;
  }
  .child-item:hover { border-color: var(--vscode-focusBorder); }
  .child-id { font-weight: 600; color: var(--vscode-textLink-foreground); }
  .child-tracker {
    font-size: 0.8em;
    padding: 1px 6px;
    border-radius: 3px;
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
  }
  .img-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 10px;
    margin-bottom: 10px;
  }
  .img-card {
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-panel-border);
    border-radius: 4px;
    overflow: hidden;
  }
  .thumb {
    width: 100%;
    height: 120px;
    object-fit: cover;
    display: block;
    cursor: zoom-in;
  }
  .img-meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 4px 8px;
    gap: 6px;
  }
  .att-name {
    font-size: 0.82em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file-list { display: flex; flex-direction: column; gap: 6px; }
  .file-row {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-panel-border);
    border-radius: 4px;
    padding: 6px 10px;
  }
  .file-name { flex: 1; word-break: break-all; }
  .file-size { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
  .journal-item {
    border-top: 1px solid var(--vscode-panel-border);
    padding: 10px 0;
  }
  .journal-item:first-child { border-top: none; padding-top: 0; }
  .journal-head {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: 0.88em;
  }
  .journal-author { font-weight: 600; }
  .journal-date { color: var(--vscode-descriptionForeground); }
  .journal-changes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 6px;
  }
  .change-pill {
    font-size: 0.8em;
    padding: 2px 7px;
    border-radius: 10px;
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
  }
  .lightbox {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.85);
    z-index: 999;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    padding: 24px;
  }
  .lightbox.open { display: flex; }
  .lightbox img { max-width: 95%; max-height: 85vh; border-radius: 4px; }
  .lightbox-caption { color: #eee; margin-top: 10px; font-size: 0.9em; }
</style>
</head>
<body>
  <div class="topbar">
    <div class="title-wrap">
      <h1>#${issue.id} ${(0, html_1.escapeHtml)(issue.subject)}</h1>
      <div class="meta-line">
        <span>Tracker: ${(0, html_1.escapeHtml)(trackerName)}</span>
        <span>分類: ${(0, html_1.escapeHtml)(catName)}</span>
        <span>負責人: ${(0, html_1.escapeHtml)(assignee)}</span>
        <span>開始日期: ${(0, html_1.escapeHtml)(issue.start_date || '-')}</span>
        <span>更新: ${(0, html_1.escapeHtml)(formatDateTime(issue.updated_on))}</span>
      </div>
    </div>
    <div class="top-actions">
      <button class="secondary-btn" id="btnRefresh">↻ 重新整理</button>
      <button class="secondary-btn" id="btnBrowser">↗ 開啟網頁</button>
    </div>
  </div>

  <section class="card">
    <div class="section-title">快速更新 / 進度與留言</div>
    <div class="grid-fields">
      <div class="field">
        <label for="selStatus">狀態</label>
        <select id="selStatus">${statusOptsHtml}</select>
      </div>
      <div class="field">
        <label for="selPriority">優先權</label>
        <select id="selPriority">${priorityOptsHtml}</select>
      </div>
      <div class="field">
        <label for="selDone">完成百分比</label>
        <select id="selDone">${doneOptsHtml}</select>
        <div class="progress-bar-bg"><div class="progress-bar-fill" id="progressFill"></div></div>
      </div>
      <div class="field">
        <label for="inpDue">預計完成日</label>
        <input type="date" id="inpDue" value="${(0, html_1.escapeHtml)(issue.due_date || '')}" />
      </div>
    </div>
    <div class="field">
      <label for="txtNotes">新增進度留言（選填）</label>
      <textarea id="txtNotes" placeholder="輸入本次進度說明、測試結果或備註..."></textarea>
    </div>
    <div class="btn-row">
      <button class="primary-btn" id="btnSave">儲存更新</button>
      <button class="close-btn" id="btnClose">一鍵結案 (Closed / 100%)</button>
    </div>
  </section>

  <section class="card">
    <div class="section-title">描述</div>
    ${descHtml}
  </section>

  ${childrenHtml}
  ${attachmentsHtml}

  <section class="card">
    <div class="section-title">歷史留言與變更紀錄 (${journals.length})</div>
    ${journalsHtml}
  </section>

  <div class="lightbox" id="lightbox">
    <img id="lightboxImg" src="" alt="" />
    <div class="lightbox-caption" id="lightboxCaption"></div>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const selStatus = document.getElementById('selStatus');
    const selPriority = document.getElementById('selPriority');
    const selDone = document.getElementById('selDone');
    const inpDue = document.getElementById('inpDue');
    const txtNotes = document.getElementById('txtNotes');
    const progressFill = document.getElementById('progressFill');
    const btnSave = document.getElementById('btnSave');
    const btnClose = document.getElementById('btnClose');

    selDone.addEventListener('change', () => {
      progressFill.style.width = selDone.value + '%';
    });

    function setBusy(v) {
      btnSave.disabled = v;
      btnClose.disabled = v;
      btnSave.textContent = v ? '儲存中...' : '儲存更新';
    }

    btnSave.addEventListener('click', () => {
      setBusy(true);
      vscode.postMessage({
        type: 'saveUpdate',
        payload: {
          status: selStatus.value,
          priority: selPriority.value,
          doneRatio: Number(selDone.value),
          dueDate: inpDue.value,
          notes: txtNotes.value
        }
      });
    });

    btnClose.addEventListener('click', () => {
      setBusy(true);
      vscode.postMessage({
        type: 'quickClose',
        notes: txtNotes.value
      });
    });

    document.getElementById('btnRefresh').addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });

    document.getElementById('btnBrowser').addEventListener('click', () => {
      vscode.postMessage({ type: 'openBrowser' });
    });

    document.querySelectorAll('[data-child-id]').forEach((el) => {
      el.addEventListener('click', () => {
        vscode.postMessage({ type: 'openChild', issueId: Number(el.dataset.childId) });
      });
    });

    document.querySelectorAll('[data-att]').forEach((el) => {
      el.addEventListener('click', () => {
        vscode.postMessage({ type: 'downloadAttachment', attachment: JSON.parse(el.dataset.att) });
      });
    });

    document.querySelectorAll('a[data-external]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        vscode.postMessage({ type: 'openExternal', url: el.dataset.external });
      });
    });

    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightboxImg');
    const lightboxCaption = document.getElementById('lightboxCaption');
    document.querySelectorAll('.thumb, .md-img').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.dataset.full || img.src;
        lightboxCaption.textContent = img.dataset.name + '（點擊任意處關閉）';
        lightbox.classList.add('open');
      });
    });
    lightbox.addEventListener('click', () => {
      lightbox.classList.remove('open');
    });

    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'busy') {
        setBusy(Boolean(event.data.value));
      }
    });
  </script>
</body>
</html>`;
    }
}
exports.IssueDetailManager = IssueDetailManager;
