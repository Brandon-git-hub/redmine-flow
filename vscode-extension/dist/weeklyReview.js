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
exports.WeeklyReviewPanel = void 0;
exports.mondayOf = mondayOf;
exports.pickReviewWeek = pickReviewWeek;
const crypto = __importStar(require("crypto"));
const vscode = __importStar(require("vscode"));
const html_1 = require("./html");
const markdown_1 = require("./markdown");
const reportRunner_1 = require("./reportRunner");
function toIso(d) {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}
/** Monday (local time) of the week containing d. */
function mondayOf(d) {
    const res = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    res.setDate(res.getDate() - ((res.getDay() + 6) % 7));
    return res;
}
function addDays(d, days) {
    const res = new Date(d);
    res.setDate(res.getDate() + days);
    return res;
}
function parseIsoDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}
/** Ask which week to review: this week, last week, two weeks ago, or a custom date. */
async function pickReviewWeek() {
    const thisMonday = mondayOf(new Date());
    const label = (monday) => `${toIso(monday)} ~ ${toIso(addDays(monday, 6)).slice(5)}`;
    const options = [
        { label: '本週', description: label(thisMonday), monday: thisMonday },
        { label: '上週', description: label(addDays(thisMonday, -7)), monday: addDays(thisMonday, -7) },
        { label: '前兩週', description: label(addDays(thisMonday, -14)), monday: addDays(thisMonday, -14) },
        { label: '自訂日期...', description: '輸入該週任一天 YYYY-MM-DD', monday: undefined },
    ];
    const picked = await vscode.window.showQuickPick(options, { placeHolder: '選擇要回顧的週次（週一 ~ 週日）' });
    if (!picked) {
        return undefined;
    }
    if (picked.monday) {
        return picked.monday;
    }
    const input = await vscode.window.showInputBox({
        prompt: '輸入該週任一天 (YYYY-MM-DD)',
        value: toIso(addDays(thisMonday, -7)),
        validateInput: (v) => (parseIsoDate(v) ? null : '格式須為 YYYY-MM-DD，例如 2026-11-30'),
    });
    const d = input ? parseIsoDate(input) : undefined;
    return d ? mondayOf(d) : undefined;
}
class WeeklyReviewPanel {
    constructor(detailManager) {
        this.detailManager = detailManager;
        this.monday = mondayOf(new Date());
        this.requestSeq = 0;
    }
    async show(monday) {
        if (!this.panel) {
            this.panel = vscode.window.createWebviewPanel('redmineFlow.weeklyReview', '週回顧', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
            this.panel.onDidDispose(() => {
                this.panel = undefined;
            });
            this.panel.webview.onDidReceiveMessage((msg) => this.handleMessage(msg));
        }
        else {
            this.panel.reveal(vscode.ViewColumn.Active);
        }
        await this.load(monday);
    }
    async handleMessage(msg) {
        switch (msg.type) {
            case 'nav':
                await this.load(addDays(this.monday, 7 * msg.delta));
                return;
            case 'thisWeek':
                await this.load(mondayOf(new Date()));
                return;
            case 'jump': {
                const d = parseIsoDate(String(msg.date || ''));
                if (d) {
                    await this.load(mondayOf(d));
                }
                return;
            }
            case 'openIssue':
                if (Number(msg.id)) {
                    await this.detailManager.openIssue(Number(msg.id));
                }
                return;
            case 'copyMarkdown':
                if (this.data) {
                    await vscode.env.clipboard.writeText(this.data.markdown);
                    vscode.window.showInformationMessage('已複製週回顧 Markdown 到剪貼簿。');
                }
                return;
            case 'openExternal':
                if (msg.url) {
                    await vscode.env.openExternal(vscode.Uri.parse(String(msg.url)));
                }
                return;
        }
    }
    async load(monday) {
        const panel = this.panel;
        if (!panel) {
            return;
        }
        this.monday = monday;
        const seq = ++this.requestSeq;
        panel.title = `週回顧 ${toIso(monday).slice(5)}`;
        if (this.data) {
            void panel.webview.postMessage({ type: 'loading' });
        }
        else {
            panel.webview.html = this.buildMessageHtml(`正在載入 ${toIso(monday)} 這週的紀錄...`);
        }
        try {
            const { stdout } = await (0, reportRunner_1.runRmFlow)(['review', '--date', toIso(monday), '--format', 'json']);
            if (seq !== this.requestSeq || !this.panel) {
                return; // a newer request superseded this one
            }
            this.data = JSON.parse(stdout);
            panel.webview.html = this.buildHtml(this.data);
        }
        catch (err) {
            if (seq !== this.requestSeq || !this.panel) {
                return;
            }
            this.data = undefined;
            const msg = err instanceof Error ? err.message : String(err);
            panel.webview.html = this.buildMessageHtml(`無法載入週回顧：${msg}`, true);
        }
    }
    buildMessageHtml(text, isError = false) {
        const color = isError ? 'var(--vscode-errorForeground)' : 'var(--vscode-foreground)';
        return `<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="UTF-8"><style>
body { font-family: var(--vscode-font-family); color: ${color}; padding: 24px; white-space: pre-wrap; }
</style></head>
<body>${(0, html_1.escapeHtml)(text)}</body>
</html>`;
    }
    renderIssue(issue, completed) {
        const meta = completed
            ? `<span class="badge done">完成 ${(0, html_1.escapeHtml)((issue.closed_on || '').slice(5).replace('-', '/'))}</span>`
            : `<span class="badge">${(0, html_1.escapeHtml)(issue.status)} · ${issue.done_ratio}%</span>`;
        const entries = issue.entries.length === 0
            ? '<li class="entry muted">本期間新建立</li>'
            : issue.entries
                .map((e) => {
                const who = e.is_me ? '' : `<span class="who">${(0, html_1.escapeHtml)(e.author)}</span>`;
                const pills = e.changes.map((c) => `<span class="pill">${(0, html_1.escapeHtml)(c)}</span>`).join('');
                const note = e.notes ? `<div class="note md">${(0, markdown_1.renderMarkdown)(e.notes)}</div>` : '';
                return `<li class="entry">
                <div class="entry-head"><span class="when">${(0, html_1.escapeHtml)(e.date.slice(5).replace('-', '/'))} ${(0, html_1.escapeHtml)(e.time)}</span>${who}${pills}</div>
                ${note}
              </li>`;
            })
                .join('');
        return `<div class="issue">
      <div class="issue-head">
        <button class="issue-link" data-issue="${issue.id}">#${issue.id}</button>
        <span class="subj">${(0, html_1.escapeHtml)(issue.subject)}</span>
        ${issue.category ? `<span class="cat">${(0, html_1.escapeHtml)(issue.category)}</span>` : ''}
        ${meta}
      </div>
      <ul class="entries">${entries}</ul>
    </div>`;
    }
    buildHtml(data) {
        const nonce = crypto.randomBytes(16).toString('hex');
        const entryCount = [...data.completed, ...data.progressed].reduce((n, i) => n + i.entries.length, 0);
        const section = (title, items, completed) => `
      <section>
        <h2>${title} <span class="count">${items.length}</span></h2>
        ${items.length === 0
            ? '<p class="muted">（無）</p>'
            : items.map((i) => this.renderIssue(i, completed)).join('')}
      </section>`;
        const isThisWeek = data.start === toIso(mondayOf(new Date()));
        return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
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
  body.loading main { opacity: 0.45; pointer-events: none; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; }
  .toolbar h1 { font-size: 1.25em; margin: 0 8px 0 0; font-weight: 600; }
  .spacer { flex: 1; }
  .summary { color: var(--vscode-descriptionForeground); margin-bottom: 16px; }
  button {
    cursor: pointer; border: none; border-radius: 4px; padding: 5px 11px;
    font-family: inherit; font-size: 0.92em;
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
  }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: 0.5; cursor: default; }
  input[type="date"] {
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
    border-radius: 4px; padding: 3px 6px; font-family: inherit;
  }
  h2 { font-size: 1.05em; margin: 22px 0 10px; font-weight: 600; }
  .count {
    font-size: 0.8em; padding: 1px 7px; border-radius: 10px;
    background: var(--vscode-badge-background); color: var(--vscode-badge-foreground);
  }
  .issue {
    background: var(--vscode-sideBar-background);
    border: 1px solid var(--vscode-panel-border);
    border-radius: 6px; padding: 10px 14px; margin-bottom: 10px;
  }
  .issue-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
  .issue-link {
    background: transparent; color: var(--vscode-textLink-foreground);
    padding: 0; font-weight: 600; font-size: 1em;
  }
  .issue-link:hover { background: transparent; text-decoration: underline; }
  .subj { font-weight: 600; flex: 1; min-width: 200px; }
  .cat { font-size: 0.82em; color: var(--vscode-descriptionForeground); }
  .badge {
    font-size: 0.8em; padding: 1px 8px; border-radius: 10px;
    border: 1px solid var(--vscode-panel-border); color: var(--vscode-descriptionForeground);
  }
  .badge.done { border-color: var(--vscode-charts-green); color: var(--vscode-charts-green); }
  .entries { list-style: none; margin: 8px 0 0; padding: 0; }
  .entry { border-top: 1px solid var(--vscode-panel-border); padding: 6px 0; }
  .entry:first-child { border-top: none; }
  .entry-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.88em; }
  .when { color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; }
  .who { font-weight: 600; }
  .pill {
    font-size: 0.85em; padding: 1px 7px; border-radius: 10px;
    background: var(--vscode-badge-background); color: var(--vscode-badge-foreground);
  }
  .note { word-break: break-word; margin-top: 3px; }
${markdown_1.MARKDOWN_CSS}
  .muted { color: var(--vscode-descriptionForeground); }
  a { color: var(--vscode-textLink-foreground); }
</style>
</head>
<body>
  <div class="toolbar">
    <h1>${(0, html_1.escapeHtml)(data.title)}</h1>
    <button id="btnPrev">‹ 上一週</button>
    <button id="btnThis" ${isThisWeek ? 'disabled' : ''}>本週</button>
    <button id="btnNext">下一週 ›</button>
    <input type="date" id="inpJump" value="${(0, html_1.escapeHtml)(data.start)}" title="跳到包含此日期的那一週" />
    <span class="spacer"></span>
    <button class="primary" id="btnCopy">複製 Markdown</button>
  </div>
  <div class="summary">
    ${(0, html_1.escapeHtml)(data.start)} ~ ${(0, html_1.escapeHtml)(data.end)}（週一 ~ 週日）·
    完成 ${data.completed.length} 項 · 有進展 ${data.progressed.length} 項 · 紀錄 ${entryCount} 則
  </div>
  <main>
    ${section('✅ 完成', data.completed, true)}
    ${section('🔄 有進展', data.progressed, false)}
  </main>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const post = (m) => vscode.postMessage(m);
    document.getElementById('btnPrev').addEventListener('click', () => post({ type: 'nav', delta: -1 }));
    document.getElementById('btnNext').addEventListener('click', () => post({ type: 'nav', delta: 1 }));
    document.getElementById('btnThis').addEventListener('click', () => post({ type: 'thisWeek' }));
    document.getElementById('btnCopy').addEventListener('click', () => post({ type: 'copyMarkdown' }));
    document.getElementById('inpJump').addEventListener('change', (e) => {
      if (e.target.value) post({ type: 'jump', date: e.target.value });
    });
    document.querySelectorAll('[data-issue]').forEach((el) => {
      el.addEventListener('click', () => post({ type: 'openIssue', id: Number(el.dataset.issue) }));
    });
    document.querySelectorAll('a[data-external]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        post({ type: 'openExternal', url: el.dataset.external });
      });
    });
    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'loading') {
        document.body.classList.add('loading');
      }
    });
  </script>
</body>
</html>`;
    }
}
exports.WeeklyReviewPanel = WeeklyReviewPanel;
